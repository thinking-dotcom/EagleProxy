# The application icon: the blue eagle head (image.png) — the default face of the
# program, on the executable, the taskbar, the window and the About card. The
# tray's three faces (blue default, green for the system proxy, purple for TUN)
# are made by make_tray_icons.py; this script also makes the two PNGs the
# window's own pages read (the favicon and the About card's mark).
#
# Run from the repo root: python build/make_icons.py
# No dependencies beyond Pillow.
#
# eagle.ico keeps its frames as PNGs here; the build rewrites it into the
# executable's resource with uncompressed frames (tools/mkico, release.ps1),
# because the window framework asks for it with LoadIcon, which reads only that
# form — a PNG frame read that way comes out as a black square.
from PIL import Image
import os

from iconlib import BASE, ICONS, silhouette, square

SRC = os.path.join(ICONS, 'image.png')
ICO_SIZES = [(s, s) for s in (16, 24, 32, 48, 64, 128, 256)]


def main():
    art = square(SRC, silhouette(SRC), 1024)
    art.save(os.path.join(BASE, 'build', 'appicon.png'))
    art.save(os.path.join(ICONS, 'eagle.ico'), sizes=ICO_SIZES)
    art.resize((64, 64), Image.LANCZOS).save(os.path.join(ICONS, 'eagle_64.png'))
    art.resize((32, 32), Image.LANCZOS).save(os.path.join(ICONS, 'eagle_32.png'))
    print('done: build/appicon.png, eagle.ico (PNG frames), eagle_64.png, eagle_32.png')


if __name__ == '__main__':
    main()
