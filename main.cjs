const {app,BrowserWindow,session}=require('electron')
const path=require('node:path')
app.setName('MetadataCleaner')
function open(){
 const win=new BrowserWindow({title:'MetadataCleaner',width:1110,height:880,minWidth:380,minHeight:550,autoHideMenuBar:true,webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false}})
 win.setMenu(null)
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.webContents.on('will-navigate',e=>e.preventDefault())
 win.webContents.on('will-attach-webview',e=>e.preventDefault())
 win.loadFile(path.join(__dirname,'index.html'))
}
app.whenReady().then(()=>{
 session.defaultSession.setPermissionRequestHandler((_,__,done)=>done(false))
 session.defaultSession.webRequest.onBeforeRequest((details,done)=>done({cancel:!['file:','blob:','data:','about:'].includes(new URL(details.url).protocol)}))
 session.defaultSession.on('will-download',(_,item)=>item.setSaveDialogOptions({title:'MetadataCleaner',defaultPath:item.getFilename()}))
 open()
 app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)open()})
})
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()})
