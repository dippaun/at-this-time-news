"""One-time prep of a *video* presenter base (reporter v2): a short, seamless idle loop of a real-looking presenter
(natural blinks, small head moves, breathing; mouth closed). Writes, next to nothing else in the repo:
  assets/presenter-v2/base.mp4      25 fps loop (the pristine frames everything is blended back onto)
  assets/presenter-v2/matte.mp4     per-frame person alpha (rembg u2net_human_seg, temporally smoothed)
  assets/presenter-v2/meta.json     per-frame 5-point landmarks (YuNet) + framing numbers used by the compositor
usage: prep_presenter.py raw.mp4 [outdir]
"""
import sys, os, json, subprocess, numpy as np, cv2

HERE = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, 'assets', 'presenter-v2')
os.makedirs(out, exist_ok=True)
base = os.path.join(out, 'base.mp4')
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-an', '-vf', 'fps=25,format=yuv420p', '-c:v', 'libx264', '-crf', '15', '-preset', 'slow', base], check=True)
cap = cv2.VideoCapture(base); frames = []
while True:
    ok, f = cap.read()
    if not ok: break
    frames.append(f)
H, W = frames[0].shape[:2]; N = len(frames); print('frames', N, W, H)

# landmarks
det = cv2.FaceDetectorYN.create(os.path.join(HERE, 'models', 'yunet.onnx'), '', (W, H), 0.5)
L = []
for f in frames:
    _, r = det.detect(f)
    if r is None or not len(r): L.append(L[-1] if L else None); continue
    r = r[np.argmax(r[:, -1])]; L.append(r[:14].astype(np.float32))
L = np.array([l if l is not None else L[-1] for l in L])
k = np.array([1, 2, 3, 2, 1], np.float32); k /= k.sum()   # light temporal smoothing (keeps blinks/moves, kills detector jitter)
Ls = np.stack([np.convolve(np.pad(L[:, j], 2, mode='wrap'), k, 'valid') for j in range(L.shape[1])], 1)

CUT = os.environ.get('PRESENTER_FRAME') == 'cutout'   # reporter v3 cut-out: person + laptop + desk ledge, u2net general matte, temporally stabilised
BOX = os.environ.get('PRESENTER_FRAME') == 'box'   # reporter v3: desk studio shot shown as a rounded 'studio window' (no cut-out)
if BOX:
    R = 34; M1 = np.zeros((H, W), np.uint8); cv2.rectangle(M1, (R, 0), (W - R, H), 255, -1); cv2.rectangle(M1, (0, R), (W, H - R), 255, -1)
    for cx, cy in ((R, R), (W - R, R), (R, H - R), (W - R, H - R)): cv2.circle(M1, (cx, cy), R, 255, -1, cv2.LINE_AA)
    M1 = cv2.GaussianBlur(M1, (3, 3), 0).astype(np.float32) / 255
    M = np.repeat(M1[None], N, 0)
else:
    from rembg import remove, new_session
if not BOX:
  sess = new_session('u2net' if CUT else 'u2net_human_seg')
  M = []
  for i, f in enumerate(frames):
    a = remove(cv2.cvtColor(f, cv2.COLOR_BGR2RGB), session=sess, only_mask=True, post_process_mask=False)
    M.append(np.asarray(a, np.float32) / 255)
    if i % 50 == 0: print('matte', i, flush=True)
  M = np.stack(M)
if CUT:
    # static parts do not flicker: laptop lid (union of the per-frame mattes' lower middle) and a glossy desk ledge under it
    st = (np.median(M, 0) > 0.5).astype(np.float32)
    desk = np.zeros((H, W), np.float32); y0 = int(H * 0.885); desk[y0:, int(W * 0.06):int(W * 0.94)] = 1
    desk = cv2.GaussianBlur(desk, (0, 0), 6) * np.clip((np.arange(W) - W * 0.06) / (W * 0.10), 0, 1)[None] * np.clip((W * 0.94 - np.arange(W)) / (W * 0.10), 0, 1)[None]
    ys = np.arange(H)[:, None] ; desk *= np.clip((ys - y0) / 14.0, 0, 1)
    M = np.maximum(M, np.maximum(st * 0 + np.where(np.arange(H)[:, None] > H * 0.62, np.maximum(st, 0) , 0), desk)[None])
Ms = (np.roll(M, 2, 0) + 2 * np.roll(M, 1, 0) + 3 * M + 2 * np.roll(M, -1, 0) + np.roll(M, -2, 0)) / 9   # temporal smoothing (loop: wraps)
Ms = np.clip((Ms - 0.15) / 0.7, 0, 1); Ms = np.stack([cv2.GaussianBlur(m, (0, 0), 0.9) for m in Ms])   # clean, slightly soft edge
p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', f'{W}x{H}', '-r', '25', '-i', '-',
                      '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', os.path.join(out, 'matte.mp4')], stdin=subprocess.PIPE)
for m in Ms: p.stdin.write((m * 255).astype(np.uint8).tobytes())
p.stdin.close(); p.wait()

# framing: head top = first matte row above the face, face centre x, chin estimate, neck pivot
fx = float(np.median((Ls[:, 4] + Ls[:, 6]) / 2)); eye_y = float(np.median((Ls[:, 5] + Ls[:, 7]) / 2)); mouth_y = float(np.median((Ls[:, 11] + Ls[:, 13]) / 2))
col = M[:, :, int(fx) - 40:int(fx) + 40].mean(0).mean(1); head_top = 0 if BOX else int(np.argmax(col > 0.5))
chin = int(mouth_y + (mouth_y - eye_y) * 0.85)
OLD = json.load(open(os.path.join(out, 'meta.json'))) if os.path.exists(os.path.join(out, 'meta.json')) else {}
meta = {'note': 'Reporter v2: generated (fictional) presenter idle loop, lip-synced per bulletin with Wav2Lip on these frames, mouth region blended back onto the pristine frame, GFPGAN on the face crop.',
        'frames': N, 'fps': 25, 'size': [W, H], 'head_top': head_top, 'face_x': round(fx, 1), 'chin_y': chin, 'neck_pivot': [round(fx, 1), chin + 70],
        **({'framing': 'box'} if BOX else {}), **({'w2l_boxes': OLD['w2l_boxes']} if OLD.get('w2l_boxes') else {}),
        'landmarks': [[round(float(v), 1) for v in l[4:14]] for l in Ls], 'boxes': [[round(float(v), 1) for v in l[:4]] for l in Ls]}
json.dump(meta, open(os.path.join(out, 'meta.json'), 'w'))
print(json.dumps({k: v for k, v in meta.items() if k not in ('landmarks', 'boxes')}))
