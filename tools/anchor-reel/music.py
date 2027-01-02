#!/usr/bin/env python3
"""Royalty-free news music for the anchor reels - self-synthesised, no samples, no third-party audio (CC0, see assets/music/LICENSE.md).

  music.py build [assets/music]   regenerate the committed beds + stings (deterministic)
  music.py mix job.json           bulletin mix: rotating bed, ducked ~18 dB under the voice, stings at story breaks, -14 LUFS / -1 dBTP

Beds: 4 urgent TV-news loops (122-130 BPM: staccato strings, synth bass, drums, brass stabs / pluck arps / toms, impacts),
each a seamless 32-bar loop. Stings: 3 whoosh/swoosh + metallic hit variants (1.4 s), an intro hit/riser and an end button.
"""
import os, sys, json, hashlib, subprocess
import numpy as np
from scipy import signal
SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__)); ASSETS = os.path.join(HERE, 'assets', 'music')
f_ = lambda m: 440.0 * 2 ** ((m - 69) / 12)

# ---------------- synthesis ----------------
def saw(f, t, nh=None):
    nh = nh or max(1, int(min(30, 11000 / f))); o = np.zeros_like(t)
    for k in range(1, nh + 1): o += np.sin(2 * np.pi * f * k * t) / k
    return o * 0.6
def env_ad(n, a, tau):
    t = np.arange(n) / SR; e = np.exp(-t / tau); na = max(1, int(a * SR)); e[:na] *= np.linspace(0, 1, na); return e
def put(buf, i, x, pan=0.0):   # circular add (seamless loops), constant-power pan
    n = buf.shape[0]; L = np.cos((pan + 1) * np.pi / 4); R = np.sin((pan + 1) * np.pi / 4)
    idx = (i + np.arange(len(x))) % n; np.add.at(buf[:, 0], idx, x * L); np.add.at(buf[:, 1], idx, x * R)
def filt(x, kind, fc, order=2):
    sos = signal.butter(order, fc, kind, fs=SR, output='sos'); return signal.sosfiltfilt(sos, x, axis=0)
def kick(rng):
    n = int(0.45 * SR); t = np.arange(n) / SR; ph = 2 * np.pi * np.cumsum(45 + 95 * np.exp(-t * 32)) / SR
    return np.sin(ph) * np.exp(-t * 8) + 0.3 * rng.standard_normal(n) * np.exp(-t * 300)
def snare(rng):
    n = int(0.3 * SR); t = np.arange(n) / SR
    return 0.7 * filt(rng.standard_normal(n), 'bandpass', [1500, 7000]) * np.exp(-t * 20) + 0.5 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 28)
def hat(rng, open_=False):
    n = int((0.25 if open_ else 0.06) * SR); t = np.arange(n) / SR
    return filt(rng.standard_normal(n), 'highpass', 7000) * np.exp(-t * (14 if open_ else 70))
def tom(f0):
    n = int(0.6 * SR); t = np.arange(n) / SR; ph = 2 * np.pi * np.cumsum(f0 * (1 + 0.6 * np.exp(-t * 18))) / SR
    return np.sin(ph) * np.exp(-t * 6)
def boom(rng, dur=1.6):
    n = int(dur * SR); t = np.arange(n) / SR; ph = 2 * np.pi * np.cumsum(38 + 40 * np.exp(-t * 6)) / SR
    return np.sin(ph) * np.exp(-t * 2.5) + 0.25 * filt(rng.standard_normal(n), 'lowpass', 900) * np.exp(-t * 7)
def metal(f0, dur=1.2):
    n = int(dur * SR); t = np.arange(n) / SR; o = np.zeros(n)
    for r, a, d in ((1, 1, 3), (2.32, .7, 4), (3.86, .5, 5), (5.41, .35, 7), (7.13, .25, 9), (9.7, .15, 12)): o += a * np.sin(2 * np.pi * f0 * r * t) * np.exp(-t * d)
    return o / 2.5
def reverb(st, sec=1.1, wet=0.14, seed=1, circular=True):
    rng = np.random.default_rng(seed); n = int(sec * SR); t = np.arange(n) / SR
    out = st.copy()
    for c in range(2):
        ir = rng.standard_normal(n) * np.exp(-t * 5.5); ir = filt(ir, 'lowpass', 6000); ir /= np.sqrt((ir ** 2).sum())
        if circular:
            N = len(st); wetc = np.fft.irfft(np.fft.rfft(st[:, c]) * np.fft.rfft(ir, N), N)
        else:
            wetc = signal.fftconvolve(st[:, c], ir)[:len(st)]
        out[:, c] += wet * wetc
    return out

