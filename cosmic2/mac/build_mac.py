#!/usr/bin/env python3
"""Builds "Cosmic Scale.app" for Macs with Apple Silicon (M1–M4), from any computer (Linux too).

    python3 cosmic2/mac/build_mac.py [--out DIR] [--no-font] [--no-sign]

It downloads Electron for macOS (arm64) and node-syphon (with the Syphon framework), puts the panel and the
screen (main.js, preload.js and a copy of cosmic2/ as web/) inside, renames everything to Cosmic Scale, gives it
the camera wording and an icon, signs it ad hoc (with rcodesign, if it is on the PATH or in --rcodesign),
and zips it with its symlinks: DIR/Cosmic-Scale-mac-arm64.zip.

The licensed font (cosmic2/fonts/AkkuratMonoLL-Regular.otf) goes in when it is there, unless --no-font:
never put a build with the font anywhere public.
"""

import argparse
import hashlib
import json
import os
import plistlib
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request

ELECTRON = '45.6.1'
NODE_SYPHON = '1.5.5'
NAME = 'Cosmic Scale'
EXE = 'Cosmic Scale'
BUNDLE_ID = 'org.cosmicscale.app'
VERSION = '2.0.0'

HERE = os.path.dirname(os.path.abspath(__file__))
COSMIC = os.path.dirname(HERE)
WEB_FILES = ['index.html', 'core.js', 'audio.js', 'link.js', 'hands.js', 'story.js', 'space.js', 'ipad.js', 'laptop.js', 'main.js', 'data.js', 'ipad.webmanifest']
WEB_DIRS = ['assets', 'images', 'vendor']


def fetch(url, cache):
    os.makedirs(cache, exist_ok=True)
    path = os.path.join(cache, url.rsplit('/', 1)[-1].split('?')[0])
    if not os.path.exists(path):
        print('downloading', url)
        with urllib.request.urlopen(url) as r, open(path + '.part', 'wb') as f:
            shutil.copyfileobj(r, f)
        os.replace(path + '.part', path)
    return path


def npm_tarball(name, version, cache):
    with urllib.request.urlopen(f'https://registry.npmjs.org/{name}/{version}') as r:
        meta = json.load(r)
    path = fetch(meta['dist']['tarball'], cache)
    # the registry's checksum
    want = meta['dist'].get('integrity', '')
    if want.startswith('sha512-'):
        import base64
        got = 'sha512-' + base64.b64encode(hashlib.sha512(open(path, 'rb').read()).digest()).decode()
        if got != want:
            sys.exit(f'{name}: checksum does not match')
    return path, meta


def unpack_npm(tgz, dest):
    os.makedirs(dest, exist_ok=True)
    with tarfile.open(tgz) as t:
        for m in t.getmembers():
            if not m.name.startswith('package/') or '..' in m.name or m.issym() or m.islnk():
                continue
            m.name = m.name[len('package/'):]
            t.extract(m, dest)


def unzip_with_links(zpath, dest):
    # the system unzip keeps the frameworks' symlinks
    subprocess.run(['unzip', '-q', '-o', zpath, '-d', dest], check=True)


def plist(path, change):
    with open(path, 'rb') as f:
        d = plistlib.load(f)
    change(d)
    with open(path, 'wb') as f:
        plistlib.dump(d, f)


