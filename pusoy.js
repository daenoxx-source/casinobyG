// 13-card Pusoy / Chinese Poker — strict rules & scoring, in memory only
// Card IDs 0..51: rank index = c >> 2 (0='3' .. 7='10', 8='J', 9='Q', 10='K', 11='A', 12='2')
//                 suit index = c & 3  (0=clubs, 1=spades, 2=hearts, 3=diamonds)
const { randomInt } = require('crypto');
const { HOLD } = require('./turns');

/* ---------- ranking constants (matching PusoyRankingRules) ---------- */
// Base rank values: 2=1, 3=2, ..., 10=9, J=10, Q=11, K=12, A=13.
// Ace's base rank is ALWAYS 13 and is never mutated.
const cardVal = c => (c >> 2) === 12 ? 1 : (c >> 2) + 2;
const cardSuit = c => c & 3;
const isFaceCard = c => {
  const v = cardVal(c);
  return v >= 10 && v <= 12; // J, Q, K — Ace (13) is NOT a face card
};

const NAMES = [
  'High Card',
  'One Pair',
  'Two Pair',
  'Three of a Kind',
  'Straight',
  'Flush',
  'Full House',
  'Four of a Kind',
  'Straight Flush',
  'Royal Flush',
];

const SPECIAL_PRIORITY = {
  dragon: 6,
  threeStraightFlushes: 5,
  threeStraights: 4,
  threeFlushes: 3,
  sixPairs: 2,
  noFaceCards: 1,
};

const SPECIAL_LABELS = {
  dragon: 'Dragon',
  threeStraightFlushes: 'Three Straight Flushes',
  threeStraights: 'Three Straights',
  threeFlushes: 'Three Flushes',
  sixPairs: 'Six Pairs',
  noFaceCards: 'No Face Cards',
};

// Optional suit tie-break order: Spades > Hearts > Clubs > Diamonds (disabled by default)
const SUIT_TIE_BREAK_ENABLED = false;
const SUIT_VALUE = [2, 4, 3, 1]; // index matches cardSuit: 0=clubs(2), 1=spades(4), 2=hearts(3), 3=diamonds(1)

/* ---------- straight & flush helpers (never mutate base ranks) ---------- */
function isFlush(cs) {
  if (!cs.length) return false;
  const s0 = cardSuit(cs[0]);
  return cs.every(c => cardSuit(c) === s0);
}

/**
 * Exact low-Ace straight check: only A-2-3-4-5 (5 cards) or A-2-3 (3 cards).
 */
function isLowAceStraight(cs) {
  const vs = cs.map(cardVal);
  if (new Set(vs).size !== vs.length) return false;
  if (cs.length === 5) return [13, 1, 2, 3, 4].every(r => vs.includes(r));
  if (cs.length === 3) return [13, 1, 2].every(r => vs.includes(r));
  return false;
}

/**
 * Returns the highest effective straight rank (2..13 for 3-card, 4..13 for 5-card),
 * or 0 if cs is NOT a valid straight. No wraparounds allowed.
 */
function straightHigh(cs) {
  const n = cs.length;
  if (n !== 3 && n !== 5 && n !== 13) return 0;
  const vs = cs.map(cardVal);
  if (new Set(vs).size !== n) return 0;
  const hi = Math.max(...vs);
  const lo = Math.min(...vs);
  if (hi - lo === n - 1) return hi;
  if ((n === 3 || n === 5) && isLowAceStraight(cs)) {
    // Low-Ace value is 0 (below 2=1): A-2-3-4-5 high is 5 (4), A-2-3 high is 3 (2)
    return n === 5 ? 4 : 2;
  }
  return 0;
}

function isStraight(cs) {
  return straightHigh(cs) > 0;
}

