"""Pluggable Gujarati TTS for the anchor reel.

TTS_PROVIDER=auto (default) | elevenlabs | edge | gemini.
auto: ElevenLabs (paid, voice Kanika - Confident News Anchor, model eleven_v3 which covers Gujarati) when ELEVENLABS_API_KEY is set AND
the month still has enough characters (Starter: 30k/month), otherwise / on any error edge-tts gu-IN-DhwaniNeural at EDGE_RATE (+22%)
and EDGE_PITCH (+8Hz). gemini (Gemini TTS) is opt-in only.
Writes <out>.mp3 and returns sentence timings [{t, d, text}] used for captions.
The API key is read from the environment only and is never printed or written anywhere.
"""
import os, re, json, base64, asyncio, urllib.request, urllib.error, subprocess

EDGE_VOICE = os.environ.get('EDGE_VOICE', 'gu-IN-DhwaniNeural')          # or gu-IN-NiranjanNeural
EL_VOICE = os.environ.get('ELEVENLABS_VOICE_ID', '1wX3DrX9Q7x2fkeiljyg')  # Hetalben - young Gujarati female anchor, approved by Deep in sample_v3f (2 Jan 2027). Replaces the old cloned voice B496r4Ryt2z9FnHbUGsQ.
EL_MODEL = os.environ.get('ELEVENLABS_MODEL', 'eleven_v3')   # eleven_v3 supports Gujarati (gu); eleven_multilingual_v2 does not and garbles it
EL_LANGUAGE = os.environ.get('ELEVENLABS_LANGUAGE', 'gu')   # force Gujarati pronunciation
EL_CANDIDATES = {  # shortlist from the public voice library (see samples/voices)
    'kanika': 'y2H4TwIU5I2L0JXOdBeX', 'niraj-news': 'lqkTesyv03OJNQMxMYow', 'monika-sogam': '1qEiC6qsybMkmnNdVMbK',
    'alpesh': 'nlRBcodAo9LA6ChkhS0i', 'jayesh-bhai': 'v9ZPGDUUXnWEDCiJUQkk', 'hetalben': '1wX3DrX9Q7x2fkeiljyg',
    'ritesh': 'lqUar8eoQmBGnHALVUBD', 'chinmay': '3L29IUUN61xcyvsKscMy',
}

def sentences(text):
    from gujarati_text import decode_news_text
    text = decode_news_text(text)
    return [s.strip() for s in re.split(r'(?<=[.!?।])\s+|\n+', text) if s.strip()]

def _dur(path):
    return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).decode())

def _proportional(text, total):
    ss = sentences(text); n = sum(len(s) for s in ss); t = 0.1; out = []
    for s in ss:
        d = (total - 0.2) * len(s) / n; out.append({'t': t, 'd': d, 'text': s}); t += d
    return out

# ---------------- Edge (free) ----------------
def edge(text, out, voice=EDGE_VOICE, rate='+12%', pitch='+0Hz'):
    from gujarati_text import decode_news_text
    text = decode_news_text(text)
    import edge_tts
    async def go():
        c = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch, boundary='SentenceBoundary'); subs = []
        with open(out, 'wb') as f:
            async for ch in c.stream():
                if ch['type'] == 'audio': f.write(ch['data'])
                elif ch['type'] in ('SentenceBoundary', 'WordBoundary'):
                    subs.append({'t': ch['offset'] / 1e7, 'd': ch['duration'] / 1e7, 'text': ch['text']})
        return subs
    for k in range(4):
        try: subs = asyncio.run(go()); break
        except Exception as e:
            if k == 3: raise
            print('edge-tts retry', k + 1, str(e)[:80]); import time; time.sleep(5 * (k + 1))
    return subs or _proportional(text, _dur(out))

# ---------------- Gemini TTS (free tier) ----------------
GEMINI_TTS_MODEL = os.environ.get('GEMINI_TTS_MODEL', 'gemini-2.5-flash-preview-tts')
GEMINI_VOICE = os.environ.get('GEMINI_VOICE', 'Kore')
GEMINI_STYLE = ('You are a professional Gujarati TV news anchor. Read the following Gujarati news text exactly as written, '
                'in a clear, confident, warm newsreader voice with a brisk broadcast pace and short natural pauses between sentences:\n')
# Anchor cadence per bulletin part (Gemini TTS follows natural-language direction; edge-tts gets the rate/pitch below).
GEMINI_ROLE = {
    'greet': 'Energetic, bright, welcoming opening of a TV news bulletin; smile in the voice; lift on the channel name; brief pause after the greeting.',
    'story': ('Clear, authoritative TV news delivery with a steady rhythm; slow down slightly and stress every number, date, amount, '
              'place name and office title; a short breath pause at every comma and a clear pause at every full stop; '
              'the first sentence is a crisp headline read, the transition phrase at the start is light and conversational.'),
    'outro': 'Steady, warm, unhurried close of the bulletin; slightly lower pitch; falling intonation on the last sentence.',
}
EDGE_PROSODY = {   # (rate, pitch) per role / line kind; tuned on gu-IN-DhwaniNeural
    'greet': ('+14%', '+3Hz'), 'transition': ('+12%', '+2Hz'), 'headline': ('+10%', '+1Hz'),
    'fact': ('+4%', '+0Hz'), 'body': ('+9%', '+0Hz'), 'outro': ('+4%', '-2Hz'),
}

