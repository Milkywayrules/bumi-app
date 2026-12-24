"""Trim faint shadow haze, fade shadows out before the frame edge, save two sizes. python pack.py IN_DIR OUT_DIR"""

import glob
import os
import sys

from PIL import Image, ImageChops

src, out = sys.argv[1:]
os.makedirs(out, exist_ok=True)


def small(im):
    # small pictures fill their square: crop to the object, keep it on the bottom edge with room for its shadow
    x0, y0, x1, y1 = im.getchannel("A").point(lambda v: 255 if v > 200 else 0).getbbox()
    s = int(max(x1 - x0, y1 - y0) * 1.1)
    cx = (x0 + x1) // 2
    b = y1 + int(s * 0.06)
    c = im.crop((cx - s // 2, b - s, cx - s // 2 + s, b)).resize((224, 224), Image.LANCZOS)
    a = c.getchannel("A")
    ramp = Image.new("L", (224, 1))
    ramp.putdata([min(255, int(255 * min(x, 223 - x) / 34)) for x in range(224)])
    down = Image.new("L", (1, 224))
    down.putdata([min(255, (223 - y) * 16) for y in range(224)])
    f = ImageChops.multiply(ImageChops.multiply(a, ramp.resize((224, 224))), down.resize((224, 224)))
    c.putalpha(ImageChops.lighter(f, ImageChops.multiply(a, a.point(lambda v: 255 if v > 235 else 0))))
    return c


for f in sorted(glob.glob(src + "/*.png")):
    im = Image.open(f).convert("RGBA")
    n = im.width
    r, g, b, a = im.split()
    a = a.point(lambda v: 0 if v < 10 else int((v - 10) * 255 / 245))
    e = int(n * 0.09)
    ramp = Image.new("L", (n, 1))
    ramp.putdata([min(255, int(255 * min(x, n - 1 - x) / e)) for x in range(n)])
    h = ramp.resize((n, n))
    v = Image.new("L", (1, n))
    v.putdata([min(255, int(255 * (n - 1 - y) / e)) for y in range(n)])
    v = v.resize((n, n))
    faded = ImageChops.multiply(ImageChops.multiply(a, h), v)
    solid = a.point(lambda x: 255 if x > 235 else 0)
    im.putalpha(ImageChops.lighter(faded, ImageChops.multiply(a, solid)))
    name = os.path.splitext(os.path.basename(f))[0]
    im.save(f"{out}/{name}.webp", quality=90, method=4)
    small(im).save(f"{out}/{name}-s.webp", quality=88)
