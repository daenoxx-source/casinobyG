// Unggoy-Unggoy ka (Filipino Old Maid / pares-pares), in memory only.
const { randomInt } = require('crypto');
const shuffle = d => { for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; };

const { opening, everyone, HOLD, think } = require('./turns');

function stripPairs(cards) {
  const byRank = new Map(), pairs = [], rest = [];
  for (const c of cards) {
    if (c === 52) { rest.push(c); continue; }
    const r = c % 13;
    if (byRank.has(r)) { pairs.push([byRank.get(r), c]); byRank.delete(r); }
    else byRank.set(r, c);
  }
  return { pairs, hand: [...byRank.values(), ...rest] };
}

module.exports = io => {
  const nsp = io.of('/unggoy'), tables = new Map();

  function send(t) {
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      nsp.to(me.id).emit('state', {
        code: t.code, opening: t.opening, phase: t.phase, turn: t.turn, target: t.target, oddMode: t.oddMode, msg: t.msg, you,
        seats: t.seats.map((s, i) => ({
          name: s.name, av: s.av, bot: !!s.bot, done: s.done, unggoy: s.unggoy,
          count: s.hand.length, discards: s.discards, drew: i === you ? s.drew : null,
          hand: (i === you || t.phase === 'results') ? s.hand : []
        }))
      });
    });
  }

  function nextAlive(t, from) {
    for (let k = 1; k <= t.seats.length; k++) {
      const i = (from + k) % t.seats.length;
      if (t.seats[i].hand.length > 0) return i;
    }
    return -1;
  }

  function checkFinish(t) {
    // one unmatched card left on the whole table ends the round
    if (t.seats.reduce((n, s) => n + stripPairs(s.hand).hand.length, 0) <= 1)
      for (const s of t.seats) { const r = stripPairs(s.hand); s.discards.push(...r.pairs); s.hand = r.hand; }
    for (const s of t.seats) if (s.hand.length === 0) s.done = true;
    const alive = t.seats.map((s, i) => ({ s, i })).filter(x => x.s.hand.length > 0);
    if (alive.length <= 1) {
      clearTimeout(t.timer); t.timer = null;
      t.phase = 'results'; t.ended = Date.now();
      if (alive.length === 1) {
        alive[0].s.unggoy = true;
        t.msg = `${alive[0].s.name} is the Unggoy!`;
      } else t.msg = 'Round complete';
      return true;
    }
    return false;
  }

  function start(t) {
    if (t.seats.length < 3) {
      while (t.seats.length < 3) t.seats.push({ name: 'Bot ' + (t.seats.length + 1), av: '🤖', bot: true, hand: [], discards: [], done: false, unggoy: false });
    }
    const deck = t.oddMode === 'joker'
      ? shuffle([...Array(52).keys(), 52])
      : shuffle([...Array(52).keys()]).slice(0, 51);
    for (const s of t.seats) { s.hand = []; s.discards = []; s.done = false; s.unggoy = false; }
    t.opening = opening(everyone(t.seats));
    let idx = t.opening.seat;
    while (deck.length) { t.seats[idx % t.seats.length].hand.push(deck.pop()); idx++; }
    for (const s of t.seats) {
      const { pairs, hand } = stripPairs(s.hand);
      s.discards = pairs;
      s.hand = s.bot ? shuffle(hand) : hand;
      s.drew = null;
    }
    t.phase = 'playing'; t.msg = 'Draw a card face-down from your neighbor.';
    if (!checkFinish(t)) {
      t.turn = nextAlive(t, t.opening.seat - 1);
      t.target = nextAlive(t, t.turn);
    }
    send(t);
    auto(t);
  }

  function auto(t) { // computer and disconnected players
    clearTimeout(t.timer);
    if (t.phase !== 'playing') return;
    const s = t.seats[t.turn];
    if (!s.bot && s.id) return;
    t.timer = setTimeout(() => take(t, t.turn), think());
  }

  function take(t, you, cardIdx) {
    if (t.phase !== 'playing' || t.turn !== you || t.target === you) return;
    const p = t.seats[you], targetSeat = t.seats[t.target];
    if (!p || p.done || !p.hand.length || !targetSeat || targetSeat.done || !targetSeat.hand.length) return;
    const pick = Number.isInteger(cardIdx) && cardIdx >= 0 && cardIdx < targetSeat.hand.length ? cardIdx : randomInt(targetSeat.hand.length);
    const [drawn] = targetSeat.hand.splice(pick, 1);
    p.hand.push(drawn);
    const r = p.bot ? stripPairs(p.hand) : { pairs: [], hand: p.hand };
    p.drew = drawn; p.discards.push(...r.pairs); p.hand = p.bot ? shuffle(r.hand) : r.hand;
    const pairs = r.pairs;
    t.msg = `${p.name} drew from ${targetSeat.name}${pairs.length ? ' and discarded a pair!' : '.'}`;
    if (!checkFinish(t)) {
      t.turn = nextAlive(t, you);
      t.target = nextAlive(t, t.turn);
    }
    send(t);
    auto(t);
  }

  nsp.on('connection', sock => {
    let t, token;
    sock.on('join', m => {
      if (t || !m || typeof m.token !== 'string' || m.token.length < 8) return;
      const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) return sock.emit('missing');
      let table = tables.get(code);
      if (!table && m.create === false) return sock.emit('missing');
      if (!table) {
        table = { code, seats: [], phase: 'waiting', turn: null, target: null, oddMode: m.oddMode === 'joker' ? 'joker' : 'remove51', msg: 'Waiting for players (3-5, no bots needed at 3+).' };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        const av = typeof m.av === 'string' && m.av.length < 9 ? m.av : '😎';
        const name = String(m.name || 'Player').slice(0, 12);
        if (table.phase === 'playing') {
          const bi = table.seats.findIndex(x => x.bot);
          if (bi < 0) return sock.emit('full');
          const old = table.seats[bi];
          s = { ...old, token, id: sock.id, name, av, bot: false, drew: null };
          table.seats[bi] = s;
          if (table.turn === bi) clearTimeout(table.timer);
        } else {
          table.seats = table.seats.filter(x => !x.bot);
          if (table.phase === 'results') { table.phase = 'waiting'; for (const x of table.seats) x.hand = []; }
          if (table.seats.length >= 5) return sock.emit('full');
          s = { token, id: sock.id, name, av, bot: false, hand: [], discards: [], done: false, unggoy: false };
          table.seats.push(s);
        }
      } else s.id = sock.id;
      t = table; clearTimeout(t.empty); send(t);
    });

    const mine = () => t ? t.seats.findIndex(s => s.token === token && s.id === sock.id) : -1;
    sock.on('start', () => { if (mine() >= 0 && t.phase !== 'playing' && Date.now() - (t.ended || 0) >= HOLD) start(t); });
    sock.on('arrange', order => {
      const s = t?.seats[mine()];
      if (!s || !Array.isArray(order) || order.length !== s.hand.length || new Set(order).size !== order.length || !order.every(c => s.hand.includes(c))) return;
      s.hand = [...order]; send(t);
    });
    sock.on('throw', cs => {
      const s = t?.seats[mine()];
      if (!s || s.done || t.phase !== 'playing' || !Array.isArray(cs) || cs.length !== 2 || cs[0] === cs[1]) return;
      if (!cs.every(c => c !== 52 && s.hand.includes(c)) || cs[0] % 13 !== cs[1] % 13) return;
      s.hand = s.hand.filter(c => !cs.includes(c)); s.discards.push(cs);
      t.msg = s.name + ' threw a pair.';
      if (!checkFinish(t)) {
        if (!t.seats[t.turn].hand.length) t.turn = nextAlive(t, t.turn);
        t.target = nextAlive(t, t.turn);
      }
      send(t); auto(t);
    });
    sock.on('draw', cardIdx => {
      const you = mine();
      if (you >= 0 && t.phase === 'playing' && you === t.turn) take(t, you, cardIdx);
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (s) s.id = null;
      if (t.seats.every(x => x.bot || !x.id)) t.empty = setTimeout(() => { clearTimeout(t.timer); tables.delete(t.code); }, 60000);
      else if (t.seats[t.turn] === s) auto(t);
    });
  });
  return () => [...tables.keys()];
};
