"""GFPGAN 1.4 (ONNX) face restoration for a static-position talking-head video.
Only the 512x512 aligned face crop goes through the network; the result is blended back with a
feathered mask. Frames are split across worker processes (default 4 x 2 threads).
usage: restore.py in.mp4 out.mp4 "lx,ly,rx,ry,nx,ny,mlx,mly,mrx,mry" [workers]
"""
import sys, os, cv2, numpy as np, subprocess, time
from multiprocessing import Process

MODEL = os.environ.get('GFPGAN_ONNX', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models', 'gfpgan_1.4.onnx'))
TPL = np.array([[0.37691676, 0.46864664], [0.62285697, 0.46912813], [0.50123859, 0.61331904],
                [0.39308822, 0.72541100], [0.61150205, 0.72490465]], np.float32) * 512

def worker(src, dst, lm, a, b, threads):
    import onnxruntime as ort
    pts = np.array([float(v) for v in lm.split(',')], np.float32).reshape(5, 2)
    M, _ = cv2.estimateAffinePartial2D(pts, TPL, method=cv2.LMEDS); Minv = cv2.invertAffineTransform(M)
    so = ort.SessionOptions(); so.intra_op_num_threads = threads; so.inter_op_num_threads = 1
    sess = ort.InferenceSession(MODEL, so, providers=['CPUExecutionProvider']); iname = sess.get_inputs()[0].name
    cap = cv2.VideoCapture(src); fps = cap.get(5); W = int(cap.get(3)); H = int(cap.get(4))
    cap.set(cv2.CAP_PROP_POS_FRAMES, a)
    mask = np.zeros((512, 512), np.float32); cv2.ellipse(mask, (256, 290), (185, 225), 0, 0, 360, 1, -1); mask = cv2.GaussianBlur(mask, (0, 0), 22)
    # paste back only inside the face's bounding box (cheap)
    corners = cv2.transform(np.array([[[0, 0], [512, 0], [0, 512], [512, 512]]], np.float32), Minv)[0]
    x0, y0 = np.maximum(0, np.floor(corners.min(0)).astype(int)); x1, y1 = np.minimum([W, H], np.ceil(corners.max(0)).astype(int))
    Mloc = Minv.copy(); Mloc[:, 2] -= [x0, y0]
    mloc = cv2.warpAffine(mask, Mloc, (x1 - x0, y1 - y0))[..., None]
    base = os.environ.get('BASE_IMAGE')  # pristine portrait: keeps everything outside the face free of codec loss
    base = cv2.resize(cv2.imread(base), (W, H)) if base else None
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(fps), '-i', '-',
                          '-c:v', 'libx264', '-crf', '12', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', dst], stdin=subprocess.PIPE)
    for _ in range(a, b):
        ok, fr = cap.read()
        if not ok: break
        crop = cv2.warpAffine(fr, M, (512, 512), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
        x = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB).astype(np.float32) / 127.5 - 1
        y = sess.run(None, {iname: x.transpose(2, 0, 1)[None]})[0][0].transpose(1, 2, 0)
        y = cv2.cvtColor(np.clip((y + 1) * 127.5, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR)
        y = cv2.addWeighted(y, 0.85, crop, 0.15, 0)
        back = cv2.warpAffine(y, Mloc, (x1 - x0, y1 - y0), flags=cv2.INTER_CUBIC)
        roi = fr[y0:y1, x0:x1].astype(np.float32)
        if base is not None: fr = base.copy()
        fr[y0:y1, x0:x1] = (back * mloc + roi * (1 - mloc)).astype(np.uint8)
        p.stdin.write(fr.tobytes())
    p.stdin.close(); p.wait()

if __name__ == '__main__':
    src, dst, lm = sys.argv[1:4]; K = int(sys.argv[4]) if len(sys.argv) > 4 else int(os.environ.get('RESTORE_WORKERS', 4))
    n = int(cv2.VideoCapture(src).get(7)); threads = max(1, (os.cpu_count() or 4) // K)
    t0 = time.time(); bounds = [n * i // K for i in range(K + 1)]
    parts = [f'{dst}.part{i}.mp4' for i in range(K)]
    ps = [Process(target=worker, args=(src, parts[i], lm, bounds[i], bounds[i + 1], threads)) for i in range(K)]
    [p.start() for p in ps]; [p.join() for p in ps]
    lst = dst + '.txt'; open(lst, 'w').write(''.join(f"file '{os.path.abspath(p)}'\n" for p in parts))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', dst], check=True)
    for f in parts + [lst]: os.remove(f)
    print('frames', n, 'secs', round(time.time() - t0, 1), 'workers', K)
