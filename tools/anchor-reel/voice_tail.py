
"""Keep a natural decay after the last spoken word.

ElevenLabs sometimes ends a segment while the last vowel is still loud.
Synthesize the line with a trailing dummy word (" આભાર."), then drop that
dummy in the silence after the real last word has decayed, and pad about
0.5 s of tail. If the dummy is not separated by silence, the audio is left
unchanged except for a short pad when the ending is already quiet.
"""
import subprocess
import numpy as np

DUMMY = " આભાર."


def with_dummy(text):
    text = (text or "").rstrip()
    if text.endswith("આભાર.") or text.endswith("આભાર"):
        return text
    return text + DUMMY


def _load(path, sr=24000):
    pcm = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(sr), "-"],
        capture_output=True, check=True,
    ).stdout
    return np.frombuffer(pcm, np.float32).copy(), sr


def _write(path, x, sr=24000):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", "1", "-ar", str(sr), "-i", "-", "-c:a", "pcm_s16le", path],
        input=np.asarray(x, np.float32).tobytes(), check=True,
    )


def drop_dummy_and_pad(src, dst, tail=0.50, thr_db=-38.0, hop=0.01, sr=24000):
    x, sr = _load(src, sr)
    n = int(sr * hop)
    m = len(x) // n
    if m < 8:
        _write(dst, x, sr)
        return {"cut": False, "reason": "too short"}
    db = 20 * np.log10(np.sqrt((x[: m * n].reshape(m, n) ** 2).mean(1) + 1e-12))
    voiced = db >= thr_db
    runs = []
    st = None
    for i, v in enumerate(voiced):
        if v and st is None:
            st = i
        if not v and st is not None:
            runs.append((st, i))
            st = None
    if st is not None:
        runs.append((st, m))
    info = {"cut": False, "runs": len(runs), "src_dur": round(len(x) / sr, 3)}
    if len(runs) >= 2:
        prev_end = runs[-2][1]
        dummy_start = runs[-1][0]
        gap = (dummy_start - prev_end) * hop
        dummy_dur = (runs[-1][1] - runs[-1][0]) * hop
        info.update({"gap": round(gap, 3), "dummy_dur": round(dummy_dur, 3)})
        # Dummy word is a short final island separated by silence after the real ending.
        if gap >= 0.10 and 0.12 <= dummy_dur <= 1.20:
            cut_t = (prev_end + dummy_start) * 0.5 * hop
            x = x[: int(cut_t * sr)]
            info["cut"] = True
            info["cut_t"] = round(cut_t, 3)
            info["speech_end"] = round(prev_end * hop, 3)
    # Pad tail after the kept audio. If the kept ending is still loud, a short fade avoids a click,
    # but only when we did not already keep a natural decay.
    end_n = max(1, int(0.02 * sr))
    end_rms = float(np.sqrt(np.mean(x[-end_n:] ** 2))) if len(x) else 0.0
    end_db = 20 * np.log10(end_rms + 1e-12)
    info["end_db"] = round(end_db, 1)
    if end_db > -32:
        fade_n = min(len(x), int(0.04 * sr))
        if fade_n > 1:
            x = x.copy()
            x[-fade_n:] *= np.linspace(1.0, 0.0, fade_n, dtype=np.float32)
            info["fade"] = True
    pad = np.zeros(int(tail * sr), np.float32)
    y = np.concatenate([x, pad])
    _write(dst, y, sr)
    info["out_dur"] = round(len(y) / sr, 3)
    return info


def trim_like_sample(src, dst, rel=-38.0, lead=0.02, keep=0.08, sr=24000):
    """Same trim as the approved sample_v3f: keep 20 ms before the first speech and 80 ms after the last,
    with 5 ms fade-in and 15 ms fade-out. No extra padding (the story gap is added separately)."""
    x, sr = _load(src, sr)
    hop = 0.01
    n = int(sr * hop)
    m = len(x) // n
    if m < 2:
        _write(dst, x, sr)
        return
    db = 20 * np.log10(np.sqrt((x[: m * n].reshape(m, n) ** 2).mean(1)) + 1e-12)
    idx = np.where(db > np.percentile(db, 90) + rel)[0]
    if len(idx):
        a = max(0.0, float(idx[0] * hop) - lead)
        b = min(len(x) / sr, float((idx[-1] + 1) * hop) + keep)
    else:
        a, b = 0.0, len(x) / sr
    y = x[int(a * sr): int(b * sr)].copy()
    fi = min(len(y), 120); y[:fi] *= np.linspace(0, 1, fi)
    fo = min(len(y), 360); y[-fo:] *= np.linspace(1, 0, fo)
    _write(dst, y, sr)
