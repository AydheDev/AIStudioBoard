// Runs on the .NET Framework shipped with Windows 10 and 11.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Studio Board Online Setup")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]
internal static class Setup {
    const string Releases="https://github.com/AydheDev/AIStudioBoard/releases/";
    // The P-256 release key from AutoUpdate.cs expressed as a BCRYPT_ECCPUBLIC_BLOB.
    const string PublicKey="RUNTMSAAAAA7bMuiYH4LG5WpFuS4wrjWWCzwli1nNwumAUgRgbYZQitqu2+5Rd3y6v6LMT3JFRYbLnKm8AextiKAcatisUNM";
    internal static Version Authenticate(string text,out string hash){
        string[] fields=text.Split('\n');
        Version version;
        if(fields.Length!=3 || !Version.TryParse(fields[0],out version) || version.Revision!=0 ||
           version.ToString()!=fields[0] || version<new Version(0,6,5,0) ||
           fields[1].Length!=64 || fields[2].Length!=88)throw new InvalidDataException();
        hash=fields[1];
        byte[] message=Encoding.UTF8.GetBytes("Studio Board Setup Windows x64\n"+fields[0]+"\n"+hash);
        using(var key=CngKey.Import(Convert.FromBase64String(PublicKey),CngKeyBlobFormat.EccPublicBlob))
        using(var verifier=new ECDsaCng(key)){
            verifier.HashAlgorithm=CngAlgorithm.Sha256;
            if(!verifier.VerifyData(message,Convert.FromBase64String(fields[2])))throw new InvalidDataException();
        }
        return version;
    }
    internal static void Validate(FileStream file,Version version,string hash){
        using(var sha=SHA256.Create()){
            if(BitConverter.ToString(sha.ComputeHash(file)).Replace("-","")!=hash ||
               FileVersionInfo.GetVersionInfo(file.Name).FileVersion!=version.ToString())
                throw new InvalidDataException();
        }
    }
    internal static bool Allowed(Uri uri){
        return uri.Scheme=="https" && uri.IsDefaultPort && uri.UserInfo=="" &&
            (uri.IdnHost=="github.com" || uri.IdnHost=="release-assets.githubusercontent.com" ||
             uri.IdnHost=="objects.githubusercontent.com");
    }
    static void Download(string url,Stream output,int limit,CancellationToken token,Action<int> progress){
        Uri uri=new Uri(url);
        for(int i=0;i<=5 && Allowed(uri);i++){
            token.ThrowIfCancellationRequested();
            var request=WebRequest.CreateHttp(uri);
            request.AllowAutoRedirect=false;
            request.Timeout=25000;
            request.ReadWriteTimeout=30000;
            request.UserAgent="StudioBoard-OnlineSetup/1.0";
            using(token.Register(request.Abort))
            using(var response=(HttpWebResponse)request.GetResponse()){
                int code=(int)response.StatusCode;
                if(code>=300 && code<=399 && response.Headers["Location"]!=null){
                    uri=new Uri(uri,response.Headers["Location"]);
                    continue;
                }
                long size=response.ContentLength;
                if(code!=200 || size>limit)throw new InvalidDataException();
                using(var input=response.GetResponseStream()){
                    byte[] buffer=new byte[Math.Min(limit,81920)];
                    long total=0;
                    int n,last=-1;
                    while((n=input.Read(buffer,0,buffer.Length))>0){
                        token.ThrowIfCancellationRequested();
                        total+=n;
                        if(total>limit)throw new InvalidDataException();
                        output.Write(buffer,0,n);
                        int percent=size>0?(int)(total*100/size):0;
                        if(progress!=null && percent!=last){progress(Math.Min(100,percent));last=percent;}
                    }
                    if(total==0 || (size>=0 && size!=total))throw new InvalidDataException();
                }
                return;
            }
        }
        throw new InvalidDataException();
    }
    static int Run(bool verifyOnly,CancellationToken token,Action<string,int> report){
        string hash;
        Version version;
        using(var manifest=new MemoryStream()){
            Download(Releases+"latest/download/setup.sig",manifest,1024,token,null);
            version=Authenticate(Encoding.ASCII.GetString(manifest.ToArray()),out hash);
        }
        string tag="v"+version.ToString(3);
        string dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "StudioBoard","Setup-"+Guid.NewGuid().ToString("N"));
        string path=Path.Combine(dir,"StudioBoard-Setup.exe");
        Directory.CreateDirectory(dir);
        try{
            using(var file=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                Download(Releases+"download/"+tag+"/StudioBoard-Setup.exe",file,512*1024*1024,
                    token,p=>report("Downloading Studio Board "+tag+" from GitHub",p));
            }
            report("Verifying the installer",100);
            using(var file=File.OpenRead(path)){
                Validate(file,version,hash);
                token.ThrowIfCancellationRequested();
                if(verifyOnly)return 0;
                var info=new ProcessStartInfo(path){UseShellExecute=false,WorkingDirectory=dir};
                using(var setup=Process.Start(info)){
                    report("Setup is open",-1);
                    setup.WaitForExit();
                    return setup.ExitCode;
                }
            }
        }finally{
            try{File.Delete(path);Directory.Delete(dir);}catch(IOException){}catch(UnauthorizedAccessException){}
        }
    }
    [STAThread] static int Main(string[] args){
        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        if(args.Length==1 && args[0]=="--verify-only"){
            try{return Run(true,CancellationToken.None,(s,p)=>{});}
            catch(Exception e){Console.Error.WriteLine(e);return 1;}
        }
        Application.EnableVisualStyles();
        using(var cancel=new CancellationTokenSource())
        using(var form=new Form{
            Text="Studio Board Setup",StartPosition=FormStartPosition.CenterScreen,
            FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,
            Font=SystemFonts.MessageBoxFont,ClientSize=new Size(410,132),AutoScaleMode=AutoScaleMode.Dpi,
            AutoScaleDimensions=new SizeF(96,96),Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath)
        }){
            var status=new Label{Left=20,Top=20,Width=370,Height=24,Text="Checking GitHub for the latest release..."};
            var bar=new ProgressBar{Left=20,Top=51,Width=370,Height=10,Style=ProgressBarStyle.Marquee};
            var stop=new Button{Left=284,Top=80,Width=106,Height=32,Text="Cancel"};
            form.Controls.AddRange(new Control[]{status,bar,stop});
            int result=1;
            bool done=false;
            stop.Click+=(s,e)=>form.Close();
            form.FormClosing+=(s,e)=>{if(!done){e.Cancel=true;stop.Enabled=false;cancel.Cancel();}};
            form.Shown+=async (s,e)=>{
                Action<string,int> update=(message,value)=>{
                    if(value<0){form.Hide();return;}
                    status.Text=message;
                    if(value>0){bar.Style=ProgressBarStyle.Continuous;bar.Value=value;}
                };
                try{
                    cancel.CancelAfter(TimeSpan.FromMinutes(10));
                    result=await Task.Run(()=>Run(false,cancel.Token,(m,p)=>form.BeginInvoke(update,m,p)));
                }catch(Exception ex){
                    if(stop.Enabled)
                        MessageBox.Show(form,ex is InvalidDataException || ex is CryptographicException ?
                            "Studio Board could not verify this installer. Setup stopped." :
                            "Could not open the latest installer. Check your connection and try again, or use the offline installer from GitHub.",
                            form.Text,MessageBoxButtons.OK,MessageBoxIcon.Warning);
                }finally{done=true;form.Close();}
            };
            Application.Run(form);
            return result;
        }
    }
}
