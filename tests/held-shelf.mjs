import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';
const results=[],chrome=await launchChrome(),errors=[];
try{
  const c=await connect(),run=s=>c.evaluate(s);
  c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.exception?.description??e.exceptionDetails.text));
  const verify=async(name,s)=>check(results,name,!!await run(s));
  const wait=async s=>{for(let i=0;i<100;i++){if(await run(s))return true;await sleep(100)}return false};
  const shot=async id=>c.screenshot('tests/shots/association-'+id+'.png');
  await freshNavigate(c,'http://localhost:5173/');
  await run(`(async()=>{
    const {textDoc}=await import('/src/canvas/duplicate.ts');
    const svc=await import('/src/ai/services.ts');
    const cfg=svc.emptySettings(),serv=svc.makeService(svc.presets.find(p=>p.id==='compat'));
    serv.baseUrl='https://example.invalid/v1';serv.chatModel='read-vision';serv.apiKey='mock';
    serv.models=[{id:'read-vision',kind:'chat',vision:true}];
    cfg.services.push(serv);cfg.chatId=serv.id;svc.saveSettings(cfg);
    window.st=window.__canvasStore.getState;
    window.q=s=>document.querySelector(s);
    window.all=s=>[...document.querySelectorAll(s)];
    window.calls=[];window.metrics={};
    const real=fetch;
    window.fetch=async(url,opts)=>{
      if(!String(url).startsWith(serv.baseUrl))return real(url,opts);
      const elapsed=performance.now()-window.sent;
      const content=JSON.parse(opts.body).messages[0].content;
      calls.push({elapsed:Math.round(elapsed),images:typeof content==='string'?0:content.length-1,bytes:new TextEncoder().encode(opts.body).length,content});
      return Response.json({choices:[{message:{content:'个人与群体的关系，既由过去的经验构成，也在当下的交往中延续。'}}]});
    };
    window.ids=[];
    const text=['记忆与日常','一段共同的经历，能让原本陌生的人熟悉起来。反复的交往使人们逐渐理解彼此的习惯。','个体的经验可以传递给群体，群体的经验也会反过来塑造个体。','我们如何在当下重新理解过去，又如何将它传递给下一代？'];
    for(let i=0;i<36;i++){
      const pos={x:90+(i%3)*300+Math.floor(i/6)*4300,y:100+Math.floor(i%6/3)*354};
      const doc=textDoc('材料 '+(i+1)+'　'+text[0]+'\\n'+text.slice(1).join(''));
      const id=st().addTextBlock(pos,doc);ids.push(id);st().updateBlock(id,{size:{w:267,h:'auto'}});
    }
    window.draw=(first,end)=>{
      for(let i=first;i<end;i++){
        const {x,y}=st().getBlock(ids[i]).pos;
        st().addIcon({kind:'custom',pos:{x:x+69,y:y+8},mark:{shape:'ellipse',w:117,h:40,style:{color:'#b44033',width:3}}});
      }
    };
    st().setSelection({type:'none'});
    window.tick=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now()))));
    window.sendHeld=()=>{window.sent=performance.now();q('[data-held-send]').click()};
  })()`);
  await sleep(650);
  await run(`(async()=>{
    let t=performance.now();
    st().setSelection({type:'block',blockIds:ids,fromMarquee:true});
    metrics.selectionMs=Math.round((await tick())-t);
    metrics.canvasCountBeforeHold=all('.held-item canvas').length;
    t=performance.now();q('.hold-picks').click();
    metrics.openMs=Math.round((await tick())-t);
    while(!q('.held-item canvas[data-ready]')&&performance.now()-t<4000)await tick();
    metrics.firstPreviewMs=Math.round(performance.now()-t);
  })()`);
  await sleep(500);
  await verify('选择和暂存不自动请求模型',"!calls.length&&!metrics.canvasCountBeforeHold");
  await verify('36 个独立书签在侧栏输入框上方，有自己的滚动区',`all('.held-item').length===36&&q('.held-items').scrollHeight>q('.held-items').clientHeight&&q('.held-list').getBoundingClientRect().bottom<=q('.ai-sidebar .dock-ai').getBoundingClientRect().top`);
  await verify('首屏仅绘制可见书签',"all('.held-item canvas[data-ready]').length>0&&all('.held-item canvas[data-ready]').length<=12");
  await verify('缩略图相邻行列无重叠',`(()=>{const rects=all('.held-item').map(e=>e.getBoundingClientRect());return rects.every((r,i)=>rects.slice(i+1).every(b=>r.right<=b.left||r.bottom<=b.top||r.left>=b.right||r.top>=b.bottom))})()`);
  await run(`metrics.rendered=all('.held-item canvas[data-ready]').length;sendHeld()`);
  check(results,'纯文本不生成请求图片',await wait("calls.length===1&&calls[0].images===0&&calls[0].content.includes('材料 36')&&st().sidebarAnswers.length===1"));
  await run("draw(0,3)");await sleep(750);
  await verify('多来源默认折叠，不挤走回答',"!q('.reply-bundle').open&&q('.reply-bundle summary').innerText.includes('36')");
  await verify('画布手绘圈进入局部图',`(()=>{const thumb=q('.held-item canvas');const d=thumb.getContext('2d').getImageData(0,0,thumb.width,thumb.height).data;
    return d.some((r,i)=>i%4===0&&r>135&&d[i+1]<110&&d[i+2]<100)})()`);
  await shot('grid');
  const pt=await run(`(()=>{const r=q('.held-item').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
  await c.mouse('mouseMoved',...pt,{buttons:0});await sleep(180);
  await verify('悬停放大，不覆盖输入框',"q('.held-preview canvas')?.width>200&&q('.held-preview').getBoundingClientRect().right<=q('.ai-sidebar').getBoundingClientRect().left");
  await shot('zoom');
  await c.mouse('mouseMoved',200,160,{buttons:0});await sleep(120);
  await run('sendHeld()');
  check(results,'仅三块带手绘时合为一张附图，回答仍只有36份来源',await wait("calls.length===2&&calls[1].images===1&&st().sidebarAnswers.at(-1)?.generation.sources.length===36&&!q('.ai-sidebar .ai-progress')"));
  await run('draw(3,36)');await sleep(700);
  await run(`st().setSelection({type:'block',blockIds:[],iconIds:st().icons.map(i=>i.id),fromMarquee:true})`);await sleep(120);
  await verify('纯手绘选区不显示暂存或联想入口',"!q('.hold-picks,.associate')&&all('.held-item').length===36");
  await run('sendHeld()');
  check(results,'36个带圈注的块按6个一组附图',await wait("calls.length===3&&calls[2].images===6&&st().sidebarAnswers.length===3"));
  console.log('本地耗时',await run("JSON.stringify({metrics,calls:calls.map(({images,bytes,elapsed})=>({images,bytes,elapsed}))})"));
  await run("q('.held-items').scrollTop=q('.held-items').scrollHeight");
  check(results,'滚动后加载最后一个书签',await wait("q('.held-item:last-child canvas')?.dataset.ready==='true'"));
  const grip=await run("(()=>{const r=q('.ai-sidebar-divider').getBoundingClientRect();return [r.x+r.width/2,r.top+100]})()");
  await c.drag(...grip,grip[0]+125,grip[1]);await sleep(200);
  await verify('窄栏自适应为两列，操作按钮与输入框可见',"getComputedStyle(q('.held-items')).gridTemplateColumns.split(' ').length===2&&q('.held-list header').scrollWidth<=q('.held-list header').clientWidth&&q('.ai-sidebar textarea').getBoundingClientRect().bottom<innerHeight");
  await shot('narrow');
  await run("q('.held-count').click()");await sleep(120);
  await verify('折叠后保留计数并让出空间',"!q('.held-items')&&q('.held-count').innerText.includes('36')");
  check(results,'无运行异常',!errors.length,JSON.stringify(errors).slice(0,240));
}finally{chrome.kill();if(!summarize(results))process.exitCode=1}
