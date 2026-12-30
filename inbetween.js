// In-Between (Ace is low, no Joker), in memory only.
// Every player gets two posts of their own, then takes a turn: bet any amount up to the pot, or pass.
const { randomInt } = require('crypto');
const { opening, HOLD, think } = require('./turns');
const START = 1000, ANTE = 20, MIN = 10, MAX = 500;
const SHOW = +process.env.SHOW || 2500; // time to look at each drawn card
const rank = c => (c % 13) + 1; // 1 = Ace (lowest), 13 = King (highest)
const shuffle = d => { for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; };
function classifyPosts(cardA, cardB) {
  const diff = Math.abs(rank(cardA) - rank(cardB));
  if (diff === 0) return 'pair';
  if (diff === 1) return 'consecutive';
  return 'gap';
}
// Two-deck In-Between: keep both LOW and HIGH enabled for all pairs including A-A and K-K.
function canBetPairDirection(postRank, direction) {
  return direction === 'low' || direction === 'high';
}
function resolvePairBet(postRank, drawnRank, direction) {
  if (drawnRank === postRank) return 'lose';
  if (direction === 'low') return drawnRank < postRank ? 'win' : 'lose';
  if (direction === 'high') return drawnRank > postRank ? 'win' : 'lose';
  return 'invalid';
}
function resolveGapBet(lowRank, highRank, drawnRank) {
  return drawnRank > lowRank && drawnRank < highRank ? 'win' : 'lose';
}
const kind = posts => classifyPosts(posts[0], posts[1]);

module.exports = io => {
  const nsp = io.of('/inbetween'), tables = new Map();

  function send(t) {
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      const mine = t.phase === 'turn' && t.turn === you;
      const k = mine ? kind(me.posts) : null;
      const pr = mine ? rank(me.posts[0]) : null;
      const max = Math.min(MAX, t.pot, me.chips);
      const canBet = max >= MIN && t.pot >= MIN && me.chips >= MIN;
      nsp.to(me.id).emit('state', {
        code: t.code, opening: t.opening, phase: t.phase, pot: t.pot, turn: t.turn, msg: t.msg, you, result: t.result,
        kind: k,
        canLow: k === 'pair' ? canBet && canBetPairDirection(pr, 'low') : false,
        canHigh: k === 'pair' ? canBet && canBetPairDirection(pr, 'high') : false,
        canBet,
        min: MIN, max: canBet ? max : 0,
        seats: t.seats.map(s => ({ name: s.name, av: s.av, chips: s.chips, bet: s.bet, posts: s.posts, middle: s.middle, note: s.note }))
      });
    });
  }

  function ensurePot(t) {
    for (const s of t.seats) if (s.chips < MIN + ANTE) s.chips = START;
    if (t.pot < MIN) {
      for (const s of t.seats) { const a = Math.min(ANTE, s.chips); s.chips -= a; t.pot += a; }
    }
  }

  function startRound(t) {
    clearTimeout(t.timer);
    ensurePot(t);
    t.deck = shuffle([...Array(52).keys(), ...Array(52).keys()]); // two full 52-card decks (104 cards)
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
    ensurePot(t); // refill short stacks (< 30) before collecting re-ante when pot < 10
    t.turn = t.order.shift();
    t.phase = 'turn';
    const s = t.seats[t.turn], k = kind(s.posts);
    t.msg = k === 'pair' ? `${s.name} has a pair: bet Low, High, or pass.`
      : k === 'consecutive' ? `${s.name} has consecutive cards and must pay ${Math.min(ANTE, s.chips)}.`
      : `${s.name}'s turn: bet or pass.`;
    send(t);
    auto(t);
  }

  function finishRound(t) {
    clearTimeout(t.timer); t.timer = null;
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
      const max = Math.min(MAX, t.pot, s.chips);
      if (max < MIN) return act(t, i, 0);
      const clamp = amt => Math.max(MIN, Math.min(max, Math.floor(amt)));
      if (k === 'pair') {
        const dir = a <= 7 ? 'high' : 'low';
        return act(t, i, s.bot ? clamp(20) : 0, dir);
      }
      act(t, i, s.bot && Math.abs(a - b) > 6 ? clamp(t.pot >> 2) : 0);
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
      return settle(t, i, 'lose', `consecutive, paid ${fee}`);
    }
    if (amount === 0) return settle(t, i, 'pass', 'passed');
    const max = Math.min(MAX, t.pot, s.chips);
    if (max < MIN || !Number.isInteger(amount) || amount < MIN || amount > max) return;
    const a = rank(s.posts[0]), b = rank(s.posts[1]);
    if (k === 'pair') {
      const dir = choice === 'above' ? 'high' : choice === 'below' ? 'low' : choice;
      if ((dir !== 'low' && dir !== 'high') || !canBetPairDirection(a, dir)) return;
      s.bet = amount;
      s.middle = t.deck.pop();
      const m = rank(s.middle);
      const outcome = resolvePairBet(a, m, dir);
      if (outcome === 'win') {
        const pay = Math.min(amount, t.pot);
        s.chips += pay; t.pot -= pay;
        return settle(t, i, 'win', `won ${pay} (${dir.toUpperCase()})`);
      }
      const post = m === a;
      const lost = Math.min(s.chips, amount * (post && t.doublePenalty ? 2 : 1));
      s.chips -= lost; t.pot += lost;
      return settle(t, i, 'lose', `lost ${lost}${post ? ' (hit the post)' : ''}`);
    }
    s.bet = amount;
    s.middle = t.deck.pop();
    const m = rank(s.middle);
    const outcome = resolveGapBet(Math.min(a, b), Math.max(a, b), m);
    if (outcome === 'win') {
      const pay = Math.min(amount, t.pot);
      s.chips += pay; t.pot -= pay;
      return settle(t, i, 'win', `won ${pay}`);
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