def gemini(text, out_wav, voice=GEMINI_VOICE, tries=2, role=None):
    from gujarati_text import decode_news_text
    text = decode_news_text(text)
    """Writes 24 kHz mono 16-bit WAV. Tries GEMINI_TTS_MODEL, then newer free TTS models (a 429 daily quota is per
    model). Raises on failure (the caller falls back to edge)."""
    import wave, time
    key = os.environ.get('GEMINI_API_KEY')
    if not key: raise RuntimeError('no GEMINI_API_KEY')
    style = GEMINI_STYLE if not role else GEMINI_STYLE.replace(':\n', '. ' + GEMINI_ROLE.get(role, '') + '\n')
    body = {'contents': [{'parts': [{'text': style + text}]}],
            'generationConfig': {'responseModalities': ['AUDIO'], 'speechConfig': {'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': voice}}}}}
    last = None
    for model in dict.fromkeys([GEMINI_TTS_MODEL, 'gemini-3.1-flash-tts-preview', 'gemini-3.8-flash-tts']):
        for k in range(tries):
            try:
                req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
                                             data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
                r = json.load(urllib.request.urlopen(req, timeout=180))
                pcm = base64.b64decode(r['candidates'][0]['content']['parts'][0]['inlineData']['data'])
                w = wave.open(out_wav, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(pcm); w.close()
                return model
            except urllib.error.HTTPError as e:
                last = e
                if e.code in (404, 429): break  # no access / daily quota for this model: next model
                time.sleep(10 * (k + 1))
            except Exception as e:
                last = e; time.sleep(10 * (k + 1))
    raise RuntimeError(f'Gemini TTS failed: {str(last)[:160]}')

# ---------------- ElevenLabs ----------------
def _el(path, body=None, method=None):
    key = os.environ['ELEVENLABS_API_KEY']
    req = urllib.request.Request('https://api.elevenlabs.io' + path, data=json.dumps(body).encode() if body else None,
                                 headers={'xi-api-key': key, 'Content-Type': 'application/json'}, method=method)
    return urllib.request.urlopen(req, timeout=180)

def el_list_voices():
    return json.load(_el('/v1/voices')).get('voices', [])

def elevenlabs(text, out, voice=EL_VOICE, model=EL_MODEL):
    from gujarati_text import decode_news_text
    text = decode_news_text(text)
    if str(model).startswith('eleven_v3'):
        # eleven_v3 tuned to reference anchor (130-140 wpm, upbeat, authoritative, clean Gujarati)
        settings = {'stability': float(os.environ.get('ELEVENLABS_STABILITY', '0.50')),   # sample_v3f setting
                    'similarity_boost': float(os.environ.get('ELEVENLABS_SIMILARITY', '0.85')),
                    'speed': float(os.environ.get('ELEVENLABS_SPEED', '1.20'))}
    else:
        settings = {'stability': float(os.environ.get('ELEVENLABS_STABILITY', '0.40')),      # lower = more expressive, human delivery
                    'similarity_boost': float(os.environ.get('ELEVENLABS_SIMILARITY', '0.85')),
                    'style': float(os.environ.get('ELEVENLABS_STYLE', '0.45')),               # personality / vocal nuance
                    'speed': float(os.environ.get('ELEVENLABS_SPEED', '1.15')),
                    'use_speaker_boost': True}
    body = {'text': text, 'model_id': model, 'voice_settings': settings}
    if EL_LANGUAGE:
        body['language_code'] = EL_LANGUAGE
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

EL_RESERVE = int(os.environ.get('ELEVENLABS_RESERVE', '500'))   # keep a few characters for tests / retries

def provider():
    """The configured TTS provider: auto (default) | elevenlabs | edge | gemini."""
    p = (os.environ.get('TTS_PROVIDER') or 'auto').strip().lower()
    return p if p in ('auto', 'elevenlabs', 'edge', 'gemini') else 'auto'

def el_chars_left():
    sub = json.load(_el('/v1/user/subscription'))
    return int(sub.get('character_limit', 0)) - int(sub.get('character_count', 0))

def el_ok(n_chars):
    """True when ElevenLabs should voice n_chars now (auto/elevenlabs, key set, enough characters left this month)."""
    if provider() not in ('auto', 'elevenlabs') or not os.environ.get('ELEVENLABS_API_KEY'): return False
    try:
        left = el_chars_left()
        if left - EL_RESERVE >= n_chars: return True
        print(f'ElevenLabs: {left} characters left < {n_chars} needed (+{EL_RESERVE} reserve); using edge-tts')
    except Exception as e: print('ElevenLabs subscription check failed:', str(e)[:120])
    return False

def edge_fallback(text, out):
    return edge(text, out, rate=os.environ.get('EDGE_RATE') or '+22%', pitch=os.environ.get('EDGE_PITCH') or '+8Hz')

def synth(text, out):
    from gujarati_text import decode_news_text
    text = decode_news_text(text)
    if el_ok(len(text)):
        try: return elevenlabs(text, out), 'elevenlabs'
        except Exception as e: print('ElevenLabs failed, falling back to edge-tts:', str(e)[:200])
    return edge_fallback(text, out), 'edge'

if __name__ == '__main__':
    # Audition: python tts.py audition  -> renders one Gujarati news line with every shortlisted ElevenLabs voice
    import sys
    line = 'નમસ્કાર, આ છે એટ ધીસ ટાઈમ કાલાવડ ન્યૂઝ. કાલાવડ માર્કેટિંગ યાર્ડમાં આજે મગફળીની ભારે આવક જોવા મળી.'
    if sys.argv[1:2] == ['audition']:
        os.makedirs('audition', exist_ok=True)
        mine = {v['voice_id'] for v in el_list_voices()}
        for name, vid in EL_CANDIDATES.items():
            try: elevenlabs(line, f'audition/{name}.mp3', voice=vid); print('ok', name, '(in your voices)' if vid in mine else '')
            except Exception as e: print('fail', name, str(e)[:160])
    elif sys.argv[1:2] == ['voices']:
        for v in el_list_voices(): print(v['voice_id'], v['name'], v.get('labels'))
