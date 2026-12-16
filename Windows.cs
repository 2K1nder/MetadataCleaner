using System;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
class Cleaner : Form {
    readonly WebView2 view = new WebView2();
    readonly bool test;
    Cleaner(bool testMode) {
        test=testMode;
        Text="MetadataCleaner";
        Width=1120; Height=890;
        StartPosition=FormStartPosition.CenterScreen;
        if(test) { Opacity=0; ShowInTaskbar=false; }
        view.Dock=DockStyle.Fill;
        Controls.Add(view);
        Shown+=Init;
    }
    async void Init(object sender, EventArgs args) {
        try {
            string dir=AppDomain.CurrentDomain.BaseDirectory;
            string profile=test?Path.Combine(dir,"test-session"):Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MetadataCleaner","WebView2");
            var env=await CoreWebView2Environment.CreateAsync(null,profile);
            await view.EnsureCoreWebView2Async(env);
            var web=view.CoreWebView2;
            string url=new Uri(Path.Combine(dir,"index.html")).AbsoluteUri;
            web.Settings.AreHostObjectsAllowed=false;
            web.Settings.IsWebMessageEnabled=false;
            web.NewWindowRequested+=(o,e)=>e.Handled=true;
            web.PermissionRequested+=(o,e)=>e.State=CoreWebView2PermissionState.Deny;
            web.NavigationStarting+=(o,e)=>{ if(e.Uri!=url && !e.Uri.StartsWith("blob:"))e.Cancel=true; };
            if(test)web.NavigationCompleted+=async(o,e)=>{
                if(!e.IsSuccess){Fail(e.WebErrorStatus.ToString());return;}
                await web.ExecuteScriptAsync("window.testResult='pending';(async()=>{await addFiles(await examples());await $('clean').onclick();window.testResult=items.length===4&&items.every(i=>i.url)&&!!items[0].point?'PASS':'FAIL'})().catch(e=>window.testResult=e.message)");
                for(int n=0;n<100;n++){
                    await System.Threading.Tasks.Task.Delay(100);
                    var value=await web.ExecuteScriptAsync("window.testResult");
                    if(value!="\"pending\""){File.WriteAllText("test-result.txt",value);Close();return;}
                }
                Fail("Timeout");
            };
            web.Navigate(url);
        }catch(Exception e){Fail(e.ToString());}
    }
    void Fail(string message){
        if(test)File.WriteAllText("test-result.txt",message);
        else MessageBox.Show("Open index.html in your browser or install Microsoft Edge WebView2 Runtime.\n"+message,Text);
        Close();
    }
    [STAThread] static void Main(string[] args){
        Application.EnableVisualStyles();
        Application.Run(new Cleaner(args.Length==1 && args[0]=="--self-test"));
    }
}
