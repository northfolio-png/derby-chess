/* Chess rules and computer opponent. No dependencies.
   Works as a <script>, inside a Web Worker, and from Node (for the tests). */
(function (root) {
'use strict';

const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const F_EP = 1, F_CASTLE = 2, F_DOUBLE = 4;

// A move is one integer: from | to<<7 | promotion<<14 | flags<<17
const mFrom = m => m & 127, mTo = m => (m >> 7) & 127, mPromo = m => (m >> 14) & 7, mFlags = m => m >> 17;
const mk = (f, t, p, fl) => f | (t << 7) | (p << 14) | (fl << 17);

const KNIGHT = [33, 31, 18, 14, -33, -31, -18, -14];
const DIAG = [17, 15, -17, -15], ORTH = [16, 1, -16, -1], ALL = DIAG.concat(ORTH);

// Castling rights: 1 = white king side, 2 = white queen side, 4/8 = black
const RIGHTS = new Uint8Array(128).fill(15);
RIGHTS[0] = 13; RIGHTS[7] = 14; RIGHTS[4] = 12; RIGHTS[0x70] = 7; RIGHTS[0x77] = 11; RIGHTS[0x74] = 3;

// Position fingerprints, from a fixed seed so results are repeatable
let seed = 0x2F6E2B1;
const rnd32 = () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) | 0;
};
const table = n => Int32Array.from({ length: n }, rnd32);
const ZL = table(13 * 128), ZH = table(13 * 128), CL = table(16), CH = table(16), EL = table(8), EH = table(8);
const TL = rnd32(), TH = rnd32();

class Game {
  constructor(fen) { this.load(fen || START); }

  load(fen) {
    const [rows, turn, cast, ep, half] = fen.split(' ');
    this.b = new Int8Array(128);
    this.kings = [0, 0];               // [white, black]
    rows.split('/').forEach((row, i) => {
      let f = 0;
      for (const c of row) {
        if (c >= '1' && c <= '8') { f += +c; continue; }
        const t = ' pnbrqk'.indexOf(c.toLowerCase()), s = (7 - i) * 16 + f++;
        this.b[s] = c === c.toLowerCase() ? -t : t;
        if (t === K) this.kings[this.b[s] > 0 ? 0 : 1] = s;
      }
    });
    this.turn = turn === 'b' ? -1 : 1;
    this.cast = 0;
    for (const c of cast || '-') this.cast |= { K: 1, Q: 2, k: 4, q: 8 }[c] || 0;
    this.ep = ep && ep !== '-' ? sq(ep) : -1;
    this.half = +half || 0;
    this.moves = [];
    this.undoStack = [];
    this.lo = this.hi = 0;
    for (let s = 0; s < 128; s++) if (!(s & 0x88) && this.b[s]) this.tog(this.b[s], s);
    this.lo ^= CL[this.cast]; this.hi ^= CH[this.cast];
    if (this.ep >= 0) { this.lo ^= EL[this.ep & 7]; this.hi ^= EH[this.ep & 7]; }
    if (this.turn < 0) { this.lo ^= TL; this.hi ^= TH; }
    this.keys = [this.key()];
  }

  clone() { const g = new Game(); Object.assign(g, this);
    g.b = this.b.slice(); g.kings = this.kings.slice(); g.moves = this.moves.slice();
    g.undoStack = this.undoStack.slice(); g.keys = this.keys.slice(); return g; }

  key() { return (this.hi & 0x1FFFFF) * 4294967296 + (this.lo >>> 0); }
  tog(p, s) { const i = (p + 6) * 128 + s; this.lo ^= ZL[i]; this.hi ^= ZH[i]; }

  attacked(s, by) {                    // is square s attacked by side `by`?
    const b = this.b;
    let t = s - 16 * by;
    if (!((t - 1) & 0x88) && b[t - 1] === P * by) return true;
    if (!((t + 1) & 0x88) && b[t + 1] === P * by) return true;
    for (const d of KNIGHT) if (!((s + d) & 0x88) && b[s + d] === N * by) return true;
    for (let i = 0; i < 8; i++) {
      const d = ALL[i], slider = i < 4 ? B : R;
      t = s + d;
      if (!(t & 0x88) && b[t] === K * by) return true;
      while (!(t & 0x88)) {
        const p = b[t] * by;
        if (p) { if (p === slider || p === Q) return true; break; }
        t += d;
      }
    }
    return false;
  }

