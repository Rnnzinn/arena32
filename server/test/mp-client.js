'use strict';
// Roda o JOGO ORIGINAL (index.html) + mp.js, com DOM e gráficos simulados, conectado ao servidor REAL.
// Cobre: reconexão vinda da página online, arena, personagens, preparação, movimento, tiro, dano, espectador, fim, MVP e revanche.
const vm = require('vm'), fs = require('fs'), assert = require('assert');
const { createServer } = require('../server'); const Net = require('../../site/net.js'); const Mini = require('../../shared/minimaps.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
function any() { const f = function () { }; return new Proxy(f, { get(t, k) { if (k === Symbol.toPrimitive) return () => 0; if (k === 'then') return undefined; if (k === 'length') return 0; if (k === 'children') return [any()]; if (k === 'x' || k === 'y' || k === 'z') return 0; if (k === 'visible') return true; if (k === 'material') return t.__m || (t.__m = any()); return t[k] || (t[k] = any()); }, set(t, k, v) { t[k] = v; return true; }, apply() { return any(); }, construct() { return any(); } }); }
class NodeM { } Object.defineProperty(NodeM.prototype, 'textContent', { get() { return this._tc || ''; }, set(v) { this._tc = v; }, configurable: true });
class ElementM extends NodeM { } Object.defineProperty(ElementM.prototype, 'innerHTML', { get() { return this._ih || ''; }, set(v) { this._ih = v; }, configurable: true });
(async () => {
  const srv = createServer({ allowGuest: true, tickMs: 20, loadMs: 8000, graceMs: 2000 }); await new Promise(r => srv.listen(0, r)); const port = srv.http.address().port, url = 'ws://127.0.0.1:' + port + '/ws';
  // --- lobby (como se estivesse na página online.html): A e B montam a sala X1 ---
  const A = new Net(url), B = new Net(url); await A.connect('guest:Mpa'); await B.connect('guest:Mpb');
  const waitFor = (n, t, f = () => true, ms = 6000) => new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('timeout ' + t)), ms); n.on(t, m => { if (f(m)) { clearTimeout(to); res(m); } }); });
  const r0 = waitFor(A, 'room'); A.createRoom('x1'); const code = (await r0).room.code; B.join(code); await waitFor(A, 'room', m => m.room.members.length === 2);
  A.send({ t: 'settings', map: 3, rounds: 3 }); await sleep(60); A.send({ t: 'weapon', w: 2 }); B.send({ t: 'weapon', w: 4 }); await sleep(60); B.send({ t: 'ready', r: true }); A.send({ t: 'ready', r: true }); await sleep(60);
  const gotoA = waitFor(A, 'goto'); A.start(); await gotoA;
  // --- "navegar" para index.html?mp=CODE: A vira o jogo 3D (a conexão da página online cai e o jogo reentra na sala) ---
  const errors = [], EL = {}, WR = { n: 0 }, g = globalThis;
  const el = id => EL[id] || (EL[id] = Object.assign(new ElementM(), { id, style: new Proxy({}, { set(t, k, v) { t[k] = v; return true; } }), classList: { add() { }, remove() { }, toggle() { }, contains() { return false; } }, children: [], dataset: {}, appendChild() { }, remove() { }, setAttribute() { }, getContext() { return any(); }, toDataURL() { return 'data:x'; }, getBoundingClientRect() { return { left: 0, top: 0, width: 50, height: 50 }; }, closest() { return null; }, addEventListener() { }, click() { if (this.onclick) this.onclick(); }, value: '' }));
  g.window = g; g.Node = NodeM; g.Element = ElementM; g.innerWidth = 900; g.innerHeight = 420; g.devicePixelRatio = 1; g.performance = performance; g.addEventListener = () => { }; g.matchMedia = () => ({ matches: false }); Object.defineProperty(g, 'navigator', { value: { userAgent: 'x' }, configurable: true, writable: true });
  g.localStorage = { _: {}, getItem(k) { return this._[k] ?? null; }, setItem(k, v) { this._[k] = String(v); }, removeItem(k) { delete this._[k]; }, key() { return null; }, length: 0 }; g.sessionStorage = { getItem: k => k === 'a32tok' ? 'guest:Mpa' : null };
  g.location = { search: '?mp=' + code, href: '', hostname: '127.0.0.1', origin: 'http://127.0.0.1', pathname: '/index.html' };
  g.document = { getElementById: el, createElement: () => el('_e' + Math.random()), addEventListener() { }, body: { dataset: {}, classList: { toggle() { }, add() { }, remove() { } }, appendChild() { } }, head: { appendChild() { } }, documentElement: { requestFullscreen() { } }, pointerLockElement: null };
  g.THREE = new Proxy({}, { get(t, k) { if (k === 'RepeatWrapping') return 1000; if (k === 'PI') return Math.PI; return function () { return any(); }; } });
  g.A32CFG = { WS_URL: url }; g.A32Net = Net; g.A32Mini = Mini; g.A32Netcode = require('../../site/netcode.js'); g.A32BR = require('../../site/brmap.js'); g.A32_MAPSEED = 424242; g.AudioContext = undefined; g.webkitAudioContext = undefined; g.speechSynthesis = undefined;
  let raf = null; g.requestAnimationFrame = f => { raf = f; }; const sI = g.setInterval;
  const html = fs.readFileSync(__dirname + '/../../site/index.html', 'utf8'), scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  vm.runInThisContext(scripts[scripts.length - 1]);                      // o jogo original, sem alterações
  vm.runInThisContext(fs.readFileSync(__dirname + '/../../site/mp.js', 'utf8')); // + multiplayer
  const run = e => { try { return vm.runInThisContext(e); } catch (x) { errors.push(e.slice(0, 50) + ': ' + x.stack.split('\n').slice(0, 3).join(' | ')); } };

  { // o jogo OFFLINE (index.html real) construiu o mapa a partir do layout compartilhado: mesma semente => mesmos colisores, casas, itens e carros
    const ML = g.A32BR.build(424242); const got = run('({ seed: A32_MAP.seed, W: W.length, OB: OB.length, HSE: HSE.length, LT: LT.length, CARS: CARS.length })');
    assert.deepStrictEqual({ ...got }, { seed: 424242, W: ML.W.length + ML.ice.length, OB: ML.OB.length, HSE: ML.houses.length, LT: ML.loot.length, CARS: ML.cars.length }, 'o jogo construiu o mapa do layout');
    assert.strictEqual(run('JSON.stringify(A32_MAP.layout)'), JSON.stringify(ML), 'layout do jogo = layout do servidor para a mesma semente');
    assert.ok(run('W.slice(A32_MAP.layout.W.length).every((w, i) => w.x === A32_MAP.layout.ice[i].x && w.z === A32_MAP.layout.ice[i].z && w.a === A32_MAP.layout.ice[i].a && w.hp === 220 && w.hw === 2.5)'), 'paredes de gelo iniciais iguais');
    assert.ok(run('W.slice(0, A32_MAP.layout.W.length).every((w, i) => w.x === A32_MAP.layout.W[i].x && w.z === A32_MAP.layout.W[i].z && w.a === A32_MAP.layout.W[i].a && w.hw === A32_MAP.layout.W[i].hw && w.ht === A32_MAP.layout.W[i].ht && w.hh === A32_MAP.layout.W[i].hh)'), 'paredes iguais');
    assert.ok(run('OB.every((o, i) => o.x === A32_MAP.layout.OB[i].x && o.z === A32_MAP.layout.OB[i].z && o.r === A32_MAP.layout.OB[i].r && !!o.nc === !!A32_MAP.layout.OB[i].nc)'), 'círculos de colisão iguais');
    assert.ok(run('HSE.every((h, i) => h.x === A32_MAP.layout.houses[i].x && h.z === A32_MAP.layout.houses[i].z && h.s === A32_MAP.layout.houses[i].s && h.th === A32_MAP.layout.houses[i].th)'), 'casas iguais (e na mesma ordem)');
    assert.ok(run('LT.every((l, i) => l.x === A32_MAP.layout.loot[i].x && l.z === A32_MAP.layout.loot[i].z && l.ty === A32_MAP.layout.loot[i].ty && l.lv === A32_MAP.layout.loot[i].lv && l.r === A32_MAP.layout.loot[i].r && (A32_MAP.layout.loot[i].h < 0 ? !l.h : l.h === HSE[A32_MAP.layout.loot[i].h]))'), 'itens iguais, com o vínculo à casa certa');
  }  let tt = 0; const frames = n => { for (let i = 0; i < n; i++) { tt += 16; const cb = raf; raf = null; if (!cb) return; try { cb(tt); } catch (e) { errors.push('quadro: ' + e.stack.split('\n').slice(0, 3).join(' | ')); return; } } };
  assert.ok(run('MP.active'), 'modo multiplayer ativo com ?mp=CODE'); frames(3);
  await sleep(500); B.send({ t: 'loaded', cfg: { s: 0x00ff00, h: 2 } });         // B termina de carregar (A carrega sozinho via mp.js)
  const dstartB = await waitFor(B, 'dstart', () => true, 9000); await sleep(150); frames(5);
  run('globalThis.__sc = []; { const o = scopeUI; scopeUI = function (on) { __sc.push(on); return o(on); }; }');
  const T = () => run('MP._t()'); let t = T(); assert.ok(t.S && t.snap, 'partida e snapshots recebidos'); assert.strictEqual(t.S.map, 3); assert.strictEqual(t.S.rounds, 3); assert.deepStrictEqual(t.S.players.map(p => p.w), [2, 4], 'armas individuais'); assert.ok(t.S.players[1].cfg.s === 0x00ff00, 'aparência do outro jogador chegou');
  assert.strictEqual(t.ents.length, 2); assert.ok(run('ph') === 'mp', 'fase mp'); assert.strictEqual(t.snap.st, 'prep');
  // preparação: nada se move
  const duel = srv.rooms.rooms.get(code).duel, pa = duel.get('guest_Mpa'), pb = duel.get('guest_Mpb'); const x0 = pa.x; run('jy=1'); frames(10); await sleep(150); assert.strictEqual(pa.x, x0, 'servidor não deixa andar na contagem'); run('jy=0');
  // aguarda o fim da contagem (5 s do servidor)
  for (let i = 0; i < 80 && T().snap.st !== 'fight'; i++) { await sleep(100); frames(2); } assert.strictEqual(T().snap.st, 'fight', 'contagem terminou e a luta começou');
  duel.map.obs = []; pa.x = 0; pa.z = 0; pb.x = 12; pb.z = .7; pb.yaw = Math.PI / 2; B.send({ t: 'in', mx: 0, mz: 0, yaw: Math.PI / 2, pitch: 0, fire: false }); await sleep(120); frames(5);
  run('yaw=-Math.PI/2;pitch=0;jy=1;jx=0'); const px0 = T().L.x; for (let i = 0; i < 12; i++) { await sleep(60); frames(4); } run('jy=0'); assert.ok(pa.x > px0 + 1.5, 'servidor moveu A pela intenção enviada pelo jogo: ' + pa.x.toFixed(2)); assert.ok(T().L.x > px0 + 1.5, 'previsão local acompanhou');
  // atirar: botão de tiro do jogo original
  pa.x = 0; pa.z = 0; pa.yaw = -Math.PI / 2; pb.x = 14; pb.z = .7; pb.vs = 0; pb.hm = 0; await sleep(100); frames(3); const hp0 = pb.hp; run('fire=true'); for (let i = 0; i < 2; i++) { await sleep(60); frames(3); } run('fire=false'); // (o servidor roda 2,5x mais rápido que o relógio nos testes)
  assert.ok(pb.hp < hp0, 'tiro do cliente chegou ao servidor e causou dano: ' + pb.hp); assert.ok(pa.st.shots > 0 && T().L.mag < 25, 'munição do HUD vem do servidor'); assert.ok(run('FX.length') >= 0);
  // pular / agachar / mirar / granada / parede de gelo pelos botões do HUD original
  frames(2); const jc0 = T().L.jc; EL.bj.click(); EL.bc.click(); EL.ba.click(); EL.bg.click(); EL.bw.click(); EL.br.click(); for (let i = 0; i < 6; i++) { await sleep(60); frames(4); } // o cliente envia no ritmo de 50 ms de TEMPO REAL: precisa de quadros suficientes
  assert.ok(T().L.jc > jc0 && T().L.gc === 1 && T().L.ic === 1, 'botões enviam ações: ' + JSON.stringify({ jc0, jc: T().L.jc, gc: T().L.gc, ic: T().L.ic, st: T().snap.st, alive: T().L.alive, gr: T().L.gr, ice: T().L.ice, ph: run('ph'), errs: errors.slice(0, 2) })); assert.strictEqual(pa.grn, 2, 'servidor gastou 1 granada (3 -> 2)'); assert.strictEqual(pa.ice, 4, 'servidor gastou 1 parede de gelo (5 -> 4)'); assert.strictEqual(duel.walls.length, 1); await sleep(150); frames(3); assert.ok(T().walls.size === 1, 'parede de gelo aparece no cliente');
  // kit médico pelo botão do HUD: só cura no servidor depois de 2,5 s; atirar interrompe e não gasta o kit
  pa.hp = 60; await sleep(120); frames(4); assert.strictEqual(T().L.kits, 2, 'HUD mostra 2 kits vindos do servidor'); EL.bkit.click(); for (let i = 0; i < 6; i++) { await sleep(60); frames(4); }
  assert.ok(pa.heal > 0 && pa.kits === 2, 'servidor começou o kit pelo botão (kits=' + pa.kits + ', heal=' + pa.heal + ')'); assert.ok(T().L.heal > 0, 'cliente mostra a barra de uso do kit');
  run('fire=true'); for (let i = 0; i < 4; i++) { await sleep(60); frames(4); } run('fire=false'); assert.strictEqual(pa.heal, 0, 'atirar interrompeu o kit'); assert.strictEqual(pa.kits, 2, 'kit não foi gasto'); assert.ok(pa.hp <= 60, 'sem cura');
  run('K[KB.kit]=true'); run('K[KB.kit]=false'); // (a tecla é tratada no evento de teclado do navegador; aqui só garantimos que existe o atalho configurável)
  assert.ok(run('typeof KB.kit') === 'string' && run('KA.some(a=>a[0]==="kit")'), 'atalho do kit existe e é configurável');
  pa.hp = 100;
  const semNomes = (quando) => { const txt = Object.values(EL).map(x => (x._ih || '') + ' ' + (x._tc || '')).join(' | '); assert.ok(!/Mpa|Mpb/.test(txt), 'nenhum nome real na tela ' + quando + ': ' + (txt.match(/.{0,30}(Mpa|Mpb).{0,30}/) || [''])[0]); const nm = T().ents.map(en => en.e.nm); assert.ok(nm.every(n => /^(Você|Aliado|Inimigo)/.test(n)), 'rótulos genéricos ' + quando + ': ' + nm.join(',')); if (!semNomes.src) semNomes.src = fs.readFileSync(__dirname + '/../../site/mp.js', 'utf8'); assert.ok(/e\.pc\.visible = false; e\.sp\.visible = false/.test(semNomes.src) && /e\.pc\.visible = false; anim\(e, dt\)/.test(semNomes.src), 'etiqueta de nome sobre a cabeça desligada na criação e a cada quadro ' + quando); };
  semNomes('durante a luta');
  // A é eliminado -> modo espectador acompanha o outro jogador, sem interferir
  duel.damage(pa, pb, 999, false); await sleep(200); frames(4); t = T(); assert.strictEqual(t.L.alive, 0); assert.strictEqual(t.spec, 1, 'assistindo o jogador vivo'); const gren0 = duel.gr.length; run('fire=true;jy=1'); frames(5); await sleep(120); run('fire=false;jy=0'); assert.ok(!duel.ev.some(e => e.k === 's' && e.i === 'guest_Mpa'), 'espectador não atira');
  semNomes('após eliminação (espectador e mural de abates)');
  { const sc = run('__sc'); assert.ok(sc.includes(true), 'mira nova abriu quando o jogador mirou (botão do HUD)'); assert.strictEqual(sc[sc.length - 1], false, 'mira nova fechou ao ser eliminado (espectador não tem mira)'); }
  // fim do round -> próximo round (preparação de novo, posições iniciais)
  for (let i = 0; i < 90 && T().snap.rd < 2; i++) { await sleep(80); frames(2); } assert.strictEqual(T().snap.rd, 2, 'round 2'); assert.strictEqual(T().snap.rs[1] + T().snap.rs[0], 1, 'placar de rounds'); assert.strictEqual(T().L.alive, 1, 'voltou a jogar no novo round');
  // fim da partida: tela de vitória com placar, estatísticas e MVP reais
  { const g = globalThis; g.__exited = 0; g.document.pointerLockElement = T().cv; g.document.exitPointerLock = () => { g.__exited++; g.document.pointerLockElement = null; }; }
  duel.finish(1); await sleep(200); frames(3); const vic = T().VIC._ih || ''; assert.ok(T().ended && /MVP/.test(vic) && /Revanche/.test(vic) && /Placar de rounds/.test(vic) && /Precisão/.test(vic), 'tela de vitória completa'); assert.strictEqual(T().ended.mvp, 'guest_Mpb'); assert.ok(/Voltar à sala/.test(vic));
  assert.ok(globalThis.__exited >= 1, 'no PC o cursor preso é solto ao mostrar a tela final (senão não dá para clicar em Revanche/Voltar)');
  // revanche com os mesmos participantes
  EL.mprm.click(); B.send({ t: 'rematch' }); const again = await waitFor(B, 'dstart', () => true, 6000); assert.deepStrictEqual(again.players.map(p => p.id), dstartB.players.map(p => p.id)); await sleep(150); frames(3); assert.strictEqual(T().snap.st, 'prep');
  // "Voltar à sala": reabre a sala para todos no servidor e só então abre a página online na sala certa
  { const rm = srv.rooms.rooms.get(code); const e1 = waitFor(B, 'end'); rm.duel.finish(0); await e1; await sleep(150); frames(3); assert.strictEqual(rm.status, 'ended');
    EL.mpback.click(); await sleep(500); assert.strictEqual(rm.status, 'lobby', 'o botão reabriu a sala no servidor'); assert.ok(/^online\.html\?room=/.test(globalThis.location.href) && globalThis.location.href.endsWith(code), 'abre a página online na sala: ' + globalThis.location.href); }
  assert.deepStrictEqual(errors, [], 'sem erros no jogo: ' + errors.join('\n'));
  A.close(); B.close(); srv.close(); console.log('PASS jogo 3D multiplayer: reconexão, arena, preparação, movimento, tiro, dano, botões do HUD, espectador, rounds, vitória/MVP e revanche (gráficos simulados)'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
