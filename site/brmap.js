// ARENA 32 — mapa do Battle Royale (o MESMO do jogo offline), gerado a partir de um número-semente.
// Este arquivo é usado pelo servidor (colisões, itens) e pelo navegador (desenhar e andar): mesma semente = mesmo mapa.
// Só dados (sem gráficos): W = paredes/caixas orientadas, OB = círculos (árvores, torres, cactos, pegada das casas), houses, loot...
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else root.A32BR = f(); })(this, function () {
  const RD = [-180, -90, 0, 90, 180], BX = 430, BZ = 250, HH = 3.4; // ruas, limites do mapa (x ±430, z ±250), altura das casas
  function prng(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  // paredes da casa (mesma geometria do jogo): fundo, laterais e frente com vão de 2,2 m para a porta
  function houseWalls(x, z, s, th) { const c = Math.cos(th), sn = Math.sin(th), d = 2.2, hw1 = (s - d) / 4, sg = [[0, -s / 2, 0, s / 2], [-s / 2, 0, 1, s / 2], [s / 2, 0, 1, s / 2], [-(d / 2 + hw1), s / 2, 0, hw1], [d / 2 + hw1, s / 2, 0, hw1]], out = [];
    for (const [lx, lz, q, hw] of sg) out.push({ x: x + lx * c + lz * sn, z: z - lx * sn + lz * c, a: th + (q ? Math.PI / 2 : 0), hw, ht: .2, hh: HH / 2 }); return out; }
  function build(seed) {
    seed = (seed >>> 0) || 1; const R = prng(seed), rr = (a, b) => a + R() * (b - a), H = Math.hypot;
    const L = { seed, bounds: { x: BX, z: BZ }, RD, W: [], OB: [], houses: [], towers: [], conts: [], trees: [], cacti: [], bushes: [], rocks: [], cars: [], loot: [], ice: [] };
    const onRoad = (x, z) => RD.some(r => Math.abs(x - r) < 8 || Math.abs(z - r) < 8);
    const doorPt = h => [h.x + (h.s / 2 + 1.8) * Math.sin(h.th), h.z + (h.s / 2 + 1.8) * Math.cos(h.th)]; // 1,8 m fora da porta
    const doorBlocked = (x, z, r) => L.houses.some(h => { const d = doorPt(h); return H(d[0] - x, d[1] - z) < r; });
    const lootAt = (x, z, h) => { const q = R(), w = R(), ty = q < .22 ? 'gun' : q < .44 ? 'ammo' : q < .6 ? 'med' : q < .68 ? 'ice' : q < .78 ? 'gren' : q < .89 ? 'vest' : 'helm', r = w < .5 ? 0 : w < .78 ? 1 : w < .92 ? 2 : w < .98 ? 3 : 4, lv = ty === 'ammo' ? (R() * 5 | 0) : 1 + (R() * 4 | 0); L.loot.push({ x, z, ty, lv, r, h: h == null ? -1 : h }); };
    function walls(h) { for (const w of houseWalls(h.x, h.z, h.s, h.th)) L.W.push(w); }
    function house(x, z, s, wc, rc, flat) { const th = (R() * 4 | 0) * Math.PI / 2, h = { x, z, s, th, flat: !!flat, wc, rc }, idx = L.houses.push(h) - 1; walls(h);
      const o = { x, z, r: s * .65, nc: 1 }; L.OB.push(o);
      for (let j = 0; j < 2; j++) { const a = j * 3 + R(); lootAt(x + Math.cos(a) * (o.r + 1.4), z + Math.sin(a) * (o.r + 1.4), null); }
      for (let j = 0; j < (s > 12 ? 4 : 2); j++) lootAt(x + rr(-s / 2 + 1.2, s / 2 - 1.2), z + rr(-s / 2 + 1.2, s / 2 - 1.2), idx);
      return o; }
    function tower(x, z) { const w = rr(9, 13), h = rr(14, 30); L.towers.push({ x, z, w, h }); const o = { x, z, r: w * .72 }; L.OB.push(o);
      for (let j = 0; j < 3; j++) { const a = j * 2.1 + R(); lootAt(x + Math.cos(a) * (o.r + 1.5), z + Math.sin(a) * (o.r + 1.5), null); } return o; }
    // 1) bairros 4x4: torres (noroeste), casas de neve, casas comuns e casas de telhado plano
    for (const bx of [-135, -45, 45, 135]) for (const bz of [-135, -45, 45, 135]) { const T = bx < 0 ? (bz < 0 ? 0 : 1) : (bz < 0 ? 2 : 3), hs = [];
      for (let k = 0; k < 12 && hs.length < 3; k++) { const x = bx + rr(-27, 27), z = bz + rr(-27, 27); if (hs.some(o => H(o.x - x, o.z - z) < 19)) continue;
        hs.push(T === 0 ? tower(x, z) : house(x, z, rr(8, 11), T === 1 ? [.58, .2, .85] : T === 3 ? [R(), .7, .6] : [R(), .35, .72], T === 1 ? 0xf5fbff : T === 3 ? 0xff7043 : 0x8b3a2b, T === 3)); } }
    // 2) porto (oeste): 6 galpões fixos e containers em grade
    const wh = [[-380, -175], [-380, 175], [-300, -120], [-300, 120], [-385, 0], [-295, 0]].map(p => house(p[0], p[1], 16, [.6, .08, .6], 0x607d8b, true)), cs = 6;
    for (let x = -405; x <= -245; x += 26) for (let z = -235; z <= 235; z += 34) { if (R() < .4 || Math.abs(z) < 10 || wh.some(o => H(o.x - x, o.z - z) < 17)) continue; const a = R() < .5 ? 0 : Math.PI / 2, st = R() < .3 ? 2 : 1, ci = R() * cs | 0;
      if (doorBlocked(x, z, 5)) continue; L.conts.push({ x, z, a, st, ci }); L.W.push({ x, z, a, hw: 3, ht: 1.2, hh: 1.3 * st }); if (R() < .4) lootAt(x + 3.5, z + 2.5, null); }
    // 3) deserto (leste): 12 casas planas + cactos
    const dh = []; for (let i = 0; i < 12; i++) { let x, z, ok = false; for (let k = 0; k < 40 && !ok; k++) { x = rr(250, 405); z = rr(-225, 225); ok = !dh.some(o => H(o.x - x, o.z - z) < 22) && H(x - 330, z) >= 35; } if (ok) dh.push(house(x, z, rr(8, 11), [.1, .45, .7], 0xc9a56a, true)); }
    for (let i = 0; i < 40; i++) { const x = rr(245, 410), z = rr(-240, 240); if (dh.some(o => H(o.x - x, o.z - z) < o.r + 2) || H(x - 330, z) < 30 || doorBlocked(x, z, 3)) continue; L.cacti.push({ x, z }); L.OB.push({ x, z, r: .7 }); }
    // 4) árvores (depois das construções, para nunca nascerem em cima delas nem na frente das portas)
    for (let i = 0, n = 0; i < 600 && n < 70; i++) { const x = rr(-235, 235), z = rr(-235, 235);
      if (onRoad(x, z) || L.OB.some(o => H(o.x - x, o.z - z) < o.r + 3) || doorBlocked(x, z, 3.5) || L.conts.some(c => H(c.x - x, c.z - z) < 6)) continue; n++; L.trees.push({ x, z, sc: rr(.85, 1.3) }); L.OB.push({ x, z, r: 1.2 }); }
    // 5) arbustos e pedras (só enfeite, sem colisão)
    const free = (x, z) => onRoad(x, z) || L.OB.some(o => H(o.x - x, o.z - z) < o.r + 1);
    for (const [arr, n, hl, ss] of [[L.bushes, 180, [.25, .36], [.7, 1.5]], [L.rocks, 50, [0, 0], [.5, 1.3]]]) for (let i = 0; i < n; i++) { let x, z, k = 0; do { x = rr(-235, 235); z = rr(-235, 235); k++; } while (k < 8 && free(x, z));
      const s = rr(ss[0], ss[1]), ry = R() * 6, hv = rr(hl[0], hl[1]), lv = arr === L.bushes ? rr(.25, .4) : rr(.35, .55); arr.push({ x, z, s, ry, hv, lv }); }
    // 6) carros nas ruas (sem ficar um dentro do outro)
    for (let i = 0; i < 14; i++) { for (let k = 0; k < 12; k++) { const r = RD[R() * 5 | 0], v = i % 2, x = v ? r + rr(-2, 2) : rr(-170, 170), z = v ? rr(-170, 170) : r + rr(-2, 2), a = v ? 0 : Math.PI / 2, ci = R() * 6 | 0; if (L.cars.some(c => H(c.x - x, c.z - z) < 8)) continue; L.cars.push({ x, z, a, ci }); break; } }
    // 7) itens soltos pelas ruas
    for (let i = 0; i < 30; i++) { const r = RD[R() * 5 | 0]; i % 2 ? lootAt(r + rr(-3, 3), rr(-220, 220), null) : lootAt(rr(-220, 220), r + rr(-3, 3), null); }
    // 8) paredes de gelo que já começam nas ruas (destrutíveis: 220 de vida; são entidades da partida, não colisores fixos)
    for (let i = 0; i < 18; i++) { const r = RD[R() * 5 | 0]; L.ice.push(i % 2 ? { x: r + rr(-1, 1), z: rr(-200, 200), a: 0 } : { x: rr(-200, 200), z: r + rr(-1, 1), a: Math.PI / 2 }); }
    return L;
  }
  return { build, houseWalls, RD, BX, BZ, HH, prng };
});
