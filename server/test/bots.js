'use strict';
// Bots do jogo offline: usa as funções REAIS do index.html (paredes, portas, nav, combate) em simulação, sem gráficos.
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const html = fs.readFileSync(process.env.BOT_HTML || (__dirname + '/../../site/index.html'), 'utf8');
function fn(name) { const i = html.indexOf('function ' + name + '('); assert.ok(i >= 0, 'função ' + name); let k = html.indexOf('{', i), d = 0; for (; k < html.length; k++) { const ch = html[k]; if (ch === "'" || ch === '"' || ch === '`') { const q = ch; k++; while (html[k] !== q) { if (html[k] === '\\') k++; k++; } continue; } if (ch === '{') d++; else if (ch === '}') { d--; if (d === 0) break; } } return html.slice(i, k + 1); }
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const mkWorld = () => { const c = { Math, H: Math.hypot, R: rnd, rr: (a, b) => a + rnd() * (b - a), W: [], OB: [], HSE: [], zs: { r: 520, cx: 0, cz: 0 }, THREE: { BoxGeometry: function () { }, Mesh: function () { this.position = { set() { } }; } } };
  vm.createContext(c); const names = ['inH', 'col', 'mv', 'hLocal', 'hWorld', 'segBox', 'around', 'nav', 'combatMove', 'wanderT', 'botStuck'];
  vm.runInContext(names.filter(n => html.includes('function ' + n + '(')).map(fn).join('\n') + '\n' + (html.match(/const PRNG=\[[^\]]*\];/) || [''])[0], c);
  c.house = (x, z, s, th) => { vm.runInContext('HSE.push({x:' + x + ',z:' + z + ',s:' + s + ',th:' + th + ',r:' + s / 2 + '})', c); for (const w of require('../../shared/brmap').houseWalls(x, z, s, th)) vm.runInContext('W.push(' + JSON.stringify(Object.assign({ hp: 1e9, m: null }, w)) + ')', c); return c.HSE[c.HSE.length - 1]; };
  c.walk = (b, g, sec = 40) => { b.pih = undefined; for (let t = 0; t < sec; t += 1 / 30) { c.__b = b; c.__g = g; vm.runInContext('nav(__b,__g,1/30,6.5)', c); if (Math.hypot(b.x - g.x, b.z - g.z) <= 1.6) return t; } return null; };
  return c; };
let fails = 0; const t = (n, f) => { try { f(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + '\n  ' + e.message); } };
const ROT = [0, Math.PI / 2, Math.PI, Math.PI * 1.5], SIZES = [8, 10.5];
const lw = (h, lx, lz) => { const c = Math.cos(h.th), s = Math.sin(h.th); return [h.x + lx * c + lz * s, h.z - lx * s + lz * c]; };
t('entrar na casa: de qualquer lado (frente, laterais e atrás) o bot passa pela porta e chega ao item', () => {
  let n = 0, ok = 0, bad = []; for (const th of ROT) for (const s of SIZES) for (let k = 0; k < 8; k++) { const c = mkWorld(), h = c.house(0, 0, s, th), a = k / 8 * Math.PI * 2, g = (() => { const p = lw(h, .8, -2); return { x: p[0], z: p[1], h }; })(); const b = { x: Math.cos(a) * 20, z: Math.sin(a) * 20 }; n++; if (c.walk(b, g) !== null) ok++; else bad.push('th=' + th.toFixed(2) + ' s=' + s + ' dir=' + k); }
  assert.strictEqual(ok, n, 'falharam ' + (n - ok) + ' de ' + n + ': ' + bad.slice(0, 5).join(', ')); });
t('sair da casa: de dentro, o bot sai pela porta e vai para qualquer ponto de fora (inclusive atrás da casa)', () => {
  let n = 0, ok = 0, bad = []; for (const th of ROT) for (const s of SIZES) for (let k = 0; k < 8; k++) { const c = mkWorld(), h = c.house(0, 0, s, th), a = k / 8 * Math.PI * 2, p = lw(h, -2, -2), b = { x: p[0], z: p[1] }, g = { x: Math.cos(a) * 25, z: Math.sin(a) * 25 }; n++; if (c.walk(b, g) !== null) ok++; else bad.push('th=' + th.toFixed(2) + ' s=' + s + ' dir=' + k); }
  assert.strictEqual(ok, n, 'falharam ' + (n - ok) + ' de ' + n + ': ' + bad.slice(0, 5).join(', ')); });
t('de uma casa para outra (portas viradas para lados diferentes)', () => {
  let n = 0, ok = 0; for (const ta of ROT) for (const tb of ROT) { const c = mkWorld(), A = c.house(0, 0, 9, ta), B = c.house(32, 5, 9, tb), p = lw(A, -2, -2), q = lw(B, 1, -2), b = { x: p[0], z: p[1] }; n++; if (c.walk(b, { x: q[0], z: q[1], h: B }, 60) !== null) ok++; } assert.strictEqual(ok, n, 'falharam ' + (n - ok) + ' de ' + n); });
