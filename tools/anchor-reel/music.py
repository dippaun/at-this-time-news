"""Self-generated royalty-free news bed + stings (no samples, pure synthesis).
usage: music.py out.wav seconds [sting_times_csv] [bumper_seconds]
"""
import sys, numpy as np, wave
SR = 44100
def env(n, a, r):
    e = np.ones(n); a = min(a, n); r = min(r, n - a)
    e[:a] = np.linspace(0, 1, a); e[n - r:] = np.linspace(1, 0, r); return e
def lp(x, k):  # cheap one-pole low-pass
    y = np.empty_like(x); acc = 0.0
    for i in range(len(x)): acc += k * (x[i] - acc); y[i] = acc
    return y
def bed(sec, seed=7):
    rng = np.random.default_rng(seed); n = int(sec * SR); t = np.arange(n) / SR; out = np.zeros(n)
    bpm = 96; beat = 60 / bpm; bar = beat * 4
    prog = [(57, 60, 64), (53, 57, 60), (48, 52, 55), (55, 59, 62)]  # Am F C G
    f = lambda m: 440 * 2 ** ((m - 69) / 12)
    for b in range(int(sec / bar) + 1):
        ch = prog[b % 4]; s0 = int(b * bar * SR); s1 = min(n, int((b + 1) * bar * SR))
        if s0 >= n: break
        tt = t[s0:s1] - b * bar; seg = np.zeros(s1 - s0)
        for m in ch:  # soft detuned pad
            for d in (-0.08, 0.08): seg += 0.05 * np.sin(2 * np.pi * f(m) * (1 + d / 100) * tt)
        seg += 0.06 * np.sin(2 * np.pi * f(ch[0] - 24) * tt)  # bass
        out[s0:s1] += seg * env(s1 - s0, int(0.25 * SR), int(0.25 * SR))
        for k in range(8):  # gentle 8th-note pluck arpeggio
            p0 = s0 + int(k * beat / 2 * SR); L = int(0.22 * SR)
            if p0 + L > n: break
            m = ch[k % 3] + 12; tp = np.arange(L) / SR
            out[p0:p0 + L] += 0.035 * np.sin(2 * np.pi * f(m) * tp) * np.exp(-tp * 14)
        for k in range(4):  # soft pulse + tick
            p0 = s0 + int(k * beat * SR); L = int(0.18 * SR)
            if p0 + L > n: break
            tp = np.arange(L) / SR
            out[p0:p0 + L] += 0.12 * np.sin(2 * np.pi * (60 + 50 * np.exp(-tp * 30)) * tp) * np.exp(-tp * 18)
            h = int(0.03 * SR); q = p0 + int(beat / 2 * SR)
            if q + h < n: out[q:q + h] += 0.02 * rng.standard_normal(h) * np.exp(-np.arange(h) / SR * 120)
    return out
def sting(dur=1.4, seed=3):
    rng = np.random.default_rng(seed); n = int(dur * SR); tp = np.arange(n) / SR
    noise = rng.standard_normal(n); sweep = lp(noise, 0.02) * 3 + lp(noise, 0.2) * 0.4
    whoosh = sweep * np.clip(tp / 0.5, 0, 1) ** 2 * np.exp(-np.clip(tp - 0.5, 0, None) * 6)
    hit = np.zeros(n); h0 = int(0.5 * SR); th = tp[: n - h0]
    hit[h0:] = (0.6 * np.sin(2 * np.pi * (55 + 80 * np.exp(-th * 25)) * th) + 0.25 * np.sin(2 * np.pi * 220 * th) + 0.15 * np.sin(2 * np.pi * 330 * th)) * np.exp(-th * 3.5)
    return 0.35 * whoosh + 0.7 * hit
def swish(dur=0.5, seed=5):
    rng = np.random.default_rng(seed); n = int(dur * SR); tp = np.arange(n) / SR
    x = lp(rng.standard_normal(n), 0.08) * 2
    return 0.25 * x * np.sin(np.pi * tp / dur) ** 2
if __name__ == '__main__':
    out, sec = sys.argv[1], float(sys.argv[2])
    st = [float(x) for x in sys.argv[3].split(',')] if len(sys.argv) > 3 and sys.argv[3] else []
    bump = float(sys.argv[4]) if len(sys.argv) > 4 else 0
    m = bed(sec); n = len(m)
    s = sting(); m[:len(s)] += s  # opening sting
    for t0 in st:
        w = swish(); i = int(max(0, t0 - 0.25) * SR); m[i:i + len(w)] += w[: max(0, n - i)]
    m = m / (np.abs(m).max() + 1e-9) * 0.8
    m = (np.clip(m, -1, 1) * 32767).astype(np.int16)
    st2 = np.stack([m, m], 1)
    wv = wave.open(out, 'wb'); wv.setnchannels(2); wv.setsampwidth(2); wv.setframerate(SR); wv.writeframes(st2.tobytes()); wv.close()
