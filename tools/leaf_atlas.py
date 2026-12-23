"""Draw the vegetation atlas used by src/trees.js (all shapes are our own procedural drawings).

    python tools/leaf_atlas.py      # needs numpy + Pillow

Writes assets/tex/leaf_color.jpg (RGB, colour bled into the transparent parts) and assets/tex/leaf_alpha.png (mask).
4x4 cells of 512 px. Leaf colours are light and near-neutral: the game tints them per tree.
"""
import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

CELL, SS = 512, 2
S = CELL * SS
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'tex')


def layer():
    return Image.new('RGBA', (S, S), (0, 0, 0, 0))


def shade(rgb, k):
    return tuple(max(0, min(255, int(c * k))) for c in rgb) + (255,)


def leaf_colour(r):
    """light, slightly varied, neutral-warm: tint * this keeps the tint."""
    k = r.uniform(0.66, 1.06)
    base = (232, 232, 222)
    hue = r.random()
    if hue < 0.22:
        base = (238, 214, 190)      # warmer leaf
    elif hue < 0.36:
        base = (222, 238, 196)      # greener leaf
    elif hue < 0.44:
        base = (242, 236, 196)      # yellower
    return shade(base, k)


def xform(pts, x, y, ang, size):
    c, s = math.cos(ang), math.sin(ang)
    return [(x + (px * c - py * s) * size, y + (px * s + py * c) * size) for px, py in pts]


def shape_maple():
    half = [(0.0, -1.0), (0.14, -0.62), (0.34, -0.72), (0.30, -0.36), (0.78, -0.55), (0.70, -0.24), (0.98, -0.14),
            (0.62, 0.14), (0.68, 0.36), (0.22, 0.30), (0.05, 0.52)]
    return half + [(-x, y) for x, y in reversed(half)]


def shape_oak():
    half = [(0.0, -1.0), (0.2, -0.86), (0.18, -0.66), (0.46, -0.6), (0.3, -0.38), (0.56, -0.2), (0.3, -0.04),
            (0.46, 0.22), (0.18, 0.28), (0.14, 0.52), (0.04, 0.78)]
    return half + [(-x, y) for x, y in reversed(half)]


def shape_ovate(w=0.56, tip=1.0):
    pts = []
    for i in range(17):
        t = i / 16
        pts.append((w * math.sin(math.pi * t) ** 0.8 * (1 - 0.35 * (1 - t)), -tip + (tip + 0.7) * t))
    return pts + [(-x, y) for x, y in reversed(pts[1:-1])]


def shape_birch():
    half = [(0.0, -1.0), (0.2, -0.6), (0.48, -0.2), (0.56, 0.1), (0.42, 0.4), (0.12, 0.56)]
    return half + [(-x, y) for x, y in reversed(half)]


