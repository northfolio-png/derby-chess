'use strict';
const { Game, LEVELS, mFrom, mTo, mPromo, mFlags, F_CASTLE, F_EP, name: sqName } = Chess;
const $ = id => document.getElementById(id);
const WORD = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
const TEAM = { spurs: 'Spurs', arsenal: 'Arsenal' };
const other = t => t === 'spurs' ? 'arsenal' : 'spurs';

/* ---------- Saved on the phone ---------- */
const KEY = 'derby-chess';
const S = Object.assign({ team: 'spurs', first: 'me', level: 0, wins: { spurs: 0, arsenal: 0, draws: 0 }, beaten: [],
  sound: true, dots: true, classic: false, match: null }, (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } })());
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage full or blocked: play on */ } };

// S.match = { team, level, side: 1 if you move first else -1, moves: [], over }
let g = new Game(), sel = -1, legal = [], hintMove = 0, busy = false, worker = null, job = 0, shoutTimer;

const M = () => S.match;
const teamOf = side => side === M().side ? M().team : other(M().team);
const myTurn = () => M() && !M().over && g.turn === M().side;

/* ---------- Drawing ---------- */
const cells = [];
for (let i = 0; i < 64; i++) {
  const b = document.createElement('button');
  b.className = 'sq'; b.onclick = () => tap(+b.dataset.s);
  $('board').append(b); cells.push(b);
}
const cellOf = s => cells.find(c => +c.dataset.s === s);

function draw() {
  const m = M(), flip = m.side < 0, last = g.moves[g.moves.length - 1];
  const targets = new Set(sel >= 0 ? legal.filter(x => mFrom(x) === sel).map(mTo) : []);
  const chk = g.inCheck() ? g.kings[g.turn > 0 ? 0 : 1] : -1;
  cells.forEach((c, i) => {
    const row = i >> 3, col = i & 7, r = flip ? row : 7 - row, f = flip ? 7 - col : col, s = r * 16 + f, p = g.b[s];
    c.dataset.s = s;
    c.className = 'sq' + ((r + f) % 2 ? '' : ' dk') + (last !== undefined && (s === mFrom(last) || s === mTo(last)) ? ' last' : '')
      + (s === sel ? ' sel' : '') + (hintMove && (s === mFrom(hintMove) || s === mTo(hintMove)) ? ' hint' : '') + (s === chk ? ' chk' : '')
      + (S.dots && targets.has(s) ? ' can' + (p ? ' full' : '') : '');
    c.innerHTML = (col === 0 ? `<span class="co r">${r + 1}</span>` : '') + (row === 7 ? `<span class="co f">${'abcdefgh'[f]}</span>` : '')
      + (p ? ART(Math.abs(p), teamOf(Math.sign(p)), S.classic) : '');
    c.setAttribute('aria-label', sqName(s) + (p ? `, ${TEAM[teamOf(Math.sign(p))]} ${WORD[Math.abs(p)]}` : ', empty') + (targets.has(s) ? ', can move here' : ''));
  });
  $('sSpurs').textContent = S.wins.spurs; $('sArsenal').textContent = S.wins.arsenal;
  $('sDraws').textContent = S.wins.draws === 1 ? '1 draw' : `${S.wins.draws} draws`;
  side($('topSide'), -m.side, 'Computer', LEVELS[m.level].name);
  side($('botSide'), m.side, 'You', TEAM[m.team]);
  $('bUndo').disabled = !!m.over || !g.moves.some((_, i) => (i % 2 ? -1 : 1) === m.side);
  $('bHint').disabled = !myTurn() || busy;
}

