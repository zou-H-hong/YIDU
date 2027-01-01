// Electron 不提供 window.prompt。用模态表单保留中文输入、选中和取消操作。
export async function askText(title:string,value:string,readOnly=false):Promise<string|null>{
  if(!window.yiduDesktop)return window.prompt(title,value);
  const dialog=document.createElement('dialog');
  dialog.className='desktop-text-dialog';
  const form=document.createElement('form');
  form.method='dialog';
  const label=document.createElement('label');
  label.textContent=title;
  const field=readOnly?document.createElement('textarea'):document.createElement('input');
  field.value=value;
  field.readOnly=readOnly;
  label.append(field);
  form.append(label);
  for(const [caption,action] of [['取消','cancel'],['确定','save']]){
    const button=document.createElement('button');
    button.value=action;
    button.textContent=caption;
    button.type=action==='cancel'?'button':'submit';
    if(action==='cancel')button.onclick=()=>dialog.close('cancel');
    form.append(button);
  }
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  dialog.append(form);
  document.body.append(dialog);
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>{
      dialog.remove();
      resolve(dialog.returnValue==='save'?field.value:null);
    },{once:true});
    dialog.showModal();
    field.select();
  });
}
