import {lookup} from 'node:dns/promises';
import {request as http} from 'node:http';
import {request as https} from 'node:https';
import ipaddr from 'ipaddr.js';

function publicAddress(address){
  const ip=ipaddr.process(address);
  return ip.range()==='unicast'&&(ip.kind()==='ipv4'||ip.match(ipaddr.parse('2000::'),3));
}

// 本地应用只读取公共网页。每次重定向重新检查地址，连接使用已经检查的 IP。
async function download(url,image,signal,redirects=0){
  if(redirects>5)throw Error('网页重定向次数过多');
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port)
    throw Error('只支持普通 HTTP 或 HTTPS 公开链接');
  const host=url.hostname.replace(/^\[|\]$/g,'');
  const addresses=await lookup(host,{all:true});
  if(!addresses.length||addresses.some(a=>!publicAddress(a.address)))throw Error('只支持公网地址');
  const target=addresses.find(a=>a.family===4)??addresses[0];
  const response=await new Promise((resolve,reject)=>{
    const req=(url.protocol==='https:'?https:http)(url,{
      agent:false,signal,family:target.family,
      lookup:(_host,_opts,done)=>done(null,target.address,target.family),
      headers:{accept:image?'image/avif,image/webp,image/png,image/jpeg,image/gif':'text/html,application/xhtml+xml,text/plain',
        'user-agent':'Mozilla/5.0 (compatible; CanvasReader/1.0)','accept-encoding':'identity'},
    },resolve);
    req.on('error',reject);
    req.end();
  });
  const status=response.statusCode;
  if([301,302,303,307,308].includes(status)&&response.headers.location){
    response.destroy();
    return download(new URL(response.headers.location,url),image,signal,redirects+1);
  }
  const mime=response.headers['content-type']||'';
  const type=mime.split(';')[0].trim().toLowerCase();
  if(status!==200||!(image?/^image\/(png|jpeg|gif|webp|avif)$/.test(type):['text/html','application/xhtml+xml','text/plain'].includes(type))){
    response.destroy();
    throw Error(status===200?'链接没有返回可阅读的网页':'网站返回 HTTP '+status);
  }
  const chunks=[];
  let length=0;
  for await(const chunk of response){
    length+=chunk.length;
    if(length>8*1024*1024)throw Error('单个资源超过 8 MB');
    chunks.push(chunk);
  }
  const data=Buffer.concat(chunks);
  if(image)return {data:'data:'+type+';base64,'+data.toString('base64')};
  const charset=/charset\s*=\s*["']?([\w-]+)/i;
  const encoding=mime.match(charset)?.[1]??data.toString('ascii',0,2048).match(charset)?.[1]??'utf-8';
  let decoder;
  try{decoder=new TextDecoder(encoding)}catch{decoder=new TextDecoder()}
  return {url:url.href,html:decoder.decode(data),plain:type==='text/plain'};
}

// 网页服务和桌面版共用同一套下载限制，入口各自校验请求来源。
export async function readArticle(input,signal){
  if(input.length>10000)throw Error('网址太长');
  const {url,image}=JSON.parse(input);
  return download(new URL(url),image===true,signal);
}

export async function readWeb(req,res){
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','no-store');
    const host=req.headers.host;
    if(req.method!=='POST'||!/^((localhost|127\.0\.0\.1)|\[::1\])(:\d+)?$/i.test(host)||
      req.headers.origin!=='http://'+host||req.headers['x-canvas-reader']!=='1'||
      !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)){
      res.statusCode=403;res.end('{}');return;
    }
    const ctrl=new AbortController();
    res.once('close',()=>ctrl.abort());
    const timer=setTimeout(()=>ctrl.abort(),16000);
    try{
      let input='';
      for await(const chunk of req){
        input+=chunk;
        if(input.length>10000)throw Error('网址太长');
      }
      const result=await readArticle(input,ctrl.signal);
      res.end(JSON.stringify(result));
    }catch(e){
      res.statusCode=400;
      res.end(JSON.stringify({error:ctrl.signal.aborted?'网站响应超时':/^[\u4e00-\u9fa5]/.test(e.message)?e.message:'该网页暂时无法读取'}));
    }finally{clearTimeout(timer)}
}

function mount(server){
  server.middlewares.use('/__canvas/read-web',readWeb);
}

export const webReader={name:'canvas-web-reader',configureServer:mount,configurePreviewServer:mount};
