// ARENA 32 — ranks, níveis e pontos. MESMO arquivo no servidor (que decide) e no cliente (que só mostra).
// Duas progressões INDEPENDENTES: "offline" (partidas contra bots) e "online" (só Battle Royale online).
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else root.A32Ranks = f(); })(this, function () {
  const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
  // [nome, divisões, pontos para subir de uma divisão para a próxima]. Total: 3+3+3+3+3+5+5+5 = 30 divisões.
  const TIERS = [['Bronze', 3, 100], ['Prata', 3, 150], ['Ouro', 3, 200], ['Platina', 3, 250], ['Diamante', 3, 300], ['Mestre', 5, 400], ['Elite', 5, 500], ['Desafiante', 5, 600]];
  const DIVS = []; let acc = 0;
  for (const [tier, n, cost] of TIERS) for (let d = 0; d < n; d++) { DIVS.push({ idx: DIVS.length, tier, div: d + 1, roman: ROMAN[d], name: tier + ' ' + ROMAN[d], min: acc, cost }); acc += cost; }
  const TOP = DIVS[DIVS.length - 1]; // Desafiante V: máximo
  const NONE = 'sem classificação';
  // matches = partidas válidas nessa modalidade. Sem nenhuma, o jogador aparece como "sem classificação".
  function rankOf(points, matches) {
    points = Math.max(0, Math.floor(+points || 0));
    if (!(matches > 0)) return { ranked: false, name: NONE, idx: -1, tier: null, roman: '', points, next: null, progress: 0, max: false };
    let i = 0; while (i + 1 < DIVS.length && points >= DIVS[i + 1].min) i++;
    const d = DIVS[i], max = d === TOP, nx = max ? null : DIVS[i + 1].min;
    return { ranked: true, name: d.name, idx: i, tier: d.tier, roman: d.roman, points, next: nx, progress: max ? 1 : (points - d.min) / (nx - d.min), max };
  }
  const levelOf = xp => 1 + Math.floor(Math.max(0, +xp || 0) / 100); // mesma regra que o banco já usava (xp/100)
  // Regras de pontuação. Só sobem (não há perda de pontos). "offline" vale menos: os adversários são bots.
  const PLACE = { offline: [[1, 20], [2, 14], [3, 11], [5, 8], [10, 5], [16, 2]], online: [[1, 30], [2, 22], [3, 18], [5, 12], [10, 8], [16, 4]] };
  const KILLPTS = { offline: [1, 10], online: [2, 15] }; // [pontos por abate, máximo de abates contados]
  function awardFor(kind, r) {
    if (kind !== 'offline' && kind !== 'online') throw new Error('kind inválido');
    const place = Math.max(1, Math.min(32, Math.floor(+r.place || 32))), kills = Math.max(0, Math.min(31, Math.floor(+r.kills || 0))), won = place === 1;
    let pts = kind === 'online' ? 1 : 0; for (const [maxPlace, p] of PLACE[kind]) if (place <= maxPlace) { pts = p; break; }
    pts += Math.min(kills, KILLPTS[kind][1]) * KILLPTS[kind][0];
    const xp = 20 + kills * 10 + Math.max(0, 33 - place) + (won ? 100 : 0);
    return { pts, xp, place, kills, won };
  }
  // O jogo OFFLINE roda no aparelho: o servidor só aceita um RELATO plausível (não pontos prontos) e calcula tudo sozinho.
  function checkReport(r, prevAt, now) {
    const n = v => typeof v === 'number' && Number.isInteger(v);
    if (!r || !n(r.place) || !n(r.kills) || !n(r.secs)) return 'invalid';
    if (r.place < 1 || r.place > 32 || r.kills < 0 || r.kills > 32 - r.place) return 'invalid';
    if (r.secs < 30 + (32 - r.place) * 2 || r.secs > 3600) return 'implausible'; // ninguém elimina 31 bots em 20 s
    if (r.kills * 4 > r.secs) return 'implausible';
    if (prevAt && now - prevAt < r.secs * 900) return 'too_soon';                 // partidas não se sobrepõem: o relato chega depois do tempo da partida
    return null;
  }
  return { DIVS, TIERS, ROMAN, NONE, rankOf, levelOf, awardFor, checkReport, TOP };
});
