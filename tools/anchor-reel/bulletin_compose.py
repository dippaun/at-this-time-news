"""Compose the daily AI-anchor bulletin (1080x1920, 30 fps).
Timeline: animated brand bumper -> greeting -> N story segments (counter, tab, lower third, photo Ken Burns,
captions, wipe transitions) -> outro with handle. Ticker throughout. Anchor gets procedural blinks,
neck-pivot head motion driven by speech energy, and breathing.
usage: bulletin_compose.py job.json
"""
import json, sys, os, math, subprocess, time, wave, re
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from gujarati_text import sanitize_headline, sanitize_poster_text
J = json.load(open(sys.argv[1], encoding='utf8'))
HERE = os.path.dirname(os.path.abspath(__file__)); FONTS = os.path.join(HERE, '..', '..', 'public', 'fonts')
W, H, FPS = 1080, 1920, 30
SMOOTH = os.environ.get('REEL_SMOOTH', '1') != '0'   # IG-reference smoothness (default on): eased moves, cross-dissolves between shots, eased text in/out, anchor frame interpolation
def _smoother(x):
    x = min(1.0, max(0.0, x)); return x * x * x * (x * (x * 6 - 15) + 10)
RED = (227, 30, 36); GREEN = (22, 163, 74); INK = (10, 13, 20); WHITE = (255, 255, 255); NAVY = (12, 20, 44)
GU = lambda w, s: ImageFont.truetype(os.path.join(FONTS, 'BalooBhai2-ExtraBold.ttf' if w == 'Bold' else 'BalooBhai2-Bold.ttf'), s, layout_engine=ImageFont.Layout.RAQM)   # Gujarati digits + Latin glyphs (Hind Vadodara lacks Gujarati numerals)
LAT = lambda s, w='Black': ImageFont.truetype(os.path.join(FONTS, f'NotoSans-{w}.ttf'), s)
BUMP = J.get('bumper_sec', 3.6); OFF = BUMP
V3 = J.get('style', 'v2') == 'v3'   # v3 = 'crimson poster' (see DESIGN-V3.md): shard-red bg, yellow kicker + white hook header per story, anchor + photo inside a rounded white frame
TL = J['timeline']                       # [{name,start,dur,sentences:[{t,d,text}]}] in voice time
stories = J['stories']; NS = len(stories)
for _s in stories:
    _s['headline'] = sanitize_headline(_s.get('headline'))
    if _s.get('kicker'): _s['kicker'] = sanitize_headline(_s.get('kicker'))
    if _s.get('hook'): _s['hook'] = sanitize_headline(_s.get('hook'))
    if _s.get('location'): _s['location'] = sanitize_poster_text(_s.get('location'))
    if _s.get('tag'): _s['tag'] = sanitize_poster_text(_s.get('tag'))
J['ticker'] = [sanitize_headline(t) for t in (J.get('ticker') or [])]
total = OFF + TL[-1]['start'] + TL[-1]['dur'] + 1.2
N = int(total * FPS)
if J.get('max_sec'): N = min(N, int(J['max_sec'] * FPS))
rng = np.random.default_rng(11)
acc = lambda s: GREEN if s.get('accent') == 'agri' else RED

# ---------------- layout constants ----------------
PX, PY, PW, PH = (25, 605, 1030, 950) if V3 else (36, 176, 1008, 690)   # v3: frame y 600-1560, bottom 360px stay empty for the Instagram UI
LY = 1452; TH = 70

def cover(im, w, h):
    s = max(w / im.width, h / im.height); im = im.resize((int(im.width * s + .5), int(im.height * s + .5)), Image.LANCZOS)
    x = (im.width - w) // 2; y = (im.height - h) // 2; return im.crop((x, y, x + w, y + h))

# ---------------- backdrop ----------------
def backdrop():
    yy = np.linspace(0, 1, H)[:, None, None]; xx = np.linspace(-1, 1, W)[None, :, None]
    base = (np.array([10, 16, 36]) * (1 - yy) + np.array([6, 10, 22]) * yy) * np.ones((1, W, 1))
    glow = np.exp(-((xx * 1.0) ** 2 + ((yy - 0.66) * 2.4) ** 2)) * np.array([30, 70, 150])
    img = base + glow
    # faint studio light streaks
    for k in range(7):
        x0 = int(W * (k + 0.5) / 7); cv2.line(img, (x0, 900), (x0 + 40, H), (40, 60, 110), 2)
    img = cv2.GaussianBlur(img.astype(np.float32), (0, 0), 3)
    return np.clip(img, 0, 255).astype(np.float32)
BG = backdrop()

# ---------------- photos ----------------
def _load(path, crop=None):
    im = Image.open(path).convert('RGB')
    if crop: c = crop; im = im.crop((int(c[0] * im.width), int(c[1] * im.height), int(c[2] * im.width), int(c[3] * im.height)))
    if im.width < 1300: im = im.resize((int(im.width * 1300 / im.width), int(im.height * 1300 / im.width)), Image.LANCZOS)
    return np.asarray(im, np.float32)
def _dhash(a):
    g = cv2.resize(cv2.cvtColor(a.astype(np.uint8), cv2.COLOR_RGB2GRAY), (9, 8), interpolation=cv2.INTER_AREA).astype(np.int16)
    return (g[:, 1:] > g[:, :-1]).flatten()
def _photo_is_ai(path, kind=''):
    p = str(path or '').lower(); k = str(kind or '').lower()
    if k in ('ai', 'fallback', 'ai-ref', 'admin-ai', 'pollinations', 'card'): return True
    return ('/ai/' in p or 'ref-draft' in p or '/gen-ref-' in p or '/gen-adm-' in p or 'branded-' in os.path.basename(p))

PH_ALL = []   # per story: its distinct real photos (galleries often repeat a photo at several sizes)
PH_KIND = []  # 'real' when the story has genuine photos; otherwise 'ai' / 'fallback'
for s in stories:
    ims = []
    kinds = s.get('photo_kinds') or []
    files = list(s.get('photos') or [s['photo']])
    real_files = []
    other_files = []
    for j, f in enumerate(files):
        kind = kinds[j] if j < len(kinds) else ''
        (other_files if _photo_is_ai(f, kind) else real_files).append(f)
    use = real_files if real_files else other_files[:1]
    first_other = next((j for j, f in enumerate(files) if other_files and f == other_files[0]), 0)
    other_kind = str(kinds[first_other]).lower() if first_other < len(kinds) else ''
    PH_KIND.append('real' if real_files else ('fallback' if not other_files or other_kind in ('fallback', 'card') or 'branded-' in os.path.basename(str(other_files[0])) else 'ai'))
    for f in use[:4]:
        try: a = _load(f, s.get('crop'))
        except Exception: continue
        h_ = _dhash(a)
        if any((h_ != h2).sum() <= 6 for _, h2 in ims): continue
        ims.append((a, h_))
    if ims:
        PH_ALL.append([a for a, _ in ims])
    else:
        # Every preferred image failed to load: use one fallback and keep its true origin.
        candidates = [(f, kinds[j] if j < len(kinds) else '') for j, f in enumerate(files)
                      if f in other_files]
        main = s['photo']
        main_kind = next((kinds[j] for j, f in enumerate(files) if f == main and j < len(kinds)), '')
        if main not in [f for f, _ in candidates]: candidates.append((main, main_kind))
        error = None
        for f, kind in candidates:
            try:
                a = _load(f, s.get('crop'))
            except Exception as e:
                error = e; continue
            PH_ALL.append([a])
            PH_KIND[-1] = ('fallback' if str(kind).lower() == 'fallback' or 'branded-' in os.path.basename(str(f))
                           else 'ai' if _photo_is_ai(f, kind) else 'real')
            break
        else:
            raise RuntimeError(f'No usable photo for story: {s.get("headline", "")}') from error
PH_NP = [x[0] for x in PH_ALL]
def ken_burns(k, u):
    """u in [0,1] progress inside segment k; with several photos the segment is split between them (0.5 s crossfade)."""
    n = len(PH_ALL[k]); u = min(1, max(0, u))
    if n == 1: return _kb(PH_ALL[k][0], k, u)
    j = min(n - 1, int(u * n)); uj = u * n - j; X = 0.12
    out = _kb(PH_ALL[k][j], k + j, uj)
    if j + 1 < n and uj > 1 - X: a = (uj - (1 - X)) / X; out = out * (1 - a) + _kb(PH_ALL[k][j + 1], k + j + 1, 0) * a
    return out
