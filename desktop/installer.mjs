import {execFileSync} from 'node:child_process';
import {existsSync, readdirSync, statSync, writeFileSync, unlinkSync} from 'node:fs';
import {join, resolve} from 'node:path';

export function buildInstaller(folder, out, version) {
  const portable=resolve('releases/build-tools/nsis-3.13/Bin/makensis.exe');
  const compiler=process.env.MAKENSIS || (existsSync(portable) ? portable : 'makensis.exe');
  const filename='YIDU-Setup-'+version+'-win-x64.exe';
  const list=resolve(out,'uninstall-files.nsh');
  const files=[], dirs=[];
  let bytes=0;
  for(const name of readdirSync(folder,{recursive:true})){
    if(!/^[\w.\\-]+$/.test(name))throw Error('检查桌面程序文件名 '+name);
    const stat=statSync(join(folder,name));
    if(stat.isDirectory())dirs.push(name);
    else {
      files.push('Delete "$INSTDIR\\'+name+'"');
      bytes+=stat.size;
    }
  }
  // 仅移除空目录，绝不递归删除用户选择的安装路径。
  dirs.sort((a,b)=>b.length-a.length);
  writeFileSync(list,files.concat(dirs.map(name=>'RMDir "$INSTDIR\\'+name+'"')).join('\n')+'\n');
  try{
    execFileSync(compiler,['/V3','/INPUTCHARSET','UTF8','/DVERSION='+version,
      '/DAPP='+resolve(folder),'/DOUTPUT='+resolve(out,filename),'/DREMOVE_LIST='+list,
      '/DSIZE_KB='+Math.ceil(bytes/1024),resolve('desktop/installer.nsi')],{stdio:'inherit'});
  }catch(error){
    if(error.code==='ENOENT')throw Error('找不到 NSIS 3.13，请按 docs/development.md 设置 MAKENSIS。');
    throw error;
  }finally{unlinkSync(list)}
  return filename;
}