function side(el, s, who, sub) {        // name, and what they have captured
  const got = [], worth = [0, 1, 3, 3, 5, 9]; let diff = 0;
  g.undoStack.forEach(u => { if (u[1] && Math.sign(u[1]) === -s) got.push(Math.abs(u[1])); });
  for (const p of g.b) if (p && Math.abs(p) < 6) diff += Math.sign(p) * s * worth[Math.abs(p)];
  got.sort((a, b) => b - a);
  el.innerHTML = `<span class="who">${who}<small>${sub}</small></span><span class="won" aria-label="Captured: ${got.map(p => WORD[p]).join(', ') || 'nothing'}">`
    + groupArt(got, teamOf(-s)) + (diff > 0 ? `<i>+${diff}</i>` : '') + '</span>';
}
const groupArt = (got, team) => got.length <= 7 ? got.map(p => ART(p, team, S.classic)).join('')
  : [5, 4, 3, 2, 1].map(t => { const n = got.filter(p => p === t).length; return n ? ART(t, team, S.classic) + (n > 1 ? `<small>${n}</small>` : '') : ''; }).join('&ensp;');

const say = t => { $('status').textContent = t; };
function shout(t) { const e = $('shout'); e.textContent = t; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); clearTimeout(shoutTimer); shoutTimer = setTimeout(() => e.classList.remove('on'), 1000); }

/* ---------- Playing ---------- */
function tap(s) {
  sound.wake();
  if (!myTurn() || busy) return;
  const mine = g.b[s] * M().side > 0;
  if (sel >= 0) {
    const opts = legal.filter(m => mFrom(m) === sel && mTo(m) === s);
    if (opts.length > 1) return pickPromo(opts);
    if (opts.length) return play(opts[0]);
  }
  if (mine && s !== sel) {
    sel = s;
    if (!legal.some(m => mFrom(m) === s)) say(g.inCheck() ? 'You’re in check. That piece can’t help' : `That ${WORD[Math.abs(g.b[s])]} can’t move just now`);
    else turnText();
  } else { sel = -1; turnText(); }
  draw();
}

function pickPromo(opts) {
  $('promoPick').replaceChildren(...[5, 4, 3, 2].map(t => {
    const b = document.createElement('button');
    b.innerHTML = ART(t, M().team, S.classic) + WORD[t][0].toUpperCase() + WORD[t].slice(1);
    b.onclick = () => { $('promo').close(); play(opts.find(m => mPromo(m) === t)); };
    return b;
  }));
  $('promo').showModal();
}

function play(m) {
  const f = mFrom(m), t = mTo(m), cap = g.b[t] || mFlags(m) & F_EP, mover = g.turn;
  const from = cellOf(f).getBoundingClientRect(), to = cellOf(t).getBoundingClientRect();
  g.make(m); M().moves = g.moves.slice(); sel = -1; hintMove = 0; legal = g.legal();
  const res = g.result();
  if (res) finish(res);
  save(); draw();
  const pc = cellOf(t).querySelector('.pc');  // slide the piece in from where it was
  pc.style.transform = `translate(${from.left - to.left}px,${from.top - to.top}px)`;
  pc.getBoundingClientRect(); pc.classList.add('mv'); pc.style.transform = '';
  if (cap) { shout('GOAL!'); sound.goal(mover === M().side); } else sound.kick();
  if (res) { sound.whistle(3); say('Full time'); setTimeout(() => { if (M().over) showFull(); }, 1300); return; }
  if (g.inCheck()) sound.whistle(1);
  turnText(mover !== M().side ? m : 0);
  if (!myTurn()) reply();
}

function turnText(m) {
  if (M().over) return say('Full time');
  if (!myTurn()) return say('Computer is thinking…');
  if (g.inCheck()) return say('Check! Protect your king');
  if (m) {
    const p = mPromo(m) ? 1 : Math.abs(g.b[mTo(m)]);
    return say(mFlags(m) & F_CASTLE ? 'Computer castled. Your turn' : `Computer: ${WORD[p]} to ${sqName(mTo(m))}. Your turn`);
  }
  say('Your turn');
}

