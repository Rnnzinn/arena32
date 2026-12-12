'use strict';
// Progressão e rankings (Etapas 4 e 5). SÓ o servidor calcula e grava pontos: o cliente nunca manda pontos, nível ou rank.
// Duas modalidades separadas: "off" (jogo offline) e "on" (SOMENTE Battle Royale online; X1 e 2X2 não entram aqui).
// Com Supabase usa as funções SQL (supabase/etapa4-progressao.sql); sem Supabase (modo local/teste) guarda em memória.
const R = require('../../shared/ranks');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND = { offline: 'off', online: 'on' };
module.exports = function (supa) {
  const memVer = new Set(); // modo local/teste: quem tem o selo (no Supabase vem da coluna profiles.verified)
  const mem = new Map(); // id -> { name, code, off:{xp,pts,m}, on:{xp,pts,m}, offAt }
  const useDb = id => supa.enabled && UUID.test(id);
  const slot = (id, name) => { let p = mem.get(id); if (!p) mem.set(id, p = { name: name || id, code: null, off: { xp: 0, pts: 0, m: 0 }, on: { xp: 0, pts: 0, m: 0 }, offAt: 0 }); if (name) p.name = name; return p; };
  const side = s => ({ level: R.levelOf(s.xp), xp: s.xp, points: s.pts, matches: s.m, rank: R.rankOf(s.pts, s.m) });
  const view = p => ({ off: side(p.off), on: side(p.on) });
  const fromRow = r => ({ off: side({ xp: +r.off_xp || 0, pts: +r.off_points || 0, m: +r.off_matches || 0 }), on: side({ xp: +r.on_xp || 0, pts: +r.on_points || 0, m: +r.on_matches || 0 }) });
  return {
    // premia UMA partida. kind: 'offline' | 'online'. res: { place, kills }. Retorna o que foi somado + o estado novo.
    async award(kind, id, name, res) {
      const a = R.awardFor(kind, res), k = KIND[kind];
      if (useDb(id)) {
        const rows = await supa.rpc('award_progress', { p_kind: k, p_user: id, p_pts: a.pts, p_xp: a.xp, p_place: a.place, p_kills: a.kills });
        return { pts: a.pts, xp: a.xp, view: rows && rows[0] ? fromRow(rows[0]) : null };
      }
      const p = slot(id, name); p[k].pts += a.pts; p[k].xp += a.xp; p[k].m++; return { pts: a.pts, xp: a.xp, view: view(p) };
    },
    // Battle Royale ONLINE: premia cada humano que não é convidado do modo local. (X1/2X2 nunca chamam isto.)
    async awardBR(rows) { for (const r of rows) if (!String(r.id).startsWith('guest_') || !supa.enabled) await this.award('online', r.id, r.name, { place: r.place || 32, kills: r.kills }).catch(() => { }); },
    // relato do jogo OFFLINE (o aparelho do jogador é quem joga): o servidor valida e calcula; recusa o impossível.
    async offlineReport(id, name, rep, now = Date.now()) {
      let prev = 0; if (!useDb(id)) prev = slot(id, name).offAt; else prev = this._last.get(id) || 0;
      const bad = R.checkReport(rep, prev, now); if (bad) return { err: bad };
      if (useDb(id)) this._last.set(id, now); else slot(id, name).offAt = now;
      const out = await this.award('offline', id, name, rep); return Object.assign({ err: null }, out);
    },
    _last: new Map(),
    // selo "verificado": devolve o conjunto dos ids (da lista dada) que têm o selo. Se o SQL do selo ainda não foi rodado, ninguém tem (não quebra nada).
    async verified(ids) {
      ids = [...new Set((ids || []).filter(x => typeof x === 'string').slice(0, 100))]; const out = new Set(); if (!ids.length) return out;
      const db = ids.filter(useDb); for (const id of ids) if (!useDb(id) && memVer.has(id)) out.add(id);
      if (db.length) { try { for (const r of (await supa.rpc('get_verified', { p_ids: db })) || []) out.add(r.id); } catch (e) { /* sem SQL do selo: segue sem selo */ } }
      return out;
    },
    setVerifiedMem(id, v) { v ? memVer.add(id) : memVer.delete(id); },
    async get(id, name) {
      if (useDb(id)) { const rows = await supa.rpc('get_progress', { p_ids: [id] }); return rows && rows[0] ? fromRow(rows[0]) : view({ off: { xp: 0, pts: 0, m: 0 }, on: { xp: 0, pts: 0, m: 0 } }); }
      return view(slot(id, name));
    },
    async getFull(id, name) { const [v, g] = [await this.verified([id]), await this.get(id, name)]; return Object.assign({ verified: v.has(id) }, g); },
    // ranking: só quem tem ao menos 1 partida válida NA modalidade aparece. Ordem: pontos, depois XP, depois ID (estável).
    async ranking(kind, limit = 100, meId = null) {
      const k = KIND[kind]; if (!k) throw new Error('kind');
      limit = Math.max(1, Math.min(100, limit | 0));
      if (supa.enabled) {
        const rows = (await supa.rpc('get_ranking', { p_kind: k, p_limit: limit, p_me: UUID.test(meId || '') ? meId : null })) || [];
        const mk = r => ({ pos: +r.pos, id: r.id, name: r.nickname, code: r.player_code, level: R.levelOf(+r.xp), points: +r.points, rank: R.rankOf(+r.points, +r.matches || 1) });
        const list = rows.filter(r => !r.is_me_extra).map(mk), me = rows.find(r => r.is_me_extra), meRow = me ? mk(me) : (list.find(r => r.id === meId) || null);
        const vs = await this.verified(list.map(r => r.id).concat(meRow ? [meRow.id] : [])); for (const r of list.concat(meRow ? [meRow] : [])) r.verified = vs.has(r.id); return { kind, rows: list, me: meRow };
      }
      const all = [...mem.entries()].filter(([, p]) => p[k].m > 0).sort((a, b) => b[1][k].pts - a[1][k].pts || b[1][k].xp - a[1][k].xp || (a[0] < b[0] ? -1 : 1));
      const mk = ([id, p], i) => ({ pos: i + 1, id, name: p.name, code: p.code, level: R.levelOf(p[k].xp), points: p[k].pts, rank: R.rankOf(p[k].pts, p[k].m) });
      const rows = all.slice(0, limit).map(mk), mi = all.findIndex(([id]) => id === meId), meRow = mi >= 0 ? mk(all[mi], mi) : null;
      for (const r of rows.concat(meRow ? [meRow] : [])) r.verified = memVer.has(r.id); return { kind, rows, me: meRow };
    }
  };
};
