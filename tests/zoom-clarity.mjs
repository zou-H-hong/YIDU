import { writeFileSync } from 'node:fs';
import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';

const chrome = await launchChrome(), results = [];
try {
  const c = await connect();
  await freshNavigate(c,'http://localhost:5173/#demo');
  await c.evaluate("document.fonts.ready.then(()=>true)");
  const sample = async (zoom, hint, name) => {
    await c.evaluate(`(() => {
      const st = window.__canvasStore.getState();
      document.querySelector('.canvas-world').style.willChange = '${hint}';
      const {x,y} = st.blocks[0].pos;
      st.setViewport({zoom:${zoom}, x:70-x*${zoom}, y:80-y*${zoom}});
    })()`);
    await sleep(360);
    const {data} = await c.send('Page.captureScreenshot',{format:'png',clip:{x:90,y:100,width:1100,height:390,scale:1}});
    if (name) writeFileSync('tests/shots/'+name+'.png',Buffer.from(data,'base64'));
    // 笔画边缘的相邻像素对比度。排除工具栏，用同一视口、字号、字形做比较。
    return c.evaluate(`(async () => {
      const img = new Image();
      img.src='data:image/png;base64,${data}';
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width=img.width; canvas.height=img.height;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(img,0,0);
      const pixels=ctx.getImageData(0,0,img.width,img.height).data;
      let total=0, square=0;
      for (let i=4;i<pixels.length;i+=4) {
        if ((i/4)%img.width===0) continue;
        const d=Math.abs(pixels[i]-pixels[i-4]);
        total+=d; square+=d*d;
      }
      return Math.round(square/total*10)/10;
    })()`);
  };
  for (const zoom of [2.5,4]) {
    await sample(1,'transform');
    const cached = await sample(zoom,'transform', zoom===2.5 ? 'zoom-before' : null);
    await sample(1,'auto');
    const sharp = await sample(zoom,'auto');
    await sample(1,'');
    const actual = await sample(zoom,'',zoom===2.5 ? 'zoom-current' : null);
    check(results,'放大 '+zoom+' 倍后保持笔画清晰',actual >= sharp*.95, JSON.stringify({cached,sharp,actual}));
  }
} finally {
  chrome.kill();
  if (!summarize(results)) process.exitCode=1;
}