function ask(data, done) {               // the thinking happens off the main thread
  const id = ++job;
  if (!worker) { worker = new Worker('worker.js'); }
  worker.onmessage = e => { if (e.data.id === job) { busy = false; done(e.data.move); } };
  worker.onerror = () => { worker = null; busy = false; if (id === job) done(Chess.choose(g, Math.min(M().level, 3))); };
  busy = true;
  worker.postMessage({ id, moves: g.moves, level: M().level, ...data });
}
function halt() { job++; if (busy && worker) { worker.terminate(); worker = null; } busy = false; }

function reply() {
  const t0 = Date.now(), at = g.moves.length, m0 = M();
  ask({}, move => {
    busy = true; const mine = job;
    setTimeout(() => { if (mine !== job || M() !== m0 || g.moves.length !== at) return; busy = false; play(move); }, Math.max(0, 750 - (Date.now() - t0)));
  });
  draw();
}

function finish(res) {
  const m = M(), won = res.winner === m.side;
  m.over = { winner: res.winner, reason: res.reason, promoted: won && !S.beaten.includes(m.level) };
  if (res.winner) S.wins[teamOf(res.winner)]++; else S.wins.draws++;
  if (won) { if (!S.beaten.includes(m.level)) S.beaten.push(m.level); S.level = Math.min(5, m.level + 1); }
}

function showFull() {
  const m = M(), o = m.over, won = o.winner === m.side;
  $('fullWho').textContent = !o.winner ? 'It’s a draw' : won ? 'You win!' : `${TEAM[teamOf(o.winner)]} win`;
  const n = Math.ceil(g.moves.length / 2);
  $('fullWhy').textContent = o.reason === 'checkmate' ? `Checkmate in ${n} ${n === 1 ? 'move' : 'moves'}.`
    : o.reason === 'stalemate' ? 'Stalemate: no legal move, but no check either.' : `Drawn: ${o.reason}.`;
  $('fullUp').hidden = !won;
  $('fullUp').textContent = m.level === 5 ? 'Champions of Europe! You’ve beaten the top level.' : `Promoted! Next up: ${LEVELS[Math.min(5, m.level + 1)].name}.`;
  $('fullNext').textContent = won && m.level < 5 ? `Play ${LEVELS[m.level + 1].name}` : 'Play again';
  if (!$('full').open) $('full').showModal();
}

function kickOff() {
  halt();
  const side = S.first === 'me' ? 1 : S.first === 'cpu' ? -1 : Math.random() < .5 ? 1 : -1;
  S.match = { team: S.team, level: S.level, side, moves: [], over: null };
  save(); resume(); setTimeout(() => sound.whistle(1), 700);
  if (S.first === 'toss') say(side > 0 ? 'You won the toss. You go first' : 'Computer won the toss');
}

function resume() {
  g = new Game(); for (const m of M().moves) g.make(m);
  sel = -1; hintMove = 0; legal = g.legal(); draw(); turnText();
  if (!M().over && !myTurn()) reply();
}

function undo() {
  halt();
  do g.undo(); while (g.turn !== M().side);
  M().moves = g.moves.slice(); save();
  sel = -1; hintMove = 0; legal = g.legal(); draw(); say('Taken back. Your turn');
}

function hint() {
  if (!myTurn() || busy) return;
  sel = -1; say('Having a look…');
  ask({ hint: true }, m => { hintMove = m; draw(); say(`Try ${WORD[Math.abs(g.b[mFrom(m)])]} to ${sqName(mTo(m))}`); });
  draw();
}

/* ---------- Menus ---------- */
$('levels').innerHTML = LEVELS.map((l, i) => `<label><input type="radio" name="level" value="${i}"><span class="n">${i + 1}</span><span><strong>${l.name}</strong><small>${l.blurb}</small></span><span class="beat"></span></label>`).join('');
$('tSpurs').innerHTML = ART(2, 'spurs'); $('tArsenal').innerHTML = ART(4, 'arsenal');

