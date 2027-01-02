"""Shared Kalavad reel script helpers for the Python renderer.

Mirrors lib/reel-script.mjs: newsroom transitions, village-name guard,
spoken-line dedup, filler stripping, and live-photo preference.
"""
from __future__ import annotations

import json, os, re, time
from datetime import datetime, timezone
from gujarati_text import sanitize_poster_text, decode_news_text

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
REF_PATH = os.path.join(ROOT, 'config', 'gujarati-newsroom-script.json')
NEWSROOM_REF = json.load(open(REF_PATH, encoding='utf8'))

MAX_REEL_AGE_HOURS = 24
MAX_REEL_AGE_MS = MAX_REEL_AGE_HOURS * 3600 * 1000
FUTURE_SKEW_MS = 5 * 60 * 1000

FILLER = sorted(NEWSROOM_REF.get('filler_phrases') or [], key=len, reverse=True)
VILLAGES = sorted({(v.get('gu') or '').strip() for v in NEWSROOM_REF.get('villages') or [] if v.get('gu')}, key=len, reverse=True)
GENERIC = set(NEWSROOM_REF.get('generic_places') or [])
PUBLISHERS = re.compile(
    r'(divya ?bhaskar|sandesh|gujarat ?samachar|tv9|abp|asmita|vtv|gstv|news18|zee|akila|aajkaal|'
    r'khabar gujarat|google news|દિવ્ય ભાસ્કર|સંદેશ|ગુજરાત સમાચાર|ટીવી ?9|એબીપી અસ્મિતા|ખબર ગુજરાત|આજકાલ)',
    re.I,
)
SOURCE_HANDLES = re.compile(r'@[\w.]+|instagram\.com|facebook\.com|youtube\.com|youtu\.be', re.I)

LIVE_KALAVAD_SQL = """
select p.id as post_id, p.story_id, p.headline, p.summary, p.caption, p.location, p.status, p.media_override,
       p.frame_url, p.reel_frame_url, p.slides, p.edited_at, p.admin_version, p.active,
       s.id as story_id, s.title, s.excerpt, s.body, s.link, s.image_url, s.published_at, s.place, s.kalavad, s.tag
  from public.posts p
  join public.stories s on s.id = p.story_id
 where coalesce(s.kalavad, false) = true
   and coalesce(p.active, true) = true
   and coalesce(p.status, '') <> 'rejected'
   and s.published_at >= now() - interval '24 hours'
 order by coalesce(p.edited_at, p.pipeline_updated_at, s.published_at) desc, s.published_at desc
""".strip()


def strip_publishers(text):
    t = PUBLISHERS.sub(' ', decode_news_text(text or ''))
    t = SOURCE_HANDLES.sub(' ', t)
    return re.sub(r'\s+', ' ', t).strip()