/* ---------- hand evaluation ---------- */
function rate(cs) {
  const counts = {};
  for (const c of cs) {
    const v = cardVal(c);
    counts[v] = (counts[v] || 0) + 1;
  }
  let k = Object.keys(counts).map(Number).sort((a, b) => counts[b] - counts[a] || b - a);
  const a = counts[k[0]] || 0;
  const b = counts[k[1]] || 0;
  const five = cs.length === 5;
  const sHi = five ? straightHigh(cs) : 0;
  const run = five && sHi > 0;
  const flush = five && isFlush(cs);

  let cat = 0;
  if (five) {
    if (run && flush) {
      cat = sHi === 13 ? 9 : 8; // Royal Flush vs Straight Flush
      k = [sHi];
    } else if (a === 4) {
      cat = 7;
    } else if (a === 3 && b === 2) {
      cat = 6;
    } else if (flush) {
      cat = 5;
    } else if (run) {
      cat = 4;
      k = [sHi];
    } else if (a === 3) {
      cat = 3;
    } else if (a === 2 && b === 2) {
      cat = 2;
    } else if (a === 2) {
      cat = 1;
    } else {
      cat = 0;
    }
  } else {
    // Ordinary 3-card Front hand: ONLY Three of a Kind, One Pair, High Card
    cat = a === 3 ? 3 : a === 2 ? 1 : 0;
  }

  let v = cat;
  for (let i = 0; i < 5; i++) v = v * 15 + (k[i] || 0);
  if (SUIT_TIE_BREAK_ENABLED && cs.length > 0) {
    const topSuit = Math.max(...cs.map(c => SUIT_VALUE[cardSuit(c)]));
    v = v * 5 + topSuit;
  }
  return { cat, v };
}

