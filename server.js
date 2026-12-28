// Casino ni G: Blackjack + multi-game server. Everything lives in memory; a restart starts fresh.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { randomInt, createHash } = require('crypto');
const { Server } = require('socket.io');

// The page is read once and compressed up front, so every visit is a tiny, instant download.
const page = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const packed = {
  br: zlib.brotliCompressSync(page),
  gzip: zlib.gzipSync(page, { level: 9 }),
};
const tag = '"' + createHash('sha1').update(page).digest('base64url') + '"';

const { opening, everyone, PAUSE, think } = require('./turns');
const HOLD = Math.max(3000, Number(PAUSE) || 0);
const ratings = new Map();

let others = [];
const tables = new Map();
const codes = () => [tables, ...others].map((x) => (x === tables ? [...x.keys()] : x.codes()));

const web = http.createServer((q, r) => {
  const [url, query = ''] = (q.url || '/').split('?');
  const json = (o) => {
    r.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    r.end(JSON.stringify(o));
  };
  if (url === '/healthz') return json({ ok: true });
  if (url === '/rooms') return json({ n: new Set(codes().flat()).size });
  if (url === '/find') {
    const code = (new URLSearchParams(query).get('code') || '').toUpperCase();
    const i = codes().findIndex((list) => list.includes(code));
    return json({ game: i < 0 ? null : i === 0 ? 'bj' : others[i - 1].name });
  }
  if (url !== '/' && url !== '/index.html') {
    r.writeHead(404);
    return r.end('Not found');
  }
  const head = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-cache',
    ETag: tag,
    Vary: 'Accept-Encoding',
  };
  if (q.headers['if-none-match'] === tag) {
    r.writeHead(304, head);
    return r.end();
  }
  const accept = q.headers['accept-encoding'] || '';
  const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : '';
  if (enc) head['Content-Encoding'] = enc;
  r.writeHead(200, head);
  r.end(enc ? packed[enc] : page);
});

const io = new Server(web, { maxHttpBufferSize: 5e4 });
const START = 1000;
const BETS = [10, 50, 100];
const bot = (i) => ({ name: 'Bot ' + (i + 1), av: '🤖', bot: true, chips: START, hands: [] });
const points = (c) => (c % 13 === 0 ? 11 : Math.min((c % 13) + 1, 10));
function total(c) {
  let t = 0, a = 0;
  for (const x of c) {
    t += points(x);
    if (x % 13 === 0) a++;
  }
  while (t > 21 && a--) t -= 10;
  return t;
}
const natural = (h) => h.cards.length === 2 && !h.split && total(h.cards) === 21;

function draw(t) {
  if (!t.deck.length) {
    const used = [...t.dealer, ...t.seats.flatMap((s) => s.hands.flatMap((h) => h.cards))];
    t.deck = [...Array(52).keys()].filter((c) => !used.includes(c));
    for (let i = t.deck.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [t.deck[i], t.deck[j]] = [t.deck[j], t.deck[i]];
    }
  }
  return t.deck.pop();
}

function send(t) {
  const open = t.phase === 'results';
  const base = {
    code: t.code,
    phase: t.phase,
    turn: t.turn,
    opening: t.opening,
    ended: t.ended || null,
    dealer: open ? t.dealer : t.dealer.slice(0, 1),
    hidden: !open && t.dealer.length > 1,
    dealerTotal: open ? total(t.dealer) : null,
    seats: t.seats.map((s) => ({
      name: s.name,
      av: s.av,
      bot: s.bot,
      chips: s.chips,
      ins: s.ins,
      asked: s.asked,
      hands: s.hands.map((h) => ({
        cards: h.cards,
        bet: h.bet,
        total: total(h.cards),
        result: h.result,
      })),
    })),
  };
  t.seats.forEach((s, i) => {
    if (!s.id) return;
    const seats = open
      ? base.seats
      : base.seats.map((x, j) =>
          j === i ? x : { ...x, hands: x.hands.map((h) => ({ ...h, cards: h.cards.map((c, k) => (k ? -1 : c)), total: null })) }
        );
    io.to(s.id).emit('state', { ...base, seats, you: i });
  });
}

function wait(t, ms, fn) {
  clearTimeout(t.timer);
  t.timer = setTimeout(fn, ms);
}

function betting(t) {
  t.phase = 'betting';
  t.turn = null;
  t.ended = null;
  t.dealer = [];
  t.seats = t.seats.map((s, i) => (s.gone && Date.now() - s.gone > 60000 ? bot(i) : s));
  t.seats.forEach((s) => {
    s.hands = [];
    if (s.bot && s.chips < 10) s.chips = START;
  });
  wait(t, 20000, () => deal(t));
  send(t);
}

