"""Compose a 1080x1920 anchor news reel.
Inputs (job.json): anchor video (talking head, static position), matte png, story photos,
voice audio, sentence timings, headline, ticker, location, out path.
"""
import json,sys,os,subprocess,math,cv2,numpy as np
from PIL import Image,ImageDraw,ImageFont,ImageFilter
from gujarati_text import sanitize_headline, sanitize_poster_text
J=json.load(open(sys.argv[1],encoding='utf8'))
J['headline']=sanitize_headline(J.get('headline'))
J['location']=sanitize_poster_text(J.get('location') or 'કાલાવડ')
J['ticker']=[sanitize_headline(t) for t in (J.get('ticker') or [])]
if J.get('chip'): J['chip']=sanitize_poster_text(J.get('chip'))
W,H,FPS=1080,1920,30
FONT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','public','fonts','BalooBhai2-')   # has Gujarati digits (Hind Vadodara renders them as tofu boxes)
LAT=FONT.replace('BalooBhai2-','NotoSans-Black.ttf')
import os
if not os.path.exists(LAT):
    import glob; c=glob.glob('/usr/share/fonts/**/NotoSans-Black*.ttf',recursive=True)+glob.glob('/usr/share/fonts/**/NotoSans-Bold*.ttf',recursive=True); LAT=c[0] if c else FONT+'Bold.ttf'
F=lambda w,s: ImageFont.truetype(FONT+('ExtraBold' if w=='Bold' else 'Bold')+'.ttf',s,layout_engine=ImageFont.Layout.RAQM)
RED=(227,30,36); INK=(10,13,20); WHITE=(255,255,255)
dur=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',J['audio']]).decode())
N=int(math.ceil(dur*FPS))+int(FPS*0.6)
if J.get('max_sec'): N=min(N,int(J['max_sec']*FPS))

# ---------- background: blurred dark story photo + studio gradient ----------
photos=[Image.open(p).convert('RGB') for p in J['photos']]
def cover(im,w,h):
    s=max(w/im.width,h/im.height); im=im.resize((int(im.width*s+0.5),int(im.height*s+0.5)),Image.LANCZOS)
    x=(im.width-w)//2; y=(im.height-h)//2; return im.crop((x,y,x+w,y+h))
bg=cover(photos[0],W,H).filter(ImageFilter.GaussianBlur(38))
bg=Image.blend(bg,Image.new('RGB',(W,H),(8,10,18)),0.62)
g=np.zeros((H,W,3),np.float32)
yy=np.linspace(0,1,H)[:,None]; xx=np.linspace(-1,1,W)[None,:]
glow=np.exp(-((xx*1.1)**2+((yy-0.72)*2.6)**2))[...,None]*np.array([40,60,120])   # blue studio glow behind anchor
BG=np.clip(np.asarray(bg,np.float32)+glow,0,255)

