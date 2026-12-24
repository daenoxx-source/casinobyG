// 13-card Pusoy, in memory only. Host acts as dealer/table owner.
const { randomInt } = require('crypto');
const val = c => ((c >> 2) === 12 ? 2 : (c >> 2) + 3);
const NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];

function isRun(cs) {
  return [cs.map(val), cs.map(c => (val(c) === 14 ? 1 : val(c)))].some(v => new Set(v).size === v.length && Math.max(...v) - Math.min(...v) === v.length - 1);
}
function rate(cs) {
  const n = {}; cs.forEach(c => { n[val(c)] = (n[val(c)] || 0) + 1; });
  let k = Object.keys(n).map(Number).sort((a, b) => n[b] - n[a] || b - a);
  const a = n[k[0]], b = n[k[1]] || 0, five = cs.length === 5;
  const run = five && isRun(cs), flush = five && cs.every(c => (c & 3) === (cs[0] & 3));
  if (run && k.includes(14) && k.includes(2)) k = [5, 4, 3, 2, 1];
  const cat = run && flush ? 8 : a === 4 ? 7 : a === 3 && b === 2 ? 6 : flush ? 5 : run ? 4 : a === 3 ? 3 : a === 2 && b === 2 ? 2 : a === 2 ? 1 : 0;
  let v = cat; for (let i = 0; i < 5; i++) v = v * 15 + (k[i] || 0);
  return { cat, v };
}
const special = r => (isRun(r.flat()) ? 2 : r.every(isRun) ? 1 : 0);
const fouled = r => !special(r) && (rate(r[0]).v > rate(r[1]).v || rate(r[1]).v > rate(r[2]).v);
function combos(h, n, start = 0, pick = [], out = []) {
  if (pick.length === n) { out.push(pick); return out; }
  for (let i = start; i < h.length; i++) combos(h, n, i + 1, [...pick, h[i]], out);
  return out;
}
const without = (h, x) => h.filter(c => !x.includes(c));
function arrange(hand) {
  const fives = h => combos(h, 5).map(c => [c, rate(c).v]).sort((x, y) => y[1] - x[1]);
  const backs = fives(hand);
  for (const [b] of backs.filter(x => isRun(x[0]))) for (const m of combos(without(hand, b), 5).filter(isRun)) {
    const f = without(without(hand, b), m); if (isRun(f)) return [f, m, b];
  }
  for (const [b] of backs) for (const [m] of fives(without(hand, b))) {
    const r = [without(without(hand, b), m), m, b]; if (!fouled(r)) return r;
  }
  return [hand.slice(0, 3), hand.slice(3, 8), hand.slice(8, 13)];
}
function botRows(hand, level) {
  if (level !== 'Advanced') {
    if (level === 'Easy') { const s = [...hand].sort((a, b) => val(a) - val(b)), r = [s.slice(0, 3), s.slice(3, 8), s.slice(8)]; if (!fouled(r)) return r; }
    return arrange(hand);
  }
  let top = arrange(hand), score = r => (special(r) ? 99 : r.reduce((t, x) => t + rate(x).v / 15 ** 5, 0));
  for (const b of combos(hand, 5).sort((a, b) => rate(b).v - rate(a).v).slice(0, 25)) for (const m of combos(without(hand, b), 5)) {
    const r = [without(without(hand, b), m), m, b]; if (!fouled(r) && score(r) > score(top)) top = r;
  }
  return top;
}

