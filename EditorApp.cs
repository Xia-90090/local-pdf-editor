using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Collections.Generic;
using System.Diagnostics;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Win32;
[assembly: AssemblyTitle("PDF编辑")]
[assembly: AssemblyProduct("PDF编辑")]
[assembly: AssemblyVersion("1.8.1.0")]
class EditorApp {
 static string initial,root,origin,aiSession;static bool detachedWindow,testMode;static string transferInput;static HashSet<string> openPaths=new HashSet<string>(StringComparer.OrdinalIgnoreCase);class AiJob {public string id;public object request;public long expires;public bool delivered;public string result;}static Dictionary<string,AiJob> aiJobs=new Dictionary<string,AiJob>(); class Delivery {public string path;public bool delivered;} static Dictionary<string,Delivery> pending=new Dictionary<string,Delivery>(); static HttpListener listener; static Dictionary<string,string> files=new Dictionary<string,string>(); static JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=134217728}; static DateTime seen=DateTime.UtcNow;
 [STAThread] static void Main(string[] args){Application.EnableVisualStyles();try{
 if(args.Length==3&&args[0]=="--test-connect"){ConnectCodex(args[1],args[2]);return;}
 if(args.Length>3&&args[0]=="--test-delivery"){File.WriteAllText(args[3],DeliverTo(args[1],args[2]).ToString());return;}
 if(args.Length>1&&args[0]=="--test-shortcut"){try{CreateShortcut(args[1],Assembly.GetExecutingAssembly().Location);}catch(Exception e){File.WriteAllText(args[1]+".error",e.ToString());Environment.ExitCode=1;}return;}
 if((args.Length>0&&args[0]=="--install") || (args.Length==0 && Path.GetFileName(Assembly.GetExecutingAssembly().Location).StartsWith("LocalPDFEditor-Setup",StringComparison.OrdinalIgnoreCase))){Install();return;}
 if(args.Length>0&&args[0]=="--uninstall"){Uninstall();return;}
 bool test=args.Length>1&&(args[0]=="--test-server"||args[0]=="--test-transfer");testMode=test;if(test)testDirectory=Path.GetDirectoryName(Path.GetFullPath(args[1]));detachedWindow=args.Length>1&&(args[0]=="--detached"||args[0]=="--test-transfer");if(detachedWindow){string source=args[0]=="--test-transfer"?args[2]:args[1];transferInput=File.ReadAllText(source);File.Delete(source);}
 System.Threading.Mutex startup=null;if(!test&&!detachedWindow){startup=new System.Threading.Mutex(false,"Local\\LocalPDFEditor.Startup");try{startup.WaitOne();}catch(System.Threading.AbandonedMutexException){}}
 if(test&&!detachedWindow&&args.Length>2)initial=Path.GetFullPath(args[2]);if(!test&&!detachedWindow&&args.Length>0){initial=Path.GetFullPath(args[0]);if(!File.Exists(initial)||!initial.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))throw new Exception("请选择现有的 PDF 文件。");}
 if(!test&&initial!=null){AllowSetForegroundWindow(-1);if(ForwardToRunning(initial)){startup.ReleaseMutex();startup.Dispose();return;}}
 string edge=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),@"Microsoft\Edge\Application\msedge.exe");if(!File.Exists(edge))edge=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),@"Microsoft\Edge\Application\msedge.exe");if(!File.Exists(edge))throw new Exception("此应用需要 Microsoft Edge。请先安装 Edge。");
 var tcp=new TcpListener(IPAddress.Loopback,0);tcp.Start();int port=((IPEndPoint)tcp.LocalEndpoint).Port;tcp.Stop();origin="http://127.0.0.1:"+port;root="/"+Guid.NewGuid().ToString("N")+"/";listener=new HttpListener();listener.Prefixes.Add(origin+"/");listener.Start();
 if(!test){Directory.CreateDirectory(SessionDirectory());aiSession=Path.Combine(SessionDirectory(),Process.GetCurrentProcess().Id+".json");if(initial!=null)openPaths.Add(initial);WriteSession();
 foreach(string file in Directory.GetFiles(SessionDirectory(),"*.json")){
   try{
     int pid;
     if(Int32.TryParse(Path.GetFileNameWithoutExtension(file),out pid)&&Exited(pid)&&File.GetLastWriteTimeUtc(file)<DateTime.UtcNow.AddHours(-1))File.Delete(file);
   }catch{}
 }
 if(startup!=null){startup.ReleaseMutex();startup.Dispose();startup=null;}}
 if(test)File.WriteAllText(args[1],origin+root);else {string profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"LocalPDFEditor","BrowserProfile");Process.Start(new ProcessStartInfo(edge,"--app=\""+origin+root+"\" --start-maximized --no-first-run --user-data-dir=\""+profile+"\""){UseShellExecute=false});}

 var timer=new System.Threading.Timer(_=>{if((DateTime.UtcNow-seen).TotalMinutes>3)try{listener.Stop();}catch{}},null,30000,30000);
 while(listener.IsListening){HttpListenerContext c;try{c=listener.GetContext();}catch{break;}try{Handle(c);}catch(Exception e){try{Reply(c,500,json.Serialize(new {error=e.Message}),"application/json");}catch{}}}timer.Dispose();listener.Close();foreach(var job in ocrJobs.Values){try{if(!job.process.HasExited)job.process.Kill();job.process.WaitForExit(3000);job.process.Dispose();Directory.Delete(job.directory,true);}catch{}}if(aiSession!=null&&File.Exists(aiSession))File.Delete(aiSession);
 }catch(Exception e){if(args.Length>1&&args[0]=="--test-server")File.WriteAllText(args[1]+".error",e.ToString());else {string folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"LocalPDFEditor");try{Directory.CreateDirectory(folder);File.WriteAllText(Path.Combine(folder,"error.log"),e.ToString());}catch{}while(e.InnerException!=null)e=e.InnerException;MessageBox.Show("操作未完成："+e.Message+"\n详细信息："+Path.Combine(folder,"error.log"),"PDF编辑",MessageBoxButtons.OK,MessageBoxIcon.Error);}}}

 [System.Runtime.InteropServices.DllImport("user32.dll")]static extern bool AllowSetForegroundWindow(int processId);
 [System.Runtime.InteropServices.DllImport("user32.dll")]static extern bool ShowWindow(IntPtr h,int command);
 delegate bool EnumWindowCallback(IntPtr h,IntPtr state);
 [System.Runtime.InteropServices.DllImport("user32.dll")]static extern bool EnumWindows(EnumWindowCallback callback,IntPtr state);
 static void ActivateEditor(){string expected="PDF编辑 · "+root.Trim('/');EnumWindows((h,p)=>{var t=new StringBuilder(512);GetWindowText(h,t,t.Capacity);if(t.ToString()==expected){editorWindow=h;RaiseWindow(h);WriteSession();return false;}return true;},IntPtr.Zero);}
 [System.Runtime.InteropServices.DllImport("user32.dll")]static extern bool BringWindowToTop(IntPtr h);
 [System.Runtime.InteropServices.DllImport("user32.dll")]static extern bool AttachThreadInput(uint from,uint to,bool attach);
 [System.Runtime.InteropServices.DllImport("kernel32.dll")]static extern uint GetCurrentThreadId();
 static void RaiseWindow(IntPtr h){if(h==IntPtr.Zero||!IsWindow(h))return;ShowWindow(h,9);BringWindowToTop(h);if(SetForegroundWindow(h))return;uint ignored;uint foreground=GetWindowThreadProcessId(GetForegroundWindow(),out ignored),current=GetCurrentThreadId();bool attached=foreground!=0&&foreground!=current&&AttachThreadInput(current,foreground,true);try{BringWindowToTop(h);SetForegroundWindow(h);}finally{if(attached)AttachThreadInput(current,foreground,false);}}
 static IntPtr editorWindow=IntPtr.Zero;
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsWindow(IntPtr hWnd);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr hWnd);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool EnableWindow(IntPtr hWnd,bool enable);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
 [System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd,StringBuilder text,int count);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd,out uint processId);
 static void RememberEditorWindow(){IntPtr h=GetForegroundWindow();if(h==IntPtr.Zero)return;var title=new StringBuilder(512);GetWindowText(h,title,title.Capacity);if(!title.ToString().StartsWith("PDF编辑",StringComparison.Ordinal))return;uint id;GetWindowThreadProcessId(h,out id);try{if(Process.GetProcessById((int)id).ProcessName.Equals("msedge",StringComparison.OrdinalIgnoreCase))editorWindow=h;}catch{}}
 // The real Edge app HWND owns the common dialog. Windows handles disabled-owner
 // clicks by activating/flashing its modal popup instead of closing the PDF window.
 sealed class EditorDialogOwner:IWin32Window,IDisposable {
  readonly IntPtr handle;readonly bool enabled;
  public EditorDialogOwner(){RememberEditorWindow();handle=editorWindow;if(handle==IntPtr.Zero||!IsWindow(handle))throw new Exception("请回到 PDF编辑 窗口后重试另存为。");enabled=IsWindowEnabled(handle);SetForegroundWindow(handle);EnableWindow(handle,false);}
  public IntPtr Handle {get{return handle;}}
  public void Dispose(){if(IsWindow(handle)){if(enabled)EnableWindow(handle,true);SetForegroundWindow(handle);}}
 }

  static string TomlString(string value){return json.Serialize(value);}
 static bool ConnectCodex(string testHome=null,string testLocal=null){string home=testHome??Environment.GetEnvironmentVariable("CODEX_HOME");if(String.IsNullOrEmpty(home))home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".codex");string local=testLocal??Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);string dir=Path.Combine(local,"LocalPDFEditor","CodexBridge-1.8.1");Directory.CreateDirectory(dir);string exe=Path.Combine(dir,"PdfMcp.exe");byte[] bytes;using(var resource=Assembly.GetExecutingAssembly().GetManifestResourceStream("PdfMcp.exe"))using(var memory=new MemoryStream()){resource.CopyTo(memory);bytes=memory.ToArray();}bool same=File.Exists(exe)&&Convert.ToBase64String(System.Security.Cryptography.SHA256.Create().ComputeHash(File.ReadAllBytes(exe)))==Convert.ToBase64String(System.Security.Cryptography.SHA256.Create().ComputeHash(bytes));if(!same)File.WriteAllBytes(exe,bytes);
 Directory.CreateDirectory(home);string config=Path.Combine(home,"config.toml"),original=File.Exists(config)?File.ReadAllText(config):"";var output=new StringBuilder();bool skip=false;foreach(string line in original.Replace("\r\n","\n").Split('\n')){if(System.Text.RegularExpressions.Regex.IsMatch(line,@"^\s*\[")){skip=System.Text.RegularExpressions.Regex.IsMatch(line,@"^\s*\[mcp_servers\.(?:local_pdf_editor|""local_pdf_editor""|'local_pdf_editor')(?:\.|\])");}if(!skip)output.AppendLine(line);}while(output.Length>0&&(output[output.Length-1]=='\r'||output[output.Length-1]=='\n'))output.Length--;if(output.Length>0)output.AppendLine();output.AppendLine("[mcp_servers.local_pdf_editor]");output.AppendLine("command = "+TomlString(exe));output.AppendLine("startup_timeout_sec = 10");output.AppendLine("tool_timeout_sec = 45");output.AppendLine("[mcp_servers.local_pdf_editor.env]");output.AppendLine("PDF_EDITOR_SESSION_DIR = "+TomlString(Path.Combine(local,"LocalPDFEditor","ai-sessions")));if(original.Replace("\r\n","\n").TrimEnd()==output.ToString().Replace("\r\n","\n").TrimEnd())return !same;string temp=config+"."+Guid.NewGuid().ToString("N")+".tmp";File.WriteAllText(temp,output.ToString(),new UTF8Encoding(false));try{if(File.Exists(config))File.Replace(temp,config,config+".pdf-editor-backup-"+DateTime.Now.ToString("yyyyMMddHHmmssfff"));else File.Move(temp,config);}finally{if(File.Exists(temp))File.Delete(temp);}return true;}

 static Dictionary<string,object> transferEnvelope;static string testDirectory;
 class TransferJob {public bool acknowledged,cancelled;public DateTime expires;public string file;}
 static Dictionary<string,TransferJob> transfers=new Dictionary<string,TransferJob>();
 static bool TransferRoute(HttpListenerContext c,string route){
 if(route=="initial-transfer"){if(transferInput==null){Reply(c,200,"null","application/json");return true;}transferEnvelope=json.Deserialize<Dictionary<string,object>>(transferInput);var payload=(Dictionary<string,object>)transferEnvelope["payload"];var saved=(Dictionary<string,object>)payload["saved"];foreach(var obj in (System.Collections.IEnumerable)saved["handles"]){if(obj==null)continue;var h=(Dictionary<string,object>)obj;string path=Convert.ToString(h["path"]);h["token"]=RegisterFile(path);}Reply(c,200,json.Serialize(payload),"application/json");return true;}
 if(c.Request.HttpMethod!="POST"&&route!="detach-status")return false;
 if(route=="detach"){string payload;using(var r=new StreamReader(c.Request.InputStream))payload=r.ReadToEnd();if(payload.Length>120000000)throw new Exception("此文档太大，暂不能拖出窗口");string id=Guid.NewGuid().ToString("N"),dir=testMode?testDirectory:Path.Combine(SessionDirectory(),"transfers");Directory.CreateDirectory(dir);string file=Path.Combine(dir,id+".json");var job=new TransferJob{file=file,expires=DateTime.UtcNow.AddSeconds(60)};transfers[id]=job;File.WriteAllText(file,json.Serialize(new {payload=json.DeserializeObject(payload),callback=origin+root+"detach-ack?id="+id}));if(!testMode)Process.Start(new ProcessStartInfo(Assembly.GetExecutingAssembly().Location,"--detached \""+file+"\""){UseShellExecute=false});Reply(c,200,json.Serialize(new {id=id,testFile=testMode?file:null}),"application/json");return true;}
 if(route=="detach-status"||route=="detach-ack"||route=="detach-cancel"){string id=c.Request.QueryString["id"];if(id==null||!transfers.ContainsKey(id))throw new Exception("窗口迁移已失效");var job=transfers[id];if(!job.acknowledged&&DateTime.UtcNow>job.expires)job.cancelled=true;if(route=="detach-cancel"&&!job.acknowledged)job.cancelled=true;if(route=="detach-ack"&&!job.cancelled)job.acknowledged=true;if(job.cancelled&&File.Exists(job.file))File.Delete(job.file);Reply(c,200,json.Serialize(new {acknowledged=job.acknowledged,cancelled=job.cancelled}),"application/json");return true;}
 if(route=="transfer-complete"){if(transferEnvelope==null)throw new Exception("没有待迁移文档");var response=LocalCall(Convert.ToString(transferEnvelope["callback"]),"POST",null);if(!(bool)response["acknowledged"])throw new Exception("迁移已取消，文件仍在原窗口");transferInput=null;Reply(c,200,"{}","application/json");return true;}
 return false;
 }

 class OcrJob {public Process process;public string directory;public DateTime started;}
 static Dictionary<string,OcrJob> ocrJobs=new Dictionary<string,OcrJob>();
 static bool OcrRoute(HttpListenerContext c,string route){if(!route.StartsWith("ocr/"))return false;
 if(route=="ocr/start"&&c.Request.HttpMethod=="POST"){long imageLength;if(Int64.TryParse(c.Request.Headers["Content-Length"],out imageLength)&&imageLength>40000000)throw new Exception("页面图像过大，请降低分辨率后重试");if(ocrJobs.Count>3)throw new Exception("文字识别任务过多，请稍后重试");string id=Guid.NewGuid().ToString("N"),dir=Path.Combine(Path.GetTempPath(),"LocalPDFEditor-OCR-"+id);Directory.CreateDirectory(dir);string script=Path.Combine(dir,"ocr.ps1"),input=Path.Combine(dir,"input.png"),output=Path.Combine(dir,"output.json");using(var r=Assembly.GetExecutingAssembly().GetManifestResourceStream("ocr.ps1"))using(var f=File.Create(script))r.CopyTo(f);using(var f=File.Create(input))c.Request.InputStream.CopyTo(f);var info=new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System),@"WindowsPowerShell\v1.0\powershell.exe"),"-NoProfile -NonInteractive -ExecutionPolicy Bypass -File \""+script+"\" -InputFile \""+input+"\" -OutputFile \""+output+"\""){UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden};var process=Process.Start(info);ocrJobs[id]=new OcrJob{process=process,directory=dir,started=DateTime.UtcNow};Reply(c,200,json.Serialize(new {id=id}),"application/json");return true;}
 string key=c.Request.QueryString["id"];if(key==null||!ocrJobs.ContainsKey(key))throw new Exception("识别任务已结束");var job=ocrJobs[key];bool cancel=route=="ocr/cancel"||DateTime.UtcNow-job.started>TimeSpan.FromMinutes(2);if(cancel&&!job.process.HasExited)job.process.Kill();if(!cancel&&!job.process.HasExited){Reply(c,200,"null","application/json");return true;}string result=Path.Combine(job.directory,"output.json"),value=cancel?"{\"ok\":false,\"error\":\"文字识别已取消或超时\"}":File.Exists(result)?File.ReadAllText(result):"{\"ok\":false,\"error\":\"本地OCR启动失败，请确认Windows文字识别组件可用\"}";job.process.WaitForExit(3000);job.process.Dispose();ocrJobs.Remove(key);try{Directory.Delete(job.directory,true);}catch{}Reply(c,200,value,"application/json");return true;}

 static string RegisterFile(string path){string id=Guid.NewGuid().ToString("N");files[id]=path;return id;}
 static void Reply(HttpListenerContext c,int status,string text,string type){ReplyBytes(c,status,Encoding.UTF8.GetBytes(text),type);}
 static void ReplyBytes(HttpListenerContext c,int status,byte[] b,string type){c.Response.StatusCode=status;c.Response.ContentType=type;c.Response.Headers["Cache-Control"]="no-store";c.Response.Headers["X-Content-Type-Options"]="nosniff";c.Response.ContentLength64=b.Length;c.Response.OutputStream.Write(b,0,b.Length);c.Response.Close();}

 static readonly string draftOwner=Process.GetCurrentProcess().Id+"-"+Guid.NewGuid().ToString("N");
 static bool Exited(int pid){
   try{using(var process=Process.GetProcessById(pid))return process.HasExited;}
   catch(ArgumentException){return true;}catch{return false;}
 }
 static void DraftRoute(HttpListenerContext c,string route){
   string dir=Path.Combine(testMode?testDirectory:Path.GetDirectoryName(SessionDirectory()),"Recovery");
   Directory.CreateDirectory(dir);
   if(route=="draft/list"){
     var list=new List<string>();
     foreach(string file in Directory.GetFiles(dir,"*.draft")){
       string id=Path.GetFileNameWithoutExtension(file);
       int pid;
       if(Int32.TryParse(id.Split('-')[0],out pid)&&Exited(pid))list.Add(id);
     }
     Reply(c,200,json.Serialize(list),"application/json");return;
   }
   string key=c.Request.QueryString["id"]??"";
   bool write=route=="draft/save"||route=="draft/clear";
   if(!System.Text.RegularExpressions.Regex.IsMatch(key,write?@"^\d+$":@"^\d+-[a-f0-9]{32}-\d+$"))throw new Exception("无效草稿");
   string path=Path.Combine(dir,(write?draftOwner+"-":"")+key+".draft");
   if(route=="draft/read"){ReplyBytes(c,200,File.ReadAllBytes(path),"application/json");return;}
   if(c.Request.HttpMethod!="POST")throw new Exception("无效操作");
   if(route=="draft/save"){
     string tmp=path+".tmp";
     try{
       using(var output=File.Create(tmp))c.Request.InputStream.CopyTo(output);
       if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
     }finally{if(File.Exists(tmp))File.Delete(tmp);}
   }else if(route=="draft/clear"||route=="draft/discard")File.Delete(path);
   Reply(c,200,"{}","application/json");
 }
 static void Handle(HttpListenerContext c){RememberEditorWindow();string path=c.Request.Url.AbsolutePath;if(c.Request.Url.Host!="127.0.0.1"||!path.StartsWith(root,StringComparison.Ordinal)|| (c.Request.Headers["Origin"]!=null&&c.Request.Headers["Origin"]!=origin)){Reply(c,403,"Forbidden","text/plain");return;}string route=path.Substring(root.Length);if(route==""||route=="window-state"||route=="ai/poll"||route=="pending"||route=="initial")seen=DateTime.UtcNow;
 if(route==""){using(var sr=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("Editor.html"),Encoding.UTF8))Reply(c,200,sr.ReadToEnd(),"text/html; charset=utf-8");return;}
 if(route.StartsWith("draft/")){DraftRoute(c,route);return;}
 if(OcrRoute(c,route))return;if(TransferRoute(c,route))return;
 if(route=="signatures"){string folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"LocalPDFEditor");string store=Path.Combine(folder,"signatures.json");if(c.Request.HttpMethod=="POST"){using(var sr=new StreamReader(c.Request.InputStream)){string value=sr.ReadToEnd();json.DeserializeObject(value);Directory.CreateDirectory(folder);File.WriteAllText(store,value,Encoding.UTF8);}}Reply(c,200,File.Exists(store)?File.ReadAllText(store):"[]","application/json");return;}
 
 if(route.StartsWith("ai/")){
 long now=(long)(DateTime.UtcNow-new DateTime(1970,1,1)).TotalMilliseconds;var expired=new List<string>();foreach(var pair in aiJobs)if(pair.Value.expires+10000<now)expired.Add(pair.Key);foreach(string key in expired)aiJobs.Remove(key);
 if(route=="ai/submit"&&c.Request.HttpMethod=="POST"){if(aiJobs.Count>=32)throw new Exception("连接请求过多");using(var reader=new StreamReader(c.Request.InputStream)){string body=reader.ReadToEnd();if(body.Length>200000)throw new Exception("请求过大");var job=new AiJob{id=Guid.NewGuid().ToString("N"),request=json.DeserializeObject(body),expires=now+20000};aiJobs[job.id]=job;Reply(c,200,json.Serialize(new {id=job.id}),"application/json");}return;}
 if(route=="ai/poll"){foreach(var pair in aiJobs){var job=pair.Value;if(!job.delivered&&job.expires>now){job.delivered=true;Reply(c,200,json.Serialize(new {id=job.id,request=job.request,expires=job.expires}),"application/json");return;}}Reply(c,200,"null","application/json");return;}
 if(route.StartsWith("ai/result/")){string id=route.Substring(10);if(!aiJobs.ContainsKey(id)){Reply(c,404,"Unknown request","text/plain");return;}var job=aiJobs[id];if(c.Request.HttpMethod=="POST"){using(var reader=new StreamReader(c.Request.InputStream)){job.result=reader.ReadToEnd();}Reply(c,200,"{}","application/json");return;}if(job.result!=null){Reply(c,200,job.result,"application/json");aiJobs.Remove(id);}else Reply(c,200,now>job.expires?"{\"ok\":false,\"error\":\"请求超时，请检查编辑器状态；编辑请求请先重新读取确认结果，不要盲目重试\"}":"null","application/json");return;}
 Reply(c,404,"Unknown AI route","text/plain");return;
 }
