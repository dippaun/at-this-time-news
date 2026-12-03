# GFPGAN 1.4 (ONNX) face restoration for a static-position talking head video.
import sys,os,cv2,numpy as np,onnxruntime as ort,subprocess,time
src,dst,lm=sys.argv[1],sys.argv[2],sys.argv[3]
pts=np.array([float(v) for v in lm.split(',')],dtype=np.float32).reshape(5,2)
tpl=np.array([[0.37691676,0.46864664],[0.62285697,0.46912813],[0.50123859,0.61331904],[0.39308822,0.72541100],[0.61150205,0.72490465]],dtype=np.float32)*512
M,_=cv2.estimateAffinePartial2D(pts,tpl,method=cv2.LMEDS)
so=ort.SessionOptions(); so.intra_op_num_threads=8
sess=ort.InferenceSession(sys.argv[4] if len(sys.argv)>4 else os.path.join(os.path.dirname(os.path.abspath(__file__)),'models','gfpgan_1.4.onnx'),so,providers=['CPUExecutionProvider'])
iname=sess.get_inputs()[0].name
cap=cv2.VideoCapture(src); fps=cap.get(5); W=int(cap.get(3)); H=int(cap.get(4))
# feathered mask in crop space
mask=np.zeros((512,512),np.float32); cv2.ellipse(mask,(256,280),(190,230),0,0,360,1,-1); mask=cv2.GaussianBlur(mask,(0,0),25)
Minv=cv2.invertAffineTransform(M)
mfull=cv2.warpAffine(mask,Minv,(W,H))[...,None]
p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(fps),'-i','-','-c:v','libx264','-crf','12','-preset','fast','-pix_fmt','yuv420p',dst],stdin=subprocess.PIPE)
n=0;t0=time.time()
while True:
    ok,fr=cap.read()
    if not ok: break
    crop=cv2.warpAffine(fr,M,(512,512),borderMode=cv2.BORDER_REFLECT)
    x=cv2.cvtColor(crop,cv2.COLOR_BGR2RGB).astype(np.float32)/255.; x=(x-0.5)/0.5; x=x.transpose(2,0,1)[None]
    y=sess.run(None,{iname:x})[0][0].transpose(1,2,0); y=np.clip((y*0.5+0.5)*255,0,255).astype(np.uint8)
    y=cv2.cvtColor(y,cv2.COLOR_RGB2BGR)
    y=cv2.addWeighted(y,0.8,crop,0.2,0)   # keep a bit of original texture
    back=cv2.warpAffine(y,Minv,(W,H))
    out=(back*mfull+fr*(1-mfull)).astype(np.uint8)
    p.stdin.write(out.tobytes()); n+=1
    if n%100==0: print(n,round(time.time()-t0,1),flush=True)
p.stdin.close(); p.wait(); print('frames',n,'secs',round(time.time()-t0,1))