function place(s, amount) {
  s.chips -= amount;
  s.hands = [{ cards: [], bet: amount }];
}

function deal(t) {
  if (t.phase !== 'betting') return;
  if (!t.seats.some((s) => !s.bot && s.hands.length)) return wait(t, 20000, () => deal(t));
  t.opening = opening(everyone(t.seats));
  t.first = t.opening.seat;
  t.phase = 'playing';
  if (t.deck.length < 30) t.deck = [];
  t.dealer = [];
  t.seats.forEach((s) => {
    s.ins = 0;
    s.asked = false;
  });
  t.seats.forEach((s) => {
    if (s.bot) place(s, BETS[randomInt(s.chips >= 50 ? 2 : 1)]);
  });
  for (const s of t.seats) for (const h of s.hands) {
    h.cards = [draw(t), draw(t)];
    h.done = total(h.cards) === 21;
  }
  t.dealer = [draw(t), draw(t)];
  if (t.dealer[0] % 13 === 0) {
    t.phase = 'insurance';
    wait(t, 10000, () => peek(t));
    return send(t);
  }
  peek(t);
}

function peek(t) {
  t.phase = 'playing';
  if (total(t.dealer) === 21) return finish(t);
  advance(t);
}

function advance(t) {
  for (let k = 0; k < t.seats.length; k++) {
    const s = ((t.first || 0) + k) % t.seats.length;
    const h = t.seats[s].hands.findIndex((x) => !x.done);
    if (h < 0) continue;
    t.turn = { s, h };
    const p = t.seats[s];
    if (p.bot || p.gone) wait(t, think(), () => act(t, s, p.bot && wants(t, p.hands[h].cards) ? 'hit' : 'stand'));
    else wait(t, 25000, () => act(t, s, 'stand'));
    return send(t);
  }
  finish(t);
}

function wants(t, c) {
  const n = total(c);
  const soft = c.some((x) => x % 13 === 0) && c.reduce((a, x) => a + (points(x) % 11), 0) + c.filter((x) => x % 13 === 0).length <= 11;
  if (t.level === 'Easy') return n < 12 + randomInt(6);
  if (t.level !== 'Advanced') return n < 17;
  return soft ? n < 18 : n < 12 || (n < 17 && points(t.dealer[0]) >= 7);
}

function act(t, i, move) {
  if (t.phase !== 'playing' || t.turn.s !== i) return;
  const p = t.seats[i];
  const h = p.hands[t.turn.h];
  const two = h.cards.length === 2 && p.chips >= h.bet;
  if (move === 'hit') {
    h.cards.push(draw(t));
    h.done = total(h.cards) >= 21;
  } else if (move === 'stand') h.done = true;
  else if (move === 'double' && two) {
    p.chips -= h.bet;
    h.bet *= 2;
    h.cards.push(draw(t));
    h.done = true;
  } else if (move === 'split' && two && p.hands.length === 1 && h.cards[0] % 13 === h.cards[1] % 13) {
    p.chips -= h.bet;
    p.hands = h.cards.map((c) => {
      const cards = [c, draw(t)];
      return { cards, bet: h.bet, split: true, done: c % 13 === 0 || total(cards) === 21 };
    });
  } else return;
  advance(t);
}

function finish(t) {
  if (t.phase !== 'playing') return;
  t.phase = 'results';
  t.turn = null;
  t.ended = Date.now();
  const all = t.seats.flatMap((s) => s.hands);
  const dn = t.dealer.length === 2 && total(t.dealer) === 21;
  if (all.some((h) => total(h.cards) <= 21 && !natural(h))) while (total(t.dealer) < 17) t.dealer.push(draw(t));
  const d = total(t.dealer);
  for (const s of t.seats) if (dn && s.ins) s.chips += s.ins * 3;
  for (const s of t.seats) {
    for (const h of s.hands) {
      const p = total(h.cards);
      const n = natural(h);
      const m = p > 21 ? 0 : n && !dn ? 2.5 : dn && !n ? 0 : n && dn ? 1 : d > 21 || p > d ? 2 : p === d ? 1 : 0;
      s.chips += Math.floor(h.bet * m);
      h.result = m > 1 ? 'Win' : m === 1 ? 'Draw' : 'Lose';
    }
  }
  wait(t, PAUSE, () => betting(t));
  send(t);
}

