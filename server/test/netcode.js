'use strict';
// Etapa 1: o jogador local anda de forma fluida e sem "puxões"; os outros ficam sincronizados. Simula atraso e jitter de rede de verdade.
const assert = require('assert'); const M = require('../../shared/minimaps'); const NC = require('../../shared/netcode'); const { Duel } = require('../lib/duel');
const results = []; let fails = 0; const test = (n, f) => { try { f(); results.push('PASS ' + n); } catch (e) { fails++; results.push('FAIL ' + n + '\n     ' + String(e.stack).split('\n').slice(0, 3).join('\n     ')); } };
function rngf(seed) { return M.rng(seed); }
// roteiro de intenções do jogador (anda reto, zigue-zague, pula, agacha, mira, para)
function script(i) { const t = i * .05; return { mx: t < 2 ? 1 : t < 4 ? Math.sin(t * 3) : t < 5 ? 0 : -.7, mz: t < 2 ? 0 : t < 4 ? Math.cos(t * 3) : t < 5 ? 0 : .7, yaw: t < 3 ? -Math.PI / 2 : 0, pitch: 0, fire: 0, cr: t > 5.5 && t < 6.5 ? 1 : 0, ad: t > 3 && t < 3.5 ? 1 : 0, run: t > 6.5 ? 1 : 0, jc: (t > 1 ? 1 : 0) + (t > 4.2 ? 1 : 0), rc: 0, gc: 0, ic: 0, kc: 0 }; }
// simulação completa: latência de ida e volta com jitter; "mode" = 'novo' (reconciliação por ack) ou 'antigo' (puxar 25% para o snapshot recebido)
function sim(mode, up, down, jit, seed, steps = 160) {
  const r = rngf(seed), d = new Duel('x1', [{ id: 'a', name: 'A', team: 0, weapon: 2 }, { id: 'b', name: 'B', team: 1, weapon: 2 }], { map: 1, rounds: 3 });
  for (let i = 0; i < 200 && d.state !== 'fight'; i++) d.step(); d.map.obs = M.MAPS[1].obs.filter(o => Math.abs(o.z) > 14); const pa = d.get('a'); pa.x = -10; pa.z = 0;
  const ctx = () => ({ obs: d.map.obs, hx: d.map.hx, hz: d.map.hz, walls: [] }), pr = new NC.Predictor(M), st0 = { x: pa.x, z: pa.z, y: 0, vy: 0, cr: 0, ad: 0, run: 0, jseen: 0 }; pr.reset(st0);
  const sL = Object.assign({}, st0), up_ = [], down_ = []; let lastUp = 0, lastDown = 0, corr = [], maxJump = 0, lastView = null, distLocal = 0, serverPath = 0, px = pa.x, pz = pa.z;
  for (let i = 0; i < steps + 40; i++) {
    const tNow = i * 50;
    if (i < steps) { const inp = script(i); let m; if (mode === 'novo') m = pr.step(inp, ctx()); else { m = Object.assign({}, inp, { seq: i + 1 }); M.stepPlayer(sL, m, ctx()); }
      lastUp = Math.max(lastUp, tNow + up + r() * jit); up_.push({ at: lastUp, m }); }                         // em ordem, como TCP
    while (up_.length && up_[0].at <= tNow) d.input('a', up_.shift().m);
    d.step(); serverPath += Math.hypot(pa.x - px, pa.z - pz); px = pa.x; pz = pa.z;
    lastDown = Math.max(lastDown, tNow + down + r() * jit); down_.push({ at: lastDown, s: { x: pa.x, z: pa.z, y: pa.y, vy: pa.vy, cr: pa.cr, ad: pa.ad, run: pa.run, jseen: pa.jseen, ack: pa.ack } });
    while (down_.length && down_[0].at <= tNow) { const s = down_.shift().s;
      if (mode === 'novo') corr.push(pr.reconcile(s, ctx()));
      else { const dd = Math.hypot(sL.x - s.x, sL.z - s.z); if (dd > 1.6) { sL.x = s.x; sL.z = s.z; corr.push(dd); } else { const cx = (s.x - sL.x) * .25, cz = (s.z - sL.z) * .25; sL.x += cx; sL.z += cz; corr.push(Math.hypot(cx, cz)); } } }
    if (mode === 'novo') pr.decay(.05);
    const v = mode === 'novo' ? pr.view(1) : { x: sL.x, z: sL.z }; if (lastView) { const sp = Math.hypot(v.x - lastView.x, v.z - lastView.z); maxJump = Math.max(maxJump, sp); distLocal += sp; } lastView = v;
  }
  return { corr, maxJump, distLocal, serverPath, final: mode === 'novo' ? pr.view(1) : { x: sL.x, z: sL.z }, server: { x: pa.x, z: pa.z } };
}
const avg = a => a.reduce((s, x) => s + x, 0) / (a.length || 1), p95 = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length * .95)] || 0;

