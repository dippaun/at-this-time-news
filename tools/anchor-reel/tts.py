"""Pluggable Gujarati TTS for the anchor reel.

Provider order: ElevenLabs when ELEVENLABS_API_KEY is set (TTS_PROVIDER=elevenlabs|edge forces one),
otherwise Microsoft Edge neural voices (free, no key).
Writes <out>.mp3 and returns sentence timings [{t, d, text}] used for captions.
The API key is read from the environment only and is never printed or written anywhere.
"""
import os, re, json, base64, asyncio, urllib.request, urllib.error, subprocess

EDGE_VOICE = os.environ.get('EDGE_VOICE', 'gu-IN-DhwaniNeural')          # or gu-IN-NiranjanNeural
EL_VOICE = os.environ.get('ELEVENLABS_VOICE_ID', 'y2H4TwIU5I2L0JXOdBeX')  # Kanika - Confident News Anchor
EL_MODEL = os.environ.get('ELEVENLABS_MODEL', 'eleven_v3')               # v3 covers Gujarati; multilingual_v2 does not list it
EL_CANDIDATES = {  # shortlist from the public voice library (see samples/voices)
    'kanika': 'y2H4TwIU5I2L0JXOdBeX', 'niraj-news': 'lqkTesyv03OJNQMxMYow', 'monika-sogam': '1qEiC6qsybMkmnNdVMbK',
    'alpesh': 'nlRBcodAo9LA6ChkhS0i', 'jayesh-bhai': 'v9ZPGDUUXnWEDCiJUQkk', 'hetalben': '1wX3DrX9Q7x2fkeiljyg',
    'ritesh': 'lqUar8eoQmBGnHALVUBD', 'chinmay': '3L29IUUN61xcyvsKscMy',
}

def sentences(text):
    return [s.strip() for s in re.split(r'(?<=[.!?।])\s+|\n+', text) if s.strip()]

def _dur(path):
    return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).decode())

def _proportional(text, total):
    ss = sentences(text); n = sum(len(s) for s in ss); t = 0.1; out = []
    for s in ss:
        d = (total - 0.2) * len(s) / n; out.append({'t': t, 'd': d, 'text': s}); t += d
    return out

# ---------------- Edge (free) ----------------
def edge(text, out, voice=EDGE_VOICE, rate='+12%'):
    import edge_tts
    async def go():
        c = edge_tts.Communicate(text, voice, rate=rate, boundary='SentenceBoundary'); subs = []
        with open(out, 'wb') as f:
            async for ch in c.stream():
                if ch['type'] == 'audio': f.write(ch['data'])
                elif ch['type'] in ('SentenceBoundary', 'WordBoundary'):
                    subs.append({'t': ch['offset'] / 1e7, 'd': ch['duration'] / 1e7, 'text': ch['text']})
        return subs
    subs = asyncio.run(go())
    return subs or _proportional(text, _dur(out))

# ---------------- ElevenLabs ----------------
def _el(path, body=None, method=None):
    key = os.environ['ELEVENLABS_API_KEY']
    req = urllib.request.Request('https://api.elevenlabs.io' + path, data=json.dumps(body).encode() if body else None,
                                 headers={'xi-api-key': key, 'Content-Type': 'application/json'}, method=method)
    return urllib.request.urlopen(req, timeout=180)

def el_list_voices():
    return json.load(_el('/v1/voices')).get('voices', [])

def elevenlabs(text, out, voice=EL_VOICE, model=EL_MODEL):
    body = {'text': text, 'model_id': model,
            'voice_settings': {'stability': 0.5, 'similarity_boost': 0.8, 'style': 0.15, 'use_speaker_boost': True}}
    try:
        r = json.load(_el(f'/v1/text-to-speech/{voice}/with-timestamps?output_format=mp3_44100_128', body))
        open(out, 'wb').write(base64.b64decode(r['audio_base64']))
        al = r.get('normalized_alignment') or r.get('alignment')
        if al:
            chars, st, en = al['characters'], al['character_start_times_seconds'], al['character_end_times_seconds']
            subs, buf, t0 = [], '', None
            for c, a, b in zip(chars, st, en):
                if t0 is None and c.strip(): t0 = a
                buf += c
                if c in '.!?।' and buf.strip():
                    subs.append({'t': t0 or a, 'd': b - (t0 or a), 'text': buf.strip()}); buf, t0 = '', None
            if buf.strip(): subs.append({'t': t0 or 0, 'd': en[-1] - (t0 or 0), 'text': buf.strip()})
            return subs
    except urllib.error.HTTPError as e:
        msg = e.read().decode('utf8', 'ignore')[:300]
        if e.code not in (400, 404, 422): raise RuntimeError(f'ElevenLabs {e.code}: {msg}')
        # timestamps not supported for this model/voice: fall back to the plain endpoint
    data = _el(f'/v1/text-to-speech/{voice}?output_format=mp3_44100_128', body).read()
    open(out, 'wb').write(data)
    return _proportional(text, _dur(out))

def synth(text, out):
    prov = os.environ.get('TTS_PROVIDER') or ('elevenlabs' if os.environ.get('ELEVENLABS_API_KEY') else 'edge')
    if prov == 'elevenlabs':
        try:
            sub = json.load(_el('/v1/user/subscription'))
            left = sub.get('character_limit', 0) - sub.get('character_count', 0)
            if left < len(text): raise RuntimeError(f'not enough ElevenLabs characters left ({left} < {len(text)})')
            return elevenlabs(text, out), 'elevenlabs'
        except Exception as e:
            print('ElevenLabs failed, falling back to edge-tts:', str(e)[:200])
    return edge(text, out), 'edge'

if __name__ == '__main__':
    # Audition: python tts.py audition  -> renders one Gujarati news line with every shortlisted ElevenLabs voice
    import sys
    line = 'નમસ્કાર, આ છે એટ ધીસ ટાઈમ ન્યૂઝ. કાલાવડ માર્કેટિંગ યાર્ડમાં આજે મગફળીની ભારે આવક જોવા મળી.'
    if sys.argv[1:2] == ['audition']:
        os.makedirs('audition', exist_ok=True)
        mine = {v['voice_id'] for v in el_list_voices()}
        for name, vid in EL_CANDIDATES.items():
            try: elevenlabs(line, f'audition/{name}.mp3', voice=vid); print('ok', name, '(in your voices)' if vid in mine else '')
            except Exception as e: print('fail', name, str(e)[:160])
    elif sys.argv[1:2] == ['voices']:
        for v in el_list_voices(): print(v['voice_id'], v['name'], v.get('labels'))