function openSetup() {
  for (const k of ['team', 'first', 'level']) document.querySelector(`#setup input[name=${k}][value="${S[k]}"]`).checked = true;
  document.querySelectorAll('#levels .beat').forEach((e, i) => { e.textContent = S.beaten.includes(i) ? 'Beaten' : ''; });
  const live = M() && !M().over && M().moves.length > 0;
  $('setupNote').hidden = !live; $('setupNote').textContent = 'Kicking off again ends the match you’re playing. It won’t count.';
  $('setupBack').hidden = !M();
  $('setup').showModal(); $('setup').scrollTop = 0;
}
$('setup').addEventListener('cancel', e => { if (!M()) e.preventDefault(); });
$('setup').querySelector('form').onsubmit = e => e.preventDefault();
$('kick').onclick = () => {
  sound.wake();
  const v = k => document.querySelector(`#setup input[name=${k}]:checked`).value;
  S.team = v('team'); S.first = v('first'); S.level = +v('level');
  $('setup').close(); kickOff();
};
$('setupBack').onclick = () => $('setup').close();
$('bNew').onclick = openSetup; $('bUndo').onclick = undo; $('bHint').onclick = () => { sound.wake(); hint(); };
$('fullNext').onclick = () => { sound.wake(); $('full').close(); kickOff(); };
$('fullSetup').onclick = () => { $('full').close(); openSetup(); };
$('fullLook').onclick = () => $('full').close();
$('bMore').onclick = () => {
  $('oSound').checked = S.sound; $('oDots').checked = S.dots; $('oClassic').checked = S.classic;
  $('installTip').hidden = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  $('more').showModal();
};
for (const [id, k] of [['oSound', 'sound'], ['oDots', 'dots'], ['oClassic', 'classic']]) $(id).onchange = e => { S[k] = e.target.checked; save(); draw(); };
$('moreDone').onclick = () => $('more').close();

/* ---------- Sounds, made on the spot so there is nothing to download ---------- */
const sound = (() => {
  let ac, noise;
  // Starting audio can stall a phone for a moment, so let the screen update first
  const wake = () => { if (S.sound && !(ac && ac.state === 'running')) setTimeout(start, 250); };
  const start = () => {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state !== 'running') ac.resume();
      if (!noise) { noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    } catch { ac = null; }
  };
  const on = () => S.sound && ac && ac.state === 'running';
  const env = (t, peak, up, len) => { const v = ac.createGain(); v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(peak, t + up); v.gain.exponentialRampToValueAtTime(0.0001, t + len); v.connect(ac.destination); return v; };
  return {
    wake,
    kick() { if (!on()) return; const t = ac.currentTime, o = ac.createOscillator(); o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(55, t + .1); o.connect(env(t, .5, .004, .15)); o.start(t); o.stop(t + .16); },
    goal(mine) { if (!on()) return; this.kick(); const t = ac.currentTime + .05, n = ac.createBufferSource(), f = ac.createBiquadFilter(); n.buffer = noise; f.type = 'bandpass'; f.frequency.setValueAtTime(mine ? 600 : 320, t); f.frequency.linearRampToValueAtTime(mine ? 1000 : 260, t + .4); f.Q.value = .8; n.connect(f); f.connect(env(t, mine ? .45 : .25, .2, 1.4)); n.start(t); n.stop(t + 1.5); },
    whistle(times) { if (!on()) return; for (let i = 0; i < times; i++) { const t = ac.currentTime + .1 + i * .38, len = i === times - 1 && times > 1 ? .8 : .28, o = ac.createOscillator(), l = ac.createOscillator(), lg = ac.createGain(); o.type = 'triangle'; o.frequency.value = 2350; l.frequency.value = 38; lg.gain.value = 130; l.connect(lg); lg.connect(o.frequency); o.connect(env(t, .14, .02, len)); o.start(t); l.start(t); o.stop(t + len); l.stop(t + len); } }
  };
})();

/* ---------- Start ---------- */
if (M()) resume(); else { S.match = { team: 'spurs', level: 0, side: 1, moves: [], over: null }; draw(); S.match = null; openSetup(); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
