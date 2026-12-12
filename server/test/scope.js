'use strict';
// Etapa 3: mira nova (círculo + ponto central). Só visual: não pode mudar arma, precisão nem sensibilidade.
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const html = fs.readFileSync(__dirname + '/../../site/index.html', 'utf8'), mp = fs.readFileSync(__dirname + '/../../site/mp.js', 'utf8');
let fails = 0; const t = (n, f) => { try { f(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + '\n  ' + e.message); } };
const fn = html.match(/function scopeUI\([^)]*\)\{[^\n]*/); assert.ok(fn, 'scopeUI existe');
const cls = new Set(), bcls = new Set(), log = [];
const ctx = { $: id => ({ classList: { toggle: (c, on) => { on ? cls.add(c) : cls.delete(c); log.push(['scp', c, !!on]); } } }), document: { body: { classList: { toggle: (c, on) => { on ? bcls.add(c) : bcls.delete(c); } } } } }; vm.createContext(ctx); vm.runInContext(fn[0], ctx);
t('mira nova abre ao mirar e fecha ao soltar (sem trabalho repetido a cada quadro)', () => { vm.runInContext('scopeUI(false)', ctx); assert.ok(!cls.has('on')); vm.runInContext('scopeUI(true)', ctx); assert.ok(cls.has('on') && bcls.has('scoped')); const n = log.length; for (let i = 0; i < 100; i++) vm.runInContext('scopeUI(true)', ctx); assert.strictEqual(log.length, n, 'sem mexer no DOM enquanto o estado não muda'); vm.runInContext('scopeUI(false)', ctx); assert.ok(!cls.has('on') && !bcls.has('scoped')); });
t('visual: círculo + ponto central, animação curta de abrir/fechar, mira "+" some enquanto mira, respeita "reduzir movimento"', () => {
  assert.ok(/#scp\{[^}]*transition:opacity \.16s[^}]*transform \.18s/.test(html), 'transição de abrir/fechar'); assert.ok(/#scp i\{[^}]*border-radius:50%/.test(html), 'círculo'); assert.ok(/#scp b\{[^}]*border-radius:50%/.test(html), 'ponto central');
  assert.ok(/body\.scoped #xh\{opacity:0\}/.test(html)); assert.ok(/prefers-reduced-motion:reduce\)\{#scp,#xh\{transition:none\}/.test(html)); assert.ok(/<div id="scp" class="h gh gp"><i><\/i><b><\/b><\/div>/.test(html), 'elemento existe e é ignorado pelo toque (pointer-events:none via .h)'); });
t('nada de jogabilidade mudou: armas, dispersão ao mirar/agachar e sensibilidade continuam iguais', () => {
  assert.ok(html.includes("const WP=[{n:'Pistola',d:14,r:.35,s:.02,mg:12,rl:.9},{n:'SMG',d:9,r:.1,s:.05,mg:30,rl:1.2},{n:'Fuzil',d:19,r:.17,s:.025,mg:25,rl:1.5},{n:'Escopeta',d:11,r:.9,s:.07,p:6,mg:6,rl:1.9},{n:'Sniper',d:70,r:1.4,s:.004,rg:160,mg:5,rl:2.1}];"), 'tabela de armas');
  assert.ok(html.includes('WP[P.w].s*(P.ad?.4:1)*(P.cr?.7:1)'), 'dispersão offline'); assert.ok(html.includes('yaw-=(t.clientX-o.x)*.006*q') && html.includes('yaw-=e.movementX*.0025*q'), 'sensibilidade offline (toque e mouse) igual'); assert.ok(mp.includes("const q = L.ad ? .5 : 1;") && mp.includes('e.movementX * .0025 * q'), 'sensibilidade do PC no online'); });
t('o multiplayer também liga a mira (só vivo e em luta; espectador/morto não)', () => { assert.ok(/scopeUI\(!!\(L\.alive && L\.ad && snap\.st === 'fight'\)\)/.test(mp)); assert.ok(/scopeUI\(!!\(P&&P\.ad&&!P\.dead&&!P\.inp&&!P\.drv\)\)/.test(html)); });
console.log(fails ? '\n' + fails + ' falhas' : '\n4/4 testes da mira passaram'); process.exit(fails ? 1 : 0);
