// Starts the page as one of the screens:
//   index.html?laptop   screen 1, the laptop window (the Mac app opens this one)
//   index.html?ipad     screen 2, the iPad (with &join=<room>, from the laptop's QR code)
//   index.html          both, side by side in one page, to try it all on one computer

'use strict';

(async () => {
  const view = PARAMS.has('laptop') ? 'laptop' : PARAMS.has('ipad') ? 'ipad' : 'both';
  document.body.classList.add('view-' + view);
  const cvL = document.getElementById('laptop'), cvI = document.getElementById('ipad');
  let lap = null, pad = null;

  if (view === 'both') {
    const ch = Link.pair((m) => lap && lap.take(m), (m) => pad && pad.fromLaptop(m));
    lap = Laptop.create(cvL, (m) => ch.toIpad(m), { standalone: false });
    pad = Ipad.create(cvI, (m) => ch.toLaptop(m), { master: true });
  } else if (view === 'laptop') {
    lap = Laptop.create(cvL, (m) => Link.send(m), { standalone: true });
    Link.init('laptop', (m) => lap.take(m), () => setTimeout(() => lap.wantState(), 300));
  } else {
    pad = Ipad.create(cvI, (m) => Link.send(m), { master: true });
    // the laptop (re)joined: tell it where the story is
    Link.init('ipad', (m) => pad.fromLaptop(m), () => setTimeout(() => { Link.send({ st: pad.state() }); Link.send({ wantCards: 1 }); }, 300));
  }

  loadAll();
  loadAssetsOnce();
  if (lap) await Space.init();

  // the licensed font, where there is a copy (the Mac app, or cosmic2/fonts/ when served from a computer)
  fetch('fonts/AkkuratMonoLL-Regular.otf').then((r) => (r.ok ? r.arrayBuffer() : null)).then((buf) => {
    if (!buf || buf.byteLength < 1000) return;
    useFont(buf.slice(0));
    if (view === 'laptop') {
      let bin = '';
      const b = new Uint8Array(buf);
      for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
      Link.setFont(btoa(bin));
    }
  }).catch(() => {});

  const resize = () => { if (lap) lap.resize(); if (pad) pad.resize(); };
  addEventListener('resize', resize);
  if (window.visualViewport) visualViewport.addEventListener('resize', resize);

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.key === 'f' || e.key === 'F') && !e.repeat) {
      const el = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen(); else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
      return;
    }
    // both in one page: the postcards take their keys while they are up, the iPad the rest
    const used = (lap && (view === 'laptop' || lap.phase === 'space' || e.key === 'q' || e.key === 'Q') && lap.key(e)) || (pad && pad.key(e));
    if (used) e.preventDefault();
  });

  // the Mac app's menu
  if (window.cosmicApp && window.cosmicApp.onCommand) {
    window.cosmicApp.onCommand((cmd) => {
      if (cmd === 'qr' && lap) lap.key({ key: 'q' });
      if (cmd === 'restart' && lap) lap.key({ key: 'Escape' });
      if (cmd === 'save-last') { const r = Space.archive[Space.archive.length - 1]; if (r) Laptop.savePostcard(r, true); }
    });
  }

  const loop = (now) => {
    if (lap) lap.frame(now);
    if (pad) pad.frame(now);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
})();
