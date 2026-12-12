/* ARENA 32 — modo multiplayer 3D (X1 e 2X2) DENTRO do jogo original.
   Reaproveita do index.html: personagens/skins, câmera, controles de toque e de PC, HUD (e editor de HUD), armas, sons e efeitos.
   O servidor decide tudo (vida, munição, posição, dano, rounds). Aqui só se desenha, se prevê o próprio movimento e se envia a intenção. */
(function () {
  if (typeof sc === 'undefined' || typeof mk !== 'function') return;
  const Qs = new URLSearchParams(location.search), CODE = (Qs.get('mp') || '').toUpperCase(), CFG = window.A32CFG || {}, OX = 3000, Mini = window.A32Mini, NC = window.A32Netcode;
  const MP = window.MP = { active: false, update() { } };
  if (!CODE || !Mini || !NC || !window.A32Net) return;
  MP.active = true;
  const W = Mini.WEAPONS, el = id => document.getElementById(id), H2 = Math.hypot;
  const pred = new NC.Predictor(Mini), itp = new NC.Interp(100); let stepAcc = 0, stepMs = 50, wallList = [], hiddenSP = false, tmhK = '';
  let net = null, tok = '', S = null, map = null, snap = null, me = -1, ents = [], L = { x: 0, z: 0, y: 0, vy: 0, cool: 0, jc: 0, rc: 0, gc: 0, ic: 0, cr: 0, ad: 0, run: 0, mag: 0, am: 0, gr: 0, ice: 0, vs: 0, hm: 0, hp: 100, flags: 0, alive: 1, mx: 0, mz: 0, kc: 0, kits: 0, heal: 0 };
  let ROOM = null, arena = null, wallM = new Map(), granM = new Map(), spec = -1, ended = null, lastSec = -1, lastSt = '', sentLoaded = false, leaving = false, mmT = 0, hpK = '', votes = '', bkK = -1, kbK = -2;

  // ---------- interface (só o que o jogo original ainda não tem) ----------
  const css = document.createElement('style');
  css.textContent = 'body[data-ph=mp] #bcar,body[data-ph=mp] #bs,body[data-ph=mp] #bmap,body[data-ph=mp] #emb,body[data-ph=mp] #lp,body[data-ph=mp] #w1,body[data-ph=mp] #fps{display:none!important}body.mpwait .gh{display:none!important}' +
    '#mpov{position:fixed;left:0;right:0;top:46px;z-index:15;text-align:center;pointer-events:none;text-shadow:0 1px 4px #000;color:#fff;font-family:system-ui,sans-serif}#mpov .bx{display:inline-block;background:#000b;border:2px solid #fff4;border-radius:12px;padding:8px 16px;pointer-events:auto;max-width:92vw;font-size:13px}#mpov h1{margin:0 0 2px;font-size:30px}' +
    '#mpv{position:fixed;inset:0;z-index:25;background:#000d;display:none;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;overflow:auto;color:#fff;font-family:system-ui,sans-serif;padding:10px}#mpv table{border-collapse:collapse;font-size:13px}#mpv td,#mpv th{padding:4px 8px;border-bottom:1px solid #fff3}' +
    '#mpv button,#mpov button,#mpsp button{font:inherit;padding:8px 14px;border:0;border-radius:8px;background:#e53935;color:#fff;font-weight:700;cursor:pointer}#mpv button.g,#mpov button.g,#mpsp button.g{background:#2a3350}#mpv select{font:inherit;padding:6px;border-radius:8px;background:#1b2238;color:#fff;border:1px solid #fff3}' +
    '#mpsp{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:15;display:none;gap:8px;align-items:center;background:#000a;padding:6px 12px;border-radius:12px;font-weight:700;color:#fff;font-family:system-ui,sans-serif}';
  document.head.appendChild(css);
  const mkDiv = (id, html) => { const d = document.createElement('div'); d.id = id; d.className = 'ui'; if (html) d.innerHTML = html; document.body.appendChild(d); return d; };
  const OV = mkDiv('mpov'), VIC = mkDiv('mpv'), SP = mkDiv('mpsp', '<button class="g" id="mpl">◀</button><span id="mpn"></span><button class="g" id="mpr">▶</button>');
  const ov = h => { OV.innerHTML = h ? '<div class="bx">' + h + '</div>' : ''; };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  document.body.classList.add('mpwait');

  // ---------- conexão ----------
  function bind(n) {
    n.on('room', m => { ROOM = m.room; if (m.room.status === 'loading' && !sentLoaded) { sentLoaded = true; n.send({ t: 'loaded', cfg: cosm() }); }
      if (ended && m.room.status === 'lobby') { votes = 'A sala foi reaberta: toque em Voltar à sala'; const b = el('mpvote'), r = el('mprm'); if (b) b.textContent = votes; if (r) r.disabled = true; } });
    n.on('dstart', build); n.on('dsnap', onSnap); n.on('end', onEnd);
    n.on('rematch', m => { votes = 'Revanche: ' + m.votes + '/' + m.need; const b = el('mpvote'); if (b) b.textContent = votes; });
    n.on('err', m => { if (typeof msg === 'function') msg(m.msg || m.code); if (m.code === 'not_found') ov('Sala não encontrada para você.<br><a href="online.html" style="color:#7fd0ff">Voltar para a página online</a>'); });
    n.on('close', async () => {
      if (leaving) return; ov('Conexão perdida. Reconectando… (sua vaga fica guardada por 30 s)');
      try { const x = new A32Net(CFG.WS_URL); await x.connectRetry(tok, { tries: 8, gap: 3000 }); net = x; bind(x); x.send({ t: 'room_rejoin', code: CODE }); }
      catch (e) { ov('Não foi possível reconectar: ' + esc(e.message) + '<br><a href="online.html" style="color:#7fd0ff">Voltar</a>'); }
    });
  }
  const cosm = () => { const c = mkc(), o = {}; for (const k of ['s', 'p', 'k', 'h', 'ws', 'hs', 'hr', 'sc', 'gl', 'bk']) if (typeof c[k] === 'number') o[k] = c[k]; return o; };
  async function boot() {
    setPh('mp'); lobL(false); ov('Conectando ao servidor multiplayer…'); tok = sessionStorage.getItem('a32tok') || '';
    if (!tok || !CFG.WS_URL) { ov('Sessão expirada. <a href="online.html" style="color:#7fd0ff">Volte para a página online</a> e entre na sala de novo.'); return; }
    net = new A32Net(CFG.WS_URL); bind(net);
    try { await net.connectRetry(tok, { tries: 14, gap: 5000, onStatus: i => { if (i > 0) ov('Acordando o servidor… tentativa ' + (i + 1) + ' de 14 (o Render gratuito pode levar até 1 minuto)'); } }); }
    catch (e) { ov('Falha ao conectar: ' + esc(e.message) + '<br><a href="online.html" style="color:#7fd0ff">Voltar</a>'); return; }
    ov('Entrando na sala ' + CODE + '… aguardando os outros jogadores carregarem.'); net.send({ t: 'room_rejoin', code: CODE });
  }

  // ---------- arena 3D (3 temas), construída a partir dos MESMOS obstáculos que o servidor usa ----------
  function box(w, h, d, color, x, y, z, mat) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat || M(color)); m.position.set(OX + x, y, z); arena.add(m); return m; }
  function buildArena() {
    if (arena) { sc.remove(arena); arena = null; } arena = new THREE.Group(); sc.add(arena); const th = map.theme, ctn = [0xd32f2f, 0x1976d2, 0xf57c00, 0x388e3c, 0xfbc02d, 0x7b1fa2];
    box(map.w + 60, .2, map.d + 60, { urban: 0x5a5f66, industrial: 0x777c82, forest: 0x4f8f45 }[th], 0, -.1, 0);
    if (th === 'urban') { box(map.w, .05, 8, 0x3d3d42, 0, .03, 0); } else if (th === 'industrial') { box(map.w, .05, 10, 0x6a6f75, 0, .03, 0); }
    for (const [x, z, w, d] of [[0, -map.hz - .5, map.w + 2, 1], [0, map.hz + .5, map.w + 2, 1], [-map.hx - .5, 0, 1, map.d + 2], [map.hx + .5, 0, 1, map.d + 2]]) box(w, 3, d, 0x8d9399, x, 1.5, z);
    map.obs.forEach((o, i) => {
      if (o.t === 'bld') { const m = box(o.w, o.h, o.d, 0, o.x, o.h / 2, o.z, new THREE.MeshLambertMaterial({ map: TWT })); box(o.w + .4, .4, o.d + .4, 0x455a64, o.x, o.h + .2, o.z); }
      else if (o.t === 'wh') { box(o.w, o.h, o.d, 0x607d8b, o.x, o.h / 2, o.z); box(o.w + .4, .5, o.d + .4, 0x37474f, o.x, o.h + .25, o.z); }
      else if (o.t === 'ctn') box(o.w, o.h, o.d, ctn[i % 6], o.x, o.h / 2, o.z);
      else if (o.t === 'ctn2') { box(o.w, 2.6, o.d, ctn[i % 6], o.x, 1.3, o.z); box(o.w, 2.6, o.d, ctn[(i + 2) % 6], o.x, 3.9, o.z); }
      else if (o.t === 'tree') { const t = new THREE.Mesh(new THREE.CylinderGeometry(.4, .5, 3, 6), M(0x6b4423)); t.position.set(OX + o.x, 1.5, o.z); arena.add(t); [[2.4, 3.6, 4.2, 0x2d6a2d], [1.8, 3.2, 6, 0x3a7d34], [1.2, 2.8, 7.6, 0x4a9444]].forEach(c => { const k = new THREE.Mesh(new THREE.ConeGeometry(c[0], c[1], 8), M(c[3])); k.position.set(OX + o.x, c[2], o.z); arena.add(k); }); }
      else if (o.t === 'rock') { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), M(0x8d8d8d)); m.scale.set(o.w / 2, o.h / 1.4, o.d / 2); m.position.set(OX + o.x, o.h / 2.4, o.z); arena.add(m); }
      else if (o.t === 'log') box(o.w, o.h, o.d, 0x6b4423, o.x, o.h / 2, o.z);
      else if (o.t === 'wall') box(o.w, o.h, o.d, 0xb0b3b8, o.x, o.h / 2, o.z);
      else box(o.w, o.h, o.d, 0x8d6e63, o.x, o.h / 2, o.z); // caixotes
    });
    for (const t of [0, 1]) map.spawns[t].forEach(s => { const r = new THREE.Mesh(new THREE.TorusGeometry(.9, .06, 6, 20), new THREE.MeshBasicMaterial({ color: t ? 0xff5252 : 0x4da3ff })); r.rotation.x = Math.PI / 2; r.position.set(OX + s.x, .08, s.z); arena.add(r); });
    SKY.visible = true; CL.visible = true; sc.background.set(0xcfe8ff);
  }
  const norm = c => Object.assign({ s: 0xe53935, p: 0x3949ab, k: 0xf1c9a5, h: 0, ws: 0, hs: 0, hr: 0x3e2723, sc: 0x222222, gl: 0, bk: 0 }, c || {});
  function hideSP() { if (hiddenSP) return; hiddenSP = true; for (const c of sc.children.slice()) { if (c === arena || c.isLight || c === SKY || c === CL) continue; c.visible = false; } } // o mundo do jogo offline não é desenhado nem testado a cada quadro
  function build(m) {
    S = m; map = Mini.MAPS[m.map]; ended = null; spec = -1; lastSt = ''; snap = null; VIC.style.display = 'none'; votes = ''; itp.buf = []; itp.win = []; stepAcc = 0; stepMs = 50;
    hideSP();
    for (const en of ents) sc.remove(en.e.g); wallM.forEach(w => sc.remove(w)); wallM.clear(); granM.forEach(g => sc.remove(g)); granM.clear();
    buildArena(); me = m.players.findIndex(p => p.id === net.user.id); const myT = m.players[me].team, nFoe = m.players.filter(q => q.team !== myT).length; let foe = 0;
    ents = m.players.map((p, i) => {
      const e = mk(norm(p.cfg), false, true); e.nm = i === me ? 'Você' : p.team === myT ? 'Aliado' : 'Inimigo' + (nFoe > 1 ? ' ' + (++foe) : ''); // durante a partida os nomes não aparecem (só no placar final)
      e.w = p.w; e.pc.visible = false; e.sp.visible = false; e.g.visible = true;
      return { id: p.id, team: p.team, e, x: 0, z: 0, y: 0, yaw: 0, px: 0, pz: 0, alive: 1, cr: 0, hp: 100 };
    });
    P = ents[me].e; P.isP = false; P.dead = false; P.inp = false; P.drv = null; L.kc = 0; L.jc = 0; L.rc = 0; L.gc = 0; L.ic = 0;
    document.body.classList.remove('mpwait'); setPh('mp'); sentLoaded = true; yaw = m.players[me].team === 0 ? -Math.PI / 2 : Math.PI / 2; pitch = .15;
    el('mpl').onclick = () => cycle(-1); el('mpr').onclick = () => cycle(1);
  }

  // ---------- recebimento do estado do servidor ----------
  const ang = (a, b, k) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return a + d * k; };
  const ctx = () => ({ obs: map.obs, hx: map.hx, hz: map.hz, walls: wallList });
  function onSnap(m) {
    if (!S) return; snap = m; const wasAlive = L.alive; itp.push(m.n, performance.now(), m.p);
    wallList = m.wl.map(w => ({ x: w[1], z: w[2], a: w[3], hw: 2.5, ht: .3 }));
    ents.forEach((en, i) => { const q = m.p[i]; en.alive = q[6]; en.hp = q[5]; en.e.cr = q[7] & 1; });
    const s = m.p[me]; L.hp = s[5]; L.alive = s[6]; L.flags = s[7]; L.mag = s[8]; L.am = s[9]; L.gr = s[10]; L.ice = s[11]; L.vs = s[12]; L.hm = s[13]; L.kits = s[20]; L.heal = s[21];
    const fight = m.st === 'fight' && L.alive, srv = { x: s[0], z: s[1], y: s[2], vy: s[16], cr: s[7] & 1, ad: (s[7] >> 1) & 1, run: (s[7] >> 2) & 1, jseen: s[19], ack: s[17] };
    if (fight) { L.fix = pred.reconcile(srv, ctx()); stepMs += ((s[18] > 3 ? 52.5 : s[18] < 1 ? 47.5 : 50) - stepMs) * .2; } // mantém a fila do servidor em 1-3 entradas
    else { pred.reset(Object.assign(srv, { yaw, pitch })); L.cr = 0; L.ad = 0; L.run = 0; el('bc').classList.remove('on'); el('ba').classList.remove('on'); el('bru').classList.remove('on'); }
    if (m.st !== lastSt) { phase(m); lastSt = m.st; }
    const sec = Math.ceil(m.tm); if (m.st === 'prep' && sec !== lastSec) { lastSec = sec; prepUI(m); }
    syncWalls(m.wl); syncGren(m.gn);
    for (const ev of m.ev) evt(ev);
    if (wasAlive && !L.alive) { spec = -1; cycle(1); } if (L.alive) { spec = -1; SP.style.display = 'none'; }
  }
  function phase(m) {
    if (m.st === 'prep') { if (L.alive || true) { spec = -1; } yaw = S.players[me].team === 0 ? -Math.PI / 2 : Math.PI / 2; pitch = .15; if (typeof banner === 'function') banner('ROUND ' + m.rd + (S.rounds ? ' / ' + S.rounds : '')); prepUI(m); }
    else if (m.st === 'fight') { ov(''); if (typeof banner === 'function') banner('LUTAR!'); }
  }
  function prepUI(m) {
    const mt = S.players[me], w = mt.w, side = mt.team === 0 ? 'ESQUERDO' : 'DIREITO', n1 = S.players.filter(p => p.team === mt.team).length, n2 = S.players.length - n1, ld = S.load || { kits: 2, grn: 3, ice: 5 };
    ov('<h1>' + Math.max(0, Math.ceil(m.tm)) + '</h1>Round ' + m.rd + (S.rounds ? ' de ' + S.rounds : '') + ' · ' + esc(map.name) + '<br>Sua arma: <b>' + W[w].n + '</b> (' + W[w].mg + ' no pente) · colete Nv2 · capacete Nv1 · <b>' + ld.kits + ' kits médicos</b> (2,5 s cada) · <b>' + ld.grn + ' granadas</b> · <b>' + ld.ice + ' granadas de gelo</b><br>' +
      'Você nasce no lado <b>' + side + '</b> · sua equipe (' + n1 + ') <b>VS</b> equipe adversária (' + n2 + ')<br><button class="g" id="mphud">🎛 Conferir / editar HUD</button>');
    const b = el('mphud'); if (b) b.onclick = () => hudEdit(true);
  }
  function evt(ev) {
    const idx = id => ents.findIndex(e => e.id === id);
    if (ev.k === 's') { const i = idx(ev.i), en = ents[i]; if (!en) return; const d = H2(en.x - L.x, en.z - L.z); if (i !== me) { gunS(S.players[i].w, d); tracer(OX + ev.ox, ev.oy, ev.oz, OX + ev.ox + ev.dx * ev.l, ev.oy + ev.dy * ev.l, ev.oz + ev.dz * ev.l); } else if (typeof tracer === 'function') tracer(OX + ev.ox, ev.oy, ev.oz, OX + ev.ox + ev.dx * ev.l, ev.oy + ev.dy * ev.l, ev.oz + ev.dz * ev.l); }
    else if (ev.k === 'h') { const t = ents[idx(ev.i)], by = ents[idx(ev.by)]; if (!t) return; if (ev.by === net.user.id && ev.i !== net.user.id) dmgFx(t.e, ev.d, ev.hd); if (ev.i === net.user.id) { el('fl').style.opacity = .35; setTimeout(() => el('fl').style.opacity = 0, 120); if (by && by !== t) hitDir(by.e); if (AC && SND) tn(150, 60, .15, .35, 'square'); } }
    else if (ev.k === 'k') { const t = ents[idx(ev.i)], by = ents[idx(ev.by)]; if (t) killFeed(t.e, by ? by.e : null); if (ev.by === net.user.id && ev.i !== net.user.id && typeof banner === 'function') banner('ELIMINOU ' + t.e.nm + (ev.hd ? ' 🎯' : '')); }
    else if (ev.k === 'x') { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffa726, transparent: true, opacity: .8 })); m.position.set(OX + ev.x, ev.y, ev.z); sc.add(m); EX.push({ m, t: .4 }); grS(2, H2(ev.x - L.x, ev.z - L.z)); }
    else if (ev.k === 'rl' && ev.i === net.user.id) rlS(S.players[me].w);
    else if (ev.k === 'kit' && ev.i === net.user.id) { if (ev.on) msg('Usando kit médico (2,5 s)… não atire!'); else if (ev.x) msg('Cura interrompida: você atirou'); else if (ev.ok) msg('Kit usado: +35 de vida'); }
    else if (ev.k === 'r') { const mine = S.players[me].team; if (typeof banner === 'function') banner(ev.w < 0 ? 'ROUND EMPATADO' : ev.w === mine ? 'ROUND VENCIDO ✔' : 'ROUND PERDIDO'); }
  }
  function syncWalls(list) {
    const ids = new Set(list.map(w => w[0])); for (const [id, g] of wallM) if (!ids.has(id)) { sc.remove(g); wallM.delete(id); }
    for (const w of list) { let g = wallM.get(w[0]); if (!g) { g = wallMesh(); sc.add(g); wallM.set(w[0], g); } g.position.set(OX + w[1], 0, w[2]); g.rotation.y = w[3]; g.children[0].material.opacity = .25 + .4 * Math.min(1, w[4] / 150); }
  }
  function syncGren(list) {
    const ids = new Set(list.map(g => g[0])); for (const [id, g] of granM) if (!ids.has(id)) { sc.remove(g); granM.delete(id); }
    for (const q of list) { let g = granM.get(q[0]); if (!g) { g = grM(0x2e7d32); g.scale.setScalar(1); sc.add(g); granM.set(q[0], g); } g.position.set(OX + q[1], q[2], q[3]); g.rotation.x += .3; }
  }
  // ---------- fim da partida: vitória, placar, MVP, revanche ----------
  const vbAdd = id => (ROOM && ROOM.members && ROOM.members.some(q => q.id === id && q.v)) ? ' <svg width="14" height="14" viewBox="0 0 24 24" style="vertical-align:-2px" aria-label="Verificado"><circle cx="12" cy="12" r="11" fill="#1d8cff" stroke="#8fd0ff" stroke-width="1.2"/><path d="M7 12.5l3.2 3.2L17 8.8" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '';
  function onEnd(m) {
    const r = m.result; ended = r; const myTeam = S ? S.players[me].team : 0, teamName = t => 'Equipe ' + (t === 0 ? 'A (azul)' : 'B (vermelha)');
    const names = t => r.rows.filter(x => x.team === t).map(x => esc(x.name)).join(' + '), win = r.winner === myTeam;
    const leader = ROOM && ROOM.leader === net.user.id, hist = r.hist.map(h => 'R' + h.round + ': ' + (h.w < 0 ? 'empate' : (h.w === 0 ? 'A' : 'B')) + (h.why === 'tempo' ? ' (tempo)' : '')).join(' · ');
    VIC.innerHTML = '<h1 style="margin:0;font-size:34px">' + (r.winner === null ? 'Partida encerrada' : win ? '🏆 VITÓRIA' : 'Derrota') + '</h1>' +
      (r.winner === null ? '' : '<div>' + (r.mode === 'x1' ? 'Vencedor: <b>' + names(r.winner) + '</b>' : '<b>' + teamName(r.winner) + '</b> — ' + names(r.winner)) + (r.forfeit ? ' · vitória por desistência' : '') + '</div>') +
      '<div style="font-size:22px">Placar de rounds: <b>' + r.rs[0] + ' x ' + r.rs[1] + '</b> <small>(melhor de ' + r.rounds + ')</small></div><div style="opacity:.8">' + hist + '</div>' +
      '<table><tr><th></th><th>Jogador</th><th>Eq.</th><th>Abates</th><th>Mortes</th><th>Dano</th><th>Precisão</th><th>Cabeça</th><th>Rounds</th></tr>' +
      r.rows.map(x => '<tr' + (x.id === r.mvp ? ' style="background:#ffb30033"' : '') + '><td>' + (x.id === r.mvp ? '⭐ MVP' : '') + '</td><td>' + esc(x.name) + vbAdd(x.id) + (x.left ? ' (saiu)' : '') + '</td><td>' + (x.team === 0 ? 'A' : 'B') + '</td><td>' + x.kills + '</td><td>' + x.deaths + '</td><td>' + x.dmg + '</td><td>' + x.acc + '%</td><td>' + x.hs + '</td><td>' + x.rw + '</td></tr>').join('') + '</table>' +
      (leader ? '<div>Próxima partida: <select id="mpmap"><option value="1">Arena Urbana</option><option value="2">Área Industrial</option><option value="3">Floresta com Obstáculos</option></select> <select id="mprd">' + [1, 2, 3, 4, 5, 6, 7].map(n => '<option value="' + n + '">' + n + ' round' + (n > 1 ? 's' : '') + '</option>').join('') + '</select></div>' : '<div style="opacity:.8">Só o líder muda mapa e rounds.</div>') +
      '<div><button id="mprm">Revanche</button> <span id="mpvote">' + esc(votes) + '</span></div><div><button class="g" id="mpback">Voltar à sala</button></div>';
    VIC.style.display = 'flex'; ov(''); SP.style.display = 'none'; freeCursor();
    if (leader) { el('mpmap').value = r.map; el('mprd').value = r.rounds; const push = () => net.send({ t: 'settings', map: Number(el('mpmap').value), rounds: Number(el('mprd').value) }); el('mpmap').onchange = push; el('mprd').onchange = push; }
    el('mprm').onclick = () => { net.send({ t: 'rematch' }); el('mprm').disabled = true; };
    el('mpback').onclick = () => { leaving = true; el('mpback').disabled = true; try { net.send({ t: 'to_lobby' }); } catch (e) { } setTimeout(() => { location.href = 'online.html?room=' + CODE; }, 300); }; // reabre a sala para todos antes de sair
  }
  // ---------- espectador ----------
  function cycle(dir) {
    if (!snap || L.alive) return; const alive = ents.map((e, i) => i).filter(i => i !== me && snap.p[i][6]); if (!alive.length) { SP.style.display = 'none'; spec = -1; return; }
    const k = alive.indexOf(spec); spec = alive[(k < 0 ? (dir > 0 ? 0 : alive.length - 1) : (k + dir + alive.length) % alive.length)];
    SP.style.display = 'flex'; el('mpn').textContent = '👁 Assistindo: ' + ents[spec].e.nm;
  }
  // ---------- ações do jogador (botões do HUD original, teclado e mouse) ----------
  function act(a) {
    if (!S || !snap || snap.st !== 'fight' || !L.alive) return;
    if (a === 'j') L.jc++; else if (a === 'r') L.rc++; else if (a === 'g') { if (L.gr > 0) { L.gc++; L.gr--; grS(0, 0); } } else if (a === 'i') { if (L.ice > 0) { L.ic++; L.ice--; } }
    else if (a === 'k') { if (L.kits > 0 && !(L.heal > 0) && L.hp < 100) L.kc++; else msg(L.hp >= 100 ? 'Vida cheia' : L.kits < 1 ? 'Sem kits médicos' : 'Já está usando um kit'); }
  }
    const hook = (id, fn) => { const o = el(id).onclick; el(id).onclick = function () { if (ph === 'mp') fn(); else if (o) o.apply(this, arguments); }; };
  if (el('bkit')) hook('bkit', () => act('k')); hook('bj', () => act('j')); hook('br', () => act('r')); hook('bg', () => act('g')); hook('bw', () => act('i'));
  hook('bc', () => { if (!L.alive) return; L.cr = L.cr ? 0 : 1; el('bc').classList.toggle('on', !!L.cr); });
  hook('ba', () => { L.ad = L.ad ? 0 : 1; el('ba').classList.toggle('on', !!L.ad); });
  hook('bru', () => { L.run = L.run ? 0 : 1; el('bru').classList.toggle('on', !!L.run); });
  addEventListener('keydown', e => {
    if (ph !== 'mp') return; const c = e.code;
    if (c === KB.jump) { act('j'); e.preventDefault(); } else if (c === KB.crouch) el('bc').click(); else if (c === KB.aim) el('ba').click(); else if (c === KB.reload) act('r'); else if (c === KB.kit) act('k'); else if (c === KB.gren) act('g'); else if (c === KB.ice) act('i');
    else if (c === 'ArrowLeft' && !L.alive) cycle(-1); else if (c === 'ArrowRight' && !L.alive) cycle(1);
  });
  const cv = el('c');
  cv.addEventListener('mousedown', e => { if (!PC || ph !== 'mp') return; if (document.pointerLockElement !== cv && snap && snap.st === 'fight' && L.alive) { try { cv.requestPointerLock(); } catch (x) { } } if (e.button === 0) mf = true; if (e.button === 2) { L.ad = 1; el('ba').classList.add('on'); } });
  addEventListener('mouseup', e => { if (ph !== 'mp') return; if (e.button === 0) mf = false; if (e.button === 2) { L.ad = 0; el('ba').classList.remove('on'); } });
  addEventListener('mousemove', e => { if (!PC || ph !== 'mp') return; const q = L.ad ? .5 : 1; if (document.pointerLockElement === cv) { yaw -= e.movementX * .0025 * q; pitch = Math.max(-.5, Math.min(.7, pitch - e.movementY * .0022 * q)); } });
  addEventListener('contextmenu', e => { if (PC && ph === 'mp') e.preventDefault(); });

  // ---------- quadro a quadro ----------
  // um passo FIXO de 50 ms (igual ao do servidor): lê os controles originais do jogo, prevê o próprio movimento e envia a intenção numerada
  function doStep() {
    const ix = jx + (K[KB.right] ? 1 : 0) - (K[KB.left] ? 1 : 0), iy = jy + (K[KB.fwd] ? 1 : 0) - (K[KB.back] ? 1 : 0), d = H2(ix, iy), l = Math.min(1, d) / (d || 1), c = Math.cos(yaw), s = Math.sin(yaw);
    const m = pred.step({ mx: (c * ix - s * iy) * l, mz: (-s * ix - c * iy) * l, yaw, pitch, fire: (fire || mf || K[KB.fire]) ? 1 : 0, cr: L.cr, ad: L.ad, run: L.run, jc: L.jc, rc: L.rc, gc: L.gc, ic: L.ic, kc: L.kc }, ctx());
    if (net && net.ready) net.send(Object.assign({ t: 'in' }, m));
  }
  MP.aiming = () => !!(S && snap && snap.st === 'fight' && L.alive && L.ad); // usado pela mira nova (círculo com ponto central)
  function freeCursor() { try { if (document.pointerLockElement === cv && document.exitPointerLock) document.exitPointerLock(); } catch (x) { } } // solta o cursor para poder clicar
  MP.update = function (dt) {
    if (!S || !snap) return; const rdt = Math.min(.25, typeof RDT === 'number' ? RDT : dt), fight = snap.st === 'fight' && L.alive, firing = (fire || mf || K[KB.fire]);
    if (PC) L.run = K[KB.run] ? 1 : 0;
    if (!fight) freeCursor();
    if (fight) {
      stepAcc += rdt * 1000; let n = 0; while (stepAcc >= stepMs && n < 5) { stepAcc -= stepMs; n++; doStep(); } if (stepAcc > stepMs * 5) stepAcc = 0; // tempo real, não "dt travado": no celular lento o ritmo continua certo
      // tiro: som e rastro IMEDIATOS no toque (o dano de verdade vem do servidor). Usando kit médico não atira.
      const wi = S.players[me].w, rate = W[wi].r, c = Math.cos(yaw), s = Math.sin(yaw); L.cool -= rdt; let k = 0;
      while (firing && L.cool <= 0 && L.mag > 0 && !(L.flags & 8) && !(L.heal > 0) && k < 3) { gunS(wi, 0); L.cool += rate; L.mag--; k++; const cp = Math.cos(pitch), f = [-s * cp, Math.sin(pitch), -c * cp], o = [L.x + c * .7 + f[0] * .5, L.y + (L.cr ? 1.2 : 1.6) + f[1] * .5, L.z - s * .7 + f[2] * .5]; tracer(OX + o[0], o[1], o[2], OX + o[0] + f[0] * 40, o[1] + f[1] * 40, o[2] + f[2] * 40); }
      if (L.cool < -rate) L.cool = -rate; if (!firing && L.cool < 0) L.cool = 0;
    } else stepAcc = 0;
    pred.decay(rdt); const v = pred.view(stepAcc / stepMs); L.x = v.x; L.z = v.z; L.y = v.y; // desenha entre o passo anterior e o atual: movimento fluido a qualquer FPS
    const smp = itp.sample(performance.now()); // os outros jogadores são desenhados ~100 ms no passado, entre dois snapshots reais
    ents.forEach((en, i) => {
      const e = en.e; if (i === me && L.alive) { en.x = L.x; en.z = L.z; en.y = L.y; en.yaw = yaw; en.cr = L.cr; }
      else if (smp) { const a = smp.a[i], b = smp.b[i]; en.x = NC.lerp(a[0], b[0], smp.k); en.z = NC.lerp(a[1], b[1], smp.k); en.y = NC.lerp(a[2], b[2], smp.k); en.yaw = NC.lerpAng(a[3], b[3], smp.k); en.cr = b[7] & 1; }
      e.g.visible = !!en.alive; e.g.position.set(OX + en.x, en.y, en.z); e.g.rotation.y = en.yaw; e.g.scale.y = en.cr ? .78 : 1; e.x = OX + en.x; e.z = en.z; e.y = 0; e.jh = en.y; e.cr = en.cr; e.w = S.players[i].w;
      e.mvg = H2(en.x - en.px, en.z - en.pz) > .02; en.px = en.x; en.pz = en.z; e.pc.visible = false; anim(e, dt);
    });
    P.x = OX + L.x; P.z = L.z; P.y = 0;
    // câmera original (3ª pessoa); quem foi eliminado assiste a um jogador vivo
    const T = (!L.alive && spec >= 0) ? ents[spec] : null, X = T ? OX + T.x : OX + L.x, Z = T ? T.z : L.z, Y = T ? T.y : L.y, yw = T ? T.yaw : yaw, pt = T ? Math.max(-.2, Math.min(.5, snap.p[spec][4])) : pitch, cr = T ? T.cr : L.cr;
    const cp = Math.cos(pt), f = [-Math.sin(yw) * cp, Math.sin(pt), -Math.cos(yw) * cp];
    cam.position.set(X - f[0] * 5 + Math.cos(yw) * .7, Math.max(.5, Y + (cr ? 1.2 : 1.6) - f[1] * 5), Z - f[2] * 5 - Math.sin(yw) * .7); cam.rotation.set(pt, yw, 0);
    const tf = L.ad && L.alive ? (S.players[me].w === 4 ? 16 : 34) : 62; if (Math.abs(cam.fov - tf) > .3) { cam.fov += (tf - cam.fov) * Math.min(1, dt * 12); cam.updateProjectionMatrix(); } SKY.position.copy(cam.position);
    for (let i = FX.length - 1; i >= 0; i--) { const f2 = FX[i]; f2.t -= dt; f2.s.position.y += dt * 1.5; if (f2.t <= 0) { sc.remove(f2.s); f2.s.material.dispose(); FX.splice(i, 1); } }
    for (let i = TR.length - 1; i >= 0; i--) { const t = TR[i]; t.t -= dt; if (t.t <= 0) { sc.remove(t.l); t.l.geometry.dispose(); TR.splice(i, 1); } }
    for (let i = EX.length - 1; i >= 0; i--) { const x = EX[i]; x.t -= dt; const k = 1 - x.t / .4; x.m.scale.setScalar(1 + k * 6); x.m.material.opacity = .8 * (1 - k); if (x.t <= 0) { sc.remove(x.m); EX.splice(i, 1); } }
    hud(dt);
  };
  function hud(dt) {
    const a = snap.p, mt = S.players[me].team, al = t => a.filter((p, i) => S.players[i].team === t && p[6]).length;
    el('top').innerHTML = '<span class="pl">⏱ ' + Math.max(0, Math.ceil(snap.tm)) + 's</span><span class="pl">Round ' + snap.rd + '/' + S.rounds + '</span><span class="pl">' + (mt === 0 ? 'Você A ' : 'A ') + snap.rs[0] + ' x ' + snap.rs[1] + (mt === 1 ? ' B você' : ' B') + '</span><span class="pl">👥 ' + al(mt) + ' x ' + al(1 - mt) + '</span>';
    const hw = Math.round(Math.max(0, L.hp)) + '%'; if (hw !== hpK) { hpK = hw; el('hp').style.width = hw; }
    el('ar').textContent = (L.vs > 0 ? '🦺 ' + Math.round(L.vs) + '  ' : '') + (L.hm > 0 ? '⛑ ' + Math.round(L.hm) : ''); el('bw').textContent = '🧊' + L.ice; el('bg').textContent = '💣' + L.gr;
    if (typeof scopeUI === 'function') scopeUI(!!(L.alive && L.ad && snap.st === 'fight')); // mira nova (círculo + ponto central): só visual
    if (el('bkit') && bkK !== L.kits) { bkK = L.kits; el('bkit').textContent = '🩹' + L.kits; }
    const kb = el('kbar'); if (kb) { const on = L.heal > 0, f = on ? Math.max(0, Math.min(1, 1 - L.heal / (S.kitTime || 2.5))) : 0, kk2 = on ? Math.round(f * 50) : -1; if (kk2 !== kbK) { kbK = kk2; kb.style.display = on ? 'block' : 'none'; if (on) el('kfill').style.width = (f * 100) + '%'; } }
    const w0 = el('w0'), wi = S.players[me].w, kk = wi + '|' + L.mag + '/' + L.am + (L.flags & 8 ? 'r' : ''); if (w0._k !== kk) { w0._k = kk; w0.innerHTML = '<img src="' + GI[wi] + '" style="height:22px"><br>' + W[wi].n + ' ' + L.mag + '/' + L.am + (L.flags & 8 ? ' ↻' : ''); w0.classList.add('on'); }
    const hd = (((-yaw * 57.3) % 360) + 360) % 360; el('cmp').textContent = '🧭 ' + ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(hd / 45) % 8] + ' ' + Math.round(hd) + '°'; el('pn').textContent = '📍 ' + map.name;
    const tm = ents.map((en, i) => i !== me && S.players[i].team === mt ? '<div>' + (en.alive ? '● ' : '☠ ') + esc(en.e.nm) + (en.alive ? ' ' + en.hp : '') + '</div>' : '').join(''); if (tm !== tmhK) { tmhK = tm; el('tmh').innerHTML = tm; }
    mmT -= dt; if (mmT <= 0) { mmT = .1; const g = el('mm').getContext('2d'), k = 92 / Math.max(map.w, map.d); g.clearRect(0, 0, 100, 100); g.fillStyle = '#8d9399'; for (const o of map.obs) g.fillRect(50 + (o.x - o.w / 2) * k, 50 + (o.z - o.d / 2) * k, Math.max(1, o.w * k), Math.max(1, o.d * k)); ents.forEach((en, i) => { if (!en.alive || (S.players[i].team !== mt && i !== me)) return; g.fillStyle = i === me ? '#fff' : '#5f5'; g.fillRect(50 + en.x * k - 2, 50 + en.z * k - 2, 4, 4); }); }
  }
  MP._t = () => ({ cv, pred, itp, S, snap, me, L, ents, ended, ROOM, spec, VIC, OV, SP, net, walls: wallM, gren: granM });  // usado só pelos testes
  addEventListener('beforeunload', () => { leaving = true; });
  boot();
})();
