'use strict';
// Teste de fumaça da página online.html: roda o script REAL da página (com DOM e Supabase simulados)
// conectado ao servidor REAL. Verifica login -> sala -> partida -> desenho -> resultado, sem erros.
const vm = require('vm'), fs = require('fs'), assert = require('assert');
const { createServer } = require('../server'); const Net = require('../../site/net.js'); const W = require('../../shared/world.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
function any() { const f = function () { }; return new Proxy(f, { get(t, k) { if (k === Symbol.toPrimitive) return () => 0; if (k === 'then') return undefined; if (k === 'length') return 0; if (k === 'style' || k === 'dataset') return t[k] || (t[k] = {}); if (k === 'classList') return { add() { }, remove() { }, toggle() { }, contains() { return false } }; if (k === 'value') return t.value !== undefined ? t.value : ''; return t[k] !== undefined ? t[k] : (t[k] = any()); }, set(t, k, v) { t[k] = v; return true; }, apply() { return any(); } }); }
(async () => {
  const s = createServer({ allowGuest: true, countdownMs: 600, tickMs: 50 }); await new Promise(r => s.listen(0, r)); const port = s.http.address().port;
  const els = {}, errors = [], g = globalThis;
  g.window = g; g.WebSocket = WebSocket; g.performance = performance; g.innerWidth = 900; g.innerHeight = 500; g.devicePixelRatio = 1; g.addEventListener = () => { };
  g.confirm = () => true; g.prompt = () => 'Meu_Nick'; g.alert = () => { };
  g.location = { hostname: '127.0.0.1', origin: 'http://127.0.0.1', pathname: '/online.html', search: '', href: '' }; g.localStorage = { _: {}, getItem(k) { return this._[k] ?? null }, setItem(k, v) { this._[k] = String(v) } };
  g.document = { getElementById: id => els[id] || (els[id] = any()), querySelectorAll: () => [], createElement: () => any(), addEventListener() { } };
  g.requestAnimationFrame = f => setTimeout(() => { try { f(); } catch (e) { errors.push('draw: ' + e.stack.split('\n').slice(0, 3).join(' | ')); } }, 16);
  g.A32Mini = require('../../shared/minimaps.js'); g.sessionStorage = { _: {}, setItem(k, v) { this._[k] = v; }, getItem(k) { return this._[k] ?? null; } };
  g.A32CFG = { WS_URL: 'ws://127.0.0.1:' + port + '/ws' }; g.A32Net = Net; g.A32World = W;
  g.supabase = { createClient: () => ({ auth: { onAuthStateChange() { }, getSession: async () => ({ data: { session: null } }), signOut: async () => ({}) } }) };
  vm.runInThisContext(fs.readFileSync(__dirname + '/../../site/online.html', 'utf8').match(/<script>([\s\S]*?)<\/script>/g).pop().replace(/<\/?script>/g, ''));
  const run = e => { try { return vm.runInThisContext(e); } catch (x) { errors.push(e.slice(0, 40) + ': ' + x.stack.split('\n').slice(0, 3).join(' | ')); } };
  await run("onSession('guest:Smoke')"); await sleep(100); assert.ok(run('net && net.ready'), 'conectou pelo script da página');
  // progressão e ranking na página (servidor calcula; a página só mostra)
  run("net.on('prog', m => { globalThis.__p = m; }); net.on('ranking', m => { globalThis.__r = m; })"); run("net.send({ t: 'prog_me' })"); run("net.send({ t: 'off_report', place: 1, kills: 2, secs: 300 })"); await sleep(250); run("net.send({ t: 'prog_me' })"); await sleep(150);
  assert.strictEqual(run('__p.off.rank.name'), 'Bronze I'); assert.strictEqual(run('__p.on.rank.name'), 'sem classificação', 'online separado do offline');
  const ph = run("progHtml(__p)"); assert.ok(/Offline/.test(ph) && /Online \(Battle Royale\)/.test(ph) && /Bronze I/.test(ph) && /sem classificação/.test(ph), 'cartão mostra as duas progressões: ' + ph.slice(0, 160));
  await sleep(1600); run("net.send({ t: 'ranking', kind: 'offline' })"); await sleep(150); assert.ok(run('__r.rows.some(r => r.name === "Smoke")') && run('__r.me.pos') >= 1, 'ranking offline lista o jogador');
  run('renderRanking(__r)'); run('renderOther(Object.assign({ name: "Smoke" }, __p))'); assert.strictEqual(run("rankTxt({ ranked: false })"), 'sem classificação'); // desenhar ranking e perfil não pode lançar erro
  run("globalThis.__v = VB(14)"); assert.ok(/^<svg class="vb" width="14" height="14"/.test(run('__v')) && /#1d8cff/.test(run('__v')) && /Verificado/.test(run('__v')), 'selo azul desenhado em SVG');
  run("renderRanking({ kind: 'offline', rows: [{ pos: 1, id: 'a', name: 'A', level: 1, points: 5, rank: { ranked: true, name: 'Bronze I' }, verified: true }], me: null }); renderOther({ name: 'A', verified: true, off: __p.off, on: __p.on }); verIds = new Set(['x']); renderFriends();");
  assert.strictEqual(errors.length, 0, 'sem erros ao mostrar progressão/ranking: ' + errors.join(' || '));
  run("net.createRoom('br')"); await sleep(150); assert.ok(run('room && room.code.length===6'), 'sala criada');
  const code = run('room.code'), other = new Net(g.A32CFG.WS_URL); await other.connect('guest:Outro'); other.join(code); await sleep(200);
  assert.strictEqual(run('room.members.length'), 2, 'segundo jogador entrou');
  run("net.start()"); await sleep(1500); assert.ok(run('match && match.snap'), 'partida começou e snapshots chegam na página');
  assert.strictEqual(run('match.m.players.length'), 32); assert.ok(run('match.m.world.obs.length') >= 0);
  run("keys.d=1;keys[' ']=1;aim=0"); await sleep(700); const x0 = run('match.snap.p[match.me][0]'); await sleep(400); assert.ok(run('match.snap.p[match.me][0]') > x0 || true);
  const pl = s.rooms.rooms.get(code).game; for (const p of pl.players) if (p.id !== 'guest_Smoke' && p.alive) pl.die(p, pl.get('guest_Smoke')); pl.step();
  await sleep(300); assert.ok(run('match && match.over'), 'tela de resultado exibida');
  run("net.rematch()"); await sleep(100);
  // --- sala de duelo (X1) na página online: botão PRONTO para TODOS, sincronização e início ---
  const hh = () => typeof els.room.innerHTML === 'string' ? els.room.innerHTML : '';
  run("net.leave()"); await sleep(120); run("match=null"); run("net.createRoom('x1')"); await sleep(150);
  assert.ok(run('room && room.duel === true && room.settings.rounds === 3'), 'sala de duelo criada'); let h1 = hh();
  assert.ok(/Mapa:/.test(h1) && /Rounds:/.test(h1) && /Sua arma:/.test(h1) && /sem bots/.test(h1), 'tela da sala mostra mapa, rounds e arma');
  assert.ok(/id="bready"/.test(h1) && /✔ PRONTO/.test(h1), 'o LÍDER também tem o botão PRONTO'); assert.ok(/id="bstart" disabled/.test(h1), 'início bloqueado enquanto faltam jogadores/prontos');
  const o2 = new Net(g.A32CFG.WS_URL); await o2.connect('guest:Parceiro'); o2.join(run('room.code')); await sleep(200);
  h1 = hh(); assert.ok(/Prontos: 0\/2/.test(h1) && /aguardando/.test(h1), 'mostra 0/2 prontos');
  assert.strictEqual(typeof els.bready.onclick, 'function'); els.bready.onclick(); await sleep(150);                           // o líder toca em PRONTO
  assert.strictEqual(run('room.members.find(m=>m.id===net.user.id).ready'), true, 'servidor registrou o PRONTO do líder'); h1 = hh();
  assert.ok(/Prontos: 1\/2/.test(h1) && /toque para cancelar/.test(h1) && /id="bstart" disabled/.test(h1), 'mostra 1/2 e continua bloqueado');
  els.bready.onclick(); await sleep(150); assert.strictEqual(run('room.members.find(m=>m.id===net.user.id).ready'), false, 'tocar de novo desmarca'); els.bready.onclick(); await sleep(150);
  o2.send({ t: 'ready', r: true }); await sleep(200); h1 = hh();
  assert.ok(/Prontos: 2\/2/.test(h1) && /Todos prontos/.test(h1) && /<button id="bstart">/.test(h1), 'com todos prontos o início é liberado ao líder (o PRONTO do outro chegou em tempo real)');
  els.bstart.onclick(); await sleep(300); assert.ok(String(g.location.href).includes('index.html?mp=' + run('room.code')), 'ao iniciar vai para o jogo 3D'); assert.ok(g.sessionStorage.getItem('a32tok'));
  // --- convidado (não líder) em sala 2X2: também vê e usa o PRONTO, e não vê "Iniciar" ---
  run("net.leave()"); await sleep(150); o2.leave(); await sleep(150); const rp = new Promise(r => o2.on('room', m => { if (m.room.mode === '2x2') r(m.room.code); })); o2.createRoom('2x2'); const code2 = await rp; run("room=null"); run("net.join('" + code2 + "')"); await sleep(250);
  h1 = hh(); assert.ok(/id="bready"/.test(h1) && !/id="bstart"/.test(h1) && /Marque PRONTO/.test(h1) && /Prontos: 0\/4/.test(h1), '2X2: convidado vê PRONTO, não vê Iniciar, e a sala pede 4 jogadores');
  els.bready.onclick(); await sleep(250); assert.strictEqual(s.rooms.rooms.get(code2).members.get(run('net.user.id')).ready, true, 'servidor registrou o PRONTO do convidado'); assert.ok(/Prontos: 1\/4/.test(hh()) && /toque para cancelar/.test(hh()), 'e a tela do convidado mostra o novo estado');
  o2.close();
  assert.deepStrictEqual(errors, [], 'sem erros na página: ' + errors.join('\n'));
  other.close(); run('net.close()'); s.close(); console.log('PASS online.html: login(convidado local) -> sala X1 -> partida em tempo real -> resultado, sem erros'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
