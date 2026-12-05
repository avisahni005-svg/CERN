"""Build cosmic/dist/cosmic-scale.html: one file with the images (and the font, if it is in fonts/) inside,
so it can be opened straight from disk or copied to another computer.  Run: python3 cosmic/build.py"""
import base64, json, os, re

here = os.path.dirname(os.path.abspath(__file__))
read = lambda p: open(os.path.join(here, p), encoding='utf-8').read()
b64 = lambda p: base64.b64encode(open(os.path.join(here, p), 'rb').read()).decode()

html = read('index.html')
font = 'fonts/AkkuratMonoLL-Regular.otf'
if os.path.exists(os.path.join(here, font)):
    html = html.replace(f'url("{font}")', f'url("data:font/otf;base64,{b64(font)}")')
else:
    print('no', font, '- the single file will use IBM Plex Mono')

images = {f[:-4]: 'data:image/jpeg;base64,' + b64('images/' + f)
          for f in sorted(os.listdir(os.path.join(here, 'images'))) if f.endswith('.jpg')}
data = 'window.IMAGE_DATA = ' + json.dumps(images, indent=0) + ';\n'
data += 'window.ASSET_DATA = ' + json.dumps({'logo': 'data:image/svg+xml;base64,' + b64('assets/cern-logo.svg')}) + ';\n'
inline = lambda name: '<script>\n' + read(name) + '\n</script>'
html = html.replace('<script src="data.js"></script>', '<script>' + data + '</script>\n<script src="data.js"></script>')
html = re.sub(r'<script src="([^"]+)"></script>', lambda m: inline(m.group(1)), html)

os.makedirs(os.path.join(here, 'dist'), exist_ok=True)
out = os.path.join(here, 'dist', 'cosmic-scale.html')
open(out, 'w', encoding='utf-8').write(html)
print(out, f'{os.path.getsize(out) / 1e6:.1f} MB, {len(images)} images')