io.on('connection', (sock) => {
  let t, me;
  sock.on('join', (m) => {
    if (t || !m) return;
    const code = String(m.code || 'MAIN').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'MAIN';
    let table = tables.get(code);
    const token = typeof m.token === 'string' && m.token.length >= 8 ? m.token.slice(0, 40) : null;
    const old = token && table?.seats.find((s) => s.token === token);
    if (old) {
      t = table;
      me = old;
      me.id = sock.id;
      me.gone = 0;
      clearTimeout(t.empty);
      return send(t);
    }
    if (!table && m.create === false) return sock.emit('missing');
    if (table && table.seats.every((s) => !s.bot)) return sock.emit('full');
    if (!table) {
      if (tables.size >= 100) return sock.emit('full');
      table = { code, seats: [0, 1, 2].map(bot), deck: [], dealer: [], phase: 'new', ended: null };
      table.level = m.level;
      tables.set(code, table);
    }
    t = table;
    const i = t.seats.findIndex((s) => s.bot);
    const av =
      typeof m.av === 'string' && (m.av.length < 9 || (m.av.length < 20000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(m.av)))
        ? m.av
        : '😎';
    clearTimeout(t.empty);
    me = t.seats[i] = { token, id: sock.id, name: String(m.name || 'Player').slice(0, 12), av, chips: START, hands: [] };
    if (t.phase === 'new') betting(t);
    else if (t.phase === 'playing' && t.turn.s === i) advance(t);
    else send(t);
  });
  sock.on('bet', (n) => {
    if (!t || t.phase !== 'betting' || me.hands.length || !BETS.includes(n) || me.chips < n) return;
    place(me, n);
    if (t.seats.every((s) => s.bot || s.gone || s.hands.length)) deal(t);
    else send(t);
  });
  sock.on('insure', (yes) => {
    if (!t || t.phase !== 'insurance' || me.asked || !me.hands.length) return;
    me.asked = true;
    const cost = Math.floor(me.hands[0].bet / 2);
    if (yes && me.chips >= cost) {
      me.ins = cost;
      me.chips -= cost;
    }
    if (t.seats.every((s) => s.bot || s.gone || !s.hands.length || s.asked)) peek(t);
    else send(t);
  });
  sock.on('move', (v) => {
    if (t) act(t, t.seats.indexOf(me), v);
  });
  sock.on('nextRound', () => {
    if (!t || t.phase !== 'results') return;
    if (Date.now() - (t.ended || 0) < HOLD) return;
    betting(t);
  });
  sock.on('rating:update', ({ playerId, delta, rating, stageId } = {}) => {
    if (!playerId) return;
    const prev = ratings.get(playerId) || { rating: 1200, stageId: 'casual', delta: 0 };
    const next = {
      rating: typeof rating === 'number' ? rating : prev.rating + (Number(delta) || 0),
      stageId: stageId || prev.stageId,
      delta: Number(delta) || 0,
      updatedAt: Date.now(),
    };
    ratings.set(playerId, next);
    sock.emit('rating:synced', next);
  });
  sock.on('disconnect', () => {
    if (!t || me.id !== sock.id) return;
    me.gone = Date.now();
    me.id = null;
    if (t.seats.every((s) => s.bot || s.gone)) {
      t.empty = setTimeout(() => {
        clearTimeout(t.timer);
        tables.delete(t.code);
      }, 60000);
    }
    if (t.phase === 'playing' && t.turn.s === t.seats.indexOf(me)) advance(t);
  });
});

const GAME_MODULES = ['poker', 'pusoy', 'inbetween', 'lucky9', 'unggoy', 'tongits', 'solitaire', 'chess', 'checkers'];

others = GAME_MODULES.map((name) => {
  const mod = require('./' + name);
  if (typeof mod === 'function') {
    return { name, codes: mod(io) };
  }
  if (mod && typeof mod.codes === 'function') {
    return { name, codes: mod.codes };
  }
  console.warn(`[server] ${name}.js does not export a function; using empty room codes fallback`);
  return { name, codes: () => [] };
});

for (const n of ['/', '/poker', '/pusoy', '/inbetween', '/lucky9', '/unggoy', '/tongits', '/solitaire', '/chess', '/checkers']) {
  const nsp = io.of(n);
  nsp.on('connection', (sock) => {
    let room, name, last = 0;
    sock.on('join', (m) => {
      if (room || !m) return;
      room = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      name = String(m.name || 'Player').slice(0, 12);
      sock.join(room);
    });
    sock.on('react', (e) => {
      if (room && ['😀', '😂', '😍', '😯', '😎', '👍', '👏', '🎉'].includes(e) && Date.now() - last > 1000) {
        last = Date.now();
        nsp.to(room).emit('react', e, name);
      }
    });
  });
}

web.listen(process.env.PORT || 3000, () => console.log('Casino ni G running'));