  inCheck(side = this.turn) { return this.attacked(this.kings[side > 0 ? 0 : 1], -side); }

  pseudo(capsOnly) {
    const b = this.b, me = this.turn, out = [];
    for (let s = 0; s < 120; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = b[s] * me;
      if (p <= 0) continue;
      if (p === P) {
        const last = me > 0 ? 7 : 0, fwd = s + 16 * me;
        const add = (t, fl) => {
          if (t >> 4 === last) { out.push(mk(s, t, Q, 0)); if (!capsOnly) out.push(mk(s, t, N, 0), mk(s, t, R, 0), mk(s, t, B, 0)); }
          else out.push(mk(s, t, 0, fl));
        };
        if (!(fwd & 0x88) && !b[fwd]) {
          if (!capsOnly || fwd >> 4 === last) add(fwd, 0);
          if (!capsOnly && s >> 4 === (me > 0 ? 1 : 6) && !b[fwd + 16 * me]) add(fwd + 16 * me, F_DOUBLE);
        }
        for (const t of [fwd - 1, fwd + 1]) {
          if (t & 0x88) continue;
          if (b[t] * me < 0) add(t, 0); else if (t === this.ep) add(t, F_EP);
        }
      } else {
        const dirs = p === N ? KNIGHT : p === B ? DIAG : p === R ? ORTH : ALL, slide = p !== N && p !== K;
        for (let i = 0; i < dirs.length; i++) {
          let t = s + dirs[i];
          while (!(t & 0x88)) {
            const c = b[t] * me;
            if (c > 0) break;
            if (c < 0) { out.push(mk(s, t, 0, 0)); break; }
            if (!capsOnly) out.push(mk(s, t, 0, 0));
            if (!slide) break;
            t += dirs[i];
          }
        }
        if (p === K && !capsOnly) {
          const r = me > 0 ? this.cast : this.cast >> 2;
          if (r & 1 && !b[s + 1] && !b[s + 2] && !this.attacked(s, -me) && !this.attacked(s + 1, -me)) out.push(mk(s, s + 2, 0, F_CASTLE));
          if (r & 2 && !b[s - 1] && !b[s - 2] && !b[s - 3] && !this.attacked(s, -me) && !this.attacked(s - 1, -me)) out.push(mk(s, s - 2, 0, F_CASTLE));
        }
      }
    }
    return out;
  }

  // Plays a move. Returns false (and changes nothing) if it leaves the king in check.
  make(m) {
    const b = this.b, me = this.turn, f = mFrom(m), t = mTo(m), fl = mFlags(m), p = b[f];
    const capSq = fl & F_EP ? t - 16 * me : t, cap = b[capSq];
    this.undoStack.push([m, cap, this.cast, this.ep, this.half, this.lo, this.hi]);
    if (cap) { this.tog(cap, capSq); b[capSq] = 0; }
    this.tog(p, f); b[f] = 0;
    const np = mPromo(m) ? mPromo(m) * me : p;
    b[t] = np; this.tog(np, t);
    if (p === K * me) this.kings[me > 0 ? 0 : 1] = t;
    if (fl & F_CASTLE) {
      const rf = t > f ? t + 1 : t - 2, rt = t > f ? t - 1 : t + 1;
      b[rt] = b[rf]; b[rf] = 0; this.tog(R * me, rf); this.tog(R * me, rt);
    }
    if (this.ep >= 0) { this.lo ^= EL[this.ep & 7]; this.hi ^= EH[this.ep & 7]; }
    this.ep = -1;
    // Only record en passant when a pawn could take, so repetitions are counted properly
    if (fl & F_DOUBLE && ((!((t - 1) & 0x88) && b[t - 1] === -me) || (!((t + 1) & 0x88) && b[t + 1] === -me))) {
      this.ep = t - 16 * me; this.lo ^= EL[this.ep & 7]; this.hi ^= EH[this.ep & 7];
    }
    const nc = this.cast & RIGHTS[f] & RIGHTS[t];
    if (nc !== this.cast) { this.lo ^= CL[this.cast] ^ CL[nc]; this.hi ^= CH[this.cast] ^ CH[nc]; this.cast = nc; }
    this.half = cap || p === P * me ? 0 : this.half + 1;
    this.turn = -me; this.lo ^= TL; this.hi ^= TH;
    this.moves.push(m); this.keys.push(this.key());
    if (this.inCheck(me)) { this.undo(); return false; }
    return true;
  }

