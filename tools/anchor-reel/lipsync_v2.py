"""Reporter v2 lip-sync: Wav2Lip GAN driven on a real-looking *video* presenter loop (assets/presenter-v2), then
  1. only the mouth / lower-face region of the Wav2Lip output is kept (feathered, per-frame landmarks), so eyes, blinks,
     skin and hair stay the pristine filmed frames instead of Wav2Lip's blurry 96 px square,
  2. GFPGAN 1.4 (ONNX) re-details that region on the aligned 512 px face crop, colour-matched to the surrounding skin.
Natural head motion, blinks and breathing come from the base loop itself (frame i of the bulletin uses base frame i mod N).
Outputs: talk.mp4 (25 fps, same frame count as the audio's mel chunks) and talk-matte.mp4 (person alpha, same frames).
usage: lipsync_v2.py voice16k.wav presenter_dir out_talk.mp4 [workers]
"""
import sys, os, json, time, subprocess, numpy as np, cv2
from multiprocessing import Process

HERE = os.path.dirname(os.path.abspath(__file__))
W2L = os.environ.get('WAV2LIP_DIR', os.path.join(HERE, 'Wav2Lip'))
GFP = os.environ.get('GFPGAN_ONNX', os.path.join(HERE, 'models', 'gfpgan_1.4.onnx'))
TPL = np.array([[0.37691676, 0.46864664], [0.62285697, 0.46912813], [0.50123859, 0.61331904],
                [0.39308822, 0.72541100], [0.61150205, 0.72490465]], np.float32) * 512

def read_frames(path):
    cap = cv2.VideoCapture(path); out = []
    while True:
        ok, f = cap.read()
        if not ok: break
        out.append(f)
    return out

def five(lm):   # YuNet order: right eye, left eye, nose, right mouth, left mouth (image-left first) == GFPGAN template order
    return np.array(lm, np.float32).reshape(5, 2)

