import {collectAssets} from './package-assets.mjs';
import {buildInstaller} from '../desktop/installer.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import {createWriteStream,readdirSync,statSync} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import { rolldown } from 'rolldown';
import JSZip from 'jszip';

const {version,license} = JSON.parse(readFileSync('package.json','utf8'));
const licenseText = readFileSync('LICENSE','utf8');
const out = 'releases/' + version;
const plugin = out + '/plugin';
mkdirSync(plugin, {recursive:true});
const sha256 = data => createHash('sha256').update(data).digest('hex');
async function compile(input,file,format) {
  const bundle = await rolldown({input,platform:'node',external:/^node:/});
  try { await bundle.write({format,file,minify:true,sourcemap:false,codeSplitting:false}); }
  finally { await bundle.close(); }
}
if(process.platform!=='win32'||process.arch!=='x64')throw Error('请用 Windows x64 和 64 位 Node.js 构建');
const {folder}=await import('../desktop/package.mjs');
const installer=buildInstaller(folder,out,version);
await compile('tools/dsh-entry.mjs',plugin+'/index.js','esm');

const resources = new JSZip();
const notices = collectAssets((path,bytes)=>resources.file(path,bytes),{includeZip:true});
const pak = await resources.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:3}});
writeFileSync(plugin+'/YIDU.pak',pak);
writeFileSync(plugin+'/LICENSE',licenseText);
writeFileSync(plugin+'/NOTICE.txt',notices);
writeFileSync(plugin+'/package.json',JSON.stringify({
  name:'dsh-yidu',version,type:'module',main:'./index.js',
  description:'已读·YIDU 本地阅读画布，使用 /yidu 启动',license,
  files:['index.js','cordis.patch.yml','YIDU.pak','LICENSE','NOTICE.txt'],
  dsh:{bundle:{patch:'./cordis.patch.yml'}}
},null,2));
writeFileSync(plugin+'/cordis.patch.yml','- insert:\n    - id: yidu\n      name: dsh-yidu\n');
const checks = [];
function record(filename){
  const hash=sha256(readFileSync(out+'/'+filename));
  checks.push(hash+'  '+filename);
  console.log(filename,hash);
}
if(!process.env.npm_execpath) throw Error('请使用 npm run package:win');
record(installer);
execFileSync(process.execPath,[process.env.npm_execpath,'pack','--ignore-scripts','--pack-destination','..'],{cwd:plugin,stdio:'inherit'});
record('dsh-yidu-'+version+'.tgz');
const app=new JSZip();
for(const name of readdirSync(folder,{recursive:true})){
  const file=join(folder,name);
  if(statSync(file).isFile()) app.file('YIDU/'+name.split(sep).join('/'),readFileSync(file));
}
const filename='YIDU-'+version+'-win-x64.zip';
await pipeline(app.generateNodeStream({compression:'DEFLATE',compressionOptions:{level:6},streamFiles:true}),
  createWriteStream(join(out,filename)));
record(filename);
writeFileSync(out+'/SHA256SUMS.txt',checks.join('\n')+'\n');
