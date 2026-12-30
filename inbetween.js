// In-Between (Ace is low, no Joker), in memory only.
// Every player gets two posts of their own, then takes a turn: bet any amount up to the pot, or pass.
const { randomInt } = require('crypto');
const { opening, HOLD, think } = require('./turns');
const START = 1000, ANTE = 20, MIN = 10;
const SHOW = +process.env.SHOW || 2500; // time to look at each drawn card
const rank = c => c % 13; // 0 = Ace (lowest), 12 = King
const shuffle = d => { for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; };
const kind = posts => {
  const gap = Math.abs(rank(posts[0]) - rank(posts[1]));
  return gap === 0 ? 'pair' : gap === 1 ? 'consecutive' : 'between';
};

module.exports = io => {
  const nsp = io.of('/inbetween'), tables = new Map();

  function send(t) {
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      const mine = t.phase === 'turn' && t.turn === you;
      nsp.to(me.id).emit('state', {
        code: t.code, opening: t.opening, phase: t.phase, pot: t.pot, turn: t.turn, msg: t.msg, you, result: t.result,
        kind: mine ? kind(me.posts) : null,
        min: Math.min(MIN, t.pot, me.chips), max: Math.min(t.pot, me.chips),
        seats: t.seats.map(s => ({ name: s.name, av: s.av, chips: s.chips, bet: s.bet, posts: s.posts, middle: s.middle, note: s.note }))
      });
    });
  }

  function ante(t) {
    for (const s of t.seats) { const a = Math.min(ANTE, s.chips); s.chips -= a; t.pot += a; }
  }

  function startRound(t) {
    clearTimeout(t.timer);
    for (const s of t.seats) if (s.chips < MIN + ANTE) s.chips = START;
    if (t.pot < MIN) ante(t);
    t.deck = shuffle([...Array(52).keys()]);
    for (const s of t.seats) { s.posts = [t.deck.pop(), t.deck.pop()]; s.middle = null; s.bet = 0; s.note = ''; }
    t.opening = opening(t.seats.map((s, seat) => ({ seat, name: s.name })));
    const n = t.seats.length;
    t.order = Array.from({ length: n }, (_, k) => (t.opening.seat + k) % n);
    t.result = null;
    nextTurn(t);
  }

  function nextTurn(t) {
    clearTimeout(t.timer);
    if (!t.order.length) return finishRound(t);
    if (t.pot < MIN) ante(t); // someone took the pot: everyone puts in again
    t.turn = t.order.shift();
    t.phase = 'turn';
    const s = t.seats[t.turn], k = kind(s.posts);
    t.msg = k === 'pair' ? `${s.name} has a pair: bet Above or Below.`
      : k === 'consecutive' ? `${s.name} has no gap and must pay ${Math.min(ANTE, s.chips)}.`
      : `${s.name}'s turn: bet or pass.`;
    send(t);
    auto(t);
  }

  function finishRound(t) {
    t.phase = 'results'; t.turn = null; t.ended = Date.now(); t.msg = 'Round over. Ready for the next round!';
    send(t);
  }

  function auto(t) { // computer and disconnected players
    clearTimeout(t.timer);
    if (t.phase !== 'turn') return;
    const i = t.turn, s = t.seats[i];
    if (!s.bot && s.id) return;
    t.timer = setTimeout(() => {
      const k = kind(s.posts), a = rank(s.posts[0]), b = rank(s.posts[1]);
      if (k === 'consecutive') return act(t, i, 0);
      if (k === 'pair') return act(t, i, s.bot ? 20 : 0, a < 6 ? 'above' : 'below');
      act(t, i, s.bot && Math.abs(a - b) > 6 ? Math.max(MIN, Math.min(50, t.pot >> 2)) : 0);
    }, think());
  }

  function settle(t, i, outcome, text) {
    const s = t.seats[i];
    s.note = text; t.msg = `${s.name}: ${text}`;
    t.result = { id: t.opening.id + ':' + i, seat: i, outcome };
    t.phase = 'resolved';
    send(t);
    clearTimeout(t.timer);
    t.timer = setTimeout(() => nextTurn(t), SHOW);
  }

  function act(t, i, amount, choice) {
    if (t.phase !== 'turn' || t.turn !== i) return;
    const s = t.seats[i], k = kind(s.posts);
    if (k === 'consecutive') {
      const fee = Math.min(ANTE, s.chips);
      s.chips -= fee; t.pot += fee;
      return settle(t, i, 'lose', `no gap, paid ${fee}`);
    }
    if (amount === 0) return settle(t, i, 'pass', 'passed');
    const min = Math.min(MIN, t.pot, s.chips), max = Math.min(t.pot, s.chips);
    if (!Number.isInteger(amount) || amount < min || amount > max) return;
    if (k === 'pair' && choice !== 'above' && choice !== 'below') return;
    s.bet = amount;
    s.middle = t.deck.pop();
    const m = rank(s.middle), a = rank(s.posts[0]), b = rank(s.posts[1]);
    const win = k === 'pair' ? (choice === 'above' ? m > a : m < a) : m > Math.min(a, b) && m < Math.max(a, b);
    if (win) { // the stake never leaves your stack; you take the same amount from the pot
      s.chips += amount; t.pot -= amount;
      return settle(t, i, 'win', `won ${amount}`);
    }
    const post = m === a || m === b;
    const lost = Math.min(s.chips, amount * (post && t.doublePenalty ? 2 : 1));
    s.chips -= lost; t.pot += lost;
    settle(t, i, 'lose', `lost ${lost}${post ? ' (hit the post)' : ''}`);
  }

  const person = (token, id, name, av, bot) => ({ token, id, name, av, bot, chips: START, bet: 0, posts: null, middle: null, note: '' });

  nsp.on('connection', sock => {
    let t, token;
    sock.on('join', m => {
      if (t || !m || typeof m.token !== 'string' || m.token.length < 8) return;
      const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) return sock.emit('missing');
      let table = tables.get(code);
      if (!table && m.create === false) return sock.emit('missing');
      if (!table) {
        table = { code, seats: [], deck: [], order: [], pot: 0, turn: null, phase: 'waiting', result: null, doublePenalty: !!m.doublePenalty, msg: 'Waiting for players.' };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        const av = typeof m.av === 'string' && m.av.length < 9 ? m.av : '😎';
        const bi = table.seats.findIndex(x => x.bot);
        if (table.seats.length < 6) {
          s = person(token, sock.id, String(m.name || 'Player').slice(0, 12), av, false); // joins the next round
          table.seats.push(s);
        } else if (bi >= 0 && table.phase !== 'turn') {
          s = person(token, sock.id, String(m.name || 'Player').slice(0, 12), av, false);
          table.seats[bi] = s;
        } else return sock.emit('full');
      } else s.id = sock.id;
      t = table; clearTimeout(t.empty);
      if (t.phase === 'waiting' && t.seats.length >= 2) return startRound(t);
      if (t.phase === 'results' && !t.timer) return startRound(t);
      send(t);
    });

    const mine = () => t ? t.seats.findIndex(s => s.token === token && s.id === sock.id) : -1;
    sock.on('wager', d => {
      const you = mine();
      if (you >= 0 && d) act(t, you, d.amount, d.choice);
    });
    sock.on('bots', () => {
      if (mine() < 0 || t.phase !== 'waiting') return;
      while (t.seats.length < 3) t.seats.push(person('bot' + t.seats.length, null, 'Bot ' + t.seats.length, '🤖', true));
      startRound(t);
    });
    sock.on('nextRound', () => {
      if (t && t.phase === 'results' && mine() >= 0 && Date.now() - (t.ended || 0) >= HOLD) startRound(t);
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (s) s.id = null;
      if (t.seats.every(x => !x.id)) t.empty = setTimeout(() => { clearTimeout(t.timer); tables.delete(t.code); }, 60000);
      else if (t.seats[t.turn] === s) auto(t);
    });
  });
  return () => [...tables.keys()];
};
