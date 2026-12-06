// Cosmic Scale control panel: index.html?panel, installed as an app on the laptop.
// It is the hub the screen and the sliders join (see Link in app.js): it shows a link and a QR code for
// each. It keeps every postcard uploaded on the screen (the archive the screen's plot shows), saves each one
// as a PNG on this computer (in a folder picked here where the browser allows it, else in Downloads), and
// keeps a font file to use and hand to the screens. In the Mac app (mac/), window.cosmicApp saves the
// files, and opens the screen window it publishes over Syphon.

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

  const native = window.cosmicApp || null; // the Mac app
  const canPick = !native && 'showDirectoryPicker' in window;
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
    if (native) {
      $('p-choose').hidden = false;
      $('p-choose').textContent = 'CHOOSE ANOTHER FOLDER';
      folder.textContent = `They go into the folder “${await native.folder()}”.`;
      return;
    }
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
    if (native) { await native.chooseFolder(); showFolder(); return; }
    try {
      dir = await showDirectoryPicker({ id: 'cosmic-postcards', mode: 'readwrite', startIn: 'pictures' });
      await store.set('dir', dir);
    } catch (e) { /* cancelled */ }
    showFolder();
  }

  async function saveFile(blob, name, rec) {
    let where = 'Downloads';
    if (native) {
      where = await native.saveFile(name, await blob.arrayBuffer());
    } else if (dir && await allowed(false)) {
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
    addRecent(rec || null, where, blob);
    return name;
  }

  // the latest postcards: a picture, when and who, and (for uploaded ones) a way to take one out of the plot
  function addRecent(rec, where, blob) {
    const li = document.createElement('li');
    if (rec) li.dataset.id = rec.id;
    let pic;
    if (blob) {
      pic = document.createElement('a');
      pic.href = URL.createObjectURL(blob);
      pic.target = '_blank';
      const img = document.createElement('img');
      img.src = pic.href;
      img.alt = 'Postcard';
      pic.append(img);
    } else {
      pic = thumb(rec);
    }
    const label = document.createElement('span');
    const when = new Date(rec ? rec.time : Date.now()).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    label.textContent = [when, rec ? rec.name || 'ANONYMOUS' : null, where ? where.toUpperCase() : null].filter(Boolean).join(' · ');
    li.append(pic, label);
    if (rec) {
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.textContent = 'REMOVE';
      rm.addEventListener('click', () => removeCard(rec));
      li.append(rm);
    }
    const list = $('p-recent');
    list.prepend(li);
    while (list.children.length > 12) {
      const a = list.lastChild.querySelector('a');
      if (a) URL.revokeObjectURL(a.href);
      list.lastChild.remove();
    }
  }

  function thumb(rec) {
    const cv = document.createElement('canvas');
    const r = 0.26;
    cv.width = Math.round(CARD.w * r);
    cv.height = Math.round(CARD.h * r);
    const items = cardItems(rec.t, rec.pinned);
    Promise.all(items.map(loadItem)).then(() => {
      const c = cv.getContext('2d');
      c.setTransform(r, 0, 0, r, 0, 0);
      drawCard(c, items);
    });
    return cv;
  }

  /* ---------- the archive: every postcard uploaded, for the screens' plot ---------- */

  let archive = [];
  const archiveReady = store.get('archive').then((a) => { if (Array.isArray(a)) archive = a; });
  const keep = () => {
    store.set('archive', archive);
    // and a copy next to the PNGs, when there is a folder
    if (native) native.saveFile('cosmic-scale-postcards.json', new TextEncoder().encode(JSON.stringify(archive, null, 1)).buffer).catch(() => {});
    else if (dir) allowed(false).then(async (ok) => {
      if (!ok) return;
      try {
        const fh = await dir.getFileHandle('cosmic-scale-postcards.json', { create: true });
        const w = await fh.createWritable();
        await w.write(JSON.stringify(archive, null, 1));
        await w.close();
      } catch (e) { /* not this time */ }
    });
  };

  // uploaded on the screen: keep it, save its PNG here (other screens get it from Link)
  async function upload(rec) {
    await archiveReady;
    if (!rec || typeof rec.id !== 'string' || archive.some((r) => r.id === rec.id)) return;
    rec = {
      id: rec.id, t: +rec.t || 0, pinned: Array.isArray(rec.pinned) ? rec.pinned.filter((x) => typeof x === 'string') : [],
      name: String(rec.name || '').slice(0, 40), message: String(rec.message || '').slice(0, 240), time: +rec.time || Date.now(),
    };
    archive.push(rec);
    keep();
    queue = queue.then(() => makePostcard(cardItems(rec.t, rec.pinned)))
      .then(({ blob, name }) => saveFile(blob, name.replace('.png', `-${(rec.name || 'anonymous').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'anonymous'}.png`), rec))
      .then(() => toast('POSTCARD UPLOADED AND SAVED'))
      .catch(() => toast('COULD NOT SAVE THE POSTCARD'));
  }

  async function sendArchive(post) {
    await archiveReady;
    const n = Math.ceil(archive.length / 40);
    for (let i = 0; i < n; i++) post({ archive: { i, n, list: archive.slice(i * 40, (i + 1) * 40) } });
  }

  function removeCard(rec) {
    if (!confirm(`Take the postcard from ${rec.name || 'ANONYMOUS'} out of the plot? (The PNG stays.)`)) return;
    archive = archive.filter((r) => r.id !== rec.id);
    keep();
    send({ remove: rec.id });
    const li = document.querySelector(`#p-recent li[data-id="${rec.id}"]`);
    if (li) li.remove();
  }

  // asked for by a slider or a screen (or here): the name of the file saved, or null
  function print(p) {
    const job = queue.then(() => makePostcard(cardItems(p && typeof p.t === 'number' ? p.t : App.tTarget, p && Array.isArray(p.pinned) ? p.pinned : App.pinned)))
      .then(({ blob, name }) => saveFile(blob, name))
      .then((name) => { toast('POSTCARD SAVED · ' + name); return name; })
      .catch(() => { toast('COULD NOT SAVE THE POSTCARD'); return null; });
    queue = job;
    return job;
  }

  let queue = Promise.resolve();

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
    if (native) {
      $('p-install-hint').textContent = 'This is the Cosmic Scale app. Its screen window shows the screen and sends it to MadMapper (or any Syphon app) as “Cosmic Scale”.';
      $('p-native').hidden = false;
      return;
    }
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
    $('p-now').textContent = App.screenPhase === 'plot' ? 'THE PLOT: ALL THE POSTCARDS (ENTER ON THE SCREEN GOES BACK TO THE START)'
      : App.flowOn ? 'SOMEONE IS SIGNING A POSTCARD ON THE SCREEN'
      : App.phase === 'main'
        ? `${item.name} · ${size(item.size)}${App.pinned.length ? ` · ${App.pinned.length} ADDED` : ''}`
        : 'THE START SCREEN';
    $('p-archive').textContent = `${archive.length} in the plot so far.`;
    if (native) native.status().then((st) => {
      $('p-syphon').textContent = st.syphon;
      $('p-syphon').classList.toggle('on', !!st.publishing);
    }).catch(() => {});
  }

  // the buttons work from the start (init runs once the page has its fonts)
  setUpCards();
  $('p-choose').addEventListener('click', chooseFolder);
  $('p-allow').addEventListener('click', async () => { await allowed(true); showFolder(); });
  $('p-print').addEventListener('click', () => print({ t: App.tTarget, pinned: App.pinned }));
  $('p-restart').addEventListener('click', restart);
  if (native) {
    $('p-screenwin').addEventListener('click', () => native.openScreen());
    native.setRoom(Link.room);
  }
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
    await archiveReady;
    archive.slice(-12).forEach((rec) => addRecent(rec, null));
  }

  return { init, print, upload, sendArchive };
})();