  undo() {
    const [m, cap, cast, ep, half, lo, hi] = this.undoStack.pop();
    const b = this.b, me = -this.turn, f = mFrom(m), t = mTo(m), fl = mFlags(m);
    this.turn = me;
    b[f] = mPromo(m) ? P * me : b[t];
    b[t] = 0;
    if (cap) b[fl & F_EP ? t - 16 * me : t] = cap;
    if (b[f] === K * me) this.kings[me > 0 ? 0 : 1] = f;
    if (fl & F_CASTLE) { const rf = t > f ? t + 1 : t - 2, rt = t > f ? t - 1 : t + 1; b[rf] = b[rt]; b[rt] = 0; }
    this.cast = cast; this.ep = ep; this.half = half; this.lo = lo; this.hi = hi;
    this.moves.pop(); this.keys.pop();
    return m;
  }

  makeNull() {
    this.undoStack.push([0, 0, this.cast, this.ep, this.half, this.lo, this.hi]);
    if (this.ep >= 0) { this.lo ^= EL[this.ep & 7]; this.hi ^= EH[this.ep & 7]; this.ep = -1; }
    this.turn = -this.turn; this.lo ^= TL; this.hi ^= TH; this.half = 0;
    this.moves.push(0); this.keys.push(this.key());
  }
  undoNull() {
    const u = this.undoStack.pop();
    this.ep = u[3]; this.half = u[4]; this.lo = u[5]; this.hi = u[6]; this.turn = -this.turn;
    this.moves.pop(); this.keys.pop();
  }

  legal() { return this.pseudo(false).filter(m => this.make(m) && (this.undo(), true)); }

  repeats() {
    const k = this.keys, n = k.length - 1; let c = 0;
    for (let i = n - 2; i >= 0 && i >= n - this.half; i -= 2) if (k[i] === k[n]) c++;
    return c;
  }

  insufficient() {
    let minors = 0;
    for (let s = 0; s < 120; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = Math.abs(this.b[s]);
      if (p === P || p === R || p === Q) return false;
      if (p === N || p === B) minors++;
    }
    return minors < 2;
  }

  // null while the game is on, else {winner: 1 | -1 | 0, reason}
  result() {
    if (!this.legal().length) return this.inCheck() ? { winner: -this.turn, reason: 'checkmate' } : { winner: 0, reason: 'stalemate' };
    if (this.insufficient()) return { winner: 0, reason: 'not enough pieces left to win' };
    if (this.repeats() >= 2) return { winner: 0, reason: 'the same position three times' };
    if (this.half >= 100) return { winner: 0, reason: '50 moves each without a capture or pawn move' };
    return null;
  }
}

const sq = n => (n.charCodeAt(1) - 49) * 16 + n.charCodeAt(0) - 97;
const name = s => 'abcdefgh'[s & 7] + ((s >> 4) + 1);

/* ---------- Judging a position ---------- */
const VAL = [0, 100, 320, 330, 500, 900, 0];
// Square bonuses, seen from White's side with rank 8 on the top row
const T = {
  1: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  2: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  3: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  4: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  5: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  6: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
  7: [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50]
};
const PST = Array.from({ length: 8 }, (_, p) => {
  const a = new Int16Array(128);
  if (T[p]) for (let s = 0; s < 128; s++) if (!(s & 0x88)) a[s] = T[p][(7 - (s >> 4)) * 8 + (s & 7)];
  return a;
});
const PASSED = [0, 5, 10, 20, 40, 70, 120, 0];
const wMin = new Int8Array(10), bMax = new Int8Array(10), wCnt = new Int8Array(10), bCnt = new Int8Array(10);

