#!/usr/bin/env python3
"""AI anchor reel (9:16, 1080x1920, 30fps, H.264 + AAC) for one story.

  python tools/anchor-reel/make_reel.py --story-id 4942 --out data/frames/4942-anchor.mp4
  python tools/anchor-reel/make_reel.py --job job.json --out reel.mp4     # explicit facts/photos
  python tools/anchor-reel/make_reel.py --bulletin --out out/bulletin.mp4                 # daily bulletin, auto top 5
  python tools/anchor-reel/make_reel.py --bulletin --stories 4487,4486,4968 --out b.mp4  # bulletin of these story ids (in this order)

Steps: Gujarati anchor script (Gemini, facts only; extractive fallback) -> TTS (ElevenLabs if
ELEVENLABS_API_KEY else edge-tts) -> Wav2Lip lip-sync on the fictional anchor portrait -> GFPGAN face
restore -> composite (story photo Ken Burns window, anchor cut-out, brand mark, red lower third,
ticker, burned-in Gujarati captions). The news source is never named on screen or in the script.
Heavy (CPU ~6-15 min per reel), so it only runs when asked: never from the 15-minute Pages cycle.
"""
import os, re, sys, json, time, sqlite3, argparse, subprocess, urllib.request, html
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
import tts

INTRO = 'નમસ્કાર, આ છે એટ ધીસ ટાઈમ કાલાવડ ન્યૂઝ.'
OUTRO = 'વધુ સમાચાર માટે જોતા રહો, એટ ધીસ ટાઈમ કાલાવડ.'
SOURCES = r'(divya ?bhaskar|sandesh|gujarat ?samachar|abp|asmita|tv9|news18|zee|times of india|toi|dd news|gstv|vtv|bhaskar|દિવ્ય ભાસ્કર|સંદેશ|ગુજરાત સમાચાર)'

