import json,math,os,random,subprocess,sys,textwrap,threading,time
from functools import lru_cache
from PIL import Image,ImageDraw,ImageFont,ImageFilter
job=json.load(open(sys.argv[1])); style=job['style']; land=style in('code','neon')
W,H=(1280,720) if land else (720,1280); FPS=int(os.environ.get('RENDER_FPS','15')); dur=job['duration']; lines=job['lines']
_prefix=os.environ.get('PREFIX','')
def _font(name,linux):
 for cand in (os.path.join(_prefix,'share/fonts/TTF',name) if _prefix else '',linux):
  if cand and os.path.exists(cand): return cand
 return linux
S=_font('DejaVuSans.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
B=_font('DejaVuSans-Bold.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')
M=_font('DejaVuSansMono.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf')
MB=_font('DejaVuSansMono-Bold.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf')
XB=_font('DejaVuSans-Bold.ttf','/usr/share/fonts/truetype/noto/NotoSansDisplay-ExtraBold.ttf')
@lru_cache(maxsize=128)
def F(p,s): return ImageFont.truetype(p,s)
def wrap(d,t,f,w):
 out=[]
 for para in str(t).split('\n'):
  cur=''
  for word in para.split():
   x=(cur+' '+word).strip()
   if d.textlength(x,font=f)<=w: cur=x
   else: out.append(cur);cur=word
  out.append(cur)
 return out
def text(d,xy,t,f,fill,anchor='la',spacing=8,align='left',stroke=0):
 d.multiline_text(xy,t,font=f,fill=fill,anchor=anchor,spacing=spacing,align=align,stroke_width=stroke,stroke_fill=(0,0,0))
def rr(d,box,r,fill,outline=None,width=1): d.rounded_rectangle(box,radius=r,fill=fill,outline=outline,width=width)
def cur(t):
 c=lines[0] if lines else {'time':0,'text':''}; idx=0
 for i,l in enumerate(lines):
  if l['time']<=t: c,idx=l,i
 return idx,c
def header(d,title,artist,dark=True):
 text(d,(36,30),title[:42],F(B,34),(255,255,255) if dark else (20,20,20))
 text(d,(36,74),artist[:48],F(S,24),(170,180,200) if dark else (90,90,90))
 text(d,(W-36,H-34),'bera lyrics • Bera Tech',F(S,19),(150,160,180),anchor='ra')
def progress(d,t,col=(29,185,84)):
 d.rectangle([36,H-70,W-36,H-62],fill=(70,70,80)); d.rectangle([36,H-70,36+(W-72)*min(1,t/dur),H-62],fill=col)
_tiles={}
def frame(t):
 idx,c=cur(t); prev=lines[idx-1]['text'] if idx else ''; nxt=lines[idx+1]['text'] if idx+1<len(lines) else ''
 title,artist=job['track'],job['artist']
 if style=='imessage': bg=(242,242,247)
 elif style=='whatsapp': bg=(11,20,26)
 elif style=='quote': bg=(245,240,230)
 elif style=='retro': bg=(35,25,55)
 elif style=='neon': bg=(5,0,18)
 elif style=='terminal': bg=(0,8,0)
 elif style=='spotify': bg=(18,60,38)
 else: bg=(13,17,23)
 img=Image.new('RGB',(W,H),bg); d=ImageDraw.Draw(img,'RGBA')
 if style in('ide','code'):
  d.rectangle([0,0,W,54],fill=(22,27,34))
  for i,col in enumerate([(255,95,86),(255,189,46),(39,201,63)]): d.ellipse([24+i*34,18,42+i*34,36],fill=col)
  text(d,(140,14),'lyrics.'+('py' if job.get('codeLanguage')=='python' else 'js')+'  —  Bera IDE Lyrics',F(M,22),(200,210,220))
  if style=='ide':
   d.rectangle([0,54,150,688 if job.get('ideEffect','typography')=='typography' else H],fill=(16,20,27))
   text(d,(18,80),'EXPLORER\n\n▾ src\n  lyrics.js\n  player.js\n  styles.css\n\n▾ assets\n  cover.png',F(M,20),(150,165,185),spacing=12)
   d.rectangle([150,54,152,688 if job.get('ideEffect','typography')=='typography' else H],fill=(40,48,60))
  x=168 if style=='ide' else 56
  fs=25 if land else 22; lh=66; font=F(M,fs); fontb=F(MB,fs)
  nxt_t=lines[idx+1]['time'] if idx+1<len(lines) else dur
  span=max(.4,nxt_t-c['time']); frac=max(0,min(1,(t-c['time'])/(span*.9)))
  full=c['text']; shown=full[:max(1,int(len(full)*frac))] if frac<1 else full
  scroll=(idx+frac)*lh; base_y=(520 if style=='ide' and job.get('ideEffect','typography')=='typography' else 470) if not land else 330
  def draw_line(j,txt,active,partial=False):
   yy=base_y+((j-idx-frac)*lh)
   if yy<76 or yy>(648 if style=='ide' and job.get('ideEffect','typography')=='typography' else H-230): return
   if active: rr(d,[x-8,yy-8,W-24,yy+lh-12],8,(32,42,54))
   text(d,(x,yy),f"{j+2:>3}",font,(90,105,125))
   cx=x+64; text(d,(cx,yy),'"',font,(255,160,90)); cx+=d.textlength('"',font=font)
   avail=W-cx-70; rows=wrap(d,txt,fontb if active else font,avail) or ['']
   col=(165,245,175) if active else (125,155,140)
   for ri,row in enumerate(rows[:2]): text(d,(cx,yy+ri*34),row,fontb if active else font,col)
   last=min(1,len(rows)-1); cx2=cx+d.textlength(rows[last],font=fontb if active else font)
   if not partial: text(d,(cx2,yy+last*34),'",',font,(255,160,90))
   elif int(t*2.2)%2==0: d.rectangle([cx2+4,yy+last*34+3,cx2+17,yy+last*34+fs+4],fill=(126,231,135))
  oy=base_y+((-1-idx-frac)*lh)
  if oy>76:
   text(d,(x,oy),'  1',font,(90,105,125))
   text(d,(x+64,oy),'lyrics = [' if job.get('codeLanguage')=='python' else 'const lyrics = [',fontb,(255,123,114))
  for j in range(max(0,idx-10),idx): draw_line(j,lines[j]['text'],False)
  draw_line(idx,shown,True,partial=frac<1)
  if style=='ide' and job.get('ideEffect','typography')=='typography':
   # Clean premium typography: no panel, one accent, smooth fade + rise.
   words=[w for w in full.split() if w]
   if words:
    # soft glow behind the type (precomputed once)
    global _glow
    try: glow=_glow
    except NameError:
     glow=Image.new('RGBA',(W,H),(0,0,0,0)); gd=ImageDraw.Draw(glow)
     gd.ellipse([60,660,W-60,1120],fill=(46,160,90,42))
     gd.ellipse([180,700,W-180,1080],fill=(56,120,220,26))
     _glow=glow=glow.filter(ImageFilter.GaussianBlur(90))
    band=img.crop((0,650,W,1160)).convert('RGBA'); img.paste(Image.alpha_composite(band,glow.crop((0,650,W,1160))).convert('RGB'),(0,650)); d=ImageDraw.Draw(img,'RGBA')
    d.line([(56,688),(W-56,688)],fill=(255,255,255,28),width=1)
    text(d,(56,716),(title+'  —  '+artist).upper(),F(M,19),(139,152,170))
    # fit type: largest size whose wrapped block fits width/height
    disp=[w.upper().strip('.,') for w in words]
    for fs in (88,80,72,64,56,48):
     tf=F(XB,fs)
     rows=[]; row=[]; rw=0; gap=int(fs*.34); maxw=W-112
     for wi,w in enumerate(disp):
      ww=d.textlength(w,font=tf)
      if row and rw+gap+ww>maxw: rows.append(row); row=[]; rw=0
      row.append((wi,w,ww)); rw+=(gap if len(row)>1 else 0)+ww
     if row: rows.append(row)
     if len(rows)*fs*1.14<=330: break
    lh=int(fs*1.14); y0=int(905-(len(rows)*lh)/2)
    for ri,row in enumerate(rows):
     total=sum(x[2] for x in row)+gap*(len(row)-1); cx=(W-total)/2; cy=y0+ri*lh+lh//2
     for wi,w,ww in row:
      center_x=cx+ww/2; cx+=ww+gap
      start=c['time']+span*.84*wi/max(1,len(words)); age=t-start
      pp=max(0,min(1,age/.42)); ease=1-(1-pp)**3
      active=(age>=0 and (wi==len(words)-1 or t<c['time']+span*.84*(wi+1)/max(1,len(words))))
      if age<0: col=(235,240,245,34)
      elif active: col=(126,231,135,int(255*ease))
      else: col=(242,245,248,int(235*ease))
      pad=26; akey=(w,fs,col[3]//32,active)
      tile=_tiles.get(akey)
      if tile is None:
       tile=Image.new('RGBA',(int(ww)+pad*2,fs+pad*2),(0,0,0,0)); td=ImageDraw.Draw(tile)
       td.text((pad,pad),w,font=tf,fill=col,anchor='la')
       if len(_tiles)>400: _tiles.clear()
       _tiles[akey]=tile
      rise=(1-ease)*18
      img.paste(tile,(int(center_x-tile.width/2),int(cy+rise-tile.height/2)),tile)
    d=ImageDraw.Draw(img,'RGBA')
  d.rectangle([0,H-118,W,H-86],fill=(0,90,160))
  text(d,(18,H-112),'⎇ main   ● typing…   Ln '+str(idx+2)+', Col '+str(len(shown)+4),F(M,20),(255,255,255))
  progress(d,t,(63,185,80)) if style=='ide' and job.get('ideEffect','typography')=='typography' else (text(d,(x,H-180),'▶ '+title+' — '+artist,F(B,28),(230,237,243)),progress(d,t,(63,185,80)))
 elif style=='spotify':
  for i in range(18): d.ellipse([-200+i*30,-300+i*18,500+i*20,400],fill=(29,185,84,12))
  rr(d,[60,90,660,690],28,(25,25,25)); text(d,(W//2,300),'♪',F(B,180),(29,185,84),anchor='ma')
  header(d,title,artist)
  if job.get('spotifyStyle')=='typography':
   text(d,(W//2,760),'\n'.join(wrap(d,c['text'].upper(),F(B,58),620)),F(B,58),(255,255,255),anchor='ma',align='center',spacing=10)
  else:
   text(d,(60,740),prev,F(B,34),(120,160,135)); text(d,(60,800),'\n'.join(wrap(d,c['text'],F(B,50),600)),F(B,50),(255,255,255),spacing=8); text(d,(60,1020),nxt,F(B,34),(120,160,135))
  progress(d,t)
 elif style=='karaoke':
  for i in range(40): d.ellipse([random.Random(i).randint(0,W),random.Random(i+99).randint(0,H),random.Random(i).randint(0,W)+8,random.Random(i+99).randint(0,H)+8],fill=(90,80,180,80))
  header(d,title,artist); words=c['text'].split(); end=lines[idx+1]['time'] if idx+1<len(lines) else dur; frac=max(0,min(1,(t-c['time'])/max(.1,end-c['time']))); done=int(len(words)*frac)
  y=430
  wi=0
  for chunk in [words[i:i+4] for i in range(0,len(words),4)]:
   x=60
   for w in chunk:
    col=(255,220,80) if wi<done else (210,210,230); wi+=1
    text(d,(x,y),w,F(B,54),col,stroke=2); x+=d.textlength(w+' ',font=F(B,54))
   y+=78
  text(d,(W//2,900),nxt,F(B,34),(180,180,220),anchor='ma',align='center'); progress(d,t,(255,220,80))
 elif style in('imessage','whatsapp'):
  wa=style=='whatsapp'; d.rectangle([0,0,W,110],fill=(18,27,34) if wa else (250,250,252))
  d.ellipse([30,25,90,85],fill=(0,168,132) if wa else (0,122,255)); text(d,(60,38),'♪',F(B,34),(255,255,255),anchor='ma')
  text(d,(110,28),artist,F(B,30),(255,255,255) if wa else (0,0,0)); text(d,(110,66),'online' if wa else 'iMessage',F(S,22),(0,168,132) if wa else (120,120,120))
  y=170
  for j,l in enumerate(lines[max(0,idx-4):idx+1]):
   active=(max(0,idx-4)+j==idx); f=F(S,32); ls=wrap(d,l['text'],f,430); h=len(ls)*42+34; x=250 if active else 45
   col=(0,92,75) if wa and active else (31,44,52) if wa else (0,122,255) if active else (229,229,234)
   rr(d,[x,y,x+470,y+h],28,col); text(d,(x+24,y+16),'\n'.join(ls),f,(255,255,255) if active or wa else (0,0,0),spacing=6); y+=h+24
  rr(d,[35,H-105,W-95,H-42],30,(31,44,52) if wa else (255,255,255),(80,90,100) if wa else (210,210,215)); text(d,(60,H-88),'Message',F(S,27),(140,150,160))
 elif style=='terminal':
  rnd=random.Random(7)
  for i in range(90): text(d,(rnd.randint(0,W),int((rnd.randint(0,H)+t*90)%H)),rnd.choice('01<>/\\$#'),F(M,22),(0,90,0))
  text(d,(45,55),'bera@lyrics:~$ ./play "'+title[:30]+'"',F(MB,28),(0,255,120))
  y=180
  for j,l in enumerate(lines[max(0,idx-4):idx+4]):
   active=(max(0,idx-4)+j==idx); text(d,(45,y),('> ' if active else '  ')+l['text'][:52],F(MB if active else M,31 if active else 26),(0,255,140) if active else (0,150,70)); y+=58
  if int(t*2)%2: d.rectangle([45,y+10,72,y+48],fill=(0,255,120))
 elif style=='retro':
  for yy in range(0,H,6): d.line([(0,yy),(W,yy)],fill=(0,0,0,70))
  rr(d,[45,90,W-45,980],45,(20,15,35),(180,160,220),5); header(d,title,artist)
  text(d,(W//2,360),'\n'.join(wrap(d,c['text'],F(B,56),560)),F(B,56),(255,210,120),anchor='ma',align='center',stroke=2)
  text(d,(W//2,760),'▶ PLAY   SP 0:'+f"{int(t):02d}",F(MB,30),(255,255,255),anchor='ma'); progress(d,t,(255,120,180))
 elif style=='neon':
  for r in range(28,0,-4): rr(d,[70-r,90-r,W-70+r,H-90+r],45,None,(255,0,180,18),3)
  rr(d,[70,90,W-70,H-90],45,None,(255,80,220),5); header(d,title,artist)
  text(d,(W//2,250),'\n'.join(wrap(d,c['text'],F(B,64),1000)),F(B,64),(120,240,255),anchor='ma',align='center',stroke=2)
 elif style=='vinyl':
  header(d,title,artist); cx,cy,r=W//2,470,300; ang=t*55
  d.ellipse([cx-r,cy-r,cx+r,cy+r],fill=(8,8,10),outline=(70,70,80),width=4)
  for rr_ in range(270,110,-28): d.ellipse([cx-rr_,cy-rr_,cx+rr_,cy+rr_],outline=(45,45,55),width=2)
  d.ellipse([cx-105,cy-105,cx+105,cy+105],fill=(220,40,70)); text(d,(cx,cy-28),'BERA',F(B,34),(255,255,255),anchor='ma')
  x=cx+math.cos(math.radians(ang))*250; y=cy+math.sin(math.radians(ang))*250; d.ellipse([x-14,y-14,x+14,y+14],fill=(255,255,255))
  text(d,(W//2,850),'\n'.join(wrap(d,c['text'],F(B,46),620)),F(B,46),(255,255,255),anchor='ma',align='center'); progress(d,t,(220,40,70))
 elif style=='album':
  for i in range(24): d.rectangle([0,i*55,W,i*55+28],fill=(20+i*4,20,70+i*5))
  rr(d,[80,110,640,670],24,(240,240,245)); text(d,(W//2,250),'♪',F(B,190),(30,30,60),anchor='ma'); text(d,(W//2,520),title[:30],F(B,42),(20,20,30),anchor='ma')
  text(d,(W//2,760),artist,F(S,32),(220,220,255),anchor='ma'); text(d,(W//2,860),'\n'.join(wrap(d,c['text'],F(B,48),620)),F(B,48),(255,255,255),anchor='ma',align='center'); progress(d,t,(255,200,80))
 elif style=='wave':
  header(d,title,artist)
  for i in range(42):
   h=80+abs(math.sin(t*3+i*.65))*330; x=45+i*15; d.rounded_rectangle([x,620-h/2,x+8,620+h/2],radius=4,fill=(80,200,255) if i%3 else (255,90,180))
  text(d,(W//2,850),'\n'.join(wrap(d,c['text'],F(B,50),620)),F(B,50),(255,255,255),anchor='ma',align='center'); progress(d,t,(80,200,255))
 elif style=='quote':
  text(d,(70,120),'“',F(B,180),(190,160,110)); text(d,(W//2,420),'\n'.join(wrap(d,c['text'],F(B,56),600)),F(B,56),(35,30,25),anchor='ma',align='center',spacing=14)
  d.line([(W//2-70,820),(W//2+70,820)],fill=(190,160,110),width=5); text(d,(W//2,860),f"{title} — {artist}",F(S,30),(100,90,75),anchor='ma')
 else:
  header(d,title,artist); text(d,(60,500),c['text'],F(B,50),(255,255,255))
 return img
cmd=['ffmpeg','-nostdin','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-i',job['audio'],'-map','0:v','-map','1:a','-t',str(dur),'-c:v','libx264','-preset','ultrafast','-tune','zerolatency','-crf','23','-pix_fmt','yuv420p','-c:a','copy','-movflags','+faststart','-shortest',job['out']]
p=subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
err=[]
def drain():
 for chunk in iter(lambda:p.stderr.read(4096),b''): err.append(chunk)
threading.Thread(target=drain,daemon=True).start()
total=max(1,int(dur*FPS)); started=time.time(); last=0
try:
 for n in range(total):
  p.stdin.write(frame(n/FPS).tobytes())
  if n+1==total or n+1-last>=FPS:
   last=n+1; print(f'PROGRESS {n+1} {total}',flush=True)
except BrokenPipeError:
 pass
try: p.stdin.close()
except BrokenPipeError: pass
rc=p.wait()
if rc: print(b''.join(err).decode(errors='replace')[-2000:]); sys.exit(rc)
print('rendered',job['out'],f'in {time.time()-started:.1f}s',flush=True)
