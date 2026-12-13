'use strict';
// Rode com:  node test/run.js      (Node 22 ou superior)
const assert = require('assert'), crypto = require('crypto'), http = require('http');
const { createServer } = require('../server');
const W = require('../../shared/world');
const Net = require('../../site/net.js');

const results = []; let fails = 0;
const test = async (name, fn) => { try { await fn(); results.push('PASS ' + name); } catch (e) { fails++; results.push('FAIL ' + name + '\n     ' + (e && e.stack || e).toString().split('\n').slice(0, 3).join('\n     ')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

class C {
  constructor(port) { this.log = []; this.cur = 0; this.w = []; this.ws = new WebSocket('ws://127.0.0.1:' + port + '/ws'); this.opened = new Promise(r => this.ws.onopen = r); this.closed = new Promise(r => this.ws.onclose = e => r(e.code));
    this.ws.onmessage = e => { const m = JSON.parse(e.data); this.log.push(m); for (const w of [...this.w]) if (w.f(m)) { this.w.splice(this.w.indexOf(w), 1); this.cur = this.log.length; w.r(m); } }; }
  send(o) { this.ws.send(JSON.stringify(o)); }
  async auth(token) { await this.opened; this.send({ t: 'auth', token }); return this.expect(m => m.t === 'ready' || m.t === 'err'); }
  expect(f, ms = 4000) {
    for (let i = this.cur; i < this.log.length; i++) if (f(this.log[i])) { this.cur = i + 1; return Promise.resolve(this.log[i]); }
    return new Promise((res, rej) => { const w = { f, r: v => { clearTimeout(t); res(v); } }; const t = setTimeout(() => { this.w.splice(this.w.indexOf(w), 1); rej(new Error('timeout esperando mensagem; últimas: ' + JSON.stringify(this.log.slice(-3)).slice(0, 300))); }, ms); this.w.push(w); });
  }
  async guest(name) { const r = await this.auth('guest:' + name); assert.strictEqual(r.t, 'ready'); return this; }
  close() { try { this.ws.close(); } catch (e) { /* ok */ } }
}
const mkServer = async o => { const s = createServer(Object.assign({ allowGuest: true, countdownMs: 300, tickMs: 1e9 }, o)); await new Promise(r => s.listen(0, r)); s.port = s.http.address().port; return s; };
const step = (room, n) => { for (let i = 0; i < n; i++) room.game.step(); };

(async () => {
  const S = await mkServer(); // tickMs enorme: a simulação é avançada manualmente nos testes (determinístico)

  await test('health responde ok', async () => { const j = await (await fetch('http://127.0.0.1:' + S.port + '/health')).json(); assert.strictEqual(j.ok, true); });

  await test('sem login: mensagens são recusadas; token inválido fecha conexão', async () => {
    const a = new C(S.port); await a.opened; a.send({ t: 'room_create', mode: 'x1' }); const e = await a.expect(m => m.t === 'err'); assert.strictEqual(e.code, 'auth');
    const b = new C(S.port); const r = await b.auth('lixo.lixo.lixo'); assert.strictEqual(r.t, 'err'); assert.strictEqual(await b.closed, 4001); a.close();
  });

  await test('jwt HS256 válido entra; assinatura errada e token expirado são recusados', async () => {
    const T = await mkServer({ allowGuest: false, jwtSecret: 'segredo-de-teste' });
    const sign = (p, sec) => { const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'), b = Buffer.from(JSON.stringify(p)).toString('base64url'); return h + '.' + b + '.' + crypto.createHmac('sha256', sec).update(h + '.' + b).digest('base64url'); };
    const uid = crypto.randomUUID(), good = sign({ sub: uid, exp: Math.floor(Date.now() / 1000) + 60, user_metadata: { nickname: 'Ana_01' } }, 'segredo-de-teste');
    const a = new C(T.port); const r = await a.auth(good); assert.strictEqual(r.t, 'ready'); assert.strictEqual(r.user.name, 'Ana_01'); assert.strictEqual(r.user.id, uid);
    const b = new C(T.port); assert.strictEqual((await b.auth(sign({ sub: uid, exp: 9999999999 }, 'outro-segredo'))).t, 'err');
    const c = new C(T.port); assert.strictEqual((await c.auth(sign({ sub: uid, exp: 100 }, 'segredo-de-teste'))).t, 'err');
    const d = new C(T.port); assert.strictEqual((await d.auth('guest:x')).t, 'err'); // convidado desligado em produção
    a.close(); T.close();
  });

  await test('jwt ES256 via JWKS (formato dos projetos novos do Supabase)', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), jwk = Object.assign(publicKey.export({ format: 'jwk' }), { kid: 'k1', alg: 'ES256' });
    const stub = http.createServer((q, s) => { s.setHeader('Content-Type', 'application/json'); s.end(JSON.stringify({ keys: [jwk] })); }); await new Promise(r => stub.listen(0, r));
    const T = await mkServer({ allowGuest: false, supabaseUrl: 'http://127.0.0.1:' + stub.address().port });
    const h = Buffer.from(JSON.stringify({ alg: 'ES256', kid: 'k1' })).toString('base64url'), b = Buffer.from(JSON.stringify({ sub: crypto.randomUUID(), exp: 9999999999, email: 'zeca@x.com' })).toString('base64url');
    const sig = crypto.sign('sha256', Buffer.from(h + '.' + b), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    const a = new C(T.port); const r = await a.auth(h + '.' + b + '.' + sig); assert.strictEqual(r.t, 'ready'); assert.strictEqual(r.user.name, 'zeca');
    const bad = new C(T.port); assert.strictEqual((await bad.auth(h + '.' + b + '.' + sig.slice(0, -4) + 'AAAA')).t, 'err');
    a.close(); T.close(); stub.close();
  });

  await test('Battle Royale: 1, 2, 3 e 4 jogadores reais + bots até 32; líder inicia; 5º jogador é recusado', async () => {
    for (const n of [1, 2, 3, 4]) {
      const cs = []; for (let i = 0; i < n; i++) cs.push(await new C(S.port).guest('br' + n + '_' + i));
      cs[0].send({ t: 'room_create', mode: 'br' }); const room = await cs[0].expect(m => m.t === 'room'); assert.strictEqual(room.room.code.length, 6); assert.strictEqual(room.room.leader, cs[0] && room.room.members[0].id);
      for (let i = 1; i < n; i++) { cs[i].send({ t: 'room_join', code: room.room.code.toLowerCase() }); await cs[i].expect(m => m.t === 'room' && m.room.members.length === i + 1); }
      if (n > 1) { cs[1].send({ t: 'start' }); assert.strictEqual((await cs[1].expect(m => m.t === 'err')).code, 'not_leader'); }
      if (n === 4) { const x = await new C(S.port).guest('extra'); x.send({ t: 'room_join', code: room.room.code }); assert.strictEqual((await x.expect(m => m.t === 'err')).code, 'full'); x.close(); }
      cs[0].send({ t: 'start' }); const st = await cs[0].expect(m => m.t === 'start');
      assert.strictEqual(st.players.length, 32, 'total 32'); assert.strictEqual(st.players.filter(p => !p.bot).length, n); assert.strictEqual(st.players.filter(p => p.bot).length, 32 - n);
      const sn = await cs[0].expect(m => m.t === 'snap').catch(() => null); // com tick manual ainda não há snap; ok
      cs.forEach(c => c.close()); await sleep(30);
    }
  });





  await test('Battle Royale: jogador desconecta e reconecta na mesma partida sem perder progresso', async () => {
    const a = await new C(S.port).guest('brrejoin');
    a.send({ t: 'room_create', mode: 'br' });
    const code = (await a.expect(m => m.t === 'room')).room.code;

    a.send({ t: 'start' });
    const start1 = await a.expect(m => m.t === 'start');

    const room = S.rooms.rooms.get(code);
    const game = room.game;
    const player = game.get('guest_brrejoin');

    assert.ok(player && player.alive, 'jogador iniciou vivo');

    a.close();
    await a.closed;
    await sleep(50);

    assert.ok(S.rooms.rooms.has(code), 'sala continua existindo');
    assert.strictEqual(room.members.get('guest_brrejoin').connected, false);
    assert.strictEqual(room.members.get('guest_brrejoin').grace !== null, true);
    assert.strictEqual(game.get('guest_brrejoin'), player, 'jogador não foi removido');

    const b = await new C(S.port).guest('brrejoin');
    b.send({ t: 'room_rejoin', code });

    const pushed = await b.expect(m => m.t === 'room' && m.room.code === code);
    assert.ok(pushed.room.members.some(m => m.id === 'guest_brrejoin' && m.connected));

    const start2 = await b.expect(m => m.t === 'start');
    assert.strictEqual(start2.seed, start1.seed, 'mesma partida e semente');

    const snap = await b.expect(m => m.t === 'snap');
    assert.strictEqual(snap.t, 'snap');
    assert.strictEqual(room.game, game, 'mesmo objeto de partida');
    assert.strictEqual(game.get('guest_brrejoin'), player);
    assert.strictEqual(room.members.get('guest_brrejoin').connected, true);
    assert.strictEqual(room.members.get('guest_brrejoin').grace, null);

    b.close();
    await b.closed;
    await sleep(30);
  });
  await test('servidor limita velocidade e valida entradas (anti-teletransporte)', async () => {
    const a = await new C(S.port).guest('sp'); a.send({ t: 'room_create', mode: 'br' }); const code = (await a.expect(m => m.t === 'room')).room.code;
    a.send({ t: 'start' }); await a.expect(m => m.t === 'start'); const room = S.rooms.rooms.get(code), g = room.game, p = g.get('guest_sp'); g.world.obs = [];
    p.x = 0; p.z = 0; a.send({ t: 'in', mx: 9999, mz: 0, yaw: 0, fire: false }); await sleep(30);
    for (let i = 0; i < 20; i++) g.step(); assert.ok(p.x <= 8.01 && p.x > 7, 'andou ~8 em 1s, andou ' + p.x);
    a.send({ t: 'in', mx: 'NaN', mz: {}, yaw: 'x', fire: 'sim' }); await sleep(30); const x0 = p.x; g.step(); assert.strictEqual(p.x, x0); assert.ok(Number.isFinite(p.yaw));
    a.close(); await sleep(30);
  });

  await test('Battle Royale: 31 bots jogam sozinhos, zona encolhe, sem erros; vitória encerra e premia', async () => {
    const a = await new C(S.port).guest('bro'); a.send({ t: 'room_create', mode: 'br' }); const code = (await a.expect(m => m.t === 'room')).room.code;
    a.send({ t: 'start' }); await a.expect(m => m.t === 'start'); const room = S.rooms.rooms.get(code), g = room.game, me = g.get('guest_bro');
    me.alive = true; for (let i = 0; i < 1400; i++) { me.hp = 100; g.step(); } // 70 s de jogo simulado
    assert.ok(g.zone.phase >= 1 || g.zone.r < g.world.size * .72, 'zona começou a fechar');
    assert.ok(g.players.some(p => p.bot && p.kills > 0) || g.players.filter(p => p.alive).length < 32, 'bots lutam entre si');
    for (const p of g.players) if (p !== me && p.alive) g.die(p, me); g.step();
    const end = await a.expect(m => m.t === 'end'); assert.strictEqual(end.result.rows[0].place, 1); assert.ok(end.result.rows[0].xp > 100);
    a.close(); await sleep(30);
  });


  await test('líder sai e a liderança passa para outro jogador; sala vazia some', async () => {
    const a = await new C(S.port).guest('ma'), b = await new C(S.port).guest('mb');
    a.send({ t: 'room_create', mode: 'br' }); const code = (await a.expect(m => m.t === 'room')).room.code; b.send({ t: 'room_join', code }); await b.expect(m => m.t === 'room' && m.room.members.length === 2);
    a.send({ t: 'room_leave' }); const r = (await b.expect(m => m.t === 'room' && m.room.members.length === 1)).room; assert.strictEqual(r.leader, 'guest_mb');
    b.send({ t: 'room_leave' }); await sleep(40); assert.ok(!S.rooms.rooms.has(code)); a.close(); b.close();
  });

  await test('presença online e convite exigem estar online; sem Supabase o convite vai direto (modo local)', async () => {
    const a = await new C(S.port).guest('pa'), b = await new C(S.port).guest('pb');
    a.send({ t: 'presence', ids: ['guest_pb', 'guest_nao_existe'] }); assert.deepStrictEqual((await a.expect(m => m.t === 'presence')).online, ['guest_pb']);
    a.send({ t: 'room_create', mode: '2x2' }); const code = (await a.expect(m => m.t === 'room')).room.code;
    a.send({ t: 'invite', to: 'guest_nao_existe' }); assert.strictEqual((await a.expect(m => m.t === 'err')).code, 'offline');
    a.send({ t: 'invite', to: 'guest_pb' }); const inv = await b.expect(m => m.t === 'invited'); assert.strictEqual(inv.code, code); assert.strictEqual(inv.from.name, 'pa');
    a.close(); b.close(); await sleep(30);
  });


  await test('limite de mensagens por segundo derruba conexão abusiva', async () => {
    const a = await new C(S.port).guest('spam'); for (let i = 0; i < 300; i++) a.send({ t: 'ping' }); assert.strictEqual(await a.closed, 1008);
  });

  await test('origem não autorizada é recusada quando ALLOWED_ORIGINS está configurado', async () => {
    const T = await mkServer({ origins: 'https://arena32.netlify.app' });
    const tryOrigin = origin => new Promise(res => { const q = http.request({ port: T.port, path: '/ws', headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'), Origin: origin } }); q.on('upgrade', (r, s) => { s.destroy(); res(true); }); q.on('error', () => res(false)); q.on('response', () => res(false)); q.end(); });
    assert.strictEqual(await tryOrigin('https://arena32.netlify.app'), true); assert.strictEqual(await tryOrigin('https://site-malicioso.example'), false); T.close();
  });

  await test('mapa é idêntico no servidor e no cliente (mesma semente)', async () => {
    const fs = require('fs'), a = fs.readFileSync(__dirname + '/../../shared/world.js'), b = fs.readFileSync(__dirname + '/../../site/world.js');
    assert.ok(a.equals(b), 'site/world.js precisa ser cópia de shared/world.js'); assert.deepStrictEqual(W.gen('x1', 7), W.gen('x1', 7)); assert.notDeepStrictEqual(W.gen('br', 1), W.gen('br', 2));
  });

  await test('ALLOWED_ORIGINS tolera "/" no fim, maiúsculas e "*"; recusa outro site', async () => {
    const tryOrigin = (port, origin) => new Promise(res => { const q = http.request({ port, path: '/ws', headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'), Origin: origin } }); q.on('upgrade', (r, sk) => { sk.destroy(); res(true); }); q.on('error', () => res(false)); q.on('response', () => res(false)); q.end(); });
    const T = await mkServer({ origins: 'HTTPS://JogoAtualizado.netlify.app/' });
    assert.strictEqual(await tryOrigin(T.port, 'https://jogoatualizado.netlify.app'), true);
    assert.strictEqual(await tryOrigin(T.port, 'https://arena32.netlify.app'), false); T.close();
    const T2 = await mkServer({ origins: '*' }); assert.strictEqual(await tryOrigin(T2.port, 'https://qualquer.site'), true); T2.close();
  });

  await test('/config entrega só valores PÚBLICOS (nunca service_role nem JWT secret) e respeita CORS', async () => {
    const T = await mkServer({ origins: 'https://jogoatualizado.netlify.app', supabaseUrl: 'https://abc.supabase.co', anonKey: 'anon-publica-123', serviceKey: 'SEGREDO-SERVICE-999', jwtSecret: 'SEGREDO-JWT-777' });
    const r = await fetch('http://127.0.0.1:' + T.port + '/config', { headers: { Origin: 'https://jogoatualizado.netlify.app' } }), txt = await r.text(), j = JSON.parse(txt);
    assert.strictEqual(j.supabaseUrl, 'https://abc.supabase.co'); assert.strictEqual(j.supabaseAnonKey, 'anon-publica-123');
    assert.ok(!txt.includes('SEGREDO'), 'nenhum segredo vazou'); assert.strictEqual(r.headers.get('access-control-allow-origin'), 'https://jogoatualizado.netlify.app');
    const r2 = await fetch('http://127.0.0.1:' + T.port + '/health', { headers: { Origin: 'https://site-malicioso.example' } }); assert.strictEqual(r2.headers.get('access-control-allow-origin'), null);
    T.close();
  });

  await test('cliente espera o servidor acordar (Render gratuito) e conecta sozinho', async () => {
    const probe = http.createServer(); await new Promise(r => probe.listen(0, r)); const port = probe.address().port; await new Promise(r => probe.close(r));
    const net = new Net('ws://127.0.0.1:' + port + '/ws'); let tentativas = 0;
    const p = net.connectRetry('guest:Dorminhoco', { tries: 40, gap: 150, onStatus: () => tentativas++ });
    await sleep(700); const late = createServer({ allowGuest: true, tickMs: 1e9 }); await new Promise(r => late.listen(port, r));
    const u = await p; assert.strictEqual(u.name, 'Dorminhoco'); assert.ok(tentativas >= 2, 'tentou mais de uma vez: ' + tentativas);
    net.close(); late.close();
    const bad = new Net('ws://127.0.0.1:' + port + '/ws'); const late2 = createServer({ allowGuest: false, tickMs: 1e9 }); await new Promise(r => late2.listen(port, r));
    await assert.rejects(bad.connectRetry('guest:x', { tries: 5, gap: 50 }), /inválido/); late2.close(); // login recusado NÃO fica repetindo
  });

  S.close();
  console.log(results.join('\n')); console.log('\n' + (results.length - fails) + '/' + results.length + ' testes passaram'); process.exit(fails ? 1 : 0);
})();
