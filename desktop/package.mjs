import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {packager} from '@electron/packager';
import {rolldown} from 'rolldown';
import {collectAssets} from '../tools/package-assets.mjs';

const json=path=>JSON.parse(readFileSync(path,'utf8'));
const {version,license}=json('package.json');
const electronVersion=json('desktop/node_modules/electron/package.json').version;
const platform=process.platform, arch=process.arch;
const out=resolve('releases/desktop');
mkdirSync(out,{recursive:true});
// 每次从空白暂存目录打包，不复制开发仓库、旧字体或个人资料。
const dir=mkdtempSync(join(out,'stage-'));
const notices=collectAssets((name,data)=>{
  const file=join(dir,'web',name);
  mkdirSync(dirname(file),{recursive:true});
  writeFileSync(file,data);
});
const manifest={name:'yidu',productName:'已读',version,license,author:'葓hong',main:'main.cjs'};
writeFileSync(join(dir,'package.json'),JSON.stringify(manifest,null,2));
copyFileSync('desktop/preload.cjs',join(dir,'preload.cjs'));
writeFileSync(join(dir,'NOTICE.txt'),notices);
copyFileSync('LICENSE',join(dir,'LICENSE'));
const bundle=await rolldown({input:'desktop/main.mjs',platform:'node',
  external:id=>id.startsWith('node:')||id==='electron'});
try{await bundle.write({format:'cjs',file:join(dir,'main.cjs'),codeSplitting:false})}
finally{await bundle.close()}

const cache=resolve('releases/electron-cache');
const zip='electron-v'+electronVersion+'-'+platform+'-'+arch+'.zip';
let electronZipDir;
if(existsSync(join(cache,zip))){
  const sha=createHash('sha256').update(readFileSync(join(cache,zip))).digest('hex');
  if(sha!==json('desktop/node_modules/electron/checksums.json')[zip])throw Error('Electron 校验失败');
  electronZipDir=cache;
}
const [folder]=await packager({
  dir,out,platform,arch,electronVersion,electronZipDir,name:'YIDU',executableName:'YIDU',
  appVersion:version,appBundleId:'com.yidu.canvas',appCopyright:'Copyright © 2027 葓hong (zou-H-hong)',
  win32metadata:{CompanyName:'葓hong',ProductName:'已读',FileDescription:'已读'},
  icon:platform==='win32'?resolve('desktop/yidu.ico'):undefined,
  asar:true,prune:false,overwrite:true,
});
if(!folder)throw Error('桌面版未生成');
export {folder};
if(platform==='win32'){
  copyFileSync('LICENSE',join(folder,'LICENSE-YIDU.txt'));
  copyFileSync(join(dir,'NOTICE.txt'),join(folder,'NOTICE.txt'));
}
console.log('已读桌面版',folder);