function evaluate(g) {
  const b = g.b;
  let mat = 0, pos = 0, phase = 0, wb = 0, bb = 0;
  wMin.fill(9); bMax.fill(-1); wCnt.fill(0); bCnt.fill(0);
  for (let s = 0; s < 120; s++) {
    if (s & 0x88) { s += 7; continue; }
    const p = b[s];
    if (p === P) { const f = (s & 7) + 1; wCnt[f]++; if (s >> 4 < wMin[f]) wMin[f] = s >> 4; }
    else if (p === -P) { const f = (s & 7) + 1; bCnt[f]++; if (s >> 4 > bMax[f]) bMax[f] = s >> 4; }
  }
  for (let s = 0; s < 120; s++) {
    if (s & 0x88) { s += 7; continue; }
    const p = b[s];
    if (!p) continue;
    const a = p < 0 ? -p : p, side = p < 0 ? -1 : 1;
    if (a === K) continue;
    const f = (s & 7) + 1, r = s >> 4;
    mat += side * VAL[a];
    pos += side * PST[a][p > 0 ? s : s ^ 0x70];
    if (a === P) {
      if (p > 0) {
        if (r >= bMax[f] && r >= bMax[f - 1] && r >= bMax[f + 1]) pos += PASSED[r];
        if (!wCnt[f - 1] && !wCnt[f + 1]) pos -= 12;
      } else {
        if (r <= wMin[f] && r <= wMin[f - 1] && r <= wMin[f + 1]) pos -= PASSED[7 - r];
        if (!bCnt[f - 1] && !bCnt[f + 1]) pos += 12;
      }
      continue;
    }
    phase += a === Q ? 4 : a === R ? 2 : 1;
    if (a === B) { if (p > 0) wb++; else bb++; }
    if (a === R) { const own = p > 0 ? wCnt : bCnt, opp = p > 0 ? bCnt : wCnt; if (!own[f]) pos += side * (opp[f] ? 10 : 20); }
    if (a === B || a === R) {           // room to move
      const d = a === B ? DIAG : ORTH; let n = 0;
      for (let i = 0; i < 4; i++) { let t = s + d[i]; while (!(t & 0x88)) { n++; if (b[t]) break; t += d[i]; } }
      pos += side * n * (a === B ? 4 : 2);
    }
  }
  for (let f = 1; f < 9; f++) { if (wCnt[f] > 1) pos -= 12 * (wCnt[f] - 1); if (bCnt[f] > 1) pos += 12 * (bCnt[f] - 1); }
  if (wb > 1) pos += 30;
  if (bb > 1) pos -= 30;
  if (phase > 24) phase = 24;
  const wk = g.kings[0], bk = g.kings[1];
  let mid = PST[6][wk] - PST[6][bk ^ 0x70], end = PST[7][wk] - PST[7][bk ^ 0x70];
  // Pawn cover in front of each king
  for (let d = -1; d < 2; d++) {
    const w = wk + 16 + d, x = bk - 16 + d;
    if (!(w & 0x88) && b[w] === P) mid += 10;
    if (!(x & 0x88) && b[x] === -P) mid -= 10;
  }
  if (phase < 10 && Math.abs(mat) > 300) {  // winning endgame: push the bare king to the edge
    const s = mat > 0 ? 1 : -1, l = mat > 0 ? bk : wk;
    const centre = Math.abs((l & 7) * 2 - 7) + Math.abs((l >> 4) * 2 - 7);
    const gap = Math.abs((wk & 7) - (bk & 7)) + Math.abs((wk >> 4) - (bk >> 4));
    end += s * (centre * 6 + (14 - gap) * 5);
  }
  const score = mat + pos + ((mid * phase + end * (24 - phase)) / 24 | 0);
  return (g.turn > 0 ? score : -score) + 8;
}

/* ---------- Looking ahead ---------- */
const MATE = 30000, INF = 32000, TT_SIZE = 1 << 19, STOP = { stop: true };
let tt = null;
const newTT = () => ({ k: new Float64Array(TT_SIZE), m: new Int32Array(TT_SIZE), s: new Int16Array(TT_SIZE), d: new Int8Array(TT_SIZE), f: new Uint8Array(TT_SIZE) });

