'use strict';
// Bug real de celular: o jogo trata QUALQUER toque fora de elemento ".ui" como joystick/olhar e chama preventDefault(),
// o que cancela o clique. Os painéis do multiplayer (Revanche, Voltar à sala, mapa/rounds, PRONTO, espectador) precisam ser ".ui".
const fs = require('fs'), assert = require('assert');
const html = fs.readFileSync(__dirname + '/../../site/index.html', 'utf8'), mp = fs.readFileSync(__dirname + '/../../site/mp.js', 'utf8');
let fails = 0; const t = (n, f) => { try { f(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + '\n  ' + e.message); } };
const i0 = html.indexOf("document.addEventListener('touchstart',e=>{"), i1 = html.indexOf('{passive:false});', i0) + '{passive:false});'.length; assert.ok(i0 > 0 && i1 > i0, 'achou o tratador de toque do jogo');
// o trecho usa "fire=true" e "jo=" como globais; para o teste basta saber se preventDefault foi chamado
const run = (target, x) => { let prevented = false, clicked = false; const h = (() => { let hh = null; const doc = { addEventListener: (n, f) => { if (n === 'touchstart') hh = f; } };
  const src = html.slice(i0, i1); new Function('document', 'ph', '$', 'TY', 'tryFire', 'innerWidth', 'jo', 'LK', 'fire', 'jx', src.replace(/fire=true;/g, '').replace(/jo=\{/g, 'var _j={'))(doc, 'mp', () => ({ style: {} }), {}, () => { }, 800, null, {}, false); return hh; })();
  h({ changedTouches: [{ identifier: 1, clientX: x, clientY: 100, target }], preventDefault() { prevented = true; } }); return { prevented, clicked: target._clicked }; };
const plainUi = { closest: s => s === '.ui' ? { id: 'mpv', classList: { contains: () => false } } : null };
const btnUi = { _clicked: false, closest(s) { return s === '.ui' ? { id: 'bg', classList: { contains: c => c === 'b' }, click: () => { btnUi._clicked = true; } } : null; } };
const canvas = { closest: () => null };
t('toque no painel do multiplayer (".ui" comum) NÃO é cancelado: o botão recebe o clique', () => { assert.strictEqual(run(plainUi, 700).prevented, false); });
t('toque no cenário (fora de ".ui") continua virando joystick/olhar e é cancelado (comportamento do jogo preservado)', () => { assert.strictEqual(run(canvas, 700).prevented, true); assert.strictEqual(run(canvas, 100).prevented, true); });
t('botões do HUD (".b") continuam sendo acionados pelo toque', () => { const r = run(btnUi, 700); assert.strictEqual(r.prevented, true); assert.strictEqual(btnUi._clicked, true); });
t('todos os painéis do multiplayer são criados com a classe "ui" (placar final, preparação/avisos, espectador)', () => {
  assert.ok(/const mkDiv = \(id, html\) => \{ const d = document\.createElement\('div'\); d\.id = id; d\.className = 'ui';/.test(mp), 'mkDiv marca como ui'); for (const id of ['mpov', 'mpv', 'mpsp']) assert.ok(new RegExp("mkDiv\\('" + id + "'").test(mp), id + ' é criado por mkDiv'); });
t('rolar o placar final no celular não é bloqueado pelo jogo (#mpv liberado no touchmove)', () => { assert.ok(/closest\('#lb,#mpv'\)\)\)e\.preventDefault\(\)/.test(html)); });
t('PC: o cursor só é preso durante a luta, com o jogador vivo; fora disso é solto', () => { assert.ok(/pointerLockElement !== cv && snap && snap\.st === 'fight' && L\.alive\) \{ try \{ cv\.requestPointerLock/.test(mp)); assert.ok(/if \(!fight\) freeCursor\(\);/.test(mp)); assert.ok(/VIC\.style\.display = 'flex'; ov\(''\); SP\.style\.display = 'none'; freeCursor\(\);/.test(mp)); });
console.log(fails ? '\n' + fails + ' falhas' : '\n6/6 testes de toque/cursor passaram'); process.exit(fails ? 1 : 0);
