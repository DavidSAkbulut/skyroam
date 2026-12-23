"""Paints the textures of the Turkish fleet (python fleet_tr_paint.py OUTDIR, needs Pillow and numpy).

fus-*.jpg are unrolled skins: left to right = nose to tail, top to bottom = belly, left side, spine, right side, belly.
wing-*.jpg: left to right = root to tip; upper half = upper surface (leading edge on top), lower half = lower surface.
"""
import math
import os
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = sys.argv[1]
W, H = 2048, 1024
RED, WHITE = (200, 16, 30), (240, 240, 236)
os.makedirs(OUT, exist_ok=True)


def noise(w, h, cells, seed):
    rng, n, k = np.random.default_rng(seed), np.zeros((h, w), np.float32), 1.0
    for c in cells:
        g = rng.random((h // c + 3, w // c + 3)).astype(np.float32)
        n += k * np.asarray(Image.fromarray(g).resize((w, h), Image.BICUBIC))
        k *= .55
    return (n - n.mean()) / n.std()


def font(size):
    f = ImageFont.truetype('C:/Windows/Fonts/bahnschrift.ttf', size)
    f.set_variation_by_name('Bold SemiCondensed')
    return f


def finish(im, name, seed, dirt=.022, streak=.016):
    """Uneven paint and streaks along the airflow."""
    a = np.asarray(im.convert('RGB')).astype(np.float32) / 255
    s = np.asarray(Image.fromarray(noise(W // 32, H, (6, 3), seed + 9)).resize((W, H), Image.BICUBIC))
    a *= (1 + dirt * noise(W, H, (160, 60, 20), seed) + streak * s)[..., None]
    Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/{name}.jpg', quality=90)


def panels(im, xs, ys, dark=60, rivets=True):
    """Panel lines at fractions xs (rings) and ys (lengthwise), with rows of rivets."""
    lay = Image.new('L', (W * 2, H * 2))
    d = ImageDraw.Draw(lay)
    for x in xs:
        d.line([(x * W * 2, 0), (x * W * 2, H * 2)], fill=dark, width=3)
        if rivets:
            for y in range(0, H * 2, 18):
                d.ellipse([x * W * 2 + 9, y, x * W * 2 + 12, y + 3], fill=dark)
    for y, x0, x1 in ys:
        d.line([(x0 * W * 2, y * H * 2), (x1 * W * 2, y * H * 2)], fill=dark, width=3)
        if rivets:
            for x in range(int(x0 * W * 2), int(x1 * W * 2), 18):
                d.ellipse([x, y * H * 2 + 8, x + 3, y * H * 2 + 11], fill=dark)
    lay = lay.resize((W, H), Image.LANCZOS)
    return Image.composite(Image.new('RGB', (W, H), (18, 18, 20)), im, lay)


def boxes(im, rects, dark=70):
    d = ImageDraw.Draw(im, 'RGBA')
    for x0, y0, x1, y1 in rects:
        d.rounded_rectangle([x0 * W, y0 * H, x1 * W, y1 * H], 6, outline=(18, 18, 20, dark), width=2)
    return im


def crescent(d, cx, cy, r, back, front=(255, 255, 255)):
    """The crescent and star of the flag; r is the radius of the crescent."""
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=front)
    r2, x2 = r * .8, cx + r * .25
    d.ellipse([x2 - r2, cy - r2, x2 + r2, cy + r2], fill=back)
    sx, rs = cx + r * 1.17, r * .5
    pts = [(sx - (rs if i % 2 == 0 else rs * .382) * math.cos(i * math.pi / 5), cy + (rs if i % 2 == 0 else rs * .382) * math.sin(i * math.pi / 5)) for i in range(10)]
    d.polygon(pts, fill=front)


def decals():
    im = Image.new('RGB', (768, 512), (227, 10, 23))
    crescent(ImageDraw.Draw(im), 256, 256, 128, (227, 10, 23))
    im.save(f'{OUT}/flag.png')
    im = Image.new('RGBA', (512, 512))
    d = ImageDraw.Draw(im)
    for r, c in ((250, RED), (170, (245, 245, 245)), (90, RED)):
        d.ellipse([256 - r, 256 - r, 256 + r, 256 + r], fill=c + (255,))
    im.save(f'{OUT}/roundel.png')
    im = Image.new('RGBA', (512, 512))
    crescent(ImageDraw.Draw(im), 215, 256, 190, (0, 0, 0, 0))
    im.save(f'{OUT}/moon.png')
    for name, text, col in (('t-105', '105', (250, 250, 250)), ('t-10', '10', (28, 28, 30)), ('t-hurkus', 'HÜRKUŞ', (28, 28, 30)), ('t-akinci', 'AKINCI', (40, 42, 46)), ('t-tb2', 'TB2', (40, 42, 46))):
        f = font(220)
        w = int(f.getlength(text)) + 24
        im = Image.new('RGBA', (w, 240))
        ImageDraw.Draw(im).text((12, 0), text, font=f, fill=col + (255,))
        im.save(f'{OUT}/{name}.png')
    # a turning propeller: smeared blades and the painted tips
    for name, n, tip, a0 in (('disc2', 2, (120, 90, 60), 150), ('disc5', 5, (225, 200, 60), 95)):
        S = 512
        y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S * 2 - 1
        r, t = np.hypot(x, y), np.arctan2(y, x)
        ph = ((t / (2 * np.pi) * n) % 1)
        al = a0 * (np.exp(-ph * 4.2) + .28) * np.clip((r - .1) * 8, 0, 1) * np.clip((.985 - r) * 60, 0, 1) * (1.25 - .55 * r)
        ring = np.clip(1 - abs(r - .93) / .04, 0, 1)
        col = np.stack([32 + ring * (c - 32) for c in tip], -1)
        al = al * (1 + ring * .7)
        Image.fromarray(np.concatenate([col, al[..., None]], -1).clip(0, 255).astype(np.uint8)).save(f'{OUT}/{name}.png')


def uav(name, seed, xs):
    im = Image.new('RGB', (W, H), (168, 173, 178))
    im = panels(im, xs, [(.3, .1, .9), (.7, .1, .9), (.42, .05, .55), (.58, .05, .55)])
    boxes(im, [(.12, .28, .2, .38), (.12, .62, .2, .72), (.34, .2, .42, .28), (.34, .72, .42, .8), (.5, .3, .56, .4), (.5, .6, .56, .7)])
    finish(im, f'fus-{name}', seed)
    im = Image.new('RGB', (W, H), (164, 169, 174))
    d = ImageDraw.Draw(im)
    for y0 in (0, H // 2):          # black de-icing boot on the leading edge
        d.rectangle([0, y0 if y0 == 0 else H // 2, W, (y0 if y0 == 0 else H // 2) + 26], fill=(44, 46, 50))
    im = panels(im, [.08, .2, .33, .46, .59, .72, .85, .95], [(.13, 0, 1), (.63, 0, 1), (.36, .12, .97), (.86, .12, .97)])
    finish(im, f'wing-{name}', seed + 1)


def hurkus():
    im = Image.new('RGB', (W * 2, H * 2), WHITE)
    d = ImageDraw.Draw(im)
    w, h = W * 2, H * 2
    for s in (0, 1):                # red below a line that climbs to the tail, on both sides
        f = (lambda v: v * h) if s == 0 else (lambda v: (1 - v) * h)
        line = [(0, .24), (.12, .25), (.3, .22), (.5, .2), (.65, .24), (.78, .34), (.88, .46), (1, .5)]
        d.polygon([(0, f(0))] + [(x * w, f(v)) for x, v in line] + [(w, f(0))], fill=RED)
        d.line([(x * w, f(v + .016)) for x, v in line], fill=(24, 26, 32), width=18)
    d.rectangle([.07 * w, .43 * h, .3 * w, .57 * h], fill=(26, 28, 32))       # anti-glare panel
    im = im.resize((W, H), Image.LANCZOS)
    im = panels(im, [.1, .17, .26, .37, .48, .6, .7, .8, .9], [(.27, .07, .95), (.73, .07, .95), (.38, .07, .3), (.62, .07, .3)], 50)
    boxes(im, [(.11, .29, .16, .36), (.11, .64, .16, .71), (.3, .28, .36, .35), (.3, .65, .36, .72), (.62, .29, .68, .36), (.62, .64, .68, .71)])
    finish(im, 'fus-hurkus', 31, .012, .01)
    im = Image.new('RGB', (W, H), WHITE)
    d = ImageDraw.Draw(im)
    for y0 in (0, H // 2):
        d.polygon([(.78 * W, y0), (W, y0), (W, y0 + H // 2), (.68 * W, y0 + H // 2)], fill=RED)
        d.line([(.77 * W, y0), (.67 * W, y0 + H // 2)], fill=(24, 26, 32), width=10)
    d.rectangle([0, H // 2, W, H], fill=RED)
    im = panels(im, [.1, .23, .36, .5, .63, .76, .9], [(.12, 0, 1), (.62, 0, 1), (.36, .05, .95), (.86, .05, .95)], 50)
    finish(im, 'wing-hurkus', 32, .012, .01)


def fabric(name, base, seed, front=None, cut=.34):
    """Doped linen: ribs and stitching. front: plywood or metal ahead of cut."""
    im = Image.new('RGB', (W, H), base)
    d = ImageDraw.Draw(im, 'RGBA')
    if front:
        d.polygon([(0, 0), ((cut + .1) * W, 0), (cut * W, .25 * H), ((cut + .2) * W, .4 * H), ((cut + .2) * W, .6 * H), (cut * W, .75 * H), ((cut + .1) * W, H), (0, H)], fill=front + (255,))
    for x in np.arange(.1, .98, .085):
        d.line([(x * W, 0), (x * W, H)], fill=(40, 30, 20, 60), width=3)
    for y in (.15, .27, .38, .62, .73, .85):
        d.line([(0, y * H), (W, y * H)], fill=(40, 30, 20, 46), width=3)
    finish(im, f'fus-{name}', seed, .04, .025)
    im = Image.new('RGB', (W, H), base)
    d = ImageDraw.Draw(im, 'RGBA')
    for i in range(1, 17):
        x = i / 17 * W
        d.line([(x, 0), (x, H)], fill=(40, 30, 20, 85), width=5)
        for y in range(0, H, 16):
            d.line([(x - 7, y), (x + 7, y + 5)], fill=(40, 30, 20, 80), width=2)
    for y0 in (0, H // 2):
        for f in (.1, .58):
            d.line([(0, y0 + f * H / 2), (W, y0 + f * H / 2)], fill=(40, 30, 20, 60), width=4)
        d.line([(.55 * W, y0 + .76 * H / 2), (.97 * W, y0 + .76 * H / 2)], fill=(20, 15, 10, 170), width=5)
        d.line([(.55 * W, y0 + .76 * H / 2), (.55 * W, y0 + H / 2)], fill=(20, 15, 10, 170), width=5)
    finish(im, f'wing-{name}', seed + 1, .04, .015)


decals()
uav('tb2', 11, [.06, .16, .3, .44, .58, .72, .86])
uav('akinci', 21, [.05, .13, .22, .32, .42, .52, .62, .72, .82, .92])
hurkus()
fabric('vecihi', (214, 200, 166), 41, (74, 50, 32))
fabric('nud36', (205, 207, 206), 51, (150, 154, 158), .16)
