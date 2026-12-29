const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawn}=require('child_process');
const PORT=process.env.PORT||8099,API=(process.env.BERA_API_BASE||'https://api.beratech.loc.cc').replace(/\/$/,''),KEY=process.env.IDE_API_KEY||'bera-ide-lyrics';
const styles=['ide','code','spotify','karaoke','imessage','whatsapp','terminal','retro','neon','vinyl','album','wave','quote'];
const jobs=new Map(),queue=[];let active=false;fs.mkdirSync(path.join(__dirname,'jobs'),{recursive:true});
const send=(res,c,o)=>{res.writeHead(c,{'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'content-type,x-api-key,x-browser-id','access-control-allow-methods':'GET,POST,OPTIONS'});res.end(JSON.stringify(o))};
const body=req=>new Promise(r=>{let d='';req.on('data',c=>d+=c);req.on('end',()=>{try{r(JSON.parse(d||'{}'))}catch{r({})}})});
const parseTime=v=>{if(v==null||v==='')return null;if(typeof v==='number')return v;let p=String(v).split(':').map(Number);return p.some(isNaN)?NaN:p.reduce((a,b)=>a*60+b,0)};
const clean=s=>String(s||'').replace(/\s*[\[(][^\])]*[\])]\s*/g,' ').replace(/\s+/g,' ').trim();
const norm=s=>clean(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,' ').trim();
const snippet=s=>String(s||'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().slice(0,180);
function apiHeaders(useKey=true){let h={'user-agent':'BeraIDE-Lyrics/1.1'};if(useKey&&process.env.BERA_API_KEY)h['x-api-key']=process.env.BERA_API_KEY;return h}
async function fetchTimeout(url,opts={},ms=30000){try{return await fetch(url,{...opts,signal:AbortSignal.timeout(ms)})}catch(e){throw Error(`Request timed out/failed for ${new URL(url).pathname}: ${e.message}`)}}
async function getJson(url){
 let attempts=process.env.BERA_API_KEY?[true,false]:[false],last;
 for(let useKey of attempts){
  let r=await fetchTimeout(url,{headers:apiHeaders(useKey)});
  let txt=await r.text();
  if(r.ok){try{return JSON.parse(txt)}catch{last=Error(`Bera API ${r.status} non-JSON: ${snippet(txt)}`);continue}}
  last=Error(`Bera API ${r.status}${useKey?' (key)':' (guest)'}: ${snippet(txt)||r.statusText}`);
  if(![401,403,429,502,503].includes(r.status))break;
 }
 throw last||Error('Bera API request failed');
}
function metadata(item,q,inputArtist){
 let track=clean(item?.title),subParts=String(item?.subtitle||'').split('•').map(s=>s.trim()).filter(Boolean);
 if(/^(song|video)$/i.test(subParts[0]||''))subParts.shift();
 let artist=clean(subParts[0]||'').replace(/\s*-\s*Topic$/i,'').trim();
 let parts=String(q||'').split(/\s+-\s+/).map(clean).filter(Boolean);
 if(track.includes(' - ')){
  let [a,...rest]=track.split(/\s+-\s+/),b=rest.join(' - ');
  if(norm(a)===norm(artist)||parts.some(p=>norm(p)===norm(a))||/fanpage|official|vevo/i.test(artist)){artist=a;track=clean(b)}
 }
 if(!artist||/^(unknown|various artists?)$/i.test(artist)){
  if(parts.length>1){
   let match=parts.findIndex(p=>norm(p)===norm(track));
   artist=match>=0?parts[1-match]:parts[parts.length-1];
   if(match<0)track=parts[0];
  }else artist=inputArtist||'Unknown artist';
 }
 return {track:track||parts[0]||String(q||''),artist:artist||inputArtist||'Unknown artist'};
}
function candidates(music){
 let seen=new Set(),out=[];
 for(let x of [music?.topResult,...(music?.results||[])]){
  let id=x?.videoId||x?.id;if(!id||seen.has(id))continue;
  // Skip artist/playlist browse entries: only playable tracks can be selected.
  if(x?.browseId&&!x?.videoId)continue;
  if(/^(artist|playlist)\b/i.test(String(x?.subtitle||'')))continue;
  seen.add(id);out.push({...x,id});
 }
 return out;
}
function searchResult(x,q){
 let meta=metadata(x,q),sub=String(x.subtitle||''),parts=sub.split('•').map(s=>s.trim()).filter(Boolean);
 let duration=parts.find(p=>/^\d+:\d{2}(:\d{2})?$/.test(p))||null;
 let views=parts.find(p=>/views|monthly audience/i.test(p))||null;
 let type=/^(song|video)$/i.test(parts[0]||'')?parts[0]:null;
 let thumbnail=x.thumbnail||(/^[\w-]{11}$/.test(x.id)?`https://i.ytimg.com/vi/${x.id}/hqdefault.jpg`:null);
 return {id:x.id,title:String(x.title||'').trim(),track:meta.track,artist:meta.artist,subtitle:sub,duration,views,type,thumbnail};
}
async function lyricsFor(meta,q){
 let parts=String(q||'').split(/\s+-\s+/).map(clean).filter(Boolean);
 let tries=[[meta.track,meta.artist],[meta.artist,meta.track]];
 if(parts.length>1)tries.push([parts[0],parts.slice(1).join(' - ')],[parts.slice(1).join(' - '),parts[0]]);
 let seen=new Set(),last;
 for(let [title,artist] of tries){
  let k=norm(title)+'|'+norm(artist);if(!title||!artist||seen.has(k))continue;seen.add(k);
  try{
   let L=await getJson(`${API}/api/lyrics?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`);
   if((L.synced&&L.synced.length)||L.plain)return {L,track:clean(L.title)||meta.track,artist:clean(L.artist)||meta.artist};
   last=Error(`No lyrics for ${title} - ${artist}`);
  }catch(e){last=e}
 }
 throw Error(`Lyrics lookup failed for ${meta.track} - ${meta.artist}: ${last?.message||'not found'}`);
}
function isAudio(buf,ct){
 if(!buf||buf.length<50000)return false;
 if(/json|html|text/i.test(ct||''))return false;
 let h=buf.subarray(0,12);
 return h.subarray(0,3).toString()==='ID3'||(h[0]===0xff&&(h[1]&0xe0)===0xe0)||h.subarray(0,4).toString()==='OggS'||h.subarray(0,4).toString()==='RIFF'||h.subarray(4,8).toString()==='ftyp';
}
async function downloadOnce(id,useKey){
 let url=`${API}/api/download/${encodeURIComponent(id)}`;
 for(let hop=0;hop<6;hop++){
  let sameApi=new URL(url).origin===new URL(API).origin;
  let r=await fetchTimeout(url,{redirect:'manual',headers:apiHeaders(useKey&&sameApi)},60000);
  if([301,302,303,307,308].includes(r.status)){
   let loc=r.headers.get('location');await r.arrayBuffer().catch(()=>{});
   if(!loc)throw Error(`Audio redirect ${r.status} without Location`);
   url=new URL(loc,url).toString();continue;
  }
  let buf=Buffer.from(await r.arrayBuffer()),ct=r.headers.get('content-type')||'';
  if(!r.ok)throw Error(`Audio upstream ${r.status}${useKey?' (key)':' (guest)'}: ${snippet(buf.toString('utf8',0,500))||r.statusText}`);
  if(!isAudio(buf,ct))throw Error(`Audio invalid (${buf.length} bytes, ${ct||'no content-type'}): ${snippet(buf.toString('utf8',0,500))}`);
  return buf;
 }
 throw Error('Audio download: too many redirects');
}
async function downloadAudio(items,exact=false){
 let errors=[],rounds=exact?3:2;
 for(let round=0;round<rounds;round++){
  for(let item of items.slice(0,5)){
   for(let useKey of (process.env.BERA_API_KEY?[true,false]:[false])){
    try{return {buf:await downloadOnce(item.id,useKey),item}}catch(e){errors.push(`${item.id}: ${e.message}`)}
   }
  }
 }
 throw Error('Audio download failed'+(exact?' for selected track':' for all results')+' — '+errors.slice(-4).join(' | '));
}
function exec(c,a,opts={}){
 return new Promise((resolve,reject)=>{
  let p=spawn(c,a,{detached:true,stdio:['ignore','pipe','pipe']}),out='',err='',done=false;
  let timeoutMs=opts.timeoutMs||120000,idleMs=opts.idleMs||60000,last=Date.now();
  let kill=why=>{if(done)return;done=true;clearInterval(timer);clearTimeout(hard);
   try{process.kill(-p.pid,'SIGTERM')}catch{try{p.kill('SIGTERM')}catch{}}
   setTimeout(()=>{try{process.kill(-p.pid,'SIGKILL')}catch{}},3000).unref?.();reject(Error(why))};
  let timer=setInterval(()=>{if(Date.now()-last>idleMs)kill(`${c} stalled: no progress for ${Math.round(idleMs/1000)}s`)},1000);
  let hard=setTimeout(()=>kill(`${c} timed out after ${Math.round(timeoutMs/1000)}s`),timeoutMs);
  p.stdout.on('data',d=>{last=Date.now();out+=d;let lines=out.split('\n');out=lines.pop();
   for(let line of lines){if(opts.onLine)opts.onLine(line.trim())}});
  p.stderr.on('data',d=>{last=Date.now();err=(err+d).slice(-4000)});
  p.on('error',e=>{if(!done){done=true;clearInterval(timer);clearTimeout(hard);reject(e)}});
  p.on('close',code=>{clearInterval(timer);clearTimeout(hard);if(done)return;done=true;
   code?reject(Error(snippet(err)||`${c} exited ${code}`)):resolve()});
 });
}
async function run(job){
 const set=(step,pct,note)=>Object.assign(job,{status:'running',step,progressPct:pct,note:note||null});
 try{
  let q=job.input.title,items,meta,selected=job.input.selected;
  if(selected?.id){
   // Exact user selection: never re-search or substitute the top result.
   set('selected',10,'using your selected track');
   items=[{id:selected.id,title:selected.title,subtitle:selected.artist}];
   meta={track:selected.track||selected.title,artist:selected.artist||job.input.artist||'Unknown artist'};
   q=`${meta.track} - ${meta.artist}`;
  }else{
   set('searching',10);
   let music=await getJson(`${API}/api/music/search?q=${encodeURIComponent(q)}`);
   items=candidates(music);if(!items.length)throw Error('Song not found on Bera API');
   meta=metadata(items[0],q,job.input.artist);
  }
  job.track=meta.track;job.artist=meta.artist;job.selectedId=selected?.id||items[0]?.id||null;
  set('lyrics',30);let found=await lyricsFor(meta,q),L=found.L;
  if(!selected?.id){job.track=found.track;job.artist=found.artist}
  job.lyricsSource=L.source||'bera-api';
  let synced=(L.synced||[]).map(x=>({time:+(x.time??x.start??x.seconds??x.timestamp??0),text:x.text||x.line||''})).filter(x=>x.text);
  if(synced.length&&synced.every(x=>x.time===0))synced=synced.map((x,i)=>({...x,time:i*4}));
  let start=job.input.start;if(start==null)start=synced[0]?.time||0;
  let dur=job.input.duration;if(job.input.end!=null)dur=job.input.end-start;
  dur=Math.max(6,Math.min(75,dur||30));job.start=start;job.duration=dur;
  let lines=synced.filter(x=>x.time>=start-0.5&&x.time<start+dur).map(x=>({time:Math.max(0,x.time-start),text:x.text}));
  if(!lines.length&&L.plain){let plain=L.plain.split('\n').map(s=>s.trim()).filter(Boolean).slice(0,40);lines=plain.map((text,i)=>({time:i*dur/Math.max(1,plain.length),text}))}
  if(!lines.length)throw Error('No synced or plain lyrics found for this song on Bera API');
  if(lines[0].time>0)lines.unshift({time:0,text:lines[0].text});
  set('audio',50);let dir=path.join(__dirname,'jobs',job.id);fs.mkdirSync(dir,{recursive:true});
  let raw=path.join(dir,'raw.mp3'),clip=path.join(dir,'clip.m4a'),out=path.join(dir,'out.mp4');
  let audio=await downloadAudio(items,!!selected?.id);fs.writeFileSync(raw,audio.buf);
  await exec('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-y','-ss',String(start),'-t',String(dur),'-i',raw,'-vn','-c:a','aac','-b:a','128k',clip],{timeoutMs:90000,idleMs:45000});
  set('rendering',70,'starting renderer');
  let spec={style:job.input.style,track:job.track,artist:job.artist,duration:dur,lines,audio:clip,out,spotifyStyle:job.input.spotifyStyle,codeLanguage:job.input.codeLanguage,ideEffect:job.input.ideEffect};
  fs.writeFileSync(path.join(dir,'spec.json'),JSON.stringify(spec));
  let started=Date.now();
  await exec('python3',[path.join(__dirname,'render.py'),path.join(dir,'spec.json')],{
   timeoutMs:+(process.env.RENDER_TIMEOUT_MS||Math.max(240000,dur*12000)),idleMs:+(process.env.RENDER_IDLE_MS||60000),
   onLine:line=>{let m=line.match(/^PROGRESS\s+(\d+)\s+(\d+)/);if(m){let n=+m[1],total=+m[2];
    set('rendering',Math.min(95,70+Math.round(25*n/Math.max(1,total))),`frame ${n}/${total} · ${Math.round((Date.now()-started)/1000)}s`)}}});
  if(!fs.existsSync(out)||fs.statSync(out).size<10000)throw Error('Render finished without a valid MP4');
  job.file=out;job.downloadFilename=(job.track+'_'+job.artist+'_'+job.input.style+'_lyrics').toLowerCase().replace(/[^a-z0-9]+/g,'_')+'.mp4';
  Object.assign(job,{status:'done',step:'done',progressPct:100,note:null,expiresAt:Date.now()+30*60e3});
 }catch(e){Object.assign(job,{status:'failed',step:'failed',error:String(e.message||e)})}
}
function pump(){if(active||!queue.length)return;active=true;let job=queue.shift();run(job).finally(()=>{active=false;pump()})}
const pub=j=>({success:true,jobId:j.id,status:j.status,step:j.step,progressPct:j.progressPct,note:j.note||null,track:j.track||null,artist:j.artist||null,selectedId:j.selectedId||j.input?.selected?.id||null,lyricsSource:j.lyricsSource||null,error:j.error||null,downloadUrl:j.status==='done'?`/v1/idelyrics/jobs/${j.id}/download`:null,previewUrl:j.status==='done'?`/v1/idelyrics/jobs/${j.id}/preview`:null,downloadFilename:j.downloadFilename||null});
http.createServer(async(req,res)=>{
 let u=new URL(req.url,'http://x');
 if(req.method==='OPTIONS')return send(res,204,{});
 if(u.pathname==='/health')return send(res,200,{success:true,status:'ok',queue:queue.length+(active?1:0),styles,ffmpeg:true,provider:'Bera API'});
 if(u.pathname==='/'||u.pathname==='/docs'){res.writeHead(200,{'content-type':'text/html'});return res.end(fs.readFileSync(path.join(__dirname,'public/index.html')))}
 let authed=req.headers['x-api-key']===KEY||(req.method==='GET'&&u.searchParams.get('key')===KEY);
 if(u.pathname.startsWith('/v1/')&&!authed)return send(res,401,{success:false,error:'Missing or invalid x-api-key'});
 if(req.method==='GET'&&u.pathname==='/v1/idelyrics/search'){
  let q=String(u.searchParams.get('q')||'').trim();
  if(!q||q.length>120)return send(res,400,{success:false,error:'q required (1-120 chars)'});
  try{
   let music=await getJson(`${API}/api/music/search?q=${encodeURIComponent(q)}`);
   let results=candidates(music).slice(0,30).map(x=>searchResult(x,q));
   return send(res,200,{success:true,query:q,count:results.length,results});
  }catch(e){return send(res,502,{success:false,error:String(e.message||e)})}
 }
 if(req.method==='POST'&&u.pathname==='/v1/idelyrics'){
  let b=await body(req);
  let sel=b.selected&&typeof b.selected==='object'?b.selected:{};
  let selectedId=String(sel.id||b.selectedId||b.trackId||'').trim();
  let selectedTitle=String(sel.track||sel.title||b.selectedTitle||'').trim();
  let selectedArtist=String(sel.artist||b.selectedArtist||b.artist||'').trim();
  let selected=null;
  if(selectedId){
   if(!/^[\w-]{6,64}$/.test(selectedId))return send(res,400,{success:false,error:'selected id is invalid'});
   if(!selectedTitle||selectedTitle.length>160)return send(res,400,{success:false,error:'selected title required (1-160 chars)'});
   if(selectedArtist.length>120)return send(res,400,{success:false,error:'selected artist too long'});
   selected={id:selectedId,title:selectedTitle,track:selectedTitle,artist:selectedArtist||undefined};
   if(!b.title)b.title=selectedArtist?`${selectedTitle} - ${selectedArtist}`:selectedTitle;
  }
  if(!b.title||String(b.title).length>180)return send(res,400,{success:false,error:'title required (1-180 chars)'});
  let style=b.style||'ide';if(!styles.includes(style))return send(res,400,{success:false,error:'unknown style',styles});
  let start=parseTime(b.start),end=parseTime(b.end),duration=parseTime(b.duration);
  if([start,end,duration].some(v=>v!=null&&(isNaN(v)||v<0)))return send(res,400,{success:false,error:'bad start/end/duration'});
  if(end!=null&&start!=null&&end<=start)return send(res,400,{success:false,error:'end must be greater than start'});
  let job={id:crypto.randomUUID(),status:'queued',step:'queued',progressPct:0,note:queue.length||active?'waiting for current render':null,input:{title:String(b.title),artist:b.artist?String(b.artist):selected?.artist,selected,start,end,duration,style,spotifyStyle:b.spotifyStyle,codeLanguage:b.codeLanguage,ideEffect:b.ideEffect==='typing'?'typing':'typography'}};
  jobs.set(job.id,job);queue.push(job);pump();
  return send(res,202,{success:true,jobId:job.id,status:'queued',statusUrl:`/v1/idelyrics/jobs/${job.id}`});
 }
 let m=u.pathname.match(/^\/v1\/idelyrics\/jobs\/([^/]+)(\/(download|preview))?$/);
 if(m){let j=jobs.get(m[1]);if(!j)return send(res,404,{success:false,error:'Job not found'});
  if(!m[3])return send(res,200,pub(j));
  if(j.status!=='done')return send(res,409,{success:false,error:'Job not done'});
  if(Date.now()>j.expiresAt)return send(res,410,{success:false,error:'Video expired'});
  let st=fs.statSync(j.file),range=req.headers.range;
  if(range){let[a,b]=range.replace('bytes=','').split('-');a=+a||0;b=b?+b:st.size-1;b=Math.min(b,st.size-1);
   res.writeHead(206,{'content-type':'video/mp4','content-range':`bytes ${a}-${b}/${st.size}`,'accept-ranges':'bytes','content-length':b-a+1,'cache-control':'private, max-age=1800'});return fs.createReadStream(j.file,{start:a,end:b}).pipe(res)}
  res.writeHead(200,{'content-type':'video/mp4','content-length':st.size,'accept-ranges':'bytes','cache-control':'private, max-age=1800','content-disposition':`${m[3]==='download'||u.searchParams.get('dl')?'attachment':'inline'}; filename="${j.downloadFilename}"`});return fs.createReadStream(j.file).pipe(res);
 }
 send(res,404,{success:false,error:'Not found'});
}).listen(PORT,()=>console.log('Bera IDE Lyrics http://localhost:'+PORT));