def draw_leaf(d, r, shape, x, y, ang, size):
    col = leaf_colour(r)
    d.polygon(xform(shape, x, y, ang, size), fill=col)
    vein = shade(col[:3], 0.78)
    w = max(1, int(size * 0.05))
    d.line(xform([(0, 0.8), (0, -0.7)], x, y, ang, size), fill=vein, width=w)
    for sx in (-1, 1):
        d.line(xform([(0, 0.15), (0.45 * sx, -0.25)], x, y, ang, size), fill=vein, width=max(1, w // 2))


def twig(d, pts, width, col=(96, 78, 62, 255)):
    d.line(pts, fill=col, width=int(width), joint='curve')


def cluster(seed, shape, count, size, radius=0.46, twigs=9):
    """A branch-end cluster: twigs from the centre, leaves along them and in the gaps, ragged round outline."""
    r = random.Random(seed)
    img = layer()
    d = ImageDraw.Draw(img)
    c = S / 2
    ends = []
    for i in range(twigs):
        a = i / twigs * math.tau + r.uniform(-0.3, 0.3)
        L = S * radius * r.uniform(0.55, 0.9)
        mid = (c + math.cos(a + 0.25) * L * 0.5, c + math.sin(a + 0.25) * L * 0.5)
        end = (c + math.cos(a) * L, c + math.sin(a) * L)
        twig(d, [(c, c), mid, end], 3 * SS, (134, 112, 88, 255))
        ends.append((mid, end, a))
    for i in range(count):
        if i < count * 0.65:
            mid, end, a = ends[i % twigs]
            t = r.uniform(0.0, 1.05)
            x = mid[0] + (end[0] - mid[0]) * t + r.gauss(0, S * 0.035)
            y = mid[1] + (end[1] - mid[1]) * t + r.gauss(0, S * 0.035)
            ang = a + math.pi / 2 + r.uniform(-1.3, 1.3)
        else:
            a = r.random() * math.tau
            q = math.sqrt(r.random()) * S * (radius - 0.06)
            x, y = c + math.cos(a) * q, c + math.sin(a) * q
            ang = r.random() * math.tau
        sz = size * SS * r.uniform(0.75, 1.15)
        # keep inside the cell
        x = min(S - sz - 6, max(sz + 6, x))
        y = min(S - sz - 6, max(sz + 6, y))
        draw_leaf(d, r, shape, x, y, ang, sz)
    return img


def locust(seed):
    """honey locust: fern-like compound leaves made of small leaflets."""
    r = random.Random(seed)
    img = layer()
    d = ImageDraw.Draw(img)
    c = S / 2
    leaflet = shape_ovate(0.42)
    for i in range(46):
        a = r.random() * math.tau
        q = r.uniform(0.0, 0.2) * S
        x0, y0 = c + math.cos(a) * q, c + math.sin(a) * q
        a2 = a + r.uniform(-0.7, 0.7)
        L = S * r.uniform(0.17, 0.27)
        x1, y1 = x0 + math.cos(a2) * L, y0 + math.sin(a2) * L
        twig(d, [(x0, y0), (x1, y1)], 2.5 * SS, (150, 140, 100, 255))
        for k in range(9):
            t = (k + 0.5) / 9
            px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            for side in (-1, 1):
                sz = 11 * SS * r.uniform(0.8, 1.15)
                ang = a2 + side * 1.35 + math.pi / 2
                lx = px + math.cos(a2 + side * 1.4) * sz * 0.9
                ly = py + math.sin(a2 + side * 1.4) * sz * 0.9
                d.polygon(xform(leaflet, lx, ly, ang, sz), fill=leaf_colour(r))
    return img


def pine(seed):
    """white pine: soft bundles of long needles along a few twigs."""
    r = random.Random(seed)
    img = layer()
    d = ImageDraw.Draw(img)
    c = S / 2
    tufts = []
    for i in range(7):
        a = -math.pi / 2 + (i - 3) * 0.5 + r.uniform(-0.15, 0.15)
        for k in range(4):
            q = S * (0.09 + 0.075 * k) * r.uniform(0.85, 1.15)
            tufts.append((c + math.cos(a) * q * 1.15, c + S * 0.12 + math.sin(a) * q * 0.9))
        twig(d, [(c, c + S * 0.12), tufts[-1]], 5 * SS)
    for i in range(9):
        tufts.append((c + r.uniform(-0.33, 0.33) * S, c + r.uniform(-0.12, 0.26) * S))
    r.shuffle(tufts)
    for x, y in tufts:
        for n in range(62):
            a = r.random() * math.tau
            L = S * r.uniform(0.05, 0.11)
            k = r.uniform(0.6, 1.08)
            d.line([(x, y), (x + math.cos(a) * L, y + math.sin(a) * L * 0.8)], fill=shade((214, 232, 214), k), width=int(2.2 * SS))
    return img


def spruce(seed):
    """spruce bough hanging from its base at the top of the cell: dense short needles on side twigs."""
    r = random.Random(seed)
    img = layer()
    d = ImageDraw.Draw(img)
    c = S / 2

    def bristles(x0, y0, x1, y1, n, L):
        a = math.atan2(y1 - y0, x1 - x0)
        for i in range(n):
            t = i / n
            px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            for side in (-1, 1):
                aa = a + side * r.uniform(0.7, 1.15)
                ll = L * r.uniform(0.7, 1.2) * (1.05 - 0.35 * t)
                d.line([(px, py), (px + math.cos(aa) * ll, py + math.sin(aa) * ll)],
                       fill=shade((208, 228, 214), r.uniform(0.55, 1.05)), width=int(2.6 * SS))
        twig(d, [(x0, y0), (x1, y1)], 2 * SS, (150, 150, 120, 255))

    bristles(c, S * 0.04, c, S * 0.93, 130, S * 0.033)
    for i in range(19):
        t = i / 19
        y = S * (0.1 + 0.72 * t)
        w = S * (0.16 + 0.27 * math.sin(math.pi * min(1, t * 0.85 + 0.1)))
        for side in (-1, 1):
            bristles(c, y, c + side * w * r.uniform(0.85, 1.05), y + S * r.uniform(0.07, 0.14), 62, S * 0.028)
    return img


def cedar(seed):
    """eastern white cedar: flat lacy scale sprays."""
    r = random.Random(seed)
    img = layer()
    d = ImageDraw.Draw(img)
    c = S / 2

    def spray(x, y, a, L, depth):
        x1, y1 = x + math.cos(a) * L, y + math.sin(a) * L
        k = r.uniform(0.62, 1.05)
        d.line([(x, y), (x1, y1)], fill=shade((220, 232, 204), k), width=int((5 + depth * 1.5) * SS))
        if depth <= 0:
            d.ellipse([x1 - 6 * SS, y1 - 6 * SS, x1 + 6 * SS, y1 + 6 * SS], fill=shade((230, 236, 204), k))
            return
        for i in range(4):
            t = 0.22 + i * 0.2
            for side in (-1, 1):
                spray(x + (x1 - x) * t, y + (y1 - y) * t, a + side * r.uniform(0.6, 0.95), L * 0.4 * (1.15 - t * 0.5), depth - 1)

    for i in range(9):
        a = -math.pi / 2 + (i - 4) * 0.36
        spray(c + r.uniform(-0.05, 0.05) * S, c + S * 0.26, a, S * r.uniform(0.27, 0.4) if abs(i - 4) < 3 else S * 0.26, 2)
    for i in range(14):
        spray(c + r.uniform(-0.2, 0.2) * S, c + r.uniform(0.05, 0.4) * S, -math.pi / 2 + r.uniform(-1, 1), S * 0.13, 1)
    return img


def bark(seed, birch=False):
    r = np.random.default_rng(seed)
    n = CELL
    y, x = np.mgrid[0:n, 0:n]

    def noise(fx, fy):
        g = r.random((fy, fx)).astype(np.float32)
        im = Image.fromarray((g * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC)
        return np.asarray(im, np.float32) / 255

    if birch:
        v = 0.86 + 0.14 * noise(24, 24)
        rgb = np.dstack([v * 232, v * 228, v * 214])
        img = Image.fromarray(rgb.astype(np.uint8))
        d = ImageDraw.Draw(img)
        rr = random.Random(seed)
        for i in range(150):
            px, py = rr.uniform(0, n), rr.uniform(0, n)
            w, h = rr.uniform(8, 60), rr.uniform(2, 8)
            d.ellipse([px, py, px + w, py + h], fill=(62, 56, 50) if rr.random() < 0.6 else (150, 144, 130))
        for i in range(9):
            px, py = rr.uniform(0, n), rr.uniform(0, n)
            d.polygon([(px - 30, py + 12), (px, py - 16), (px + 30, py + 12), (px, py + 2)], fill=(50, 44, 40))
    else:
        ridge = np.abs(np.sin(x / n * math.pi * 24 + noise(10, 9) * 4))
        v = 0.66 + 0.34 * ridge ** 0.5
        v *= 0.7 + 0.6 * noise(48, 14)
        rgb = np.dstack([v * 112, v * 96, v * 82])
        img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    return img.convert('RGBA').resize((S, S), Image.BICUBIC)


def grass(seed):
    r = random.Random(seed)
    img = layer()
    d = ImageDraw.Draw(img)
    for i in range(130):
        x = S / 2 + r.gauss(0, S * 0.17)
        x = min(S * 0.9, max(S * 0.1, x))
        h = S * r.uniform(0.3, 0.92) * (1 - abs(x - S / 2) / S)
        lean = r.gauss(0, S * 0.1) + (x - S / 2) * 0.25
        w = r.uniform(5, 10) * SS
        tx = min(S - 8, max(8, x + lean))
        col = shade((226, 236, 196) if r.random() < 0.85 else (240, 222, 170), r.uniform(0.62, 1.05))
        d.polygon([(x - w, S - 2), (x + w, S - 2), (x + lean * 0.35 + w * 0.5, S - h * 0.6), (tx, S - h),
                   (x + lean * 0.35 - w * 0.5, S - h * 0.6)], fill=col)
    return img


def litter(seed):
    """scattered fallen leaves seen from above, in their own colours (not tinted much)."""
    r = random.Random(seed)
    img = layer()
    d = ImageDraw.Draw(img)
    cols = [(196, 138, 52), (176, 82, 40), (206, 170, 62), (146, 106, 58), (158, 52, 34), (186, 150, 90)]
    shapes = [shape_maple(), shape_oak(), shape_ovate(), shape_birch()]
    for i in range(300):
        a = r.random() * math.tau
        q = abs(r.gauss(0, 0.19))
        if q > 0.45:
            continue
        x, y = S / 2 + math.cos(a) * q * S, S / 2 + math.sin(a) * q * S
        sz = r.uniform(12, 20) * SS
        col = shade(r.choice(cols), r.uniform(0.75, 1.15))
        ang = r.random() * math.tau
        sh = r.choice(shapes)
        d.polygon(xform(sh, x, y, ang, sz), fill=col)
        d.line(xform([(0, 0.9), (0, -0.7)], x, y, ang, sz), fill=shade(col[:3], 0.7), width=SS * 2)
    return img


def single(seed):
    r = random.Random(seed)
    img = layer()
    d = ImageDraw.Draw(img)
    draw_leaf(d, r, shape_maple(), S / 2, S / 2, 0.0, S * 0.45)
    return img


def bleed(rgb, a):
    """push leaf colour out into transparent pixels so mipmaps never pull in black."""
    rgb = rgb.astype(np.float32)
    w = (a > 127).astype(np.float32)
    out, have = rgb * w[..., None], w.copy()
    result = rgb.copy()
    done = w > 0
    for radius in (2, 6, 18, 60):
        prem = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(radius))
        cov = Image.fromarray((have * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(radius))
        cov = np.asarray(cov, np.float32) / 255
        col = np.asarray(prem, np.float32) / np.maximum(cov, 1e-3)[..., None]
        m = (~done) & (cov > 0.012)
        result[m] = col[m]
        done |= m
    mean = (rgb * w[..., None]).sum((0, 1)) / max(1.0, w.sum())
    result[~done] = mean
    return np.clip(result, 0, 255).astype(np.uint8)


def main():
    cells = [
        cluster(1, shape_maple(), 190, 36),
        cluster(2, shape_oak(), 180, 39),
        cluster(3, shape_ovate(0.6), 250, 29),
        locust(4),
        cluster(5, shape_birch(), 250, 26, twigs=11),
        pine(6),
        spruce(7),
        cedar(8),
        bark(9),
        bark(10, birch=True),
        grass(11),
        litter(12),
        single(13),
    ]
    color = Image.new('RGB', (CELL * 4, CELL * 4), (128, 128, 128))
    alpha = Image.new('L', (CELL * 4, CELL * 4), 0)
    for i, c in enumerate(cells):
        # premultiplied downscale keeps edge colours clean
        small = c.convert('RGBa').resize((CELL, CELL), Image.BOX).convert('RGBA')
        a = np.asarray(small)
        pos = ((i % 4) * CELL, (i // 4) * CELL)
        color.paste(Image.fromarray(bleed(a[..., :3], a[..., 3])), pos)
        al = a[..., 3].copy()
        al[:3, :] = al[-3:, :] = 0
        al[:, :3] = al[:, -3:] = 0
        if i in (8, 9):
            al[:] = 255
        alpha.paste(Image.fromarray(al), pos)
    os.makedirs(OUT, exist_ok=True)
    color.save(os.path.join(OUT, 'leaf_color.jpg'), quality=88)
    alpha.save(os.path.join(OUT, 'leaf_alpha.png'), optimize=True)
    prev = Image.new('RGB', color.size, (90, 130, 190))
    prev.paste(color, (0, 0), alpha)
    prev.resize((1024, 1024), Image.LANCZOS).save(os.environ.get('LEAF_PREVIEW', os.devnull), 'PNG')
    cov = np.asarray(alpha, np.float32) / 255
    print('coverage', [round(float(cov[(i // 4) * CELL:(i // 4 + 1) * CELL, (i % 4) * CELL:(i % 4 + 1) * CELL].mean()), 2) for i in range(len(cells))])


if __name__ == '__main__':
    main()