class Search {
  constructor(game, ms) {
    this.g = game.clone(); this.nodes = 0; this.end = ms ? Date.now() + ms : Infinity;
    this.killers = Array.from({ length: 128 }, () => [0, 0]);
    this.hist = new Int32Array(1 << 14);
    if (!tt) tt = newTT();
  }
  tick() { if ((++this.nodes & 1023) === 0 && Date.now() > this.end) throw STOP; }

  order(list, ttMove, ply) {
    const b = this.g.b, k = this.killers[ply], sc = new Array(list.length);
    for (let i = 0; i < list.length; i++) {
      const m = list[i], v = Math.abs(b[mTo(m)]);
      sc[i] = m === ttMove ? 1e8 : v || mPromo(m) ? 1e7 + (VAL[v] + VAL[mPromo(m)]) * 10 - Math.abs(b[mFrom(m)])
        : m === k[0] ? 9e6 : m === k[1] ? 8e6 : this.hist[m & 16383];
    }
    return sc;
  }
  static pick(list, sc, i) {
    let j = i;
    for (let k = i + 1; k < list.length; k++) if (sc[k] > sc[j]) j = k;
    const m = list[j], s = sc[j]; list[j] = list[i]; sc[j] = sc[i]; list[i] = m; sc[i] = s;
    return m;
  }

  quiet(alpha, beta, ply) {             // settle captures before judging
    this.tick();
    const g = this.g, stand = evaluate(g);
    if (stand >= beta || ply > 100) return stand;
    if (stand > alpha) alpha = stand;
    let best = stand;
    const list = g.pseudo(true), sc = this.order(list, 0, ply);
    for (let i = 0; i < list.length; i++) {
      const m = Search.pick(list, sc, i);
      if (stand + VAL[Math.abs(g.b[mTo(m)])] + (mPromo(m) ? 800 : 0) + 200 < alpha && !(mFlags(m) & F_EP)) continue;
      if (!g.make(m)) continue;
      const v = -this.quiet(-beta, -alpha, ply + 1);
      g.undo();
      if (v > best) { best = v; if (v > alpha) { alpha = v; if (v >= beta) break; } }
    }
    return best;
  }

  look(depth, alpha, beta, ply, canNull) {
    const g = this.g;
    if (ply && (g.half >= 100 || g.repeats() || g.insufficient())) {
      if (g.half >= 100 && g.inCheck() && !g.legal().length) return -MATE + ply;
      return 0;
    }
    const check = g.inCheck();
    if (check && ply < 60) depth++;
    if (depth <= 0) return this.quiet(alpha, beta, ply);
    this.tick();
    if (ply > 100) return evaluate(g);

    const key = g.key(), idx = g.lo & (TT_SIZE - 1), pv = beta - alpha > 1;
    let ttMove = 0;
    if (tt.k[idx] === key) {
      ttMove = tt.m[idx];
      if (ply && !pv && tt.d[idx] >= depth) {
        let s = tt.s[idx]; const f = tt.f[idx];
        if (s > MATE - 200) s -= ply; else if (s < -MATE + 200) s += ply;
        if (f === 1 || (f === 2 && s >= beta) || (f === 3 && s <= alpha)) return s;
      }
    }
    if (canNull && !check && !pv && depth >= 3 && this.hasPieces() && evaluate(g) >= beta) {
      g.makeNull();
      const v = -this.look(depth - 3, -beta, -beta + 1, ply + 1, false);
      g.undoNull();
      if (v >= beta) return v > MATE - 200 ? beta : v;
    }
    const a0 = alpha, list = g.pseudo(false), sc = this.order(list, ttMove, ply);
    let best = -INF, bestMove = 0, n = 0;
    for (let i = 0; i < list.length; i++) {
      const m = Search.pick(list, sc, i), calm = sc[i] < 8e6;
      if (!g.make(m)) continue;
      n++;
      let v;
      if (n === 1) v = -this.look(depth - 1, -beta, -alpha, ply + 1, true);
      else {
        const cut = depth >= 3 && n > 4 && calm && !check && !g.inCheck() ? (n > 12 ? 2 : 1) : 0;
        v = -this.look(depth - 1 - cut, -alpha - 1, -alpha, ply + 1, true);
        if (v > alpha && (cut || v < beta)) v = -this.look(depth - 1, -beta, -alpha, ply + 1, true);
      }
      g.undo();
      if (v > best) {
        best = v; bestMove = m;
        if (!ply) { this.best = m; this.score = v; }
        if (v > alpha) {
          alpha = v;
          if (v >= beta) {
            if (!g.b[mTo(m)]) {
              const k = this.killers[ply];
              if (k[0] !== m) { k[1] = k[0]; k[0] = m; }
              this.hist[m & 16383] = Math.min(7e6, this.hist[m & 16383] + depth * depth);
            }
            break;
          }
        }
      }
    }
    if (!n) return check ? -MATE + ply : 0;
    tt.k[idx] = key; tt.m[idx] = bestMove; tt.d[idx] = depth;
    tt.s[idx] = best > MATE - 200 ? best + ply : best < -MATE + 200 ? best - ply : best;
    tt.f[idx] = best >= beta ? 2 : best <= a0 ? 3 : 1;
    return best;
  }

