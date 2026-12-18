using StudioDesktop;
using System.Security.Cryptography;
using System.Text;
static void Check(bool ok,string what){
    if(!ok)throw new Exception(what);
    Console.WriteLine("Passed - "+what);
}
static bool Rejects(Action fn){
    try{fn();return false;}catch(ArgumentException){return true;}catch(CryptographicException){return true;}
}
var first=Pairing.Create("local-a","First PC");
var second=Pairing.Create("local-b","Second PC"," "+first.Code()+" ");
Check(first.secret==second.secret&&first.Code()==second.Code(),"two device records can use the same pairing code");
Check(first.secret!=Pairing.Create("local-a","New group").secret,"independent groups receive distinct random keys");
Check(Rejects(()=>Pairing.Create("local-b","Second PC",first.Code()[..^1]+"x")),"incorrect checksum rejected");
Check(Rejects(()=>Pairing.Create("local-b","Second PC","")),"empty code rejected");
var blob=first.Protect();
Check(!Encoding.UTF8.GetString(blob).Contains(first.secret)&&first==Pairing.Restore(blob),"Windows account protection round trip");
blob[^1]^=1;
Check(Rejects(()=>Pairing.Restore(blob)),"corrupted protected data rejected");
using var signer=ECDsa.Create(ECCurve.NamedCurves.nistP256);
var key=Convert.ToBase64String(signer.ExportSubjectPublicKeyInfo());
var bytes=Encoding.UTF8.GetBytes("example release");
var hash=Convert.ToHexString(SHA256.HashData(bytes));
var sig=signer.SignData(Encoding.UTF8.GetBytes("Studio Board Windows x64\n0.5.1.0\n"+hash),HashAlgorithmName.SHA256);
var r=new AutoUpdate.Release("0.5.1.0",hash,Convert.ToBase64String(sig));
Check(AutoUpdate.Valid(r,new MemoryStream(bytes),key),"signed updater accepts original package");
Check(!AutoUpdate.Valid(r,new MemoryStream(bytes)),"release signed with a different key rejected");
Check(!AutoUpdate.Valid(r with{ Version="9.9.9.0" },new MemoryStream(bytes),key),"tampered version rejected");
bytes[0]^=1;
Check(!AutoUpdate.Valid(r,new MemoryStream(bytes),key),"corrupted package rejected");

