# The tray's three faces: blue while nothing is proxied, green while the system
# proxy is on, purple while TUN is on. Run from the repo root:
#
#     python build/make_tray_icons.py
#
# The artwork and its keying live in iconlib.py, shared with make_icons.py (the
# application icon): all the drawings arrived flattened onto the same checkerboard
# plate, and only the old *white* one ever needed a second copy to be cut from.
#
# Sizes stop at 64: the notification area asks for 16/20/24/32, and a 256 frame
# would be a quarter of a megabyte of PNG inside the executable for a picture
# Windows will never draw at that size.
import os

from iconlib import ICONS, silhouette, square

# (source drawing, output icon). The idle face is the blue one, the program's own
# default (see make_icons.py and main.go); green and purple are the two modes.
FACES = [
    ('image.png', 'eagle_tray_idle.ico'),
    ('eagle_active.jpg', 'eagle_tray_proxy.ico'),
    ('image-zise.png', 'eagle_tray_tun.ico'),
]

ICO_SIZES = [(s, s) for s in (16, 20, 24, 32, 40, 48, 64)]


def main():
    for src, out in FACES:
        path = os.path.join(ICONS, src)
        square(path, silhouette(path), 256).save(os.path.join(ICONS, out), sizes=ICO_SIZES)
        print('wrote', out)


if __name__ == '__main__':
    main()