def make_icns(out):
    from PIL import Image
    src = os.path.join(COSMIC, 'assets', 'icons', 'icon-512.png')
    im = Image.open(src).convert('RGBA')
    big = im.resize((1024, 1024), Image.LANCZOS)
    big.save(out, format='ICNS', append_images=[im.resize((s, s), Image.LANCZOS) for s in (16, 32, 64, 128, 256, 512)])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(COSMIC, 'dist'))
    ap.add_argument('--cache', default=os.path.join(tempfile.gettempdir(), 'cosmic-mac-cache'))
    ap.add_argument('--no-font', action='store_true')
    ap.add_argument('--no-sign', action='store_true')
    ap.add_argument('--rcodesign', default=shutil.which('rcodesign'))
    a = ap.parse_args()

    work = tempfile.mkdtemp(prefix='cosmic-mac-')
    base = f'https://github.com/electron/electron/releases/download/v{ELECTRON}/'
    ezip = fetch(base + f'electron-v{ELECTRON}-darwin-arm64.zip', a.cache)
    sums = urllib.request.urlopen(base + 'SHASUMS256.txt').read().decode()
    want = [l.split()[0] for l in sums.splitlines() if l.endswith(f'electron-v{ELECTRON}-darwin-arm64.zip')]
    if not want or hashlib.sha256(open(ezip, 'rb').read()).hexdigest() != want[0]:
        sys.exit('Electron: checksum does not match')
    unzip_with_links(ezip, work)

    app = os.path.join(work, NAME + '.app')
    os.rename(os.path.join(work, 'Electron.app'), app)
    C = os.path.join(app, 'Contents')

    # the names: the app, its program, its helpers (as electron-packager does)
    os.rename(os.path.join(C, 'MacOS', 'Electron'), os.path.join(C, 'MacOS', EXE))
    fw = os.path.join(C, 'Frameworks')
    for suffix, sid in [('', ''), (' (GPU)', '.gpu'), (' (Plugin)', '.plugin'), (' (Renderer)', '.renderer')]:
        old = os.path.join(fw, f'Electron Helper{suffix}.app')
        if not os.path.exists(old):
            continue
        new = os.path.join(fw, f'{EXE} Helper{suffix}.app')
        os.rename(old, new)
        os.rename(os.path.join(new, 'Contents', 'MacOS', f'Electron Helper{suffix}'), os.path.join(new, 'Contents', 'MacOS', f'{EXE} Helper{suffix}'))

        def helper(d, suffix=suffix, sid=sid):
            d['CFBundleName'] = f'{NAME} Helper{suffix}'
            d['CFBundleDisplayName'] = f'{NAME} Helper{suffix}'
            d['CFBundleExecutable'] = f'{EXE} Helper{suffix}'
            d['CFBundleIdentifier'] = f'{BUNDLE_ID}.helper{sid}'
        plist(os.path.join(new, 'Contents', 'Info.plist'), helper)

    def main_plist(d):
        d.update({
            'CFBundleName': NAME, 'CFBundleDisplayName': NAME, 'CFBundleExecutable': EXE,
            'CFBundleIdentifier': BUNDLE_ID, 'CFBundleIconFile': 'cosmic-scale.icns',
            'CFBundleShortVersionString': VERSION, 'CFBundleVersion': VERSION,
            'LSApplicationCategoryType': 'public.app-category.entertainment',
            'NSCameraUsageDescription': 'The Cosmic Scale follows visitors’ hands with the camera, to move through the postcards.',
            'NSHumanReadableCopyright': 'The Cosmic Scale',
        })
        d.pop('ElectronAsarIntegrity', None)
        for k in ['NSMicrophoneUsageDescription', 'NSAudioCaptureUsageDescription', 'NSBluetoothAlwaysUsageDescription', 'NSBluetoothPeripheralUsageDescription']:
            d.pop(k, None)
    plist(os.path.join(C, 'Info.plist'), main_plist)

    R = os.path.join(C, 'Resources')
    for f in ['default_app.asar', 'electron.icns']:
        if os.path.exists(os.path.join(R, f)):
            os.remove(os.path.join(R, f))
    make_icns(os.path.join(R, 'cosmic-scale.icns'))

    # the app: main.js, preload.js, the pages, node-syphon and the Syphon framework
    A = os.path.join(R, 'app')
    os.makedirs(A)
    for f in ['main.js', 'preload.js']:
        shutil.copy(os.path.join(HERE, f), A)
    pkg = json.load(open(os.path.join(HERE, 'package.json')))
    pkg.pop('devDependencies', None)
    pkg.pop('scripts', None)
    json.dump(pkg, open(os.path.join(A, 'package.json'), 'w'), indent=2)

    web = os.path.join(A, 'web')
    os.makedirs(web)
    for f in WEB_FILES:
        shutil.copy(os.path.join(COSMIC, f), web)
    for d in WEB_DIRS:
        shutil.copytree(os.path.join(COSMIC, d), os.path.join(web, d))
    font = os.path.join(COSMIC, 'fonts', 'AkkuratMonoLL-Regular.otf')
    if os.path.exists(font) and not a.no_font:
        os.makedirs(os.path.join(web, 'fonts'))
        shutil.copy(font, os.path.join(web, 'fonts'))
        print('font: in')
    else:
        print('font: not in (choose it once: menu Postcards → Choose the Font File…)')

    nm = os.path.join(A, 'node_modules')
    tgz, meta = npm_tarball('node-syphon', NODE_SYPHON, a.cache)
    unpack_npm(tgz, os.path.join(nm, 'node-syphon'))
    # a build leftover (a static library): not needed, and not something to sign
    for left in ['nothing.a']:
        f = os.path.join(nm, 'node-syphon', 'dist', 'bin', left)
        if os.path.exists(f):
            os.remove(f)
    deps = dict(meta.get('dependencies', {}))
    done = set()
    while deps:
        name, rng = deps.popitem()
        if name in done:
            continue
        done.add(name)
        with urllib.request.urlopen(f'https://registry.npmjs.org/{name}/latest') as r:
            ver = json.load(r)['version']
        t, m = npm_tarball(name, ver, a.cache)
        unpack_npm(t, os.path.join(nm, name))
        deps.update({k: v for k, v in m.get('dependencies', {}).items() if k not in done})
    szip = fetch('https://github.com/benoitlahoz/node-syphon/releases/latest/download/SyphonFramework.zip', a.cache)
    frameworks = os.path.join(nm, 'node-syphon', 'dist', 'Frameworks')
    os.makedirs(frameworks, exist_ok=True)
    unzip_with_links(szip, frameworks)
    shutil.rmtree(os.path.join(frameworks, '__MACOSX'), ignore_errors=True)

    # signed ad hoc, all of it (an Apple Silicon Mac runs nothing unsigned)
    if not a.no_sign:
        if not a.rcodesign:
            sys.exit('rcodesign not found: install apple-codesign, pass --rcodesign, or --no-sign (then sign on the Mac: codesign --force --deep -s - "Cosmic Scale.app")')
        subprocess.run([a.rcodesign, 'sign', app], check=True, stdout=subprocess.DEVNULL)
        print('signed (ad hoc)')

    os.makedirs(a.out, exist_ok=True)
    out = os.path.join(os.path.abspath(a.out), 'Cosmic-Scale-mac-arm64.zip')
    if os.path.exists(out):
        os.remove(out)
    subprocess.run(['zip', '-qry', out, NAME + '.app'], cwd=work, check=True)
    shutil.rmtree(work, ignore_errors=True)
    print(out, f'{os.path.getsize(out) / 1e6:.0f} MB')


if __name__ == '__main__':
    main()