# ---------- story window (Ken Burns over the real photos) ----------
PX,PY,PW,PH=36,176,1008,700
def kb_frame(i):
    t=i/N; k=len(photos); seg=min(int(t*k),k-1); lt=(t*k-seg)
    im=photos[seg]
    base=max(PW/im.width,PH/im.height)
    # 3 moves cycle: slow zoom-in, pan, zoom-out
    mode=(i*3//N)%3
    z=1.0+0.18*((i/N*3)%1.0) if mode==0 else (1.12 if mode==1 else 1.18-0.18*((i/N*3)%1.0))
    s=base*z; cw,ch=PW/s,PH/s
    cx=im.width/2+(((i/N*3)%1.0)-0.5)*(im.width-cw)*0.8 if mode==1 else im.width/2
    cy=im.height/2
    x0=max(0,min(im.width-cw,cx-cw/2)); y0=max(0,min(im.height-ch,cy-ch/2))
    M=np.array([[s,0,-x0*s],[0,s,-y0*s]],np.float32)
    return cv2.warpAffine(PHOTOS_NP[seg],M,(PW,PH),flags=cv2.INTER_LANCZOS4,borderMode=cv2.BORDER_REFLECT)
PHOTOS_NP=[np.asarray(p,np.float32) for p in photos]
rmask=Image.new('L',(PW,PH),0); ImageDraw.Draw(rmask).rounded_rectangle((0,0,PW-1,PH-1),30,fill=255)
RMASK=np.asarray(rmask,np.float32)[...,None]/255
# bottom scrim inside window for captions
scr=np.ones((PH,1,1),np.float32); scr[int(PH*0.55):,0,0]=np.linspace(1,0.35,PH-int(PH*0.55)); 

# ---------- anchor ----------
cap=cv2.VideoCapture(J['anchor']); AF=cap.get(5); AW=int(cap.get(3)); AH=int(cap.get(4))
matte=np.asarray(Image.open(J['matte']).convert('L').resize((AW,AH)),np.float32)/255
top=J.get('anchor_head_top',40); sc=(H-J.get('anchor_top_y',960))/(AH-top)
aw,ah=int(AW*sc),int(AH*sc); ax=int(W/2-J.get('anchor_face_x',AW/2)*sc); ay=H-ah
matte_s=cv2.resize(matte,(aw,ah))[...,None]
# soft contact shadow under anchor edges
def anchor_frame(i):
    want=int(i/FPS*AF)
    global _af,_ai
    while _ai<want or _af is None:
        ok,fr=cap.read()
        if not ok: break
        _af=fr; _ai+=1
    return cv2.resize(cv2.cvtColor(_af,cv2.COLOR_BGR2RGB),(aw,ah),interpolation=cv2.INTER_AREA).astype(np.float32)
_af=None;_ai=-1

# ---------- static overlay (brand, chip, lower third) ----------
ov=Image.new('RGBA',(W,H),(0,0,0,0)); d=ImageDraw.Draw(ov)
# top scrim
for y in range(170): d.line([(0,y),(W,y)],fill=(0,0,0,int(150*(1-y/170))))
# brand mark: red tile + wordmark
d.rounded_rectangle((44,52,44+76,52+76),20,fill=RED)
d.polygon([(64,80),(84,80),(102,66),(102,116),(84,102),(64,102)],fill=WHITE)  # megaphone glyph
lf=ImageFont.truetype(LAT,36); sf=ImageFont.truetype(LAT,18)
d.text((136,56),'AT THIS TIME',font=lf,fill=WHITE)
d.rounded_rectangle((136,106,168,111),3,fill=RED); d.text((178,99),'M E D I A',font=sf,fill=(255,255,255,200))
# live chip right
lc=F('Bold',30); txt=J.get('chip','તાજા સમાચાર'); tw=d.textlength(txt,font=lc)
d.rounded_rectangle((W-44-tw-64,64,W-44,116),26,fill=(255,255,255,40),outline=(255,255,255,90),width=2)
d.ellipse((W-44-tw-44,82,W-44-tw-28,98),fill=RED); d.text((W-44-tw-18,63),txt,font=lc,fill=WHITE)
# window frame
d.rounded_rectangle((PX-2,PY-2,PX+PW+1,PY+PH+1),32,outline=(255,255,255,70),width=2)
# location pill on window
pf=F('SemiBold',30); loc=J['location']; lw=d.textlength(loc,font=pf)
d.rounded_rectangle((PX+24,PY+24,PX+24+lw+74,PY+24+56),28,fill=(10,13,20,170))
d.ellipse((PX+42,PY+40,PX+62,PY+60),fill=RED); d.ellipse((PX+48,PY+46,PX+56,PY+54),fill=WHITE)
d.text((PX+74,PY+26),loc,font=pf,fill=WHITE)
OV=np.asarray(ov,np.float32)

# lower third (drawn over anchor torso) + ticker
LY=J.get('lower_third_y',1440)
lt=Image.new('RGBA',(W,H),(0,0,0,0)); d=ImageDraw.Draw(lt)
hf=F('Bold',46)
def wrap(text,font,maxw):
    from gujarati_text import decode_news_text
    text=decode_news_text(text)
    words=text.split(); lines=[]; cur=''
    for w_ in words:
        t=(cur+' '+w_).strip()
        if d.textlength(t,font=font)<=maxw: cur=t
        else: lines.append(cur); cur=w_
    lines.append(cur); return lines
hl=wrap(J['headline'],hf,W-150)[:2]
bh=36+len(hl)*60
d.rectangle((0,LY,W,LY+bh),fill=RED+(245,))
d.rectangle((0,LY,14,LY+bh),fill=WHITE)
for k,l in enumerate(hl): d.text((48,LY+10+k*60),l,font=hf,fill=WHITE)
# category tab above
tf=F('Bold',28); tab=J.get('tag','ક્રાઈમ'); tbw=d.textlength(tab,font=tf)
d.rectangle((0,LY-48,tbw+60,LY),fill=WHITE); d.text((30,LY-48),tab,font=tf,fill=RED)
TY=LY+bh; THh=70
d.rectangle((0,TY,W,TY+THh),fill=(255,255,255,250))
LT=np.asarray(lt,np.float32)
# ticker strip image
tkf=F('SemiBold',34)
tick=('     '.join(J['ticker'])+'     ')
tkw=int(ImageDraw.Draw(Image.new('L',(1,1))).textlength(tick,font=tkf))+1
tstrip=Image.new('RGBA',(tkw*2,THh),(0,0,0,0)); td=ImageDraw.Draw(tstrip)
td.text((0,8),tick,font=tkf,fill=INK); td.text((tkw,8),tick,font=tkf,fill=INK)
TS=np.asarray(tstrip,np.float32)
lab=Image.new('RGBA',(230,THh),INK+(255,)); ld=ImageDraw.Draw(lab); ld.text((22,9),'અપડેટ',font=F('Bold',34),fill=WHITE)
ld.polygon([(200,0),(230,THh//2),(200,THh)],fill=RED)
LAB=np.asarray(lab,np.float32)

# ---------- captions (chunked from sentence timings) ----------
cf=F('Bold',54)
chunks=[]
for s in J['subs']:
    words=s['text'].split(); n=len(words); per=4 if n>8 else max(3,n)
    groups=[' '.join(words[k:k+per]) for k in range(0,n,per)]
    tot=sum(len(x) for x in groups); t=s['t']
    for gtxt in groups:
        dd=s['d']*len(gtxt)/tot; chunks.append((t,t+dd,gtxt)); t+=dd
cap_cache={}
def caption_img(text):
    if text in cap_cache: return cap_cache[text]
    im=Image.new('RGBA',(PW-60,170),(0,0,0,0)); dd=ImageDraw.Draw(im)
    lines=wrap(text,cf,PW-120)[:2]
    for k,l in enumerate(lines):
        lw_=dd.textlength(l,font=cf); x=(PW-60-lw_)/2; y=8+k*76
        dd.text((x,y),l,font=cf,fill=WHITE,stroke_width=5,stroke_fill=(0,0,0,235))
    a=np.asarray(im,np.float32); cap_cache[text]=(a,len(lines)); return cap_cache[text]

def over(dst,src,x,y):
    h,w=src.shape[:2]; a=src[...,3:4]/255
    dst[y:y+h,x:x+w]=dst[y:y+h,x:x+w]*(1-a)+src[...,:3]*a

p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-i',J['audio'],
   '-af','apad','-shortest','-c:v','libx264','-preset','medium','-crf','18','-pix_fmt','yuv420p','-profile:v','high','-movflags','+faststart',
   '-c:a','aac','-b:a','192k','-ar','48000',J['out']],stdin=subprocess.PIPE)
stills=set(int(t*FPS) for t in J.get('stills',[]))
import time; t0=time.time()
for i in range(N):
    fr=BG.copy()
    win=kb_frame(i)*scr
    fr[PY:PY+PH,PX:PX+PW]=fr[PY:PY+PH,PX:PX+PW]*(1-RMASK)+win*RMASK
    tsec=i/FPS
    for a_,b_,txt in chunks:
        if a_<=tsec<b_:
            ci,nl=caption_img(txt); over(fr,ci,PX+30,PY+PH-30-(nl*76+20)); break
    # anchor (subtle breathing scale / sway)
    af=anchor_frame(i)
    sway=1.0+0.006*math.sin(tsec*2*math.pi/5.5)
    if abs(sway-1)>1e-4:
        M=cv2.getRotationMatrix2D((aw/2,ah),0.35*math.sin(tsec*2*math.pi/7.3),sway)
        af=cv2.warpAffine(af,M,(aw,ah),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
        ma=cv2.warpAffine(matte_s[...,0],M,(aw,ah))[...,None]
    else: ma=matte_s
    x0,x1=max(0,ax),min(W,ax+aw); sx0=x0-ax
    fr[ay:ay+ah,x0:x1]=fr[ay:ay+ah,x0:x1]*(1-ma[:,sx0:sx0+x1-x0])+af[:,sx0:sx0+x1-x0]*ma[:,sx0:sx0+x1-x0]
    a=OV[...,3:4]/255; fr=fr*(1-a)+OV[...,:3]*a
    a=LT[...,3:4]/255; fr=fr*(1-a)+LT[...,:3]*a
    off=int(i*4)%tkw
    over(fr,TS[:,off:off+W],0,TY)
    over(fr,LAB,0,TY)
    out=np.clip(fr,0,255).astype(np.uint8)
    if i in stills: Image.fromarray(out).save(J['stills_prefix']+f'{i/FPS:05.1f}s.jpg',quality=92)
    p.stdin.write(out.tobytes())
    if i%150==0: print(i,N,round(time.time()-t0,1),flush=True)
p.stdin.close(); p.wait(); print('done',N,'frames',round(time.time()-t0,1),'s')