def sh(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode: raise RuntimeError(f'{cmd[0]} failed: {r.stderr[-800:]}')
    return r.stdout

def article_text(url):
    """Best effort: paragraphs of the original article, used only as facts for the script."""
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120 Safari/537.36'})
        s = urllib.request.urlopen(req, timeout=15).read().decode('utf8', 'ignore')
        ps = [html.unescape(re.sub(r'<[^>]+>', '', p)).strip() for p in re.findall(r'<p[^>]*>(.*?)</p>', s, re.S)]
        ps = [p for p in ps if len(p) > 60 and re.search(r'[\u0A80-\u0AFF]', p)]
        return '\n'.join(ps)[:5000]
    except Exception:
        return ''

def from_db(sid):
    db = os.path.join(os.environ.get('DATA_DIR', os.path.join(ROOT, 'data')), 'app.db')
    c = sqlite3.connect(db); c.row_factory = sqlite3.Row
    r = c.execute('select p.headline, p.summary, p.keywords, p.category, i.title, i.link, i.description, i.image_url, i.image_orig, i.image_src '
                  'from items i left join posts p on p.item_id=i.id where i.id=? order by p.id desc limit 1', (sid,)).fetchone()
    if not r: sys.exit(f'story {sid} not found in {db}')
    kws = json.loads(r['keywords'] or '[]')
    media = os.path.join(os.path.dirname(db), 'media', os.path.basename(r['image_url'] or ''))
    pages = os.environ.get('PAGES_URL', 'https://dippaun.github.io/at-this-time-news')
    if r['image_url'] and os.path.exists(media): photo = media
    elif r['image_url'] and r['image_url'].startswith('/api/media/'): photo = pages + '/media/' + os.path.basename(r['image_url'])
    elif r['image_url'] and str(r['image_url']).startswith('http'): photo = r['image_url']
    else: photo = r['image_orig'] or ''
    return {'headline': r['headline'] or r['title'], 'summary': r['summary'] or r['description'] or '', 'link': r['link'],
            'photos': [photo] if photo else [], 'photo_kind': r['image_src'], 'location': (kws[0] if kws else 'ગુજરાત'),
            'category': r['category']}

def gemini_script(facts):
    key = os.environ.get('GEMINI_API_KEY')
    if not key: return None
    model = os.environ.get('GEMINI_MODEL', 'gemini-3.5-flash-lite')
    models = list(dict.fromkeys([model, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest']))
    prompt = f"""You write Gujarati TV news anchor scripts for AT THIS TIME KALAVAD (Kalavad/Jamnagar).
Use ONLY the facts below. Do not add facts, names of accused/private persons, guesses or opinions.
Never mention any newspaper, channel, website or 'reports say'.
Never repeat the same headline or near-duplicate sentence twice. If facts are thin, keep one crisp delivery instead of padding.
Only say ગામ when FACTS name a specific Kalavad taluka village; otherwise use મહત્વના મુદ્દા.
Strip filler such as આ સિવાયની વધુ વિગતો ઉપલબ્ધ નથી.
Return JSON: {{"script": "...", "headline": "...", "ticker": ["...", "...", "..."]}}
- script: Gujarati, 55-85 words, 4-6 short sentences ending with '.', first sentence exactly "{INTRO}", last sentence exactly "{OUTRO}". Write numbers as Gujarati words (e.g. ચાર લાખ અઠ્ઠાવીસ હજાર).
- headline: Gujarati, max 12 words, factual, for a red lower-third.
- ticker: 3-4 short Gujarati fact lines (digits allowed, ₹ allowed).
FACTS:
Headline: {facts['headline']}
Summary: {facts['summary']}
Article: {facts.get('article','')[:4000]}"""
    body = {'contents': [{'parts': [{'text': prompt}]}], 'generationConfig': {'responseMimeType': 'application/json', 'temperature': 0.3}}
    last = None
    for m in models:
        try:
            req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent', data=json.dumps(body).encode(),
                                         headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
            r = json.load(urllib.request.urlopen(req, timeout=90))
            out = json.loads(r['candidates'][0]['content']['parts'][0]['text'])
            if re.search(SOURCES, json.dumps(out, ensure_ascii=False), re.I): return None
            return out
        except Exception as e:
            last = e
            print('Gemini script', m, 'failed:', str(e)[:160])
    print('Gemini script failed, using extractive script:', str(last)[:160] if last else 'no model'); return None

def fallback_script(f):
    import reel_script
    head = reel_script.strip_filler(f.get('headline') or '')
    summ = reel_script.dedupe_spoken_lines(
        [s for s in tts.sentences(reel_script.strip_filler(f.get('summary') or '')) if not re.search(SOURCES, s, re.I)]
    )
    spoken = reel_script.dedupe_spoken_lines([head] + summ)
    village = reel_script.find_village_name(' '.join([head, f.get('summary') or '', f.get('article') or '']))
    if not village:
        spoken = [re.sub(r'(^|[\s,])ગામ(?:ે|માં|ના|નું|ની)?', r'\1મહત્વના મુદ્દા', x) for x in spoken]
        spoken = reel_script.dedupe_spoken_lines(spoken)
    lines = [INTRO] + [x if x.endswith(('.', '।')) else x + '.' for x in spoken] + [OUTRO]
    return {'script': ' '.join(reel_script.dedupe_spoken_lines(lines)), 'headline': f['headline'], 'ticker': spoken or [f['headline']]}

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--story-id', type=int, help='story id as in /story/<id>/ on the site'); ap.add_argument('--job'); ap.add_argument('--out', required=True)
    ap.add_argument('--script', help='use this Gujarati script text file instead of generating one')
    ap.add_argument('--anchor', default=os.path.join(HERE, 'assets', 'anchor-female.png'))
    ap.add_argument('--work', default=None); ap.add_argument('--stills', default='')
    ap.add_argument('--bulletin', action='store_true', help='daily multi-story bulletin (70-100 s): bumper, greeting, N stories, outro')
    ap.add_argument('--stories', default='', help='with --bulletin: comma separated story ids (site /story/<id>/), in bulletin order')
    ap.add_argument('--count', type=int, default=5, help='with --bulletin and no --stories: how many top stories to auto-pick')
    a = ap.parse_args()
    if os.environ.get('ANCHOR_REEL', '1') in ('0', 'false', 'off'): sys.exit('ANCHOR_REEL is off')
    req_id = os.environ.get('REQ_ID') or ''
    if os.environ.get('KALAVAD_SYNC_SECRET') and os.environ.get('HYDRATE_REEL', '1') != '0':
        try:
            import hydrate_reel
            hydrate_reel.hydrate_live_kalavad()
            if req_id:
                bundle = hydrate_reel.fetch_bundle(int(req_id))
                hydrate_reel.upsert_bundle(bundle)
                hydrate_reel.write_custom_script(bundle, os.path.dirname(os.path.abspath(a.out)) or 'out')
        except Exception as e:
            print('hydrate from live Supabase failed:', str(e)[:200])
            if os.environ.get('BULLETIN_EXACT') == '1' or req_id:
                raise
    if os.environ.get('REEL_PHASE') == 'finish':
        import bulletin
        work = a.work or 'out/work'
        shards = sorted(__import__('glob').glob(os.path.join(work, 'shard-*.mp4')))
        if not shards: sys.exit('finish: no GFPGAN shard files in ' + work)
        res = bulletin.finish_prepared(work, shards)
        st = json.load(open(os.path.join(work, 'stories.json'), encoding='utf8'))
        res.update({'out': a.out, 'stories': [x['id'] for x in st]})
        print(json.dumps(res, ensure_ascii=False)); return
    if a.bulletin:
        import bulletin
        ids = [int(x) for x in re.split(r'[,\s]+', a.stories) if x.strip()]
        res = bulletin.run(ids or None, a.count, a.out, a.anchor if a.anchor != ap.get_default('anchor') else None,
                           [float(x) for x in a.stills.split(',') if x], a.work)
        print(json.dumps(res, ensure_ascii=False)); return
    if not (a.story_id or a.job): ap.error('--story-id, --job or --bulletin is required')
    t0 = time.time()
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    f = json.load(open(a.job, encoding='utf8')) if a.job else from_db(a.story_id)
    work = a.work or os.path.join('/tmp', f'anchor-{a.story_id or "job"}-{int(t0)}'); os.makedirs(work, exist_ok=True)
    # photos -> local files
    photos = []
    for k, p in enumerate(f.get('photos') or []):
        if p.startswith('http'):
            dst = os.path.join(work, f'photo{k}.jpg')
            try: urllib.request.urlretrieve(p, dst); p = dst
            except Exception as e: print('photo download failed', str(e)[:80]); continue
        photos.append(p)
    import wmcheck
    photos = [p for p in photos if p and os.path.exists(p) and not wmcheck.watermarked(p)]   # watermarked / logo / overlay photos never go into a reel
    if not photos:
        try:
            import bulletin
            photos = [bulletin.branded_frame({'id': a.story_id or 0, 'title': f.get('headline') or '', 'headline': f.get('headline') or ''}, work)]
            print('single-story reel using generated branded frame')
        except Exception as e:
            sys.exit('story has no usable photo (none, or all carry a watermark); branded fallback failed: ' + str(e)[:120])
    # script
    if a.script: s = {'script': open(a.script, encoding='utf8').read().strip(), 'headline': f.get('headline'), 'ticker': f.get('ticker') or []}
    else:
        if f.get('link') and not f.get('article'): f['article'] = article_text(f['link'])
        s = gemini_script(f) or fallback_script(f)
        import reel_script
        s['script'] = ' '.join(reel_script.dedupe_spoken_lines(re.split(r'(?<=[।.!?])\s+', s.get('script') or '')))
    s['ticker'] = f.get('ticker') or s.get('ticker') or []
    json.dump(s, open(os.path.join(work, 'script.json'), 'w'), ensure_ascii=False, indent=1)
    # voice
    audio = os.path.join(work, 'voice.mp3'); subs, provider = tts.synth(s['script'], audio)
    sh(['ffmpeg', '-v', 'error', '-y', '-i', audio, '-ar', '16000', '-ac', '1', os.path.join(work, 'voice16.wav')])
    t1 = time.time()
    # lip-sync (Wav2Lip GAN, CPU) + face restore (GFPGAN 1.4 ONNX)
    w2l = os.environ.get('WAV2LIP_DIR', os.path.join(HERE, 'Wav2Lip'))
    sh([sys.executable, 'inference.py', '--checkpoint_path', 'checkpoints/wav2lip_gan.pth', '--face', os.path.abspath(a.anchor),
        '--audio', os.path.join(work, 'voice16.wav'), '--outfile', os.path.join(work, 'lipsync.mp4'), '--static', 'True',
        '--fps', '25', '--pads', '0', '15', '0', '0', '--resize_factor', '1', '--wav2lip_batch_size', '64'], cwd=w2l)
    t2 = time.time()
    meta = json.load(open(os.path.splitext(a.anchor)[0] + '.json'))
    sh([sys.executable, os.path.join(HERE, 'restore.py'), os.path.join(work, 'lipsync.mp4'), os.path.join(work, 'anchor_talk.mp4'), meta['landmarks']])
    t3 = time.time()
    job = {'anchor': os.path.join(work, 'anchor_talk.mp4'), 'matte': os.path.splitext(a.anchor)[0] + '-matte.png', 'audio': audio,
           'photos': photos, 'subs': subs, 'headline': s.get('headline') or f['headline'], 'tag': f.get('tag') or 'સમાચાર',
           'location': f.get('location', 'ગુજરાત'), 'chip': f.get('chip', 'તાજા સમાચાર'), 'ticker': s['ticker'],
           'anchor_head_top': meta['head_top'], 'anchor_top_y': 900, 'anchor_face_x': meta['face_x'], 'out': a.out,
           'stills': [float(x) for x in a.stills.split(',') if x], 'stills_prefix': os.path.splitext(a.out)[0] + '-still-'}
    jp = os.path.join(work, 'job.json'); json.dump(job, open(jp, 'w'), ensure_ascii=False, indent=1)
    sh([sys.executable, os.path.join(HERE, 'compose.py'), jp])
    t4 = time.time()
    print(json.dumps({'out': a.out, 'voice': provider, 'secs': {'tts': round(t1 - t0), 'lipsync': round(t2 - t1), 'restore': round(t3 - t2),
                      'compose': round(t4 - t3), 'total': round(t4 - t0)}}, ensure_ascii=False))

if __name__ == '__main__':
    main()