def strip_filler(text):
    t = sanitize_poster_text(text)
    for phrase in FILLER:
        if phrase:
            t = t.replace(phrase, ' ')
    t = re.sub(r'આ સિવાયની\s+વધુ\s+(વિગતો|માહિતી)\s+ઉપલબ્ધ\s+નથી[.]?', ' ', t)
    t = re.sub(r'વધુ\s+(વિગતો|માહિતી)\s+(ઉપલબ્ધ નથી|ટૂંક સમયમાં)[.]?', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()


def normalize_spoken(text):
    t = strip_filler(strip_publishers(text))
    t = re.sub(r'[।.!?,"\'`“”‘’:;|/\\()[\]{}]', ' ', t)
    t = re.sub(r'[-–—]', ' ', t)
    return re.sub(r'\s+', ' ', t).strip().lower()


def _tokens(text):
    return set(re.findall(r'[\u0A80-\u0AFF]{2,}|[a-z0-9]{2,}', normalize_spoken(text), re.I))


def is_near_duplicate(a, b):
    na, nb = normalize_spoken(a), normalize_spoken(b)
    if not na or not nb:
        return False
    if na == nb:
        return True
    shorter, longer = (na, nb) if len(na) <= len(nb) else (nb, na)
    if len(shorter) >= 12 and shorter in longer:
        return True
    ta, tb = _tokens(na), _tokens(nb)
    if not ta or not tb:
        return False
    inter = len(ta & tb)
    return inter / min(len(ta), len(tb)) >= 0.72


def is_filler_only(text):
    n = normalize_spoken(text)
    if not n:
        return True
    return bool(re.fullmatch(r'(આ સિવાયની )?(વધુ )?(વિગતો|માહિતી) (ઉપલબ્ધ નથી|ટૂંક સમયમાં)', n))


def split_spoken_sentences(text):
    clean = strip_filler(strip_publishers(text))
    if not clean:
        return []
    parts = re.split(r'(?<=[।.!?])\s+|\n+', clean)
    return [re.sub(r'\s+', ' ', s).strip() for s in parts if s and not is_filler_only(s)]


def dedupe_spoken_lines(lines):
    kept = []
    for raw in lines or []:
        line = re.sub(r'\s+', ' ', strip_filler(strip_publishers(str(raw or '')))).strip()
        if not line or is_filler_only(line):
            continue
        if any(is_near_duplicate(k, line) for k in kept):
            continue
        kept.append(line)
    return kept


def find_village_name(text):
    hay = str(text or '')
    if not hay:
        return ''
    for name in VILLAGES:
        if name and name in hay:
            return name
    m = re.search(r'([\u0A80-\u0AFF]{2,18}(?:\s+[\u0A80-\u0AFF]{2,12})?)\s+ગામ(?:ે|માં|ના|નું|ની)?', hay)
    if m:
        name = m.group(1).strip()
        if name and name not in GENERIC and name != 'કાલાવડ' and not re.search(r'તાલુકા|પંથક|જિલ્લા', name):
            return name
    return ''


# Deep (28 Dec 2026): between stories use ONLY simple numbered transitions ("બીજા સમાચાર.", "ત્રીજા સમાચાર.", ...).
NUMBERED_TRANSITIONS = [
    'પહેલા સમાચાર.',
    'બીજા સમાચાર.',
    'ત્રીજા સમાચાર.',
    'ચોથા સમાચાર.',
    'પાંચમા સમાચાર.',
    'છઠ્ઠા સમાચાર.',
    'સાતમા સમાચાર.',
    'આઠમા સમાચાર.',
    'નવમા સમાચાર.',
    'દસમા સમાચાર.',
]


def anchor_transition(index, village=''):
    return ''  # Deep 2 Jan 2027: no connectors between stories
    i = max(0, int(index or 0))
    story_no = i + 2  # bridge index 0 precedes the 2nd story
    return NUMBERED_TRANSITIONS[min(story_no, len(NUMBERED_TRANSITIONS)) - 1]


def numbered_transition_for_story(n):
    return ''  # Deep 2 Jan 2027: no connectors between stories
    k = max(1, int(n or 1))
    if k == 1:
        return ''
    return NUMBERED_TRANSITIONS[min(k, len(NUMBERED_TRANSITIONS)) - 1]



# Numbered transitions ("બીજા સમાચાર.") and scraped / filler openers must never be spoken twice or at all.
_TRANSITION_WORDS = 'પહેલા|પહેલો|પ્રથમ|બીજા|બીજો|ત્રીજા|ત્રીજો|ચોથા|ચોથો|પાંચમા|પાંચમો|છઠ્ઠા|છઠ્ઠો|સાતમા|સાતમો|આઠમા|આઠમો|નવમા|નવમો|દસમા|દસમો'
LEADING_TRANSITION = re.compile(r'^\s*(?:' + _TRANSITION_WORDS + r')\s+સમાચાર\s*[.।:!,-]?\s*')
TRANSITION_ONLY = re.compile(r'^\s*(?:' + _TRANSITION_WORDS + r')\s+સમાચાર\s*[.।:!,-]?\s*$')
FILLER_BRIDGE = re.compile(
    r'^\s*(?:હવે\s+(?:આગળ\s+)?(?:વધીએ|વાત\s+કરીએ|જોઈએ)|(?:આગળ|હવે)\s+વધીએ|પછી\s+વાત\s+કરીએ|પહેલા\s+વાત\s+કરીએ)[^.।!?]*[.।!?]?\s*'
)
SCRAPED_PREFIX = re.compile(
    r'(?:^|(?<=\s))(?:[\u0A80-\u0AFF]+\s+){0,3}?(?:વિસ્તારમાંથી|પંથકમાંથી|જિલ્લામાંથી|શહેરમાંથી|ગામમાંથી)?\s*તાજા\s+સમાચાર\s*[:：-]\s*'
)


def strip_leading_transitions(text):
    """Remove numbered transitions (and filler bridges) from the start of a line, repeatedly."""
    t = str(text or '').strip()
    for _ in range(6):
        n = LEADING_TRANSITION.sub('', t)
        n = FILLER_BRIDGE.sub('', n)
        if n == t:
            break
        t = n.strip()
    return t.strip()


def strip_scraped_prefix(text):
    """Drop scraped lead-ins such as 'કાલાવડ વિસ્તારમાંથી તાજા સમાચાર:' anywhere a line starts with them."""
    t = str(text or '')
    t = SCRAPED_PREFIX.sub(' ', t)
    return re.sub(r'\s+', ' ', t).strip()


def clean_spoken_line(text):
    """One spoken story line: no scraped prefix, no leading numbered transition / filler bridge."""
    t = strip_filler(strip_publishers(str(text or '')))
    t = strip_scraped_prefix(t)
    t = strip_leading_transitions(t)
    t = strip_scraped_prefix(t)
    return t.strip()


def clean_story_lines(lines):
    """Clean [say, quote] pairs (or strings) of one story; drop lines that were only a transition / bridge."""
    out, seen = [], []
    for item in lines or []:
        is_pair = isinstance(item, (list, tuple))
        say = item[0] if is_pair else item
        say = clean_spoken_line(say)
        if not say or TRANSITION_ONLY.match(say) or is_filler_only(say):
            continue
        if any(is_near_duplicate(say, prev) for prev in seen):
            continue
        seen.append(say)
        out.append([say, item[1] if is_pair and len(item) > 1 else say] if is_pair else say)
    return out


def published_ms(value):
    if value is None or value == '':
        return None
    if isinstance(value, (int, float)):
        n = float(value)
        if n <= 0:
            return None
        return int(n if n > 1e12 else n * 1000)
    s = str(value).replace('Z', '+00:00')
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() * 1000)
    except Exception:
        return None