TRIADS = {'i': [0, 3, 7], 'VI': [-4, 0, 3], 'III': [3, 7, 10], 'VII': [-2, 2, 5], 'iv': [5, 8, 12], 'V': [7, 11, 14]}
BEDS = [  # bpm, root midi, chord per 2 bars, style
    dict(name='bed-1', bpm=126, root=45, prog=['i', 'VI', 'III', 'VII'], style='strings'),   # A minor: staccato strings + drums + brass
    dict(name='bed-2', bpm=128, root=50, prog=['i', 'VII', 'VI', 'V'], style='synth'),       # D minor: pulsing synth bass, pluck arp, 4-on-floor
    dict(name='bed-3', bpm=122, root=52, prog=['i', 'iv', 'VI', 'V'], style='orch'),         # E minor: hybrid orchestral, toms, brass stabs
    dict(name='bed-4', bpm=130, root=48, prog=['i', 'VI', 'iv', 'V'], style='tension'),      # C minor: ticking tension, strings, sub pulses
]
def bed(p, bars=32, seed=0):
    rng = np.random.default_rng(seed + 11); beat = 60 / p['bpm']; step = beat / 4
    n = int(round(bars * 16 * step * SR)); stems = {k: np.zeros((n, 2)) for k in ('str', 'bass', 'drum', 'brass', 'arp', 'pad')}
    K, S, Ho, Hc = kick(rng), snare(rng), hat(rng, True), hat(rng)
    st = p['style']
    kick_pat = {'strings': '1000001010000000', 'synth': '1000100010001000', 'orch': '1000000010100000', 'tension': '1000000000100000'}[st]
    sn_pat = '0000100000001000'
    str_pat = {'strings': '1011101110111111', 'synth': '1010101010101010', 'orch': '1011101110111011', 'tension': '1111111111111111'}[st]
    seq = [0, 1, 2, 1, 0, 2, 1, 2]
    for b in range(bars):
        ch = [p['root'] + x for x in TRIADS[p['prog'][(b // 2) % len(p['prog'])]]]
        bar0 = b * 16 * step; hi = (b % 8) >= 4
        for k in range(16):
            i = int((bar0 + k * step) * SR); fill = (b % 8 == 7 and k >= 12)
            if kick_pat[k] == '1': put(stems['drum'], i, 0.9 * K)
            if sn_pat[k] == '1' or (fill and st != 'tension'): put(stems['drum'], i, (0.55 if not fill else 0.35 + 0.08 * (k - 12)) * S, 0.05)
            if st in ('strings', 'orch', 'synth') and k % 2 == 0: put(stems['drum'], i, (0.22 if k % 4 else 0.12) * Hc, 0.3)
            if st == 'synth' and k % 4 == 2: put(stems['drum'], i, 0.18 * Ho, 0.3)
            if st == 'tension' and k % 2 == 0: put(stems['drum'], i, 0.18 * metal(2400, 0.05), 0.4)
            if st == 'orch' and k in (10, 13, 14) and b % 2 == 1: put(stems['drum'], i, 0.5 * tom(95 if k == 10 else 75), -0.2)
            if str_pat[k] == '1':   # staccato strings, 2 detuned voices L/R
                m = ch[seq[k % 8]] + (24 if hi else 12); L = int(step * 0.9 * SR); t = np.arange(L) / SR
                for d, pan in ((-0.0035, -0.6), (0.0035, 0.6)): put(stems['str'], i, 0.11 * saw(f_(m) * (1 + d), t) * env_ad(L, 0.004, 0.055), pan)
            if k % 2 == 0:   # 8th-note bass pulse, octave jumps
                m = ch[0] - 12 + (12 if (st == 'synth' and k % 4 == 2) else 0); L = int(step * 1.8 * SR); t = np.arange(L) / SR
                put(stems['bass'], i, 0.32 * (saw(f_(m), t, 8) + 0.6 * np.sin(2 * np.pi * f_(m) * t)) * env_ad(L, 0.003, 0.12))
            if st == 'synth':   # pluck arp, ping-pong
                m = ch[(k * 2) % 3] + 24; L = int(step * 1.5 * SR); t = np.arange(L) / SR
                put(stems['arp'], i, 0.07 * np.sign(np.sin(2 * np.pi * f_(m) * t)) * env_ad(L, 0.002, 0.07), -0.5 if k % 2 else 0.5)
        if b % 2 == 0 and st in ('strings', 'orch', 'tension'):   # brass / synth stab on the chord change
            i = int(bar0 * SR); L = int(0.6 * SR); t = np.arange(L) / SR
            for m in ch: put(stems['brass'], i, 0.09 * saw(f_(m + 12), t, 14) * env_ad(L, 0.012, 0.22))
        if b % 8 == 0: put(stems['drum'], int(bar0 * SR), 0.8 * boom(rng))
        i = int(bar0 * SR); L = int(16 * step * SR); t = np.arange(L) / SR   # pad
        e = np.minimum(1, np.minimum(t / 0.3, (t[-1] - t) / 0.3 + 0.0001))
        for m in ch: put(stems['pad'], i, 0.035 * saw(f_(m), t, 10) * e, 0)
    stems['str'] = filt(stems['str'], 'lowpass', 5200); stems['bass'] = filt(stems['bass'], 'lowpass', 420)
    stems['brass'] = filt(stems['brass'], 'lowpass', 2600); stems['pad'] = filt(stems['pad'], 'lowpass', 1100); stems['arp'] = filt(stems['arp'], 'lowpass', 3000)
    mixd = stems['drum'] + stems['str'] + 0.9 * stems['bass'] + stems['brass'] + stems['arp'] + stems['pad']
    mixd = reverb(mixd, seed=seed)
    return mixd / (np.abs(mixd).max() + 1e-9) * 0.89

def whoosh(rng, dur, up=True):
    n = int(dur * SR); x = rng.standard_normal(n); out = np.zeros(n); ch = int(0.01 * SR)
    fcs = np.geomspace(300, 6000, n // ch + 1); fcs = fcs if up else fcs[::-1]; zi = None
    for j in range(0, n, ch):
        sos = signal.butter(2, [fcs[j // ch] * 0.6, min(SR / 2 - 100, fcs[j // ch] * 1.6)], 'bandpass', fs=SR, output='sos')
        if zi is None: zi = signal.sosfilt_zi(sos) * 0
        out[j:j + ch], zi = signal.sosfilt(sos, x[j:j + ch], zi=zi)
    t = np.arange(n) / SR; e = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 2
    return out * e
def stereo(x, width=0.0004):
    d = int(width * SR); return np.stack([x, np.concatenate([np.zeros(d), x[:-d]])], 1)
def sting(v, seed=3):
    rng = np.random.default_rng(seed + v); n = int(1.4 * SR); o = np.zeros(n); h = int(0.55 * SR)
    if v == 1: w = whoosh(rng, 0.6); o[:len(w)] += 1.2 * w; m = metal(190, 0.85) + 0.7 * boom(rng, 0.85)[:int(0.85 * SR)]; o[h:h + len(m)] += m
    if v == 2: w = whoosh(rng, 0.65, up=False); o[:len(w)] += 1.2 * w; m = 0.9 * boom(rng, 0.85)[:int(0.85 * SR)] + 0.5 * metal(260, 0.85); o[h:h + len(m)] += m
    if v == 3:
        w = whoosh(rng, 0.55)[::-1] * 0.5 + whoosh(rng, 0.55); o[:len(w)] += w
        m = 0.8 * kick(rng)[:int(0.45 * SR)]; o[h:h + len(m)] += m; s2 = 0.6 * snare(rng); o[h:h + len(s2)] += s2; mt = 0.5 * metal(150, 0.8); o[h:h + len(mt)] += mt
    st = reverb(stereo(o), sec=0.9, wet=0.2, seed=v, circular=False)
    return st / (np.abs(st).max() + 1e-9) * 0.89
def intro_hit(seed=9):
    rng = np.random.default_rng(seed); n = int(3.8 * SR); o = np.zeros(n); t = np.arange(n) / SR
    m = metal(170, 1.6) + boom(rng, 1.6); o[:len(m)] += m
    rs = int(1.9 * SR); L = int(1.5 * SR); tt = np.arange(L) / SR
    rise = whoosh(rng, 1.5) * 0.8 + 0.25 * np.sin(2 * np.pi * np.cumsum(200 + 600 * (tt / 1.5) ** 2) / SR) * (tt / 1.5) ** 2
    o[rs:rs + L] += rise; h = int(3.42 * SR); k = 0.8 * kick(rng)[:n - h]; o[h:] += k; s2 = 0.5 * metal(220, 0.38); o[h:h + len(s2)] += s2[:n - h]
    st = reverb(stereo(o), sec=1.0, wet=0.18, circular=False); return st / (np.abs(st).max() + 1e-9) * 0.89
def end_button(seed=5):
    rng = np.random.default_rng(seed); m = metal(147, 1.6) + boom(rng, 1.6) + 0.4 * metal(220, 1.6)
    st = reverb(stereo(m), sec=1.2, wet=0.2, circular=False); return st / (np.abs(st).max() + 1e-9) * 0.89

def save(path, st):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'libvorbis', '-q:a', '6', path],
                   input=st.astype(np.float32).tobytes(), check=True)
def load(path):
    pcm = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(pcm, np.float32).reshape(-1, 2).astype(np.float64)
def build(d=ASSETS):
    os.makedirs(d, exist_ok=True)
    for k, p in enumerate(BEDS): save(os.path.join(d, p['name'] + '.ogg'), bed(p, seed=k)); print('bed', p['name'])
    for v in (1, 2, 3): save(os.path.join(d, f'sting-{v}.ogg'), sting(v))
    save(os.path.join(d, 'intro.ogg'), intro_hit()); save(os.path.join(d, 'end.ogg'), end_button()); print('stings ok')

# ---------------- mix ----------------
def rms_db(x): return 20 * np.log10(np.sqrt(np.mean(np.square(x))) + 1e-12)
def loudnorm(src, dst, I=-14.0, TP=-1.5):
    # Static gain to I LUFS plus a lookahead peak limiter. ffmpeg loudnorm falls back to DYNAMIC mode when the
    # linear gain would exceed the true-peak ceiling; that time-varying gain pumps the level and lifts word endings and gaps,
    # which was heard as echo. A fixed gain keeps the voice exactly as generated.
    if os.environ.get('REEL_LOUDNORM_DYNAMIC_OK', '0') != '1':
        r = subprocess.run(['ffmpeg', '-hide_banner', '-i', src, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
        summ = r[r.rfind('Summary:'):]
        cur = float([v for v in summ.splitlines() if v.strip().startswith('I:')][-1].split()[1])
        gain = I - cur
        lim = 10 ** (TP / 20)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-af',
                        f'volume={gain:.2f}dB,aresample=192000,alimiter=limit={lim:.4f}:attack=5:release=60:level=disabled:latency=1,aresample=48000',
                        '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', dst], check=True)
        return
    a = f'loudnorm=I={I}:TP={TP}:LRA=11:print_format=json'
    r = subprocess.run(['ffmpeg', '-hide_banner', '-i', src, '-af', a, '-f', 'null', '-'], capture_output=True, text=True).stderr
    m = json.loads(r[r.rindex('{'):r.rindex('}') + 1])
    a2 = (f"loudnorm=I={I}:TP={TP}:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:"
          f"measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-af', a2 + ',aresample=48000', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', dst], check=True)
def mix(job):
    """voice (mono wav) at job.offset + rotating bed + stings -> job.out (48 kHz stereo, -14 LUFS integrated, TP <= -1 dBTP)."""
    v = load(job['voice'])[:, 0]; off = int(job['offset'] * SR); total = int(job['total'] * SR)
    voice = np.zeros(total); n_ = min(len(v), total - off); voice[off:off + n_] = v[:n_]
    no_music = os.environ.get('NO_MUSIC', '').strip().lower() in ('1', 'true', 'yes') or os.environ.get('REEL_MUSIC_BED', '').strip().lower() in ('none', 'off', '0')
    if no_music:
        w = job.get('work') or os.path.dirname(job['out'])
        raw = os.path.join(w, 'mix-raw.wav')
        v2 = np.repeat(voice[:, None], 2, 1)
        z2 = np.zeros_like(v2)
        for path, x in ((raw, v2), (os.path.join(w, 'stem-voice.wav'), v2), (os.path.join(w, 'stem-music.wav'), z2)):
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'pcm_f32le', path], input=x.astype(np.float32).tobytes(), check=True)
        loudnorm(raw, job['out'])
        print(json.dumps({'bed': 'none', 'stings': 0, 'no_music': True}))
        return
    beds = sorted(f for f in os.listdir(ASSETS) if f.startswith('bed-'))
    pick = os.environ.get('REEL_MUSIC_BED') or ('bed-refstyle.ogg' if os.path.exists(os.path.join(ASSETS, 'bed-refstyle.ogg')) else beds[int(hashlib.sha1(job.get('seed', '').encode()).hexdigest(), 16) % len(beds)])
    if not pick.endswith('.ogg'): pick = f'{pick}.ogg' if pick.startswith('bed-') else f'bed-{pick}.ogg'
    b = load(os.path.join(ASSETS, pick)); b = np.tile(b, (total // len(b) + 1, 1))[:total]
    # speech detector + ducking envelope (10 ms frames): attack 40 ms, hold 250 ms, release 450 ms
    hop = SR // 100; nf = total // hop + 1; vv = np.pad(voice, (0, nf * hop - total))
    fr = 20 * np.log10(np.sqrt((vv.reshape(nf, hop) ** 2).mean(1)) + 1e-9); sp = fr > -42
    hold = np.convolve(sp.astype(float), np.ones(25), 'full')[:nf] > 0
    duck_db = float(os.environ.get('REEL_MUSIC_DUCK_DB', '16')); free_db = float(os.environ.get('REEL_MUSIC_FREE_DB', '12'))
    vdb = rms_db(voice[np.repeat(sp, hop)[:total]]); bdb = rms_db(b)
    tgt = np.where(hold, -duck_db, -free_db).astype(float)
    tsec = np.arange(nf) / 100.0; last = (np.where(sp)[0].max() / 100.0) if sp.any() else job['total']
    tgt[tsec < job['offset']] = -9.0                      # intro: the bed rises with the bumper
    tgt[(tsec > last + 0.3)] = -10.0                       # outro tail
    g = np.empty(nf); acc = tgt[0]
    for i in range(nf):
        k = 0.22 if tgt[i] < acc else 0.022; acc += k * (tgt[i] - acc); g[i] = acc
    gl = 10 ** ((g + vdb - bdb) / 20); gs = np.interp(np.arange(total) / hop, np.arange(nf), gl)
    fade = np.ones(total); fl = int(1.4 * SR); fade[-fl:] = np.linspace(1, 0, fl) ** 1.5; fade[:int(0.05 * SR)] = np.linspace(0, 1, int(0.05 * SR))
    music = b * (gs * fade)[:, None]
    def place(x, at, lvl_db):
        i = int(at * SR)
        if i >= total: return
        i0 = max(0, i); x = x[i0 - i:]; L = min(len(x), total - i0); music[i0:i0 + L] += x[:L] * 10 ** ((vdb + lvl_db - rms_db(x[:int(0.9 * SR)])) / 20)
    place(load(os.path.join(ASSETS, 'intro.ogg')), 0.0, -3.0)
    for j, t in enumerate(job.get('stings', [])): place(load(os.path.join(ASSETS, f'sting-{(j % 3) + 1}.ogg')), t, -4.0)
    place(load(os.path.join(ASSETS, 'end.ogg')), max(0, job['total'] - 2.2), -6.0)
    full = voice[:, None] + music
    w = job.get('work') or os.path.dirname(job['out'])
    raw = os.path.join(w, 'mix-raw.wav')
    for path, x in ((raw, full), (os.path.join(w, 'stem-voice.wav'), np.repeat(voice[:, None], 2, 1)), (os.path.join(w, 'stem-music.wav'), music)):
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'pcm_f32le', path], input=x.astype(np.float32).tobytes(), check=True)
    loudnorm(raw, job['out'])
    print(json.dumps({'bed': pick, 'stings': len(job.get('stings', [])), 'voice_db': round(vdb, 1), 'duck_db': duck_db}))

if __name__ == '__main__':
    if sys.argv[1] == 'build': build(sys.argv[2] if len(sys.argv) > 2 else ASSETS)
    elif sys.argv[1] == 'mix': mix(json.load(open(sys.argv[2])))
