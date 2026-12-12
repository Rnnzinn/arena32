'use strict';
// Fluxo da sala depois da partida: voltar à sala, escolher mapa/rounds/arma, revanche e iniciar de novo.
const assert = require('assert'), { createServer } = require('../server'); const Net = require('../../site/net.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = createServer({ allowGuest: true, tickMs: 20, loadMs: 8000, graceMs: 2000 }); await new Promise(r => srv.listen(0, r)); const url = 'ws://127.0.0.1:' + srv.http.address().port + '/ws';
  const A = new Net(url), B = new Net(url); await A.connect('guest:Fa'); await B.connect('guest:Fb');
  const waitFor = (n, t, f = () => true, ms = 6000) => new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('timeout ' + t)), ms); n.on(t, m => { if (f(m)) { clearTimeout(to); res(m); } }); });
  const r0 = waitFor(A, 'room'); A.createRoom('x1'); const code = (await r0).room.code; B.join(code); await waitFor(A, 'room', m => m.room.members.length === 2);
  const room = () => srv.rooms.rooms.get(code);
  const play = async () => { // ambos prontos -> líder inicia -> carregam -> partida roda
    A.send({ t: 'ready', r: true }); B.send({ t: 'ready', r: true }); await sleep(80); const g = waitFor(A, 'goto'); A.start(); await g; const d = waitFor(A, 'dstart'); A.send({ t: 'loaded', cfg: {} }); B.send({ t: 'loaded', cfg: {} }); await d; await sleep(60); };
  const finish = async () => { const e = waitFor(A, 'end'); room().duel.finish(0); await e; await sleep(60); };
  let fails = 0; const t = async (n, f) => { try { await f(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + '\n  ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n  ')); } };
  await play(); await finish();
  await t('depois da partida a sala fica "encerrada" e dá para trocar mapa e rounds ali mesmo (tela final do 3D)', async () => { assert.strictEqual(room().status, 'ended'); A.send({ t: 'settings', map: 2, rounds: 5 }); await sleep(80); assert.deepStrictEqual(JSON.parse(JSON.stringify(room().settings)), { map: 2, rounds: 5 }); });
  await t('"Voltar à sala" (to_lobby) reabre a sala para todos; repetir (o outro jogador também volta) não atrapalha', async () => {
    A.send({ t: 'to_lobby' }); B.send({ t: 'to_lobby' }); await sleep(120); assert.strictEqual(room().status, 'lobby'); assert.ok([...room().members.values()].every(m => !m.ready), 'prontos zerados'); assert.strictEqual(room().votes.size, 0);
    A.send({ t: 'rematch' }); await sleep(250); assert.strictEqual(room().status, 'lobby', 'revanche fora do estado "encerrada" é ignorada'); });
  await t('na sala reaberta: mudar arma e mapa funciona e uma nova partida começa normalmente', async () => {
    A.send({ t: 'settings', map: 3, rounds: 1 }); A.send({ t: 'weapon', w: 4 }); B.send({ t: 'weapon', w: 1 }); await sleep(100); assert.strictEqual(room().settings.map, 3); assert.strictEqual(room().members.get('guest_Fb').weapon, 1);
    await play(); assert.strictEqual(room().status, 'playing'); await finish(); });
  await t('revanche: os dois votam e a partida recomeça com os mesmos jogadores, sem sair da sala', async () => {
    const d = waitFor(A, 'dstart', () => true, 6000); A.send({ t: 'rematch' }); B.send({ t: 'rematch' }); const m = await d; assert.deepStrictEqual(m.players.map(p => p.id).sort(), ['guest_Fa', 'guest_Fb']); await sleep(80); await finish(); });
  await t('com a sala encerrada, o líder também pode iniciar uma partida nova direto (sem passar pelo "Reabrir sala")', async () => {
    assert.strictEqual(room().status, 'ended'); A.send({ t: 'settings', map: 1, rounds: 2 }); await sleep(60); A.send({ t: 'ready', r: true }); B.send({ t: 'ready', r: true }); await sleep(80);
    const g = waitFor(A, 'goto'); A.start(); await g; assert.strictEqual(room().status, 'loading'); assert.strictEqual(room().settings.map, 1); });
  A.close(); B.close(); srv.close(); console.log(fails ? '\n' + fails + ' falhas' : '\n5/5 testes do fluxo da sala passaram'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
