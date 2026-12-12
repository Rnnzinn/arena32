'use strict';
// Testa as funções do kit médico do jogo OFFLINE (extraídas do index.html real, sem gráficos).
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const html = fs.readFileSync(__dirname + '/../../site/index.html', 'utf8');
const grab = n => { const m = html.match(new RegExp('function ' + n + '\\([^)]*\\)\\{[^\\n]*')); assert.ok(m, 'função ' + n + ' existe no index.html'); return m[0]; };
const els = {}, $ = id => els[id] || (els[id] = { style: {}, textContent: '' }), msgs = [];
const ctx = { $, msg: t => msgs.push(t), P: { inp: false, dead: false, drv: null, ku: 0, kit: 2, hp: 50 } }; vm.createContext(ctx);
vm.runInContext(grab('useKit') + grab('kitTick') + grab('kitHud'), ctx);
const P = ctx.P; let fails = 0; const t = (n, f) => { try { f(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + '\n  ' + e.message); } };
t('offline: usar kit leva 2,5 s, cura 35 e gasta 1 kit', () => { vm.runInContext('useKit()', ctx); assert.strictEqual(P.ku, 2.5); for (let i = 0; i < 49; i++) vm.runInContext('kitTick(.05)', ctx); assert.ok(P.ku > 0 && P.hp === 50 && P.kit === 2, 'ainda curando'); for (let i = 0; i < 3; i++) vm.runInContext('kitTick(.05)', ctx); assert.strictEqual(P.ku, 0); assert.strictEqual(P.hp, 85); assert.strictEqual(P.kit, 1); });
t('offline: vida cheia e sem kits não iniciam o uso', () => { P.hp = 100; vm.runInContext('useKit()', ctx); assert.strictEqual(P.ku, 0); P.hp = 50; P.kit = 0; vm.runInContext('useKit()', ctx); assert.strictEqual(P.ku, 0); assert.ok(msgs.includes('Sem kits médicos') && msgs.includes('Vida cheia')); });
t('offline: não reinicia enquanto já está usando; cura máx. 100', () => { P.kit = 2; P.hp = 90; vm.runInContext('useKit()', ctx); const k = P.ku; P.ku -= .5; vm.runInContext('useKit()', ctx); assert.strictEqual(P.ku, k - .5, 'não reinicia'); for (let i = 0; i < 60; i++) vm.runInContext('kitTick(.05)', ctx); assert.strictEqual(P.hp, 100); });
t('offline: HUD mostra kits e a barra só durante o uso', () => { P.kit = 3; P.ku = 1.25; vm.runInContext('kitHud()', ctx); assert.strictEqual($('bkit').textContent, '🩹3'); assert.strictEqual($('kbar').style.display, 'block'); assert.strictEqual($('kfill').style.width, '50%'); P.ku = 0; vm.runInContext('kitHud()', ctx); assert.strictEqual($('kbar').style.display, 'none'); });
t('offline: atirar interrompe o kit e bloqueia o tiro daquele instante (regra presente no loop do jogador)', () => { assert.ok(/if\(P\.ku>0\)\{if\(fire\|\|K\[KB\.fire\]\|\|mf\)\{P\.ku=0;nofire=true/.test(html)); assert.ok(/shn<3&&!nofire&&/.test(html)); });
t('offline: limites — mochila 5 kits, 10 coletáveis do chão, 10 granadas, 15 de gelo; tecla H configurável', () => { for (const s of ['e.kit>=5', 'e.kcol>=10', 'e.gr>=10', 'e.ice>=15', "kit:'KeyH'", "['kit','Kit médico']"]) assert.ok(html.includes(s), 'falta: ' + s); });
console.log(fails ? '\n' + fails + ' falhas' : '\n6/6 testes do kit offline passaram'); process.exit(fails ? 1 : 0);