module.exports = io => {
  const nsp = io.of('/pusoy'), tables = new Map();
  const bot = i => ({ name: 'Bot ' + (i + 1), av: '🤖', bot: true, wins: 0, score: 0 });
  const host = t => (t.seats.find(s => s.token === t.host && s.id) || t.seats.find(s => s.id))?.token;

  function send(t) {
    t.seats.forEach((seat, you) => {
      for (const p of [seat, seat.next]) {
        if (!p || !p.id) continue; const on = p === seat;
        nsp.to(p.id).emit('state', {
          code: t.code, you, waiting: !on, round: t.round, phase: t.phase,
          hand: on && t.phase === 'arranging' ? seat.hand : [], mine: on ? seat.set : null,
          seats: t.seats.map(s => ({
            host: !!s.token && s.token === host(t), name: s.name, av: s.av, bot: s.bot, wins: s.wins, score: s.score, ready: !!s.set,
            ...(t.phase === 'results' ? {
              rows: s.set, points: s.points,
              byRow: t.seats.some(x => special(x.set)) ? null : s.byRow,
              special: !!special(s.set),
              labels: s.set.map(h => (special(s.set) && isRun(h) && h.length === 3 ? 'Straight' : NAMES[rate(h).cat]))
            } : {})
          }))
        });
      }
    });
  }

  function deal(t) {
    if (t.phase === 'arranging') return;
    t.seats = t.seats.map((s, i) => (s.next ? { ...bot(i), ...s.next, bot: false } : s.gone && Date.now() - s.gone > 60000 ? bot(i) : s));
    const d = [...Array(52).keys()]; for (let i = 51; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
    t.round++; t.phase = 'arranging';
    t.seats.forEach((s, i) => { s.hand = d.slice(i * 13, i * 13 + 13); s.set = null; });
    t.seats.forEach(s => { if (s.bot || s.gone) setTimeout(() => submit(t, s, botRows(s.hand, t.level)), 600 + randomInt(600)); });
    t.timer = setTimeout(() => t.seats.forEach(s => submit(t, s, arrange(s.hand))), 180000);
    send(t);
  }

  function submit(t, s, r) {
    if (t.phase !== 'arranging' || s.set || !Array.isArray(r) || r.length !== 3 || !r.every(Array.isArray) || r.map(x => x.length).join() !== '3,5,5') return;
    const all = r.flat();
    if (new Set(all).size !== 13 || !all.every(c => s.hand.includes(c))) return;
    if (fouled(r)) return s.id && nsp.to(s.id).emit('foul');
    s.set = r;
    if (t.seats.every(x => x.set)) {
      clearTimeout(t.timer); t.phase = 'results';
      for (const x of t.seats) { x.points = 0; x.byRow = [0, 0, 0]; }
      for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) {
        const x = t.seats[a], y = t.seats[b], sx = special(x.set), sy = special(y.set);
        const p = sx || sy ? 3 * Math.sign(sx - sy) : [0, 1, 2].reduce((n, i) => n + Math.sign(rate(x.set[i]).v - rate(y.set[i]).v), 0);
        x.points += p; y.points -= p;
        if (!sx && !sy) for (let i = 0; i < 3; i++) { const d = Math.sign(rate(x.set[i]).v - rate(y.set[i]).v); x.byRow[i] += d; y.byRow[i] -= d; }
      }
      const top = Math.max(...t.seats.map(x => x.points));
      for (const x of t.seats) { x.score += x.points; if (top > 0 && x.points === top) x.wins++; }
    }
    send(t);
  }

  nsp.on('connection', sock => {
    let t, token;
    const me = () => t && t.seats.map(s => (s.next?.token === token ? s.next : s)).find(s => s.token === token);
    sock.on('join', m => {
      if (t || !m || typeof m.token !== 'string' || m.token.length < 8) return;
      const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) return sock.emit('missing');
      let table = tables.get(code);
      if (!table && m.create === false) return sock.emit('missing');
      if (!table) {
        if (tables.size >= 100) return sock.emit('full');
        table = { code, seats: [0, 1, 2, 3].map(bot), round: 0, phase: 'waiting', level: m.level };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40); t = table;
      let p = me();
      if (!p) {
        const i = t.seats.findIndex(s => s.bot && !s.next);
        if (i < 0) { t = null; return sock.emit('full'); }
        const av = typeof m.av === 'string' && (m.av.length < 9 || (m.av.length < 20000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(m.av))) ? m.av : '😎';
        p = { token, id: sock.id, name: String(m.name || 'Player').slice(0, 12), av, wins: 0, score: 0 };
        if (t.phase === 'arranging') t.seats[i].next = p;
        else t.seats[i] = p;
      }
      p.id = sock.id; p.gone = 0; t.host = t.host || token; send(t);
    });
    sock.on('deal', () => { if (me() && token === host(t)) deal(t); });
    sock.on('submit', r => { const s = me(); if (s && s.hand) submit(t, s, r); });
    sock.on('auto', done => { const s = me(); if (s && s.hand && typeof done === 'function') done(arrange(s.hand)); });
    sock.on('disconnect', () => {
      const s = me(); if (!s || s.id !== sock.id) return;
      s.id = null; s.gone = Date.now();
      if (t.phase === 'arranging' && s.hand) submit(t, s, arrange(s.hand));
      if (t.seats.every(x => !x.id && !x.next?.id)) setTimeout(() => { if (t.seats.every(x => !x.id && !x.next?.id)) { clearTimeout(t.timer); tables.delete(t.code); } }, 60000);
    });
  });
};
