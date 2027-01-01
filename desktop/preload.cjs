const {contextBridge,ipcRenderer}=require('electron');

if(process.isMainFrame&&location.protocol==='yidu:'&&location.host==='app'){
  // 只开放保存生命周期，不把 Node 或通用 IPC 接口交给页面。
  contextBridge.exposeInMainWorld('yiduDesktop',{
    onClose(save){
      const run=async(_event,id)=>{
        try{await save();ipcRenderer.send('yidu:saved',id,true)}
        catch{ipcRenderer.send('yidu:saved',id,false)}
      };
      ipcRenderer.on('yidu:save',run);
      ipcRenderer.send('yidu:ready');
      return ()=>{ipcRenderer.off('yidu:save',run)};
    },
  });
}
