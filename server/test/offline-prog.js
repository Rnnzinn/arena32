'use strict';
// A função end() REAL do jogo offline (extraída do index.html) + shared/ranks.js: progressão offline local e relato ao servidor.
const fs = require('fs'), vm = require('vm'), assert = require('assert'); const Ranks = require('../../shared/ranks');
const html = fs.readFileSync(__dirname + '/../../site/index.html', 'utf8');
const between = (a, b, incl) => { const i = html.indexOf(a); assert.ok(i >= 0, 'não achei ' + a); const j = html.indexOf(b, i); assert.ok(j > i, 'não achei ' + b); return html.slice(i, j + (incl ? b.length : 0)); };
const src = between('function rkInfo()', 'async function reportOffline') + '\n' + between('function end(win){', "$('end').style.display='flex'}", true);
const mk = () => { const els = {}, reports = [], sc = { saved: 0 };
  const ctx = { window: { A32Ranks: Ranks }, ST: { g: 0, w: 0, k: 0, xp: 0, sn: 1, rp: 0, rm: 0, rx: 0, c: 0 }, alive: 5, kills: 3, over: false, DBL: false, NAME: 'Teste', MT0: 0, performance: { now: () => 300000 }, $: id => els[id] || (els[id] = { style: {}, textContent: '' }),
    mis() { }, msPay: () => 0, saveST: () => { sc.saved++; }, LVL: () => 1, reportOffline: (p, k, s) => reports.push({ p, k, s }), msg() { } }; vm.createContext(ctx);
  vm.runInContext(src, ctx); return { ctx, els, reports, sc }; };
let fails = 0; const t = (n, f) => { try { f(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + '\n  ' + e.message); } };
t('antes de jogar: "sem classificação" no lobby', () => { const { ctx } = mk(); assert.ok(/sem classificação/.test(vm.runInContext('rkTxt()', ctx))); });
t('fim de partida offline: soma pontos locais pela regra do servidor, mostra o rank e relata (colocação, abates, duração)', () => {
  const { ctx, els, reports } = mk(); ctx.alive = 5; ctx.kills = 3; vm.runInContext('end(false)', ctx); const a = Ranks.awardFor('offline', { place: 6, kills: 3 });
  assert.strictEqual(ctx.ST.rp, a.pts); assert.strictEqual(ctx.ST.rm, 1); assert.strictEqual(ctx.ST.rx, a.xp); assert.ok(/Rank Bronze I \(\+\d+ pts\)/.test(els.es.textContent), els.es.textContent);
  assert.deepStrictEqual(reports, [{ p: 6, k: 3, s: 300 }], 'só colocação, abates e duração — nunca pontos');
});
t('vitória sobe mais; subir de divisão é avisado; várias partidas acumulam', () => {
  const { ctx, els } = mk(); let up = false; for (let i = 0; i < 12; i++) { ctx.alive = 1; ctx.kills = 5; vm.runInContext('end(true)', ctx); if (/SUBIU/.test(els.es.textContent)) up = true; }
  assert.strictEqual(ctx.ST.rm, 12); assert.ok(up, 'avisou a subida de divisão'); assert.ok(Ranks.rankOf(ctx.ST.rp, ctx.ST.rm).idx >= 3, 'chegou pelo menos a Prata I: ' + Ranks.rankOf(ctx.ST.rp, ctx.ST.rm).name);
});
t('o jogo offline NÃO mexe em nada do online (só variáveis ST.rp/rm/rx); relato usa só o token da sessão', () => {
  assert.ok(!/ST\.on|onPts|online.*ST\.r[pmx]/.test(src)); assert.ok(/sessionStorage\.getItem\('a32tok'\)/.test(html) && /t:'off_report',place:place,kills:kills,secs:secs\}/.test(html) && !/off_report[^}]*(pts|rank|level)/.test(html));
});
console.log(fails ? '\n' + fails + ' falhas' : '\n4/4 testes da progressão offline passaram'); process.exit(fails ? 1 : 0);
