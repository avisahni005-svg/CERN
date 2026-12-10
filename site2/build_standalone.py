"""Build cern-2.0.html: index.html with every image inlined, so it opens as a single file.

Run from this folder:  python3 build_standalone.py
"""
import base64
import re

s = open('index.html').read()


def uri(name):
    mime = 'image/svg+xml' if name.endswith('.svg') else 'image/jpeg'
    return f'data:{mime};base64,' + base64.b64encode(open('assets/' + name, 'rb').read()).decode()


# inline each <img> once and tag it, so the script can reuse the same data for event images
static = set(re.findall(r'src="assets/([\w.-]+)"', s))
s = re.sub(r'src="assets/([\w.-]+)"', lambda m: f'src="{uri(m.group(1))}" data-asset="{m.group(1)}"', s)
# event-only images (not already on the page as <img>) go into a lookup table
extra = sorted(set(re.findall(r"img: 'assets/([\w.-]+)'", s)) - static)
table = 'const EXTRA_ASSETS = {' + ','.join(f"'{n}':'{uri(n)}'" for n in extra) + '};\n'
s = re.sub(r"img: 'assets/([\w.-]+)'", r"img: A('\1')", s)
s = s.replace("const HOMES = ", table + "const A = (n) => EXTRA_ASSETS[n] || document.querySelector('img[data-asset=\"' + n + '\"]').src;\nconst HOMES = ", 1)
assert 'assets/' not in s

head, rest = s.split('</style>', 1)
out = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
       '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
       + head + '</style>\n</head>\n<body>\n' + rest.strip() + '\n</body>\n</html>\n')
open('cern-2.0.html', 'w').write(out)
print(len(out) // 1024, 'KB')
