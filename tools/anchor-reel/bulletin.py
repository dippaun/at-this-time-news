"""Daily AI-anchor bulletin: pick stories, write fact-checked scripts, voice, lip-sync and compose.

Used by make_reel.py --bulletin [--stories id1,id2,...] [--count 5].
Rules baked in:
  * stories need a real article/caption (~300+ chars of facts) and an image (cached under /api/media/); thin IG/FB posts are skipped
  * no crime / sexual-violence / suicide stories
  * a story is labelled Kalavad only when Kalavad is the PRIMARY subject (items.kprimary=1 when the watcher
    has judged it, else headline/lead heuristic); passing mentions get their own district/place
  * every spoken line must carry a verbatim quote from the original article; lines whose quote is not
    found in the article are dropped, and a fact-check table is written next to the MP4
  * the news source is never named (script is filtered; on-screen text comes from our own headline)
"""
import os, re, sys, json, time, hashlib, html, sqlite3, datetime, subprocess, urllib.request, shutil, wave
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
import tts
import reel_script

IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
GREET = ['નમસ્કાર, એટ ધીસ ટાઈમ કાલાવડ ન્યૂઝમાં આપનું સ્વાગત છે.']
OUTRO = ['વધુ સમાચાર માટે ફોલો કરો, એટ ધીસ ટાઈમ કાલાવડ.']
# Kalavad daily bulletin (all stories Kalavad-primary): its own intro / outro and on-screen title
GREET_K = ['નમસ્કાર, એટ ધીસ ટાઈમ કાલાવડ ન્યૂઝમાં આપનું સ્વાગત છે.']
OUTRO_K = ['વધુ સમાચાર માટે ફોલો કરો, એટ ધીસ ટાઈમ કાલાવડ.']
TITLE_K = 'કાલાવડના મુખ્ય સમાચાર'
SOURCES = (r'(divya ?bhaskar|sandesh|gujarat ?samachar|gujarati ?jagran|jagran|etv|akila|abp|asmita|tv9|news18|zee|times of india|\btoi\b|'
           r'dd news|gstv|vtv|bhaskar|morbi ?update|દિવ્ય ભાસ્કર|સંદેશ|ગુજરાત સમાચાર|અકિલા|જાગરણ|ઈટીવી|ભાસ્કર)')
SENSITIVE = (r'(દુષ્કર્મ|બળાત્કાર|છેડતી|અડપલાં|પોક્સો|pocso|rape|molest|sexual|આપઘાત|આત્મહત્યા|suicide|હત્યા|murder|ખૂન|લાશ|મૃતદેહ|'
             r'અકસ્માત|accident|ગાંજો|ગાંજા|ડ્રગ્સ|drugs|દારૂ|liquor|ધરપકડ|arrest|આરોપી|accused|ફરિયાદ|ચોરી|theft|લૂંટ|robbery|'
             r'અપહરણ|kidnap|પરિણીતા|પ્રેમ|affair|crime)')
LOCAL = r'(રાજકોટ|જસદણ|ગોંડલ|ધોરાજી|જેતપુર|ઉપલેટા|વીંછિયા|આટકોટ|કોટડા|લોધિકા|પડધરી|મોરબી|જામનગર|કાલાવડ|અમરેલી|સૌરાષ્ટ્ર|Rajkot|Jasdan|Gondal|Morbi|Jamnagar|Kalavad)'
TAG_GU = {'Agriculture': 'ખેતી', 'Industry': 'ઉદ્યોગ', 'Business': 'વેપાર', 'Gujarat': 'ગુજરાત', 'Politics': 'રાજકારણ',
          'Weather': 'હવામાન', 'Health': 'આરોગ્ય', 'Education': 'શિક્ષણ'}
MON = ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઓગસ્ટ', 'સપ્ટેમ્બર', 'ઓક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર']
DAY = ['સોમવાર', 'મંગળવાર', 'બુધવાર', 'ગુરુવાર', 'શુક્રવાર', 'શનિવાર', 'રવિવાર']
PAGES = os.environ.get('PAGES_URL', 'https://dippaun.github.io/at-this-time-news')

