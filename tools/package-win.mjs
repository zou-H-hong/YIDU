import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { sep, resolve } from 'node:path';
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
await compile('tools/windows-entry.mjs',out+'/app.cjs','cjs');
await compile('tools/dsh-entry.mjs',plugin+'/index.js','esm');

// 只收录运行所需的生产文件，以及有分发许可的阅读字体。
const resources = new JSZip();
const licenses = ['dist/THIRD-PARTY.md','node_modules/ipaddr.js/LICENSE','node_modules/jszip/LICENSE.markdown'];
for (const item of readdirSync('dist',{recursive:true})) {
  const path = item.split(sep).join('/');
  const file = 'dist/' + path;
  if (!statSync(file).isFile()) continue;
  if (/^(fonts\/reader\/.*\.(txt|md)|pdfjs\/.*LICENSE[^/]*)$/.test(path)) licenses.push(file);
  else if (/^(index\.html|paper-(fiber|grain|laid)\.svg|assets\/[\w.-]+\.(js|mjs|css)|fonts\/reader\/[\w-]+\.woff2|pdfjs\/(cmaps|standard_fonts)\/[\w.-]+\.(bcmap|pfb|ttf))$/.test(path)) {
    const bytes = readFileSync(file);
    if (/\.(js|mjs|css)$/.test(path) && /sourceMappingURL=|__canvasStore|AaRuanBi|AaMaShangXingKai/.test(bytes.toString()))
      throw Error('检查生产资源 ' + path);
    resources.file(path,bytes);
  } else if (!/^(fonts\/Aa[\w]+\.(ttf|woff)|THIRD-PARTY.md)$/.test(path)) throw Error('检查新增文件 '+path);
}
const pak = await resources.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:3}});
const notices = licenses.map(path=>path+'\n'+readFileSync(path,'utf8')).join('\n\n');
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
execFileSync(process.execPath,[process.env.npm_execpath,'pack','--ignore-scripts','--pack-destination','..'],{cwd:plugin,stdio:'inherit'});
record('dsh-yidu-'+version+'.tgz');
const runtimes={
  x64:['24.24.0','97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'],
  x86:['22.24.0','84d57b85e8e4feb8331359194863713979278f5d27e1c50a2cd9a83aacfb532d'],
};
for (const [arch,[release,hash]] of Object.entries(runtimes)) {
  const prefix='node-v'+release+'-win-'+arch;
  const archive=readFileSync('releases/'+prefix+'.zip');
  if (sha256(archive)!==hash) throw Error('官方 Node.js ZIP 校验失败 '+prefix);
  const node=await JSZip.loadAsync(archive);
  const exe=out+'/YIDU-'+arch+'.exe';
  writeFileSync(exe,await node.file(prefix+'/node.exe').async('nodebuffer'));
  const config=out+'/sea-'+arch+'.json',blob=out+'/sea-'+arch+'.blob';
  writeFileSync(config,JSON.stringify({main:out+'/app.cjs',output:blob,disableExperimentalSEAWarning:true}));
  execFileSync(resolve(exe),['--experimental-sea-config',config],{stdio:'inherit'});
  const signTool=process.env.SIGNTOOL || 'C:/Program Files (x86)/Windows Kits/10/bin/10.0.19041.0/x64/signtool.exe';
  execFileSync(signTool,['remove','/s',exe],{stdio:'inherit'});
  execFileSync(process.execPath,['releases/build-tools/node_modules/postject/dist/cli.js',exe,'NODE_SEA_BLOB',blob,
    '--sentinel-fuse','NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'],{stdio:'inherit'});
  const app=new JSZip();
  app.file('YIDU.exe',readFileSync(exe),{compression:'DEFLATE',compressionOptions:{level:5}});
  app.file('YIDU.pak',pak);
  app.file('LICENSE',licenseText);
  app.file('NOTICE.txt',notices+'\n\n'+await node.file(prefix+'/LICENSE').async('string'),{compression:'DEFLATE'});
  const filename='YIDU-'+version+'-win-'+arch+'.zip';
  writeFileSync(out+'/'+filename,await app.generateAsync({type:'nodebuffer'}));
  record(filename);
}
writeFileSync(out+'/SHA256SUMS.txt',checks.join('\n')+'\n');