function cmpDescValues(aCards, bCards) {
  const va = aCards.map(cardVal).sort((x, y) => y - x);
  const vb = bCards.map(cardVal).sort((x, y) => y - x);
  const len = Math.max(va.length, vb.length);
  for (let i = 0; i < len; i++) {
    const d = (va[i] || 0) - (vb[i] || 0);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

/* ---------- special hands (priority 6 -> 1) ---------- */
function isDragon(all) {
  return all.length === 13 && new Set(all.map(cardVal)).size === 13;
}

function isSixPairs(all) {
  if (all.length !== 13) return false;
  const counts = {};
  for (const c of all) {
    const v = cardVal(c);
    counts[v] = (counts[v] || 0) + 1;
  }
  const freq = Object.values(counts).sort((a, b) => b - a);
  return freq.length === 7 && freq[0] === 2 && freq[5] === 2 && freq[6] === 1;
}

function hasNoFaceCards(all) {
  return all.length === 13 && all.every(c => !isFaceCard(c));
}

function hasValidSectionSizes(r) {
  return Array.isArray(r) && r.length === 3 &&
    Array.isArray(r[0]) && Array.isArray(r[1]) && Array.isArray(r[2]) &&
    r[0].length === 3 && r[1].length === 5 && r[2].length === 5;
}

function isThreeStraightFlushes(r) {
  return hasValidSectionSizes(r) && r.every(row => isFlush(row) && isStraight(row));
}

function isThreeStraights(r) {
  return hasValidSectionSizes(r) && r.every(isStraight);
}

function isThreeFlushes(r) {
  return hasValidSectionSizes(r) && r.every(isFlush);
}

function specialType(r) {
  if (!hasValidSectionSizes(r)) return null;
  const all = r.flat();
  if (all.length !== 13 || new Set(all).size !== 13) return null;
  if (isDragon(all)) return 'dragon';
  if (isThreeStraightFlushes(r)) return 'threeStraightFlushes';
  if (isThreeStraights(r)) return 'threeStraights';
  if (isThreeFlushes(r)) return 'threeFlushes';
  if (isSixPairs(all)) return 'sixPairs';
  if (hasNoFaceCards(all)) return 'noFaceCards';
  return null;
}

const specialPriority = r => {
  const t = specialType(r);
  return t ? SPECIAL_PRIORITY[t] : 0;
};

const fouled = r => !specialType(r) && (rate(r[0]).v > rate(r[1]).v || rate(r[1]).v > rate(r[2]).v);

/**
 * Special-hand tie-breaking (strictly matching Section 8 of PusoyRankingRules).
 * Returns >0 if rA wins, <0 if rB wins, 0 if tied.
 */
function compareSpecialSameType(type, rA, rB) {
  if (type === 'dragon') return 0;
  if (type === 'threeStraightFlushes' || type === 'threeStraights') {
    for (const i of [2, 1, 0]) {
      const d = straightHigh(rA[i]) - straightHigh(rB[i]);
      if (d !== 0) return Math.sign(d);
    }
    return 0;
  }
  if (type === 'threeFlushes') {
    for (const i of [2, 1, 0]) {
      const d = cmpDescValues(rA[i], rB[i]);
      if (d !== 0) return d;
    }
    return 0;
  }
  if (type === 'sixPairs') {
    const extract = r => {
      const counts = {};
      for (const c of r.flat()) {
        const v = cardVal(c);
        counts[v] = (counts[v] || 0) + 1;
      }
      const pairs = Object.keys(counts).map(Number).filter(v => counts[v] === 2).sort((a, b) => b - a);
      const single = Number(Object.keys(counts).find(v => counts[v] === 1) || 0);
      return [...pairs, single];
    };
    const ea = extract(rA), eb = extract(rB);
    for (let i = 0; i < ea.length; i++) {
      if (ea[i] !== eb[i]) return Math.sign(ea[i] - eb[i]);
    }
    return 0;
  }
  if (type === 'noFaceCards') {
    const badA = rate(rA[0]).v > rate(rA[1]).v || rate(rA[1]).v > rate(rA[2]).v;
    const badB = rate(rB[0]).v > rate(rB[1]).v || rate(rB[1]).v > rate(rB[2]).v;
    if (badA || badB) return 0;
    for (const i of [2, 1, 0]) {
      const d = rate(rA[i]).v - rate(rB[i]).v;
      if (d !== 0) return Math.sign(d);
    }
    return 0;
  }
  return 0;
}

function labelRow(row, spType) {
  if (row.length === 3) {
    if (spType === 'threeStraightFlushes') return 'Straight Flush';
    if (spType === 'threeStraights') return 'Straight';
    if (spType === 'threeFlushes') return 'Flush';
    return NAMES[rate(row).cat];
  }
  if (spType === 'threeStraightFlushes') {
    return straightHigh(row) === 13 ? 'Royal Flush' : 'Straight Flush';
  }
  if (spType === 'threeStraights') {
    if (isFlush(row)) return straightHigh(row) === 13 ? 'Royal Flush' : 'Straight Flush';
    return 'Straight';
  }
  if (spType === 'threeFlushes') {
    if (isStraight(row)) return straightHigh(row) === 13 ? 'Royal Flush' : 'Straight Flush';
    return 'Flush';
  }
  return NAMES[rate(row).cat];
}

/* ---------- arrangement engine (Auto & bots) ---------- */
function combos(h, n, start = 0, pick = [], out = []) {
  if (pick.length === n) {
    out.push(pick.slice());
    return out;
  }
  for (let i = start; i <= h.length - (n - pick.length); i++) {
    pick.push(h[i]);
    combos(h, n, i + 1, pick, out);
    pick.pop();
  }
  return out;
}

const without = (h, x) => {
  const s = new Set(x);
  return h.filter(c => !s.has(c));
};

function findThreeStraightFlushes(hand) {
  const sfs = combos(hand, 5).filter(c => isFlush(c) && isStraight(c));
  if (!sfs.length) return null;
  sfs.sort((a, b) => straightHigh(b) - straightHigh(a));
  for (const b of sfs) {
    const rest = without(hand, b);
    const ms = combos(rest, 5).filter(c => isFlush(c) && isStraight(c)).sort((x, y) => straightHigh(y) - straightHigh(x));
    for (const m of ms) {
      const f = without(rest, m);
      if (isFlush(f) && isStraight(f)) return [f, m, b];
    }
  }
  return null;
}

function findThreeStraights(hand) {
  const straights = combos(hand, 5).filter(isStraight);
  if (!straights.length) return null;
  const seenB = new Set();
  const uniqueB = [];
  for (const s of straights) {
    const key = s.map(cardVal).sort((a, b) => a - b).join(',');
    if (!seenB.has(key)) {
      seenB.add(key);
      uniqueB.push(s);
    }
  }
  uniqueB.sort((a, b) => straightHigh(b) - straightHigh(a));
  for (const b of uniqueB) {
    const rest = without(hand, b);
    const msRaw = combos(rest, 5).filter(isStraight);
    const seenM = new Set();
    const uniqueM = [];
    for (const s of msRaw) {
      const key = s.map(cardVal).sort((a, b) => a - b).join(',');
      if (!seenM.has(key)) {
        seenM.add(key);
        uniqueM.push(s);
      }
    }
    uniqueM.sort((x, y) => straightHigh(y) - straightHigh(x));
    for (const m of uniqueM) {
      const f = without(rest, m);
      if (isStraight(f)) return [f, m, b];
    }
  }
  return null;
}

function findThreeFlushes(hand) {
  const bySuit = [[], [], [], []];
  for (const c of hand) bySuit[cardSuit(c)].push(c);
  for (const g of bySuit) g.sort((a, b) => cardVal(b) - cardVal(a));

  const counts = bySuit.map(g => g.length);
  const assignments = [];
  // Allocate Back (5), Middle (5), Front (3) each from a single suit
  for (let sb = 0; sb < 4; sb++) {
    if (counts[sb] < 5) continue;
    for (let sm = 0; sm < 4; sm++) {
      const needM = 5 + (sm === sb ? 5 : 0);
      if (counts[sm] < needM) continue;
      for (let sf = 0; sf < 4; sf++) {
        const needF = 3 + (sf === sb ? 5 : 0) + (sf === sm ? 5 : 0);
        if (counts[sf] < needF) continue;
        assignments.push([sf, sm, sb]);
      }
    }
  }
  if (!assignments.length) return null;

  let best = null;
  let bestScore = -1;
  for (const [sf, sm, sb] of assignments) {
    const pools = bySuit.map(g => [...g]);
    // Strongest cards go to Back, next to Middle, rest to Front
    const back = pools[sb].splice(0, 5);
    const mid = pools[sm].splice(0, 5);
    const front = pools[sf].splice(0, 3);
    const cand = [front, mid, back];
    if (!isThreeFlushes(cand)) continue;
    const sc =
      back.reduce((t, c) => t + cardVal(c), 0) * 1000 +
      mid.reduce((t, c) => t + cardVal(c), 0) * 10 +
      front.reduce((t, c) => t + cardVal(c), 0);
    if (sc > bestScore) {
      bestScore = sc;
      best = cand;
    }
  }
  return best;
}

function findBestNormal(hand) {
  const fives = h => combos(h, 5).map(c => [c, rate(c).v]).sort((x, y) => y[1] - x[1]);
  const backs = fives(hand);
  let best = null;
  let bestScore = -Infinity;
  for (const [b] of backs.slice(0, 30)) {
    const rem = without(hand, b);
    for (const [m] of fives(rem).slice(0, 25)) {
      const f = without(rem, m);
      if (rate(f).v <= rate(m).v && rate(m).v <= rate(b).v) {
        const sc = rate(f).v / 15 ** 5 + rate(m).v / 15 ** 5 + rate(b).v / 15 ** 5;
        if (sc > bestScore) {
          best = [f, m, b];
          bestScore = sc;
        }
      }
    }
  }
  if (best) return best;
  for (const [b] of backs) {
    const rem = without(hand, b);
    for (const [m] of fives(rem)) {
      const f = without(rem, m);
      if (rate(f).v <= rate(m).v && rate(m).v <= rate(b).v) return [f, m, b];
    }
  }
  return null;
}

function findSixPairsArrangement(hand) {
  // Try a valid non-fouled normal arrangement first so section rows look great
  const normal = findBestNormal(hand);
  if (normal) return normal;
  // Fallback grouping preserving all 6 pairs in clean 3-5-5 rows
  const byVal = {};
  for (const c of hand) {
    const v = cardVal(c);
    (byVal[v] = byVal[v] || []).push(c);
  }
  const pairs = Object.keys(byVal).map(Number).filter(v => byVal[v].length === 2).sort((a, b) => b - a).map(v => byVal[v]);
  const single = Object.values(byVal).find(g => g.length === 1)[0];
  return [
    [pairs[4][0], pairs[4][1], single],
    [pairs[2][0], pairs[2][1], pairs[3][0], pairs[3][1], pairs[5][0]],
    [pairs[0][0], pairs[0][1], pairs[1][0], pairs[1][1], pairs[5][1]],
  ];
}

function arrange(hand) {
  if (!Array.isArray(hand) || hand.length !== 13) return null;
  // 1. Dragon (priority 6)
  if (isDragon(hand)) {
    const sorted = [...hand].sort((a, b) => cardVal(a) - cardVal(b));
    return [sorted.slice(0, 3), sorted.slice(3, 8), sorted.slice(8, 13)];
  }
  // 2. Three Straight Flushes (priority 5)
  const tsf = findThreeStraightFlushes(hand);
  if (tsf) return tsf;
  // 3. Three Straights (priority 4)
  const ts = findThreeStraights(hand);
  if (ts) return ts;
  // 4. Three Flushes (priority 3)
  const tf = findThreeFlushes(hand);
  if (tf) return tf;
  // 5. Six Pairs (priority 2)
  if (isSixPairs(hand)) return findSixPairsArrangement(hand);
  // 6 & 7. No Face Cards (priority 1) or Best valid normal arrangement
  const best = findBestNormal(hand);
  if (best) return best;
  // 8. No legal normal arrangement exists: sorted fallback (flagged fouled)
  const sorted = [...hand].sort((a, b) => cardVal(a) - cardVal(b));
  return [sorted.slice(0, 3), sorted.slice(3, 8), sorted.slice(8, 13)];
}

function botRows(hand, level) {
  if (level === 'Easy') {
    const sp = arrange(hand);
    if (specialType(sp)) return sp;
    const s = [...hand].sort((a, b) => cardVal(a) - cardVal(b));
    const r = [s.slice(0, 3), s.slice(3, 8), s.slice(8, 13)];
    if (!fouled(r)) return r;
    return sp;
  }
  return arrange(hand);
}

const ALLOWED_TIMER_MINS = [5, 8, 10];

/* ---------- server table & sockets ---------- */
function pusoyServer(io) {
  const nsp = io.of('/pusoy');
  const tables = new Map();
  const bot = i => ({ name: 'Bot ' + (i + 1), av: '🤖', bot: true, wins: 0, score: 0 });
  const host = t => (t.seats.find(s => s.token === t.host && s.id) || t.seats.find(s => s.id))?.token;

  function send(t) {
    t.seats.forEach((seat, you) => {
      for (const p of [seat, seat.next]) {
        if (!p || !p.id) continue;
        const on = p === seat;
        nsp.to(p.id).emit('state', {
          code: t.code,
          you,
          waiting: !on,
          round: t.round,
          phase: t.phase,
          arrangeMins: t.arrangeMins || 5,
          deadline: t.phase === 'arranging' ? t.deadline || null : null,
          hand: on && t.phase === 'arranging' ? seat.hand : [],
          mine: on ? seat.set : null,
          seats: t.seats.map(s => {
            const spT = t.phase === 'results' && s.set ? specialType(s.set) : null;
            const isFoul = t.phase === 'results' && s.set ? fouled(s.set) : false;
            return {
              host: !!s.token && s.token === host(t),
              name: s.name,
              av: s.av,
              bot: s.bot,
              wins: s.wins,
              score: s.score,
              ready: !!s.set,
              ...(t.phase === 'results' && s.set
                ? {
                    rows: s.set,
                    points: s.points,
                    byRow: spT || isFoul ? null : s.byRow,
                    special: !!spT,
                    specialType: spT,
                    specialLabel: spT ? SPECIAL_LABELS[spT] : null,
                    fouled: isFoul,
                    labels: s.set.map(h => labelRow(h, spT)),
                  }
                : {}),
            };
          }),
        });
      }
    });
  }

  function deal(t) {
    if (t.phase === 'arranging' || Date.now() - (t.ended || 0) < HOLD) return;
    t.seats = t.seats.map((s, i) =>
      s.next ? { ...bot(i), ...s.next, bot: false } : s.gone && Date.now() - s.gone > 60000 ? bot(i) : s
    );
    const d = [...Array(52).keys()];
    for (let i = 51; i > 0; i--) {
      const j = randomInt(i + 1);
      [d[i], d[j]] = [d[j], d[i]];
    }
    const durMs = (t.arrangeMins || 5) * 60000;
    t.round++;
    t.phase = 'arranging';
    t.deadline = Date.now() + durMs;
    t.seats.forEach((s, i) => {
      s.hand = d.slice(i * 13, i * 13 + 13);
      s.set = null;
      s.draft = null;
    });
    t.seats.forEach(s => {
      if (s.bot || s.gone) setTimeout(() => submit(t, s, botRows(s.hand, t.level)), 600 + randomInt(1201));
    });
    clearTimeout(t.timer);
    t.timer = setTimeout(
      () =>
        t.seats.forEach(s => {
          if (!s.set) {
            const valid = s.draft && !fouled(s.draft) ? s.draft : arrange(s.hand);
            submit(t, s, valid, true);
          }
        }),
      durMs
    );
    send(t);
  }

  function submit(t, s, r, allowFouled = false) {
    if (
      t.phase !== 'arranging' ||
      s.set ||
      !Array.isArray(s.hand) ||
      s.hand.length !== 13 ||
      !hasValidSectionSizes(r)
    ) {
      return;
    }
    const all = r.flat();
    if (new Set(all).size !== 13 || !all.every(c => s.hand.includes(c))) return;
    if (!allowFouled && fouled(r)) return s.id && nsp.to(s.id).emit('foul');
    s.set = r;
    if (t.seats.every(x => x.set)) {
      clearTimeout(t.timer);
      t.deadline = null;
      t.phase = 'results';
      t.ended = Date.now();
      for (const x of t.seats) {
        x.points = 0;
        x.byRow = [0, 0, 0];
      }
      for (let a = 0; a < 4; a++) {
        for (let b = a + 1; b < 4; b++) {
          const x = t.seats[a];
          const y = t.seats[b];
          const tx = specialType(x.set);
          const ty = specialType(y.set);
          const px = tx ? SPECIAL_PRIORITY[tx] : 0;
          const py = ty ? SPECIAL_PRIORITY[ty] : 0;
          const fx = fouled(x.set);
          const fy = fouled(y.set);
          let p = 0;
          if (px || py) {
            if (px !== py) p = 3 * Math.sign(px - py);
            else p = 3 * compareSpecialSameType(tx, x.set, y.set);
          } else if (fx || fy) {
            p = fx && fy ? 0 : fx ? -3 : 3;
          } else {
            for (let i = 0; i < 3; i++) {
              const d = Math.sign(rate(x.set[i]).v - rate(y.set[i]).v);
              p += d;
              x.byRow[i] += d;
              y.byRow[i] -= d;
            }
          }
          x.points += p;
          y.points -= p;
        }
      }
      const top = Math.max(...t.seats.map(x => x.points));
      for (const x of t.seats) {
        x.score += x.points;
        if (top > 0 && x.points === top) x.wins++;
      }
    }
    send(t);
  }

  nsp.on('connection', sock => {
    let t, token;
    const me = () => t && t.seats.map(s => (s.next?.token === token ? s.next : s)).find(s => s.token === token);
    sock.on('join', m => {
      if (t || !m || typeof m.token !== 'string' || m.token.length < 8) return;
      const code = String(m.code || 'MAIN').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'MAIN';
      let table = tables.get(code);
      if (!table && m.create === false) return sock.emit('missing');
      if (!table) {
        if (tables.size >= 100) return sock.emit('full');
        const initMins = ALLOWED_TIMER_MINS.includes(+m.timer) ? +m.timer : 5;
        table = { code, seats: [0, 1, 2, 3].map(bot), round: 0, phase: 'waiting', level: m.level, arrangeMins: initMins };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      t = table;
      let p = me();
      if (!p) {
        const i = t.seats.findIndex(s => s.bot && !s.next);
        if (i < 0) {
          t = null;
          return sock.emit('full');
        }
        const av =
          typeof m.av === 'string' &&
          (m.av.length < 9 || (m.av.length < 20000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(m.av)))
            ? m.av
            : '😎';
        p = { token, name: String(m.name || 'Player').slice(0, 12), av, wins: 0, score: 0 };
        if (t.phase === 'arranging') t.seats[i].next = p;
        else t.seats[i] = p;
      }
      p.id = sock.id;
      p.gone = 0;
      t.host = t.host || token;
      send(t);
    });
    sock.on('deal', () => {
      if (me() && token === host(t)) deal(t);
    });
    sock.on('setTimer', mins => {
      const n = +mins;
      if (me() && token === host(t) && t.phase !== 'arranging' && ALLOWED_TIMER_MINS.includes(n)) {
        t.arrangeMins = n;
        send(t);
      }
    });
    sock.on('submit', r => {
      const s = me();
      if (s && s.hand) submit(t, s, r);
    });
    sock.on('draft', r => {
      const s = me();
      if (s && t.phase === 'arranging' && s.hand && hasValidSectionSizes(r)) {
        const all = r.flat();
        if (all.length === 13 && new Set(all).size === 13 && all.every(c => s.hand.includes(c))) s.draft = r;
      }
    });
    sock.on('auto', done => {
      const s = me();
      if (s && s.hand && typeof done === 'function') done(arrange(s.hand));
    });
    sock.on('disconnect', () => {
      const s = me();
      if (!s || s.id !== sock.id) return;
      s.id = null;
      s.gone = Date.now();
      if (t.phase === 'arranging' && s.hand) {
        const valid = s.draft && !fouled(s.draft) ? s.draft : arrange(s.hand);
        submit(t, s, valid, true);
      }
      if (t.seats.every(x => !x.id && !x.next?.id)) {
        setTimeout(() => {
          if (t.seats.every(x => !x.id && !x.next?.id)) {
            clearTimeout(t.timer);
            tables.delete(t.code);
          }
        }, 60000);
      }
    });
  });

  return () => [...tables.keys()];
}

pusoyServer.rules = {
  NAMES,
  SPECIAL_PRIORITY,
  SPECIAL_LABELS,
  cardVal,
  cardSuit,
  isFaceCard,
  isFlush,
  isLowAceStraight,
  straightHigh,
  isStraight,
  rate,
  isDragon,
  isSixPairs,
  hasNoFaceCards,
  hasValidSectionSizes,
  isThreeStraightFlushes,
  isThreeStraights,
  isThreeFlushes,
  specialType,
  specialPriority,
  fouled,
  compareSpecialSameType,
  labelRow,
  arrange,
  ALLOWED_TIMER_MINS,
};

module.exports = pusoyServer;
