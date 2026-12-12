// Previsão do jogador local + interpolação dos outros jogadores. Mesmo arquivo no cliente (mp.js) e nos testes.
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else root.A32Netcode = f(); })(this, function () {
  // PREVISÃO COM RECONCILIAÇÃO POR NÚMERO DE ENTRADA.
  // O servidor devolve "ack" (última entrada que ele já processou). O cliente volta ao estado do servidor e REPETE só as entradas
  // que o servidor ainda não viu. Como servidor e cliente usam o mesmo passo (Mini.stepPlayer), o resultado coincide e não há "puxão".
  // (O jeito antigo comparava a posição de agora com a do servidor de ~100 ms atrás e empurrava o jogador para trás.)
  class Predictor {
    constructor(Mini) { this.M = Mini; this.seq = 0; this.pend = []; this.s = { x: 0, z: 0, y: 0, vy: 0, cr: 0, ad: 0, run: 0, yaw: 0, pitch: 0, jseen: 0 }; this.prev = { x: 0, z: 0, y: 0 }; this.err = { x: 0, z: 0, y: 0 }; }
    reset(st) { Object.assign(this.s, st); this.prev = { x: this.s.x, z: this.s.z, y: this.s.y }; this.err = { x: 0, z: 0, y: 0 }; this.pend = []; }
    step(inp, ctx) { this.prev = { x: this.s.x, z: this.s.z, y: this.s.y }; const m = Object.assign({}, inp, { seq: ++this.seq }); this.M.stepPlayer(this.s, m, ctx); this.pend.push(m); if (this.pend.length > 240) this.pend.shift(); return m; }
    reconcile(srv, ctx) {
      const s = this.s, bx = s.x, bz = s.z, by = s.y; this.pend = this.pend.filter(m => m.seq > srv.ack);
      Object.assign(s, { x: srv.x, z: srv.z, y: srv.y, vy: srv.vy, cr: srv.cr, ad: srv.ad, run: srv.run, jseen: srv.jseen });
      let px = s.x, pz = s.z, py = s.y; for (const m of this.pend) { px = s.x; pz = s.z; py = s.y; this.M.stepPlayer(s, m, ctx); }
      this.prev = { x: px, z: pz, y: py };
      const dx = s.x - bx, dz = s.z - bz, dy = s.y - by, d = Math.hypot(dx, dz);
      if (d > 3) this.err = { x: 0, z: 0, y: 0 };               // divergência grande de verdade (ex.: empurrão do servidor): aceita a posição nova
      else { this.err.x -= dx; this.err.z -= dz; this.err.y -= dy; } // pequena: o desenho continua onde estava e a diferença some suavemente
      return d;
    }
    decay(dt) { const k = Math.exp(-dt * 12); this.err.x *= k; this.err.z *= k; this.err.y *= k; }
    view(alpha) { const a = Math.max(0, Math.min(1, alpha)), p = this.prev, s = this.s; return { x: p.x + (s.x - p.x) * a + this.err.x, z: p.z + (s.z - p.z) * a + this.err.z, y: Math.max(0, p.y + (s.y - p.y) * a + this.err.y) }; }
  }
  // INTERPOLAÇÃO dos outros jogadores: desenha ~100 ms no passado, entre dois snapshots reais (sem "perseguir" o último).
  class Interp {
    constructor(delay) { this.delay = delay == null ? 100 : delay; this.buf = []; this.win = []; this.off = 0; }
    push(n, arrival, data) {
      this.win.push(arrival - n * 50); if (this.win.length > 40) this.win.shift(); this.off = Math.min.apply(null, this.win); // relógio do servidor estimado pelo pacote mais rápido
      if (this.buf.length && n <= this.buf[this.buf.length - 1].n) return; this.buf.push({ n, t: n * 50, d: data }); if (this.buf.length > 60) this.buf.shift();
    }
    sample(now) {
      const b = this.buf; if (!b.length) return null; const rt = now - this.off - this.delay;
      if (rt <= b[0].t) return { a: b[0].d, b: b[0].d, k: 0 }; if (rt >= b[b.length - 1].t) return { a: b[b.length - 1].d, b: b[b.length - 1].d, k: 0 };
      for (let i = b.length - 2; i >= 0; i--) if (b[i].t <= rt) return { a: b[i].d, b: b[i + 1].d, k: (rt - b[i].t) / (b[i + 1].t - b[i].t) };
      return { a: b[0].d, b: b[0].d, k: 0 };
    }
  }
  const lerp = (a, b, k) => a + (b - a) * k;
  const lerpAng = (a, b, k) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return a + d * k; };
  return { Predictor, Interp, lerp, lerpAng };
});
