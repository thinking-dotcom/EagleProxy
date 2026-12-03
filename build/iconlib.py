# Shared artwork handling for the icon generators beside this file (make_icons.py
# for the application icon, make_tray_icons.py for the tray's three faces).
#
# Every drawing in frontend/public/fa/icon arrived flattened onto a checkerboard
# "transparency" plate, so alpha is recovered rather than read: a flood key from
# the border over the plate's greys, median-filtered to take off the keyed edge's
# blur. The blue drawing keys cleanly on its own — no second copy is needed the
# way the old white artwork needed one to be cut from.
from PIL import Image, ImageFilter
from collections import deque
import os

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS = os.path.join(BASE, 'frontend', 'public', 'fa', 'icon')


def silhouette(path):
    """Alpha of the drawing, flood keyed from the border over the plate's greys."""
    im = Image.open(path).convert('RGB')
    w, h = im.size
    px = im.load()

    def plate(p):
        r, g, b = p
        return max(r, g, b) - min(r, g, b) <= 10 and min(r, g, b) >= 205

    out = bytearray(w * h)
    q = deque()
    for x in range(w):
        q.append((x, 0))
        q.append((x, h - 1))
    for y in range(h):
        q.append((0, y))
        q.append((w - 1, y))
    while q:
        x, y = q.popleft()
        i = y * w + x
        if out[i] or not plate(px[x, y]):
            continue
        out[i] = 1
        if x > 0:
            q.append((x - 1, y))
        if x + 1 < w:
            q.append((x + 1, y))
        if y > 0:
            q.append((x, y - 1))
        if y + 1 < h:
            q.append((x, y + 1))

    mask = Image.frombytes('L', (w, h), bytes(0 if out[i] else 255 for i in range(w * h)))
    # The keyed edge carries the plate's blur; a median pass takes it off.
    return mask.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(1.0))


def square(art_path, mask, size=256):
    """The artwork cut with the silhouette, on nothing, in a square canvas."""
    bbox = mask.getbbox()
    w, h = mask.size
    art = Image.open(art_path).convert('RGB').resize((w, h), Image.LANCZOS).convert('RGBA')
    art.putalpha(mask)
    art = art.crop(bbox)
    # On nothing: the icon carries its own alpha, so a light surface shows its own
    # colour behind the bird rather than a square of somebody else's background.
    side = max(art.size)
    margin = int(side * 0.02)
    canvas = Image.new('RGBA', (side + margin * 2, side + margin * 2), (0, 0, 0, 0))
    canvas.paste(art, ((canvas.size[0] - art.size[0]) // 2, (canvas.size[1] - art.size[1]) // 2), art)
    return canvas.resize((size, size), Image.LANCZOS)
