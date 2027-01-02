"""Full-width collage frames for stories with two or three distinct real photos."""
import os, itertools, math
import numpy as np, cv2
from PIL import Image, ImageDraw
import text_fallback as T

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 1080, 1920
GAP = 8

_det = None
_det_tried = False

def detect_faces(im):
    global _det, _det_tried
    ih, iw = im.shape[:2]
    if not _det_tried:
        _det_tried = True
        for p in (os.path.join(HERE, 'assets', 'yunet.onnx'), os.path.join(HERE, 'models', 'yunet.onnx'),
                  os.environ.get('YUNET_MODEL', '')):
            if p and os.path.isfile(p):
                try:
                    _det = cv2.FaceDetectorYN.create(p, '', (iw, ih), 0.72, 0.3, 5000)
                    break
                except Exception:
                    _det = None
    if _det is None:
        return []
    sc = min(1.0, 1280 / iw)
    small = cv2.resize(np.clip(im, 0, 255).astype(np.uint8), (round(iw * sc), round(ih * sc)), interpolation=cv2.INTER_AREA)
    _det.setInputSize((small.shape[1], small.shape[0]))
    _, faces = _det.detect(cv2.cvtColor(small, cv2.COLOR_RGB2BGR))
    if faces is None:
        return []
    out = []
    for f in faces:
        x, y, w, h = [float(v) / sc for v in f[:4]]
        if w >= 8 and h >= 8:
            out.append((max(0, x), max(0, y), min(iw, x + w), min(ih, y + h)))
    return out


def _ink(text, size):
    return T.render_run_mask(text, int(size), T.PRIMARY)[0]