test('previsão = servidor: sem divergência quando a rede é boa (50 ms de ida e volta)', () => {
  const r = sim('novo', 25, 25, 0, 1); assert.ok(Math.max(...r.corr) < .05, 'correção máxima ' + Math.max(...r.corr).toFixed(3)); assert.ok(Math.hypot(r.final.x - r.server.x, r.final.z - r.server.z) < .02, 'termina exatamente onde o servidor está');
});
test('sob atraso e jitter pesados (200 ms de ida e volta ±60 ms): sem teletransporte, correções minúsculas, sem oscilação', () => {
  for (const seed of [1, 2, 3, 4, 5]) { const r = sim('novo', 100, 100, 60, seed); assert.ok(r.maxJump < 1.7, 'maior salto visual por quadro ' + r.maxJump.toFixed(2) + ' (12 u/s * 0,05 = 0,6 é o normal correndo)'); assert.ok(p95(r.corr) < .5, 'p95 da correção ' + p95(r.corr).toFixed(3)); assert.ok(Math.hypot(r.final.x - r.server.x, r.final.z - r.server.z) < .5, 'chega junto do servidor'); }
});
test('NÃO faz o jogador local andar mais devagar nem mais rápido que o servidor (velocidade preservada)', () => {
  const r = sim('novo', 80, 80, 40, 7); assert.ok(Math.abs(r.distLocal - r.serverPath) / r.serverPath < .08, 'local andou ' + r.distLocal.toFixed(1) + ', servidor ' + r.serverPath.toFixed(1));
});
test('comparação com o método ANTIGO (puxar 25% para o snapshot atrasado): o novo corrige muito menos', () => {
  const o = [], n = []; for (const seed of [1, 2, 3, 4, 5, 6]) { const a = sim('antigo', 100, 100, 50, seed), b = sim('novo', 100, 100, 50, seed); o.push(avg(a.corr)); n.push(avg(b.corr)); }
  console.log('     correção média por snapshot — antigo: ' + avg(o).toFixed(3) + ' u | novo: ' + avg(n).toFixed(3) + ' u (' + (avg(o) / Math.max(avg(n), 1e-6)).toFixed(0) + 'x menos)'); assert.ok(avg(n) < avg(o) * .35, 'novo deve corrigir bem menos que o antigo');
});
test('anti-speedhack: mandar entradas demais não faz andar mais rápido; entradas repetidas/antigas são ignoradas', () => {
  const d = new Duel('x1', [{ id: 'a', name: 'A', team: 0, weapon: 2 }, { id: 'b', name: 'B', team: 1, weapon: 2 }], { map: 1, rounds: 3 }); for (let i = 0; i < 200 && d.state !== 'fight'; i++) d.step(); d.map.obs = []; const p = d.get('a'); p.x = -10; p.z = 0;
  for (let i = 1; i <= 200; i++) d.input('a', { seq: i, mx: 1, mz: 0, yaw: -Math.PI / 2, run: 1 }); for (let i = 0; i < 20; i++) d.step(); assert.ok(p.x - -10 <= 12.1, 'em 1 s andou ' + (p.x + 10).toFixed(2) + ' (máx. correndo = 12)');
  d.input('a', { seq: 3, mx: -1 }); const x = p.x; d.step(); assert.ok(p.x >= x - .001, 'seq antiga não faz voltar');
});
test('interpolação dos outros jogadores: movimento contínuo mesmo com jitter e pacote perdido (nunca anda para trás)', () => {
  const r = rngf(9), it = new NC.Interp(100); const pos = n => n * 0.4; let lastX = -1, backwards = 0, maxStep = 0, samples = 0;
  for (let n = 1; n <= 120; n++) { if (n % 17 !== 0) it.push(n, n * 50 + 40 + r() * 35, { x: pos(n) }); /* 1 em 17 perdido */ }
  for (let t = 3000; t < 5800; t += 16) { const s = it.sample(t); if (!s) continue; const x = NC.lerp(s.a.x, s.b.x, s.k); if (lastX >= 0) { if (x < lastX - 1e-9) backwards++; maxStep = Math.max(maxStep, x - lastX); } lastX = x; samples++; }
  assert.strictEqual(backwards, 0, 'não anda para trás'); assert.ok(maxStep < 0.4 * 16 / 50 * 3, 'sem saltos: maior passo ' + maxStep.toFixed(3)); assert.ok(samples > 100);
});
test('ângulos interpolam pelo caminho curto (sem girar 360° de uma vez)', () => { const a = NC.lerpAng(3.0, -3.0, .5); assert.ok(Math.abs(Math.abs(a) - Math.PI) < .2, 'meio caminho entre 3.0 e -3.0 fica perto de ±π, não de 0: ' + a.toFixed(2)); });
console.log(results.join('\n')); console.log('\n' + (results.length - fails) + '/' + results.length + ' testes de rede (netcode) passaram'); process.exit(fails ? 1 : 0);
