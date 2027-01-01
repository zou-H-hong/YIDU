import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';
const results=[],chrome=await launchChrome();
try{
  const c=await connect(),run=expr=>c.evaluate(expr),errors=[];
  c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.exception?.description??e.exceptionDetails.text));
  const verify=async(name,expr)=>check(results,name,!!await run(expr));
  async function click(sel){
    const point=await run(`(()=>{const r=document.querySelector('${sel}')?.getBoundingClientRect();return r&&[r.left+r.width/2,r.top+r.height/2]})()`);
    if(!point)throw Error('Missing '+sel);
    await c.click(...point);await sleep(135);
  }
  const theme=async name=>{await click('.more-options');await click('[data-mode='+name+']');await sleep(180)};
  const shot=async name=>{await sleep(180);await c.screenshot('tests/shots/card-'+name+'.png')};
  const fill='.block-toolbar [title="底色"]';
  await freshNavigate(c,'http://localhost:5173/');
  await run(`(async()=>{
    const {textDoc}=await import('/src/canvas/duplicate.ts');
    const {tints}=await import('/src/blocks/cardPaint.ts');
    window.st=window.__canvasStore.getState;
    window.q=sel=>document.querySelector(sel);
    function note(x,y,w,txt,fill,extra={}){
      const doc=textDoc(txt);
      doc.content[0].type='heading';doc.content[0].attrs={level:2};
      const id=st().addTextBlock({x,y},doc);
      st().updateBlock(id,{style:{font:'song',fontSize:19,fill,stroke:'#ff0000'},size:{w,h:'auto'},...extra});
      return id;
    }
    window.main=note(128,171,546,'湖心亭看雪\\n崇祯五年十二月，余住西湖。大雪三日，湖中人鸟声俱绝。\\n是日更定矣，余拏一小舟，拥毳衣炉火，独往湖心亭看雪。\\n雾凇沆砀，天与云与山与水，上下一白。湖上影子，惟长堤一痕、湖心亭一点、与余舟一芥、舟中人两三粒而已。');
    note(978,110,310,'一痕，一点\\n先看整条长堤，再看湖心亭。视线正一步步收拢。',tints[0][1]);
    note(978,310,310,'一芥，两三粒\\n人坐在船里看雪，又把自己写成画里的几粒小点。',tints[8][1]);
    note(978,510,310,'独往\\n亭中还有两个铺毡对坐的人。重读时，留意他们的第一句话。',tints[6][1]);
    note(128,537,546,'远近之间\\n把人缩小到几乎看不见，就能让读者感到雪后的西湖有多空。',undefined,{generation:{prompt:'这些量词有什么作用？',bookmark:{label:'壹'}}});
    window.mainEl=()=>q('[data-block-id="'+main+'"]');
    window.pick=()=>st().setSelection({type:'block',blockIds:[main]});
    st().setSelection({type:'none'});
  })()`);
  await sleep(800);
  for(const [name,rgb] of Object.entries({parallel:'246, 249, 246',classic:'250, 249, 248',dark:'42, 49, 47',paper:'255, 253, 245'})){
    await theme(name);
    await verify(name+' 文字块随主题切换，保留手动底色',`getComputedStyle(mainEl()).backgroundColor==='rgb(${rgb})'&&getComputedStyle(document.querySelectorAll('.text-block')[1]).backgroundColor.startsWith('rgba(118, 173, 179,')`);
    await verify(name+' 正文与 AI 块均为自动虚线',`[...document.querySelectorAll('.text-block')].every(b=>getComputedStyle(b).borderTopStyle==='dashed'&&getComputedStyle(b).borderTopColor!=='rgb(255, 0, 0)')`);
    if(name==='dark'){
      await verify('夜读的问题和复制按钮随底色提亮',`[...document.querySelectorAll('.answer-tag button')].every(b=>getComputedStyle(b).color===getComputedStyle(q('.answer-tag')).color)`);
      await shot('night');
    }
  }
  await click('.more-options');
  for(const t of ['smooth','grain','laid','fiber']){
    await click('.paper-textures [data-texture='+t+']');
    await verify(t+' 画布纸纹',`getComputedStyle(q('.canvas-viewport')).backgroundImage.includes('${t==='smooth'?'none':'paper-'+t}')`);
  }
  await shot('textures');await click('.more-options');
  await run('pick()');await sleep(150);await click(fill);
  await verify('色板提供十六种颜色，去掉独立边框色',`document.querySelectorAll('.paint-grid button').length===16&&!q('[title="边框色"]')`);
  await shot('colors');
  await click('.paint-grid [title="天青"]');
  await verify('天青半透明，边框同色更深',`st().getBlock(main).style.fill==='#76adb365'&&getComputedStyle(mainEl()).borderTopColor===getComputedStyle(document.querySelectorAll('.text-block')[1]).borderTopColor`);
  await click(fill);await click('.custom-paint');
  await click('.paint-plane');await click('.paint-hue');await click('.paint-alpha input');
  await verify('色盘实时预览不写入画布',`mainEl().style.getPropertyValue('--block-fill')!=='#76adb365'&&st().getBlock(main).style.fill==='#76adb365'`);
  await shot('custom');
  await c.key('keyDown','Escape','Escape');await c.key('keyUp','Escape','Escape');await sleep(140);
  await verify('退出预览还原底色',`!!q('.paint-grid')&&mainEl().style.getPropertyValue('--block-fill')==='#76adb365'`);
  await click('.paint-actions button:nth-child(2)');
  await verify('透明仍保留虚线',`getComputedStyle(mainEl()).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(mainEl()).borderTopStyle==='dashed'`);
  await click(fill);await click('.paint-actions button:first-child');
  await verify('随主题清除手动底色',`!st().getBlock(main).style.fill&&getComputedStyle(mainEl()).backgroundColor==='rgb(255, 253, 245)'`);
  await run('st().setViewport({zoom:1.25,x:-70,y:-60})');await sleep(250);
  await click(fill);await click('.custom-paint');
  await verify('缩放后面板不遮挡当前文字块',`q('.card-palette').getBoundingClientRect().left>mainEl().getBoundingClientRect().right`);
  await run(`for(const [sel,v] of [['.paint-hex','#223344'],['.paint-alpha input','100']]){
    const el=q(sel);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }`);await sleep(160);
  await click('.apply-paint');
  await verify('应用自定义深色后使用浅色文字',`st().getBlock(main).style.fill==='#223344ff'&&getComputedStyle(mainEl().querySelector('.ProseMirror')).color==='rgb(247, 246, 237)'`);
  await sleep(800);await c.send('Page.reload');await sleep(1600);
  await verify('重新打开保留主题、纤维纸纹和自定义颜色',`document.documentElement.dataset.texture==='fiber'&&document.documentElement.dataset.theme==='paper'&&getComputedStyle(document.querySelector('.text-block')).backgroundColor==='rgb(34, 51, 68)'`);
  check(results,'无脚本异常',!errors.length,JSON.stringify(errors));
}finally{chrome.kill();if(!summarize(results))process.exitCode=1}
