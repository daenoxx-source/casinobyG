// Lucky 9 (Filipino card game), in memory only.
// Flow: waiting -> betting -> playing -> results -> betting (nobody wins before betting & starting).
const { randomInt } = require('crypto');
const { opening, HOLD, think } = require('./turns');
const START = 1000;
const MIN_BET = 10, MAX_BET = 500;
const pts = c => { const r = (c % 13) + 1; return r >= 10 ? 0 : r; };
const score = cards => cards.reduce((a, c) => a + pts(c), 0) % 10;
const shuffle = d => { for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; };

module.exports = io => {
  const nsp = io.of('/lucky9'), tables = new Map();

  function draw(t) {
    if (!t.deck || t.deck.length < 6) t.deck = shuffle([...Array(52).keys()]);
    return t.deck.pop();
  }

  function send(t) {
    const open = t.phase === 'results';
    const readyToStart = t.seats.length >= 2 && t.seats.every((s, i) => i === t.banker || s.bot || !s.id || s.hasBet);
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      nsp.to(me.id).emit('state', {
        code: t.code, opening: t.opening, phase: t.phase, banker: t.banker, turn: t.turn, msg: t.msg, you,
        readyToStart,
        min: MIN_BET, max: Math.max(MIN_BET, Math.min(MAX_BET, me.chips)),
        bankerCards: open ? t.bankerCards : t.bankerCards.map((_, i) => (i === 0 ? t.bankerCards[0] : -1)),
        bankerScore: open ? score(t.bankerCards) : null,
        seats: t.seats.map((s, i) => ({
          name: s.name, av: s.av, bot: !!s.bot, chips: s.chips, bet: s.bet, hasBet: !!s.hasBet, stood: s.stood, result: s.result,
          score: (i === you || open) && s.cards.length ? score(s.cards) : null,
          cards: i === you || open ? s.cards : s.cards.map(() => -1)
        }))
      });
    });
  }

  const nextBettor = t => (t.betOrder || []).find(i => t.seats[i] && !t.seats[i].hasBet) ?? -1;

  function placeBet(t, seatIdx, amount) {
    const s = t.seats[seatIdx];
    if (!s || seatIdx === t.banker) return;
    const val = Math.max(MIN_BET, Math.min(MAX_BET, s.chips, Math.floor(Number(amount) || 20)));
    if (s.chips < MIN_BET) s.chips = START;
    s.bet = Math.min(val, s.chips);
    s.hasBet = true;
    t.turn = nextBettor(t);
    if (t.turn < 0) return startRound(t);
    t.msg = `${t.seats[t.turn].name}'s turn to bet.`;
    send(t);
    autoBet(t);
  }

  function autoBet(t) {
    clearTimeout(t.timer);
    if (t.phase !== 'betting') return;
    const i = t.turn, s = t.seats[i];
    if (!s || (!s.bot && s.id)) return;
    const amt = Math.min([20, 30, 50][randomInt(3)], Math.max(MIN_BET, s.chips));
    t.timer = setTimeout(() => {
      if (t.phase === 'betting' && t.turn === i) placeBet(t, i, amt);
    }, think());
  }

  function openBetting(t) {
    clearTimeout(t.timer);
    t.phase = 'betting';
    t.bankerCards = [];
    t.ended = null;
    t.seats.forEach(s => {
      if (s.chips < MIN_BET) s.chips = START;
      s.cards = [];
      s.stood = false;
      s.result = null;
      s.hasBet = false;
      s.bet = Math.min(Math.max(MIN_BET, s.bet || 20), s.chips);
    });
    const n = t.seats.length;
    t.betOrder = [];
    for (let k = 1; k < n; k++) {
      const idx = (t.banker + k) % n;
      if (idx !== t.banker) t.betOrder.push(idx);
    }
    t.turn = nextBettor(t);
    if (t.turn < 0) {
      t.msg = 'Waiting for players to join…';
      return send(t);
    }
    t.msg = `${t.seats[t.turn].name}'s turn to bet.`;
    send(t);
    autoBet(t);
  }

  function canDeal(t) {
    if (t.phase !== 'betting' || t.seats.length < 2) return false;
    const activeBettors = (t.betOrder || []).map(i => t.seats[i]).filter(Boolean);
    if (!activeBettors.length || activeBettors.some(s => !s.hasBet || s.bet < MIN_BET)) return false;
    return activeBettors.some(s => s.hasBet && s.bet >= MIN_BET && s.chips >= s.bet);
  }

  function startRound(t) {
    if (!canDeal(t)) {
      t.msg = 'Every player must place a bet before starting.';
      return send(t);
    }
    clearTimeout(t.timer);
    t.phase = 'playing';
    t.bankerCards = [draw(t), draw(t)];
    t.seats.forEach((s, i) => {
      if (s.chips < MIN_BET) s.chips = START;
      s.result = null;
      if (i === t.banker) {
        s.cards = [draw(t), draw(t)];
        s.stood = true;
        return;
      }
      if (!s.hasBet || s.bet < MIN_BET || s.chips < s.bet) {
        s.cards = [];
        s.stood = true;
        s.bet = 0;
        return;
      }
      s.chips -= s.bet;
      s.cards = [draw(t), draw(t)];
      s.stood = score(s.cards) === 9;
    });
    const order = (t.betOrder || []).filter(i => i !== t.banker && t.seats[i]?.cards.length);
    if (!order.length) return openBetting(t);
    t.order = order;
    t.opening = { seat: order[0], name: t.seats[order[0]].name, id: Date.now() };
    t.turn = nextPlayer(t);
    if (t.turn < 0) return showdown(t);
    t.msg = `${t.seats[t.turn].name}'s turn: Hit or Stand.`;
    send(t);
    auto(t);
  }

  const nextPlayer = t => t.order.find(i => !t.seats[i].stood) ?? -1;

  function auto(t) {
    clearTimeout(t.timer);
    if (t.phase !== 'playing') return;
    const i = t.turn, s = t.seats[i];
    if (!s || (!s.bot && s.id)) return;
    t.timer = setTimeout(() => act(t, i, s.bot && score(s.cards) <= 5 ? 'hit' : 'stand'), think());
  }

  function act(t, you, move) {
    const s = t.seats[you];
    if (!s || !s.cards.length) return;
    if (move === 'hit' && s.cards.length < 3) s.cards.push(draw(t));
    s.stood = true;
    t.turn = nextPlayer(t);
    if (t.turn < 0) return showdown(t);
    t.msg = `${t.seats[t.turn].name}'s turn: Hit or Stand.`;
    send(t);
    auto(t);
  }

  function showdown(t) {
    t.phase = 'results'; t.turn = null;
    while (score(t.bankerCards) < 5 && t.bankerCards.length < 3) t.bankerCards.push(draw(t));
    const bScore = score(t.bankerCards);
    const banker = t.seats[t.banker];
    let nextBanker = t.banker;
    const before = banker.chips;
    for (let i = 0; i < t.seats.length; i++) {
      if (i === t.banker) continue;
      const s = t.seats[i];
      // Nobody can win or lose without having placed a bet and received cards
      if (!s.hasBet || s.bet < MIN_BET || s.cards.length < 2) continue;
      const pScore = score(s.cards);
      const pNat = s.cards.length === 2 && pScore === 9;
      const bNat = t.bankerCards.length === 2 && bScore === 9;
      if (pScore === bScore && pNat === bNat) {
        s.chips += s.bet; s.result = pScore === 0 ? 'Push (Sebo)' : 'Push';
      } else if ((pNat && !bNat) || (!bNat && pScore > bScore)) {
        s.chips += s.bet * 2; banker.chips = Math.max(0, banker.chips - s.bet);
        s.result = pNat ? 'Natural 9!' : 'Win';
        nextBanker = i;
      } else {
        banker.chips += s.bet;
        s.result = pScore === 0 ? 'Sebo Loss' : 'Lose';
      }
    }
    banker.result = banker.chips > before ? 'Banker wins' : banker.chips < before ? 'Banker loses' : 'Banker even';
    t.banker = nextBanker;
    t.ended = Date.now();
    t.msg = `Banker total: ${bScore}${bScore === 0 ? ' (Sebo)' : ''}. Next banker: ${t.seats[t.banker].name}.`;
    send(t);
  }

  nsp.on('connection', sock => {
    let t, token;
    const mine = () => t ? t.seats.findIndex(s => s.token === token && s.id === sock.id) : -1;

    sock.on('join', m => {
      if (t || !m || typeof m.token !== 'string' || m.token.length < 8) return;
      const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) return sock.emit('missing');
      let table = tables.get(code);
      if (!table && m.create === false) return sock.emit('missing');
      if (!table) {
        table = { code, seats: [], deck: [], banker: 0, turn: null, betOrder: [], bankerCards: [], phase: 'waiting', msg: 'Invite friends or add bots to start betting.' };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        const bi = table.seats.findIndex(x => x.bot);
        if (table.seats.length >= 6 && (bi < 0 || table.phase === 'playing' || table.phase === 'betting')) return sock.emit('full');
        const av = typeof m.av === 'string' && m.av.length < 9 ? m.av : '😎';
        s = { token, id: sock.id, name: String(m.name || 'Player').slice(0, 12), av, chips: START, bet: 20, hasBet: false, cards: [], stood: table.phase === 'playing', result: null };
        if (table.phase === 'playing') s.bet = 0;
        if (table.seats.length < 6) {
          table.seats.push(s);
          const idx = table.seats.length - 1;
          if (table.phase === 'betting' && idx !== table.banker) {
            table.betOrder = table.betOrder || [];
            if (!table.betOrder.includes(idx)) table.betOrder.push(idx);
          }
        } else {
          table.seats[bi] = s;
        }
      } else s.id = sock.id;
      t = table; clearTimeout(t.empty);
      if (t.phase === 'waiting' && t.seats.length >= 2) return openBetting(t);
      send(t);
    });

    sock.on('bet', n => {
      const you = mine();
      const val = Math.floor(Number(n));
      if (you < 0 || t.phase !== 'betting' || you === t.banker || you !== t.turn || !Number.isFinite(val) || val < MIN_BET || val > MAX_BET) return;
      const s = t.seats[you];
      if (s.chips >= val) placeBet(t, you, val);
    });

    sock.on('start', () => {
      if (!t || mine() < 0 || t.phase !== 'betting') return;
      startRound(t);
    });

    sock.on('action', move => {
      const you = mine();
      if (you >= 0 && t.phase === 'playing' && you === t.turn) act(t, you, move);
    });

    sock.on('bots', () => {
      if (mine() < 0 || t.phase !== 'waiting') return;
      while (t.seats.length < 3) t.seats.push({ token: 'bot' + t.seats.length, name: 'Bot ' + t.seats.length, av: '🤖', bot: true, chips: START, bet: 20, hasBet: false, cards: [], stood: false, result: null });
      const bi = t.seats.findIndex(s => s.bot);
      if (bi >= 0) t.banker = bi;
      openBetting(t);
    });

    sock.on('nextRound', () => {
      if (t && t.phase === 'results' && mine() >= 0 && Date.now() - (t.ended || 0) >= HOLD) openBetting(t);
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (s) s.id = null;
      if (t.seats.every(x => !x.id)) t.empty = setTimeout(() => { clearTimeout(t.timer); tables.delete(t.code); }, 60000);
      else if (t.phase === 'betting' && t.seats[t.turn] === s) autoBet(t);
      else if (t.phase === 'playing' && t.seats[t.turn] === s) auto(t);
    });
  });

  return () => [...tables.keys()];
};
