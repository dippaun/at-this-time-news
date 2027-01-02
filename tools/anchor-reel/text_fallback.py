"""Mixed Gujarati text with per-character font fallback.

Noto Sans Gujarati lacks colon, comma, digits, Latin letters and some punctuation.
Runs are measured and drawn as whole shaped runs on one shared baseline, so the
measured width is exactly the drawn width.
"""
import os
from functools import lru_cache
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(HERE, '..', '..', 'public', 'fonts')

@lru_cache(maxsize=None)
def _cmap(path):
    return TTFont(path).getBestCmap() or {}

def _has(path, ch):
    return ch.isspace() or ch in ('\u200c', '\u200d') or ord(ch) in _cmap(path)

@lru_cache(maxsize=256)
def load(name, size):
    return ImageFont.truetype(os.path.join(FONTS, name), int(size), layout_engine=ImageFont.Layout.RAQM)

PRIMARY = 'BalooBhai2-ExtraBold.ttf'
FALLBACKS = ('BalooBhai2-ExtraBold.ttf', 'HindVadodara-Bold.ttf', 'NotoSans-Bold.ttf', 'NotoSerifGujarati-Bold.ttf')

def _name_for(ch, primary=PRIMARY):
    if _has(os.path.join(FONTS, primary), ch):
        return primary
    for name in FALLBACKS:
        path = os.path.join(FONTS, name)
        if os.path.exists(path) and _has(path, ch):
            return name
    return primary

def font_for(ch, size, primary=PRIMARY):
    return load(_name_for(ch, primary), size)

def _runs(text, size, primary=PRIMARY):
    out = []
    for ch in text:
        if ch in ('\u200c', '\u200d') and out:
            out[-1][1] += ch
            continue
        name = _name_for(ch, primary)
        # keep spaces with the current run
        if ch.isspace() and out:
            out[-1][1] += ch
        elif out and out[-1][0] == name:
            out[-1][1] += ch
        else:
            out.append([name, ch])
    return [(load(name, size), run) for name, run in out]

@lru_cache(maxsize=2048)
def render_run_mask(text, size, primary=PRIMARY, stroke_width=0):
    """Render one line; return (mask cropped to ink, unused)."""
    runs = _runs(text, size, primary)
    advance = sum(f.getlength(run) for f, run in runs)
    pad = int(size * 2) + 8
    baseline = pad
    im = Image.new('L', (int(advance) + pad * 2 + 8, pad * 2 + 8), 0)
    d = ImageDraw.Draw(im)
    x = float(pad)
    for f, run in runs:
        d.text((x, baseline), run, font=f, fill=255, anchor='ls', stroke_width=stroke_width, stroke_fill=255)
        x += f.getlength(run)
    box = im.getbbox()
    if not box:
        return Image.new('L', (1, 1), 0), 0
    return im.crop(box), box[1] - baseline

def text_width(draw, text, size, primary=PRIMARY):
    """Actual ink width of the shaped line."""
    if not text:
        return 0
    return render_run_mask(text, int(size), primary)[0].width

def ink_size(text, size, primary=PRIMARY):
    return render_run_mask(text, int(size), primary)[0].size

def draw_text(draw, xy, text, size, fill, primary=PRIMARY, anchor=None, stroke_width=0, stroke_fill=None):
    """Draw one shaped line. anchor: None = ink left/top, 'mm' = ink centre, 'ma' = horizontal centre, top."""
    base = draw._image if hasattr(draw, '_image') else None
    mask, top = render_run_mask(text, int(size), primary, stroke_width)
    x, y = xy
    if anchor in ('mm', 'ma', 'ms'):
        x -= mask.width / 2
    if anchor == 'mm':
        y -= mask.height / 2
    x, y = int(round(x)), int(round(y))
    if base is None:
        raise RuntimeError('draw_text needs a Pillow ImageDraw')
    # Drawing via the image keeps transparency correct.
    if base.mode == 'RGBA':
        layer = Image.new('RGBA', mask.size, tuple(fill) if len(fill) == 4 else tuple(fill) + (255,))
        alpha = layer.getchannel('A')
        from PIL import ImageChops
        layer.putalpha(ImageChops.multiply(alpha, mask))
        tmp = Image.new('RGBA', base.size, (0, 0, 0, 0))
        tmp.paste(layer, (x, y))
        base.alpha_composite(tmp)
    else:
        base.paste(tuple(fill[:3]), (x, y), mask)
    return x + mask.width

def wrap(text, size, max_width, primary=PRIMARY):
    """Balanced wrapping into the fewest lines, preserving explicit line breaks."""
    lines = []
    for para in str(text).split('\n'):
        words = para.split()
        if not words:
            continue
        cur = []
        greedy = []
        for w in words:
            trial = ' '.join(cur + [w])
            if cur and text_width(None, trial, size, primary) > max_width:
                greedy.append(' '.join(cur)); cur = [w]
            else:
                cur.append(w)
        if cur:
            greedy.append(' '.join(cur))
        n = len(greedy)
        if n <= 1 or len(words) > 40:
            lines.extend(greedy)
            continue
        # balance: minimise the widest line for the same number of lines
        memo = {}
        def solve(i, k):
            if k == 1:
                line = ' '.join(words[i:])
                return text_width(None, line, size, primary), [line]
            key = (i, k)
            if key in memo:
                return memo[key]
            best = (float('inf'), [])
            for j in range(i + 1, len(words) - k + 2):
                line = ' '.join(words[i:j])
                w = text_width(None, line, size, primary)
                if w > max_width:
                    break
                rest, rest_lines = solve(j, k - 1)
                score = max(w, rest)
                if score < best[0]:
                    best = (score, [line] + rest_lines)
            memo[key] = best
            return best
        score, balanced = solve(0, n)
        lines.extend(balanced if score != float('inf') else greedy)
    return lines

def headline_card(text, colors=None, width=984, max_size=96, min_size=30, max_lines=3,
                  pad_x=44, pad_y=38, background=(255, 255, 255, 244), primary=PRIMARY, max_height=None):
    """Return an RGBA card whose every line is horizontally centred on its ink."""
    colors = colors or [(16, 16, 20, 255)]
    inner = width - 2 * pad_x
    chosen = None
    for size in range(int(max_size), int(min_size) - 1, -1):
        lines = wrap(text, size, inner, primary)
        if len(lines) > max_lines:
            continue
        if any(text_width(None, ln, size, primary) > inner for ln in lines):
            continue
        masks = [render_run_mask(ln, size, primary)[0] for ln in lines]
        gap = max(12, int(round(size * 0.30)))
        height = pad_y * 2 + sum(m.height for m in masks) + gap * (len(masks) - 1)
        if max_height and height > max_height:
            continue
        chosen = (size, lines, masks, gap, height)
        break
    if chosen is None:
        raise ValueError('Headline does not fit the card')
    size, lines, masks, gap, height = chosen
    card = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    d.rounded_rectangle((0, 0, width - 1, height - 1), 32, fill=background)
    y = pad_y
    for i, ln in enumerate(lines):
        col = colors[min(i, len(colors) - 1)]
        draw_text(d, ((width - masks[i].width) / 2, y), ln, size, col, primary)
        y += masks[i].height + gap
    return card, {'size': size, 'lines': lines, 'widths': [m.width for m in masks]}
