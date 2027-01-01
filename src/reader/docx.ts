// 保留纯文本偏移用于找回旧标注。只从离线转换结果中提取嵌入的图片。
export async function readDocx(blob: Blob) {
  const mammoth = await import('mammoth/mammoth.browser');
  const arrayBuffer=await blob.arrayBuffer();
  const {value} = await mammoth.extractRawText({arrayBuffer});
  const text:string=value.replace(/\r\n/g,'\n').trim();
  const pictures:Record<number,string[]>={};
  const headings:{title:string;offset:number;depth:number}[]=[];
  try {
    const converted=await mammoth.convertToHtml({arrayBuffer});
    const template=document.createElement('template');
    template.innerHTML=converted.value;
    const paras=text.split(/\n{2,}/);
    let index=0;
    let offset=0;
    for(const node of template.content.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li')) {
      const fragment=node.textContent?.trim();
      if(fragment){
        const found=paras.findIndex((p,i)=>i>=index && p.includes(fragment));
        if(found>=0)index=found;
        const at=text.indexOf(fragment,offset);
        if(at>=0){
          if(/^H[1-6]$/.test(node.tagName))headings.push({title:fragment.slice(0,120),depth:Number(node.tagName[1])-1,offset:at});
          offset=at+fragment.length;
        }
      }
      for(const img of node.querySelectorAll('img')){
        if(img.closest('p,li,h1,h2,h3,h4,h5,h6')!==node)continue;
        const src=img.getAttribute('src')??'';
        if(/^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(src)) (pictures[index]??=[]).push(src);
      }
    }
  } catch { /* 缺失图片不阻断正文阅读 */ }
  return {text,pictures,headings};
}
