"""Build one self-contained HTML file of the Screen + Slider sketch: code, styles, the ruler and logo,
all 55 photos and (if scale/fonts/ has it) the Akkurat Mono font are embedded, so it runs from disk
and can save prints.

    python3 cosmic-scale/build.py      -> cosmic-scale-screen.html next to the cosmic-scale/ folder

The output embeds the licensed font when it is present, so it is gitignored: share it, don't commit it.
"""
import base64, io, os, re
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'cosmic-scale-screen.html')
FONT = os.path.join(ROOT, 'scale', 'fonts', 'AkkuratMonoLL-Regular.otf')
IMAGES = os.path.join(ROOT, 'scale', 'images')
MAX_W = 1300   # the print draws the photo 1740 px wide; the sources are about 1200
QUALITY = 84


def data_url(path, mime):
    with open(path, 'rb') as f:
        return f'data:{mime};base64,' + base64.b64encode(f.read()).decode()


def image_data(slug):
    for ext in ('jpg', 'png', 'jpeg', 'webp'):
        p = os.path.join(IMAGES, f'{slug}.{ext}')
        if os.path.exists(p):
            im = Image.open(p).convert('RGB')
            if im.width > MAX_W:
                im = im.resize((MAX_W, round(im.height * MAX_W / im.width)), Image.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, 'JPEG', quality=QUALITY, optimize=True, progressive=True)
            return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()
    return None


def main():
    read = lambda *p: open(os.path.join(*p), encoding='utf-8').read()
    html = read(HERE, 'index.html')
    css = read(HERE, 'style.css')
    if os.path.exists(FONT):
        css = css.replace('url("../scale/fonts/AkkuratMonoLL-Regular.otf")', 'url("' + data_url(FONT, 'font/otf') + '")')
    else:
        css = re.sub(r'@font-face \{[^}]*Akkurat[^}]*\}\n', '', css)
    html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '</style>')

    data_js = read(ROOT, 'scale', 'data.js')
    slugs = re.findall(r"^\s*\['([a-z0-9-]+)',", data_js, re.M)
    images = {s: image_data(s) for s in slugs}
    missing = [s for s, d in images.items() if not d]
    entries = ',\n'.join(f'"{s}": "{d}"' for s, d in images.items() if d)
    assets = (f'window.ASSET_DATA = {{ ruler: "{data_url(os.path.join(HERE, "assets", "ruler.png"), "image/png")}", '
              f'logo: "{data_url(os.path.join(HERE, "assets", "logo.svg"), "image/svg+xml")}" }};')

    js = data_js + '\n' + read(HERE, 'descriptions.js') + '\n' + read(HERE, 'pinch.js') + '\n' + read(HERE, 'app.js')
    scripts = re.search(r'<script src="../scale/data.js"></script>.*?<script src="app.js"></script>', html, re.S).group(0)
    html = html.replace(scripts, '<script>window.IMAGE_DATA = {\n' + entries + '\n};\n' + assets
                        + '</script>\n<script>\n' + js + '</script>')
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(html)
    print(f'{OUT}: {os.path.getsize(OUT) / 1e6:.1f} MB, {len(slugs) - len(missing)} images, '
          f'font {"embedded" if os.path.exists(FONT) else "not found (IBM Plex Mono fallback)"}'
          + (f', missing: {missing}' if missing else ''))


if __name__ == '__main__':
    main()
