# Gera os ícones e a splash do app (usado pelo GitHub Actions).
import glob, os
from PIL import Image, ImageDraw, ImageFont
fontes = glob.glob('/usr/share/fonts/**/DejaVuSans-Bold.ttf', recursive=True)
def fonte(tam):
    return ImageFont.truetype(fontes[0], tam) if fontes else ImageFont.load_default(size=tam)
def marca(size, bg, sc=1.0):
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0) if bg is None else bg); d = ImageDraw.Draw(im)
    s = size * sc; o = (size - s) / 2
    if bg is not None: d.rectangle([0, 0, size, size * 0.13], fill='#111111')
    ft = fonte(int(s * 0.40)); t = 'R$'; b = d.textbbox((0, 0), t, font=ft); w = b[2] - b[0]; h = b[3] - b[1]
    d.text((o + (s - w) / 2 - b[0] - s * 0.06, o + (s - h) / 2 - b[1] + s * 0.03), t, font=ft, fill='#111111')
    r = s * 0.085; cx = o + s * 0.80; cy = o + s * 0.76; d.ellipse([cx - r, cy - r, cx + r, cy + r], fill='#E4002B')
    return im
os.makedirs('assets', exist_ok=True)
marca(1024, '#FFFFFF').convert('RGB').save('assets/icon-only.png')
marca(1024, None, 0.62).save('assets/icon-foreground.png')
Image.new('RGB', (1024, 1024), '#FFFFFF').save('assets/icon-background.png')
for nome, bg in (('splash.png', '#FFFFFF'), ('splash-dark.png', '#0E0E0E')):
    sp = Image.new('RGB', (2732, 2732), bg); sp.paste(marca(800, '#FFFFFF').convert('RGB'), (966, 966)); sp.save('assets/' + nome)
print('ícones gerados')
