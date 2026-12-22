"""Gujarati on-screen text sanitizer for reel frames. Keep in sync with lib/gujarati-text.mjs.
ZWJ/ZWNJ are preserved so conjuncts still shape. Never emit U+2026 or other missing-glyph punctuation.
"""
import re
import unicodedata

_EMOJI = re.compile(
    r'[\U0001F000-\U0001FFFF\u2600-\u27BF\u2300-\u23FF\u2B50\u2934\u2935\u3030\u303D\u3297\u3299]',
    re.UNICODE,
)
_CONTROL = re.compile(r'[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]')
_VARIATION = re.compile(r'[\uFE00-\uFE0F]')
_INVISIBLE = re.compile(r'[\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]')
_ODD_SPACE = re.compile(r'[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]')


def sanitize_poster_text(text, headline=False):
    s = unicodedata.normalize('NFC', str(text or ''))
    if not s:
        return ''
    s = _CONTROL.sub('', s)
    s = s.replace('\uFFFD', '')
    s = _VARIATION.sub('', s)
    s = _INVISIBLE.sub('', s)
    s = _ODD_SPACE.sub(' ', s)
    s = s.replace('\u2026', '...').replace('\u2025', '..')
    s = re.sub(r'[\u2018\u2019\u201A\u201B\u2032]', "'", s)
    s = re.sub(r'[\u201C\u201D\u201E\u201F\u2033]', '"', s)
    s = re.sub(r'[\u2010-\u2015\u2212]', '-', s)
    s = s.replace('\u0964', '.').replace('\u0965', '.')
    s = _EMOJI.sub('', s)
    s = re.sub(r'[ \t]+', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    if headline:
        s = re.sub(r'(?:\.{3,}|…)+\s*$', '', s).strip()
    return s


def sanitize_headline(text):
    return sanitize_poster_text(text, headline=True)