def sh(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode: raise RuntimeError(f'{cmd[0]} failed: {r.stderr[-800:]}')
    return r.stdout + r.stderr

def norm(s):
    from gujarati_text import sanitize_poster_text
    return sanitize_poster_text(html.unescape(s or ''))

def date_gu(d=None):
    d = d or datetime.datetime.now(IST); return f'{d.day} {MON[d.month - 1]} {d.year} · {DAY[d.weekday()]}'

# ---------------- story selection ----------------
def _db():
    db = os.path.join(os.environ.get('DATA_DIR', os.path.join(ROOT, 'data')), 'app.db')
    c = sqlite3.connect(db); c.row_factory = sqlite3.Row; return c, db

def _cols(c):
    return {r[1] for r in c.execute('pragma table_info(items)')}

def _sel(c):
    cols = _cols(c)
    return SEL.format(kp='i.kprimary' if 'kprimary' in cols else 'NULL', media='i.media' if 'media' in cols else "''",
                      body='i.body' if 'body' in cols else "''")

MIN_CHARS = 300  # same bar as the Kalavad portal reel batch: a real article/caption, not a 1-line IG post

def usable_text(r):
    return max(len(norm(r['body'] if 'body' in r.keys() else '')), len(norm(r['description'] or '')), len(norm(r['summary'] or '')))

SEL = ('select i.id, i.title, i.link, i.description, i.image_url, i.image_src, i.published_at, i.tag, {kp} kprimary, '
       '{media} media, {body} body, p.headline, p.summary, p.category, p.keywords, p.score from items i join posts p on p.item_id=i.id ')

def kalavad_primary(r):
    if r['kprimary'] is not None: return bool(r['kprimary'])
    head = norm(r['title']); lead = norm(r['description'])[:220]
    if 'કાલાવડ રોડ' in head or 'Kalavad Road' in head or 'Kalawad Road' in head: return False
    hit = re.search(r'(કાલાવડ|Kalavad|Kalawad)', head[:40]) or re.match(r'\s*(કાલાવડ|Kalavad|Kalawad)', lead)
    roundup = len(re.findall(LOCAL, head)) >= 3
    return bool(hit) and not roundup

def candidates(c, hours=24):
    now = time.time() * 1000
    rows = c.execute(_sel(c) + "where i.published_at > ? "
                     "and coalesce(p.status,'') != 'rejected' order by i.published_at desc", (now - hours * 3600e3,)).fetchall()
    out = []
    for r in rows:
        text = ' '.join([r['title'] or '', r['headline'] or '', r['summary'] or ''])
        if usable_text(r) < 40: continue  # keep sparse live posts; spoken script will not pad by repeating
        if (r['category'] or '') == 'Crime' or re.search(SENSITIVE, text, re.I): continue
        if not re.search(r'[\u0A80-\u0AFF]', text): continue  # Gujarati stories only
        if re.search(r'(youtube\.com|youtu\.be|facebook\.com|instagram\.com)', r['link'] or '') or re.search(r'(\bLIVE\b|vlog|🔴)', r['title'] or '', re.I): continue  # videos/vlogs are not news
        kal = kalavad_primary(r)
        fresh = r['published_at'] > now - hours * 3600e3
        if not fresh and not kal: continue
        score = (r['score'] or 0) / 10 + (3 if (r['category'] == 'Agriculture') else 0) + (2 if re.search(LOCAL, text) else 0)
        score += 1.5 * (r['published_at'] - now) / 86400e3  # newer first
        out.append((score, kal, fresh, r))
    out.sort(key=lambda x: -x[0]); return out

def pick(c, n=5):
    cs = candidates(c); chosen = []; seen = set()
    kal = [x for x in cs if x[1]]
    if kal: chosen.append(kal[0][3]); seen.add(kal[0][3]['id'])
    for s, k, fresh, r in cs:
        if len(chosen) >= n: break
        if r['id'] in seen or not fresh: continue
        key = re.sub(r'\W', '', norm(r['headline'] or r['title']))[:18]  # crude de-dup of the same event
        if key in seen: continue
        chosen.append(r); seen |= {r['id'], key}
    ticker = [norm(r['headline'] or r['title']) for s, k, f, r in cs if r['id'] not in seen and f][:5]
    # bulletin order: agriculture first, the Kalavad story fourth (or last), everything else by score
    kal_r = [r for r in chosen if kalavad_primary(r)][:1]
    rest = sorted([r for r in chosen if r not in kal_r], key=lambda r: 0 if r['category'] == 'Agriculture' else 1)
    chosen = rest[:3] + kal_r + rest[3:]
    return chosen, [t for t in ticker if not re.search(SOURCES, t, re.I)]

def pick_kalavad(c, n=5, min_n=4, days=1):
    """Daily Kalavad bulletin: strict Kalavad-primary stories from the live last-24-hours window."""
    now = time.time() * 1000; out = []
    for r in c.execute(_sel(c) + "where i.published_at > ? and coalesce(p.status,'') != 'rejected' order by i.published_at desc", (now - days * 86400e3,)).fetchall():
        text = ' '.join([r['title'] or '', r['headline'] or '', r['summary'] or ''])
        if not kalavad_primary(r) or usable_text(r) < 40: continue
        if not story_photos(r) and not branded_photos_available(r): continue
        if (r['category'] or '') == 'Crime' or re.search(SENSITIVE, text, re.I) or re.search(r'(જુગાર|gambl|ગુમ|missing)', text, re.I): continue
        if re.search(r'(youtube\.com|youtu\.be|facebook\.com|instagram\.com)', r['link'] or '') or re.search(r'(\bLIVE\b|vlog|🔴)', r['title'] or '', re.I): continue
        key = re.sub(r'\W', '', norm(r['headline'] or r['title']))[:18]
        if any(key == re.sub(r'\W', '', norm(x['headline'] or x['title']))[:18] for x in out): continue
        out.append(r)
    if not out: return [], []
    day = lambda r: datetime.datetime.fromtimestamp(r['published_at'] / 1000, IST).date()
    chosen = [r for r in out if day(r) == day(out[0])]
    for r in out:
        if len(chosen) >= n: break
        if r not in chosen: chosen.append(r)
    return list(reversed(chosen[:n])), []   # oldest first = bulletin order

def media_file(u):
    """Local cached copy of /api/media/<file> (DATA_DIR/media), else downloaded from the Pages site; '' if missing.
    Also accepts https:// story / poster / slide URLs and already-local files."""
    u = u or ''
    if os.path.isfile(u): return u
    d = os.path.join(os.environ.get('DATA_DIR', os.path.join(ROOT, 'data')), 'media'); os.makedirs(d, exist_ok=True)
    if u.startswith('https://') or u.startswith('http://'):
        ext = os.path.splitext(u.split('?')[0])[1].lower()
        if ext not in ('.jpg', '.jpeg', '.png', '.webp', '.gif'): ext = '.jpg'
        f = os.path.join(d, 'hy-' + hashlib.sha1(u.encode()).hexdigest() + ext)
        if not os.path.exists(f) or os.path.getsize(f) < 800:
            try:
                req = urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/124 Safari/537.36'})
                data = urllib.request.urlopen(req, timeout=25).read()
                if len(data) < 800: return ''
                open(f, 'wb').write(data)
            except Exception: return ''
        return f
    if not u.startswith('/api/media/'): return ''
    f = os.path.join(d, os.path.basename(u))
    if not os.path.exists(f):
        try: urllib.request.urlretrieve(PAGES + '/media/' + os.path.basename(u), f)
        except Exception: return ''
    return f

_SHARED = None
def shared_media():
    """Images used by 3+ different stories are site banners / ads (e.g. a charity banner in every gallery), never story photos."""
    global _SHARED
    if _SHARED is None:
        c, _ = _db(); cnt = {}
        for (u, m) in c.execute("select image_url, coalesce(media,'') from items" if 'media' in _cols(c) else "select image_url, '' from items"):
            us = set(re.findall(r'/api/media/[\w.-]+', (u or '') + ' ' + (m or '')))
            for x in us: cnt[x] = cnt.get(x, 0) + 1
        _SHARED = {u for u, n in cnt.items() if n >= 3}
    return _SHARED

def photo_ok(f, branded=False):
    try:
        from PIL import Image
        w, h = Image.open(f).size
        if branded:
            return min(w, h) >= 200
        if not (min(w, h) >= 250 and max(w, h) / min(w, h) <= 2.2): return False   # no thin banners / thumbnails
        import wmcheck
        return not wmcheck.watermarked(f)   # never a watermarked / logo / overlay photo
    except Exception: return False

def remote_photos(r, limit=4):
    """Fallback when the cached gallery is gone (Pages prunes old media): the original cover (image_orig) and the article's
    og:image / large <img> photos, downloaded into DATA_DIR/media. Real publisher photos only; never logos or icons."""
    d = os.path.join(os.environ.get('DATA_DIR', os.path.join(ROOT, 'data')), 'media'); os.makedirs(d, exist_ok=True)
    cands = [r['image_orig']] if 'image_orig' in r.keys() and r['image_orig'] else []
    try:
        req = urllib.request.Request(r['link'] or '', headers={'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/124 Safari/537.36'})
        h = urllib.request.urlopen(req, timeout=20).read().decode('utf8', 'ignore')
        cands += re.findall(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)', h)
        cands += [u for u in re.findall(r'<img[^>]+src=["\'](https://[^"\']+\.(?:jpe?g|webp)[^"\']*)', h) if not re.search(r'logo|icon|avatar|sprite|banner|ads?[/_-]', u, re.I)]
    except Exception as e:
        print('remote photos: article fetch failed for', r['id'], str(e)[:80])
    out, seen = [], set()
    for u in cands[:16]:
        if not u or u in seen: continue
        seen.add(u)
        if reel_script.is_ai_ref_photo(u) or any(x in str(u).lower() for x in ('/ai/', 'ref-draft', '/gen-')): continue
        f = os.path.join(d, 'rp-' + hashlib.sha1(u.encode()).hexdigest() + '.jpg')
        try:
            if not os.path.exists(f):
                req = urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/124 Safari/537.36'})
                open(f, 'wb').write(urllib.request.urlopen(req, timeout=20).read())
            if photo_ok(f) and not dup_photo(f, out): out.append(f)
        except Exception: pass
        if len(out) >= limit: break
    return out

def dup_photo(f, have):
    """Same picture at another size (og:image is often a resized copy of the first gallery photo)."""
    try:
        from PIL import Image
        a = np.asarray(Image.open(f).convert('L').resize((16, 16)), dtype=float)
        return any(np.abs(a - np.asarray(Image.open(g).convert('L').resize((16, 16)), dtype=float)).mean() < 8 for g in have)
    except Exception: return False

def _media_obj(r):
    try: return json.loads(r['media'] or '{}') if 'media' in r.keys() and r['media'] else {}
    except Exception: return {}

def branded_photos_available(r):
    media = _media_obj(r)
    return bool((r['image_url'] if 'image_url' in r.keys() else '') or media.get('frame_url') or media.get('slides') or media.get('remote_images'))

def story_photos(r):
    """The story's REAL photos: the article gallery (items.media) plus the cover, never AI-generated covers (gen-*)."""
    media = _media_obj(r)
    urls = []
    urls += media.get('images') or []
    urls += media.get('remote_images') or []
    if r['image_url']: urls = [r['image_url']] + urls
    if 'image_orig' in r.keys() and r['image_orig']: urls.append(r['image_orig'])
    # Prefer editor media_override / ai-ref photos hydrated into media.images.
    seen, out = set(), []
    for u in urls:
        if not u or u in seen or u in shared_media(): continue
        if '/gen-' in str(u) and '/gen-ref-' not in str(u) and '/gen-adm-' not in str(u): continue
        seen.add(u)
        if (r['image_src'] or '') in ('pollinations', 'ai', 'card') and u == r['image_url']: continue
        f = media_file(u)
        if f and photo_ok(f): out.append(u)
    return out

def branded_photos(r, work):
    """Fallback stills when the story photo is missing: post frame_url, Slide 1, then a generated branded card."""
    media = _media_obj(r)
    cands = [media.get('frame_url'), *(media.get('slides') or []), media.get('reel_frame_url')]
    out = []
    for u in cands:
        if not u: continue
        f = media_file(u) if not os.path.isfile(str(u)) else u
        if f and photo_ok(f, branded=True) and not dup_photo(f, out):
            out.append(f)
        if len(out) >= 2: break
    if out: return out
    return [branded_frame(r, work)]

def branded_frame(r, work):
    """Last-resort 1080x1350 branded still so a selected post never crashes the reel for a missing photo."""
    from PIL import Image, ImageDraw, ImageFont
    os.makedirs(work, exist_ok=True)
    path = os.path.join(work, f"branded-{r['id']}.jpg")
    if os.path.exists(path) and os.path.getsize(path) > 800: return path
    im = Image.new('RGB', (1080, 1350), (18, 18, 22))
    dr = ImageDraw.Draw(im)
    dr.rectangle((0, 0, 1080, 18), fill=(227, 30, 36))
    dr.rectangle((0, 1332, 1080, 1350), fill=(227, 30, 36))
    # Baloo Bhai 2 includes colon, comma, digits, rupee and Latin. Noto Sans Gujarati draws those as empty boxes.
    font_path = os.path.join(ROOT, 'public', 'fonts', 'BalooBhai2-ExtraBold.ttf')
    try: font = ImageFont.truetype(font_path, 54)
    except Exception: font = ImageFont.load_default()
    try: small = ImageFont.truetype(os.path.join(ROOT, 'public', 'fonts', 'BalooBhai2-Bold.ttf'), 32)
    except Exception: small = font
    head = norm((r['headline'] if 'headline' in r.keys() else '') or r['title'] or 'કાલાવડ સમાચાર')
    words, lines, cur = head.split(), [], ''
    for w in words:
        trial = (cur + ' ' + w).strip()
        if len(trial) > 22 and cur: lines.append(cur); cur = w
        else: cur = trial
    if cur: lines.append(cur)
    y = 420
    dr.text((80, 120), 'AT THIS TIME KALAVAD', fill=(227, 30, 36), font=small)
    for line in lines[:8]:
        dr.text((80, y), line, fill=(255, 255, 255), font=font); y += 74
    im.save(path, quality=90)
    return path

def by_ids(c, ids):
    rows = []
    sel = _sel(c)
    from reel_selection_gate import VerifiedConnection
    gated = isinstance(c, VerifiedConnection)
    src = c.conn if gated else c
    for i in ids:
        # An item can carry several posts (older duplicates / stale re-generations). Prefer the approved,
        # most recently updated post so a stale duplicate never puts another story's headline on screen.
        r = src.execute(sel + "where i.id=? order by case when p.status='approved' then 0 else 1 end, p.updated_at desc, p.id desc limit 1", (i,)).fetchone()
        if not r:  # item without a draft post yet
            r = src.execute(sel.replace('join posts', 'left join posts') + 'where i.id=? limit 1', (i,)).fetchone()
        if not r: raise SystemExit(f'story {i} not found')
        rows.append(r)
    return c.filter(rows) if gated else rows

# ---------------- facts + script ----------------
def article(url):
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/124 Safari/537.36'})
        s = urllib.request.urlopen(req, timeout=20).read().decode('utf8', 'ignore')
    except Exception:
        return '', ''
    full = norm(re.sub(r'<[^>]+>', ' ', re.sub(r'(?is)<(script|style)[^>]*>.*?</\1>', ' ', s)))
    ps = [norm(re.sub(r'<[^>]+>', '', p)) for p in re.findall(r'(?is)<p[^>]*>(.*?)</p>', s)]
    body = '\n'.join(p for p in ps if len(p) > 50 and re.search(r'[\u0A80-\u0AFF]', p))
    return body[:6000], full + ' ' + norm(s)  # haystack for quote verification also includes JSON-LD/meta text

def place_for(r, kal):
    if kal: return 'કાલાવડ'
    kws = []
    try: kws = json.loads(r['keywords'] or '[]')
    except Exception: pass
    for k in kws + [r['title'] or '']:
        m = re.search(LOCAL.replace('કાલાવડ|', '').replace('|Kalavad', ''), k or '')
        if m: return m.group(1)
    return 'ગુજરાત'

def gemini_models():
    return list(dict.fromkeys([m for m in [
        os.environ.get('GEMINI_MODEL'), 'gemini-3.5-flash-lite', 'gemini-3.5-flash',
        'gemini-flash-lite-latest', 'gemini-flash-latest',
    ] if m]))

def gemini_lines(r, body, kal):
    key = os.environ.get('GEMINI_API_KEY')
    prompt = script_prompt(r, body)
    cache = os.path.join(os.environ.get('DATA_DIR', '.'), 'script-cache', f"{r['id']}-v2.json")
    if os.path.exists(cache):
        try: return json.load(open(cache))
        except Exception: pass
    if key:
        rounds = gemini_models()
        for k, model in enumerate(rounds * 3):   # three rounds: the free tier often answers 503/429 for a few seconds
            if k and k % len(rounds) == 0: time.sleep(10 * (k // len(rounds)))
            req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
                                         data=json.dumps({'contents': [{'parts': [{'text': prompt}]}], 'generationConfig': {'responseMimeType': 'application/json', 'temperature': 0.2}}).encode(),
                                         headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
            try:
                raw = json.load(urllib.request.urlopen(req, timeout=120))
                text = raw['candidates'][0]['content']['parts'][0]['text']
                o = json.loads(text[text.index('{'):text.rindex('}') + 1] if '{' in text else text)
                try: os.makedirs(os.path.dirname(cache), exist_ok=True); json.dump(o, open(cache, 'w'), ensure_ascii=False)
                except Exception: pass
                return o
            except Exception as e:
                print('Gemini script', model, 'failed for', r['id'], str(e)[:100])
    return claude_lines(prompt, r['id'])

def script_prompt(r, body):
    return f"""You are the script writer of AT THIS TIME, a Gujarati TV news channel (Kalavad/Jamnagar). Write what our AI reporter SAYS for one story.
Sound like a real Gujarati TV anchor talking to viewers: natural spoken Gujarati, short clear sentences (8-16 words), active voice, no bureaucratic chains, no bullet style.
FACTS: use ONLY facts stated in ARTICLE. Every spoken line must be backed by a VERBATIM quote copied character-for-character from ARTICLE (headline or body); the line must say the same thing as its quote, only phrased for speaking.
Keep every number, date, amount and count EXACTLY as written in ARTICLE, in digits (e.g. 2025-26, 400, 3.5) - never round, convert or invent numbers.
Keep names of places, villages, schemes, offices, institutions and of public office-holders (MLA, MP, Collector, Mamlatdar, Sarpanch, municipal president) exactly as spelled in ARTICLE.
Never name private persons, victims or accused (use their role instead). Do not add opinions, guesses, causes or consequences.
State facts neutrally: leave out the article's own opinions, sarcasm and idioms (e.g. 'ફીફા ખાંડતી', 'સૂરસૂરિયું', 'ઢાંકપીછોડો').
Never mention any newspaper, channel, website, social media page or 'reports say'.
Never say 'આજે', 'ગઈકાલે', 'આવતીકાલે' or other relative days (the bulletin airs later); use the date from ARTICLE if one is given.
LOCALITY & OPENING RULE (CRITICAL):
- NO connectors or transition phrases at all: never start a line with 'બીજા સમાચાર', 'અન્ય સમાચાર', 'અન્ય મહત્વના સમાચાર', 'આગળના સમાચાર', 'આ અંગે', 'તે અંગે', 'તે ઉપરાંત', 'હવે આગળ વધીએ' or anything similar. Start directly with the news.
- NEVER use repetitive boilerplate openers like 'પહેલા વાત કરીએ કાલાવડની', 'પછી વાત કરીએ કાલાવડની', or 'હવે વાત કરીએ કાલાવડની'.
- ALWAYS open the FIRST spoken line with the SPECIFIC village, locality, road, or neighborhood mentioned in ARTICLE — e.g. 'કાલાવડ તાલુકાના વડવાજડી ગામ નજીક...', 'ખોડીયાર પરા વિસ્તારમાંથી...', 'મૂળીલા ગામના...', 'રાજકોટ-કાલાવડ રોડ પર...', 'જામનગરના ગુલાબનગર વિસ્તારમાં...'.
- Only say ગામ when ARTICLE names a specific Kalavad taluka village. If ARTICLE names NO village, never invent one and never say ગામ; refer to મહત્વના મુદ્દા / કાલાવડ પંથક instead.
- Never repeat the same headline or near-duplicate sentence twice. If the story is thin, keep one crisp line rather than padding.
- Strip filler such as 'આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી.' from spoken lines.
Return JSON: {{"lines":[{{"say":"Gujarati sentence ending with '.'","quote":"exact text from ARTICLE"}}], "headline":"Gujarati, max 11 words, digits allowed", "locality":"specific Gujarati village, road, or locality from ARTICLE (e.g. 'વડવાજડી ગામ', 'ખોડીયાર પરા વિસ્તાર', 'મૂળીલા ગામ', 'રાજકોટ-કાલાવડ રોડ'); never just 'કાલાવડ' if a village/area/road is in ARTICLE", "place":"short Gujarati locality/town pill (e.g. 'વડવાજડી', 'ખોડીયાર પરા', 'કાલાવડ')", "tag":"one Gujarati word topic e.g. ખેતી/ઉદ્યોગ/શહેર/હવામાન", "kicker":"first words of your headline (place + subject, max 46 characters)", "hook":"the remaining words of your headline, the punchy payoff (2-4 words, max 26 characters); kicker + hook = the headline words in the same order"}}
The FIRST line must state the main news itself (where specifically + who did what), never a description of the venue, event or who chaired it. DELIVERY (it is read aloud by a confident, warm Indian woman TV anchor with a natural human tone, not a flat robotic read): short, simple spoken sentences of 8-12 words, one idea each (split a long fact into two lines); plain everyday Gujarati, no long compound words, no English words except names and acronyms; commas where an anchor takes a breath; in a sentence longer than 12 words put the symbol ‖ once at the natural breath break (it becomes a short pause, never inside a number or name); no brackets, no abbreviations, no symbols other than digits, commas, full stops and ‖.
2-4 lines, 30-60 words total; the first line states the main news (specific village/area + what happened); the last line gives the most useful detail (date, place, who benefits).
HEADLINE: {r['title']}
ARTICLE:
{body[:4500] or (r['description'] or '')}"""

def claude_models():
    return list(dict.fromkeys([m for m in [
        os.environ.get('ANTHROPIC_MODEL'), 'claude-sonnet-4-6', 'claude-sonnet-5-5', 'claude-haiku-4-5-20251001',
    ] if m]))

def _claude_text(payload):
    parts = payload.get('content') or []
    texts = [p.get('text') or '' for p in parts if isinstance(p, dict) and p.get('type', 'text') == 'text']
    return '\n'.join(t for t in texts if t).strip()

def claude_lines(prompt, rid):
    key = os.environ.get('ANTHROPIC_API_KEY')
    if not key: return None
    for model in claude_models():
        body = {'model': model, 'max_tokens': 1500,
                'messages': [{'role': 'user', 'content': prompt + '\nReply with the JSON object only.'}]}
        # Sonnet 5.5 rejects sampling params (temperature/top_p/top_k) with HTTP 400.
        if not str(model).startswith('claude-sonnet-5'):
            body['temperature'] = 0.2
        req = urllib.request.Request('https://api.anthropic.com/v1/messages', data=json.dumps(body).encode(),
            headers={'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01'})
        try:
            t = _claude_text(json.load(urllib.request.urlopen(req, timeout=90)))
            return json.loads(t[t.index('{'):t.rindex('}') + 1])
        except Exception as e:
            print('Claude script', model, 'failed for', rid, str(e)[:100])
    return None

GU_D = str.maketrans('૦૧૨૩૪૫૬૭૮૯', '0123456789')
def nums(t): return re.findall(r'\d+(?:[.,]\d+)*', (t or '').translate(GU_D))
def stem_overlap(say, quote):
    """Share of the spoken line's content words that also occur (first 3 letters) in its quote: a paraphrase guard."""
    sw = [w for w in re.findall(r'[\u0A80-\u0AFF]{3,}', say)]; qw = {w[:3] for w in re.findall(r'[\u0A80-\u0AFF]{3,}', quote)}
    return 1.0 if not sw else sum(w[:3] in qw for w in sw) / len(sw)

GU_SPELLING = str.maketrans({'ૂ': 'ુ', 'ી': 'િ', 'ઈ': 'ઇ', 'ઊ': 'ઉ'})
def spell_fold(t):
    """Fold Gujarati long/short vowel spelling variants (e.g. ઊંડું vs ઊંડુ) before verbatim quote lookup."""
    return (t or '').translate(GU_SPELLING)

def verify(lines, hay, headline=''):
    H = norm(hay); HF = spell_fold(H); head = norm(headline); out = []
    for l in lines:
        say, q = norm(l.get('say')), norm(l.get('quote'))
        parts = [p.strip() for p in re.split(r'…|\.\.\.', q) if len(p.strip()) > 8]
        ok = bool(parts) and all(p in H or spell_fold(p) in HF for p in parts)
        if re.search(SOURCES, say, re.I): ok = False
        if ok and not set(nums(say)) <= set(nums(q)): ok = False        # every number spoken must be in its quote, verbatim
        if ok and stem_overlap(say, q) < 0.45: ok = False
        if ok and len(say.split()) > 17: ok = False                     # spoken lines stay short
        if ok and re.search(r'ડૉ\.|ડો\.', say): ok = False
        if ok:
            # no named private individuals - unless the approved headline itself names that person
            # (e.g. 'શિલ્પાબેન ચૌહાણની બદલી...'), in which case the name is the news.
            names = [m.group(0).strip() for m in re.finditer(r'\S+(?:ભાઈ|બેન)\b|\bશ્રી\s+\S+', say)]
            if names and not any(n in head for n in names):
                ok = False
        say = re.sub(r'^(આજે|ગઈકાલે|ગઇકાલે|આવતીકાલે)\s*,?\s*', '', say)  # the bulletin airs later: no relative days
        say = re.sub(r'\s*‖\s*([.,!?]?)\s*$', r'\1', say); say = re.sub(r'\s*‖\s*', ' ‖ ', say).strip()   # pause marker only inside a line
        say = re.sub(r',\s*$', '.', say)
        out.append({'say': say, 'quote': q, 'match': ok})
    return out

def fit_reel_headline(head, limit=120, hard=120):
    """Keep the reviewed headline whole when it fits. When it is too long for the reel header, end it at the last
    clause boundary (; : ,) instead of cutting mid-word / mid-cluster (the old head[:90] produced stubs like 'આચા')."""
    head = (head or '').strip()
    if len(head) <= limit:
        return head
    best = -1
    for m in re.finditer(r'\s*[;:]|,(?=\s)', head):
        if 40 <= m.start() <= hard:
            best = max(best, m.start())
    if best > 0:
        return head[:best].strip(' ;:,')
    cut = head[:limit]
    if ' ' in cut:
        cut = cut.rsplit(' ', 1)[0]
    return cut.strip(' ;:,')


def story_segment(r, kal, work):
    cached = norm((r['body'] if 'body' in r.keys() else '') or '')
    fetched, hay = article(r['link'] or '') if (r['link'] and len(cached) < 800) else ('', cached)
    body = fetched if len(fetched) > len(cached) else cached
    if len(body) < MIN_CHARS:
        body = body or norm(r['description'] or '') or norm(r['summary'] or '')
    hay = ' '.join([norm(r['title']), norm(r['description']), norm(r['summary'] or ''), body, hay])
    o = gemini_lines(r, body, kal) or {}
    lines = verify(o.get('lines') or [], hay, norm(r['headline'] if 'headline' in r.keys() else '') or norm(r['title']))
    good = [l for l in lines if l['match']]
    if len(good) < 2:  # extractive fallback: first complete sentences of the article body (verbatim, so self-verifying)
        src = [x for x in split_sentences(body.replace('\n', ' ')) if 30 < len(x) < 200 and not re.match(r'^(આજે|ગઈકાલે)', x) and not re.search(BOILER, x, re.I) and not re.search(SOURCES, x, re.I) and not re.search(r'(\.\.\.|…)$', x)]
        if len(src) < 2: src += [x for x in split_sentences(norm(r['description'])) if 30 < len(x) < 200 and not re.search(r'(\.\.\.|…)', x)]
        src = [x for x in src if not re.search(IDIOMS, x) and not re.search(PRIVATE, x)]
        lines = good = [{'say': spoken_clean(x), 'quote': x, 'match': True} for x in src[:3]]; o = {}
    if not good:  # live-fetched posts often have only a headline + short summary
        head = norm(r['headline'] if 'headline' in r.keys() else '') or norm(r['title'])
        summ = norm(r['summary'] if 'summary' in r.keys() else '') or norm(r['description'] or '')
        fallback = [x for x in (head, summ) if x]
        fallback = reel_script.dedupe_spoken_lines(fallback)
        lines = good = [{'say': spoken_clean(x[:180]), 'quote': x[:180], 'match': True} for x in fallback]
        o = o or {}
    locality = extract_locality(r, body, norm(o.get('locality')) or norm(o.get('place')))
    place = norm(o.get('place')) or locality or place_for(r, kal)
    if 'કાલાવડ' in place and not kal: place = 'જામનગર'  # Kalavad pill only for Kalavad-primary stories
    if kal and place in ('', 'ગુજરાત', 'જામનગર'): place = locality or 'કાલાવડ'
    tag = 'કાલાવડ' if kal else (norm(o.get('tag')) or TAG_GU.get(r['category'] or '', 'સમાચાર'))
    if tag == 'કાલાવડ' and not kal: tag = TAG_GU.get(r['category'] or '', 'સમાચાર')
    # On screen: the post's own (reviewed) headline first, so the reel matches what the editor selected; Gemini's only as fallback.
    head = norm(r['headline']) or norm(o.get('headline')) or norm(r['title'])
    if re.search(SOURCES, head, re.I) or re.search(r'(\.\.\.|…)$', head): head = norm(o.get('headline')) or norm(r['title'])
    from gujarati_text import sanitize_headline
    head = sanitize_headline(head)
    head = fit_reel_headline(head)
    photos = []
    photo_kinds = []
    def _kind(u):
        u = str(u or '')
        src = str(r['image_src'] or '').lower() if 'image_src' in r.keys() else ''
        if u == str(r['image_url'] or ''):
            if src in ('ai', 'ai-ref', 'admin-ai', 'pollinations'): return 'ai'
            if src == 'card': return 'fallback'
        meta = _media_obj(r)
        for key in ('ai_images', 'generated_images'):
            if u in (meta.get(key) or []): return 'ai'
        if reel_script.is_ai_ref_photo(u) or '/post-media/ai/' in u or '/ai/ref-' in u or '/gen-ref-' in u or '/gen-adm-' in u:
            return 'ai'
        return 'real'
    urls = story_photos(r)
    if not urls: urls = remote_photos(r)   # CI: older /api/media files are pruned from Pages -> the article's own photos
    for j, u in enumerate(urls or [r['image_url']]):
        if not u: continue
        f = media_file(u) if not os.path.isfile(str(u)) else u
        if f and photo_ok(f):
            dst = os.path.join(work, f"photo-{r['id']}-{j}.jpg"); shutil.copy(f, dst); photos.append(dst); photo_kinds.append(_kind(u))
    # If only AI/fallback pictures were cached, look for genuine article photos before using a fallback.
    if photos and not any(k == 'real' for k in photo_kinds):
        real = []
        for u in (remote_photos(r) if story_photos(r) else []):
            if _kind(u) == 'real':
                dst = os.path.join(work, f"photo-{r['id']}-real{len(real)}.jpg"); shutil.copy(u, dst); real.append(dst)
        if real:
            photos, photo_kinds = real, ['real'] * len(real)
    # AI fallbacks are not genuine photos. Keep them only when the story has no real photo, and never let them fill a multi-photo layout.
    if any(k == 'real' for k in photo_kinds):
        kept = [(p_, k_) for p_, k_ in zip(photos, photo_kinds) if k_ == 'real']
        photos, photo_kinds = [p_ for p_, _ in kept], [k_ for _, k_ in kept]
    elif photos:
        photos, photo_kinds = photos[:1], photo_kinds[:1]
        print('story', r['id'], 'photo origin: AI fallback (not a genuine photo)')
    if not photos:
        for j, f in enumerate(branded_photos(r, work)):
            if f and os.path.exists(f):
                dst = os.path.join(work, f"photo-{r['id']}-fb{j}.jpg"); shutil.copy(f, dst); photos.append(dst); photo_kinds.append('fallback')
                break
        if photos: print('story', r['id'], 'using branded / frame fallback photo')
    if not photos:
        photos = [branded_frame(r, work)]; photo_kinds = ['fallback']
        print('story', r['id'], 'using generated branded frame')
    photo = photos[0]
    kicker, hook = norm(o.get('kicker')), norm(o.get('hook'))
    hw, got = head.split(), (kicker + ' ' + hook).split(); j = 0; ok = bool(hook) and len(hook) <= 42
    for w_ in got:
        while j < len(hw) and hw[j] != w_: j += 1
        if j >= len(hw): ok = False; break
        j += 1
    if not ok or len(got) < 0.75 * len(hw): kicker, hook = '', ''   # compose splits the headline itself
    return {'id': r['id'], 'headline': head, 'tag': tag, 'location': place, 'locality': locality, 'accent': 'agri' if r['category'] == 'Agriculture' else 'news',
            'photo': photo, 'photos': photos, 'photo_kinds': photo_kinds, 'kicker': kicker, 'hook': hook, 'lines': align_lines_to_headline(reel_script.clean_story_lines(reel_script.dedupe_story_lines([[strip_platform(reel_script.strip_filler(l['say'])), l['quote']] for l in good if len(strip_platform(l['say'])) >= 12])), head, hay), 'checked': lines, 'kalavad_primary': kal,
            'date_gu': ('' if os.environ.get('OMIT_STORY_DATE', '1') == '1' else (date_gu(datetime.datetime.fromtimestamp((r['published_at'] or 0) / 1000, IST)).split(' · ')[0] if r['published_at'] else '')),
            'published': datetime.datetime.fromtimestamp((r['published_at'] or 0) / 1000, IST).strftime('%d %b %Y %H:%M IST')}

PRIVATE = r'(\(\d{1,3}\)|રહે\.|ઉ\.વ\.|\S+ભાઈ\s+\S+ભાઈ|\S+બેન\s+\S+ભાઈ)'   # extractive lines must not name private persons (age / address / full names)
IDIOMS = r'(ફીફા|સૂરસૂરિયું|સુરસુરિયું|ઢાંકપીછોડો|ઘોર નિદ્રા|ભીનું સંકેલ|આંખ આડા કાન|\?\!|\!\?)'

def strip_platform(x):
    """Drop platform boilerplate glued in front of a story sentence ('Summarized by AI; it may make mistakes.',
    'Check important info Jamnagar News : ...'). Empty if nothing is left."""
    from gujarati_text import strip_news_boilerplate
    return strip_news_boilerplate(x or '')


def spoken_clean(x):
    """Extractive lines are read aloud: drop a print dateline ('જામનગર: '), a leading connective and '..!' style punctuation."""
    x = re.sub(r'^[\u0A80-\u0AFF ]{2,20}\s*:\s*', '', x)
    x = re.sub(r'^(કારણ કે|પરંતુ|જ્યારે|તેમજ|અને)\s*,?\s*', '', x)
    x = re.sub(r'[.!]{2,}', '.', x).strip()
    return x if x.endswith(('.', '?')) else x + '.'
BOILER = r'(youtube|facebook|instagram|whatsapp|subscribe|સબ્સ્ક્રાઇબ|ચેનલ|લાઈક|લાઇક|શેર કરો|ફોલો કરો|cookie|copyright|#)'
ABBR = {'તા', 'શ્રી', 'ડૉ', 'ડો', 'સ્વ', 'રૂ', 'નં', 'શ્રીમતી', 'કુ', 'પ્રો', 'સી', 'એ', 'બી', 'ડી', 'જી', 'પી', 'આર', 'એસ', 'એમ', 'વી', 'ટી', 'કે', 'એન', 'Dr', 'Mr', 'Smt', 'No', 'Rs'}
def split_sentences(text):
    """Sentence split that does not break after abbreviations/initials (તા. 02/12, સી.સી. રોડ, શ્રી.)."""
    out, cur = [], ''
    for tok in re.split(r'(?<=[.!?।])\s+', text or ''):
        cur = f'{cur} {tok}'.strip() if cur else tok
        last = re.findall(r'([^\s.]+)[.!?।]$', tok)
        if last and (last[0] in ABBR or len(last[0]) <= 1 or re.fullmatch(r'[\d/.-]+', last[0])): continue
        out.append(cur); cur = ''
    if cur: out.append(cur)
    return [x.strip() for x in out if x.strip()]

def factcheck_md(stories, ticker, path):
    L = ['# Bulletin fact-check', '', 'Every spoken line needs a verbatim quote from the original article (checked by script); lines without one were dropped. Numbers are spoken as words.', '']
    for n, s in enumerate(stories, 1):
        L += [f"## {n}/{len(stories)} · item {s['id']} · `{s['tag']}` / `{s['location']}` · published {s['published']}" + (' · Kalavad-primary' if s['kalavad_primary'] else ''), '',
              '| Script line | Source quote | Match |', '|---|---|---|']
        L += [f"| {l['say']} | {l['quote'].replace('|', '/')} | {'yes' if l['match'] else 'no (dropped)'} |" for l in s['checked']]
        L.append('')
    L += ['## Ticker (our own headlines of other stories)', ''] + [f'- {t}' for t in ticker]
    open(path, 'w', encoding='utf8').write('\n'.join(L) + '\n')

# ---------------- audio ----------------
def wav_dur(p):
    w = wave.open(p); d = w.getnframes() / w.getframerate(); w.close(); return d

GU_0_99 = ('શૂન્ય એક બે ત્રણ ચાર પાંચ છ સાત આઠ નવ દસ અગિયાર બાર તેર ચૌદ પંદર સોળ સત્તર અઢાર ઓગણીસ વીસ એકવીસ બાવીસ ત્રેવીસ ચોવીસ પચ્ચીસ છવ્વીસ '
           'સત્તાવીસ અઠ્ઠાવીસ ઓગણત્રીસ ત્રીસ એકત્રીસ બત્રીસ તેત્રીસ ચોત્રીસ પાંત્રીસ છત્રીસ સાડત્રીસ આડત્રીસ ઓગણચાલીસ ચાલીસ એકતાલીસ બેતાલીસ તેતાલીસ '
           'ચુમ્માલીસ પિસ્તાલીસ છેતાલીસ સુડતાલીસ અડતાલીસ ઓગણપચાસ પચાસ એકાવન બાવન ત્રેપન ચોપન પંચાવન છપ્પન સત્તાવન અઠ્ઠાવન ઓગણસાઠ સાઠ એકસઠ બાસઠ '
           'ત્રેસઠ ચોસઠ પાંસઠ છાસઠ સડસઠ અડસઠ ઓગણસિત્તેર સિત્તેર એકોતેર બોતેર તોતેર ચુમોતેર પંચોતેર છોતેર સિત્યોતેર ઇઠ્યોતેર ઓગણએંસી એંસી એક્યાસી '
           'બ્યાસી ત્યાસી ચોર્યાસી પંચ્યાસી છ્યાસી સિત્યાસી ઇઠ્યાસી નેવ્યાસી નેવું એકાણું બાણું ત્રાણું ચોરાણું પંચાણું છન્નું સત્તાણું અઠ્ઠાણું નવ્વાણું').split()
def gu_words(n):
    """Integer -> spoken Gujarati (Indian grouping: કરોડ, લાખ, હજાર, સો)."""
    if n < 100: return GU_0_99[n]
    out = []
    for v, w in ((10 ** 7, 'કરોડ'), (10 ** 5, 'લાખ'), (1000, 'હજાર'), (100, 'સો')):
        if n >= v: q, n = divmod(n, v); out.append(f'{gu_words(q)} {w}' if v > 100 else ('એકસો' if q == 1 else f'{GU_0_99[q]}સો'))
    if n: out.append(GU_0_99[n])
    return ' '.join(out)
ACRONYMS = {'SOG': 'એસ ઓ જી', 'LCB': 'એલ સી બી', 'PSI': 'પી એસ આઈ', 'PI': 'પી આઈ', 'DySP': 'ડી વાય એસ પી', 'SP': 'એસ પી', 'DSP': 'ડી એસ પી',
            'RTO': 'આર ટી ઓ', 'GEB': 'જી ઈ બી', 'PGVCL': 'પી જી વી સી એલ', 'MLA': 'ધારાસભ્ય', 'MP': 'સાંસદ', 'APMC': 'એ પી એમ સી', 'FIR': 'એફ આઈ આર',
            'AAP': 'આપ', 'BJP': 'ભાજપ', 'NDRF': 'એન ડી આર એફ', 'SDRF': 'એસ ડી આર એફ', 'CCTV': 'સી સી ટી વી', 'GST': 'જી એસ ટી', 'NH': 'એન એચ',
            'km': 'કિલોમીટર', 'kg': 'કિલો'}
GU_ACRONYMS = {'એસઓજી': 'એસ ઓ જી', 'એલસીબી': 'એલ સી બી', 'પીએસઆઈ': 'પી એસ આઈ', 'પીઆઈ': 'પી આઈ', 'ડીવાયએસપી': 'ડી વાય એસ પી', 'આરટીઓ': 'આર ટી ઓ', 'પીજીવીસીએલ': 'પી જી વી સી એલ', 'એફઆઈઆર': 'એફ આઈ આર', 'સીસીટીવી': 'સી સી ટી વી'}
def speakable(line):
    """What the reporter says: digits (kept verbatim on screen and in the fact-check) become Gujarati words for the voice."""
    t = (line or '').translate(GU_D).replace('₹', 'રૂપિયા ')
    # Latin acronyms / units read as Gujarati letters, so the Gujarati voice does not spell them in English or skip them
    for a, g in ACRONYMS.items(): t = re.sub(r'\b' + a + r'(?=[\u0A80-\u0AFF\W]|$)', g + ' ', t)
    t = re.sub(r'(?<=[\u0A80-\u0AFF])\s{2,}', ' ', t)
    for a, g in GU_ACRONYMS.items(): t = re.sub(a + r'(?=એ|ની|ના|નો|નું|માં|ને|થી|ને)', g + ' ', t).replace(a, g)   # acronyms the script writer already spelled in Gujarati, fused (એસઓજી): the voice goes silent on them
    def one(m):
        x = m.group(0).replace(',', '')
        if '.' in x: a, b = x.split('.', 1); return f"{gu_words(int(a))} પોઇન્ટ {' '.join(GU_0_99[int(c)] for c in b)}"
        return gu_words(int(x)) if len(x) <= 9 else x
    MON = 'જાન્યુઆરી ફેબ્રુઆરી માર્ચ એપ્રિલ મે જૂન જુલાઈ ઓગસ્ટ સપ્ટેમ્બર ઓક્ટોબર નવેમ્બર ડિસેમ્બર'.split()
    t = re.sub(r'\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b', lambda m: f"{int(m.group(1))} {MON[int(m.group(2)) - 1]} {m.group(3)}" if 1 <= int(m.group(2)) <= 12 else m.group(0), t)
    t = re.sub(r'(\d+)\s*-\s*(\d+)', r'\1 \2', t)          # 2025-26 -> 2025 26 (spoken as two numbers)
    return re.sub(r'\d+(?:,\d+)*(?:\.\d+)?', one, t)

PAUSE = {'sentence': 0.30}   # explicit anchor pauses (s); story boundary = build(gap)
GENERIC_PLACES = {'', 'કાલાવડ', 'કાલાવડ શહેર', 'કાલાવડ પંથક', 'કાલાવડ તાલુકા', 'જામનગર', 'ગુજરાત'}
LOCALITY_NAMES = [
    'રાજકોટ-કાલાવડ રોડ', 'કાલાવડ-રાજકોટ રોડ', 'કાલાવડ-જામનગર રોડ', 'જામનગર-કાલાવડ રોડ',
    'ખોડીયાર પરા', 'વડવાજડી', 'મૂળીલા', 'નિકાવા', 'બેરાજા', 'મોટા વડાળા', 'નાના વડાળા',
    'ખરેડી', 'શિશાંગ', 'આણંદપર', 'ફોફળ', 'ખાનકોટડા', 'પીપર', 'ભગત ખીજડીયા', 'મેટોડા',
    'બાલંભા', 'ધ્રોલ', 'જોડિયા', 'જામજોધપુર', 'લાલપુર', 'ભાણવડ', 'ખંભાળિયા',
    'ગુલાબનગર', 'રણજીતનગર', 'પટેલ કોલોની', 'દિગ્વિજય પ્લોટ', 'બેડી બંદર', 'દરેડ',
    'શીતળા માતાજી', 'કુંભનાથ પરા', 'કાલાવડ માર્કેટ યાર્ડ', 'માર્કેટિંગ યાર્ડ',
]
PIVOT_GENERIC = list(reel_script.NEWSROOM_REF['transitions']['without_village'])
PIVOT_LOCALITY = list(reel_script.NEWSROOM_REF['transitions']['with_village'])

def extract_locality(r, body, ai_loc=''):
    """Pick the most specific village, road, or locality mentioned in the story (never bare 'કાલાવડ' if a specific area exists)."""
    cand = norm(ai_loc)
    if cand and cand not in GENERIC_PLACES and len(cand) <= 36:
        return cand
    hay = ' '.join(filter(None, [r['headline'] if 'headline' in r.keys() else '', r['title'] or '', r['summary'] if 'summary' in r.keys() else '', (body or '')[:2000]]))
    village = reel_script.find_village_name(hay)
    if village:
        return village
    for name in LOCALITY_NAMES:
        if name in hay:
            return name
    m = re.search(r'([\u0A80-\u0AFF]{2,18}(?:\s+[\u0A80-\u0AFF]{2,12})?\s+(?:ગામ|ગામે|રોડ|પરા|વિસ્તાર|ચોક|સોસાયટી|નગર|હાઈવે))', hay)
    if m:
        hit = norm(m.group(1))
        if not any(g in hit for g in ('કાલાવડ પંથક', 'કાલાવડ તાલુકા', 'આ વિસ્તાર', 'સમગ્ર વિસ્તાર', 'તે વિસ્તાર', 'આ ગામ')):
            return hit
    return cand or ''

# Deep (2 Jan 2027, 9:10 PM): NO connectors or transition phrases between stories at all.
# When one story ends, the next starts directly.
CONNECTOR_POOL = []
CONNECTOR_PHRASES = [
    'અન્ય સમાચાર', 'મહત્વના સમાચાર', 'વધુ એક મહત્વપૂર્ણ સમાચાર', 'અન્ય મહત્વના સમાચાર', 'બીજા સમાચાર',
    'આગળના સમાચાર', 'આ અંગે', 'તે અંગે', 'તે ઉપરાંત', 'બીજા મહત્વપૂર્ણ સમાચાર', 'વધુ એક સમાચાર',
    'હવે આગળ વધીએ', 'હવે વધીએ', 'આગળ વધીએ', 'હવે વાત કરીએ', 'પછી વાત કરીએ', 'પહેલા વાત કરીએ',
]
_CONNECTOR_RE = re.compile(r'^\s*(?:' + '|'.join(re.escape(x) for x in sorted(CONNECTOR_PHRASES, key=len, reverse=True)) + r')\s*[.।:!,-]+\s*|^\s*(?:' + '|'.join(re.escape(x) for x in sorted(CONNECTOR_PHRASES, key=len, reverse=True)) + r')\s*$')

def strip_connectors(lines):
    """Drop connector / transition phrases that open a story (from Gemini, the fallback writer or a custom script)."""
    out = []
    for l in lines:
        t = str(l).lstrip('§')
        for _ in range(3):
            n = _CONNECTOR_RE.sub('', t, count=1).strip()
            if n == t.strip(): break
            t = n
        if t.strip(): out.append(t.strip())
    return out

def strip_headline_kalavad(text):
    """Remove leading forms of કાલાવડ from one reel headline part. Keep કાલાવડ-રાજકોટ and મોટાકાલાવડ."""
    original = str(text or '').strip()
    t = original
    pat = re.compile(r'^કાલાવડ(?:માંથી|માંના|માંની|માંનું|માં|ના|ની|નું|નો|ને|થી|નાં|એ|ે)?(?=\s|[:：,|–—]|$)')
    for _ in range(5):
        m = pat.match(t)
        if not m:
            break
        rest = t[m.end():].lstrip(' \t:：,|–—-')
        if m.group(0) == 'કાલાવડ' and rest.startswith('સ્થિત '):
            rest = rest[len('સ્થિત '):].lstrip()
        if not rest:
            break
        t = rest
    return t or original

def automatic_story_has_photo(story):
    """Automatic reels: only real article photos or AI photos, never branded placeholders."""
    kinds = story.get('photo_kinds') or []
    return bool(story.get('photo')) and bool(kinds) and all(k in ('real', 'ai') for k in kinds)

def reel_headline(stories, given=None):
    """Unique short Gujarati headline from this reel's stories. Never the old fixed heading."""
    if given and 'કાલાવડના મુખ્ય સમાચાર' not in given:
        return given
    heads = []
    for st in stories or []:
        h = (st.get('headline') or '').strip()
        if h and h not in heads:
            heads.append(h)
    if not heads:
        return 'કાલાવડના તાજા સમાચાર'
    if len(heads) == 1:
        h = heads[0]
        return h if 'કાલાવડ' in h else 'કાલાવડ: ' + h
    a = heads[0]
    b = heads[1]
    # keep short: first clause of each
    def short(x, n=80):
        x = strip_headline_kalavad(x)
        if len(x) <= n:
            return x
        cut = x[:n + 1]
        sp = cut.rfind(' ')
        # never cut inside a Gujarati word (matras attach to the previous letter)
        return (cut[:sp] if sp > 8 else x[:n]).rstrip(' ,.:;-')
    line = 'કાલાવડ: ' + short(a) + ',' + chr(10) + short(b)
    return line

def transition(k, locality='', first_line='', reel_seed=''):
    """No spoken bridge between stories (Deep, 2 Jan 2027): the next story starts directly."""
    return ''


HEADLINE_TOPICS = [
    # (headline cue, words that show the narration covers that cue)
    ('તળાવ', ('તળાવ',)),
    ('બદલી', ('બદલી', 'વિદાય')),
    ('વિદાય', ('વિદાય', 'બદલી')),
]

def headline_topic_covered(headline, lines):
    """False when the approved headline is about a topic (pond deepening, transfer/farewell) that no spoken line mentions."""
    head = norm(headline)
    spoken = ' '.join((l[0] if isinstance(l, (list, tuple)) else str(l)) for l in lines or [])
    for cue, words in HEADLINE_TOPICS:
        if cue in head and not any(w in spoken for w in words):
            return False
    return True

def align_lines_to_headline(lines, headline, source_text):
    """Make the narration open with the approved headline's main news.
    If no spoken line covers the headline topic, pull the matching sentence from the article (verbatim).
    If a covering line exists but is not first, move it first."""
    head = norm(headline)
    lines = [list(l) if isinstance(l, (list, tuple)) else [l, l] for l in lines or []]
    cues = [(cue, words) for cue, words in HEADLINE_TOPICS if cue in head]
    if not cues:
        return lines
    cue, words = cues[0]
    idx = next((i for i, l in enumerate(lines) if any(w in l[0] for w in words)), None)
    if idx is None:
        src = norm(source_text)
        sents = [x.strip() for x in re.split(r'(?<=[।.!?])\s+|\n+', src) if x.strip()]
        pick = next((x for x in sents if cue in x and 12 <= len(x) <= 220), None)
        if pick:
            pick = spoken_clean(pick)
            pick = re.sub(r'\s*તેમજ\s.*$', '.', pick) if len(pick) > 160 else pick
            lines.insert(0, [pick, pick])
            print('headline alignment: added article sentence for', cue)
    elif idx > 0:
        lines.insert(0, lines.pop(idx))
    return lines

def apply_custom_script(stories, custom_text):
    """Override generated lines with editor-edited Gujarati script from admin Reels tab."""
    txt = (custom_text or '').strip()
    if not txt or not stories:
        return False
    blocks = [b.strip() for b in re.split(r'\n\s*---+\s*\n|\n{2,}', txt) if b.strip()]
    def to_lines(b):
        parts = [norm(x) for x in re.split(r'\n+', b) if norm(x)]
        out_l = []
        for p in parts:
            out_l.extend([norm(s) for s in split_sentences(p) if len(norm(s)) >= 6] or [p])
        return [[x, x] for x in out_l if x]
    if len(blocks) == len(stories):
        for s, b in zip(stories, blocks):
            ls = reel_script.clean_story_lines(to_lines(b))
            if not ls:
                continue
            if not headline_topic_covered(s.get('headline') or '', ls):
                print('custom script for story', s.get('id'), 'does not cover its approved headline; keeping generated narration')
                continue
            s['lines'] = ls
        return True
    all_lines = to_lines(txt)
    if not all_lines:
        return False
    n = len(stories)
    chunk = max(1, (len(all_lines) + n - 1) // n)
    for i, s in enumerate(stories):
        sl = all_lines[i * chunk:(i + 1) * chunk]
        if sl: s['lines'] = sl
    return True

def write_reel_meta(stories, out, segs=None):
    """Save out/script.txt (editable anchor narration) and out/caption.txt (ready-to-post IG Reel caption, no source leaks)."""
    out_dir = os.path.dirname(os.path.abspath(out)) or '.'
    os.makedirs(out_dir, exist_ok=True)
    if segs:
        story_blocks = []
        for name, lines in segs:
            if name.startswith('s'):
                clean = [l.lstrip('§').replace('‖', ' ').replace('  ', ' ').strip() for l in lines if l.strip()]
                if clean: story_blocks.append('\n'.join(clean))
        script_txt = '\n\n---\n\n'.join(story_blocks)
    else:
        script_txt = '\n\n---\n\n'.join('\n'.join(l[0].replace('‖', ' ').strip() for l in s['lines']) for s in stories)
    open(os.path.join(out_dir, 'script.txt'), 'w', encoding='utf8').write(script_txt.strip() + '\n')
    bullets = '\n'.join(f"▪️ {s['headline']}" for s in stories if s.get('headline'))
    locs = []
    for s in stories:
        l = norm(s.get('locality') or s.get('location') or '')
        if l and l not in locs and l not in ('ગુજરાત',): locs.append(l)
    loc_line = ' · '.join(locs[:3]) or 'કાલાવડ, જામનગર'
    caption_txt = reel_script.strip_filler(reel_script.strip_publishers(
        f"🎥 {reel_headline(stories)} | AT THIS TIME KALAVAD\n\n"
        f"{bullets}\n\n"
        f"📍 {loc_line}\n"
        f"🔔 રોજ તાજા સ્થાનિક સમાચાર અને બુલેટિન માટે એટ ધીસ ટાઈમ કાલાવડને ફોલો કરો\n"
        f"💬 તમારા વિસ્તારના સમાચાર કોમેન્ટમાં જણાવો\n\n"
        f"#Kalavad #કાલાવડ #AtThisTimeKalavad #Jamnagar #SaurashtraNews #KalavadNews #GujaratNews #LocalNews"
    ))
    open(os.path.join(out_dir, 'caption.txt'), 'w', encoding='utf8').write(caption_txt.strip() + '\n')

def line_kind(name, i, line):
    if name == 'greet': return 'greet'
    if name == 'outro': return 'outro'
    if line.startswith('§'): return 'transition'
    if i <= 1: return 'headline'
    return 'fact' if re.search(r'\d', line) else 'body'

def silence(path, sec):
    sh(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', f'{sec:.2f}', path]); return path

def seg_audio(name, lines, work, provider):
    """One bulletin part. Lines may carry '§' (transition, no fact) and '‖' (explicit pause marker from the script writer).
    edge-tts: each sentence is voiced separately with its own rate/pitch (energetic open, measured facts with numbers,
    steady close) and joined with explicit pauses. Gemini TTS: one call with role direction ('read as a Gujarati TV news
    anchor ...'); the markers become paragraph breaks, which it reads as pauses."""
    kinds = [line_kind(name, i, l) for i, l in enumerate(lines)]
    spoken = [speakable(l.lstrip('§').strip()) for l in lines]
    out = os.path.join(work, f'{name}.wav')
    role = 'greet' if name == 'greet' else 'outro' if name == 'outro' else 'story'
    if provider == 'gemini':
        text = '\n\n'.join(x.replace('‖', '\n\n') for x in spoken)
        return out, 'gemini:' + tts.gemini(text, out, role=role)
    if provider == 'elevenlabs':
        mp3 = os.path.join(work, f'{name}.mp3')
        # Trailing dummy word lets ElevenLabs finish the real last word and decay, instead of cutting mid-vowel.
        import voice_tail
        # Chosen anchor voice (voice_option_2_purna.mp3, Deep 2 Jan 2027): Purna eleven_v3 at speed 1.20, then the clip's own
        # crisp rubberband stretch of 1.1329x with NO pitch shift and no EQ. The clip used no trailing dummy word.
        text = ' '.join(x.replace('‖', ' ... ') for x in spoken)
        dummy = os.environ.get('VOICE_DUMMY', '0') == '1'
        tts.elevenlabs(voice_tail.with_dummy(text) if dummy else text, mp3)
        tempo = float(os.environ.get('VOICE_TEMPO', '1.1329'))
        pitch_st = float(os.environ.get('VOICE_PITCH_ST', '0'))
        pitch_ratio = 2.0 ** (pitch_st / 12.0)
        raw = os.path.join(work, f'{name}.raw24.wav')
        sh(['ffmpeg', '-v', 'error', '-y', '-i', mp3, '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', raw])
        trimmed = os.path.join(work, f'{name}.trim.wav')
        if dummy:
            info = voice_tail.drop_dummy_and_pad(raw, trimmed, tail=0.0)
            print(f'[voice-tail] {name}: {info}', flush=True)
        else:
            info = {'cut': False}
            sh(['cp', raw, trimmed])
        voice_tail.trim_like_sample(trimmed, trimmed)
        af_parts = []
        if abs(tempo - 1.0) > 0.005 or abs(pitch_st) > 0.05:
            af_parts.append(f'rubberband=tempo={tempo:.5f}:pitch={pitch_ratio:.5f}:formant=preserved:transients=crisp:phase=independent')  # default rubberband smears word endings into an echo
        if os.environ.get('VOICE_EQ', '0') == '1':
            af_parts.append('highpass=f=85,equalizer=f=220:t=q:w=1.2:g=2.5,equalizer=f=4800:t=q:w=1.5:g=-3.5,highshelf=f=7000:g=-3.0,alimiter=limit=0.95')
        stretched = os.path.join(work, f'{name}.stretch.wav')
        cmd = ['ffmpeg', '-v', 'error', '-y', '-i', trimmed]
        if af_parts: cmd += ['-af', ','.join(af_parts)]
        cmd += ['-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', stretched]
        sh(cmd)
        voice_tail.trim_like_sample(stretched, out)
        return out, 'elevenlabs'
    # edge-tts, the way the very first anchor reel (Dec 4) was voiced: ONE call for the whole bulletin part, gu-IN-DhwaniNeural at +12%, so the
    # sentences flow with the engine's own natural punctuation pauses (no chopped per-sentence takes). A small pitch lift + a light treble shelf
    # makes the voice a little thinner / brighter (EDGE_PITCH, default +8Hz; 0 = original timbre).
    rate = os.environ.get('EDGE_RATE', '+22%'); pitch = os.environ.get('EDGE_PITCH', '+8Hz')
    mp3 = os.path.join(work, f'{name}.mp3')
    subs = tts.edge(' '.join(re.sub(r'\s*‖\s*', ', ', x) for x in spoken), mp3, rate=rate, pitch=pitch)
    # Fast, fluent delivery: the engine leaves ~0.9 s of dead air at sentence ends and multi-second gaps at paragraph ends.
    # Squeeze every pause longer than ~0.13 s down to 0.13 s and trim the lead-in / trailing silence of the part, so the only
    # gap between parts is the story gap (build gap, 0.2 s). Sentence marks are moved by exactly what was cut.
    raw = os.path.join(work, f'{name}.raw.wav')
    sh(['ffmpeg', '-v', 'error', '-y', '-i', mp3, '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', raw])
    cuts = _squeeze_pauses(raw, os.path.join(work, f'{name}.sq.wav'), sent_starts=[x['t'] for x in subs[1:]])
    def squeezed(t):
        r = 0.0
        for a, b in cuts:
            if t >= b: r += b - a
            elif t > a: r += t - a
        return max(0.0, t - r)
    json.dump([{**x, 't': squeezed(x['t'])} for x in subs], open(os.path.join(work, f'{name}.subs.json'), 'w'), ensure_ascii=False)
    sh(['ffmpeg', '-v', 'error', '-y', '-i', os.path.join(work, f'{name}.sq.wav'), '-af', 'highpass=f=110,equalizer=f=3200:t=h:w=1800:g=2.5,alimiter=limit=0.95', '-ar', '24000', '-ac', '1', out])
    return out, 'edge'

def _squeeze_pauses(src, dst, thr_db=-40.0, keep=None, lead=0.03, tail=0.04, hop=0.01, sr=24000, sent_starts=()):
    """Broadcast pause control inside a voice part (rate/pitch untouched): a pause that ends at a sentence boundary
    (edge-tts SentenceBoundary) is cut to EDGE_PAUSE_SENTENCE (default 0.20 s), any other pause (comma / clause / '‖')
    to EDGE_PAUSE_CLAUSE (default 0.08 s); the story break itself is the build gap (REEL_GAP, 0.8 s, where the sting plays).
    EDGE_PAUSE=<s> restores the old uniform squeeze. Leading/trailing silence is trimmed.
    Returns the removed intervals [(start, end)] in seconds of the input, for remapping caption times."""
    import numpy as np
    legacy = os.environ.get('EDGE_PAUSE')
    if keep is None and legacy: keep = float(legacy)
    p_cl = float(os.environ.get('EDGE_PAUSE_CLAUSE', '0.08')); p_se = float(os.environ.get('EDGE_PAUSE_SENTENCE', '0.20'))
    def target(a, b):
        if keep is not None: return keep
        return p_se if any(a * hop - 0.15 <= t <= b * hop + 0.3 for t in sent_starts) else p_cl
    pcm = subprocess.run(['ffmpeg', '-v', 'error', '-i', src, '-f', 'f32le', '-ac', '1', '-ar', str(sr), '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(pcm, np.float32)
    n = int(sr * hop); m = len(x) // n
    db = 20 * np.log10(np.sqrt((x[:m * n].reshape(m, n) ** 2).mean(1) + 1e-12))
    low = db < thr_db
    runs, st = [], None
    for i, v in enumerate(low):
        if v and st is None: st = i
        if not v and st is not None: runs.append((st, i)); st = None
    if st is not None: runs.append((st, m))
    sf = np.where(~low)[0]
    cuts = []
    if len(sf):
        first, last = int(sf[0]), int(sf[-1]) + 1
        for a, b in runs:
            if a <= first or b >= last: continue
            k_ = target(a, b)
            if (b - a) * hop > k_ + 0.02: cuts.append((a * hop + 0.6 * k_, b * hop - 0.4 * k_))
        if first * hop > lead: cuts.append((0.0, first * hop - lead))
        if (m - last) * hop > tail: cuts.append((last * hop + tail, len(x) / sr))
    cuts.sort()
    parts, prev = [], 0
    for a, b in cuts:
        parts.append(x[prev:int(a * sr)]); prev = int(b * sr)
    parts.append(x[prev:])
    y = np.concatenate(parts) if parts else x
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '1', '-ar', str(sr), '-i', '-', '-c:a', 'pcm_s16le', dst], input=y.astype(np.float32).tobytes(), check=True)
    return cuts


def voice_segments(segs, work):
    """One voice for the whole bulletin. TTS_PROVIDER=auto (default) / elevenlabs: ElevenLabs (Kanika, eleven_v3) first whenever the key is
    set and the month still has the characters (tts.el_ok); edge-tts gu-IN-DhwaniNeural only as the fallback (ElevenLabs error / quota used up).
    TTS_PROVIDER=gemini opts into Gemini TTS (edge fallback); TTS_PROVIDER=edge forces edge-tts."""
    prov_cfg = tts.provider()
    order = ['gemini', 'edge'] if prov_cfg == 'gemini' and os.environ.get('GEMINI_API_KEY') else ['edge']
    need = sum(len(' '.join(l)) for _, l in segs) * 1.1
    if prov_cfg in ('auto', 'elevenlabs') and os.environ.get('ELEVENLABS_API_KEY') and tts.el_ok(int(need)):
        order = ['elevenlabs'] + order
    for prov in order:
        try: return [seg_audio(n, l, work, prov) for n, l in segs]
        except Exception as e: print(f'{prov} TTS failed ({str(e)[:120]}); trying the next provider')
    raise RuntimeError('no TTS provider worked')

def sentence_times(path, lines):
    """Sentence starts from the longest pauses (silencedetect); proportional to text length when pauses are missing."""
    dur = wav_dur(path); n = len(lines)
    sp = os.path.splitext(path)[0] + '.subs.json'
    if os.path.exists(sp):   # edge-tts reported its own sentence boundaries: exact caption timing
        try:
            sb = json.load(open(sp))
            if len(sb) == n and all(x['t'] < dur for x in sb):
                st = [x['t'] for x in sb]; en = st[1:] + [dur]
                return [{'t': a, 'd': b - a, 'text': l} for a, b, l in zip(st, en, lines)], dur, True
        except Exception: pass
    log = sh(['ffmpeg', '-hide_banner', '-i', path, '-af', 'silencedetect=noise=-35dB:d=0.22', '-f', 'null', '-'])
    st = [float(x) for x in re.findall(r'silence_start: ([\d.]+)', log)]; en = [float(x) for x in re.findall(r'silence_end: ([\d.]+)', log)]
    gaps = [(e - s, s, e) for s, e in zip(st, en) if 0.3 < s and e < dur - 0.2]
    if n > 1 and len(gaps) >= n - 1:
        cuts = sorted(g[2] - 0.05 for g in sorted(gaps, reverse=True)[:n - 1]); found = True
    else:
        tot = sum(len(l) for l in lines); acc = 0; cuts = []
        for l in lines[:-1]: acc += len(l); cuts.append(dur * acc / tot)
        found = n == 1
    starts = [0.0] + cuts; ends = cuts + [dur]
    return [{'t': a, 'd': b - a, 'text': l} for a, b, l in zip(starts, ends, lines)], dur, found

_T0 = time.time()
def _elapsed():
    e = int(time.time() - _T0); return f'{e // 60:02d}:{e % 60:02d}'

def sh_live(cmd, **kw):
    """Like sh(), but the child's output streams straight to our stdout (progress visible live in CI logs)."""
    r = subprocess.run(cmd, **kw)
    if r.returncode: raise RuntimeError(f'{os.path.basename(str(cmd[1] if len(cmd) > 1 else cmd[0]))} failed (exit {r.returncode})')
    return ''

def finish_prepared(work, shards):
    """REEL_PHASE=finish: the parallel GFPGAN shards are done; join them and run music + compositing exactly as build() does."""
    import lipsync_v2
    st = json.load(open(os.path.join(work, 'prepare_state.json'), encoding='utf8'))
    job_stories, ticker, out, anchor_png = st['job_stories'], st['ticker'], st['out'], st['anchor_png']
    stills, bumper, timeline, t, prov, pdir = st['stills'], st['bumper'], st['timeline'], st['t'], set(st['prov']), st['pdir']
    t0 = time.time()
    talk = os.path.join(work, 'anchor_talk.mp4'); live = True
    lipsync_v2.assemble(pdir, talk, shards)
    pm = json.load(open(os.path.join(pdir, 'meta.json')))
    meta = {k: pm[k] for k in ('head_top', 'face_x', 'chin_y', 'neck_pivot')}; meta['eyes'] = []; meta['framing'] = pm.get('framing')
    rep = 'v3'
    voice = os.path.join(work, 'voice_full.wav')
    t1 = t2 = t3 = time.time()
    kal = st['kal']
    print(f'[{_elapsed()}] lip-sync assembled; music + compositing', flush=True)
    # broadcast audio: rotating royalty-free news bed (assets/music, self-synthesised), sidechain-ducked ~18 dB under the voice,
    # rising in the intro/outro; whoosh/metal sting at every story break; two-pass loudness normalisation to -14 LUFS / -1 dBTP
    total = bumper + t + 1.5; mix = os.path.join(work, 'mix.wav')
    stings = [round(bumper + s['start'] - float(os.environ.get('REEL_STING_LEAD', '0.7')), 3) for s in timeline[1:]]
    mjob = {'voice': voice, 'out': mix, 'offset': bumper, 'total': round(total, 3), 'stings': stings,
            'seed': '-'.join(str(s.get('id', s.get('headline', ''))) for s in job_stories) + date_gu(), 'work': work}
    mj = os.path.join(work, 'music_job.json'); json.dump(mjob, open(mj, 'w'), ensure_ascii=False)
    print(sh([sys.executable, os.path.join(HERE, 'music.py'), 'mix', mj]).strip()[-600:])
    seg_starts = [bumper + s['start'] for s in timeline]
    auto = [1.6, seg_starts[0] + 2.5] + [s + 4.0 for s in seg_starts[1:-1]] + [seg_starts[-1] + 2.5]
    job = {'style': os.environ.get('BULLETIN_STYLE', 'v3'),   # v3 = crimson poster (default), v2 = navy studio
           'date_gu': date_gu(), 'handle': '@at_this_time_kalavad', 'bumper_sec': bumper, 'timeline': timeline,
           'title': reel_headline(job_stories),
           'stories': [{k: s.get(k) for k in ('photo', 'photos', 'photo_kinds', 'headline', 'kicker', 'hook', 'tag', 'location', 'accent', 'date_gu')} for s in job_stories],
           'ticker': ticker or [s['headline'] for s in job_stories], 'voice': voice, 'audio': mix,
           'anchor': {'video': talk, 'matte': os.path.splitext(anchor_png)[0] + '-matte.png', **({'matte_video': os.path.splitext(talk)[0] + '-matte.mp4'} if live else {}),
                      **{k: meta[k] for k in ('head_top', 'face_x', 'chin_y', 'neck_pivot', 'eyes')}, **({'framing': meta['framing']} if meta.get('framing') else {})},
           'anchor_top_y': meta.get('anchor_top_y', 880), 'out': out, 'stills': sorted(set(list(stills) + auto)),
           'stills_prefix': os.path.splitext(out)[0] + '-still-'}
    if rep == 'v3' and meta.get('framing') != 'box':   # cut-out reporter: ~33% of the frame width, tucked into the bottom-left corner of the media area
        job.update({'pip_h': 440, 'pip_cx': 180, 'lift_cards': True})
    if os.environ.get('REEL_FOOTER_IMAGE'):   # Ads hook: footer band stamped over the bottom of every frame (see bulletin_compose.py)
        job['footer'] = {'image': footer_file(os.environ['REEL_FOOTER_IMAGE'], work), **({'y': int(os.environ['REEL_FOOTER_Y'])} if os.environ.get('REEL_FOOTER_Y') else {})}
    jp = os.path.join(work, 'bulletin_job.json'); json.dump(job, open(jp, 'w'), ensure_ascii=False, indent=1)
    sh([sys.executable, os.path.join(HERE, 'bulletin_compose.py'), jp])
    t4 = time.time()
    contact_sheet(job['stills_prefix'], os.path.splitext(out)[0] + '-contact.jpg')
    return {'voice': '+'.join(sorted(prov)), 'secs': {'tts': round(t1 - t0), 'lipsync': round(t2 - t1), 'restore': round(t3 - t2),
            'compose': round(t4 - t3), 'total': round(t4 - t0)}, 'duration': round(total, 1)}

def build(job_stories, ticker, out, anchor_png, stills=(), work=None, gap=None, bumper=3.6):
    t0 = time.time(); work = work or os.path.dirname(os.path.abspath(out)); os.makedirs(work, exist_ok=True)
    if gap is None: gap = float(os.environ.get('REEL_GAP', '0.6'))   # story break between bulletin parts (0.60 s as in the approved sample_v3f)   # story break between bulletin parts: the whoosh/sting + wipe play here
    meta = json.load(open(os.path.splitext(anchor_png)[0] + '.json'))
    kal = all(s.get('kalavad_primary') for s in job_stories)
    flow = os.environ.get('ANCHOR_FLOW', '1') != '0'   # news-anchor cadence: spoken transitions + per-line prosody + explicit pauses
    # Connectors rotate from reel to reel: seed = IST date + this reel's story ids.
    reel_seed = datetime.datetime.now(IST).strftime('%Y-%m-%d') + ':' + ','.join(str(s.get('id')) for s in job_stories)
    def _story_lines(k, s):
        ls = strip_connectors([l[0] for l in reel_script.clean_story_lines(s['lines'])])
        br = transition(k, s.get('locality') or s.get('location'), ls[0] if ls else '', reel_seed) if (flow and len(job_stories) > 1) else ''
        return ([('§' + br)] if br else []) + ls
    segs = ([('greet', GREET_K if kal else GREET)] +
            [(f"s{k + 1}", _story_lines(k, s)) for k, s in enumerate(job_stories)] + [('outro', OUTRO_K if kal else OUTRO)])
    write_reel_meta(job_stories, out, segs)
    timeline = []; t = 0.0; parts = []; prov = set()
    for (name, lines), (p, pv) in zip(segs, voice_segments(segs, work)):
        prov.add(pv)
        sents, d, found = sentence_times(p, [l.lstrip('§').replace('‖', ' ').replace('  ', ' ') for l in lines])
        timeline.append({'name': name, 'start': t, 'dur': d, 'breaks_found': found, 'sentences': [{**s, 't': s['t'] + t} for s in sents]})
        if os.environ.get('REEL_SMOOTH', '1') != '0':   # smooth style: 15 ms fade-out at each part's end so it meets the story-break silence without a step
            pf = os.path.splitext(p)[0] + '.fade.wav'
            sh(['ffmpeg', '-v', 'error', '-y', '-i', p, '-af', f'afade=t=out:st={max(0.0, d - 0.015):.4f}:d=0.015', pf]); p = pf
        parts.append(p); t += d + gap
    t -= gap   # no break after the outro
    sil = os.path.join(work, 'gap.wav'); sh(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'anullsrc=r=24000:cl=mono', '-t', str(gap), sil])
    lst = os.path.join(work, 'voice.txt'); open(lst, 'w').write(''.join(f"file '{os.path.abspath(x)}'\n" + (f"file '{os.path.abspath(sil)}'\n" if j < len(parts) - 1 else '') for j, x in enumerate(parts)))
    voice = os.path.join(work, 'voice_full.wav'); sh(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-ar', '24000', '-ac', '1', voice])
    v16 = os.path.join(work, 'voice16.wav'); sh(['ffmpeg', '-v', 'error', '-y', '-i', voice, '-ar', '16000', '-ac', '1', v16])
    t1 = time.time()
    talk = os.path.join(work, 'anchor_talk.mp4')
    pdir = os.environ.get('PRESENTER_DIR', os.path.join(HERE, 'assets', 'presenter-v2'))
    rep = os.environ.get('REPORTER', 'v3')   # v3 (default) = seated desk anchor with the KALAVAD laptop (assets/presenter-v3), v2 = cut-out presenter, v1 = still portrait
    if rep == 'v3' and not os.environ.get('PRESENTER_DIR'): pdir = os.path.join(HERE, 'assets', 'presenter-v4-pingpong')   # ping-pong of presenter-v4: loop wrap and turnaround are consecutive frames, so the anchor does not jump   # v4 = realistic Indian woman desk anchor (28 Dec 2026); presenter-v3 kept as fallback
    if rep == 'v3' and not os.path.exists(os.path.join(pdir, 'meta.json')): pdir = os.path.join(HERE, 'assets', 'presenter-v3')
    live = rep in ('v2', 'v3') and os.path.exists(os.path.join(pdir, 'meta.json'))
    phase = os.environ.get('REEL_PHASE', '')   # '' = whole render in one job; 'prepare' = stop after Wav2Lip (GFPGAN runs in parallel shard jobs); 'finish' = resume after the shards
    if live:   # reporter v2: filmed presenter loop, Wav2Lip mouth region only + GFPGAN, per-frame alpha
        if phase == 'prepare':
            print(f'[{_elapsed()}] voice ready ({t:.1f}s of speech); Wav2Lip starting', flush=True)
            sh_live([sys.executable, os.path.join(HERE, 'lipsync_v2.py'), 'prepare', v16, pdir, talk])
            json.dump({'job_stories': job_stories, 'ticker': ticker, 'out': os.path.abspath(out), 'anchor_png': anchor_png, 'stills': list(stills),
                       'bumper': bumper, 'timeline': timeline, 't': t, 'prov': sorted(prov), 'pdir': pdir, 'kal': kal,
                       'tts_s': round(t1 - t0)}, open(os.path.join(work, 'prepare_state.json'), 'w'), ensure_ascii=False)
            print(f'[{_elapsed()}] prepare done: Wav2Lip frames written, waiting for parallel GFPGAN shards', flush=True)
            return {'prepared': True, 'work': work, 'voice_secs': round(t, 1)}
        sh_live([sys.executable, os.path.join(HERE, 'lipsync_v2.py'), v16, pdir, talk])
        pm = json.load(open(os.path.join(pdir, 'meta.json')))
        meta = {k: pm[k] for k in ('head_top', 'face_x', 'chin_y', 'neck_pivot')}; meta['eyes'] = []; meta['framing'] = pm.get('framing')
        t2 = t3 = time.time()
    else:      # reporter v1: still portrait + procedural blinks / head motion
        w2l = os.environ.get('WAV2LIP_DIR', os.path.join(HERE, 'Wav2Lip')); lips = os.path.join(work, 'lipsync.mp4')
        sh([sys.executable, 'inference.py', '--checkpoint_path', 'checkpoints/wav2lip_gan.pth', '--face', os.path.abspath(anchor_png), '--audio', v16,
            '--outfile', lips, '--static', 'True', '--fps', '25', '--pads', '0', '15', '0', '0', '--resize_factor', '1', '--wav2lip_batch_size', '64'], cwd=w2l)
        t2 = time.time()
        sh([sys.executable, os.path.join(HERE, 'restore.py'), lips, talk, meta['landmarks']], env={**os.environ, 'BASE_IMAGE': os.path.abspath(anchor_png)})
        t3 = time.time()
    # broadcast audio: rotating royalty-free news bed (assets/music, self-synthesised), sidechain-ducked ~18 dB under the voice,
    # rising in the intro/outro; whoosh/metal sting at every story break; two-pass loudness normalisation to -14 LUFS / -1 dBTP
    total = bumper + t + 1.5; mix = os.path.join(work, 'mix.wav')
    stings = [round(bumper + s['start'] - float(os.environ.get('REEL_STING_LEAD', '0.7')), 3) for s in timeline[1:]]
    mjob = {'voice': voice, 'out': mix, 'offset': bumper, 'total': round(total, 3), 'stings': stings,
            'seed': '-'.join(str(s.get('id', s.get('headline', ''))) for s in job_stories) + date_gu(), 'work': work}
    mj = os.path.join(work, 'music_job.json'); json.dump(mjob, open(mj, 'w'), ensure_ascii=False)
    print(sh([sys.executable, os.path.join(HERE, 'music.py'), 'mix', mj]).strip()[-600:])
    seg_starts = [bumper + s['start'] for s in timeline]
    auto = [1.6, seg_starts[0] + 2.5] + [s + 4.0 for s in seg_starts[1:-1]] + [seg_starts[-1] + 2.5]
    job = {'style': os.environ.get('BULLETIN_STYLE', 'v3'),   # v3 = crimson poster (default), v2 = navy studio
           'date_gu': date_gu(), 'handle': '@at_this_time_kalavad', 'bumper_sec': bumper, 'timeline': timeline,
           'title': reel_headline(job_stories),
           'stories': [{k: s.get(k) for k in ('photo', 'photos', 'photo_kinds', 'headline', 'kicker', 'hook', 'tag', 'location', 'accent', 'date_gu')} for s in job_stories],
           'ticker': ticker or [s['headline'] for s in job_stories], 'voice': voice, 'audio': mix,
           'anchor': {'video': talk, 'matte': os.path.splitext(anchor_png)[0] + '-matte.png', **({'matte_video': os.path.splitext(talk)[0] + '-matte.mp4'} if live else {}),
                      **{k: meta[k] for k in ('head_top', 'face_x', 'chin_y', 'neck_pivot', 'eyes')}, **({'framing': meta['framing']} if meta.get('framing') else {})},
           'anchor_top_y': meta.get('anchor_top_y', 880), 'out': out, 'stills': sorted(set(list(stills) + auto)),
           'stills_prefix': os.path.splitext(out)[0] + '-still-'}
    if rep == 'v3' and meta.get('framing') != 'box':   # cut-out reporter: ~33% of the frame width, tucked into the bottom-left corner of the media area
        job.update({'pip_h': 440, 'pip_cx': 180, 'lift_cards': True})
    if os.environ.get('REEL_FOOTER_IMAGE'):   # Ads hook: footer band stamped over the bottom of every frame (see bulletin_compose.py)
        job['footer'] = {'image': footer_file(os.environ['REEL_FOOTER_IMAGE'], work), **({'y': int(os.environ['REEL_FOOTER_Y'])} if os.environ.get('REEL_FOOTER_Y') else {})}
    jp = os.path.join(work, 'bulletin_job.json'); json.dump(job, open(jp, 'w'), ensure_ascii=False, indent=1)
    sh([sys.executable, os.path.join(HERE, 'bulletin_compose.py'), jp])
    t4 = time.time()
    contact_sheet(job['stills_prefix'], os.path.splitext(out)[0] + '-contact.jpg')
    return {'voice': '+'.join(sorted(prov)), 'secs': {'tts': round(t1 - t0), 'lipsync': round(t2 - t1), 'restore': round(t3 - t2),
            'compose': round(t4 - t3), 'total': round(t4 - t0)}, 'duration': round(total, 1)}

def footer_file(src, work):
    if not src.startswith('https://'): return src
    f = os.path.join(work, 'footer-band' + (os.path.splitext(src.split('?')[0])[1] or '.png'))
    urllib.request.urlretrieve(src, f); return f

def contact_sheet(prefix, out, cols=4):
    from PIL import Image
    import glob
    fs = sorted(glob.glob(prefix + '*.jpg'))
    if not fs: return
    ims = [Image.open(f).resize((270, 480)) for f in fs]; rows = (len(ims) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * 270 + (cols + 1) * 8, rows * 480 + (rows + 1) * 8), (20, 20, 24))
    for k, im in enumerate(ims): sheet.paste(im, (8 + (k % cols) * 278, 8 + (k // cols) * 488))
    sheet.save(out, quality=88)

def backfill(c, have, need):
    """Add more Kalavad-primary stories with a real article until we have `need` rows (portal batch rule)."""
    have_ids = {r['id'] for r in have}
    extra = []
    for _s, kal, _f, r in candidates(c):
        if len(have) + len(extra) >= need: break
        if r['id'] in have_ids or not kal or usable_text(r) < 40: continue
        if not story_photos(r) and not branded_photos_available(r): continue
        extra.append(r); have_ids.add(r['id'])
    return have + extra

def run(ids=None, count=5, out='out/bulletin.mp4', anchor=None, stills=(), work=None):
    c, db = _db()
    target = max(4, min(5, count or 5))
    exact = bool(ids) and os.environ.get('BULLETIN_EXACT') == '1'   # admin selection: these stories, this order, no filters/backfill
    if exact: return run_exact(c, ids, out, anchor, stills, work)
    # Automatic bulletins: verify against Supabase before initial selection, explicit ids, backfill or ticker.
    from reel_selection_gate import VerifiedConnection
    def reel_eligible(r):
        if ids: return True  # fully checked below
        text = ' '.join([r['title'] or '', r['headline'] or '', r['summary'] or ''])
        if usable_text(r) < 40: return False
        # Save AI calls: existing bulletin rules already exclude these stories.
        if (r['category'] or '') == 'Crime' or re.search(SENSITIVE, text, re.I): return False
        if os.environ.get('BULLETIN_MODE', 'kalavad') == 'kalavad' and not kalavad_primary(r): return False
        return True
    c = VerifiedConnection(c, eligible=reel_eligible)
    if ids: rows, ticker = by_ids(c, ids), []
    elif os.environ.get('BULLETIN_MODE', 'kalavad') == 'kalavad': rows, ticker = pick_kalavad(c, max(4, min(6, count or 5)))
    else: rows, ticker = pick(c, count)
    # Live 24h Kalavad window: keep stories with usable copy; sparse posts are scripted without repeating lines.
    rows = [r for r in rows if usable_text(r) >= 40 and (story_photos(r) or branded_photos_available(r))]
    if len(rows) < target:
        rows = backfill(c, rows, target)
    if len(rows) < 2: raise SystemExit(f'only {len(rows)} usable stories (fresh 24h Kalavad copy, image)')
    work = work or os.path.join('/tmp', f'bulletin-{int(time.time())}'); os.makedirs(work, exist_ok=True)
    os.makedirs(os.path.dirname(os.path.abspath(out)) or '.', exist_ok=True)
    stories = []
    for r in rows:
        try: s = story_segment(r, kalavad_primary(r), work)
        except Exception as e: print('skip', r['id'], str(e)[:100]); continue
        if not automatic_story_has_photo(s):
            print('skip', r['id'], '(no real or AI photo; automatic reels never use branded placeholders)'); continue
        if len(s['lines']) >= 1: stories.append(s)
        else: print('skip', r['id'], '(could not write a fact-checked script)')
    if len(stories) < target:
        more = backfill(c, list(rows), target + 3)
        seen = {s['id'] for s in stories}
        for r in more:
            if r['id'] in seen: continue
            try: s = story_segment(r, kalavad_primary(r), work)
            except Exception as e: print('skip', r['id'], str(e)[:100]); continue
            if not automatic_story_has_photo(s):
                print('skip', r['id'], '(no real or AI photo; automatic reels never use branded placeholders)'); continue
            if len(s['lines']) >= 1:
                stories.append(s); seen.add(r['id'])
            if len(stories) >= target: break
    if len(stories) < 2: raise SystemExit(f'only {len(stories)} stories produced a script')
    if not ticker:
        _, ticker = pick(c, count); ticker = [t for t in ticker if t not in {s['headline'] for s in stories}][:5]
    factcheck_md(stories, ticker, os.path.splitext(out)[0] + '-factcheck.md')
    json.dump(stories, open(os.path.join(work, 'stories.json'), 'w'), ensure_ascii=False, indent=1)
    res = build(stories, ticker, out, anchor or os.path.join(HERE, 'assets', 'anchor-female-v2.png'), stills, work)
    res.update({'out': out, 'stories': [s['id'] for s in stories]}); return res

def run_exact(c, ids, out, anchor=None, stills=(), work=None):
    """Bulletin of exactly the selected stories, in the selected order (admin 'Make reel'). A story is only dropped when it has no
    usable photo at all or no fact-checkable sentence; the run fails if none is left."""
    rows = by_ids(c, ids)
    work = work or os.path.join('/tmp', f'bulletin-{int(time.time())}'); os.makedirs(work, exist_ok=True)
    os.makedirs(os.path.dirname(os.path.abspath(out)) or '.', exist_ok=True)
    stories, skipped = [], []
    for r in rows:
        try: s = story_segment(r, kalavad_primary(r), work)
        except Exception as e:
            print('story', r['id'], 'segment error:', str(e)[:120]); skipped.append(r['id']); continue
        if s['lines']: stories.append(s)
        else:
            head = norm(r['headline'] or r['title']); summ = norm(r['summary'] or r['description'] or '')
            s['lines'] = reel_script.dedupe_story_lines([[spoken_clean(x), x] for x in reel_script.dedupe_spoken_lines([head, summ]) if x])
            if s['lines']: stories.append(s)
            else: print('skip', r['id'], '(could not write a fact-checked script)'); skipped.append(r['id'])
    if not stories: raise SystemExit(f'none of the selected stories could be scripted ({",".join(map(str, skipped))})')
    if skipped: print('skipped (no photo / no checkable text):', skipped)
    custom_txt = os.environ.get('CUSTOM_SCRIPT', '').strip()
    if not custom_txt and os.environ.get('CUSTOM_SCRIPT_FILE') and os.path.exists(os.environ['CUSTOM_SCRIPT_FILE']):
        custom_txt = open(os.environ['CUSTOM_SCRIPT_FILE'], encoding='utf8').read().strip()
    if custom_txt and apply_custom_script(stories, custom_txt):
        print('applied editor custom script across', len(stories), 'stories')
    factcheck_md(stories, [], os.path.splitext(out)[0] + '-factcheck.md')
    json.dump(stories, open(os.path.join(work, 'stories.json'), 'w'), ensure_ascii=False, indent=1)
    res = build(stories, [s['headline'] for s in stories], out, anchor or os.path.join(HERE, 'assets', 'anchor-female-v2.png'), stills, work)
    res.update({'out': out, 'stories': [s['id'] for s in stories], 'skipped': skipped}); return res