class ExpandedLayout:
    def __init__(self, stories, photos, job, logo_path, bottom, anchor_mask, anchor_right, has_captions, ticker_items):
        self.stories = stories
        self.bottom = int(bottom)
        self.anchor_right = int(anchor_right)
        self.logo = Image.open(logo_path).convert('RGBA') if os.path.exists(logo_path) else None
        self.job = job
        self.anchor = anchor_mask
        self.ticker_y = self.bottom - 58
        occ = np.zeros((H, W), np.float32)
        occ[:] = anchor_mask
        occ[self.ticker_y:, :] = 1
        occ[:, :0] = 0
        self.integral = cv2.integral(occ)
        self.cache = {}
        self.has_captions = has_captions
        self.photos = photos
        self.ticker_items = ticker_items
        self.tickers = {}
        self.cap_heights = {}
        self.caption_chunks = {}
        for seg in job.get('timeline', []):
            name = seg.get('name', '')
            if name.startswith('s') and name[1:].isdigit():
                self.caption_chunks[int(name[1:]) - 1] = []

    def _header(self, k):
        s = self.stories[k]
        im = Image.new('RGB', (W, 760), (253, 253, 253))
        d = ImageDraw.Draw(im)
        # Instagram's top controls occupy roughly the first 130-150 px.
        y = 142
        if self.logo is not None:
            lh = 58
            lg = self.logo.resize((round(self.logo.width * lh / self.logo.height), lh), Image.Resampling.LANCZOS)
            im.paste(lg, (60, y), lg)
        n = len(self.stories)
        loc = s.get('location') or s.get('tag') or ''
        chip = loc + (f'  ·  {k + 1}/{n}' if n > 1 and not self.job.get('hide_counter') else '')
        if chip:
            m = _ink(chip, 32)
            cw = m.width + 40
            x1 = W - 60
            d.rounded_rectangle((x1 - cw, y + 4, x1, y + 54), 25, fill=(220, 10, 11))
            T.draw_text(d, (x1 - cw / 2, y + 29), chip, 32, (255, 255, 255), anchor='mm')
        y += 58 + 28

        headline = s.get('headline') or ' '.join(x for x in (s.get('kicker'), s.get('hook')) if x)
        chosen = None
        for maxlines in (2, 3):
            for size in range(76, 43, -2):
                lines = T.wrap(headline, size, W - 120)
                if len(lines) <= maxlines and all(T.text_width(None, l, size) <= W - 120 for l in lines):
                    chosen = (size, lines)
                    break
            if chosen:
                break
        if chosen is None:
            size = 42
            chosen = (size, T.wrap(headline, size, W - 120)[:3])
        size, lines = chosen
        for j, line in enumerate(lines):
            m = _ink(line, size)
            color = (220, 10, 11) if j == 0 and len(lines) > 1 else (22, 22, 22)
            T.draw_text(d, (W / 2, y), line, size, color, anchor='ma')
            y += m.height + (18 if j < len(lines) - 1 else 0)
        y += 26
        cap_y = None
        if self.has_captions[k]:
            from gujarati_text import decode_news_text
            texts = [decode_news_text(c[2]) for c in self.caption_chunks.get(k, [])]
            one = all(T.text_width(None, t, 38) <= W - 168 for t in texts) if texts else False
            self.cap_heights[k] = 78 if one else 124
            cap_y = y - 6
            y = cap_y + self.cap_heights[k] + 14
        return im.crop((0, 0, W, y)), cap_y

    def _occluded(self, x0, y0, x1, y1):
        x0 = max(0, min(W, int(math.floor(x0)))); x1 = max(0, min(W, int(math.ceil(x1))))
        y0 = max(0, min(H, int(math.floor(y0)))); y1 = max(0, min(H, int(math.ceil(y1))))
        if x1 <= x0 or y1 <= y0:
            return 0.0
        I = self.integral
        return float(I[y1, x1] - I[y0, x1] - I[y1, x0] + I[y0, x0])

    def _best_crop(self, im, faces, cell):
        x, y, w, h = cell
        ih, iw = im.shape[:2]
        base = max(w / iw, h / ih)
        overlaps = self._occluded(x, y, x + w, y + h) > 0
        best = None
        zooms = [1.0, 1.12, 1.24] if faces and overlaps else [1.0]
        F = np.asarray(faces, np.float64).reshape(-1, 4)
        if len(F):
            weights = np.maximum(.35, np.sqrt((F[:, 2] - F[:, 0]) * (F[:, 3] - F[:, 1]) / (iw * ih) * 1000))
            total_w = float(weights.sum())
        I = self.integral
        for z in zooms:
            sc = base * z
            cw, ch = min(float(iw), w / sc), min(float(ih), h / sc)
            dx, dy = iw - cw, ih - ch
            retained = (cw * ch) / (iw * ih)
            n = 17 if z == 1 else 11
            AX = np.linspace(0, 1, n if dx > 1 else 1)
            AY = np.linspace(0, 1, n if dy > 1 else 1)
            ax, ay = [v.ravel() for v in np.meshgrid(AX, AY, indexing='ij')]
            CX, CY = dx * ax, dy * ay
            score = np.full(len(ax), .65 * retained, np.float64)
            score -= .025 * (np.abs(ax - .5) + np.abs(ay - .45))
            score -= .20 * (z - 1)
            if len(F):
                X0 = (F[None, :, 0] - CX[:, None]) * sc
                X1 = (F[None, :, 2] - CX[:, None]) * sc
                Y0 = (F[None, :, 1] - CY[:, None]) * sc
                Y1 = (F[None, :, 3] - CY[:, None]) * sc
                area = np.maximum(1, (F[:, 2] - F[:, 0]) * (F[:, 3] - F[:, 1]) * sc * sc)[None, :]
                L, R = np.clip(X0, 0, w), np.clip(X1, 0, w)
                U, D = np.clip(Y0, 0, h), np.clip(Y1, 0, h)
                frac = np.maximum(0, R - L) * np.maximum(0, D - U) / area
                if overlaps:
                    l = np.floor(L + x).astype(int); r = np.ceil(R + x).astype(int)
                    u = np.floor(U + y).astype(int); d = np.ceil(D + y).astype(int)
                    occ = I[d, r] - I[u, r] - I[d, l] + I[u, l]
                    occ = np.clip(occ / area, 0, 1)
                else:
                    occ = np.zeros_like(frac)
                partial = (frac > .02) & (frac < .92)
                val = frac * (1 - np.minimum(1, occ / np.maximum(frac, 1e-6)))
                v = 1.55 * val - 5.0 * occ - .35 * partial
                score += (v * weights[None, :]).sum(axis=1) / total_w
            j = int(np.argmax(score))
            cand = (float(score[j]), float(CX[j]), float(CY[j]), float(cw), float(ch))
            if best is None or cand[0] > best[0] + (.015 if z > 1 else 0):
                best = cand
        return best

    def _candidates(self, n, top):
        bottom = self.bottom
        height = bottom - top
        g = GAP
        out = []
        if n == 1:
            return [('single', [(0, top, W, height)])]
        w1 = (W - g) // 2

        def rows(frac):
            h1 = int(round((height - g) * frac))
            return h1, top + h1 + g, bottom - (top + h1 + g)

        if n == 2:
            for frac in (.42, .46, .50, .54, .58):
                h1, y2, h2 = rows(frac)
                out.append(('stacked', [(0, top, W, h1), (0, y2, W, h2)]))
            out.append(('side by side', [(0, top, w1, height), (w1 + g, top, W - w1 - g, height)]))
            return out
        for frac in (.44, .47, .50, .53, .56):
            h1, y2, h2 = rows(frac)
            out.append(('large top', [(0, top, W, h1), (0, y2, w1, h2), (w1 + g, y2, W - w1 - g, h2)]))
        for frac in (.38, .41, .44, .47, .50):
            h1, y2, h2 = rows(frac)
            out.append(('large bottom', [(0, y2, W, h2), (0, top, w1, h1), (w1 + g, top, W - w1 - g, h1)]))
        a = int(round((W - g) * .60))
        h1 = (height - g) // 2
        out.append(('large left', [(0, top, a, height), (a + g, top, W - a - g, h1), (a + g, top + h1 + g, W - a - g, height - h1 - g)]))
        b = W - g - a
        out.append(('large right', [(b + g, top, W - b - g, height), (0, top, b, h1), (0, top + h1 + g, b, height - h1 - g)]))
        return out

    def get(self, k):
        if k in self.cache:
            return self.cache[k]
        header, cap_y = self._header(k)
        top = header.height
        ims = self.photos[k][:3]
        n = len(ims)
        faces = [detect_faces(im) for im in ims]
        crop_cache = {}

        def crop(i, cell):
            key = (i, cell)
            if key not in crop_cache:
                crop_cache[key] = self._best_crop(ims[i], faces[i], cell)
            return crop_cache[key]

        best = None
        focals = self.stories[k].get('photo_focals')
        for name, cells in self._candidates(n, top):
            perms = list(itertools.permutations(range(n))) if n > 1 else [(0,)]
            for perm in perms:
                scores = [crop(i, c)[0] for i, c in zip(perm, cells)]
                # give the large cell a little more weight
                areas = np.array([c[2] * c[3] for c in cells], np.float32)
                score = float(np.average(scores, weights=.5 + areas / areas.max()))
                score -= .04 * sum(1 for j, i in enumerate(perm) if i != j) / max(1, n)
                if n == 3 and perm[0] != 0:
                    score -= .08
                if focals:
                    score -= .10 * sum(1 for j, i in enumerate(perm) if i != j)
                if best is None or score > best[0]:
                    best = (score, name, cells, perm)

        _, name, cells, perm = best
        canvas = np.full((H, W, 3), (253, 253, 253), np.float32)
        canvas[:top] = np.asarray(header, np.float32)
        canvas[top:self.bottom] = (255, 255, 255)
        canvas[self.bottom:] = (223, 9, 9)
        placements = []
        for slot, (i, c) in enumerate(zip(perm, cells)):
            score, cx, cy, cw, ch = crop(i, c)
            im = ims[i]; ih, iw = im.shape[:2]
            if focals and i < len(focals) and focals[i]:
                fx, fy = focals[i]
                cx, cy = (iw - cw) * fx, (ih - ch) * fy
            x, y, w, h = c
            sc = max(w / cw, h / ch)
            # uniform scaling; map source crop onto the destination cell
            M = np.array([[sc, 0, -cx * sc], [0, sc, -cy * sc]], np.float32)
            tile = cv2.warpAffine(im, M, (w, h), flags=cv2.INTER_AREA if sc < 1 else cv2.INTER_CUBIC,
                                  borderMode=cv2.BORDER_REPLICATE)
            canvas[y:y + h, x:x + w] = tile
            mapped = []
            for f in faces[i]:
                X0 = x + (f[0] - cx) * sc; Y0 = y + (f[1] - cy) * sc
                X1 = x + (f[2] - cx) * sc; Y1 = y + (f[3] - cy) * sc
                mx, my = (X0 + X1) / 2, (Y0 + Y1) / 2
                if x <= mx < x + w and y <= my < y + h:
                    mapped.append((X0, Y0, X1, Y1))
            hidden = sum(1 for f in mapped if self._occluded(*f) > .25 * (f[2] - f[0]) * (f[3] - f[1]))
            placements.append({'photo': i, 'cell': list(c), 'faces_visible': len(mapped) - hidden,
                               'faces_covered': hidden, 'faces_total': len(faces[i])})
        print(f'[expanded-layout] story {k + 1}: {name}, header {top}, {placements}', flush=True)
        self.cache[k] = {'frame': canvas, 'top': top, 'cap_y': cap_y, 'name': name, 'placements': placements}
        return self.cache[k]

    def caption(self, text, k=None):
        from gujarati_text import decode_news_text
        text = decode_news_text(text)
        height = self.cap_heights.get(k, 132)
        key = ('cap', text, height)
        if key not in self.tickers:
            im = Image.new('RGBA', (W - 120, height), (0, 0, 0, 0))
            d = ImageDraw.Draw(im)
            d.rounded_rectangle((0, 0, im.width - 1, im.height - 1), 18, fill=(22, 22, 22, 255))
            limit = 1 if height < 100 else 2
            for size in range(46, 27, -2):
                lines = T.wrap(text, size, im.width - 48)
                if len(lines) <= limit:
                    break
            lines = lines[:limit]
            masks = [_ink(l, size) for l in lines]
            total = sum(m.height for m in masks) + 10 * (len(lines) - 1)
            y = (im.height - total) / 2
            for l, m in zip(lines, masks):
                T.draw_text(d, (im.width / 2, y), l, size, (255, 255, 255, 255), anchor='ma')
                y += m.height + 10
            self.tickers[key] = np.asarray(im, np.float32)
        return self.tickers[key]

    def draw_ticker(self, fr, k, elapsed):
        x0 = self.anchor_right + 12
        right = W - 36
        avail = right - x0
        th = self.bottom - self.ticker_y
        items = [t for t in self.ticker_items[k] if t] or [self.job.get('handle', '@at_this_time_kalavad')]
        items = list(dict.fromkeys(items))
        from gujarati_text import decode_news_text
        t = max(0.0, elapsed)
        idx = int(t / 3.5) % len(items)
        local = t % 3.5
        text = decode_news_text(items[idx])
        key = ('ticker', k, idx)
        if key not in self.tickers:
            size = 32
            while size > 26 and _ink(text, size).width > avail - 54:
                size -= 2
            m = _ink(text, size)
            im = Image.new('RGB', (max(avail, m.width + 54), th), (255, 255, 255))
            d = ImageDraw.Draw(im)
            fits = m.width <= avail - 54
            group = m.width + 28
            left = int((avail - group) / 2) if fits else 12
            d.ellipse((left, th // 2 - 6, left + 12, th // 2 + 6), fill=(220, 10, 11))
            im.paste((10, 13, 20), (left + 28, int((th - m.height) / 2)), m)
            self.tickers[key] = np.asarray(im, np.float32)
        strip = self.tickers[key]
        fr[self.ticker_y:self.bottom, :, :] = 255
        if strip.shape[1] <= avail:
            fr[self.ticker_y:self.bottom, x0:x0 + strip.shape[1]] = strip
        else:
            extra = strip.shape[1] - avail
            progress = min(1.0, max(0.0, (local - .4) / 2.7))
            off = int(round(extra * progress))
            view = strip[:, off:off + avail].copy()
            fade = np.ones(avail, np.float32)
            if off > 0: fade[:20] = np.linspace(0, 1, 20)
            if off < extra: fade[-30:] = np.minimum(fade[-30:], np.linspace(1, 0, 30))
            fr[self.ticker_y:self.bottom, x0:right] = 255 * (1 - fade[None, :, None]) + view * fade[None, :, None]
        fr[self.ticker_y:self.ticker_y + 3, :] = (220, 10, 11)