var root=Directory.CreateTempSubdirectory("studio-release-").FullName;
try{
    var source=typeof(object).Assembly.Location;
    // Use a real Windows version resource, without executing any downloaded file.
    var version=new Version(System.Diagnostics.FileVersionInfo.GetVersionInfo(source).FileVersion!);
    if(version.Revision!=0){
        source=Environment.ProcessPath!;
        version=new Version(System.Diagnostics.FileVersionInfo.GetVersionInfo(source).FileVersion!);
    }
    byte[] package=File.ReadAllBytes(source);
    AutoUpdate.Release Sign(string v){
        var h=Convert.ToHexString(SHA256.HashData(package));
        var s=signer.SignData(Encoding.UTF8.GetBytes($"Studio Board Windows x64\n{v}\n{h}"),HashAlgorithmName.SHA256);
        return new(v,h,Convert.ToBase64String(s));
    }
    var release=Sign(version.ToString());
    var manifest=Path.Combine(root,"stable.json");
    var current=new Version(0,0,0,0);
    var asset="https://github.com/AydheDev/AIStudioBoard/releases/download/v"+version.ToString(3)+"/StudioBoard-win-x64.exe";
    static HttpResponseMessage Ok(byte[] content)=>new(){Content=new ByteArrayContent(content)};
    static HttpResponseMessage Json(AutoUpdate.Release value)=>Ok(System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(value));
    static HttpResponseMessage Redirect(string path)=>new(System.Net.HttpStatusCode.Found){Headers={Location=new Uri(path)}};
    async Task<AutoUpdate.Release?> Fetch(Version installed,Func<string,HttpResponseMessage> response,CancellationToken ct=default){
        using var client=new HttpClient(new FakeGitHub(response));
        return await GitHubUpdates.Fetch(client,root,installed,ct,_=>{},key);
    }
    int calls=0;
    var fetched=await Fetch(current,url=>{
        calls++;
        if(url==GitHubUpdates.ManifestUrl)return Redirect("https://release-assets.githubusercontent.com/file");
        if(url=="https://release-assets.githubusercontent.com/file")return Json(release);
        if(url==asset)return Ok(package);
        throw new Exception("Unexpected URL");
    });
    var binary=Path.Combine(root,version.ToString(),"Studio Board.exe");
    Check(calls==3&&fetched==release&&File.Exists(manifest)&&File.ReadAllBytes(binary).SequenceEqual(package),"GitHub manifest selects the exact signed tag and stages the verified file");
    foreach(var installed in new[]{version,new Version(100,0,0,0)}){
        calls=0;
        Check(await Fetch(installed,_=>{calls++;return Json(release);})==null&&calls==1,"current or newer app skips binary download");
    }
    var old=File.ReadAllBytes(manifest);
    async Task Reject(string label,Func<string,HttpResponseMessage> response){
        bool blocked=false;
        try{await Fetch(current,response);}
        catch(Exception e)when(e is HttpRequestException or InvalidDataException or OperationCanceledException or System.Text.Json.JsonException){blocked=true;}
        Check(blocked&&File.ReadAllBytes(manifest).SequenceEqual(old)&&File.ReadAllBytes(binary).SequenceEqual(package)
            &&!Directory.EnumerateFiles(root,"*.partial*",SearchOption.AllDirectories).Any(),label);
    }
    await Reject("invalid signature is rejected before download",u=>u==GitHubUpdates.ManifestUrl?Json(release with{Signature=new string('x',88)}):throw new Exception("Unexpected download"));
    await Reject("oversize metadata rejected",_=>Ok(new byte[4097]));
    await Reject("redirect outside GitHub rejected",u=>u==GitHubUpdates.ManifestUrl?Redirect("https://github.com.invalid/test"):throw new Exception("Unexpected redirect"));
    await Reject("non-HTTPS redirect rejected",u=>u==GitHubUpdates.ManifestUrl?Redirect("http://github.com/test"):throw new Exception("Unexpected redirect"));
    await Reject("offline check preserves cache",_=>throw new HttpRequestException());
    await Reject("interrupted transfer preserves cache",u=>u==GitHubUpdates.ManifestUrl?Json(release):throw new OperationCanceledException());
    await Reject("truncated binary rejected",u=>u==GitHubUpdates.ManifestUrl?Json(release):Ok(package[..256]));
    await Reject("version mismatch rejected despite valid hash",u=>u==GitHubUpdates.ManifestUrl?Json(Sign("99.0.0.0")):Ok(package));
    await Reject("oversize binary rejected",u=>{
        if(u==GitHubUpdates.ManifestUrl)return Json(release);
        var big=Ok([]);big.Content.Headers.ContentLength=GitHubUpdates.MaxBinary+1L;return big;
    });
    if(args.Length==2 && args[0]=="--published"){
        using var online=GitHubUpdates.Client();
        var remote=await GitHubUpdates.Fetch(online,root,current,CancellationToken.None,Console.WriteLine);
        Check(remote!=null&&remote.Hash==Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(args[1]))),"published GitHub release matches the release build");
    }
    if(args.Length==4 && args[0]=="--upgrade"){
        var actual=System.Text.Json.JsonSerializer.Deserialize<AutoUpdate.Release>(File.ReadAllText(args[1]))!;
        var target=Path.Combine(root,"Studio Board.exe");
        File.Copy(args[3],target);
        byte[] previous=File.ReadAllBytes(target);
        try{AutoUpdate.ReplaceAndStart(actual,args[2],target,()=>throw new IOException("test failure"));}
        catch(IOException e) when(e.Message=="test failure"){}
        Check(File.ReadAllBytes(target).SequenceEqual(previous),"failed launch restores the previous app");
        bool launched=false;
        AutoUpdate.ReplaceAndStart(actual,args[2],target,()=>launched=true);
        using var installedFile=File.OpenRead(target);
        Check(launched&&File.ReadAllBytes(target+".previous").SequenceEqual(previous)&&AutoUpdate.Valid(actual,installedFile),"real update replaces the old build and keeps its backup");
    }
}finally{Directory.Delete(root,true);}

sealed class FakeGitHub(Func<string,HttpResponseMessage> answer):HttpMessageHandler{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct){
        ct.ThrowIfCancellationRequested();
        return Task.FromResult(answer(request.RequestUri!.AbsoluteUri));
    }
}
