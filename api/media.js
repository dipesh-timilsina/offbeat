// Offbeat's optional public-file relay. Never extracts streams, follows redirects,
// sends authentication, or accepts arbitrary hosts. Direct browser downloads remain preferred.
const https=require('node:https');
const dns=require('node:dns').promises;
const net=require('node:net');
const {pipeline}=require('node:stream/promises');
const DEFAULT_PREFIX='https://upload.wikimedia.org/wikipedia/commons/';
const generic=new Set(['application/octet-stream','binary/octet-stream','application/ogg','application/mp4','application/x-matroska','application/x-download','application/force-download','']);
const extension=/\.(mp4|webm|mov|mkv|m4v|ogv|avi|mpg|mpeg|ts|mts|m2ts|3gp|3g2|wmv|asf|flv|mp3|mp2|m4a|m4b|wav|wave|ogg|oga|opus|flac|aac|aif|aiff|aifc|wma|mka|amr|ac3|caf|au|mid|midi|weba)$/i;
function publicIPv4(address){
 if(net.isIP(address)!==4)return false;
 const [a,b,c]=address.split('.').map(Number);
 return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===88&&c===99)||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
function validUrl(raw){
 if(typeof raw!=='string'||raw.length>4096)return null;
 let url;try{url=new URL(raw)}catch{return null}
 if(url.protocol!=='https:'||url.username||url.password||url.port||url.search||url.hash||net.isIP(url.hostname)||/%(?:2f|5c|2e)/i.test(url.pathname))return null;
 const prefixes=[DEFAULT_PREFIX,...(process.env.OFFBEAT_ALLOWED_MEDIA_PREFIXES||'').split(',').map(x=>x.trim()).filter(Boolean)];
 for(const value of prefixes){let prefix;try{prefix=new URL(value)}catch{continue}
  if(prefix.protocol!=='https:'||prefix.username||prefix.password||prefix.port||prefix.search||prefix.hash||!prefix.pathname.endsWith('/')||prefix.pathname==='/'||net.isIP(prefix.hostname))continue;
  if(url.origin===prefix.origin&&url.pathname.startsWith(prefix.pathname)&&url.pathname.length>prefix.pathname.length)return url;
 }
 return null;
}
function error(res,status,message){if(res.headersSent){res.destroy();return}res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify({error:message}))}
async function handler(req,res){
 res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='POST'){res.setHeader('Allow','POST');return error(res,405,'Use POST to request an approved media file.')}
 const origin=req.headers.origin;
 if(origin&&origin!=='https://'+req.headers.host)return error(res,403,'Cross-origin relay requests are not supported.');
 if(req.headers['sec-fetch-site']==='cross-site')return error(res,403,'Cross-site relay requests are not supported.');
 let body=req.body;try{if(typeof body==='string')body=JSON.parse(body)}catch{return error(res,400,'Invalid request.')}
 const url=validUrl(body?.url);
 if(!url)return error(res,403,'The relay only supports approved, public direct media sources. Use a permitted direct URL or import a local file.');
 let upstreamReq;
 try{
  const addresses=await dns.resolve4(url.hostname);
  if(!addresses.length||addresses.some(a=>!publicIPv4(a)))return error(res,403,'Source address is not publicly routable.');
  // Pin resolved address; prevent DNS rebinding. TLS still verifies the source hostname.
  const address=addresses[0];
  upstreamReq=https.request(url,{method:'GET',family:4,autoSelectFamily:false,lookup:(_host,options,cb)=>options?.all?cb(null,[{address,family:4}]):cb(null,address,4),headers:{'User-Agent':'Offbeat/2.0 (authorized public file import)','Accept':'audio/*, video/*, application/octet-stream','Accept-Encoding':'identity'}});
  const close=()=>{if(!res.writableFinished)upstreamReq.destroy()};
  res.once('close',close);
  upstreamReq.setTimeout(25000,()=>upstreamReq.destroy(new Error('Source timed out')));
  const upstream=await new Promise((resolve,reject)=>{upstreamReq.once('response',resolve);upstreamReq.once('error',reject);upstreamReq.end()});
  if(upstream.statusCode!==200){upstream.destroy();return error(res,502,'The source did not return a complete public file. Redirects and restricted responses are not relayed.')}
  const mime=String(upstream.headers['content-type']||'').split(';')[0].trim().toLowerCase();
  if(/\.(m3u8?|pls|mpd)$/i.test(url.pathname)||/mpegurl|dash\+xml|scpls/i.test(mime)||!(mime.startsWith('audio/')||mime.startsWith('video/')||generic.has(mime)&&extension.test(url.pathname))){upstream.destroy();return error(res,415,'The source does not return a direct audio or video file.')}
  if(upstream.headers['content-encoding']&&upstream.headers['content-encoding']!=='identity'){upstream.destroy();return error(res,502,'The source returned an encoded file. Import it directly instead.')}
  res.statusCode=200;res.setHeader('Content-Type',mime||'application/octet-stream');res.setHeader('X-Offbeat-Source','relay');res.setHeader('Cache-Control','no-store');
  const length=upstream.headers['content-length'];if(length&&/^\d+$/.test(length))res.setHeader('Content-Length',length);
  await pipeline(upstream,res)
 }catch(err){if(upstreamReq)upstreamReq.destroy();if(!res.headersSent&&!res.destroyed)error(res,502,'The approved source is unavailable. Try again or import the file locally.');else if(!res.destroyed)res.destroy()}
}
module.exports=handler;
