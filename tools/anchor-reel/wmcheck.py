"""Watermark / overlay check for reel photos (same rules as lib/watermark.ts): tesseract OCR gu+en over the picture and its corners.
A photo with a channel / paper / stock-photo name, a URL or @handle, readable corner text (logo, TV bug) or lots of text is rejected.
Fail-closed when WATERMARK_REQUIRE_OCR=1 and tesseract is missing."""
import os, re, subprocess, tempfile, shutil

NAMES_LATIN = re.compile(r"(?<![a-z])(toi|gstv|theprint|gujarat ?first|gujarat ?news|gujarat ?samachar|abp|asmita|tv9|news ?18|ndtv|aaj ?tak|india ?today|zee|sandesh|divya|bhaskar|vtv|akila|mantavya|republic|ani|pti|reuters|getty|shutterstock|istock|alamy|dreamstime|depositphotos|123rf|adobe ?stock|pexels|pixabay|freepik|jagran|navbharat|dd ?news|sakshi|news ?nation|first ?india|exclusive|breaking|live)(?![a-z])", re.I)
NAMES_GUJ = re.compile(r"(ન્યૂઝ|ન્યુઝ|સંદેશ|ભાસ્કર|સમાચાર|અકિલા|મંતવ્ય|વીટીવી|અસ્મિતા|જીએસટીવી|ટીવી ?9|પ્રસારણ|ફાઈલ ફોટો|પ્રતીકાત્મક)")
URLISH = re.compile(r"(www\.|https?:|\.com\b|\.in\b|\.co\b|\.tv\b|\.net\b|\.org\b|\.news\b|\.info\b|@[a-z0-9_.]{3,}|facebook|instagram|youtube|whatsapp|twitter|telegram)", re.I)
SHORT = {'toi', 'abp', 'ani', 'pti', 'zee', 'tv9', 'live', 'vtv'}
LETTERS = re.compile(r"[A-Za-z\u0A80-\u0AFF]{3}")
REGIONS = {'tl': (0, 0, .3, .2), 'tr': (.7, 0, 1, .2), 'bl': (0, .8, .3, 1), 'br': (.7, .8, 1, 1), 'bot': (0, .84, 1, 1), 'top': (0, 0, 1, .14)}

def _tsv(path, lang):
    r = subprocess.run(['tesseract', path, 'stdout', '-l', lang, '--psm', '11', 'tsv'], capture_output=True, text=True, timeout=60, env={**os.environ, 'OMP_THREAD_LIMIT': '1'})
    out = []
    for line in r.stdout.split('\n')[1:]:
        p = line.split('\t')
        if len(p) < 12: continue
        try: c = float(p[10])
        except ValueError: continue
        t = re.sub(r"[^\w@.:/\-\u0A80-\u0AFF]", '', p[11].strip())
        if t and c >= 0: out.append((t, c))
    return out

def _judge(full, regions):
    why = set()
    allw = [('full', w) for w in full] + [(k, w) for k, ws in regions.items() for w in ws]
    for where, (t, c) in allw:
        if c < 45 or len(t) < 3: continue
        if URLISH.search(t): why.add('url'); continue
        m = NAMES_LATIN.search(t) or NAMES_GUJ.search(t)
        if m and (m.group(0).lower().replace(' ', '') not in SHORT or c >= 60) and (len(m.group(0)) >= 3 or c >= 70): why.add('name')
    for k in ('tl', 'tr', 'bl', 'br'):
        for t, c in regions.get(k, []):
            if c >= 75 and len(t) >= 4 and LETTERS.search(t): why.add('corner')
    if sum(1 for t, c in full if c >= 70 and len(t) >= 3 and LETTERS.search(t)) >= 6: why.add('text-heavy')
    return why

def watermarked(path):
    """True when the photo must not be used."""
    if not shutil.which('tesseract'):
        return os.environ.get('WATERMARK_REQUIRE_OCR') == '1'
    try:
        full = _tsv(path, 'eng+guj')
        if _judge(full, {}): return True
        from PIL import Image
        im = Image.open(path).convert('RGB'); w, h = im.size
        tmp = tempfile.mkdtemp(prefix='wm-'); regions = {}
        try:
            for k, (a, b, c, d) in REGIONS.items():
                cr = im.crop((int(a * w), int(b * h), int(c * w), int(d * h)))
                s = max(1, min(3, 900 / max(1, cr.width))); cr = cr.resize((int(cr.width * s), int(cr.height * s)))
                p = os.path.join(tmp, k + '.png'); cr.save(p); regions[k] = _tsv(p, 'eng')
        finally: shutil.rmtree(tmp, ignore_errors=True)
        return bool(_judge(full, regions))
    except Exception:
        return os.environ.get('WATERMARK_REQUIRE_OCR') == '1'