def _kb(im, k, u):
    ih, iw = im.shape[:2]; base = max(PW / iw, PH / ih)
    mode = k % 3; e = 0.5 - 0.5 * math.cos(math.pi * min(1, max(0, u)))
    if mode == 0: z, fx, fy = 1.04 + 0.14 * e, 0.5, 0.5
    elif mode == 1: z, fx, fy = 1.16, 0.25 + 0.5 * e, 0.5
    else: z, fx, fy = 1.18 - 0.14 * e, 0.5, 0.42 + 0.16 * e
    s = base * z; cw, ch = PW / s, PH / s
    x0 = (iw - cw) * fx; y0 = (ih - ch) * fy
    M = np.array([[s, 0, -x0 * s], [0, s, -y0 * s]], np.float32)
    return cv2.warpAffine(im, M, (PW, PH), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
rm = Image.new('L', (PW, PH), 0); ImageDraw.Draw(rm).rounded_rectangle((0, 0, PW - 1, PH - 1), 30, fill=255)
RMASK = np.asarray(rm, np.float32)[..., None] / 255
SCRIM = np.ones((PH, 1, 1), np.float32); a0 = int(PH * 0.5); SCRIM[a0:, 0, 0] = np.linspace(1, 0.3, PH - a0)

# title cards for greeting / outro windows
CY = 105 if J.get('lift_cards') else 0   # reporter v3 (small cut-out, bottom-left): lift the card content above her
def card(title, sub, sub2=''):
    im = Image.new('RGB', (PW, PH), NAVY); d = ImageDraw.Draw(im)
    for k in range(-PH, PW, 46): d.line([(k, PH), (k + PH, 0)], fill=(18, 28, 60), width=14)
    d.rectangle((0, PH - 16, PW, PH), fill=RED)
    d.rounded_rectangle((PW // 2 - 60, 150 - CY, PW // 2 + 60, 270 - CY), 30, fill=RED)
    d.polygon([(PW // 2 - 32, 190 - CY), (PW // 2 - 6, 190 - CY), (PW // 2 + 22, 170 - CY), (PW // 2 + 22, 250 - CY), (PW // 2 - 6, 230 - CY), (PW // 2 - 32, 230 - CY)], fill=WHITE)
    f1 = GU('Bold', 74)
    while d.textlength(title, font=f1) > PW - 80 and f1.size > 40: f1 = GU('Bold', f1.size - 4)   # long brand title (AT THIS TIME KALAVAD) must fit
    tw = d.textlength(title, font=f1); d.text(((PW - tw) / 2, 320 - CY), title, font=f1, fill=WHITE)
    f2 = GU('SemiBold', 38); tw = d.textlength(sub, font=f2); d.text(((PW - tw) / 2, 430 - CY), sub, font=f2, fill=(255, 255, 255, 220))
    if sub2: f3 = LAT(40, 'Bold'); tw = d.textlength(sub2, font=f3); d.text(((PW - tw) / 2, 500 - CY), sub2, font=f3, fill=(255, 200, 200))
    return np.asarray(im, np.float32)
CARD_G = card('કાલાવડના મુખ્ય સમાચાર', J['date_gu'], f'{NS} TOP STORIES')
CARD_O = card('AT THIS TIME KALAVAD', 'વધુ સમાચાર માટે ફોલો કરો', J.get('handle', '@at_this_time_kalavad'))

# ---------------- anchor ----------------
A = J['anchor']; cap = cv2.VideoCapture(A['video']); AF = cap.get(5); AW = int(cap.get(3)); AH = int(cap.get(4))
LIVE = bool(A.get('matte_video'))   # reporter v2: filmed presenter loop (real blinks / head motion) + per-frame alpha
mcap = cv2.VideoCapture(A['matte_video']) if LIVE else None
MATTE = (np.zeros((AH, AW), np.float32) if LIVE else
         cv2.resize(np.asarray(Image.open(A['matte']).convert('L'), np.float32) / 255, (AW, AH)))
TOPY = J.get('anchor_top_y', 880); SC = (H - TOPY) / (AH - A['head_top'])
aw, ah = int(AW * SC), int(AH * SC); AX = int(W / 2 - A['face_x'] * SC); AY = H - ah
PIP_H = int(J.get('pip_h', 430)); FB = PY + PH + 5   # v3: frame bottom edge (y=1560); everything below is Instagram's UI zone
if V3:   # AI reporter = picture-in-picture presenter, bottom-left, standing on the frame's bottom edge (canvas coordinates)
    SC = PIP_H / (AH - A['head_top']); aw, ah = int(AW * SC), int(AH * SC); AX = int(PX + J.get('pip_cx', 215) - A['face_x'] * SC); AY = FB - ah
BOXED = A.get('framing') == 'box'   # reporter v3: desk studio shot in a rounded 'studio window' (no cut-out, no shadow halo)
if V3 and BOXED:
    BOX_H = int(J.get('box_h', 500)); SC = BOX_H / AH; aw, ah = int(AW * SC), BOX_H; BM = 22; AX = PX + BM; AY = FB - BM - ah
# speech energy envelope (for head motion), sampled at FPS on the voice timeline
def envelope(path):
    w = wave.open(path); sr = w.getframerate(); a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    hop = sr // FPS; n = len(a) // hop; e = np.sqrt((a[:n * hop].reshape(n, hop) ** 2).mean(1))
    e = np.convolve(e, np.ones(9) / 9, 'same'); return e / (e.max() + 1e-9)
ENV = envelope(J['voice'])
# blink schedule (seconds on output timeline)
blinks = []; t = OFF + 1.2
while t < total: blinks.append(t); t += rng.uniform(2.6, 5.2)
BL = [0.35, 0.8, 1.0, 0.85, 0.5, 0.18]
def blink_amt(tsec):
    for b in blinks:
        k = int((tsec - b) * FPS)
        if 0 <= k < len(BL): return BL[k]
    return 0.0
EYES = A['eyes']   # [{cx, x0, x1, up, lo}]
def blink(fr, amt):
    if LIVE: return fr   # the filmed loop blinks on its own
    """Procedural blink. Per column, the liner/lash strip just above the lash line ('up') slides down
    rigidly to the closing edge while the thin lid skin above it (up-band .. up-liner) stretches to fill."""
    if amt <= 0: return fr
    for e in EYES:
        x0, x1 = int(e['x0']) - 8, int(e['x1']) + 8; up, lo = e['up'], e['lo']
        band, ln = e.get('band', 24), e.get('liner', 11)
        top = up - band
        y0, y1 = int(top - 1), int(lo + 6)
        gx, gy = np.meshgrid(np.arange(x0, x1, dtype=np.float32), np.arange(y0, y1, dtype=np.float32))
        hw = (e['x1'] - e['x0']) / 2 + 6; w = np.clip(1 - ((gx - e['cx']) / hw) ** 2, 0, 1) ** 0.6
        shift = amt * w * (lo - up + 1)
        close = up + shift
        # piecewise map target y -> source y
        skin_t = np.clip((gy - top) / np.maximum(close - ln - top, 1e-3), 0, 1)
        src_skin = top + skin_t * (up - ln - top)
        src_liner = gy - shift
        src_y = np.where(gy < top, gy, np.where(gy < close - ln, src_skin, np.where(gy <= close, src_liner, gy)))
        roi = cv2.remap(fr, gx, src_y.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        soft = cv2.GaussianBlur(roi, (0, 0), sigmaX=1.8, sigmaY=0.8)
        k = (np.clip((close - ln - gy) / 3, 0, 1) * np.clip((gy - top) / 3, 0, 1) * amt)[..., None]
        fr[y0:y1, x0:x1] = roi * (1 - k) + soft * k
    return fr
PIV = A['neck_pivot']; CHIN = A['chin_y']
gyA, gxA = np.mgrid[0:AH, 0:AW].astype(np.float32)
WHEAD = np.clip((CHIN + 140 - gyA) / 200, 0, 1).astype(np.float32)   # 1 on head, fades to 0 at shoulders
def head_motion(img, mat, tsec, i_voice):
    if LIVE: return img, MATTE   # natural motion is already in the footage; MATTE = this frame's alpha
    e = ENV[min(len(ENV) - 1, max(0, i_voice))] if i_voice >= 0 else 0
    ang = 1.1 * math.sin(tsec * 0.9) + 0.6 * math.sin(tsec * 2.3 + 1) * e        # degrees
    dy = 3.0 * math.sin(tsec * 1.7) * e + 1.5 * math.sin(tsec * 0.6)           # nod
    dx = 2.0 * math.sin(tsec * 0.7 + 2)
    th = math.radians(ang) * WHEAD; c, s = np.cos(th), np.sin(th)
    X = gxA - PIV[0] - dx * WHEAD; Y = gyA - PIV[1] - dy * WHEAD
    mx = (c * X + s * Y + PIV[0]).astype(np.float32); my = (-s * X + c * Y + PIV[1]).astype(np.float32)
    return (cv2.remap(img, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE),
            cv2.remap(mat, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0))
_last = [None, -1]; _AMIX = [None]; _FC = {}   # decoded presenter frames {index: (bgr, matte or None)}
def _anchor_read(upto):
    while _last[1] < upto:
        ok, fr = cap.read()
        if not ok: break
        _last[0] = fr; _last[1] += 1; m_ = None
        if LIVE:
            okm, m = mcap.read()
            if okm: m_ = cv2.resize(m[..., 0], (AW, AH)).astype(np.float32) / 255; MATTE[:] = m_
        _FC[_last[1]] = (fr, m_)
    for k_ in [k_ for k_ in _FC if k_ < upto - 2]: del _FC[k_]
def anchor_src(i_voice):
    pos = max(0.0, i_voice / FPS * AF); want = int(round(pos)) if os.environ.get('ANCHOR_BLEND', '0') != '1' else int(pos); fr_ = pos - int(pos)
    _anchor_read(want + (1 if SMOOTH else 0))
    f0, m0 = _FC.get(min(want, _last[1]), (_last[0], None)); _AMIX[0] = None
    cur = cv2.cvtColor(f0, cv2.COLOR_BGR2RGB).astype(np.float32)
    nxt = _FC.get(want + 1)
    if SMOOTH and os.environ.get('ANCHOR_BLEND', '0') == '1' and nxt is not None and 0.001 < fr_ < 0.999:
        # 25 fps presenter shown at 30 fps: output frames between two source frames are their blend (no repeated-frame judder)
        cur = cv2.addWeighted(cur, 1 - fr_, cv2.cvtColor(nxt[0], cv2.COLOR_BGR2RGB).astype(np.float32), fr_, 0)
        if LIVE and m0 is not None and nxt[1] is not None: _AMIX[0] = (1 - fr_) * m0 + fr_ * nxt[1]
    elif LIVE and m0 is not None: _AMIX[0] = m0
    return cur

# ---------------- static overlays ----------------
def text_w(d, t, f): return d.textlength(t, font=f)
top = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(top)
for y in range(170): d.line([(0, y), (W, y)], fill=(0, 0, 0, int(140 * (1 - y / 170))))
d.rounded_rectangle((44, 52, 120, 128), 20, fill=RED)
d.polygon([(64, 80), (84, 80), (102, 66), (102, 116), (84, 102), (64, 102)], fill=WHITE)
d.text((136, 54), 'AT THIS TIME', font=LAT(36), fill=WHITE)
d.rounded_rectangle((136, 106, 168, 111), 3, fill=RED); d.text((178, 99), 'K A L A V A D', font=LAT(18, 'Bold'), fill=(255, 235, 140, 230))
d.rounded_rectangle((PX - 2, PY - 2, PX + PW + 1, PY + PH + 1), 32, outline=(255, 255, 255, 70), width=2)
TOP = np.asarray(top, np.float32)
# per-story overlays: counter chip, location pill, tab + lower third
def story_layers(k):
    s = stories[k]; c = acc(s)
    win = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(win)
    pf = GU('SemiBold', 30); loc = s['location']; lw = text_w(d, loc, pf)
    d.rounded_rectangle((PX + 24, PY + 24, PX + 24 + lw + 74, PY + 80), 28, fill=(10, 13, 20, 175))
    d.ellipse((PX + 42, PY + 40, PX + 62, PY + 60), fill=c); d.ellipse((PX + 48, PY + 46, PX + 56, PY + 54), fill=WHITE)
    d.text((PX + 74, PY + 26), loc, font=pf, fill=WHITE)
    cf = LAT(34); ct = f'{k + 1}/{NS}'; cw = text_w(d, ct, cf)
    d.rounded_rectangle((W - 44 - cw - 40, 62, W - 44, 118), 28, fill=c); d.text((W - 44 - cw - 20, 64), ct, font=cf, fill=WHITE)
    lt = Image.new('RGBA', (W, 220), (0, 0, 0, 0)); d2 = ImageDraw.Draw(lt)
    hf = GU('Bold', 46); words = s['headline'].split(); lines = []; cur = ''
    for w_ in words:
        t_ = (cur + ' ' + w_).strip()
        if d2.textlength(t_, font=hf) <= W - 120: cur = t_
        else: lines.append(cur); cur = w_
    lines.append(cur); lines = lines[:2]
    bh = 34 + len(lines) * 60
    tf = GU('Bold', 30); tab = s['tag']; tbw = d2.textlength(tab, font=tf)
    d2.rectangle((0, 0, tbw + 60, 48), fill=WHITE); d2.text((30, 1), tab, font=tf, fill=c)
    d2.rectangle((0, 48, W, 48 + bh), fill=c + (245,)); d2.rectangle((0, 48, 12, 48 + bh), fill=WHITE)
    for j, l in enumerate(lines): d2.text((44, 48 + 8 + j * 60), l, font=hf, fill=WHITE)
    return np.asarray(win, np.float32), np.asarray(lt, np.float32), bh
SL = [story_layers(k) for k in range(NS)]
# ticker
tkf = GU('SemiBold', 34); _m = ImageDraw.Draw(Image.new('L', (1, 1))); GAP = 70  # items separated by drawn red dots (fonts lack ●)
tkw = int(sum(_m.textlength(t, font=tkf) + GAP for t in J['ticker'])) + 1
ts = Image.new('RGBA', (tkw * 2 + W, TH), (255, 255, 255, 250)); td = ImageDraw.Draw(ts)
for o in (0, tkw, 2 * tkw):
    x = o
    for t in J['ticker']:
        td.text((x, 9), t, font=tkf, fill=INK); x += _m.textlength(t, font=tkf)
        td.ellipse((x + GAP / 2 - 7, TH / 2 - 7, x + GAP / 2 + 7, TH / 2 + 7), fill=RED); x += GAP
TS = np.asarray(ts, np.float32)
lab = Image.new('RGBA', (250, TH), INK + (255,)); ld = ImageDraw.Draw(lab); ld.text((22, 9), 'અપડેટ', font=GU('Bold', 34), fill=WHITE)
ld.polygon([(218, 0), (250, TH // 2), (218, TH)], fill=RED); LAB = np.asarray(lab, np.float32)
# captions
cf = GU('Bold', 54)
def chunks_for(sent):
    words = sent['text'].split(); n = len(words); per = 4 if n > 6 else n
    groups = [' '.join(words[k:k + per]) for k in range(0, n, per)]
    tot = sum(len(g) for g in groups); t = sent['t']; out = []
    for g in groups:
        dd = sent['d'] * len(g) / tot; out.append((OFF + t, OFF + t + dd, g)); t += dd
    return out
CH = [c for seg in TL for s in seg['sentences'] for c in chunks_for(s)]
_cc = {}
def caption(text):
    from gujarati_text import decode_news_text
    text = decode_news_text(text)
    if text in _cc: return _cc[text]
    im = Image.new('RGBA', (PW - 40, 170), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    words = text.split(); lines = []; cur = ''
    for w_ in words:
        t_ = (cur + ' ' + w_).strip()
        if d.textlength(t_, font=cf) <= (PW - 360 if V3 else PW - 100): cur = t_   # v3: keep clear of the logo badge
        else: lines.append(cur); cur = w_
    lines.append(cur)
    for j, l in enumerate(lines[:2]):
        lw = d.textlength(l, font=cf); d.text(((PW - 40 - lw) / 2, 6 + j * 76), l, font=cf, fill=WHITE, stroke_width=5, stroke_fill=(0, 0, 0, 235))
    _cc[text] = (np.asarray(im, np.float32), min(2, len(lines))); return _cc[text]

def over(dst, src, x, y, alpha=1.0):
    h, w = src.shape[:2]; x0, y0 = max(0, x), max(0, y); x1, y1 = min(dst.shape[1], x + w), min(dst.shape[0], y + h)
    if x1 <= x0 or y1 <= y0: return
    s = src[y0 - y:y1 - y, x0 - x:x1 - x]; a = s[..., 3:4] / 255 * alpha
    dst[y0:y1, x0:x1] = dst[y0:y1, x0:x1] * (1 - a) + s[..., :3] * a

# ---------------- bumper ----------------
def bumper(i):
    tb = i / FPS; im = Image.new('RGB', (W, H), NAVY); d = ImageDraw.Draw(im)
    e = lambda a, b: min(1, max(0, (tb - a) / (b - a)))
    ease = lambda x: 1 - (1 - x) ** 3
    for k in range(-H, W + H, 90):   # moving diagonal texture
        o = int(tb * 120) % 90; d.line([(k + o, H), (k + o + H, 0)], fill=(16, 26, 56), width=22)
    # red slabs sweep in
    p = ease(e(0.0, 0.55)); d.polygon([(-200 + (W + 400) * p - 900, 700), (-200 + (W + 400) * p, 700), (-200 + (W + 400) * p - 140, 1220), (-200 + (W + 400) * p - 1040, 1220)], fill=RED)
    p2 = ease(e(0.15, 0.7)); x = W + 200 - (W + 400) * p2; d.polygon([(x, 1230), (x + 1100, 1230), (x + 1060, 1290), (x - 40, 1290)], fill=WHITE)
    # logo tile scale-in
    s = ease(e(0.45, 0.95)); T = int(170 * s)
    if T > 4:
        cx, cy = W // 2, 470; d.rounded_rectangle((cx - T // 2, cy - T // 2, cx + T // 2, cy + T // 2), int(T * 0.24), fill=RED, outline=WHITE, width=max(1, int(6 * s)))
        k = T / 170; pts = [(-45, -22), (-5, -22), (40, -55), (40, 55), (-5, 22), (-45, 22)]
        d.polygon([(cx + px * k, cy + py * k) for px, py in pts], fill=WHITE)
    # wordmark
    a = ease(e(0.75, 1.25)); f = LAT(96); t1 = 'AT THIS TIME'; tw = d.textlength(t1, font=f)
    d.text(((W - tw) / 2 + (1 - a) * 80, 600), t1, font=f, fill=WHITE)
    f2 = LAT(34, 'Bold'); t2 = 'K  A  L  A  V  A  D'; tw2 = d.textlength(t2, font=f2)
    if a > 0: d.text(((W - tw2) / 2, 722), t2, font=f2, fill=(255, 210, 210))
    # title on red slab
    b = ease(e(1.05, 1.6)); t3 = J.get('title') or 'કાલાવડના મુખ્ય સમાચાર'
    lines3 = [ln for ln in t3.split('\n') if ln.strip()] or [t3]
    f3 = GU('Bold', 78 if len(lines3) > 1 else 92)
    while max(d.textlength(ln, font=f3) for ln in lines3) > W - 120 and f3.size > 36: f3 = GU('Bold', f3.size - 2)
    if b > 0:
        y3 = 820 + (1 - b) * 60
        for ln in lines3:
            tw3 = d.textlength(ln, font=f3)
            d.text(((W - tw3) / 2, y3), ln, font=f3, fill=WHITE)
            y3 += f3.size * 1.18
    c = ease(e(1.4, 1.9)); f4 = GU('SemiBold', 44); t4 = J['date_gu']; tw4 = d.textlength(t4, font=f4)
    if c > 0: d.text(((W - tw4) / 2, 1110), t4, font=f4, fill=(255, 255, 255))
    arr = np.asarray(im, np.float32)
    # light sweep
    sx = int((tb - 1.6) / 0.8 * (W + 600)) - 300
    if 0 < tb - 1.6 < 0.8:
        xs = np.arange(W)[None, :]; glow = np.exp(-((xs - sx) / 90.0) ** 2)[..., None] * 70
        arr = np.clip(arr + glow, 0, 255)
    # exit wipe (red band)
    w_ = e(BUMP - 0.45, BUMP)
    if w_ > 0:
        x = int(-W * 1.4 + w_ * W * 2.8); pts = np.array([[x, 0], [x + 700, 0], [x + 300, H], [x - 400, H]], np.int32)
        cv2.fillPoly(arr, [pts], RED)
    return arr

# ---------------- segment lookup ----------------
SEG = [(OFF + s['start'], OFF + s['start'] + s['dur'], s['name']) for s in TL]
story_starts = [OFF + s['start'] for s in TL if s['name'].startswith('s')]
def window_state(tsec):
    """which window content: ('card_g'|'card_o'|k) and progress."""
    names = [s['name'] for s in TL]
    cur = None
    for j, s in enumerate(TL):
        st = OFF + s['start'] - (0.25 if j else 0)
        if tsec >= st: cur = j
    if cur is None: cur = 0
    s = TL[cur]; nm = s['name']
    end = OFF + (TL[cur + 1]['start'] if cur + 1 < len(TL) else s['start'] + s['dur'] + 1.2)
    u = (tsec - (OFF + s['start'] - 0.25)) / max(0.1, end - (OFF + s['start'] - 0.25))
    if nm == 'greet': return 'g', u, None
    if nm == 'outro': return 'o', u, None
    return int(nm[1:]) - 1, u, OFF + s['start']


# ================= v3 "crimson poster" style =================
_M = ImageDraw.Draw(Image.new('L', (1, 1)))
BAL = lambda sz: ImageFont.truetype(os.path.join(FONTS, 'BalooBhai2-ExtraBold.ttf'), sz, layout_engine=ImageFont.Layout.RAQM)
YELLOW = (255, 214, 10); CRIM = (184, 17, 26)
# AT THIS TIME MEDIA template (lib/atm-layout.mjs, Dec 2026): grey/red split background, white rounded card, official ATM pill logo, red accent
ATM_GREY = (217, 217, 217); ATM_RED = (223, 9, 9); ATM_ACCENT = (220, 10, 11); ATM_INK = (22, 22, 22); ATM_BORDER = (84, 84, 84)
ATM_LOGO_PATH = os.path.join(HERE, '..', '..', 'public', 'brand', 'atm-logo.png')
_LOGO = Image.open(ATM_LOGO_PATH).convert('RGBA') if os.path.exists(ATM_LOGO_PATH) else None
def atm_logo(h):
    if _LOGO is None: return None
    return _LOGO.resize((max(1, round(_LOGO.width * h / _LOGO.height)), int(h)), Image.LANCZOS)
def paste_logo(im, x, y, h, anchor='lt'):
    lg = atm_logo(h)
    if lg is None: return 0
    if anchor == 'mm': x, y = x - lg.width / 2, y - lg.height / 2
    im.paste(lg, (int(x), int(y)), lg); return lg.width
_FUNC = re.compile(r'^(છે|હતા|હતી|હતો|હતું|અને|માટે|સાથે|થી|ના|ની|નો|નું|માં|પર|એ|કે|તો|પણ|જ|પછી|બાદ|દ્વારા|થયા|થયો|થઈ|કરાયું|કરાઈ|કરાયો|કરાયા)$')
def split_headline(t):
    """kicker + hook from a headline (same rules as lib/headline.ts); used when the job carries no AI kicker/hook."""
    t = re.sub(r'\s+', ' ', t or '').strip(); words = t.split()
    if len(words) <= 3 or len(t) <= 22: return '', t
    best, bs = -1, 1e9
    for n in range(2, min(4, len(words) - 1) + 1):
        hk = ' '.join(words[-n:])
        if _FUNC.match(words[-n]) or len(hk) > 34: continue
        sc = abs(len(hk) - 18) + (8 if re.search(r'[0-9૦-૯]', words[-n - 1] if len(words) > n else '') else 0)
        if sc < bs: bs, best = sc, n
    if best < 0: best = min(3, len(words) - 1)
    return ' '.join(words[:-best]), ' '.join(words[-best:])
def _w100(t): return _M.textlength(t, font=BAL(100))
def _wrap(text, n):
    words = text.split(); sp = max(18, _w100('અ અ') - _w100('અઅ'))
    if n <= 1 or len(words) <= 1: return [' '.join(words)], _w100(' '.join(words))
    wd = [_w100(w_) for w_ in words]; N = len(words); k = min(n, N); pre = [0]
    for x in wd: pre.append(pre[-1] + x)
    seg = lambda a, b: pre[b] - pre[a] + sp * (b - a - 1)
    dp = [[1e18] * (N + 1) for _ in range(k + 1)]; cut = [[0] * (N + 1) for _ in range(k + 1)]; dp[0][0] = 0
    for j in range(1, k + 1):
        for i in range(j, N + 1):
            for m in range(j - 1, i):
                v = max(dp[j - 1][m], seg(m, i))
                if v < dp[j][i]: dp[j][i], cut[j][i] = v, m
    lines = []; i = N
    for j in range(k, 0, -1): m = cut[j][i]; lines.insert(0, ' '.join(words[m:i])); i = m
    return lines, dp[k][N]
def _plan(text, maxsize, min1, min2, maxlines, maxw):
    from gujarati_text import decode_news_text
    text = decode_news_text(text)
    if not text: return [], 0
    for n in range(1, maxlines + 1):
        lines, w = _wrap(text, n); size = min(maxsize, int(maxw * 100 / (w * 1.015)))
        if len(lines) < n and n > 1: break
        if size >= (min1 if n == 1 else min2 if n == 2 else 0) or n == maxlines: return lines, max(size, 30)
    lines, w = _wrap(text, maxlines); return lines, max(30, int(maxw * 100 / (w * 1.015)))
HY0, HYH, HY1 = 150, 410, 640    # header zone y 150-560; overlay crop rows HY0..HY1 also hold the location tab on the frame edge
def header_layer(kicker, hook, pill='', counter=''):
    """RGBA crop (rows HY0..HY1): yellow kicker (~60px) + white hook (~110px), auto-fitted, shadowed; optional white location tab on the frame edge."""
    maxw = W - 104; kl, ks = _plan(kicker, 60, 50, 38, 2, maxw); hl, hs = _plan(hook, 112, 92, 66, 3, maxw)
    hgt = lambda: len(kl) * ks * 1.22 + (4 if kl and hl else 0) + len(hl) * hs * 1.14
    for _ in range(60):
        if hgt() <= HYH: break
        if hs >= 58 and hs * 1.14 * len(hl) > ks * 1.22 * len(kl): hs -= 3
        elif ks > 34: ks -= 2
        else: hs -= 3
    L = Image.new('RGBA', (W, HY1 - HY0), (0, 0, 0, 0)); sh = Image.new('RGBA', L.size, (0, 0, 0, 0)); d = ImageDraw.Draw(L); ds = ImageDraw.Draw(sh)
    y = (HYH - hgt()) / 2
    for lines, size, col, lh, sa in ((kl, ks, ATM_ACCENT, 1.22, 40), (hl, hs, ATM_INK, 1.14, 40)):
        f = BAL(size)
        for l in lines:
            ds.text((W / 2, y + 4), l, font=f, fill=(0, 0, 0, sa), anchor='ma'); d.text((W / 2, y), l, font=f, fill=col + (255,), anchor='ma'); y += size * lh
        if lines is kl and kl and hl: y += 4
    sh = sh.filter(ImageFilter.GaussianBlur(3)); L = Image.alpha_composite(sh, L)
    if pill:
        d = ImageDraw.Draw(L); pf = GU('Bold', 34); pw = d.textlength(pill, font=pf); x0, y0 = PX + 28, PY - 5 - 28 - HY0
        d.rounded_rectangle((x0, y0, x0 + pw + 66, y0 + 56), 28, fill=ATM_ACCENT); d.ellipse((x0 + 20, y0 + 20, x0 + 36, y0 + 36), fill=WHITE)
        d.text((x0 + 48, y0 + 5), pill, font=pf, fill=WHITE)
    if counter:   # segment number chip on the frame edge, right of the location tab
        d = ImageDraw.Draw(L); cf = LAT(32, 'Black'); cw_ = d.textlength(counter, font=cf); x0 = PX + 28 + (d.textlength(pill, font=GU('Bold', 34)) + 66 + 14 if pill else 0); y0 = PY - 5 - 28 - HY0
        d.rounded_rectangle((x0, y0, x0 + cw_ + 40, y0 + 56), 28, fill=ATM_INK); d.text((x0 + 20 + cw_ / 2, y0 + 28), counter, font=cf, fill=WHITE, anchor='mm')
    return np.asarray(L, np.float32)
CARD = (22, 18, 1058, 1572)   # white ATM card (x0, y0, x1, y1); the ad band starts at y=1600
def shards_bg():
    """AT THIS TIME MEDIA reel background (kept the old name): grey/red split + white rounded card + ATM logo + date."""
    split = 880
    cv = np.zeros((H, W, 3), np.float32); cv[:split] = ATM_GREY; cv[split:] = ATM_RED
    clean = cv.copy(); im = Image.fromarray(cv.astype(np.uint8)).convert('RGBA')
    x0, y0, x1, y1 = CARD
    sh = Image.new('RGBA', im.size, (0, 0, 0, 0)); ImageDraw.Draw(sh).rounded_rectangle((x0, y0 + 12, x1, y1 + 12), 40, fill=(0, 0, 0, 70))
    im = Image.alpha_composite(im, sh.filter(ImageFilter.GaussianBlur(16)))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((x0, y0, x1, y1), 40, fill=(253, 253, 253), outline=(235, 235, 235), width=2)
    d.rectangle((52, 176, 57, PY + PH - 30), fill=ATM_ACCENT)            # red accent bar (ATM template)
    lw = paste_logo(im, 80, 56, 62)                                     # official AT THIS TIME MEDIA pill logo
    d = ImageDraw.Draw(im)
    dt = J.get('date_gu', ''); df = GU('SemiBold', 32)
    while d.textlength(dt, font=df) > (x1 - 60) - (80 + lw + 30) and df.size > 22: df = GU('SemiBold', df.size - 2)
    if dt: d.text((x1 - 52, 87), dt, font=df, fill=(11, 11, 11), anchor='rm')
    d.rounded_rectangle((PX - 6, PY - 6, PX + PW + 5, PY + PH + 5), 30, fill=ATM_BORDER)   # dark photo border
    d.rounded_rectangle((PX - 5, PY - 5, PX + PW + 4, PY + PH + 4), 29, fill=WHITE)
    return clean, np.asarray(im.convert('RGB'), np.float32)
def tile(d, cx, cy, T, bw):
    d.rounded_rectangle((cx - T // 2, cy - T // 2, cx + T // 2, cy + T // 2), int(T * .2), fill=RED, outline=WHITE, width=bw)
    k = T / 170
    d.polygon([(cx + px_ * k * .72, cy + py_ * k * .72 - 36 * k) for px_, py_ in [(-45, -22), (-5, -22), (40, -55), (40, 55), (-5, 22), (-45, 22)]], fill=WHITE)
    f = LAT(max(10, int(T * .092)), 'Black'); d.text((cx, cy + 24 * k), 'AT THIS TIME', font=f, fill=WHITE, anchor='mm')
    f = LAT(max(12, int(T * .15)), 'Black'); d.text((cx, cy + 24 * k + f.size * 1.35), 'KALAVAD', font=f, fill=(255, 216, 77), anchor='mm')
if V3:
    BG3C, BG3 = shards_bg()
    TITLE = J.get('title') or 'કાલાવડના મુખ્ય સમાચાર'
    HDR = {'g': header_layer(J['date_gu'], TITLE), 'o': header_layer('વધુ સમાચાર માટે ફોલો કરો', J.get('handle', '@at_this_time_kalavad'))}
    for k_, s_ in enumerate(stories):
        kk, hh = (s_.get('kicker') or '', s_.get('hook') or '') if s_.get('hook') else split_headline(s_['headline'])
        HDR[k_] = header_layer(kk, hh, s_.get('location') if s_.get('tag') == 'કાલાવડ' or s_.get('pill') else '', f'{k_ + 1}/{NS}')
    def card3(title, sub, sub2=''):
        im = Image.new('RGB', (PW, PH), (244, 244, 244)); d = ImageDraw.Draw(im)
        # Place end-screen branding cleanly in the open right column beside the bottom-left anchor so nothing overlaps her
        col_x = 435
        col_w = PW - col_x - 24
        cx = col_x + col_w // 2
        paste_logo(im, cx, 320, 68, 'mm'); d = ImageDraw.Draw(im)
        title_lines = [ln for ln in str(title).split(chr(10)) if ln.strip()] or [title]
        tf = LAT(48, 'Black') if str(title).isascii() else BAL(64)
        while max(d.textlength(ln, font=tf) for ln in title_lines) > col_w - 16 and tf.size > 28:
            tf = LAT(tf.size - 2, 'Black') if str(title).isascii() else BAL(tf.size - 2)
        y_title = 405 - (len(title_lines) - 1) * tf.size * 0.55
        for ln in title_lines:
            d.text((cx, y_title), ln, font=tf, fill=ATM_INK, anchor='ma')
            y_title += tf.size * 1.12
        sf = GU('SemiBold', 34)
        while d.textlength(sub, font=sf) > col_w - 16 and sf.size > 24: sf = GU('SemiBold', sf.size - 2)
        d.text((cx, 480), sub, font=sf, fill=(70, 70, 70), anchor='ma')
        if sub2:
            sf2 = LAT(34, 'Bold')
            while d.textlength(sub2, font=sf2) > col_w - 16 and sf2.size > 22: sf2 = LAT(sf2.size - 2, 'Bold')
            d.text((cx, 536), sub2, font=sf2, fill=ATM_ACCENT, anchor='ma')
        return np.asarray(im, np.float32)
    CARD3_G = card3(TITLE, J['date_gu'], f'{NS} TOP STORIES'); CARD3_O = card3('AT THIS TIME KALAVAD', 'વધુ સમાચાર માટે ફોલો કરો', J.get('handle', '@at_this_time_kalavad'))
    fx = Image.new('RGBA', (PW, PH), (0, 0, 0, 0)); d = ImageDraw.Draw(fx)
    for y_ in range(210): d.line([(0, y_), (PW, y_)], fill=(0, 0, 0, int(120 * (1 - y_ / 210) ** 1.5)))
    for y_ in range(150): d.line([(0, PH - 1 - y_), (PW, PH - 1 - y_)], fill=(0, 0, 0, int(120 * (1 - y_ / 150))))
    # no logo badge inside the photo window: the official AT THIS TIME MEDIA logo sits in the card header (spoken captions stay unobstructed)
    # name strip under the AI reporter (canvas coordinates, sits on the frame's bottom edge)
    ns = Image.new('RGBA', (W, 80), (0, 0, 0, 0)); dn = ImageDraw.Draw(ns); nf = BAL(30); nt = 'AI રિપોર્ટર'; sf = LAT(20, 'Black'); st = 'AT THIS TIME KALAVAD'
    wn = max(dn.textlength(nt, font=nf), dn.textlength(st, font=sf)) + 48
    dn.rounded_rectangle((PX + 14, 4, PX + 14 + wn, 74), 14, fill=RED, outline=WHITE, width=3)
    dn.text((PX + 38, 10), nt, font=nf, fill=WHITE); dn.text((PX + 38, 50), st, font=sf, fill=YELLOW)
    NAME = np.asarray(ns, np.float32)
    if J.get('lift_cards'): NAME = cv2.resize(NAME, (int(NAME.shape[1] * 0.62), int(NAME.shape[0] * 0.62)), interpolation=cv2.INTER_AREA)   # v4: small name strip
    FX3 = np.asarray(fx, np.float32)
    def paste_mat(dst, img, mat, ax, ay):
        h, w = img.shape[:2]; x0, y0 = max(0, ax), max(0, ay); x1, y1 = min(dst.shape[1], ax + w), min(dst.shape[0], ay + h)
        if x1 <= x0 or y1 <= y0: return
        sx, sy = x0 - ax, y0 - ay; m = mat[sy:sy + y1 - y0, sx:sx + x1 - x0]; dst[y0:y1, x0:x1] = dst[y0:y1, x0:x1] * (1 - m) + img[sy:sy + y1 - y0, sx:sx + x1 - x0] * m
    def _bumper_title_font(title):
        # Per-reel headlines can be long: fit every line inside the white card (x 60..W-60) with a margin.
        lines = [ln for ln in str(title).split(chr(10)) if ln.strip()] or [str(title)]
        size = 104 if len(title) < 18 else (72 if len(title) < 32 else 52)
        probe = ImageDraw.Draw(Image.new('L', (8, 8)))
        while size > 26 and max(probe.textlength(ln, font=BAL(size)) for ln in lines) > (W - 120) - 70:
            size -= 2
        return BAL(size)

    def bumper3(i):
        tb = i / FPS; e = lambda a, b: min(1, max(0, (tb - a) / (b - a))); ease = lambda x: 1 - (1 - x) ** 3
        im = Image.new('RGBA', (W, H), ATM_GREY + (255,)); ImageDraw.Draw(im).rectangle((0, 1180, W, H), fill=ATM_RED + (255,))
        cd = Image.new('RGBA', im.size, (0, 0, 0, 0)); ImageDraw.Draw(cd).rounded_rectangle((60, 380, W - 60, 1300), 44, fill=(253, 253, 253, 255))
        im = Image.alpha_composite(im, cd)
        T = int(96 * ease(e(.15, .75)))
        if T > 8: paste_logo(im, W // 2, 600, T, 'mm')
        for (a0, a1, y_, txt, f, col) in ((.7, 1.2, 760, 'AT THIS TIME KALAVAD', LAT(64), ATM_ACCENT),
                                          (1.1, 1.7, 900, TITLE, _bumper_title_font(TITLE), ATM_INK), (1.5, 2.1, 1100, J['date_gu'], GU('SemiBold', 46), (70, 70, 70))):
            a = ease(e(a0, a1))
            if a > 0:
                lay = Image.new('RGBA', im.size, (0, 0, 0, 0)); dl2 = ImageDraw.Draw(lay)
                tl_ = [ln for ln in str(txt).split(chr(10)) if ln.strip()] or [txt]
                yy_ = y_ + (1 - a) * 40 - (len(tl_) - 1) * f.size * 0.6
                for ln_ in tl_:
                    dl2.text((W / 2, yy_), ln_, font=f, fill=col + (int(255 * a),), anchor='ma'); yy_ += f.size * 1.2
                im = Image.alpha_composite(im, lay)
        a = ease(e(1.9, 2.4))
        if a > 0:
            lay = Image.new('RGBA', im.size, (0, 0, 0, 0)); dl_ = ImageDraw.Draw(lay); ct = f'{NS} મુખ્ય સમાચાર'; cf_ = BAL(56); cw_ = dl_.textlength(ct, font=cf_)
            x0 = (W - cw_) / 2 - 40 + (1 - a) * 300; dl_.rounded_rectangle((x0, 1200, x0 + cw_ + 80, 1290), 45, fill=ATM_RED + (int(255 * a),), outline=(255, 255, 255, int(255 * a)), width=3)
            dl_.text((x0 + 40 + cw_ / 2, 1245), ct, font=cf_, fill=(255, 255, 255, int(255 * a)), anchor='mm'); im = Image.alpha_composite(im, lay)
        arr = np.asarray(im.convert('RGB'), np.float32)
        q = tb / 0.6
        if q < 1:   # opening band sweep (red / grey / white)
            for c_, dl in ((ATM_RED, 0), (ATM_GREY, .15), ((255, 255, 255), .3)):
                qq = min(1, max(0, (q - dl) / .7)); x = int(-400 + qq * (W + 1400)); w2 = int(500 * (1 - qq))
                if w2 > 2: cv2.fillPoly(arr, [np.array([[x - w2, 0], [x, 0], [x - 300, H], [x - 300 - w2, H]], np.int32)], c_)
        return arr
    # ================= broadcast layer (shots, wipe, lower third, ticker, rundown) =================
    BLUE = (18, 62, 168); DBLUE = (10, 28, 86)
    SHOT = float(J.get('shot_sec', 4.0)); SWITCH = float(J.get('switch_lead', 0.35)); WIPE = float(J.get('wipe_sec', 0.7))
    _mc = cv2.VideoCapture(A['matte_video']) if LIVE else None
    _ok, _m0 = _mc.read() if LIVE else (False, None)
    _a = (_m0[..., 0] > 128) if _ok else (MATTE > 0.5)
    _xs = np.where(_a.any(0))[0]; _ys = np.where(_a.any(1))[0]
    AR_W = int(AX + (_xs.max() if len(_xs) else AW * 0.6) * SC - PX + 16)   # anchor's right edge, window coords: overlays start here
    AT_W = int(FB - ah + (_ys.min() if len(_ys) else 0) * SC - PY)           # anchor's head top, window coords
    AR_W = max(200, min(AR_W, PW // 2)); AT_W = max(300, AT_W)
    def window_state2(tsec):
        cur = 0
        for j, s in enumerate(TL):
            if tsec >= OFF + s['start'] - (SWITCH if j else 99): cur = j
        s = TL[cur]; vs = OFF + s['start'] - (SWITCH if cur else 0) if cur else 0.0
        end = OFF + TL[cur + 1]['start'] - SWITCH if cur + 1 < len(TL) else total
        st = 'g' if s['name'] == 'greet' else 'o' if s['name'] == 'outro' else int(s['name'][1:]) - 1
        return st, tsec - vs, max(0.1, end - vs)
    _BL = {}
    def _fill(im, key):
        if key not in _BL:
            ih, iw = im.shape[:2]; s = max(PW / iw, PH / ih); c = cv2.resize(im, (int(iw * s) + 1, int(ih * s) + 1))
            y0 = (c.shape[0] - PH) // 2; x0 = (c.shape[1] - PW) // 2; c = c[y0:y0 + PH, x0:x0 + PW]
            _BL[key] = cv2.resize(cv2.GaussianBlur(cv2.resize(c, (PW // 8, PH // 8)), (0, 0), 4), (PW, PH)) * 0.5
        return _BL[key]
    MODES = ['push', 'pan_r', 'fit', 'detail', 'pan_l', 'pull']
    XFD = float(J.get('shot_xfade', 0.4))   # cross-dissolve between shots inside a story (smooth style)

    from expanded_layout import ExpandedLayout
    _anchor_area = np.zeros((H, W), np.float32)
    _am = cv2.resize((_a.astype(np.uint8) * 255), (aw, ah), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255
    _ax = max(PX, AX); _ay = FB - ah
    _yy0, _yy1 = max(0, _ay), min(FB, _ay + ah)
    _xx0, _xx1 = max(0, _ax), min(W, _ax + aw)
    _anchor_area[_yy0:_yy1, _xx0:_xx1] = _am[_yy0 - _ay:_yy1 - _ay, _xx0 - _ax:_xx1 - _ax]
    _anchor_area = cv2.dilate(_anchor_area, np.ones((15, 15), np.uint8))
    _aright = min(W - 200, _ax + int(_xs.max() * SC) if len(_xs) else 500)

    def _uses_multi(k):
        if not isinstance(k, int): return False
        if len(PH_ALL[k]) >= 2 and PH_KIND[k] == 'real': return True
        return bool(J.get('expand_single', False)) and len(PH_ALL[k]) == 1

    _has_caps = []
    for _k in range(NS):
        _seg = next((q for q in TL if q['name'] == f's{_k + 1}'), None)
        _has_caps.append(bool(_seg and any(c.get('text') for c in _seg.get('sentences', []))))

    class _LazyExpanded:
        obj = None
        def get(self):
            if self.obj is None:
                self.obj = ExpandedLayout(stories, PH_ALL, J, ATM_LOGO_PATH, FB, _anchor_area, _aright, _has_caps,
                    [[x for x in J['ticker'] if x != stories[k]['headline']] or [J.get('handle', '@at_this_time_kalavad')] for k in range(NS)])
            for _k2, _seg2 in enumerate(range(NS)):
                _q = next((q for q in TL if q['name'] == f's{_k2 + 1}'), None)
                if _q:
                    self.obj.caption_chunks[_k2] = [c for sent in _q.get('sentences', []) for c in chunks_for(sent)]
            return self.obj
    _EXPAND = _LazyExpanded()

    def shot_frame(k, tl, L):
        cur = _shot_one(k, tl, L)
        if not SMOOTH: return cur
        n = max(1, int(round(L / SHOT))); d = L / n; idx = min(n - 1, max(0, int(tl / d)))
        if idx >= n - 1: return cur
        tb = (idx + 1) * d; a0 = tb - XFD / 2
        if tl < a0 or tl >= tb + XFD / 2: return cur
        p = _smoother((tl - a0) / XFD)
        return cur * (1 - p) + _shot_one(k, tl, L, force=idx + 1) * p
    def _shot_one(k, tl, L, force=None):
        n = max(1, int(round(L / SHOT))); d = L / n; idx = min(n - 1, max(0, int(tl / d))); u = min(1, max(0, (tl - idx * d) / d))
        if force is not None: idx = min(n - 1, force); u = min(1.25, max(-0.25, (tl - idx * d) / d))
        ims = PH_ALL[k]; j = idx % len(ims); im = ims[j]; mode = MODES[(idx + 2 * k) % len(MODES)]
        if len(ims) >= 2 and PH_KIND[k] == 'real':
            return np.full((PH, PW, 3), (244, 244, 244), np.float32)
        if len(ims) == 1 and mode == 'fit' and idx == 0: mode = 'push'
        ih, iw = im.shape[:2]; e = u * 0.85 + 0.15 * (0.5 - 0.5 * math.cos(math.pi * u))
        if SMOOTH: e = 0.35 * max(0.0, u) + 0.65 * _smoother(u)   # eased start/stop of every push, pan and pull
        if mode == 'fit':
            s = min(PW / iw, PH / ih) * (1.0 + 0.06 * e); x0 = (PW - iw * s) / 2; y0 = (PH - ih * s) / 2
            M = np.array([[s, 0, x0], [0, s, y0]], np.float32)
            fg = cv2.warpAffine(im, M, (PW, PH), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
            mk = cv2.warpAffine(np.ones((ih, iw), np.float32), M, (PW, PH))[..., None]
            return fg * mk + _fill(im, (k, j)) * (1 - mk)
        z, fx, fy = {'push': (1.02 + 0.14 * e, .5, .45), 'pull': (1.24 - 0.18 * e, .5, .5), 'pan_r': (1.22, .12 + .76 * e, .45),
                     'pan_l': (1.22, .88 - .76 * e, .45), 'detail': (1.22 + 0.08 * e, .5, .28)}[mode]
        base = max(PW / iw, PH / ih); s = base * z; cw, ch = PW / s, PH / s; x0 = (iw - cw) * fx; y0 = (ih - ch) * fy
        M = np.array([[s, 0, -x0 * s], [0, s, -y0 * s]], np.float32)
        return cv2.warpAffine(im, M, (PW, PH), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    _ti = Image.new('RGBA', (520, 110), (0, 0, 0, 0)); ImageDraw.Draw(_ti).rounded_rectangle((0, 0, 519, 109), 26, fill=(255, 255, 255, 245)); paste_logo(_ti, 260, 55, 74, 'mm'); WTILE = np.asarray(_ti, np.float32)
    def wipe(wl, q):   # broadcast wipe: yellow / red / blue / white slanted bands sweep across, logo flash at the cover point
        sl = 260
        for c_, dl in ((ATM_GREY, 0.0), (ATM_RED, 0.08), (ATM_INK, 0.16), (WHITE, 0.24)):
            qq = min(1, max(0, (q - dl) / 0.76)); qe = qq * qq * (3 - 2 * qq)
            lead = -sl + qe * (PW + 2 * sl + 900); trail = lead - 900 * min(1, 2.2 * min(qe, 1 - qe) + 0.15) if qe < 1 else PW + sl
            trail = lead - (900 if 0.05 < qe < 0.6 else 900 * max(0.0, (1 - qe) / 0.4) if qe >= 0.6 else 900 * qe / 0.05)
            pts = np.array([[trail + sl, 0], [lead + sl, 0], [lead, PH], [trail, PH]], np.int32)
            m = np.zeros((PH, PW), np.uint8); cv2.fillPoly(m, [pts], 1); wl[m > 0] = c_
        if 0.38 < q < 0.68:
            a = min(1, (q - 0.38) / 0.08, (0.68 - q) / 0.08); over(wl, WTILE, PW // 2 - 260, PH // 2 - 55 - 60, a)
    def lower_third(k):
        s = stories[k]; w_ = PW - AR_W - 16; im = Image.new('RGBA', (w_, 168), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        hf = 40; text = s['headline']
        while True:
            f = GU('Bold', hf); words = text.split(); lines = ['']
            for x in words:
                tt = (lines[-1] + ' ' + x).strip()
                if d.textlength(tt, font=f) <= w_ - 44: lines[-1] = tt
                else: lines.append(x)
            if len(lines) <= 2 or hf <= 28: break
            hf -= 2
        lines = lines[:2]; bh = 22 + len(lines) * int(hf * 1.32)
        d.rounded_rectangle((0, 0, w_, bh), 12, fill=(255, 255, 255, 242)); d.rectangle((0, 0, 10, bh), fill=ATM_ACCENT)
        for j, l in enumerate(lines): d.text((26, 6 + j * int(hf * 1.32)), l, font=f, fill=ATM_INK)
        sub = ' · '.join(x for x in (s.get('location'), s.get('date_gu')) if x)
        sf = GU('Bold', 28); sw = d.textlength(sub, font=sf) + 44
        d.rounded_rectangle((0, bh + 4, min(w_, sw), bh + 46), 20, fill=ATM_ACCENT + (255,)); d.text((22, bh + 5), sub, font=sf, fill=WHITE)
        return np.asarray(im, np.float32)[:bh + 44]
    LT = [lower_third(k) for k in range(NS)]
    TKH = 56; TKF = GU('SemiBold', 32); _lab = 'તાજા સમાચાર'
    def ticker_strip(items):
        items = [x for x in items if x] + [J.get('handle', '@at_this_time_kalavad')]
        wds = [_M.textlength(x, font=TKF) + 70 for x in items]; tw = int(sum(wds)) + 1
        im = Image.new('RGBA', (tw * 2 + PW, TKH), (255, 255, 255, 250)); d = ImageDraw.Draw(im)
        for o in range(0, tw * 2 + PW, tw):
            x = o
            for t_, w2 in zip(items, wds):
                d.text((x, 8), t_, font=TKF, fill=INK); d.ellipse((x + w2 - 42, TKH / 2 - 7, x + w2 - 28, TKH / 2 + 7), fill=RED); x += w2
        return np.asarray(im, np.float32), tw
    TK = {k: ticker_strip([x for x in J['ticker'] if x != stories[k]['headline']] or J['ticker']) for k in range(NS)}
    TK['g'] = TK['o'] = ticker_strip(J['ticker'])
    _lb = Image.new('RGBA', (AR_W + 220, TKH), ATM_INK + (255,)); _d = ImageDraw.Draw(_lb); _lf = GU('Bold', 30)
    _d.polygon([(AR_W, 0), (AR_W + 200, 0), (AR_W + 220, TKH // 2), (AR_W + 200, TKH), (AR_W, TKH)], fill=ATM_RED); _d.text((AR_W + 14, 7), _lab, font=_lf, fill=WHITE)
    TLAB = np.asarray(_lb, np.float32)
    def ticker(wl, key, tsec):
        strip, tw = TK[key]; off = int(max(0, tsec - BUMP) * 110) % tw; x0 = AR_W + 220
        over(wl, strip[:, off:off + PW - x0], x0, PH - TKH); over(wl, TLAB, 0, PH - TKH)
    def _row(n, text, w_):
        im = Image.new('RGBA', (w_, 112), (0, 0, 0, 0)); d = ImageDraw.Draw(im); f = GU('Bold', 34)
        words = text.split(); lines = ['']
        for x in words:
            tt = (lines[-1] + ' ' + x).strip()
            if d.textlength(tt, font=f) <= w_ - 110: lines[-1] = tt
            else: lines.append(x)
        d.rounded_rectangle((0, 0, w_, 100), 14, fill=(255, 255, 255, 240), outline=(225, 225, 225, 255), width=2); d.rounded_rectangle((0, 0, 76, 100), 14, fill=ATM_ACCENT)
        d.text((38, 50), str(n), font=LAT(48, 'Black'), fill=WHITE, anchor='mm')
        for j, l in enumerate(lines[:2]): d.text((94, 6 + j * 44 + (22 if len(lines) == 1 else 0)), l, font=f, fill=ATM_INK)
        return np.asarray(im, np.float32)
    RUNDOWN = []
    for k_, s_ in enumerate(stories):
        kk, hh = (s_.get('kicker') or '', s_.get('hook') or '') if s_.get('hook') else split_headline(s_['headline'])
        RUNDOWN.append(_row(k_ + 1, (kk + ' ' + hh).strip(), PW - AR_W - 30))
    RBASE = np.full((PH, PW, 3), (244, 244, 244), np.float32)   # light ATM card inside the photo window
    _cb = Image.new('RGBA', (AR_W, 300), (0, 0, 0, 0)); _d = ImageDraw.Draw(_cb)
    _d.ellipse((AR_W // 2 - 70, 0, AR_W // 2 + 70, 140), fill=ATM_ACCENT); _d.text((AR_W // 2, 70), str(NS), font=LAT(92, 'Black'), fill=WHITE, anchor='mm')
    _d.text((AR_W // 2, 158), 'મુખ્ય', font=BAL(42), fill=ATM_INK, anchor='ma'); _d.text((AR_W // 2, 214), 'સમાચાર', font=BAL(38), fill=ATM_ACCENT, anchor='ma')
    COUNT = np.asarray(_cb, np.float32)
    def rundown(tl):   # greeting: headline rundown, rows slide in one by one
        wl = RBASE.copy(); ease = lambda x: 1 - (1 - min(1, max(0, x))) ** 3
        a = ease((tl - 0.1) / 0.4); over(wl, COUNT, 0, 170 + int((1 - a) * 60), a)
        rh = min(118, (PH - TKH - 40 - 200) // max(1, NS))
        for j, r_ in enumerate(RUNDOWN):
            p = ease((tl - 0.4 - 0.45 * j) / 0.4)
            if p > 0: over(wl, r_[:min(r_.shape[0], rh)], AR_W + 14 + int((1 - p) * (PW - AR_W)), 200 + j * rh, p)
        return wl
    def outro_card(tl):
        p = 1 - (1 - min(1, max(0, tl / 0.5))) ** 3; wl = RBASE * (1 - p) + CARD3_O * p
        if p < 1: wl = np.roll(wl, int((1 - p) * 60), axis=0)
        return wl

    _HS = [None, None, -9.0]   # header state, previous state, change time
    def frame_v3(i, tsec):
        if tsec < BUMP - 0.45: return bumper3(i)
        fr = BG3.copy(); state, tl, L = window_state2(tsec)
        wl = rundown(tl) if state == 'g' else outro_card(tl) if state == 'o' else shot_frame(state, tl, L) * SCRIM
        a = FX3[..., 3:4] / 255; wl = wl * (1 - a) + FX3[..., :3] * a
        if isinstance(state, int):   # slide-in lower third (headline block + place/date sub-line), right of the anchor
            lt = LT[state]; pin = min(1, max(0, (tl - 0.55) / 0.4)); pout = min(1, max(0, (tl - (L - 0.8)) / 0.35))
            p = (1 - (1 - pin) ** 3) * (1 - pout ** 2)
            if SMOOTH: p = _smoother(pin) * (1 - _smoother(pout))
            if p > 0: over(wl, lt, AR_W + 8 + int((1 - p) * (PW - AR_W)), PH - TKH - 10 - lt.shape[0])
        ticker(wl, state, tsec)
        for ss in story_starts + [OFF + TL[-1]['start']]:   # broadcast wipe at every story break (sting plays here)
            q = (tsec - (ss - WIPE)) / WIPE
            if 0 <= q <= 1: wipe(wl, q)
        for a_, b_, tx in CH:
            if a_ <= tsec < b_:
                ci, nl = caption(tx)
                if SMOOTH:   # short eased fade + rise in, fade out (no hard pop between caption chunks)
                    fin = _smoother((tsec - a_) / 0.16); fout = _smoother((b_ - tsec) / 0.10)
                    over(wl, ci, 20, 22 + int(round((1 - fin) * 10)), min(fin, fout))
                else: over(wl, ci, 20, 22)
                break
        iv = int((tsec - OFF) * FPS); src = blink(anchor_src(max(0, iv)).copy(), blink_amt(tsec)); img, mat = head_motion(src, _AMIX[0] if (SMOOTH and LIVE and _AMIX[0] is not None) else MATTE, tsec, iv)
        # Reference-style hard-cut framing jumps on beat boundaries (medium -> closer jump cut -> wider -> slow zoom-in)
        _mode = 0
        _fz = 1.00
        if os.environ.get('REF_FRAMING', '0') == '1':
            _beat_idx = 0
            for _bi, (_ca, _cb, _) in enumerate(CH):
                if tsec >= _ca: _beat_idx = _bi // 2
            _mode = _beat_idx % 4
            if _mode == 1:
                _fz = 1.07   # closer jump-cut framing (hard cut, keeps full laptop unclipped)
            elif _mode == 2:
                _fz = 0.96   # slightly wider framing (hard cut)
            elif _mode == 3:
                _fz = 1.00 + 0.05 * min(1.0, max(0.0, tl / max(L, 0.1)))   # slow digital zoom-in
            else:
                _fz = 1.00   # medium chest-up framing
            # Only internally crop inside a boxed studio frame; for a free cut-out, scale via br so the laptop edge is never sliced off
            if BOXED and abs(_fz - 1.0) > 0.002 and _fz > 1.0:
                _ih, _iw = img.shape[:2]
                _cw, _ch = int(_iw / _fz), int(_ih / _fz)
                _cx = max(0, min(_iw - _cw, int(A['face_x'] - _cw / 2)))
                _cy = max(0, min(_ih - _ch, int(max(0, A['head_top'] - 25))))
                img = cv2.resize(img[_cy:_cy + _ch, _cx:_cx + _cw], (_iw, _ih), interpolation=cv2.INTER_LINEAR)
                mat = cv2.resize(mat[_cy:_cy + _ch, _cx:_cx + _cw], (_iw, _ih), interpolation=cv2.INTER_LINEAR)
        br = (1.0 if (BOXED or os.environ.get('REF_FRAMING', '0') != '1') else _fz)
        aw2, ah2 = int(aw * br), int(ah * br)
        img = cv2.resize(img, (aw2, ah2), interpolation=cv2.INTER_AREA); mat = cv2.resize(mat, (aw2, ah2))[..., None]
        fr[PY:PY + PH, PX:PX + PW] = fr[PY:PY + PH, PX:PX + PW] * (1 - RMASK) + wl * RMASK
        multi_on = _uses_multi(state)
        expanded = None
        if multi_on:
            _el = _EXPAND.get()
            expanded = _el.get(state)
            fr = expanded['frame'].copy()
            _el.draw_ticker(fr, state, tsec - BUMP)
            if expanded['cap_y'] is not None:
                for a_, b_, tx in CH:
                    if a_ <= tsec < b_:
                        over(fr, _el.caption(tx, state), 60, expanded['cap_y'])
                        break
        if BOXED:   # studio window: drop shadow, white rim, the desk shot itself
            sh_ = cv2.GaussianBlur(mat[..., 0], (0, 0), 12)[..., None] * 0.55
            paste_mat(fr[:FB], np.zeros_like(img), sh_, AX + 8, AY + 10)
            rim = np.full_like(img, 255.0); rm = cv2.resize(mat[..., 0], (aw2 + 8, ah2 + 8))[..., None]
            paste_mat(fr[:FB], cv2.resize(rim, (aw2 + 8, ah2 + 8)), rm, AX - 4, AY - 4)
            paste_mat(fr[:FB], img, mat, AX, AY)
        else:
            ax_paste = max(PX, AX) if aw2 == aw else max(PX, AX - (aw2 - aw) // 2)
            sh_ = cv2.GaussianBlur(mat[..., 0], (0, 0), 9)[..., None] * 0.45   # soft shadow so the cut-out sits on the photo
            paste_mat(fr[:FB], np.zeros_like(img), sh_, ax_paste + 10, FB - ah2 + 6)
            paste_mat(fr[:FB], img, mat, ax_paste, FB - ah2)   # clipped at the frame bottom: nothing in the IG UI zone
        pass   # no 'AI reporter' name strip on any reporter (ATM branding only)
        if isinstance(state, int) and PH_KIND[state] == 'ai':
            _lab = Image.new('RGBA', (190, 52), (0, 0, 0, 0)); _ld = ImageDraw.Draw(_lab)
            _ld.rounded_rectangle((0, 0, 189, 51), 14, fill=(10, 13, 20, 220))
            from text_fallback import draw_text as _draw_ai
            _draw_ai(_ld, (95, 26), 'AI તસવીર', 30, (255, 255, 255, 255), anchor='mm')
            over(fr, np.asarray(_lab, np.float32), PX + PW - 210, PY + 18)
        if multi_on:
            hs = _HS
            if hs[0] != state: hs[1], hs[0], hs[2] = hs[0], state, tsec
        else:
            if SMOOTH:
                hs = _HS
                if hs[0] != state: hs[1], hs[0], hs[2] = hs[0], state, tsec
                hp = _smoother((tsec - hs[2]) / 0.35)
                if hs[1] is not None and hp < 1:
                    over(fr, HDR[hs[1]], 0, HY0 - int(round(hp * 14)), 1 - hp); over(fr, HDR[state], 0, HY0 + int(round((1 - hp) * 18)), hp)
                else: over(fr, HDR[state], 0, HY0)
            else: over(fr, HDR[state], 0, HY0)
        if tsec < BUMP: w_ = (tsec - (BUMP - 0.45)) / 0.45; fr = bumper3(i) * (1 - w_) + fr * w_
        return fr

# ---------------- render ----------------
proc = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                         '-i', J['audio'], '-map', '0:v', '-map', '1:a', '-shortest', '-c:v', 'libx264', '-preset', os.environ.get('REEL_X264_PRESET', 'veryfast'), '-crf', '19',
                         '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '192k', J['out']], stdin=subprocess.PIPE)
stills = {int(t * FPS) for t in J.get('stills', [])}
# Footer overlay hook (Ads module): job['footer'] = {'image': png/jpg path, 'y': top y (default: anchored to the canvas bottom),
# 'from': first second it shows (default 0)}. The band is scaled to the full 1080 px width; transparent PNGs keep their alpha.
FOOT = None; FOOT_Y = 0; FOOT_FROM = 0.0
if J.get('footer') and os.path.exists(J['footer'].get('image', '')):
    fi = Image.open(J['footer']['image']).convert('RGBA'); fh = max(1, round(fi.height * W / fi.width))
    FOOT = np.asarray(fi.resize((W, fh), Image.LANCZOS), np.float32)
    FOOT_Y = int(J['footer'].get('y', H - fh)); FOOT_FROM = float(J['footer'].get('from', 0))
    print('footer band', fi.size, '->', (W, fh), 'at y', FOOT_Y)
t0 = time.time()
for i in range(N):
    tsec = i / FPS
    if V3:
        out = frame_v3(i, tsec)
    elif tsec < BUMP - 0.45:
        out = bumper(i)
    else:
        fr = BG.copy()
        state, u, sstart = window_state(tsec)
        if state == 'g': win = CARD_G
        elif state == 'o': win = CARD_O
        else: win = ken_burns(state, u) * SCRIM
        fr[PY:PY + PH, PX:PX + PW] = fr[PY:PY + PH, PX:PX + PW] * (1 - RMASK) + win * RMASK
        # transition wipe across window around each story start
        for ss in story_starts + [OFF + TL[-1]['start']]:
            q = (tsec - (ss - 0.45)) / 0.5
            if 0 <= q <= 1:
                x = int(PX - 500 + q * (PW + 900)); pts = np.array([[x, PY], [x + 260, PY], [x + 60, PY + PH], [x - 200, PY + PH]], np.int32)
                m = np.zeros((H, W), np.uint8); cv2.fillPoly(m, [pts], 1); m[:PY] = 0; m[PY + PH:] = 0
                fr[m > 0] = RED
                pts2 = pts + np.array([[-60, 0]] * 4, np.int32); m2 = np.zeros((H, W), np.uint8); cv2.fillPoly(m2, [pts2], 1); m2[:PY] = 0; m2[PY + PH:] = 0
                fr[(m2 > 0) & (m == 0)] = WHITE
        # captions
        for a_, b_, tx in CH:
            if a_ <= tsec < b_:
                ci, nl = caption(tx); over(fr, ci, PX + 20, PY + PH - 26 - (nl * 76 + 14)); break
        # anchor
        iv = int((tsec - OFF) * FPS)
        src = anchor_src(max(0, iv))
        src = blink(src.copy(), blink_amt(tsec))
        img, mat = head_motion(src, MATTE, tsec, iv)
        br = 1 + 0.004 * math.sin(tsec * 2 * math.pi / 4.2)
        aw2, ah2 = int(aw * br), int(ah * br)
        img = cv2.resize(img, (aw2, ah2), interpolation=cv2.INTER_AREA); mat = cv2.resize(mat, (aw2, ah2))[..., None]
        ax, ay = AX - (aw2 - aw) // 2, H - ah2
        x0, x1 = max(0, ax), min(W, ax + aw2); sx = x0 - ax
        fr[ay:ay + ah2, x0:x1] = fr[ay:ay + ah2, x0:x1] * (1 - mat[:, sx:sx + x1 - x0]) + img[:, sx:sx + x1 - x0] * mat[:, sx:sx + x1 - x0]
        a = TOP[..., 3:4] / 255; fr = fr * (1 - a) + TOP[..., :3] * a
        # story overlays with slide-in
        if isinstance(state, int):
            win_l, lt_l, bh = SL[state]
            a = win_l[..., 3:4] / 255; fr = fr * (1 - a) + win_l[..., :3] * a
            p = min(1, max(0, (tsec - sstart + 0.1) / 0.45)); p = 1 - (1 - p) ** 3
            over(fr, lt_l, int(-W * (1 - p)), LY - 48)
            ty = LY + bh
        else:
            # brand strip in place of lower third during greeting / outro
            ty = LY + 94
            strip = np.zeros((94 + 48, W, 4), np.float32); strip[48:, :, :3] = RED; strip[48:, :, 3] = 245
            over(fr, strip, 0, LY - 48)
            if not hasattr(sys, '_gl'):
                gi = Image.new('RGBA', (W, 94), (0, 0, 0, 0)); gd = ImageDraw.Draw(gi)
                gd.text((44, 12), 'AT THIS TIME KALAVAD · સમાચાર', font=GU('Bold', 46), fill=WHITE); sys._gl = np.asarray(gi, np.float32)
            over(fr, sys._gl, 0, LY)
        off = int((tsec - BUMP) * 120) % tkw
        over(fr, TS[:, off:off + W], 0, ty); over(fr, LAB, 0, ty)
        out = fr
        # bumper exit wipe continues over first frames
        if tsec < BUMP:
            b = bumper(i); w_ = (tsec - (BUMP - 0.45)) / 0.45
            x = int(-W * 1.4 + w_ * W * 2.8)
            m = np.zeros((H, W), np.float32); cv2.fillPoly(m, [np.array([[x + 700, 0], [W * 3, 0], [W * 3, H], [x + 300, H]], np.int32)], 1)
            out = b * m[..., None] + fr * (1 - m[..., None])
    if FOOT is not None and tsec >= FOOT_FROM: over(out, FOOT, 0, FOOT_Y)
    o8 = np.clip(out, 0, 255).astype(np.uint8)
    if i in stills: Image.fromarray(o8).save(J['stills_prefix'] + f'{tsec:05.1f}s.jpg', quality=92)
    proc.stdin.write(o8.tobytes())
    if i % 300 == 0: print(i, N, round(time.time() - t0, 1), flush=True)
proc.stdin.close(); proc.wait(); print('done', N, 'frames', round(time.time() - t0, 1), 's')