if(route=="window-closed"&&c.Request.HttpMethod=="POST"){if(aiSession!=null&&File.Exists(aiSession))File.Delete(aiSession);seen=DateTime.UtcNow.AddMinutes(-4);Reply(c,200,"{}","application/json");return;}
 if(route=="has-file"){string file=c.Request.QueryString["path"];Reply(c,200,json.Serialize(new {open=file!=null&&openPaths.Contains(file)}),"application/json");return;}
 if(route=="window-state"&&c.Request.HttpMethod=="POST"){using(var r=new StreamReader(c.Request.InputStream)){var paths=json.Deserialize<string[]>(r.ReadToEnd());openPaths=new HashSet<string>(paths,StringComparer.OrdinalIgnoreCase);WriteSession();}Reply(c,200,"{}","application/json");return;}
 if(route=="activate"&&c.Request.HttpMethod=="POST"){ActivateEditor();Reply(c,200,"{}","application/json");return;}
 if(route=="ping"){Reply(c,200,"{}","application/json");return;}
 if(route=="pending"){DrainInbox();var incoming=new List<object>();foreach(var item in pending){if(item.Value.delivered)continue;string file=item.Value.path;incoming.Add(new {name=Path.GetFileName(file),path=Path.GetFullPath(file),token=RegisterFile(file)});item.Value.delivered=true;}Reply(c,200,json.Serialize(incoming),"application/json");return;}
 if(route.StartsWith("delivery/")){string id=route.Substring(9);Reply(c,200,json.Serialize(new {delivered=pending.ContainsKey(id)&&pending[id].delivered}),"application/json");return;}
 if(route=="initial"){if(initial==null)Reply(c,200,"null","application/json");else{Reply(c,200,json.Serialize(new {name=Path.GetFileName(initial),path=Path.GetFullPath(initial),token=RegisterFile(initial)}),"application/json");initial=null;}return;}
 if(route.StartsWith("file/")){string id=route.Substring(5);if(!files.ContainsKey(id)){Reply(c,404,"Not found","text/plain");return;}ReplyBytes(c,200,File.ReadAllBytes(files[id]),"application/pdf");return;}
 if(c.Request.HttpMethod!="POST"){Reply(c,405,"Method not allowed","text/plain");return;}
 if(route=="connect-codex"){bool changed=ConnectCodex();WriteSession();Reply(c,200,json.Serialize(new {configurationChanged=changed}),"application/json");return;}
 if(route=="route-file"){using(var reader=new StreamReader(c.Request.InputStream)){string file=reader.ReadToEnd();Reply(c,200,json.Serialize(new {forwarded=QueueFile(file,true)}),"application/json");}return;}
 if(route=="incoming"){using(var reader=new StreamReader(c.Request.InputStream)){string file=reader.ReadToEnd();if(!File.Exists(file)||!file.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase)){Reply(c,400,"Invalid PDF","text/plain");return;}string ticket=Guid.NewGuid().ToString("N");pending[ticket]=new Delivery{path=file};Reply(c,200,json.Serialize(new {ticket=ticket}),"application/json");}return;}
 if(route.StartsWith("cancel/")){string id=route.Substring(7);bool delivered=pending.ContainsKey(id)&&pending[id].delivered;pending.Remove(id);Reply(c,200,json.Serialize(new {delivered=delivered}),"application/json");return;}
 if(route=="exit"){Reply(c,200,"{}","application/json");listener.Stop();return;}
 if(route=="open"){using(var owner=new Form(){TopMost=true,ShowInTaskbar=false,Opacity=0})using(var d=new OpenFileDialog(){Filter="PDF 文件|*.pdf",CheckFileExists=true,Multiselect=c.Request.QueryString["multiple"]=="1"}){owner.Show();if(d.ShowDialog(owner)!=DialogResult.OK){Reply(c,200,"null","application/json");return;}if(d.Multiselect){var list=new List<object>();foreach(string file in d.FileNames)list.Add(new {name=Path.GetFileName(file),path=Path.GetFullPath(file),token=RegisterFile(file)});Reply(c,200,json.Serialize(list),"application/json");}else Reply(c,200,json.Serialize(new {name=Path.GetFileName(d.FileName),path=Path.GetFullPath(d.FileName),token=RegisterFile(d.FileName)}),"application/json");}return;}
 if(route=="save-as"){string name=c.Request.QueryString["name"]??"文档.pdf";using(var owner=new EditorDialogOwner())using(var d=new SaveFileDialog(){Filter="PDF 文件|*.pdf",DefaultExt="pdf",AddExtension=true,OverwritePrompt=true,FileName=Path.GetFileName(name)}){if(d.ShowDialog(owner)!=DialogResult.OK){Reply(c,200,"null","application/json");return;}Reply(c,200,json.Serialize(new {name=Path.GetFileName(d.FileName),path=Path.GetFullPath(d.FileName),token=RegisterFile(d.FileName)}),"application/json");}return;}
 if(route.StartsWith("write/")){string id=route.Substring(6);if(!files.ContainsKey(id)){Reply(c,404,"Not found","text/plain");return;}string dest=files[id],temp=dest+"."+Guid.NewGuid().ToString("N")+".tmp";try{using(var output=File.Create(temp))c.Request.InputStream.CopyTo(output);if(File.Exists(dest))File.Replace(temp,dest,null);else File.Move(temp,dest);}finally{if(File.Exists(temp))File.Delete(temp);}Reply(c,200,"{}","application/json");return;}Reply(c,404,"Not found","text/plain");}

 static Dictionary<string,object> LocalCall(string address,string method,string body,int timeout=800){var url=new Uri(address);if(url.Host!="127.0.0.1"||url.Scheme!="http")throw new Exception("Invalid local URL");using(var client=new TcpClient()){if(!client.ConnectAsync(IPAddress.Loopback,url.Port).Wait(timeout))throw new TimeoutException();client.ReceiveTimeout=timeout;client.SendTimeout=timeout;byte[] bytes=Encoding.UTF8.GetBytes(body??""),head=Encoding.ASCII.GetBytes(method+" "+url.PathAndQuery+" HTTP/1.1\r\nHost: "+url.Authority+"\r\nContent-Length: "+bytes.Length+"\r\nConnection: close\r\n\r\n");var stream=client.GetStream();stream.Write(head,0,head.Length);stream.Write(bytes,0,bytes.Length);using(var reader=new StreamReader(stream)){string reply=reader.ReadToEnd();int split=reply.IndexOf("\r\n\r\n");if(!reply.StartsWith("HTTP/1.1 200 ")||split<0)throw new Exception("Local request failed");return new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(reply.Substring(split+4));}}}

 sealed class RunningEditor {public string url;public string version;public DateTime started;public int pid;public long hwnd;public bool mainWindow,inbox;public string[] paths;}
 static string SessionDirectory(){return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"LocalPDFEditor","ai-sessions");}
 static string InboxDirectory(int pid){return Path.Combine(SessionDirectory(),"inbox-"+pid);}
 static string lastSessionJson;
 static void WriteSession(){if(aiSession==null)return;var value=json.Serialize(new {url=origin+root,pid=Process.GetCurrentProcess().Id,version="1.8.1",startedUtcTicks=Process.GetCurrentProcess().StartTime.ToUniversalTime().Ticks.ToString(),transport=2,mainWindow=!detachedWindow,hwnd=editorWindow.ToInt64(),paths=new List<string>(openPaths)});if(value==lastSessionJson&&File.Exists(aiSession))return;string temp=aiSession+".tmp";File.WriteAllText(temp,value);if(File.Exists(aiSession))File.Replace(temp,aiSession,null);else File.Move(temp,aiSession);lastSessionJson=value;}
 static List<RunningEditor> ReadRunningEditors(string directory){var result=new List<RunningEditor>();if(!Directory.Exists(directory))return result;foreach(string entry in Directory.GetFiles(directory,"*.json")){try{var info=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(File.ReadAllText(entry));int pid=Convert.ToInt32(info["pid"]);using(var process=Process.GetProcessById(pid)){if(process.HasExited)continue;string exe=process.MainModule.FileName;if(!Path.GetFileName(exe).Equals(Path.GetFileName(Assembly.GetExecutingAssembly().Location),StringComparison.OrdinalIgnoreCase))continue;DateTime started=process.StartTime.ToUniversalTime();if(info.ContainsKey("startedUtcTicks")&&Convert.ToString(info["startedUtcTicks"])!=started.Ticks.ToString())continue;var url=new Uri((string)info["url"]);if(url.Host!="127.0.0.1"||url.Scheme!="http")continue;long hwnd=info.ContainsKey("hwnd")?Convert.ToInt64(info["hwnd"]):0;if(hwnd!=0&&!IsWindow(new IntPtr(hwnd)))continue;var paths=new List<string>();if(info.ContainsKey("paths"))foreach(var p in (System.Collections.IEnumerable)info["paths"])paths.Add(Convert.ToString(p));result.Add(new RunningEditor{url=url.ToString(),pid=pid,version=Convert.ToString(info["version"]),started=started,inbox=info.ContainsKey("transport")&&Convert.ToInt32(info["transport"])>=2,mainWindow=!info.ContainsKey("mainWindow")||(bool)info["mainWindow"],hwnd=info.ContainsKey("hwnd")?Convert.ToInt64(info["hwnd"]):0,paths=paths.ToArray()});}}catch{}}result.Sort((a,b)=>a.started.CompareTo(b.started));return result;}
 static bool QueueFile(string file,bool fromEditor,string directory=null){if(testMode&&fromEditor)return false;string registry=directory??SessionDirectory();var editors=ReadRunningEditors(registry);if(editors.Count==0)return false;string full=Path.GetFullPath(file);var target=editors.Find(e=>Array.Exists(e.paths,p=>p.Equals(full,StringComparison.OrdinalIgnoreCase)))??editors.Find(e=>e.mainWindow)??editors[0];if(fromEditor&&target.pid==Process.GetCurrentProcess().Id)return false;if(!target.inbox){try{LocalCall(target.url+"incoming","POST",full);return true;}catch{return false;}}string dir=Path.Combine(registry,"inbox-"+target.pid);Directory.CreateDirectory(dir);string name=Path.Combine(dir,Guid.NewGuid().ToString("N"));File.WriteAllText(name+".tmp",json.Serialize(new {path=full,startedUtcTicks=target.started.Ticks.ToString()}));File.Move(name+".tmp",name+".json");IntPtr h=new IntPtr(target.hwnd);if(h!=IntPtr.Zero&&IsWindow(h))RaiseWindow(h);return true;}
 static bool ForwardToRunning(string file){return QueueFile(file,false);}
 static void DrainInbox(){string dir=InboxDirectory(Process.GetCurrentProcess().Id);if(!Directory.Exists(dir))return;foreach(string file in Directory.GetFiles(dir,"*.json")){try{var item=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file));if(Convert.ToString(item["startedUtcTicks"])==Process.GetCurrentProcess().StartTime.ToUniversalTime().Ticks.ToString()){string path=Convert.ToString(item["path"]);if(File.Exists(path)&&path.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))pending[Guid.NewGuid().ToString("N")]=new Delivery{path=path};}File.Delete(file);}catch{}}}

 static bool DeliverTo(string address,string file){string ticket=null;try{ticket=(string)LocalCall(address+"incoming","POST",file)["ticket"];for(int i=0;i<25;i++){System.Threading.Thread.Sleep(120);if((bool)LocalCall(address+"delivery/"+ticket,"GET",null)["delivered"]){LocalCall(address+"cancel/"+ticket,"POST",null);return true;}}return (bool)LocalCall(address+"cancel/"+ticket,"POST",null)["delivered"];}catch{if(ticket!=null)try{return (bool)LocalCall(address+"cancel/"+ticket,"POST",null)["delivered"];}catch{}return false;}}
 [System.Runtime.InteropServices.DllImport("shell32.dll")]static extern void SHChangeNotify(uint eventId,uint flags,IntPtr item1,IntPtr item2);

 static void OfferCleanup(string current){
   try{
     var candidates=new List<string>();
     foreach(string dir in Directory.GetDirectories(Path.GetDirectoryName(current),"App-*")){
       if(!System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(dir),@"^App-\d+\.\d+\.\d+$"))continue;
       if(new Version(Path.GetFileName(dir).Substring(4))>=new Version("1.7.7"))continue;
       if((File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0)continue;
       string old=Path.Combine(dir,"PDF编辑.exe");
       if(!File.Exists(old)||Directory.GetFileSystemEntries(dir).Length!=1)continue;
       if(FileVersionInfo.GetVersionInfo(old).ProductName=="PDF编辑")candidates.Add(old);
     }
     if(candidates.Count==0)return;
     if(MessageBox.Show("发现 "+candidates.Count+" 个旧版程序，是否清理？保留 v1.7.7 和当前版本。","清理旧版",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
     foreach(string old in candidates)try{File.Delete(old);Directory.Delete(Path.GetDirectoryName(old),false);}catch{}
   }catch{}
 }
 static void Install(){string folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"LocalPDFEditor","App-1.8.1");Directory.CreateDirectory(folder);string exe=Path.Combine(folder,"PDF编辑.exe"),self=Assembly.GetExecutingAssembly().Location;if(!String.Equals(exe,self,StringComparison.OrdinalIgnoreCase)){bool same=false;if(File.Exists(exe)){using(var hash=System.Security.Cryptography.SHA256.Create()){same=Convert.ToBase64String(hash.ComputeHash(File.ReadAllBytes(exe)))==Convert.ToBase64String(hash.ComputeHash(File.ReadAllBytes(self)));}}if(!same)File.Copy(self,exe,true);}
 using(var k=Registry.CurrentUser.CreateSubKey(@"Software\Classes\LocalPDFEditor.PDF")){k.SetValue("","PDF 文档");using(var icon=k.CreateSubKey("DefaultIcon"))icon.SetValue("","\""+exe+"\",0");using(var command=k.CreateSubKey(@"shell\open\command"))command.SetValue("","\""+exe+"\" \"%1\"");}
 using(var k=Registry.CurrentUser.CreateSubKey(@"Software\Classes\.pdf\OpenWithProgids"))k.SetValue("LocalPDFEditor.PDF","",RegistryValueKind.String);
 using(var k=Registry.CurrentUser.CreateSubKey(@"Software\Classes\Applications\PDF编辑.exe")){k.SetValue("FriendlyAppName","PDF编辑");using(var command=k.CreateSubKey(@"shell\open\command"))command.SetValue("","\""+exe+"\" \"%1\"");using(var types=k.CreateSubKey("SupportedTypes"))types.SetValue(".pdf","");}
 using(var k=Registry.CurrentUser.CreateSubKey(@"Software\LocalPDFEditor\Capabilities")){k.SetValue("ApplicationName","PDF编辑");k.SetValue("ApplicationDescription","本机 PDF 编辑与页面整理");using(var types=k.CreateSubKey("FileAssociations"))types.SetValue(".pdf","LocalPDFEditor.PDF");}using(var k=Registry.CurrentUser.CreateSubKey(@"Software\RegisteredApplications"))k.SetValue("PDF编辑",@"Software\LocalPDFEditor\Capabilities");
 string shortcut=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),"PDF编辑.lnk");CreateShortcut(shortcut,exe);SHChangeNotify(0x08000000,0,IntPtr.Zero,IntPtr.Zero);
 using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("Notices.txt"))using(var file=File.Create(Path.Combine(folder,"Notices.txt")))stream.CopyTo(file);
 MessageBox.Show("安装完成，可从开始菜单打开 PDF编辑。\n\n设置默认程序：右键 PDF → 打开方式 → 选择其他应用 → PDF编辑 → 始终使用。","PDF编辑");Process.Start(exe);}
 static void CreateShortcut(string path,string target){Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path)));object instance=new ShellLink();try{var link=(IShellLinkW)instance;link.SetPath(target);link.SetWorkingDirectory(Path.GetDirectoryName(target));link.SetDescription("PDF编辑");link.SetIconLocation(target,0);((System.Runtime.InteropServices.ComTypes.IPersistFile)instance).Save(path,true);}finally{System.Runtime.InteropServices.Marshal.FinalReleaseComObject(instance);}}
 static void Uninstall(){Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\LocalPDFEditor.PDF",false);Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\Applications\PDF编辑.exe",false);Registry.CurrentUser.DeleteSubKeyTree(@"Software\LocalPDFEditor",false);using(var k=Registry.CurrentUser.OpenSubKey(@"Software\Classes\.pdf\OpenWithProgids",true)){if(k!=null)k.DeleteValue("LocalPDFEditor.PDF",false);}using(var k=Registry.CurrentUser.OpenSubKey(@"Software\RegisteredApplications",true)){if(k!=null)k.DeleteValue("PDF编辑",false);}string shortcut=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),"PDF编辑.lnk");if(File.Exists(shortcut))File.Delete(shortcut);MessageBox.Show("应用关联及开始菜单快捷方式已移除。关闭应用后，可删除 %LOCALAPPDATA%\\LocalPDFEditor 文件夹。","PDF编辑");}
}
// Small loopback-only HTTP transport; no HTTP.sys registration or administrator rights.
class HttpListener {
 public List<string> Prefixes=new List<string>(); TcpListener server; public bool IsListening{get;private set;}
 public void Start(){var u=new Uri(Prefixes[0]);server=new TcpListener(IPAddress.Loopback,u.Port);server.Start();IsListening=true;}
 public void Stop(){IsListening=false;server.Stop();}public void Close(){Stop();}
 public HttpListenerContext GetContext(){while(IsListening){var client=server.AcceptTcpClient();client.ReceiveTimeout=120000;client.SendTimeout=120000;if(!client.Client.Poll(200000,SelectMode.SelectRead)){client.Close();continue;}try{return new HttpListenerContext(client);}catch{client.Close();}}throw new InvalidOperationException();}
}
class HttpListenerContext {public LocalRequest Request;public LocalResponse Response;public HttpListenerContext(TcpClient c){Request=new LocalRequest(c.GetStream());Response=new LocalResponse(c);}}
class LocalRequest {
 public Uri Url; public string HttpMethod; public System.Collections.Specialized.NameValueCollection Headers=new System.Collections.Specialized.NameValueCollection(),QueryString=new System.Collections.Specialized.NameValueCollection(); public Stream InputStream;
 static string Line(Stream s){var bytes=new List<byte>();int b;while((b=s.ReadByte())!=-1){if(b==10)break;if(b!=13)bytes.Add((byte)b);if(bytes.Count>16384)throw new Exception("Header too large");}return Encoding.ASCII.GetString(bytes.ToArray());}
 public LocalRequest(Stream s){string[] first=Line(s).Split(' ');if(first.Length<2)throw new Exception("Invalid request");HttpMethod=first[0];for(int i=0;i<100;i++){string line=Line(s);if(line.Length==0)break;int colon=line.IndexOf(':');if(colon>0)Headers[line.Substring(0,colon)]=line.Substring(colon+1).Trim();}Url=new Uri("http://"+Headers["Host"]+first[1]);foreach(string part in Url.Query.TrimStart('?').Split('&')){int eq=part.IndexOf('=');if(eq>0)QueryString[Uri.UnescapeDataString(part.Substring(0,eq))]=Uri.UnescapeDataString(part.Substring(eq+1));}long size=0;if(Headers["Content-Length"]!=null)size=long.Parse(Headers["Content-Length"]);if(size<0||size>536870912)throw new Exception("File too large");if(Headers["Expect"]=="100-continue"){byte[] proceed=Encoding.ASCII.GetBytes("HTTP/1.1 100 Continue\r\n\r\n");s.Write(proceed,0,proceed.Length);}var body=new MemoryStream();byte[] buffer=new byte[65536];while(size>0){int n=s.Read(buffer,0,(int)Math.Min(buffer.Length,size));if(n<=0)throw new EndOfStreamException();body.Write(buffer,0,n);size-=n;}body.Position=0;InputStream=body;}
}
class LocalResponse {
 TcpClient client; public int StatusCode=200;public string ContentType;public long ContentLength64;public System.Collections.Specialized.NameValueCollection Headers=new System.Collections.Specialized.NameValueCollection();public MemoryStream OutputStream=new MemoryStream();
 public LocalResponse(TcpClient c){client=c;}public void Close(){try{var h=new StringBuilder("HTTP/1.1 "+StatusCode+" OK\r\nConnection: close\r\nContent-Type: "+ContentType+"\r\nContent-Length: "+OutputStream.Length+"\r\n");foreach(string k in Headers)h.Append(k+": "+Headers[k]+"\r\n");h.Append("\r\n");byte[] head=Encoding.ASCII.GetBytes(h.ToString());var stream=client.GetStream();stream.Write(head,0,head.Length);OutputStream.Position=0;OutputStream.CopyTo(stream);}finally{OutputStream.Dispose();client.Close();}}
}

