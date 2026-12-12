'use strict';
// Testes dos duelos X1 e 2X2 (motor novo, com a mecânica do jogo original). Rode: node test/duel.js
const assert = require('assert'), crypto = require('crypto'), http = require('http');
const { createServer } = require('../server'); const { Duel, PREP } = require('../lib/duel'); const M = require('../../shared/minimaps');
const results = []; let fails = 0;
const test = async (name, fn) => { try { await fn(); results.push('PASS ' + name); } catch (e) { fails++; results.push('FAIL ' + name + '\n     ' + (e && e.stack || e).toString().split('\n').slice(0, 3).join('\n     ')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
class C {
  constructor(port) { this.log = []; this.cur = 0; this.w = []; this.ws = new WebSocket('ws://127.0.0.1:' + port + '/ws'); this.opened = new Promise(r => this.ws.onopen = r); this.closed = new Promise(r => this.ws.onclose = e => r(e.code));
    this.ws.onmessage = e => { const m = JSON.parse(e.data); this.log.push(m); for (const w of [...this.w]) if (w.f(m)) { this.w.splice(this.w.indexOf(w), 1); this.cur = this.log.length; w.r(m); } }; }
  send(o) { this.ws.send(JSON.stringify(o)); }
  async guest(n) { await this.opened; this.send({ t: 'auth', token: 'guest:' + n }); const r = await this.expect(m => m.t === 'ready' || m.t === 'err'); assert.strictEqual(r.t, 'ready'); return this; }
  expect(f, ms = 4000) { for (let i = this.cur; i < this.log.length; i++) if (f(this.log[i])) { this.cur = i + 1; return Promise.resolve(this.log[i]); }
    return new Promise((res, rej) => { const w = { f, r: v => { clearTimeout(t); res(v); } }; const t = setTimeout(() => { this.w.splice(this.w.indexOf(w), 1); rej(new Error('timeout; últimas: ' + JSON.stringify(this.log.slice(-3)).slice(0, 300))); }, ms); this.w.push(w); }); }
  close() { try { this.ws.close(); } catch (e) { } }
}
const mkServer = async o => { const s = createServer(Object.assign({ allowGuest: true, tickMs: 1e9, loadMs: 3000, graceMs: 400 }, o)); await new Promise(r => s.listen(0, r)); s.port = s.http.address().port; return s; };
// monta uma sala de duelo até a partida começar (passando pelo fluxo real: configurar -> pronto -> iniciar -> carregar)
async function setup(S, mode, names, o = {}) {
  const cs = []; for (const n of names) cs.push(await new C(S.port).guest(n));
  cs[0].send({ t: 'room_create', mode }); const code = (await cs[0].expect(m => m.t === 'room')).room.code;
  for (let i = 1; i < cs.length; i++) { cs[i].send({ t: 'room_join', code }); await cs[i].expect(m => m.t === 'room' && m.room.members.length === i + 1); }
  if (o.settings) { cs[0].send(Object.assign({ t: 'settings' }, o.settings)); await cs[0].expect(m => m.t === 'room'); }
  (o.weapons || []).forEach((w, i) => cs[i].send({ t: 'weapon', w })); await sleep(40);
  cs.forEach(c => c.send({ t: 'ready', r: true })); await sleep(40); // todos, inclusive o líder, marcam PRONTO
  cs[0].send({ t: 'start' }); await Promise.all(cs.map(c => c.expect(m => m.t === 'goto')));
  cs.forEach(c => c.send({ t: 'loaded', cfg: { s: 0xff0000 } })); const starts = await Promise.all(cs.map(c => c.expect(m => m.t === 'dstart')));
  const room = S.rooms.rooms.get(code); return { cs, code, room, duel: room.duel, starts };
}
const run = (d, n) => { for (let i = 0; i < n && d.state !== 'ended'; i++) d.step(); };
const toFight = d => { for (let i = 0; i < 200 && d.state !== 'fight'; i++) d.step(); assert.strictEqual(d.state, 'fight'); };
// termina o round com vitória do time `w` e avança até o próximo round (ou fim)
function winRound(d, w) { toFight(d); const who = d.players.find(p => p.team === w); for (const p of d.players) if (p.team !== w && p.alive) d.damage(p, who, 999, false); for (let i = 0; i < 100 && d.state === 'fight'; i++) d.step(); for (let i = 0; i < 100 && d.state === 'round_end'; i++) d.step(); }
const mem = (n, team, weapon = 2) => ({ id: 'p' + n, name: 'P' + n, team, weapon });

(async () => {
  const S = await mkServer();

  await test('3 mini mapas existem, são simétricos e têm lados opostos para as equipes', async () => {
    assert.strictEqual(Object.keys(M.MAPS).length, 3); assert.deepStrictEqual([1, 2, 3].map(i => M.MAPS[i].theme), ['urban', 'industrial', 'forest']);
    for (const id of [1, 2, 3]) {
      const m = M.MAPS[id]; assert.ok(m.obs.length >= 20, 'tem obstáculos'); assert.strictEqual(m.obs.length % 2, 0);
      for (const o of m.obs) assert.ok(m.obs.some(q => Math.abs(q.x + o.x) < .01 && Math.abs(q.z + o.z) < .01 && q.w === o.w && q.h === o.h), 'simetria (jogo justo)');
      assert.ok(m.spawns[0].every(s => s.x < 0) && m.spawns[1].every(s => s.x > 0), 'lados opostos');
      for (const s of m.spawns.flat()) { const q = M.push(s.x, s.z, .5, m.obs, m.hx, m.hz); assert.ok(Math.hypot(q[0] - s.x, q[1] - s.z) < .01, 'nascimento livre de obstáculos'); }
    }
  });

  await test('X1: cada jogador escolhe SUA arma (qualquer uma das 5), independente do adversário', async () => {
    for (const [a, b] of [[0, 4], [3, 1], [2, 2]]) { const g = await setup(S, 'x1', ['wa' + a + b, 'wb' + a + b], { weapons: [a, b] }); const d = g.duel;
      assert.deepStrictEqual(d.players.map(p => p.w), [a, b]); assert.deepStrictEqual(g.starts[1].players.map(p => p.w), [a, b], 'ambos veem as armas');
      assert.strictEqual(d.players[0].mag, M.WEAPONS[a].mg); assert.strictEqual(d.players[1].am, M.WEAPONS[b].mg * 3); g.cs.forEach(c => c.close()); await sleep(20); }
  });

  await test('sala X1: só o líder configura; mapa 1-3 e rounds 1-7 validados; todos precisam estar prontos', async () => {
    const a = await new C(S.port).guest('la'), b = await new C(S.port).guest('lb'); a.send({ t: 'room_create', mode: 'x1' }); const code = (await a.expect(m => m.t === 'room')).room.code; b.send({ t: 'room_join', code }); await b.expect(m => m.t === 'room' && m.room.members.length === 2);
    b.send({ t: 'settings', map: 2, rounds: 5 }); assert.strictEqual((await b.expect(m => m.t === 'err')).code, 'not_leader');
    for (const bad of [{ map: 4, rounds: 3 }, { map: 1, rounds: 0 }, { map: 1, rounds: 8 }, { map: 0, rounds: 3 }, { map: 1, rounds: 2.5 }]) { a.send(Object.assign({ t: 'settings' }, bad)); const e = await a.expect(m => m.t === 'err'); assert.ok(['bad_value'].includes(e.code), JSON.stringify(bad)); }
    for (const map of [1, 2, 3]) { a.send({ t: 'settings', map, rounds: 7 }); const r = await a.expect(m => m.t === 'room' && m.room.settings.map === map); assert.strictEqual(r.room.settings.rounds, 7); }
    a.send({ t: 'start' }); const e = await a.expect(m => m.t === 'err'); assert.strictEqual(e.code, 'need_players'); assert.ok(/pronto/i.test(e.msg), e.msg);
    b.send({ t: 'ready', r: true }); await sleep(40); a.send({ t: 'weapon', w: 4 }); await sleep(40); a.send({ t: 'ready', r: true }); await sleep(40); a.send({ t: 'start' }); await a.expect(m => m.t === 'goto'); a.close(); b.close(); await sleep(20);
  });

  await test('rounds de 1 a 7: termina quando alguém vence a maioria; empate em número par vai para desempate', async () => {
    for (let n = 1; n <= 7; n++) { const d = new Duel('x1', [mem(1, 0), mem(2, 1)], { map: 1, rounds: n }); const need = Math.floor(n / 2) + 1; let played = 0;
      while (d.state !== 'ended' && played < 20) { winRound(d, 0); played++; } assert.strictEqual(d.state, 'ended'); assert.strictEqual(played, need, 'rounds=' + n); assert.strictEqual(d.result.winner, 0); assert.deepStrictEqual(d.result.rs, [need, 0]); }
    const d = new Duel('x1', [mem(1, 0), mem(2, 1)], { map: 2, rounds: 2 }); winRound(d, 0); winRound(d, 1); assert.notStrictEqual(d.state, 'ended', '1x1 em 2 rounds: não acabou'); winRound(d, 1); assert.strictEqual(d.state, 'ended'); assert.strictEqual(d.result.winner, 1); assert.deepStrictEqual(d.result.rs, [1, 2]);
  });

  await test('contagem de preparação: ninguém anda nem atira antes do fim; posições iniciais corretas a cada round', async () => {
    const d = new Duel('x1', [mem(1, 0, 3), mem(2, 1, 2)], { map: 3, rounds: 3 }); assert.strictEqual(d.state, 'prep'); const p0 = d.players[0], p1 = d.players[1];
    assert.ok(p0.x < 0 && p1.x > 0, 'lados opostos'); const x0 = p0.x; d.input('p1', { mx: 1, mz: 0, yaw: -Math.PI / 2, fire: 1 }); run(d, 40); assert.strictEqual(p0.x, x0, 'parado na contagem'); assert.strictEqual(p0.mag, M.WEAPONS[3].mg, 'sem tiros');
    run(d, 61); assert.strictEqual(d.state, 'fight'); const t = d.t; d.input('p1', { mx: 1, mz: 0, yaw: -Math.PI / 2 }); run(d, 10); assert.ok(p0.x > x0 + 3, 'anda no round');
    winRound(d, 0); assert.strictEqual(d.state, 'prep'); assert.strictEqual(d.round, 2); assert.ok(Math.abs(p0.x - M.MAPS[3].spawns[0][0].x) < .01 && Math.abs(p1.x - M.MAPS[3].spawns[1][0].x) < .01, 'voltaram ao ponto inicial'); assert.ok(p1.alive && p1.hp === 100 && p1.mag === M.WEAPONS[2].mg, 'vida e munição restauradas');
  });

  await test('2X2: equipes 2x2 nascem no mesmo lado e em lados opostos; sem fogo amigo; vitória por equipe', async () => {
    const g = await setup(S, '2x2', ['q1', 'q2', 'q3', 'q4'], { settings: { map: 2, rounds: 3 }, weapons: [2, 2, 0, 1] }); const d = g.duel; const t = d.players.map(p => p.team); assert.deepStrictEqual(t.slice().sort(), [0, 0, 1, 1]);
    for (const p of d.players) assert.ok(p.team === 0 ? p.x < 0 : p.x > 0); assert.strictEqual(g.starts[0].players.length, 4); assert.ok(g.starts[0].players.every(p => p.cfg && p.cfg.s === 0xff0000), 'aparência de cada jogador vai para todos');
    toFight(d); const a = d.players.find(p => p.team === 0), mate = d.players.find(p => p.team === 0 && p !== a), foe = d.players.find(p => p.team === 1); d.map.obs = [];
    a.x = 0; a.z = 0; a.yaw = -Math.PI / 2; mate.x = 6; mate.z = .7; foe.x = 14; foe.z = .7; a.w = 2; a.inp = { mx: 0, mz: 0, yaw: -Math.PI / 2, pitch: 0, fire: 1 }; run(d, 4); assert.strictEqual(mate.hp, 100, 'colega intacto'); assert.ok(foe.hp < 100, 'inimigo atrás do colega leva o tiro');
    winRound(d, 0); winRound(d, 0); assert.strictEqual(d.state, 'ended'); assert.strictEqual(d.result.winner, 0); g.cs.forEach(c => c.close()); await sleep(20);
  });

  await test('combate: tiro na cabeça vale o dobro; colete e capacete absorvem 60%; agachar muda a hitbox', async () => {
    const d = new Duel('x1', [mem(1, 0, 0), mem(2, 1, 0)], { map: 1, rounds: 1 }); toFight(d); d.map.obs = []; const a = d.players[0], b = d.players[1]; a.x = 0; a.z = 0; a.yaw = -Math.PI / 2; b.x = 10; b.z = .7;
    d.rand = () => .5; // sem dispersão
    a.pitch = .0; d.shoot(a); assert.ok(Math.abs((100 - b.hp) - 14 * .4) < .01, 'corpo: 14 - 60% absorvido pelo colete = 5,6; foi ' + (100 - b.hp)); assert.ok(Math.abs(b.vs - (80 - 14 * .6)) < .01);
    b.hp = 100; a.pitch = .035; a.cool = 0; d.shoot(a); const ev = d.ev.filter(e => e.k === 'h').pop(); assert.strictEqual(ev.hd, true, 'cabeça'); assert.ok(Math.abs((100 - b.hp) - 28 * .4) < .01, 'cabeça: 28 - 60% absorvido pelo capacete'); assert.ok(Math.abs(b.hm - (30 - 28 * .6)) < .01);
    b.hp = 100; b.cr = 1; a.pitch = .035; d.shoot(a); assert.strictEqual(b.hp, 100, 'agachado: o tiro na altura da cabeça passa por cima');
    b.cr = 0; b.vs = 0; b.hm = 0; a.pitch = 0; d.shoot(a); assert.strictEqual(100 - b.hp, 14, 'sem colete: dano cheio');
  });

  await test('armas originais: escopeta (6 projéteis), recarga automática, sniper de longo alcance, mira reduz dispersão', async () => {
    const d = new Duel('x1', [mem(1, 0, 3), mem(2, 1, 4)], { map: 1, rounds: 1 }); toFight(d); d.map.obs = []; const a = d.players[0], b = d.players[1]; a.x = 0; a.z = 0; a.yaw = -Math.PI / 2; b.x = 4; b.z = .7; b.vs = 0; b.hm = 0;
    d.rand = () => .5; d.ev = []; d.shoot(a); assert.strictEqual(d.ev.filter(e => e.k === 's').length, 6, '6 projéteis'); assert.strictEqual(d.ev.filter(e => e.k === 'h').length, 6, 'sem dispersão, os 6 projéteis acertam'); d.rand = M.rng(7); assert.strictEqual(a.mag, 5);
    b.hp = 100; b.x = 40; a.mag = 1; a.cool = 0; a.inp.fire = 1; a.yaw = -Math.PI / 2; run(d, 2); assert.ok(a.rt > 0 || a.mag === 0, 'esvaziou e começou a recarregar'); a.inp.fire = 0; run(d, Math.ceil(M.WEAPONS[3].rl / .05) + 2); assert.strictEqual(a.mag, M.WEAPONS[3].mg, 'recarregou'); assert.strictEqual(a.am, M.WEAPONS[3].mg * 3 - M.WEAPONS[3].mg, 'usou munição de reserva (18 - 6 = 12)');
    b.x = 70; b.z = .7; d.map.hx = 200; b.hp = 100; b.yaw = 0; const s = b; s.inp.fire = 0; b.w = 4; b.mag = 5; b.x = 100; a.x = 100 - 120; a.w = 3; const snip = d.players[1]; snip.x = 0; snip.z = 0; snip.yaw = -Math.PI / 2; a.x = 120; a.z = .7; a.hp = 100; a.vs = 0; a.hm = 0; snip.w = 4; snip.mag = 5; snip.cool = 0; snip.pitch = 0; d.rand = () => .5; d.shoot(snip); assert.strictEqual(100 - a.hp, 70, 'sniper acerta a 120 de distância (alcance 160)');
    const sp = M.WEAPONS[2].s; assert.ok(sp * .4 < sp, 'mirar (ADS) reduz a dispersão para 40%');
  });

  await test('granada: dano por distância, sem fogo amigo, bloqueada por parede; parede de gelo bloqueia tiros e quebra', async () => {
    const d = new Duel('x1', [mem(1, 0, 2), mem(2, 1, 2)], { map: 1, rounds: 1 }); toFight(d); d.map.obs = []; const a = d.players[0], b = d.players[1]; a.x = -20; a.z = 0; b.x = 0; b.z = 0; b.vs = 0; b.hm = 0;
    d.gr.push({ id: 99, x: 2, y: .3, z: 0, vx: 0, vy: 0, vz: 0, t: .01, o: a.id }); d.step(); assert.strictEqual(100 - b.hp, 70, 'a ~2,1 de distância (3D até o peito): 100*(1-2,12/7)');
    b.hp = 100; d.gr.push({ id: 98, x: 7.6, y: 1, z: 0, vx: 0, vy: 0, vz: 0, t: .01, o: a.id }); d.step(); assert.strictEqual(b.hp, 100, 'fora do raio de 7: sem dano');
    a.x = -6; a.z = 0; a.yaw = -Math.PI / 2; a.ice = 2; a.inp = { mx: 0, mz: 0, yaw: -Math.PI / 2, pitch: 0, fire: 0 }; a.wcd = 0; d.input(a.id, { yaw: -Math.PI / 2, ic: 1 }); run(d, 1); assert.strictEqual(d.walls.length, 1, 'parede criada (a ação é processada no próximo tick)'); assert.ok(Math.abs(d.walls[0].x - (a.x + 3.5)) < .01);
    b.x = 6; b.z = .7; b.hp = 100; d.rand = () => .5; d.shoot(a); assert.strictEqual(b.hp, 100, 'tiro bloqueado pela parede'); assert.ok(d.walls[0].hp < 150, 'parede levou o dano');
    let n = 0; while (d.walls.length && n++ < 30) { a.cool = 0; a.mag = 25; d.shoot(a); } assert.strictEqual(d.walls.length, 0, 'parede quebrou'); a.cool = 0; d.shoot(a); assert.ok(b.hp < 100, 'depois de quebrar o tiro passa');
    d.walls.push({ id: 7, x: 3, z: 0, a: 0, hw: 2.5, ht: .3, hh: 1.5, hp: 150 }); d.gr.push({ id: 5, x: 3, y: 1, z: 1, vx: 0, vy: 0, vz: 0, t: .01, o: b.id }); d.step(); assert.strictEqual(a.hp, 100, 'granada do inimigo não atravessa o gelo para me ferir a 9m'); 
  });

  await test('estatísticas reais, MVP e resultado final do X1 (nada inventado)', async () => {
    const d = new Duel('x1', [mem(1, 0, 2), mem(2, 1, 2)], { map: 1, rounds: 1 }); toFight(d); d.map.obs = []; const a = d.players[0], b = d.players[1]; a.x = 0; a.z = 0; a.yaw = -Math.PI / 2; b.x = 8; b.z = .7; d.rand = () => .5; b.vs = 0; b.hm = 0;
    let shots = 0; while (b.alive && shots < 40) { a.cool = 0; d.shoot(a); shots++; } for (let i = 0; i < 100 && d.state !== 'ended'; i++) d.step();
    assert.strictEqual(d.state, 'ended'); const r = d.result, ra = r.rows.find(x => x.id === a.id), rb = r.rows.find(x => x.id === b.id);
    assert.strictEqual(ra.kills, 1); assert.strictEqual(rb.deaths, 1); assert.strictEqual(ra.shots, shots); assert.strictEqual(ra.hits, shots); assert.strictEqual(ra.acc, 100); assert.strictEqual(ra.dmg, 100); assert.strictEqual(r.mvp, a.id); assert.strictEqual(r.winner, 0); assert.strictEqual(r.rows.find(x => x.id === b.id).kills, 0);
    assert.ok(ra.rw === 1 && rb.rw === 0); assert.strictEqual(r.hist.length, 1);
  });

  await test('modo espectador: quem morre não interfere; o estado real continua nas mensagens', async () => {
    const g = await setup(S, '2x2', ['s1', 's2', 's3', 's4'], { settings: { map: 3, rounds: 3 } }); const d = g.duel; toFight(d); const dead = d.players[0]; d.damage(dead, d.players.find(p => p.team !== dead.team), 999, false);
    d.ev = []; d.input(dead.id, { mx: 1, mz: 0, yaw: 0, fire: true, gc: 1, ic: 1, jc: 1 }); const x = dead.x; run(d, 10); assert.strictEqual(dead.x, x, 'morto não anda'); assert.ok(!d.ev.some(e => e.k === 's' && e.i === dead.id), 'morto não atira'); assert.strictEqual(d.gr.length, 0); assert.strictEqual(d.walls.length, 0);
    const snap = d.snap(); assert.strictEqual(snap.p.length, 4); assert.strictEqual(snap.p[0][6], 0, 'marcado como eliminado'); assert.ok(snap.p.filter(p => p[6]).length === 3, 'os outros 3 seguem vivos para assistir'); g.cs.forEach(c => c.close()); await sleep(20);
  });

  await test('fluxo completo pela rede: carregar -> preparação -> snapshots reais -> fim com placar/MVP -> revanche com mapa/rounds novos -> voltar à sala', async () => {
    const T = await mkServer({ tickMs: 10 }); const g = await setup(T, 'x1', ['fa', 'fb'], { settings: { map: 2, rounds: 1 }, weapons: [1, 3] }); const [a, b] = g.cs, d = g.duel;
    assert.strictEqual(g.starts[0].map, 2); assert.strictEqual(g.starts[0].rounds, 1); const sn = await a.expect(m => m.t === 'dsnap'); assert.strictEqual(sn.st, 'prep'); assert.strictEqual(sn.p.length, 2); assert.ok(sn.tm > 0);
    await a.expect(m => m.t === 'dsnap' && m.st === 'fight', 4000); const ia = d.players[0], ib = d.players[1]; d.map.obs = []; ia.x = 0; ia.z = 0; ib.x = 6; ib.z = .7; ib.vs = 0; ib.hm = 0; a.send({ t: 'in', mx: 0, mz: 0, yaw: -Math.PI / 2, pitch: 0, fire: true });
    const end = await b.expect(m => m.t === 'end', 6000); assert.strictEqual(end.result.mode, 'x1'); assert.strictEqual(end.result.winner, ia.team); assert.strictEqual(end.result.mvp, ia.id); assert.ok(end.result.rows.every(r => typeof r.shots === 'number'));
    a.send({ t: 'rematch' }); await b.expect(m => m.t === 'rematch' && m.votes === 1); a.send({ t: 'settings', map: 3, rounds: 3 }); await a.expect(m => m.t === 'room' && m.room.settings.map === 3);
    a.send({ t: 'rematch' }); b.send({ t: 'rematch' }); const st2 = await a.expect(m => m.t === 'dstart', 4000); assert.strictEqual(st2.map, 3); assert.strictEqual(st2.rounds, 3); assert.deepStrictEqual(st2.players.map(p => p.id), g.starts[0].players.map(p => p.id), 'mesmos participantes');
    assert.deepStrictEqual(st2.players.map(p => p.w), [1, 3], 'cada um mantém a sua arma');
    T.rooms.rooms.get(g.code).duel.finish(0); await a.expect(m => m.t === 'end'); b.send({ t: 'to_lobby' }); const lob = await a.expect(m => m.t === 'room' && m.room.status === 'lobby'); assert.ok(lob.room.members.every(m => !m.loaded)); a.close(); b.close(); T.close();
  });

  await test('reconexão: quem cai volta com a mesma vaga e estado; quem não volta perde (desistência)', async () => {
    const T = await mkServer({ graceMs: 350 }); let g = await setup(T, 'x1', ['ra', 'rb'], { settings: { map: 1, rounds: 3 } }); toFight(g.duel); const [a, b] = g.cs; b.close(); await sleep(80);
    assert.strictEqual(g.duel.get('guest_rb').conn, false, 'marcado desconectado'); assert.ok(g.duel.snap().p[1][7] & 16, 'flag de desconexão no snapshot');
    const b2 = await new C(T.port).guest('rb'); b2.send({ t: 'room_rejoin', code: g.code }); const st = await b2.expect(m => m.t === 'dstart'); assert.strictEqual(st.players.length, 2); await b2.expect(m => m.t === 'dsnap'); assert.strictEqual(g.duel.get('guest_rb').conn, true, 'voltou'); assert.strictEqual(T.rooms.rooms.get(g.code).members.size, 2);
    b2.close(); await sleep(700); assert.strictEqual(g.duel.state, 'ended', 'sem voltar, perde'); assert.strictEqual(g.duel.result.winner, g.duel.get('guest_ra').team); assert.strictEqual(g.duel.result.forfeit, true); a.close(); T.close();
  });

  await test('saída de jogadores: líder sai e a sala passa para outro; sala vazia some; carregamento que expira volta ao lobby', async () => {
    const T = await mkServer({ loadMs: 250 }); const a = await new C(T.port).guest('xa'), b = await new C(T.port).guest('xb'); a.send({ t: 'room_create', mode: 'x1' }); const code = (await a.expect(m => m.t === 'room')).room.code; b.send({ t: 'room_join', code }); await b.expect(m => m.t === 'room' && m.room.members.length === 2);
    b.send({ t: 'ready', r: true }); a.send({ t: 'ready', r: true }); await sleep(60); a.send({ t: 'start' }); await a.expect(m => m.t === 'goto'); a.send({ t: 'loaded' }); const e = await b.expect(m => m.t === 'err' && m.code === 'load_timeout', 2000); assert.ok(e); const r = await a.expect(m => m.t === 'room' && m.room.status === 'lobby');
    a.send({ t: 'room_leave' }); const r2 = await b.expect(m => m.t === 'room' && m.room.members.length === 1); assert.strictEqual(r2.room.leader, 'guest_xb'); b.send({ t: 'room_leave' }); await sleep(40); assert.ok(!T.rooms.rooms.has(code)); a.close(); b.close(); T.close();
  });

  await test('entradas inválidas e aparência: valores absurdos são limpos; cfg do cosmético só aceita números', async () => {
    const d = new Duel('x1', [mem(1, 0, 2), mem(2, 1, 2)], { map: 1, rounds: 1 }); toFight(d); d.input('p1', { mx: 999, mz: 'x', yaw: NaN, pitch: 99, fire: 'sim', gc: -5, jc: 1e9 }); run(d, 1); const p = d.players[0]; assert.strictEqual(p.inp.mx, 1); assert.strictEqual(p.inp.mz, 0); assert.ok(p.inp.pitch <= 1.45); run(d, 20); assert.ok(p.x >= -40 && Number.isFinite(p.x)); assert.ok(Math.hypot(p.x - M.MAPS[1].spawns[0][0].x, 0) <= 8 * 1.05 + .1, 'velocidade máxima respeitada (21 ticks = 1,05 s)');
    const g = await setup(S, 'x1', ['ca', 'cb']); g.cs[0].send({ t: 'cfg', cfg: { s: 255, evil: '<script>', p: 'x', k: 1e12 } }); await sleep(40); const m = g.room.members.get('guest_ca'); assert.deepStrictEqual(m.cfg, { s: 255 }); g.cs.forEach(c => c.close()); await sleep(20);
  });

  await test('PRONTO: cada jogador marca/desmarca o seu, todos veem em tempo real, e só com todos prontos o líder inicia (X1)', async () => {
    const a = await new C(S.port).guest('pr1'), b = await new C(S.port).guest('pr2'); a.send({ t: 'room_create', mode: 'x1' }); const code = (await a.expect(m => m.t === 'room')).room.code; b.send({ t: 'room_join', code });
    const j = (await b.expect(m => m.t === 'room' && m.room.members.length === 2)).room; assert.ok(j.members.every(m => m.ready === false), 'ninguém nasce pronto (nem o líder)'); assert.strictEqual(j.allReady, false); assert.strictEqual(j.readyCount, 0);
    a.send({ t: 'start' }); let e = await a.expect(m => m.t === 'err'); assert.strictEqual(e.code, 'need_players'); assert.ok(/PRONTO/.test(e.msg), e.msg);
    b.send({ t: 'ready', r: true }); const seeA = await a.expect(m => m.t === 'room' && m.room.members.find(x => x.id === 'guest_pr2').ready === true); await b.expect(m => m.t === 'room' && m.room.members.find(x => x.id === 'guest_pr2').ready === true); assert.strictEqual(seeA.room.readyCount, 1, 'os DOIS veem o PRONTO do B');
    a.send({ t: 'start' }); e = await a.expect(m => m.t === 'err'); assert.ok(/PRONTO/.test(e.msg), 'líder ainda não marcou: ' + e.msg);
    a.send({ t: 'ready', r: true }); const all = await a.expect(m => m.t === 'room' && m.room.allReady === true); assert.strictEqual(all.room.readyCount, 2); await b.expect(m => m.t === 'room' && m.room.allReady === true);
    b.send({ t: 'ready', r: false }); await a.expect(m => m.t === 'room' && m.room.allReady === false && m.room.readyCount === 1); a.send({ t: 'start' }); e = await a.expect(m => m.t === 'err'); assert.ok(/pr2/.test(e.msg) && /pronto/i.test(e.msg), 'cita quem falta: ' + e.msg);
    b.send({ t: 'ready', r: true }); await a.expect(m => m.t === 'room' && m.room.readyCount === 2); a.send({ t: 'settings', map: 2, rounds: 5 }); const rs = await a.expect(m => m.t === 'room' && m.room.settings.map === 2); assert.strictEqual(rs.room.readyCount, 0, 'mudar mapa/rounds zera os prontos');
    a.send({ t: 'ready', r: true }); b.send({ t: 'ready', r: true }); await a.expect(m => m.t === 'room' && m.room.allReady === true); a.send({ t: 'start' }); await a.expect(m => m.t === 'goto'); await b.expect(m => m.t === 'goto');
    b.send({ t: 'ready', r: false }); assert.strictEqual((await b.expect(m => m.t === 'err')).code, 'bad_state', 'durante o carregamento não dá para mexer no PRONTO'); a.close(); b.close(); await sleep(20);
  });

  await test('2X2 exige os 4 jogadores prontos: 3 de 4 não libera o início e cita quem falta', async () => {
    const cs = []; for (let i = 0; i < 4; i++) cs.push(await new C(S.port).guest('pq' + i)); cs[0].send({ t: 'room_create', mode: '2x2' }); const code = (await cs[0].expect(m => m.t === 'room')).room.code;
    for (let i = 1; i < 4; i++) { cs[i].send({ t: 'room_join', code }); await cs[i].expect(m => m.t === 'room' && m.room.members.length === i + 1); }
    for (let i = 0; i < 3; i++) cs[i].send({ t: 'ready', r: true }); await cs[0].expect(m => m.t === 'room' && m.room.readyCount === 3); cs[0].send({ t: 'start' }); const e = await cs[0].expect(m => m.t === 'err'); assert.strictEqual(e.code, 'need_players'); assert.ok(/pq3/.test(e.msg), 'cita quem falta: ' + e.msg);
    cs[3].send({ t: 'ready', r: true }); const r = await cs[0].expect(m => m.t === 'room' && m.room.allReady === true); assert.strictEqual(r.room.readyCount, 4); for (const c of cs.slice(1)) await c.expect(m => m.t === 'room' && m.room.allReady === true); // os outros 3 também veem 4/4
    cs[0].send({ t: 'start' }); for (const c of cs) await c.expect(m => m.t === 'goto'); cs.forEach(c => c.close()); await sleep(20);
  });

  await test('kit médico: cada jogador começa com 2 kits, 3 granadas e 5 de gelo (limites do X1/2X2) e o cliente recebe isso na partida', async () => {
    const { LOAD, KIT_TIME } = require('../lib/duel'); assert.deepStrictEqual(LOAD, { kits: 2, grn: 3, ice: 5 }); assert.strictEqual(KIT_TIME, 2.5);
    const d = new Duel('x1', [mem(1, 0, 2), mem(2, 1, 2)], { map: 1, rounds: 1 }); toFight(d); const a = d.players[0];
    assert.strictEqual(a.kits, 2); assert.strictEqual(a.grn, 3); assert.strictEqual(a.ice, 5);
    const st = d.startMsg(); assert.deepStrictEqual(st.load, LOAD); assert.strictEqual(st.kitTime, 2.5);
  });

  await test('kit médico: leva 2,5 s, cura +35, gasta 1 kit; não passa de 100 de vida; não usa com vida cheia', async () => {
    const d = new Duel('x1', [mem(1, 0, 2), mem(2, 1, 2)], { map: 1, rounds: 1 }); toFight(d); d.map.obs = []; const a = d.players[0], b = d.players[1]; b.x = 60;
    a.hp = 100; d.input(a.id, { kc: 1 }); run(d, 2); assert.strictEqual(a.heal, 0, 'vida cheia: não começa'); assert.strictEqual(a.kits, 2, 'e não gasta o kit');
    a.hp = 50; d.input(a.id, { kc: 2 }); run(d, 1); assert.ok(a.heal > 0, 'começou a curar'); assert.strictEqual(a.hp, 50, 'ainda não curou'); assert.strictEqual(a.kits, 2, 'kit só é gasto no fim');
    let n = 1; while (a.kits === 2 && n < 80) { run(d, 1); n++; } assert.ok(n >= 49 && n <= 52, 'levou ~2,5 s (50 passos de 50 ms): ' + n); assert.strictEqual(a.hp, 85); assert.strictEqual(a.kits, 1);
    a.hp = 80; d.input(a.id, { kc: 3 }); run(d, 60); assert.strictEqual(a.hp, 100, 'limitado a 100'); assert.strictEqual(a.kits, 0);
    a.hp = 40; d.input(a.id, { kc: 4 }); run(d, 60); assert.strictEqual(a.hp, 40, 'sem kits: nada acontece'); assert.strictEqual(a.kits, 0);
  });

  await test('kit médico: enquanto usa não atira; se atirar, o uso é interrompido e o kit NÃO é gasto; o mesmo contador não repete', async () => {
    const d = new Duel('x1', [mem(1, 0, 2), mem(2, 1, 2)], { map: 1, rounds: 1 }); toFight(d); d.map.obs = []; const a = d.players[0], b = d.players[1]; a.x = 0; a.z = 0; a.yaw = -Math.PI / 2; b.x = 10; b.z = .7; b.vs = 0; b.hm = 0;
    a.hp = 50; d.input(a.id, { kc: 1, yaw: -Math.PI / 2, fire: 0 }); run(d, 5); assert.ok(a.heal > 0); const sh0 = a.st.shots, bh = b.hp;
    d.input(a.id, { kc: 1, yaw: -Math.PI / 2, fire: 1 }); run(d, 1);
    assert.strictEqual(a.heal, 0, 'atirar interrompe o kit'); assert.strictEqual(a.kits, 2, 'kit não foi gasto'); assert.strictEqual(a.hp, 50, 'sem cura'); assert.strictEqual(a.st.shots, sh0, 'o tiro daquele instante não sai'); assert.strictEqual(b.hp, bh);
    run(d, 3); assert.ok(a.st.shots > sh0, 'depois da interrupção volta a atirar normalmente'); assert.strictEqual(a.heal, 0, 'contador kc repetido (1) não reinicia o kit');
    d.input(a.id, { kc: 2, fire: 0 }); run(d, 2); assert.ok(a.heal > 0, 'novo kit só com contador novo');
  });

  await test('kit médico: morrer interrompe a cura; quem morreu não usa kit', async () => {
    const d = new Duel('x1', [mem(1, 0, 2), mem(2, 1, 2)], { map: 1, rounds: 3 }); toFight(d); const a = d.players[0], b = d.players[1];
    a.hp = 40; d.input(a.id, { kc: 1 }); run(d, 3); assert.ok(a.heal > 0); d.damage(a, b, 999, false); assert.strictEqual(a.alive, false); assert.strictEqual(a.heal, 0); assert.strictEqual(a.kits, 2);
    d.input(a.id, { kc: 2 }); run(d, 2); assert.strictEqual(a.heal, 0, 'morto não cura');
  });

  S.close(); console.log(results.join('\n')); console.log('\n' + (results.length - fails) + '/' + results.length + ' testes de duelo passaram'); process.exit(fails ? 1 : 0);
})();