def is_fresh_news(published_at, now=None):
    now = int(now if now is not None else time.time() * 1000)
    ms = published_ms(published_at)
    if ms is None:
        return False
    if ms > now + FUTURE_SKEW_MS:
        return False
    return ms >= now - MAX_REEL_AGE_MS


def parse_override(mo):
    if not mo:
        return None
    if isinstance(mo, str):
        try:
            mo = json.loads(mo)
        except Exception:
            return None
    return mo if isinstance(mo, dict) else None


def is_ai_ref_photo(url, source=''):
    u, s = str(url or ''), str(source or '')
    return s in ('ai-ref', 'ai') or '/storage/v1/object/public/post-media/ai/ref-' in u or '/gen-ref-' in u


def is_own_post_media(url):
    return '/storage/v1/object/public/post-media/' in str(url or '')


def prefer_reel_photo(post=None, story=None):
    post, story = post or {}, story or {}
    mo = parse_override(post.get('media_override'))
    if mo and mo.get('url') and (is_ai_ref_photo(mo.get('url'), mo.get('source')) or is_own_post_media(mo.get('url'))):
        url = mo.get('poster') or mo.get('url') if mo.get('kind') == 'video' else mo.get('url')
        return {'url': url, 'via': mo.get('source') or 'media_override'}
    for u in (post.get('frame_url'), story.get('image_url'), post.get('reel_frame_url'), post.get('image_url')):
        if u and (is_ai_ref_photo(u) or is_own_post_media(u) or '/api/media/gen-ref-' in str(u)):
            return {'url': u, 'via': 'ai-ref' if is_ai_ref_photo(u) else 'own-media'}
    if mo and mo.get('url'):
        return {'url': mo['url'], 'via': 'media_override'}
    return {'url': '', 'via': 'none'}


def is_kalavad_row(row):
    row = row or {}
    if row.get('kalavad') in (True, 1, '1', 't', 'true') or row.get('kprimary') in (1, True):
        return True
    tag = str(row.get('tag') or row.get('story_tag') or '')
    return tag in ('kalavad', 'કાલાવડ')


def select_live_reel_items(rows, now=None):
    now = int(now if now is not None else time.time() * 1000)
    out, seen = [], set()
    for row in rows or []:
        published = row.get('published_at') or row.get('story_published_at')
        if not is_kalavad_row(row) or not is_fresh_news(published, now):
            continue
        if str(row.get('status') or '') == 'rejected':
            continue
        key = str(row.get('story_id') or row.get('id') or row.get('post_id'))
        if key in seen:
            continue
        seen.add(key)
        photo = prefer_reel_photo(row, row)
        out.append({
            **row,
            'headline': row.get('headline') or row.get('title') or '',
            'summary': row.get('summary') or row.get('excerpt') or '',
            'photo_url': photo['url'],
            'photo_via': photo['via'],
            'published_at': published,
        })
    return out


def dedupe_story_lines(lines):
    """lines: list of [say, quote] or strings."""
    kept, spoken = [], []
    for item in lines or []:
        say = item[0] if isinstance(item, (list, tuple)) else item
        quote = item[1] if isinstance(item, (list, tuple)) and len(item) > 1 else say
        say = strip_filler(strip_publishers(say))
        if not say or is_filler_only(say):
            continue
        if any(is_near_duplicate(say, prev) for prev in spoken):
            continue
        spoken.append(say)
        kept.append([say, quote] if isinstance(item, (list, tuple)) else say)
    return kept
