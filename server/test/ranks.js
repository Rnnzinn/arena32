'use strict';
const assert = require('assert'), R = require('../../shared/ranks');
let fails = 0; const t = (n, f) => { try { f(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + '\n  ' + e.message); } };
t('30 divisões na ordem pedida, numerais romanos, começa em Bronze I e termina em Desafiante V', () => {
  assert.strictEqual(R.DIVS.length, 30); const names = R.DIVS.map(d => d.name);
  assert.deepStrictEqual(names.slice(0, 3), ['Bronze I', 'Bronze II', 'Bronze III']); assert.deepStrictEqual(names.slice(3, 6), ['Prata I', 'Prata II', 'Prata III']);
  assert.deepStrictEqual(names.slice(12, 15), ['Diamante I', 'Diamante II', 'Diamante III']); assert.deepStrictEqual(names.slice(15, 20), ['Mestre I', 'Mestre II', 'Mestre III', 'Mestre IV', 'Mestre V']);
  assert.deepStrictEqual(names.slice(20, 25), ['Elite I', 'Elite II', 'Elite III', 'Elite IV', 'Elite V']); assert.deepStrictEqual(names.slice(25), ['Desafiante I', 'Desafiante II', 'Desafiante III', 'Desafiante IV', 'Desafiante V']);
  assert.ok(names.every(n => /^[A-Za-z]+ (I|II|III|IV|V)$/.test(n)), 'sempre algarismos romanos'); assert.strictEqual(new Set(names).size, 30);
});
t('sobe uma divisão por vez (sequencial), sem pular, e Desafiante V é o teto', () => {
  let last = -1; for (let p = 0; p <= 12000; p += 10) { const r = R.rankOf(p, 1); assert.ok(r.idx >= last && r.idx - last <= 1, 'pulou divisão em ' + p); last = r.idx; }
  assert.strictEqual(R.rankOf(0, 1).name, 'Bronze I'); assert.strictEqual(R.rankOf(99, 1).name, 'Bronze I'); assert.strictEqual(R.rankOf(100, 1).name, 'Bronze II');
  const top = R.rankOf(1e9, 1); assert.strictEqual(top.name, 'Desafiante V'); assert.strictEqual(top.max, true); assert.strictEqual(top.next, null);
  assert.strictEqual(R.rankOf(R.TOP.min - 1, 1).name, 'Desafiante IV');
});
t('sem partidas válidas: "sem classificação" (e nunca um rank inventado)', () => { for (const m of [0, undefined, null, -3]) { const r = R.rankOf(500, m); assert.strictEqual(r.name, 'sem classificação'); assert.strictEqual(r.ranked, false); } });
t('nível vem do XP (1 + xp/100) e não mistura com pontos de rank', () => { assert.strictEqual(R.levelOf(0), 1); assert.strictEqual(R.levelOf(99), 1); assert.strictEqual(R.levelOf(100), 2); assert.strictEqual(R.levelOf(-5), 1); assert.strictEqual(R.levelOf('x'), 1); });
t('pontuação: vencer vale mais que perder cedo; online vale mais que offline; abates contam com teto', () => {
  const o = R.awardFor('offline', { place: 1, kills: 3 }), n = R.awardFor('online', { place: 1, kills: 3 }); assert.ok(n.pts > o.pts); assert.strictEqual(o.won, true);
  assert.ok(R.awardFor('offline', { place: 1, kills: 0 }).pts > R.awardFor('offline', { place: 5, kills: 0 }).pts); assert.ok(R.awardFor('offline', { place: 5, kills: 0 }).pts > R.awardFor('offline', { place: 32, kills: 0 }).pts);
  assert.strictEqual(R.awardFor('offline', { place: 32, kills: 0 }).pts, 0); assert.strictEqual(R.awardFor('online', { place: 32, kills: 0 }).pts, 1);
  assert.strictEqual(R.awardFor('offline', { place: 20, kills: 31 }).pts, 10, 'abates contados até 10'); assert.throws(() => R.awardFor('x', {}));
});
t('relato do jogo offline: aceita partida plausível; recusa números impossíveis, fora de ordem ou rápido demais', () => {
  const ok = { place: 3, kills: 4, secs: 300 }; assert.strictEqual(R.checkReport(ok, 0, 1e6), null);
  assert.strictEqual(R.checkReport({ place: 0, kills: 0, secs: 300 }, 0, 0), 'invalid'); assert.strictEqual(R.checkReport({ place: 40, kills: 0, secs: 300 }, 0, 0), 'invalid'); assert.strictEqual(R.checkReport({ place: 5, kills: 28, secs: 900 }, 0, 0), 'invalid', 'mais abates do que adversários eliminados'); assert.strictEqual(R.checkReport({ place: 1.5, kills: 0, secs: 300 }, 0, 0), 'invalid'); assert.strictEqual(R.checkReport({ place: 1, kills: 0, secs: '300' }, 0, 0), 'invalid'); assert.strictEqual(R.checkReport(null, 0, 0), 'invalid');
  assert.strictEqual(R.checkReport({ place: 1, kills: 31, secs: 20 }, 0, 0), 'implausible'); assert.strictEqual(R.checkReport({ place: 1, kills: 28, secs: 100 }, 0, 0), 'implausible'); assert.strictEqual(R.checkReport({ place: 1, kills: 0, secs: 99999 }, 0, 0), 'implausible');
  assert.strictEqual(R.checkReport(ok, 1000000, 1000000 + 10000), 'too_soon', 'segunda partida de 5 min não termina 10 s depois da anterior'); assert.strictEqual(R.checkReport(ok, 1000000, 1000000 + 300000), null);
});
console.log(fails ? '\n' + fails + ' falhas' : '\n5/5 testes de ranks passaram'); process.exit(fails ? 1 : 0);
