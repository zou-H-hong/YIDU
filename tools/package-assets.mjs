import {readFileSync,readdirSync,statSync} from 'node:fs';
import {sep} from 'node:path';

export function collectAssets(emit,{includeZip=false}={}){
  // 只收录运行所需的生产文件，以及有分发许可的阅读字体。
  const licenses = ['dist/THIRD-PARTY.md','node_modules/ipaddr.js/LICENSE'];
  for (const item of readdirSync('dist',{recursive:true})) {
    const path = item.split(sep).join('/');
    const file = 'dist/' + path;
    if (!statSync(file).isFile()) continue;
    if (/^(fonts\/reader\/.*\.(txt|md)|pdfjs\/.*LICENSE[^/]*)$/.test(path)) licenses.push(file);
    else if (/^(index\.html|paper-(fiber|grain|laid)\.svg|assets\/[\w.-]+\.(js|mjs|css)|fonts\/reader\/[\w-]+\.woff2|pdfjs\/(cmaps|standard_fonts)\/[\w.-]+\.(bcmap|pfb|ttf))$/.test(path)) {
      const bytes = readFileSync(file);
      if (/\.(js|mjs|css)$/.test(path) && /sourceMappingURL=|__canvasStore|AaRuanBi|AaMaShangXingKai/.test(bytes.toString()))
        throw Error('检查生产资源 ' + path);
      emit(path,bytes);
    } else if (!/^(fonts\/Aa[\w]+\.(ttf|woff)|THIRD-PARTY.md)$/.test(path)) throw Error('检查新增文件 '+path);
  }
  if(includeZip)licenses.push("node_modules/jszip/LICENSE.markdown");
  return licenses.map(path=>path+'\n'+readFileSync(path,'utf8')).join('\n\n');
}
