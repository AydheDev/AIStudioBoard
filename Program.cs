using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
namespace StudioDesktop;
public sealed class StudioWindow : Form
{
    static readonly string Home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"StudioBoard","desktop");
    readonly WebView2 view = new() { Dock=DockStyle.Fill, DefaultBackgroundColor=Color.FromArgb(20,21,29) };
    Process worker = new();
    int engineRestarts;
    DateTime restartWindow;
    readonly NotifyIcon tray = new();
    bool background,quit;
    readonly HashSet<Guid> chats = new();
    void BringBack(){Show();WindowState=FormWindowState.Normal;Activate();}
    bool ready, exiting, running;
    string? pending;
    static readonly string PairFile=Path.Combine(Home,"pairing.bin");
    Pairing? pairing;
    string? candidate;
    string? pairingIssue;
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h,int attr,ref int value,int size);
    [STAThread] static void Main(string[] args)
    {
        // Isolated NSIS verification installs have no shortcuts or update channel.
        // Exercise the actual embedded engine and private runtimes without opening
        // a window, activating the installed instance or touching its profile.
        if(args.Length==2 && args[0]=="--verify-guest-engine" && Guid.TryParseExact(args[1],"D",out var testId)
           && File.Exists(Path.Combine(AppContext.BaseDirectory,"isolated-test.marker"))){
            var profile=Path.Combine(Path.GetTempPath(),"studio-acceptance-"+testId.ToString("D"));
            Directory.CreateDirectory(profile);
            var start=EngineStart(profile);
            using var engine=Process.Start(start)!;
            var output=engine.StandardOutput.BaseStream.CopyToAsync(Console.OpenStandardOutput());
            var errors=engine.StandardError.BaseStream.CopyToAsync(Console.OpenStandardError());
            _=Task.Run(async () => {
                try{await Console.OpenStandardInput().CopyToAsync(engine.StandardInput.BaseStream);}
                finally{engine.StandardInput.Close();}
            });
            engine.WaitForExit();
            Task.WaitAll(output,errors);
            Environment.ExitCode=engine.ExitCode;
            return;
        }
        if(args.FirstOrDefault()=="--install-release"){AutoUpdate.Install(args);return;}
        using var owned = new Mutex(true,@"Local\StudioBoard.Desktop.v2",out bool first);
        using var focus = new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\StudioBoard.Desktop.v2.Show");
        if(!first){focus.Set();return;}
        ApplicationConfiguration.Initialize();
        if(args.FirstOrDefault()=="--skip-update")AutoUpdate.Status="Update skipped · using installed version";
        else if(args.FirstOrDefault()=="--updated"){
            AutoUpdate.Status="Installed a verified update";
            try{
                using var key=Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\StudioBoard",true);
                if(string.Equals(key?.GetValue("InstallLocation") as string,Path.GetDirectoryName(Environment.ProcessPath),StringComparison.OrdinalIgnoreCase))
                    key?.SetValue("DisplayVersion",FileVersionInfo.GetVersionInfo(Environment.ProcessPath!).ProductVersion!.Split('+')[0]);
            }catch{/* The uninstall entry is optional for portable copies. */}
        }
        else if(CheckUpdates())return;
        using var window = new StudioWindow();
        using var tick = new System.Windows.Forms.Timer { Interval=300 };
        tick.Tick+=(_,_)=>{if(focus.WaitOne(0))window.BringBack();};
        tick.Start();
        Application.Run(window);
    }
    static bool CheckUpdates(){
        using var cancel=new CancellationTokenSource();
        string status="Checking GitHub for updates…";
        var check=Task.Run(()=>AutoUpdate.Check(cancel.Token,s=>Volatile.Write(ref status,s)));
        try{
            if(!check.Wait(750)){
                using var dialog=new Form{
                    Text="Studio Board",Icon=Icon.ExtractAssociatedIcon(Environment.ProcessPath!),
                    ClientSize=new Size(390,118),StartPosition=FormStartPosition.CenterScreen,
                    FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,
                    AutoScaleMode=AutoScaleMode.Dpi,AutoScaleDimensions=new SizeF(96,96)
                };
                var label=new Label{Left=18,Top=16,Width=356,Height=24,Text=status};
                var bar=new ProgressBar{Left=18,Top=46,Width=354,Height=6,Style=ProgressBarStyle.Marquee};
                var skip=new Button{Text="Skip this time",Top=69,Left=244,Width=128,Height=32};
                dialog.Controls.AddRange([label,bar,skip]);
                skip.Click+=(_,_)=>dialog.Close();
                dialog.FormClosing+=(_,e)=>{
                    if(!check.IsCompleted){e.Cancel=true;skip.Enabled=false;cancel.Cancel();}
                };
                using var timer=new System.Windows.Forms.Timer{Interval=100};
                timer.Tick+=(_,_)=>{
                    label.Text=Volatile.Read(ref status);
                    if(check.IsCompleted)dialog.Close();
                };
                timer.Start();
                dialog.ShowDialog();
            }
            return check.GetAwaiter().GetResult();
        }catch{AutoUpdate.Status="Update unavailable · using installed version";return false;}
    }
    public StudioWindow()
    {
        Text="Studio Board";
        Icon=Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        tray.Icon=Icon;tray.Text="Studio Board";tray.ContextMenuStrip=new ContextMenuStrip();
        tray.ContextMenuStrip.Items.Add("Open Studio Board",null,(_,_)=>BringBack());
        tray.ContextMenuStrip.Items.Add("Exit",null,(_,_)=>{quit=true;Close();quit=false;});
        tray.DoubleClick+=(_,_)=>BringBack();
        BackColor=view.DefaultBackgroundColor;
        MinimumSize=new Size(790,560);
        StartPosition=FormStartPosition.CenterScreen;
        var area=Screen.PrimaryScreen!.WorkingArea;
        ClientSize=new Size(Math.Min(area.Width-65,1280),Math.Min(area.Height-94,824));
        Controls.Add(view);
        Shown+=async (_,_)=>{
            try{
                int dark=1; DwmSetWindowAttribute(Handle,20,ref dark,4);
                Directory.CreateDirectory(Home);
                var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Home,"WebView2"));
                await view.EnsureCoreWebView2Async(env);
                var w=view.CoreWebView2;
                w.Settings.AreDevToolsEnabled=false;
                w.Settings.AreDefaultContextMenusEnabled=false;
                w.Settings.IsStatusBarEnabled=false;
                w.Settings.AreBrowserAcceleratorKeysEnabled=false;
                w.Settings.IsZoomControlEnabled=false;
                w.Settings.IsWebMessageEnabled=true;
                w.Settings.IsPasswordAutosaveEnabled=false;
                w.Settings.IsGeneralAutofillEnabled=false;
                w.NewWindowRequested+=(_,e)=>e.Handled=true;
                w.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
                w.NavigationStarting+=(_,e)=>{if(!e.Uri.StartsWith("data:text/html",StringComparison.OrdinalIgnoreCase)&&e.Uri!="about:blank")e.Cancel=true;};
                w.WebMessageReceived+=ProcessUi;
                StartEngine();
                w.NavigateToString(TextResource("app.html").Replace("/*live.css*/",TextResource("live.css")+"\n"+TextResource("studio.css")).Replace("/*live.js*/",TextResource("answers.cjs")+"\n"+TextResource("live.js")+"\n"+TextResource("studio.js")));
            }catch(Exception e){MessageBox.Show(this,"Could not open Studio Board. Check Node.js and Microsoft Edge WebView2.\n\n"+e.Message,Text,MessageBoxButtons.OK,MessageBoxIcon.Error);Close();}
        };
        FormClosing+=ClosingBoard;
    }
    static Stream Resource(string name)=>Assembly.GetExecutingAssembly().GetManifestResourceStream(name)!;
    static string TextResource(string name){using var reader=new StreamReader(Resource(name),Encoding.UTF8);return reader.ReadToEnd();}
    static string NodePath(){
        var bundled=Path.Combine(Path.GetDirectoryName(Environment.ProcessPath!)!,"runtime","node.exe");
        if(File.Exists(bundled))return bundled;
        foreach(var dir in new[]{Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles)+@"\nodejs"}.Concat((Environment.GetEnvironmentVariable("PATH")??"").Split(';'))){
            if(Path.IsPathFullyQualified(dir)&&File.Exists(Path.Combine(dir,"node.exe")))return Path.Combine(dir,"node.exe");
        }
        throw new FileNotFoundException("Install Node.js 24 or later to use the local agent connection.");
    }
    static ProcessStartInfo EngineStart(string profile)
    {
        string path=Path.Combine(profile,"engine.cjs");
        using(var script=Resource("engine.cjs"))
        using(var file=File.Create(path+".tmp"))script.CopyTo(file);
        File.Move(path+".tmp",path,true);
        var start=new ProcessStartInfo(NodePath()){
            UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=profile,RedirectStandardInput=true,RedirectStandardOutput=true,
            RedirectStandardError=true,StandardInputEncoding=new UTF8Encoding(false),StandardOutputEncoding=Encoding.UTF8
        };
        start.ArgumentList.Add(path);
        start.Environment["STUDIO_BOARD_DATA"]=profile;
        start.Environment["STUDIO_BOARD_CLI"]=Path.Combine(Path.GetDirectoryName(Environment.ProcessPath!)!,"runtime","codex","bin","codex.exe");
        return start;
    }
    async void RestartEngine(Process stopped)
    {
        if(exiting||worker!=stopped||IsDisposed)return;
        running=false;
        if(DateTime.UtcNow-restartWindow>TimeSpan.FromMinutes(5)){
            restartWindow=DateTime.UtcNow;
            engineRestarts=0;
        }
        if(++engineRestarts>3){
            if(ready)Post(new { type="disconnected",message="Task engine stopped repeatedly. Check the local runtime and reopen Studio Board." });
            return;
        }
        if(ready)Post(new { type="disconnected",message="Reconnecting the task engine and checking interrupted work…" });
        await Task.Delay(1500*engineRestarts);
        if(exiting||IsDisposed||worker!=stopped)return;
        stopped.Dispose();
        worker=new Process();
        try{StartEngine();}
        catch(Exception){
            if(!running)RestartEngine(worker);
        }
    }
    void StartEngine()
    {
        var process=worker;
        worker.StartInfo=EngineStart(Home);
        worker.EnableRaisingEvents=true;
        worker.OutputDataReceived+=(_,e)=>{if(e.Data!=null&&!exiting&&!IsDisposed)BeginInvoke(()=>{if(worker==process)Receive(e.Data);});};
        worker.ErrorDataReceived+=(_,_)=>{};
        worker.Exited+=(_,_)=>{if(!exiting&&!IsDisposed)BeginInvoke(()=>RestartEngine(process));};
        worker.Start();running=true;
        worker.BeginOutputReadLine();worker.BeginErrorReadLine();
        if(File.Exists(PairFile)){
            try{
                pairing=Pairing.Restore(File.ReadAllBytes(PairFile));
                SendPairing(pairing);
            }catch{pairingIssue="Could not restore the pairing for this Windows account. Sharing is off. Set up Devices again.";}
        }
    }
    void SendPairing(Pairing p)=>worker.StandardInput.WriteLine(JsonSerializer.Serialize(new {type="pair",p.folder,p.name,p.secret}));
    void Configure(JsonElement msg)
    {
        if(pairing!=null||candidate==null||!Directory.Exists(candidate))throw new ArgumentException("Choose a local synced folder first.");
        string name=msg.GetProperty("name").GetString()?.Trim()??"";
        bool join=msg.GetProperty("join").GetBoolean();
        var config=Pairing.Create(candidate,name,join?(msg.GetProperty("code").GetString()??""):null);
        File.WriteAllBytes(PairFile+".tmp",config.Protect());
        File.Move(PairFile+".tmp",PairFile,true);
        SendPairing(config);
        candidate=null;pairing=config;pairingIssue=null;
        Post(new {type="paired",code=join?"":config.Code()});
    }
    void Receive(string line)
    {
        if(exiting)return;
        try {
            using var m=JsonDocument.Parse(line);
            var msg=m.RootElement;
            string? type=msg.GetProperty("type").GetString();
            if(type=="board"){
                pending=line;
                background=msg.GetProperty("preferences").GetProperty("background").GetBoolean();
                tray.Visible=background||msg.GetProperty("preferences").GetProperty("notifications").GetBoolean();
                foreach(var j in msg.GetProperty("jobs").EnumerateArray())
                    if(j.GetProperty("saved").GetInt32()==1&&Guid.TryParse(j.GetProperty("thread").GetString(),out var id))chats.Add(id);
            }
            if(type=="monitor"){
                foreach(var row in msg.GetProperty("tasks").EnumerateArray())
                    if(row.TryGetProperty("chat",out var chat)&&Guid.TryParse(chat.GetString(),out var id))chats.Add(id);
            }
            if(type=="notice"&&tray.Visible)tray.ShowBalloonTip(4500,msg.GetProperty("title").GetString()??Text,msg.GetProperty("body").GetString()??Text,ToolTipIcon.Info);
            if(ready)view.CoreWebView2.PostWebMessageAsJson(line);
        } catch(JsonException){}
    }
    void Post(object value)=>view.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(value));
    void ProcessUi(object? sender,CoreWebView2WebMessageReceivedEventArgs e)
    {
        if(exiting)return;
        try {
            using var json=JsonDocument.Parse(e.WebMessageAsJson);
            var msg=json.RootElement;
            string? type=msg.GetProperty("type").GetString();
            if(type=="sync"){
                ready=true;
                using var key=Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run");
                Post(new {type="startup",updates=AutoUpdate.Status,enabled=key?.GetValue("StudioBoard")!=null});
                if(pending!=null)view.CoreWebView2.PostWebMessageAsJson(pending);
                if(pairingIssue!=null)Post(new {type="problem",message=pairingIssue});
                if(!running){Post(new {type="disconnected",message="Check your Node.js installation and restart Studio Board."});return;}
            }
            if(type=="guestEvidence"){
                if(Guid.TryParseExact(msg.GetProperty("id").GetString(),"D",out var evidenceId)){
                    var dir=Path.Combine(Home,"GuesthouseEvidence",evidenceId.ToString("D"));
                    if(Directory.Exists(dir))Process.Start(new ProcessStartInfo(dir){UseShellExecute=true});
                    else Post(new {type="problem",message="This evidence folder is no longer available."});
                }
                return;
            }
            if(type is "exportNotes" or "importNotes"){
                if(pending==null)return;
                using var board=JsonDocument.Parse(pending);
                var pid=msg.GetProperty("pid").GetString();
                var project=board.RootElement.GetProperty("projects").EnumerateArray().First(p=>p.GetProperty("id").GetString()==pid).GetProperty("name").GetString();
                if(type=="exportNotes"){
                    using var save=new SaveFileDialog{Title="Export approved project notes",FileName="Studio notes "+DateTime.Now.ToString("yyyy-MM-dd")+".json",Filter="JSON backup|*.json",DefaultExt="json",AddExtension=true,OverwritePrompt=true};
                    if(save.ShowDialog(this)!=DialogResult.OK)return;
                    var records=board.RootElement.GetProperty("memory").EnumerateArray().Where(r=>r.GetProperty("pid").GetString()==pid).ToArray();
                    var content=JsonSerializer.Serialize(new{format=1,project,records},new JsonSerializerOptions{WriteIndented=true});
                    if(Encoding.UTF8.GetByteCount(content)>32000000)throw new ArgumentException("This backup exceeds the 32 MB transfer limit.");
                    File.WriteAllText(save.FileName,content);
                    Post(new {type="accepted",action=type});return;
                }
                using var pick=new OpenFileDialog{Title="Import trusted project notes",Filter="JSON backup|*.json",CheckFileExists=true};
                if(pick.ShowDialog(this)!=DialogResult.OK)return;
                if(new FileInfo(pick.FileName).Length>32000000)throw new ArgumentException("Choose a backup up to 32 MB.");
                using var backup=JsonDocument.Parse(File.ReadAllText(pick.FileName));
                var archive=backup.RootElement;
                if(archive.GetProperty("format").GetInt32()!=1||archive.GetProperty("project").GetString()!=project)throw new ArgumentException("Choose a backup for "+project+".");
                var count=archive.GetProperty("records").GetArrayLength();
                if(MessageBox.Show(this,$"Merge up to {count} notes into {project}? Future agents can read the imported notes. Only continue if you trust this file.",Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes)
                    worker.StandardInput.WriteLine(JsonSerializer.Serialize(new{type,pid,archive}));
                return;
            }
            if(type=="chat"){
                if(!Guid.TryParse(msg.GetProperty("id").GetString(),out var id)||!chats.Contains(id))throw new ArgumentException("This local chat is unavailable.");
                try{Process.Start(new ProcessStartInfo("codex://threads/"+id.ToString("D")){UseShellExecute=true});}
                catch{Post(new {type="problem",message="Install ChatGPT desktop to open local Codex chats."});}
                return;
            }
            if(type=="startup"){
                using var key=Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run");
                bool enable=msg.GetProperty("enabled").GetBoolean();
                if(enable)key.SetValue("StudioBoard","\""+Environment.ProcessPath+"\"");
                else key.DeleteValue("StudioBoard",false);
                Post(new {type="startup",enabled=enable});return;
            }
            if(type=="pickSync"){
                using var dialog=new FolderBrowserDialog {UseDescriptionForTitle=true,Description="Choose a private folder already synced between your PCs",ShowNewFolderButton=true};
                if(dialog.ShowDialog(this)==DialogResult.OK){
                    var path=dialog.SelectedPath;
                    if(path.StartsWith(@"\\")||new DriveInfo(Path.GetPathRoot(path)!).DriveType==DriveType.Network)throw new ArgumentException("Choose a locally synced folder on this PC.");
                    candidate=path;Post(new {type="syncFolder",path});
                }
                return;
            }
            if(type=="pair"){Configure(msg);return;}
            if(type=="reveal"){
                if(pairing!=null)Post(new {type="paired",code=pairing.Code()});
                return;
            }
            if(type=="unpair"){
                File.Delete(PairFile);pairing=null;candidate=null;
                worker.StandardInput.WriteLine("{\"type\":\"unpair\"}");Post(new {type="unpaired"});return;
            }
            if(type=="pickProjectAccess"){
                using var select=new FolderBrowserDialog {UseDescriptionForTitle=true,Description="Choose the local Git project for Full access",ShowNewFolderButton=false};
                var selected=select.ShowDialog(this)==DialogResult.OK?select.SelectedPath:null;
                Post(new {type="projectAccessFolder",pid=msg.GetProperty("pid").GetString(),folder=selected});
                return;
            }
            if(type=="pick"){
                using var dialog=new FolderBrowserDialog {UseDescriptionForTitle=true,Description="Choose a local Git project",ShowNewFolderButton=false};
                if(dialog.ShowDialog(this)==DialogResult.OK)Post(new {type="folder",path=dialog.SelectedPath,name=Path.GetFileName(dialog.SelectedPath)});
                return;
            }
            if(type is "add" or "pilot" or "new" or "attachment" or "sync" or "cancel" or "move" or "settings" or "directorAccess" or "answerOwner" or "handoffWriter" or "retryWriter" or "cancelWriter" or "recheckGit" or "selectDirector" or "modelLearning" or "workOutcome" or "projectArchive" or "projectAutonomy" or "automation" or "probeAccess" or "projectAccess" or "gitPermissions" or "accessSetup" or "remember" or "restore" or "backup" or "lane" or "priority" or "pause" or "resume" or "approve" or "check" or "attach" or "adjust" or "guestList" or "guestBind" or "guestAction" or "guestAcceptance" or "testAction" or "relay" or "chatEffort" or "archive" or "steer" or "withdraw" or "recoverGoal" or "chatHistory" or "revise"){
                if(!running||worker.HasExited)throw new IOException();
                worker.StandardInput.WriteLine(msg.GetRawText());
            }
        }catch(ArgumentException err){Post(new {type="problem",message=err.Message});}
        catch{Post(new {type="problem",message="Could not send this request. Check local storage and reopen Studio Board to reconnect."});}
    }
    void ClosingBoard(object? sender,FormClosingEventArgs e)
    {
        if(exiting)return;
        if(!quit&&background&&running&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;Hide();return;}
        if(running&&pending!=null&&e.CloseReason==CloseReason.UserClosing){
            using var doc=JsonDocument.Parse(pending);
            if(new[]{"jobs","checks"}.Any(k=>doc.RootElement.GetProperty(k).EnumerateArray().Any(j=>j.GetProperty("status").GetString() is "running" or "queued" or "waiting")) &&
                MessageBox.Show(this,"Exiting pauses active turns and interrupts tests. Queued work can resume on the next launch. Exit?",Text,MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes){e.Cancel=true;return;}
        }
        exiting=true;
        if(running){
            try{worker.StandardInput.Close();if(!worker.WaitForExit(3500))worker.Kill(true);}catch(InvalidOperationException){}catch(IOException){}
        }
        tray.Dispose();worker.Dispose();
    }
}
