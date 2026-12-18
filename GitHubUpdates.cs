using System.Net;
using System.Text.Json;
using Release=StudioDesktop.AutoUpdate.Release;

namespace StudioDesktop;

internal static class GitHubUpdates
{
    const string Releases="https://github.com/AydheDev/AIStudioBoard/releases/";
    internal const string ManifestUrl=Releases+"latest/download/stable.json";
    internal const int MaxBinary=200*1024*1024;
    internal static HttpClient Client(){
        var client=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false}){
            Timeout=Timeout.InfiniteTimeSpan
        };
        client.DefaultRequestHeaders.UserAgent.ParseAdd("StudioBoard-Windows-Updater");
        return client;
    }
    // Never take an executable URL from the network manifest. Only follow GitHub's
    // own download redirects, without forwarding credentials, cookies or referrers.
    static async Task Download(HttpClient client,string url,Stream target,int limit,CancellationToken token,Action<long,long?>? report=null){
        var uri=new Uri(url);
        for(int redirects=0;redirects<=5;redirects++){
            if(uri.Scheme!="https"||!uri.IsDefaultPort||uri.UserInfo!=""||
               uri.IdnHost is not ("github.com" or "release-assets.githubusercontent.com" or "objects.githubusercontent.com"))
                throw new InvalidDataException();
            using var response=await client.GetAsync(uri,HttpCompletionOption.ResponseHeadersRead,token);
            if(response.StatusCode is HttpStatusCode.Moved or HttpStatusCode.Redirect or HttpStatusCode.SeeOther
                or HttpStatusCode.TemporaryRedirect or HttpStatusCode.PermanentRedirect){
                uri=new Uri(uri,response.Headers.Location??throw new InvalidDataException());
                continue;
            }
            response.EnsureSuccessStatusCode();
            var length=response.Content.Headers.ContentLength;
            if(response.StatusCode!=HttpStatusCode.OK||length>limit)throw new InvalidDataException();
            await using var source=await response.Content.ReadAsStreamAsync(token);
            var buffer=new byte[Math.Min(limit,81920)];
            long total=0;
            int n;
            while((n=await source.ReadAsync(buffer,token))!=0){
                total+=n;
                if(total>limit)throw new InvalidDataException();
                await target.WriteAsync(buffer.AsMemory(0,n),token);
                report?.Invoke(total,length);
            }
            if(total==0||length!=null&&length!=total)throw new InvalidDataException();
            return;
        }
        throw new InvalidDataException();
    }
    internal static async Task<Release?> Fetch(HttpClient client,string folder,Version current,CancellationToken token,
        Action<string> progress,string key=AutoUpdate.PublicKey){
        using var metadata=new MemoryStream();
        using(var timeout=CancellationTokenSource.CreateLinkedTokenSource(token)){
            timeout.CancelAfter(TimeSpan.FromSeconds(6));
            await Download(client,ManifestUrl,metadata,4096,timeout.Token);
        }
        metadata.Position=0;
        var release=JsonSerializer.Deserialize<Release>(metadata)??throw new InvalidDataException();
        if(!AutoUpdate.Signed(release,key))throw new InvalidDataException();
        var version=new Version(release.Version);
        if(version<=current)return null;
        var tag="v"+version.ToString(3);
        progress($"Downloading Studio Board {tag}…");
        var destination=Path.Combine(folder,release.Version);
        Directory.CreateDirectory(destination);
        var temp=Path.Combine(destination,Guid.NewGuid().ToString("N")+".partial");
        var manifest=temp+".json";
        try{
            using var timeout=CancellationTokenSource.CreateLinkedTokenSource(token);
            timeout.CancelAfter(TimeSpan.FromMinutes(4));
            await using(var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None,81920,true)){
                int previous=-1;
                await Download(client,Releases+"download/"+tag+"/StudioBoard-win-x64.exe",stream,MaxBinary,timeout.Token,(total,length)=>{
                    var mb=(int)(total/1048576);
                    if(mb==previous)return;
                    previous=mb;
                    progress($"Downloading {tag} · {mb} MB"+(length>0?$" of {Math.Ceiling(length.Value/1048576.0)} MB":""));
                });
            }
            progress("Verifying the signed update…");
            using(var verified=AutoUpdate.Verified(release,temp,key)){}
            await File.WriteAllBytesAsync(manifest,metadata.ToArray(),token);
            token.ThrowIfCancellationRequested();
            File.Move(temp,Path.Combine(destination,"Studio Board.exe"),true);
            File.Move(manifest,Path.Combine(folder,"stable.json"),true);
            return release;
        }finally{
            File.Delete(temp);
            File.Delete(manifest);
        }
    }
}
