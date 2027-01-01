import {app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell} from 'electron';
import {readdirSync, statSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {join, extname, sep} from 'node:path';
import {readArticle} from '../tools/web-reader.mjs';

// 固定的应用来源让 IndexedDB 跨版本保留，不监听本机端口。
const home = 'yidu://app/';
protocol.registerSchemesAsPrivileged([{scheme:'yidu',privileges:{
  standard:true, secure:true, supportFetchAPI:true, corsEnabled:true,
}}]);
const mime = {
  '.html':'text/html; charset=utf-8', '.css':'text/css', '.js':'text/javascript',
  '.mjs':'text/javascript', '.woff2':'font/woff2', '.ttf':'font/ttf', '.svg':'image/svg+xml',
};
function installProtocol(){
  const root=join(app.getAppPath(),'web');
  const files=new Map();
  for(const path of readdirSync(root,{recursive:true})){
    const file=join(root,path);
    if(statSync(file).isFile())files.set('/'+path.split(sep).join('/'),file);
  }
  if(!files.has('/index.html'))throw Error('桌面资源不完整，请重新安装或完整解压免安装版。');
  protocol.handle('yidu',async request=>{
    const url=new URL(request.url);
    if(url.host!=='app'||url.username||url.password)return new Response(null,{status:403});
    if(url.pathname==='/__canvas/read-web'){
      // Electron 的同源请求可能省略 Origin。强制自定义头，拒绝跨域预检和外部来源。
      const origin=request.headers.get('Origin');
      if(request.method!=='POST'||request.headers.get('X-Canvas-Reader')!=='1'||
         (origin!==null&&origin!=='yidu://app'))return new Response(null,{status:403});
      const signal=AbortSignal.any([request.signal,AbortSignal.timeout(16000)]);
      try{return Response.json(await readArticle(await request.text(),signal))}
      catch(e){
        const message=signal.aborted?'网站响应超时':/^[\u4e00-\u9fa5]/.test(e.message)?e.message:'该网页暂时无法读取';
        return Response.json({error:message},{status:400});
      }
    }
    if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
    const file=files.get(url.pathname==='/'?'/index.html':url.pathname);
    if(!file)return new Response(null,{status:404});
    const headers={'Content-Type':mime[extname(file)]||'application/octet-stream',
      'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'};
    if(extname(file)==='.html')headers['Content-Security-Policy']=[
      "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
      "worker-src 'self' blob:", "frame-src 'self' blob: data:", "img-src 'self' blob: data:",
      "font-src 'self' data: blob:", "media-src 'self' blob: data:", "connect-src 'self' data: blob: https: http:",
      "object-src 'none'", "base-uri 'none'", "form-action 'none'",
    ].join('; ');
    return new Response(request.method==='HEAD'?null:await readFile(file),{headers});
  });
}

let win;
function focusWindow(){
  if(!win||win.isDestroyed())return;
  if(win.isMinimized())win.restore();
  win.show();
  win.focus();
}

function guardClose(window){
  const contents=window.webContents;
  let ready=false,closing=false,allowed=false,timer,sequence=0;
  function onReady(event){
    if(event.sender===contents&&event.senderFrame===contents.mainFrame)ready=true;
  }
  async function onFailure(){
    if(window.isDestroyed())return;
    sequence++;
    const {response}=await dialog.showMessageBox(window,{type:'warning',title:'已读',
      message:'还没能确认画布已保存。',detail:'可以返回画布，检查保存状态或导出画布包。',
      buttons:['返回画布','仍然退出'],defaultId:0,cancelId:0});
    if(window.isDestroyed())return;
    if(response===1)window.destroy();
    else closing=false;
  }
  function onSaved(event,id,ok){
    if(!closing||id!==sequence||event.sender!==contents||event.senderFrame!==contents.mainFrame)return;
    clearTimeout(timer);
    if(ok!==true){void onFailure();return}
    allowed=true;
    window.close();
  }
  ipcMain.on('yidu:ready',onReady);
  ipcMain.on('yidu:saved',onSaved);
  window.on('close',e=>{
    if(!ready||allowed||contents.isCrashed())return;
    e.preventDefault();
    if(closing)return;
    closing=true;
    timer=setTimeout(onFailure,15000);
    contents.send('yidu:save',++sequence);
  });
  window.once('closed',()=>{
    clearTimeout(timer);
    ipcMain.off('yidu:ready',onReady);
    ipcMain.off('yidu:saved',onSaved);
  });
}

async function openWindow(){
  const window=new BrowserWindow({
    width:1320,height:900,minWidth:780,minHeight:560,show:false,
    title:'已读',backgroundColor:'#f7f4ed',autoHideMenuBar:true,
    webPreferences:{
      preload:join(app.getAppPath(),'preload.cjs'),
      sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,
    },
  });
  win=window;
  window.on('closed',()=>{win=null});
  guardClose(window);
  const wc=window.webContents;
  wc.on('will-navigate',e=>e.preventDefault());
  wc.on('will-attach-webview',e=>e.preventDefault());
  wc.setWindowOpenHandler(({url})=>{
    if(/^https?:\/\//i.test(url)){
      const link=new URL(url);
      if(!link.username&&!link.password){
        void dialog.showMessageBox(window,{message:'在系统浏览器中打开链接？',detail:link.href,
          buttons:['取消','打开'],defaultId:0,cancelId:0}).then(({response})=>{
          if(response===1)return shell.openExternal(link.href);
        }).catch(()=>{});
      }
    }
    return {action:'deny'};
  });
  window.once('ready-to-show',()=>window.show());
  await window.loadURL(home);
}

if(!app.requestSingleInstanceLock())app.quit();
else {
  app.on('second-instance',focusWindow);
  app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()});
  app.whenReady().then(async()=>{
    app.setAppUserModelId('com.yidu.canvas');
    installProtocol();
    const permit=(wc,permission)=>!!wc&&wc===win?.webContents&&wc.getURL().startsWith(home)&&
      ['clipboard-sanitized-write','local-fonts','font-access','fileSystem','fullscreen'].includes(permission);
    session.defaultSession.setPermissionCheckHandler(permit);
    session.defaultSession.setPermissionRequestHandler((wc,p,respond)=>respond(permit(wc,p)));
    Menu.setApplicationMenu(process.platform==='darwin'
      ?Menu.buildFromTemplate([{role:'appMenu'},{role:'editMenu'},{role:'windowMenu'}]):null);
    app.on('activate',()=>{if(win)focusWindow();else void openWindow()});
    await openWindow();
  }).catch(e=>{
    dialog.showErrorBox('已读启动失败',e.message);
    app.exit(1);
  });
}
