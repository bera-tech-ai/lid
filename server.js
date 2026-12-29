const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawn}=require('child_process');
const PORT=process.env.PORT||8099,API=process.env.BERA_API_BASE||'https://api.beratech.loc.cc',KEY=process.env.IDE_API_KEY||'bera-ide-lyrics';
const styles=['ide','code','spotify','karaoke','imessage','whatsapp','terminal','retro','neon','vinyl','album','wave','quote'];
const jobs=new Map(); fs.mkdirSync(path.join(__dirname,'jobs'),{recursive:true});
const send=(res,c,o)=>{res.writeHead(c,{'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'content-type,x-api-key,x-browser-id','access-control-allow-methods':'GET,POST,OPTIONS'});res.end(JSON.stringify(o))};
const body=req=>new Promise(r=>{let d='';req.on('data',c=>d+=c);req.on('end',()=>{try{r(JSON.parse(d||'{}'))}catch{r({})}})});
const parseTime=v=>{if(v==null||v==='')return null;if(typeof v==='number')return v;let p=String(v).split(':').map(Number);return p.some(isNaN)?NaN:p.reduce((a,b)=>a*60+b,0)};
async function getJson(u){let r=await fetch(u,{headers:process.env.BERA_API_KEY?{'x-api-key':process.env.BERA_API_KEY}:{}});if(!r.ok)throw Error('Bera API '+r.status);return r.json()}
async function run(job){
 const set=(step,pct,note)=>Object.assign(job,{status:'running',step,progressPct:pct,note:note||null});
 try{
  set('searching',10); let q=job.input.title;
  let [music,lyr]=await Promise.all([getJson(`${API}/api/music/search?q=${encodeURIComponent(q)}`),Promise.resolve(null)]);
  let top=music.topResult||music.results?.[0]; if(!top)throw Error('Song not found on Bera API');
  job.track=top.title.replace(/\s*\(.*?\)\s*/g,'').trim(); job.artist=(top.subtitle||'').split('•')[0].trim()||job.input.artist||'Unknown artist';
  let parts=q.split(/\s+-\s+/); if(parts.length>1){job.track=parts[0].trim();job.artist=parts.slice(1).join(' - ').trim()}
  set('lyrics',30); let L=await getJson(`${API}/api/lyrics?title=${encodeURIComponent(job.track)}&artist=${encodeURIComponent(job.artist)}`);
  job.lyricsSource=L.source||'bera-api'; let synced=(L.synced||[]).map(x=>({time:+x.time??+x.start??0,text:x.text||x.line||''})).filter(x=>x.text);
  // synced items may use seconds field variants
  if(synced.length&&synced.every(x=>x.time===0)) synced=(L.synced||[]).map((x,i)=>({time:+(x.seconds??x.timestamp??i*4),text:x.text||x.line||''}));
  let start=job.input.start;
  if(start==null) start=synced[0]?.time||0;
  let dur=job.input.duration; if(job.input.end!=null)dur=job.input.end-start;
  dur=Math.max(6,Math.min(75,dur||30)); job.start=start;job.duration=dur;
  let lines=synced.filter(x=>x.time>=start-0.5&&x.time<start+dur).map(x=>({time:Math.max(0,x.time-start),text:x.text}));
  if(!lines.length&&L.plain){let plain=L.plain.split('\n').map(s=>s.trim()).filter(Boolean).slice(0,40);lines=plain.map((text,i)=>({time:i*dur/Math.max(1,plain.length),text}))}
  if(!lines.length)throw Error('No synced or plain lyrics found for this song on Bera API');
  if(lines[0].time>0)lines.unshift({time:0,text:lines[0].text});
  set('audio',50); let dir=path.join(__dirname,'jobs',job.id);fs.mkdirSync(dir,{recursive:true});
  let raw=path.join(dir,'raw.mp3'),clip=path.join(dir,'clip.m4a'),out=path.join(dir,'out.mp4');
  let ar=await fetch(`${API}/api/download/${top.id||top.videoId}`,{headers:process.env.BERA_API_KEY?{'x-api-key':process.env.BERA_API_KEY}:{}});
  if(!ar.ok)throw Error('Audio download failed '+ar.status);
  fs.writeFileSync(raw,Buffer.from(await ar.arrayBuffer())); if(fs.statSync(raw).size<10000)throw Error('Audio file too small / invalid');
  await exec('ffmpeg',['-y','-ss',String(start),'-t',String(dur),'-i',raw,'-vn','-c:a','aac','-b:a','160k',clip]);
  set('rendering',70); let spec={style:job.input.style,track:job.track,artist:job.artist,duration:dur,lines,audio:clip,out,spotifyStyle:job.input.spotifyStyle,codeLanguage:job.input.codeLanguage};
  fs.writeFileSync(path.join(dir,'spec.json'),JSON.stringify(spec));
  await exec('python3',[path.join(__dirname,'render.py'),path.join(dir,'spec.json')]);
  job.file=out;job.downloadFilename=(job.track+'_'+job.artist+'_'+job.input.style+'_lyrics').toLowerCase().replace(/[^a-z0-9]+/g,'_')+'.mp4';
  Object.assign(job,{status:'done',step:'done',progressPct:100,expiresAt:Date.now()+30*60e3});
 }catch(e){Object.assign(job,{status:'failed',step:'failed',error:String(e.message||e)})}
}
function exec(c,a){return new Promise((res,rej)=>{let p=spawn(c,a),e='';p.stderr.on('data',d=>e+=d);p.on('close',code=>code?rej(Error(e.slice(-800))):res())})}
const pub=j=>({success:true,jobId:j.id,status:j.status,step:j.step,progressPct:j.progressPct,track:j.track||null,artist:j.artist||null,lyricsSource:j.lyricsSource||null,note:j.note||null,error:j.error||null,downloadUrl:j.status==='done'?`/v1/idelyrics/jobs/${j.id}/download`:null,previewUrl:j.status==='done'?`/v1/idelyrics/jobs/${j.id}/preview`:null,downloadFilename:j.downloadFilename||null});
http.createServer(async(req,res)=>{
 let u=new URL(req.url,'http://x');
 if(req.method==='OPTIONS')return send(res,204,{});
 if(u.pathname==='/health')return send(res,200,{success:true,status:'ok',queue:[...jobs.values()].filter(j=>j.status==='running'||j.status==='queued').length,styles,ffmpeg:true,provider:'Bera API'});
 if(u.pathname==='/'||u.pathname==='/docs'){res.writeHead(200,{'content-type':'text/html'});return res.end(fs.readFileSync(path.join(__dirname,'public/index.html')))}
 if(u.pathname.startsWith('/v1/')&&req.headers['x-api-key']!==KEY)return send(res,401,{success:false,error:'Missing or invalid x-api-key'});
 if(req.method==='POST'&&u.pathname==='/v1/idelyrics'){
  let b=await body(req); if(!b.title||String(b.title).length>120)return send(res,400,{success:false,error:'title required (1-120 chars)'});
  let style=b.style||'ide'; if(!styles.includes(style))return send(res,400,{success:false,error:'unknown style',styles});
  let start=parseTime(b.start),end=parseTime(b.end),duration=parseTime(b.duration);
  if([start,end,duration].some(v=>v!=null&&(isNaN(v)||v<0)))return send(res,400,{success:false,error:'bad start/end/duration'});
  if(end!=null&&start!=null&&end<=start)return send(res,400,{success:false,error:'end must be greater than start'});
  let job={id:crypto.randomUUID(),status:'queued',step:'queued',progressPct:0,input:{title:String(b.title),start,end,duration,style,spotifyStyle:b.spotifyStyle,codeLanguage:b.codeLanguage}};
  jobs.set(job.id,job); run(job);
  return send(res,202,{success:true,jobId:job.id,status:'queued',statusUrl:`/v1/idelyrics/jobs/${job.id}`});
 }
 let m=u.pathname.match(/^\/v1\/idelyrics\/jobs\/([^/]+)(\/(download|preview))?$/);
 if(m){let j=jobs.get(m[1]);if(!j)return send(res,404,{success:false,error:'Job not found'});
  if(!m[3])return send(res,200,pub(j));
  if(j.status!=='done')return send(res,409,{success:false,error:'Job not done'});
  if(Date.now()>j.expiresAt)return send(res,410,{success:false,error:'Video expired'});
  let st=fs.statSync(j.file),range=req.headers.range;
  if(range){let[a,b]=range.replace('bytes=','').split('-');a=+a||0;b=b?+b:st.size-1;res.writeHead(206,{'content-type':'video/mp4','content-range':`bytes ${a}-${b}/${st.size}`,'accept-ranges':'bytes','content-length':b-a+1});return fs.createReadStream(j.file,{start:a,end:b}).pipe(res)}
  res.writeHead(200,{'content-type':'video/mp4','content-length':st.size,'content-disposition':`${m[3]==='download'||u.searchParams.get('dl')?'attachment':'inline'}; filename="${j.downloadFilename}"`});return fs.createReadStream(j.file).pipe(res);
 }
 send(res,404,{success:false,error:'Not found'});
}).listen(PORT,()=>console.log('Bera IDE Lyrics http://localhost:'+PORT));
