// Cosmic Scale control panel: index.html?panel, installed as an app on the laptop.
// It is the hub the screen and the sliders join (see Link in app.js): it shows a link and a QR code for
// each, makes the postcards asked for on any of them and saves them on this computer (in a folder picked
// here where the browser allows it, else in Downloads), and keeps a font file to use and hand to the screens.

'use strict';

window.Panel = (() => {
  if (!Link.panel) return null;

  // the panel can be installed as an app (Chrome, Edge: the manifest; Safari: File → Add to Dock)
  const manifest = document.createElement('link');
  manifest.rel = 'manifest';
  manifest.href = 'panel.webmanifest';
  document.head.appendChild(manifest);
  document.title = 'Cosmic Scale · Control Panel';
  let installPrompt = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; showInstall(); });
  addEventListener('appinstalled', () => { installPrompt = null; showInstall(); });

  const $ = (id) => document.getElementById(id);

  /* ---------- kept between visits: the folder and the font (IndexedDB) ---------- */

  const store = (() => {
    let db = null;
    const open = () => db || (db = new Promise((resolve, reject) => {
      const r = indexedDB.open('cosmic-scale-panel', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
    const run = (mode, fn) => open().then((d) => new Promise((resolve, reject) => {
      const tx = d.transaction('kv', mode);
      const r = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(r.result);
      tx.onerror = () => reject(tx.error);
    }));
    return {
      get: (k) => run('readonly', (s) => s.get(k)).catch(() => undefined),
      set: (k, v) => run('readwrite', (s) => s.put(v, k)).catch(() => undefined),
    };
  })();

  /* ---------- links and QR codes ---------- */

  function qrDataURL(text) {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    return q.createDataURL(8, 2);
  }

  function setUpCards() {
    document.querySelectorAll('#panel .card').forEach((card) => {
      const url = Link.urlFor(card.dataset.view);
      card.querySelector('.qr').src = qrDataURL(url);
      const a = card.querySelector('.url');
      a.href = url;
      a.textContent = url;
      card.querySelector('.open').href = url;
      card.querySelector('.copy').addEventListener('click', async (e) => {
        try { await navigator.clipboard.writeText(url); e.target.textContent = 'COPIED'; } catch (err) { e.target.textContent = 'COPY FAILED'; }
        setTimeout(() => { e.target.textContent = 'COPY LINK'; }, 1600);
      });
    });
  }

  /* ---------- postcards: into a folder, or Downloads ---------- */

  const canPick = 'showDirectoryPicker' in window;
  let dir = null;

  async function allowed(ask) {
    if (!dir) return false;
    const o = { mode: 'readwrite' };
    try {
      if ((await dir.queryPermission(o)) === 'granted') return true;
      return ask ? (await dir.requestPermission(o)) === 'granted' : false;
    } catch (e) { return false; }
  }

  async function showFolder() {
    const folder = $('p-folder');
    if (!canPick) {
      folder.textContent = 'They go into your Downloads folder.';
      return;
    }
    $('p-choose').hidden = false;
    $('p-choose').textContent = dir ? 'CHOOSE ANOTHER FOLDER' : 'CHOOSE A FOLDER';
    if (!dir) {
      folder.textContent = 'They go into your Downloads folder, or choose a folder for them.';
      $('p-allow').hidden = true;
      return;
    }
    const ok = await allowed(false);
    folder.textContent = ok
      ? `They go into the folder “${dir.name}”.`
      : `They go into the folder “${dir.name}” once you allow it (until then, into Downloads).`;
    $('p-allow').hidden = ok;
  }

  async function chooseFolder() {
    try {
      dir = await showDirectoryPicker({ id: 'cosmic-postcards', mode: 'readwrite', startIn: 'pictures' });
      await store.set('dir', dir);
    } catch (e) { /* cancelled */ }
    showFolder();
  }

  async function saveFile(blob, name) {
    let where = 'Downloads';
    if (dir && await allowed(false)) {
      try {
        const fh = await dir.getFileHandle(name, { create: true });
        const w = await fh.createWritable();
        await w.write(blob);
        await w.close();
        where = dir.name;
      } catch (e) { download(blob, name); }
    } else {
      download(blob, name);
    }
    addRecent(blob, name, where);
    return name;
  }

  function addRecent(blob, name, where) {
    const url = URL.createObjectURL(blob);
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    const img = document.createElement('img');
    img.src = url;
    img.alt = name;
    const label = document.createElement('span');
    label.textContent = `${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${where.toUpperCase()}`;
    a.append(img, label);
    li.append(a);
    const list = $('p-recent');
    list.prepend(li);
    while (list.children.length > 8) {
      URL.revokeObjectURL(list.lastChild.querySelector('a').href);
      list.lastChild.remove();
    }
  }

  // asked for by a slider or a screen (or here): the name of the file saved, or null
  let queue = Promise.resolve();
  function print(p) {
    const job = queue.then(() => makePostcard(cardItems(p && typeof p.t === 'number' ? p.t : App.tTarget, p && Array.isArray(p.pinned) ? p.pinned : App.pinned)))
      .then(({ blob, name }) => saveFile(blob, name))
      .then((name) => { toast('POSTCARD SAVED · ' + name); return name; })
      .catch(() => { toast('COULD NOT SAVE THE POSTCARD'); return null; });
    queue = job;
    return job;
  }

  /* ---------- the font ---------- */

  function toBase64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  async function takeFont(buf, name, keep) {
    if (!(await useFont(buf.slice(0)))) { toast('THAT FILE IS NOT A FONT THIS BROWSER CAN USE'); return; }
    if (keep) await store.set('font', { name, buf });
    $('p-font').textContent = name.replace(/\.(otf|ttf|woff2?)$/i, '');
    Link.setFont(toBase64(buf));
  }

  /* ---------- installing ---------- */

  function showInstall() {
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const safari = /Safari\//.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent);
    $('p-install').hidden = !installPrompt;
    $('p-install-hint').textContent = standalone
      ? 'Installed: this panel runs as an app on this computer.'
      : installPrompt
        ? 'Install this panel as an app: it gets its own window and icon, and opens without a browser tab.'
        : safari
          ? 'To install it as an app: in Safari, File → Add to Dock.'
          : 'To install it as an app: in Chrome or Edge, the install icon at the right of the address bar (or the ⋮ menu → Cast, save and share → Install page as app).';
  }

  /* ---------- live status ---------- */

  // 3.0 × 10^10 → 3.0 × 10¹⁰ NM
  const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  const size = (s) => s.replace(/\^(-?\d+)/, (m, e) => [...e].map((ch) => SUP[ch]).join('')) + ' NM';

  function status() {
    const on = Link.online;
    $('p-online').textContent = on ? 'ONLINE' : 'CONNECTING…';
    $('p-online').classList.toggle('on', on);
    document.querySelectorAll('#panel .card').forEach((card) => {
      const n = Link.count(card.dataset.view);
      const el = card.querySelector('.count');
      el.textContent = n ? `${n} CONNECTED` : 'NOT CONNECTED';
      el.classList.toggle('on', n > 0);
    });
    const item = ITEMS[clamp(Math.round(App.tTarget), 0, N - 1)];
    $('p-now').textContent = App.phase === 'main'
      ? `${item.name} · ${size(item.size)}${App.pinned.length ? ` · ${App.pinned.length} ADDED` : ''}`
      : 'THE START SCREEN';
  }

  // the buttons work from the start (init runs once the page has its fonts)
  setUpCards();
  $('p-choose').addEventListener('click', chooseFolder);
  $('p-allow').addEventListener('click', async () => { await allowed(true); showFolder(); });
  $('p-print').addEventListener('click', () => print({ t: App.tTarget, pinned: App.pinned }));
  $('p-restart').addEventListener('click', restart);
  $('p-fontbtn').addEventListener('click', () => $('p-fontfile').click());
  $('p-fontfile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) await takeFont(await f.arrayBuffer(), f.name, true);
    e.target.value = '';
  });
  App.saveFile = saveFile;

  async function init() {
    showInstall();
    status();
    setInterval(status, 500);
    if (canPick) dir = (await store.get('dir')) || null;
    showFolder();
    const font = await store.get('font');
    if (font && font.buf) takeFont(font.buf, font.name, false);
  }

  return { init, print };
})();
