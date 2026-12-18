using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace StudioDesktop;
internal static class AutoUpdate
{
    internal const string PublicKey="MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEO2zLomB+CxuVqRbkuMK41lgs8JYtZzcLpgFIEYG2GUIrartvuUXd8ur+izE9yRUWGy5ypvAHsbYigHGrYrFDTA==";
    internal record Release(string Version,string Hash,string Signature);
    static readonly string Folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"StudioBoard","Releases");
    static string Running=>Environment.ProcessPath!;
    static string Binary(Release release)=>Path.Combine(Folder,release.Version,"Studio Board.exe");
    static Version AppVersion(string path)=>new Version(FileVersionInfo.GetVersionInfo(path).FileVersion!);
    internal static string Status="Checking GitHub for updates";
    internal static bool Signed(Release r,string key=PublicKey){
        if(!Version.TryParse(r.Version,out var v)||v.Revision!=0||v.ToString()!=r.Version||r.Hash?.Length!=64||
           !r.Hash.All(char.IsAsciiHexDigitUpper)||r.Signature?.Length!=88)return false;
        using var verifier=ECDsa.Create();
        verifier.ImportSubjectPublicKeyInfo(Convert.FromBase64String(key),out _);
        var data=Encoding.UTF8.GetBytes("Studio Board Windows x64\n"+r.Version+"\n"+r.Hash);
        Span<byte> signature=stackalloc byte[64];
        return Convert.TryFromBase64String(r.Signature,signature,out var count)&&count==64&&
            verifier.VerifyData(data,signature,HashAlgorithmName.SHA256);
    }
    internal static bool Valid(Release r,Stream content,string key=PublicKey)=>
        Signed(r,key)&&Convert.ToHexString(SHA256.HashData(content))==r.Hash;
    static Release Manifest(){
        var file=Path.Combine(Folder,"stable.json");
        if(new FileInfo(file).Length>4096)throw new InvalidDataException();
        return JsonSerializer.Deserialize<Release>(File.ReadAllText(file))??throw new InvalidDataException();
    }
    internal static FileStream Verified(Release release,string file,string key=PublicKey){
        var stream=File.Open(file,FileMode.Open,FileAccess.Read,FileShare.Read);
        try{
            if(!Valid(release,stream,key)||AppVersion(file)!=new Version(release.Version))throw new InvalidDataException();
            return stream;
        }catch{stream.Dispose();throw;}
    }
    static void Start(string file,params string[] args){
        var psi=new ProcessStartInfo(file){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(file)!};
        foreach(var arg in args)psi.ArgumentList.Add(arg);
        using var p=Process.Start(psi)??throw new IOException();
    }
    internal static async Task<bool> Check(CancellationToken token,Action<string> progress){
        var current=AppVersion(Running);
        Release? local=null;
        try{
            var cached=Manifest();
            if(Signed(cached)&&new Version(cached.Version)>current){
                using var file=Verified(cached,Binary(cached));
                local=cached;
            }
        }catch{/* A missing or damaged cache must not block the online check. */}
        try{
            using var client=GitHubUpdates.Client();
            var latest=await GitHubUpdates.Fetch(client,Folder,local==null?current:new Version(local.Version),token,progress);
            if(latest!=null)local=latest;
            Status="Up to date · GitHub Releases";
        }catch(OperationCanceledException){
            Status=token.IsCancellationRequested?"Update skipped":"GitHub timed out · using installed version";
        }catch(HttpRequestException){Status="GitHub unavailable · using installed version";}
        catch{Status="Update could not be verified or saved · using installed version";}
        if(token.IsCancellationRequested||local==null)return false;
        try{
            using var locked=Verified(local,Binary(local));
            if(!string.Equals(Path.GetFileName(Running),"Studio Board.exe",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException();
            Start(Binary(local),"--install-release",Environment.ProcessId.ToString(),Running);
            return true;
        }catch{Status="Update unavailable or invalid · kept installed version";return false;}
    }
    internal static void Install(string[] args){
        if(args.Length!=3||!int.TryParse(args[1],out int pid))return;
        string dest=Path.GetFullPath(args[2]);
        if(dest.StartsWith(@"\\")||Path.GetFileName(dest)!="Studio Board.exe"||!File.Exists(dest))return;
        bool known=false;
        try{
            if(FileVersionInfo.GetVersionInfo(dest).ProductName!="Studio Board")return;
            var r=Manifest();
            if(!string.Equals(Binary(r),Running,StringComparison.OrdinalIgnoreCase)||AppVersion(dest)>=new Version(r.Version))return;
            using var source=Verified(r,Running);
            known=true;
            try{using var parent=Process.GetProcessById(pid);if(!parent.WaitForExit(15000))return;}catch(ArgumentException){}
            ReplaceAndStart(r,Running,dest,()=>Start(dest,"--updated"));
        }catch{
            if(known)try{Start(dest,"--skip-update");}catch{}
        }
    }
    internal static void ReplaceAndStart(Release r,string source,string dest,Action launch,string key=PublicKey){
        var temp=dest+"."+Guid.NewGuid().ToString("N")+".new";
        var backup=dest+".previous";
        bool replaced=false;
        try{
            File.Copy(source,temp);
            using(var verified=Verified(r,temp,key)){}
            if(AppVersion(dest)>=new Version(r.Version))throw new InvalidDataException();
            for(int i=0;;i++){
                try{File.Replace(temp,dest,backup);replaced=true;break;}
                catch(IOException)when(i<12){Thread.Sleep(200);}
            }
            using var installed=Verified(r,dest,key);
            launch();
        }catch{
            if(replaced&&File.Exists(backup))File.Replace(backup,dest,null);
            throw;
        }finally{try{File.Delete(temp);}catch{}}
    }
}
