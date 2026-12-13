'use strict';
const http = require('http');
const { accept } = require('./lib/ws');
const { verify } = require('./lib/auth');
const { Rooms } = require('./lib/rooms');
const makeSupa = require('./lib/supa');
const makeProg = require('./lib/progress');

const normO = s => String(s || '').trim().toLowerCase().replace(/\/+$/, '');

function createServer(o = {}) {
  const env = process.env;
  const cfg = {
    allowGuest: o.allowGuest ?? env.ALLOW_GUEST === '1',
    jwtSecret: o.jwtSecret ?? env.SUPABASE_JWT_SECRET,
    jwksUrl: o.jwksUrl ?? ((o.supabaseUrl ?? env.SUPABASE_URL) ? (o.supabaseUrl ?? env.SUPABASE_URL) + '/auth/v1/.well-known/jwks.json' : ''),
    origins: String(o.origins ?? env.ALLOWED_ORIGINS ?? '').split(',').map(normO).filter(Boolean),
    supaUrl: o.supabaseUrl ?? env.SUPABASE_URL ?? '',
    anonKey: o.anonKey ?? env.SUPABASE_ANON_KEY ?? '' // chave PÚBLICA (anon): pode ser exposta, ao contrário da service_role
  };
  // aceita "https://site.netlify.app", com "/" no fim, maiúsculas, ou "*" (libera tudo; não recomendado)
  const originOk = origin => !cfg.origins.length || cfg.origins.includes('*') || cfg.origins.includes(normO(origin));
  const cors = (req, res) => { const og = req.headers.origin; if (og && originOk(og)) { res.setHeader('Access-Control-Allow-Origin', og); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS'); } };
  const supa = makeSupa({ url: o.supabaseUrl ?? env.SUPABASE_URL, serviceKey: o.serviceKey ?? env.SUPABASE_SERVICE_ROLE_KEY });
  const rooms = new Rooms({ countdownMs: o.countdownMs ?? 5000, tickMs: o.tickMs ?? 50, loadMs: o.loadMs ?? 45000, graceMs: o.graceMs ?? 30000, brPrep: o.brPrep }, supa);
  const prog = makeProg(supa); rooms.prog = prog; const lastQ = new Map();
  const online = new Map();

  const srv = http.createServer((req, res) => {
    cors(req, res);
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    const path = req.url.split('?')[0];
    if (path === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, rooms: rooms.rooms.size, online: online.size })); return; }
    // valores PÚBLICOS para o site se configurar sozinho (URL do projeto e chave anon). Nunca inclui service_role nem JWT secret.
    if (path === '/config') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ supabaseUrl: cfg.supaUrl, supabaseAnonKey: cfg.anonKey })); return; }
    res.writeHead(404); res.end();
  });
  srv.on('upgrade', (req, socket) => {
    if (req.url.split('?')[0] !== '/ws') { socket.destroy(); return; }
    if (!originOk(req.headers.origin)) { console.log('[ws] origem RECUSADA: "' + req.headers.origin + '" | permitidas: ' + cfg.origins.join(', ')); socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
    accept(req, socket, conn => onConn(conn));
  });

  const send = (c, o2) => { if (c.open) c.send(JSON.stringify(o2)); };
  const err = (c, code, msg) => send(c, { t: 'err', code, msg });

  function onConn(c) {
    c.user = null; let count = 0;
    const tm = setInterval(() => { count = 0; }, 1000);
    const authTimer = setTimeout(() => { if (!c.user) c.close(4000); }, 10000);
    c.on('message', async raw => {
      if (++count > 80) return c.close(1008); // limite de mensagens por segundo
      let m; try { m = JSON.parse(raw); } catch (e) { return; }
      if (!m || typeof m.t !== 'string') return;
      try { await handle(c, m); } catch (e) { err(c, 'server', 'Erro interno'); }
    });
    c.on('close', () => {
      clearInterval(tm); clearTimeout(authTimer);
      if (c.user) { rooms.disconnect(c.user.id, c); if (online.get(c.user.id) === c) online.delete(c.user.id); }
    });
  }

  async function handle(c, m) {
    if (m.t === 'auth') {
      let u; try { u = await verify(m.token, cfg); } catch (e) { err(c, 'auth', 'Login inválido'); return c.close(4001); }
      let code = null;
      try { const p = await supa.profile(u.id); if (p) { u.name = p.nickname; code = p.player_code; } } catch (e) { /* segue com os dados do token */ }
      const old = online.get(u.id); if (old && old !== c) { rooms.disconnect(u.id, old); old.user = null; old.close(4002); } // 1 sessão por conta
      let verified = false; try { verified = (await prog.verified([u.id])).has(u.id); } catch (e) { }
      c.user = { id: u.id, name: u.name, code, verified }; online.set(u.id, c);
      return send(c, { t: 'ready', user: c.user, supabase: supa.enabled, ver: 3 }); // ver: versão do protocolo (a página mostra para conferir se está atualizada)
    }
    if (!c.user) return err(c, 'auth', 'Faça login primeiro');
    const me = c.user;
    switch (m.t) {
      case 'ping': return send(c, { t: 'pong' });
      case 'presence': {
        const ids = Array.isArray(m.ids) ? m.ids.slice(0, 200).filter(x => typeof x === 'string') : [];
        return send(c, { t: 'presence', online: ids.filter(i => online.has(i)) });
      }
      case 'room_create': {
        rooms.leave(me.id); const r = rooms.create({ id: me.id, name: me.name, verified: me.verified, conn: c, cfg: m.cfg }, m.mode);
        if (!r) return err(c, 'bad_mode', 'Modo inválido'); return r.push();
      }
      case 'room_join': {
        rooms.leave(me.id); const j = rooms.join({ id: me.id, name: me.name, verified: me.verified, conn: c, cfg: m.cfg }, m.code);
        if (j.err) return err(c, j.err, j.msg); return j.room.push();
      }
      case 'room_leave': rooms.leave(me.id); return send(c, { t: 'left' });
      case 'team': { const r = rooms.byUser.get(me.id); if (!r) return; const e = r.swap(me.id, m.team); if (e) err(c, e, 'Não foi possível trocar de lado'); return; }
      case 'start': {
        const r = rooms.byUser.get(me.id); if (!r) return err(c, 'no_room', 'Você não está em uma sala');
        const e = r.start(me.id); if (e) err(c, e.code, e.msg); return;
      }
      case 'rematch': { const r = rooms.byUser.get(me.id); if (r) r.rematch(me.id); return; }
      case 'in': { const r = rooms.byUser.get(me.id); if (r && r.status === 'playing') { if (r.duelRoom) { if (r.duel) r.duel.input(me.id, m); } else if (r.game) r.game.input(me.id, m); } return; }
      case 'pick': { const r = rooms.byUser.get(me.id); if (r && r.brRoom && r.game && r.status === 'playing') { const why = r.game.pick(me.id, m.id); if (why) send(c, { t: 'pickr', id: m.id | 0, why }); } return; }
      // ---- salas de duelo (X1 / 2X2): configuração, prontos, reconexão ----
      case 'settings': case 'weapon': case 'ready': case 'cfg': case 'loaded': case 'to_lobby': {
        const r = rooms.byUser.get(me.id); if (!r || !(r.duelRoom || r.brRoom)) return err(c, 'no_room', 'Isso só vale em salas de partida');
        const e = m.t === 'settings' ? r.setSettings(me.id, m) : m.t === 'weapon' ? r.setWeapon(me.id, m.w) : m.t === 'ready' ? r.setReady(me.id, m.r) : m.t === 'cfg' ? (r.setCfg(me.id, m.cfg), null) : m.t === 'loaded' ? (r.loaded(me.id, m.cfg), null) : (r.toLobby(me.id), null);
        if (e) err(c, e, 'Ação não permitida agora'); return;
      }
      case 'room_rejoin': {
        const code = String(m.code || '').toUpperCase();
        let r = rooms.rooms.get(code);
        // A troca de página fecha o WebSocket da sala antes/depois da nova conexão.
        // Primeiro tenta o código recebido; se ele estiver ausente/desatualizado,
        // recupera a sala temporariamente vinculada à identidade autenticada.
        if (!r || !r.members || !r.members.has(me.id)) {
          const previous = rooms.byUser.get(me.id);
          if (previous && (previous.duelRoom || previous.brRoom) && previous.members && previous.members.has(me.id)) {
            r = previous;
          }
        }
        if (!r || !(r.duelRoom || r.brRoom) || !r.members || !r.members.has(me.id))
          return err(c, 'not_found', 'Sua vaga não foi localizada. Volte à sala online e tente entrar novamente.');
        rooms.byUser.set(me.id, r);
        if (!r.rejoin(me.id, c))
          return err(c, 'not_found', 'Sua vaga expirou. Volte à sala online e entre novamente.');
        return;
      }
      // ---- progressão e rankings (Etapas 4/5): o servidor calcula; o cliente só pergunta e mostra ----
      case 'prog_me': return send(c, Object.assign({ t: 'prog', id: me.id, name: me.name }, await prog.getFull(me.id, me.name)));
      case 'prog_of': { // perfil de outro jogador: mostra as DUAS progressões, separadas
        const id = typeof m.id === 'string' ? m.id.slice(0, 64) : ''; if (!id) return err(c, 'bad_id', 'Jogador inválido');
        return send(c, Object.assign({ t: 'prog_of', id }, await prog.getFull(id)));
      }
      case 'badges': { // quais destes jogadores têm o selo (lista de amigos etc.)
        const ids = Array.isArray(m.ids) ? m.ids.filter(x => typeof x === 'string').map(x => x.slice(0, 64)).slice(0, 100) : []; return send(c, { t: 'badges', ids: [...await prog.verified(ids)] });
      }
      case 'ranking': {
        const now = Date.now(); if (now - (lastQ.get(me.id) || 0) < 1500) return err(c, 'slow_down', 'Aguarde um instante'); lastQ.set(me.id, now);
        if (m.kind !== 'offline' && m.kind !== 'online') return err(c, 'bad_kind', 'Ranking inválido');
        return send(c, Object.assign({ t: 'ranking' }, await prog.ranking(m.kind, 100, me.id)));
      }
      case 'off_report': { // só um RELATO (colocação, abates, duração); pontos, nível e rank são calculados aqui
        const rep = { place: m.place, kills: m.kills, secs: m.secs }, out = await prog.offlineReport(me.id, me.name, rep);
        if (out.err) return send(c, { t: 'off_award', ok: false, why: out.err });
        return send(c, { t: 'off_award', ok: true, pts: out.pts, xp: out.xp, off: out.view && out.view.off, on: out.view && out.view.on });
      }
      case 'invite': {
        const r = rooms.byUser.get(me.id); if (!r || r.status !== 'lobby') return err(c, 'no_room', 'Crie uma sala antes de convidar');
        if (typeof m.to !== 'string' || m.to === me.id) return;
        const target = online.get(m.to); if (!target) return err(c, 'offline', 'Seu amigo está offline');
        if (!(await supa.areFriends(me.id, m.to))) return err(c, 'not_friends', 'Vocês ainda não são amigos');
        send(target, { t: 'invited', code: r.code, mode: r.mode, from: { id: me.id, name: me.name } });
        return send(c, { t: 'invite_ok' });
      }
    }
  }
  return { http: srv, rooms, online, listen: (port, cb) => srv.listen(port, cb), close: () => { for (const r of rooms.rooms.values()) r.destroy(); srv.close(); srv.closeAllConnections && srv.closeAllConnections(); } };
}

module.exports = { createServer };
if (require.main === module) {
  try { for (const l of require('fs').readFileSync(__dirname + '/.env', 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, ''); } } catch (e) { /* sem .env: usa variáveis do ambiente */ }
  const port = Number(process.env.PORT || 8080);
  const s = createServer();
  s.listen(port, () => console.log('Arena32 server ouvindo na porta ' + port + (process.env.ALLOW_GUEST === '1' ? ' [ALLOW_GUEST=1: SOMENTE PARA TESTES]' : '')));
}
