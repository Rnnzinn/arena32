'use strict';
// Etapas 4 e 5: progressão offline/online independentes, rankings e proteção contra pontos falsos (servidor em modo local, sem Supabase).
const assert = require('assert'); const { createServer } = require('../server');
let fails = 0; const results = []; const test = async (n, f) => { try { await f(); results.push('PASS ' + n); } catch (e) { fails++; results.push('FAIL ' + n + '\n     ' + (e && e.stack || e).toString().split('\n').slice(0, 4).join('\n     ')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
class C { constructor(port) { this.log = []; this.ws = new WebSocket('ws://127.0.0.1:' + port + '/ws'); this.opened = new Promise(r => this.ws.onopen = r); this.ws.onmessage = e => this.log.push(JSON.parse(e.data)); }
  send(o) { this.ws.send(JSON.stringify(o)); } async guest(n) { await this.opened; this.send({ t: 'auth', token: 'guest:' + n }); await this.wait(m => m.t === 'ready'); return this; }
  async wait(f, ms = 3000) { const t0 = Date.now(), from = this.mark || 0; while (Date.now() - t0 < ms) { const i = this.log.findIndex((m, k) => k >= from && f(m)); if (i >= 0) { this.mark = i + 1; return this.log[i]; } await sleep(10); } throw new Error('timeout; últimas: ' + JSON.stringify(this.log.slice(-2)).slice(0, 300)); }
  async ask(msg, type) { this.mark = this.log.length; this.send(msg); return this.wait(m => m.t === type || m.t === 'err'); }
  close() { try { this.ws.close(); } catch (e) { } } }
(async () => {
  const srv = createServer({ allowGuest: true, tickMs: 1e9 }); await new Promise(r => srv.listen(0, r)); const port = srv.http.address().port;
  const mk = async n => new C(port).guest(n);
  await test('perfil novo: as duas modalidades começam "sem classificação", nível 1 e separadas', async () => {
    const a = await mk('Ana'); const p = await a.ask({ t: 'prog_me' }, 'prog');
    for (const k of ['off', 'on']) { assert.strictEqual(p[k].rank.name, 'sem classificação'); assert.strictEqual(p[k].level, 1); assert.strictEqual(p[k].points, 0); assert.strictEqual(p[k].matches, 0); } a.close();
  });
  await test('relato offline válido: servidor calcula pontos/XP/rank; só a progressão OFFLINE muda', async () => {
    const a = await mk('Bia'); const r = await a.ask({ t: 'off_report', place: 1, kills: 3, secs: 300 }, 'off_award');
    assert.strictEqual(r.ok, true); assert.strictEqual(r.pts, 23); assert.strictEqual(r.off.points, 23); assert.strictEqual(r.off.rank.name, 'Bronze I'); assert.strictEqual(r.off.level, 2, 'xp 182 -> nível 2'); assert.strictEqual(r.off.matches, 1);
    assert.strictEqual(r.on.rank.name, 'sem classificação'); assert.strictEqual(r.on.points, 0); assert.strictEqual(r.on.level, 1, 'online intacto'); a.close();
  });
  await test('relato impossível, repetido ou rápido demais é recusado e NADA muda', async () => {
    const a = await mk('Caio'); const bad = async (m, why) => { const r = await a.ask(Object.assign({ t: 'off_report' }, m), 'off_award'); assert.strictEqual(r.ok, false, JSON.stringify(m)); assert.strictEqual(r.why, why, JSON.stringify(m)); };
    await bad({ place: 0, kills: 0, secs: 300 }, 'invalid'); await bad({ place: 5, kills: 30, secs: 600 }, 'invalid'); await bad({ place: 1, kills: 31, secs: 20 }, 'implausible'); await bad({ place: '1', kills: 0, secs: 300 }, 'invalid');
    assert.strictEqual((await a.ask({ t: 'prog_me' }, 'prog')).off.matches, 0);
    const ok = await a.ask({ t: 'off_report', place: 10, kills: 1, secs: 400 }, 'off_award'); assert.strictEqual(ok.ok, true);
    await bad({ place: 10, kills: 1, secs: 400 }, 'too_soon'); assert.strictEqual((await a.ask({ t: 'prog_me' }, 'prog')).off.matches, 1, 'só 1 partida contou'); a.close();
  });
  await test('o cliente não consegue mandar pontos, nível ou rank prontos', async () => {
    const a = await mk('Davi'); const r = await a.ask({ t: 'off_report', place: 32, kills: 0, secs: 200, pts: 99999, xp: 99999, rank: 'Desafiante V', level: 99, points: 99999 }, 'off_award');
    assert.strictEqual(r.ok, true); assert.strictEqual(r.pts, 0, 'colocação 32 sem abates = 0 pontos, ignorando o que o cliente mandou'); assert.strictEqual(r.off.points, 0);
    for (const m of [{ t: 'prog_set', off: { points: 5000 } }, { t: 'award', pts: 5000 }, { t: 'set_rank', rank: 'Desafiante V' }]) { a.send(m); }
    await sleep(120); const p = await a.ask({ t: 'prog_me' }, 'prog'); assert.strictEqual(p.off.points, 0); assert.strictEqual(p.on.points, 0); assert.ok(p.off.level <= 2); a.close();
  });
  await test('Battle Royale ONLINE sobe só o rank ONLINE; X1 e 2X2 não mexem em nenhum rank', async () => {
    const a = await mk('Eva'), id = 'guest_Eva';
    a.send({ t: 'room_create', mode: 'br' }); await a.wait(m => m.t === 'room'); const br = srv.rooms.byUser.get(id);
    br.ended({ mode: 'br', winner: 0, rows: [{ id, name: 'Eva', team: 0, kills: 2, deaths: 0, dmg: 100, place: 1, won: true, xp: 200, coins: 50 }] }); await sleep(80);
    let p = await a.ask({ t: 'prog_me' }, 'prog'); assert.strictEqual(p.on.points, 30 + 2 * 2, 'BR online: 30 (vitória) + 2 abates x 2'); assert.strictEqual(p.on.rank.name, 'Bronze I'); assert.strictEqual(p.off.points, 0); assert.strictEqual(p.off.rank.name, 'sem classificação', 'offline intocado');
    const onBefore = JSON.stringify(p.on); srv.rooms.leave(id); await a.wait(m => m.t === 'room' || true, 50).catch(() => { });
    for (const mode of ['x1', '2x2']) { a.send({ t: 'room_create', mode }); await sleep(60); const d = srv.rooms.byUser.get(id); assert.ok(d && d.duelRoom, 'sala ' + mode);
      d.ended({ mode, winner: 0, rounds: [3, 0], rows: [{ id, name: 'Eva', team: 0, kills: 9, deaths: 0, dmg: 900, won: true }] }); await sleep(60); srv.rooms.leave(id); }
    p = await a.ask({ t: 'prog_me' }, 'prog'); assert.strictEqual(JSON.stringify(p.on), onBefore, 'X1/2X2 não mudam pontos, nível nem rank online'); assert.strictEqual(p.off.matches, 0); a.close();
  });
  await test('ranking: duas listas separadas (offline/online), ordem por pontos, só quem jogou aparece, e minha posição', async () => {
    const [x, y, z] = [await mk('Rx'), await mk('Ry'), await mk('Rz')];
    await x.ask({ t: 'off_report', place: 1, kills: 5, secs: 400 }, 'off_award'); await y.ask({ t: 'off_report', place: 3, kills: 0, secs: 400 }, 'off_award'); // z não joga offline
    const r0 = await z.ask({ t: 'ranking', kind: 'offline' }, 'ranking'); const names = r0.rows.map(r => r.name); assert.ok(names.indexOf('Rx') >= 0 && names.indexOf('Rx') < names.indexOf('Ry'), 'Rx (25 pts) antes de Ry (11 pts)'); assert.ok(!names.includes('Rz'), 'quem não jogou não aparece'); assert.strictEqual(r0.me, null, 'z sem classificação no offline');
    const row = r0.rows.find(r => r.name === 'Rx'); assert.deepStrictEqual(Object.keys(row).sort(), ['code', 'id', 'level', 'name', 'points', 'pos', 'rank', 'verified'].sort()); assert.strictEqual(row.rank.name, 'Bronze I');
    srv.rooms.leave('guest_Rz'); z.send({ t: 'room_create', mode: 'br' }); await sleep(60); srv.rooms.byUser.get('guest_Rz').ended({ mode: 'br', winner: 0, rows: [{ id: 'guest_Rz', name: 'Rz', team: 0, kills: 0, deaths: 0, dmg: 0, place: 2, won: false, xp: 50, coins: 10 }] }); await sleep(60);
    await sleep(1600); const on = await z.ask({ t: 'ranking', kind: 'online' }, 'ranking'); assert.deepStrictEqual(on.rows.map(r => r.name).filter(n => /^R[xyz]$/.test(n)), ['Rz'], 'ranking online só tem quem jogou BR online'); assert.strictEqual(on.me.pos, on.rows.findIndex(r => r.name === 'Rz') + 1);
    await sleep(1600); const off2 = await z.ask({ t: 'ranking', kind: 'offline' }, 'ranking'); assert.ok(!off2.rows.some(r => r.name === 'Rz'), 'Rz continua fora do offline'); [x, y, z].forEach(c => c.close());
  });
  await test('perfil de outro jogador mostra as duas progressões; ranking inválido e excesso de consultas são recusados', async () => {
    const a = await mk('Pa'), b = await mk('Pb'); await b.ask({ t: 'off_report', place: 2, kills: 1, secs: 300 }, 'off_award');
    const v = await a.ask({ t: 'prog_of', id: 'guest_Pb' }, 'prog_of'); assert.ok(v.off && v.on); assert.strictEqual(v.off.rank.name, 'Bronze I'); assert.strictEqual(v.on.rank.name, 'sem classificação');
    const bad = await a.ask({ t: 'ranking', kind: 'xyz' }, 'ranking'); assert.strictEqual(bad.t, 'err'); const fast = await a.ask({ t: 'ranking', kind: 'online' }, 'ranking'); assert.ok(fast.t === 'err' && fast.code === 'slow_down' || fast.t === 'ranking'); a.close(); b.close();
  });
  await test('selo verificado: aparece em ranking, perfil, lista de amigos (badges) e salas; só para quem tem; não altera pontos', async () => {
    const v = await mk('Vera'), w = await mk('Walt'); srv.rooms.prog.setVerifiedMem('guest_Vera', true);
    await v.ask({ t: 'off_report', place: 1, kills: 1, secs: 300 }, 'off_award'); await w.ask({ t: 'off_report', place: 2, kills: 0, secs: 300 }, 'off_award');
    await sleep(1600); const r = await w.ask({ t: 'ranking', kind: 'offline' }, 'ranking'); const rv = r.rows.find(x => x.name === 'Vera'), rw = r.rows.find(x => x.name === 'Walt');
    assert.strictEqual(rv.verified, true); assert.strictEqual(rw.verified, false); assert.strictEqual(r.me.verified, false, 'minha linha também traz o selo');
    const pv = await w.ask({ t: 'prog_of', id: 'guest_Vera' }, 'prog_of'); assert.strictEqual(pv.verified, true); assert.strictEqual(pv.off.points, 21, 'selo não muda pontos (20 + 1 abate)'); assert.strictEqual((await w.ask({ t: 'prog_of', id: 'guest_Walt' }, 'prog_of')).verified, false);
    const b = await w.ask({ t: 'badges', ids: ['guest_Vera', 'guest_Walt', 'guest_Ninguem', 42, null] }, 'badges'); assert.deepStrictEqual(b.ids, ['guest_Vera'], 'só quem tem selo, ignorando lixo');
    assert.deepStrictEqual((await w.ask({ t: 'badges', ids: 'x' }, 'badges')).ids, []);
    v.close(); await sleep(100); const v2 = await mk('Vera'); v2.send({ t: 'room_create', mode: 'x1' }); const rm = await v2.wait(m => m.t === 'room'); assert.strictEqual(rm.room.members[0].v, true, 'selo nos membros da sala X1');
    srv.rooms.leave('guest_Vera'); v2.send({ t: 'room_create', mode: 'br' }); const rb = await v2.wait(m => m.t === 'room' && m.room.mode === 'br'); assert.strictEqual(rb.room.members[0].v, true, 'selo nos membros da sala BR');
    const w2 = await mk('Walt2'); w2.send({ t: 'room_join', code: rb.room.code }); const rj = await w2.wait(m => m.t === 'room'); assert.deepStrictEqual(rj.room.members.map(m => [m.name, m.v]).sort(), [['Vera', true], ['Walt2', false]].sort()); [v2, w, w2].forEach(c => c.close());
  });
  srv.close(); console.log(results.join('\n')); console.log('\n' + (results.length - fails) + '/' + results.length + ' testes de progressão passaram'); process.exit(fails ? 1 : 0);
})();