  hasPieces() {
    const b = this.g.b, me = this.g.turn;
    for (let s = 0; s < 120; s++) { if (s & 0x88) { s += 7; continue; } const p = b[s] * me; if (p > P && p < K) return true; }
    return false;
  }

  think(maxDepth) {
    let move = this.g.legal()[0], depth = 0;
    try {
      for (let d = 1; d <= maxDepth; d++) {
        this.best = 0;
        this.look(d, -INF, INF, 0, false);
        move = this.best; depth = d;
        if (Math.abs(this.score) > MATE - 200) break;
      }
    } catch (e) { if (e !== STOP) throw e; if (this.best) move = this.best; }
    return { move, depth, nodes: this.nodes, score: this.score };
  }

  rate(depth) {                         // a score for every legal move
    return this.g.legal().map(m => {
      this.g.make(m);
      const s = -this.look(depth - 1, -INF, INF, 1, false);
      this.g.undo();
      return { m, s };
    });
  }
}

/* ---------- The six divisions ----------
   depth: how many moves ahead   wobble: how loosely it judges (100 = a pawn)
   slip: chance of playing any old move   ms: thinking time limit */
const LEVELS = [
  { name: 'Sunday League',    blurb: 'Makes plenty of mistakes',    depth: 1, wobble: 160, slip: 0.30 },
  { name: 'Non-League',       blurb: 'Spots the simple captures',   depth: 1, wobble: 70,  slip: 0.12 },
  { name: 'League Two',       blurb: 'Looks a couple of moves ahead', depth: 2, wobble: 40, slip: 0.04 },
  { name: 'Championship',     blurb: 'Solid, punishes mistakes',    depth: 3, wobble: 15,  slip: 0 },
  { name: 'Premier League',   blurb: 'Strong for a casual player',  depth: 5, wobble: 0,   slip: 0, ms: 2500 },
  { name: 'Champions League', blurb: 'Full strength, thinks longest', depth: 40, wobble: 0, slip: 0, ms: 4000 }
];

function choose(game, level, random = Math.random, ms) {
  let L = LEVELS[level];
  if (!L.wobble && game.moves.length < 6) L = { depth: 3, wobble: 12, slip: 0 };  // vary the openings
  if (!L.wobble) return new Search(game, ms || L.ms).think(L.depth).move;
  const legal = game.legal();
  if (random() < L.slip) return legal[Math.floor(random() * legal.length)];
  let best = null, top = -Infinity;
  for (const r of new Search(game).rate(L.depth)) {
    const s = r.s + (random() + random() - 1) * 2 * L.wobble;
    if (s > top) { top = s; best = r.m; }
  }
  return best;
}
const hint = game => new Search(game, 1200).think(8).move;

const api = { Game, Search, LEVELS, choose, hint, evaluate, sq, name, mFrom, mTo, mPromo, mFlags, P, N, B, R, Q, K, F_EP, F_CASTLE,
  forget() { tt = null; } };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Chess = api;
})(typeof self !== 'undefined' ? self : this);