t('casa no meio do caminho: o bot contorna em vez de bater na parede', () => {
  let n = 0, ok = 0; for (const th of ROT) for (const dz of [-4, -1, 0, 1, 4]) { const c = mkWorld(); c.house(0, 0, 10, th); const b = { x: -35, z: dz }; n++; if (c.walk(b, { x: 35, z: dz * .5 }, 40) !== null) ok++; } assert.strictEqual(ok, n, 'falharam ' + (n - ok) + ' de ' + n); });
t('passeio: o destino de quem não tem item para pegar fica estável (não muda a cada quadro) e respeita zona e mapa', () => {
  const c = mkWorld(); c.zs.r = 90; c.zs.cx = 20; c.zs.cz = -10; const b = { x: 20, z: -10, tx: 20, tz: -10 }; let changes = 0, last = ''; c.__b = b;
  for (let f = 0; f < 30 * 40; f++) { vm.runInContext('wanderT(__b,1/30);nav(__b,{x:__b.tx,z:__b.tz},1/30,5)', c); const k = b.tx.toFixed(1) + ',' + b.tz.toFixed(1); if (k !== last) { changes++; last = k; } assert.ok(Math.hypot(b.tx - 20, b.tz + 10) <= 90 * .7 + .01 && Math.abs(b.tx) <= 420 && Math.abs(b.tz) <= 240, 'alvo fora da zona'); }
  assert.ok(changes >= 3 && changes <= 12, 'trocou de alvo ' + changes + ' vezes em 40 s (antes: a cada quadro)'); });
t('combate: o bot se aproxima/afasta até a distância certa da arma e não fica girando em volta do inimigo', () => {
  for (const w of [0, 2, 3, 4]) { seed = 99 + w; const c = mkWorld(), pr = [14, 16, 22, 9, 45][w], b = { x: 60, z: 0, w, sd: 1, fx: 0, fz: 0 }, en = { x: 0, z: 0 }; let ang = 0, prev = Math.atan2(b.z - en.z, b.x - en.x), st = 0; c.__b = b; c.__e = en;
    for (let f = 0; f < 30 * 30; f++) { const ed = Math.hypot(en.x - b.x, en.z - b.z); b.fx = (en.x - b.x) / ed; b.fz = (en.z - b.z) / ed; st -= 1 / 30; if (st <= 0) { b.sd = -b.sd; st = 1 + rnd() * 1.2; } c.__d = ed; vm.runInContext('combatMove(__b,__e,__d,1/30)', c); const a = Math.atan2(b.z - en.z, b.x - en.x); let da = a - prev; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; ang += da; prev = a; }
    const d = Math.hypot(b.x, b.z); assert.ok(d >= pr - 8 && d <= pr + 8, 'arma ' + w + ': terminou a ' + d.toFixed(1) + ' m (ideal ' + pr + ')'); assert.ok(Math.abs(ang) < 2.2, 'arma ' + w + ': girou ' + ang.toFixed(1) + ' rad em volta do inimigo'); } });
t('travado: sem progresso por ~2,5 s o bot troca de rumo e abandona o item; andando normalmente não é incomodado', () => {
  const c = mkWorld(), g = { x: 50, z: 0, bad: 0 }, b = { x: 0, z: 0, goal: g, eng: false }; c.__b = b; for (let i = 0; i < 80; i++) vm.runInContext('botStuck(__b,1/30)', c); assert.ok(b.sk > 0 && b.goal === null && g.bad === 1, 'detectou travamento');
  const m = { x: 0, z: 0, goal: { x: 99, z: 0, bad: 0 }, eng: false }; c.__b = m; for (let i = 0; i < 300; i++) { m.x += .2; vm.runInContext('botStuck(__b,1/30)', c); } assert.ok(!(m.sk > 0) && m.goal, 'bot em movimento não é marcado como travado'); });
t('o laço dos bots usa tudo isso (alvo de seguir o jogador estável, passeio com temporizador, combate por alcance)', () => {
  assert.ok(/b\.fo=\{x:rr\(-3,3\),z:rr\(-3,3\)\};b\.fk=rr\(4,7\)/.test(html) && /else\{wanderT\(b,dt\);nav\(b,\{x:b\.tx,z:b\.tz\},dt,5\)\}/.test(html) && /combatMove\(b,en,ed,dt\);/.test(html) && /botStuck\(b,dt\);/.test(html)); assert.ok(!/b\.tx=b\.x\+rr\(-30,30\)/.test(html), 'sem sorteio de alvo a cada quadro'); });
console.log(fails ? '\n' + fails + ' falhas' : '\n8/8 testes dos bots passaram'); process.exit(fails ? 1 : 0);
