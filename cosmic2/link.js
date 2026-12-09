// How the laptop and the iPad talk.
//
// The laptop (index.html?laptop, the Mac app's window) is the hub. The iPad opens the page from the web
// (index.html?ipad&join=<room>, the link in the laptop's QR code) and connects to it over the internet:
// WebRTC, found through the free PeerJS service. Two windows in one browser (?laptop and ?ipad, no
// join) talk through a BroadcastChannel instead, and index.html on its own shows both, linked in the page.

'use strict';

const SITE = 'https://avisahni005-svg.github.io/CERN/cosmic2/'; // the page on the web (GitHub Pages)

const Link = (() => {
  const join = (PARAMS.get('join') || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const ID = (r) => 'cosmic-scale-2-' + r;
  let role = null, onMsg = () => {}, onPeer = () => {};
  let room = join;
  let peer = null, host = null, online = false, tries = 0;
  const conns = new Set();
  const lastSeen = { bc: -1e9, peer: -1e9 }; // never, until the other side is heard
  let bc = null, local = null;
  let fontB64 = null;

  function roomCode() {
    let r = '';
    try { r = localStorage.getItem('cosmic2-room') || ''; } catch (e) { /* none */ }
    if (!r) {
      const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
      r = Array.from({ length: 6 }, () => abc[Math.floor(Math.random() * abc.length)]).join('');
      try { localStorage.setItem('cosmic2-room', r); } catch (e) { /* new each time then */ }
    }
    return r;
  }

  const web = /^https?:$/.test(location.protocol) && !/^(localhost|127\.|\[::1\])/.test(location.hostname);
  const base = () => (web ? location.origin + location.pathname : SITE);

  function deliver(m, via) {
    if (!m || typeof m !== 'object') return;
    if (m.hb) { lastSeen[via] = performance.now(); return; }
    lastSeen[via] = performance.now();
    if (m.font) { takeFont(m.font); return; }
    onMsg(m);
  }

  /* ---------- the font, in pieces (the iPad has no copy of its own) ---------- */

  const fontIn = { parts: [], n: 0 };
  function takeFont(f) {
    if (f.i === 0 || fontIn.n !== f.n) { fontIn.parts = []; fontIn.n = f.n; }
    fontIn.parts[f.i] = f.d;
    if (fontIn.parts.filter(Boolean).length === f.n) {
      const bin = atob(fontIn.parts.join(''));
      const b = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
      fontIn.parts = [];
      useFont(b.buffer);
    }
  }
  function sendFont(send) {
    if (!fontB64) return;
    const SIZE = 12000, n = Math.ceil(fontB64.length / SIZE);
    for (let i = 0; i < n; i++) send({ font: { i, n, d: fontB64.slice(i * SIZE, (i + 1) * SIZE) } });
  }

  /* ---------- PeerJS ---------- */

  function hostStart() {
    if (typeof peerjs === 'undefined') return;
    peer = new peerjs.Peer(ID(room), { debug: 0 });
    peer.on('open', () => { online = true; tries = 0; });
    peer.on('connection', (c) => {
      const gone = () => { conns.delete(c); onPeer(); };
      c.on('open', () => { conns.add(c); lastSeen.peer = performance.now(); sendFont((m) => c.send(m)); onPeer(); });
      c.on('data', (m) => { if (m && m.bye) { gone(); c.close(); return; } deliver(m, 'peer'); });
      c.on('close', gone);
      c.on('error', gone);
    });
    peer.on('disconnected', () => { online = false; if (!peer.destroyed) peer.reconnect(); });
    peer.on('error', (e) => {
      // reloaded, and the old page hasn't let go of the code yet: again shortly
      if (e.type === 'unavailable-id' && tries++ < 30) { online = false; peer.destroy(); setTimeout(hostStart, 2500); }
    });
  }

  function guestStart() {
    if (typeof peerjs === 'undefined') return;
    peer = new peerjs.Peer({ debug: 0 });
    const connect = () => {
      if (peer.destroyed || peer.disconnected) return;
      host = peer.connect(ID(room), { serialization: 'json', reliable: true });
      host.on('open', () => { lastSeen.peer = performance.now(); onPeer(); });
      host.on('data', (m) => deliver(m, 'peer'));
      host.on('close', () => { host = null; onPeer(); setTimeout(connect, 2000); });
    };
    peer.on('open', () => { online = true; connect(); });
    peer.on('disconnected', () => { online = false; if (!peer.destroyed) peer.reconnect(); });
    peer.on('error', (e) => { if (e.type === 'peer-unavailable' || e.type === 'network') setTimeout(connect, 2500); });
    addEventListener('pagehide', () => { if (host && host.open) host.send({ bye: 1 }); });
  }

  function send(m) {
    if (local) { const other = local; setTimeout(() => other(m), 0); return; }
    if (bc) bc.postMessage(m);
    if (role === 'laptop') conns.forEach((c) => { if (c.open) c.send(m); });
    else if (host && host.open) host.send(m);
  }

  return {
    // role: 'laptop' or 'ipad'; msg(m) is called with each message from the other side; peer() when the
    // other side comes or goes
    init(r, msg, peerChange) {
      role = r; onMsg = msg; onPeer = peerChange || (() => {});
      if (role === 'laptop') room = roomCode();
      const usePeer = role === 'laptop' ? !PARAMS.has('offline') : !!join;
      if ('BroadcastChannel' in window && !(role === 'ipad' && join)) {
        bc = new BroadcastChannel('cosmic-scale-2');
        bc.onmessage = (e) => { if (e.data && e.data.to === role) deliver(e.data.m, 'bc'); };
        const post = bc.postMessage.bind(bc);
        bc.postMessage = (m) => post({ to: role === 'laptop' ? 'ipad' : 'laptop', m });
        setInterval(() => bc.postMessage({ hb: role }), 1500);
        bc.postMessage({ hb: role });
      }
      if (usePeer) (role === 'laptop' ? hostStart : guestStart)();
      setInterval(() => { if (role === 'ipad' && host && host.open) host.send({ hb: 1 }); }, 2500);
      setInterval(() => { if (role === 'laptop') conns.forEach((c) => { if (c.open) c.send({ hb: 1 }); }); }, 2500);
    },
    // both views in one page: messages go straight across
    pair(laptopMsg, ipadMsg) {
      role = 'both';
      const a = (m) => (m && m.font ? takeFont(m.font) : laptopMsg(m));
      const b = (m) => (m && m.font ? takeFont(m.font) : ipadMsg(m));
      return { toLaptop: (m) => setTimeout(() => a(m), 0), toIpad: (m) => setTimeout(() => b(m), 0) };
    },
    send,
    // the other side is there: its heartbeat (every 2.5 s, even when nothing happens) came lately
    get other() {
      const now = performance.now();
      const open = role === 'laptop' ? [...conns].some((c) => c.open) : !!(host && host.open);
      return (open && now - lastSeen.peer < 8000) || now - lastSeen.bc < 4500;
    },
    get online() { return online && !!peer && !peer.disconnected; },
    get room() { return room; },
    ipadUrl: () => base() + '?ipad&join=' + room,
    setFont(b64) { fontB64 = b64; if (role === 'laptop') conns.forEach((c) => { if (c.open) sendFont((m) => c.send(m)); }); if (bc) sendFont((m) => bc.postMessage(m)); },
    get hasFont() { return !!fontB64; },
  };
})();