def w2l_boxes(frames, meta):
    """Wav2Lip-convention face boxes (S3FD, chin padding 15 px, smoothed) for every base frame; cached in meta.json."""
    if meta.get('w2l_boxes'): return np.array(meta['w2l_boxes'], int)
    sys.path.insert(0, W2L); import face_detection, torch
    det = face_detection.FaceAlignment(face_detection.LandmarksType._2D, flip_input=False, device='cpu')
    boxes = []
    for i in range(0, len(frames), 8):
        for r, f in zip(det.get_detections_for_batch(np.array(frames[i:i + 8])), frames[i:i + 8]):
            x1, y1, x2, y2 = r; boxes.append([max(0, y1), min(f.shape[0], y2 + 15), max(0, x1), min(f.shape[1], x2)])
    b = np.array(boxes, np.float32); k = 5
    sm = np.array([b[max(0, i - k // 2):i + k // 2 + 1].mean(0) for i in range(len(b))])
    return sm.round().astype(int)

def wav2lip_pass(audio, frames, boxes, out_path, fps=25):
    sys.path.insert(0, W2L); import torch, audio as w2a
    from models import Wav2Lip
    torch.set_num_threads(os.cpu_count() or 4)
    wav = w2a.load_wav(audio, 16000); mel = w2a.melspectrogram(wav)
    # Wav2Lip's 16-step mel window starts at the frame, so its mouth leads the sound by ~80 ms (measured: -2 frames).
    # Starting each window MEL_SHIFT frames earlier puts the mouth on the sound.
    shift = float(os.environ.get('MEL_SHIFT', 2)); n = int(np.ceil(len(wav) / 16000 * fps)); mult = 80. / fps; chunks = []
    for i in range(n):
        s = min(max(0, int(round((i - shift) * mult))), mel.shape[1] - 16)
        chunks.append(mel[:, s:s + 16])
    ck = torch.load(os.path.join(W2L, 'checkpoints', 'wav2lip_gan.pth'), map_location='cpu', weights_only=False)
    model = Wav2Lip(); model.load_state_dict({k.replace('module.', ''): v for k, v in ck['state_dict'].items()}); model.eval()
    N = len(frames); H, W = frames[0].shape[:2]
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(fps), '-i', '-',
                          '-c:v', 'libx264', '-crf', '10', '-preset', 'veryfast', '-pix_fmt', 'yuv444p', out_path], stdin=subprocess.PIPE)
    B = 64
    for a in range(0, len(chunks), B):
        idx = [j % N for j in range(a, min(len(chunks), a + B))]
        faces = np.array([cv2.resize(frames[j][boxes[j][0]:boxes[j][1], boxes[j][2]:boxes[j][3]], (96, 96)) for j in idx])
        masked = faces.copy(); masked[:, 48:] = 0
        x = torch.FloatTensor(np.concatenate([masked, faces], 3).transpose(0, 3, 1, 2) / 255.)
        m = torch.FloatTensor(np.array(chunks[a:a + len(idx)])[:, None])
        with torch.no_grad(): pred = model(m, x).numpy().transpose(0, 2, 3, 1) * 255.
        for pr, j in zip(pred, idx):
            y1, y2, x1, x2 = boxes[j]; f = frames[j].copy()
            f[y1:y2, x1:x2] = cv2.resize(pr.astype(np.uint8), (x2 - x1, y2 - y1), interpolation=cv2.INTER_CUBIC)
            p.stdin.write(f.tobytes())
    p.stdin.close(); p.wait()
    return len(chunks)

def smooth_landmarks(LM):
    """Circular 5-frame Gaussian smoothing over base-loop landmarks to eliminate mask-edge jitter."""
    arr = np.asarray(LM, np.float32)
    if len(arr) < 5: return arr
    k = np.array([0.1, 0.2, 0.4, 0.2, 0.1], np.float32)
    out = np.zeros_like(arr)
    n = len(arr)
    for off, w in zip((-2, -1, 0, 1, 2), k):
        out += w * np.roll(arr, -off, axis=0)
    return out

def speech_gate(audio_path, n_frames, fps=25):
    """Per-frame speech activity gate in [0, 1] so lips rest cleanly closed during silences/pauses."""
    if not audio_path or not os.path.exists(audio_path):
        return np.ones(n_frames, np.float32)
    import wave
    with wave.open(audio_path, 'rb') as wf:
        sr = wf.getframerate()
        raw = np.frombuffer(wf.readframes(wf.getnframes()), np.int16).astype(np.float32) / 32768.0
    hop = max(1, int(round(sr / fps)))
    rms = np.zeros(n_frames, np.float32)
    for i in range(n_frames):
        seg = raw[i * hop:(i + 1) * hop]
        rms[i] = float(np.sqrt(np.mean(seg * seg) + 1e-12)) if len(seg) else 0.0
    peak = float(np.percentile(rms, 95)) + 1e-6
    db = 20.0 * np.log10(rms / peak + 1e-9)
    # Soft ramp: silent below -36 dB -> 0, full speech above -24 dB -> 1
    g = np.clip((db + 36.0) / 12.0, 0.0, 1.0).astype(np.float32)
    # Fast attack (2 frames), smooth release (3 frames) to avoid abrupt mouth snaps
    out = np.zeros_like(g)
    acc = 0.0
    for i in range(n_frames):
        acc = acc + (0.65 if g[i] > acc else 0.35) * (g[i] - acc)
        out[i] = acc
    return out

def mouth_mask(shape, lm, box):
    """Tight, stable feathered mouth mask (lips + chin only; keeps cheeks/nose locked to pristine studio frame)."""
    pts = five(lm); fw = box[3] - box[2]
    mc = (pts[3] + pts[4]) / 2; nose = pts[2]
    cy = (nose[1] + mc[1]) / 2 + 0.17 * fw
    ax, ay = 0.28 * fw, 0.21 * fw
    m = np.zeros(shape, np.float32); cv2.ellipse(m, (int(mc[0]), int(cy)), (int(ax), int(ay)), 0, 0, 360, 1, -1)
    m[: int(nose[1] + 0.06 * fw)] = 0
    return cv2.GaussianBlur(m, (0, 0), 0.07 * fw)

def restore_worker(w2l_path, base_frames_path, meta_path, dst, a, b, threads, gate_arr=None):
    import onnxruntime as ort
    meta = json.load(open(meta_path)); LM = smooth_landmarks(meta['landmarks']); BX = meta['w2l_boxes']
    prev_back = None
    base = read_frames(base_frames_path); N = len(base)
    so = ort.SessionOptions(); so.intra_op_num_threads = threads; so.inter_op_num_threads = 1
    sess = ort.InferenceSession(GFP, so, providers=['CPUExecutionProvider']); iname = sess.get_inputs()[0].name
    cap = cv2.VideoCapture(w2l_path); cap.set(cv2.CAP_PROP_POS_FRAMES, a); H, W = base[0].shape[:2]
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', '25', '-i', '-',
                          '-c:v', 'libx264', '-crf', '12', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', dst], stdin=subprocess.PIPE)
    t_start = time.time(); label = os.environ.get('RESTORE_LABEL', '')
    for i in range(a, b):
        ok, fr = cap.read()
        if not ok: break
        if i > a and (i - a) % 50 == 0:
            el = time.time() - t_start
            print(f'[restore {label}pid {os.getpid()}] {i - a}/{b - a} frames, {el:.0f}s, {el / (i - a):.2f}s/frame', flush=True)
        j = i % N; src = base[j]; lm = LM[j]; box = BX[j]
        M, _ = cv2.estimateAffinePartial2D(five(lm), TPL, method=cv2.LMEDS); Minv = cv2.invertAffineTransform(M)
        crop = cv2.warpAffine(fr, M, (512, 512), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
        x = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB).astype(np.float32) / 127.5 - 1
        y = sess.run(None, {iname: x.transpose(2, 0, 1)[None]})[0][0].transpose(1, 2, 0)
        y = cv2.cvtColor(np.clip((y + 1) * 127.5, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR)
        back = cv2.warpAffine(y, Minv, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        m = mouth_mask((H, W), lm, box)
        # colour-match the restored region to the pristine skin around it (ring between 0.15 and 0.6 of the mask)
        ring = (m > 0.15) & (m < 0.6)
        if ring.sum() > 50:
            back += (src[ring].astype(np.float32).mean(0) - back[ring].mean(0)) * 0.9
        g_i = float(gate_arr[i]) if (gate_arr is not None and i < len(gate_arr)) else 1.0
        # Temporal EMA on restored mouth patch kills GFPGAN frame-to-frame shimmer/flooding
        if prev_back is not None and g_i > 0.05:
            back = 0.72 * back + 0.28 * prev_back
        prev_back = back.copy() if g_i > 0.05 else None
        m_eff = m * g_i
        out = src.astype(np.float32) * (1 - m_eff[..., None]) + np.clip(back, 0, 255) * m_eff[..., None]
        p.stdin.write(out.astype(np.uint8).tobytes())
    p.stdin.close(); p.wait()

def _meta(pdir):
    meta_path = os.path.join(pdir, 'meta.json'); meta = json.load(open(meta_path))
    side = os.path.join(pdir, 'w2l_boxes.json')   # cached boxes live in a side file so meta.json stays small / diff-friendly
    if not meta.get('w2l_boxes') and os.path.exists(side):
        meta['w2l_boxes'] = json.load(open(side))
    if not meta.get('w2l_boxes'):
        # presenter-v4 ships without cached Wav2Lip boxes: detect once (~2 min) and cache next to the output, never rewrite assets
        t = time.time(); frames = read_frames(os.path.join(pdir, 'base.mp4'))
        meta['w2l_boxes'] = w2l_boxes(frames, meta).tolist()
        print(f'[lipsync] face boxes detected for {len(frames)} base frames in {time.time() - t:.0f}s', flush=True)
    return meta_path, meta

def _restore_range(w2l, base_path, meta_path, dst, a, b, workers=None, audio_path=None):
    """GFPGAN mouth restore for frames [a, b) split across local worker processes."""
    K = max(1, min(int(workers or os.environ.get('RESTORE_WORKERS', 4)), max(1, b - a)))
    threads = max(1, (os.cpu_count() or 4) // K)
    bounds = [a + (b - a) * i // K for i in range(K + 1)]; parts = [f'{dst}.part{i}.mp4' for i in range(K)]
    gate_arr = speech_gate(audio_path, max(b, _frame_count(w2l))) if audio_path else None
    ps = [Process(target=restore_worker, args=(w2l, base_path, meta_path, parts[i], bounds[i], bounds[i + 1], threads, gate_arr)) for i in range(K)]
    [p.start() for p in ps]; [p.join() for p in ps]
    bad = [p.exitcode for p in ps if p.exitcode != 0]
    if bad: raise RuntimeError(f'GFPGAN restore worker failed (exit codes {bad}) for frames {a}-{b}')
    if K == 1:
        os.replace(parts[0], dst); return
    lst = dst + '.txt'; open(lst, 'w').write(''.join(f"file '{os.path.abspath(x)}'\n" for x in parts))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', dst], check=True)
    for f in parts + [lst]: os.remove(f)

def _frame_count(path):
    return int(cv2.VideoCapture(path).get(7))

def prepare(audio, pdir, out_talk):
    """Parallel mode step 1: Wav2Lip only. Keeps <out_talk>.w2l.mp4 + boxes for the shard jobs."""
    t0 = time.time()
    meta_path, meta = _meta(pdir)
    frames = read_frames(os.path.join(pdir, 'base.mp4'))
    w2l = out_talk + '.w2l.mp4'
    n = wav2lip_pass(audio, frames, np.array(meta['w2l_boxes'], int), w2l)
    json.dump({'frames': n, 'w2l_boxes': meta['w2l_boxes'], 'pdir': os.path.abspath(pdir), 'audio': os.path.abspath(audio)}, open(out_talk + '.prep.json', 'w'))
    print(f'[lipsync] Wav2Lip done: {n} frames in {time.time() - t0:.0f}s', flush=True)
    return n

def shard(pdir, out_talk, index, count, dst, workers=None):
    """Parallel mode step 2 (one GitHub job per shard): GFPGAN restore of this shard's frame range."""
    t0 = time.time()
    prep = json.load(open(out_talk + '.prep.json')); n = int(prep['frames'])
    meta_path = os.path.join(pdir, 'meta.json'); meta = json.load(open(meta_path))
    if not meta.get('w2l_boxes'):
        meta['w2l_boxes'] = prep['w2l_boxes']
    shard_meta = out_talk + f'.shardmeta{index}.json'; json.dump(meta, open(shard_meta, 'w'))
    a, b = n * index // count, n * (index + 1) // count
    print(f'[shard {index + 1}/{count}] restoring frames {a}-{b} of {n}', flush=True)
    os.environ['RESTORE_LABEL'] = f'shard {index + 1}/{count} '
    _restore_range(out_talk + '.w2l.mp4', os.path.join(pdir, 'base.mp4'), shard_meta, dst, a, b, workers, audio_path=prep.get('audio'))
    got = _frame_count(dst)
    if got != b - a: raise RuntimeError(f'shard {index}: wrote {got} frames, expected {b - a}')
    print(f'[shard {index + 1}/{count}] done: {got} frames in {time.time() - t0:.0f}s', flush=True)

def assemble(pdir, out_talk, shard_files):
    """Parallel mode step 3: join the restored shards (in order) and build the matching alpha matte."""
    n = int(json.load(open(out_talk + '.prep.json'))['frames'])
    lst = out_talk + '.txt'; open(lst, 'w').write(''.join(f"file '{os.path.abspath(x)}'\n" for x in shard_files))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', out_talk], check=True)
    os.remove(lst)
    got = _frame_count(out_talk)
    if got != n: raise RuntimeError(f'assembled talk video has {got} frames, expected {n}')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-stream_loop', '-1', '-i', os.path.join(pdir, 'matte.mp4'), '-frames:v', str(n),
                    '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', os.path.splitext(out_talk)[0] + '-matte.mp4'], check=True)
    print(f'[lipsync] assembled {len(shard_files)} shards -> {got} frames', flush=True)
    return n

def run(audio, pdir, out_talk, workers=None):
    t0 = time.time()
    meta_path, meta = _meta(pdir)
    frames = read_frames(os.path.join(pdir, 'base.mp4'))
    boxes = np.array(meta['w2l_boxes'], int)
    w2l = out_talk + '.w2l.mp4'
    n = wav2lip_pass(audio, frames, boxes, w2l); t1 = time.time()
    print(f'[lipsync] Wav2Lip done: {n} frames in {t1 - t0:.0f}s; GFPGAN mouth restore starting', flush=True)
    if 'w2l_boxes' not in json.load(open(meta_path)):
        meta_path = out_talk + '.meta.json'; json.dump(meta, open(meta_path, 'w'))
    _restore_range(w2l, os.path.join(pdir, 'base.mp4'), meta_path, out_talk, 0, n, workers, audio_path=audio)
    # person alpha for exactly the same frames (base frame i mod N)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-stream_loop', '-1', '-i', os.path.join(pdir, 'matte.mp4'), '-frames:v', str(n),
                    '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', os.path.splitext(out_talk)[0] + '-matte.mp4'], check=True)
    if os.path.exists(w2l): os.remove(w2l)
    K = int(workers or os.environ.get('RESTORE_WORKERS', 4))
    print(json.dumps({'frames': n, 'wav2lip_s': round(t1 - t0), 'restore_s': round(time.time() - t1), 'workers': K}), flush=True)
    return n

if __name__ == '__main__':
    # parallel mode: lipsync_v2.py prepare <voice16> <pdir> <talk> | shard <pdir> <talk> <index> <count> <dst> | assemble <pdir> <talk> <shard files...>
    if sys.argv[1] == 'prepare': prepare(sys.argv[2], sys.argv[3], sys.argv[4])
    elif sys.argv[1] == 'shard': shard(sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), sys.argv[6])
    elif sys.argv[1] == 'assemble': assemble(sys.argv[2], sys.argv[3], sys.argv[4:])
    else: run(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else None)