[System.Runtime.InteropServices.ComImport,System.Runtime.InteropServices.Guid("00021401-0000-0000-C000-000000000046")]class ShellLink{}
[System.Runtime.InteropServices.ComImport,System.Runtime.InteropServices.Guid("000214F9-0000-0000-C000-000000000046"),System.Runtime.InteropServices.InterfaceType(System.Runtime.InteropServices.ComInterfaceType.InterfaceIsIUnknown)]interface IShellLinkW{
 void GetPath([System.Runtime.InteropServices.Out,System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)]StringBuilder path,int count,IntPtr data,uint flags);
 void GetIDList(out IntPtr pidl);void SetIDList(IntPtr pidl);
 void GetDescription([System.Runtime.InteropServices.Out,System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)]StringBuilder text,int count);
 void SetDescription([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)]string text);
 void GetWorkingDirectory([System.Runtime.InteropServices.Out,System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)]StringBuilder text,int count);
 void SetWorkingDirectory([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)]string text);
 void GetArguments([System.Runtime.InteropServices.Out,System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)]StringBuilder text,int count);
 void SetArguments([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)]string text);
 void GetHotkey(out short key);void SetHotkey(short key);void GetShowCmd(out int cmd);void SetShowCmd(int cmd);
 void GetIconLocation([System.Runtime.InteropServices.Out,System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)]StringBuilder text,int count,out int index);
 void SetIconLocation([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)]string text,int index);
 void SetRelativePath([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)]string text,uint reserved);
 void Resolve(IntPtr hwnd,uint flags);void SetPath([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)]string text);
}
