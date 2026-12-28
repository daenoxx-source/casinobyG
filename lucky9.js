// Lucky 9 (Filipino card game), in memory only.
const { randomInt } = require('crypto');
const { opening, PAUSE, HOLD, think } = require('./turns');
const START = 1000;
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
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      nsp.to(me.id).emit('state', {
        code: t.code, opening: t.opening, phase: t.phase, banker: t.banker, turn: t.turn, msg: t.msg, you,
        min: 10, max: Math.max(10, Math.min(500, me.chips)),
        bankerCards: open ? t.bankerCards : t.bankerCards.map((_, i) => (i === 0 ? t.bankerCards[0] : -1)),
        bankerScore: open ? score(t.bankerCards) : null,
        seats: t.seats.map((s, i) => ({
          name: s.name, av: s.av, bot: !!s.bot, chips: s.chips, bet: s.bet, stood: s.stood, result: s.result,
          score: i === you || open ? score(s.cards) : null,
          cards: i === you || open ? s.cards : s.cards.map(() => -1)
        }))
      });
    });
  }

  function startRound(t) {
    t.phase = 'playing'; t.msg = 'Draw a 3rd card or stand.';
    t.bankerCards = [draw(t), draw(t)];
    t.seats.forEach((s, i) => {
      if (s.chips < 10) s.chips = START;
      if (i !== t.banker) { s.bet = Math.min(s.bet || 20, s.chips); s.chips -= s.bet; }
      s.cards = [draw(t), draw(t)];
      s.stood = score(s.cards) === 9;
      s.result = null;
    });
    const players = t.seats.map((s, seat) => ({ seat, name: s.name })).filter(p => p.seat !== t.banker);
    t.opening = opening(players);
    const at = players.findIndex(p => p.seat === t.opening.seat);
    t.order = [...players.slice(at), ...players.slice(0, at)].map(p => p.seat);
    t.turn = nextPlayer(t);
    if (t.turn < 0) return showdown(t);
    send(t);
    auto(t);
  }

  const nextPlayer = t => t.order.find(i => !t.seats[i].stood) ?? -1;

  function auto(t) { // computer and disconnected players
    clearTimeout(t.timer);
    if (t.phase !== 'playing') return;
    const i = t.turn, s = t.seats[i];
    if (!s.bot && s.id) return;
    t.timer = setTimeout(() => act(t, i, s.bot && score(s.cards) <= 5 ? 'hit' : 'stand'), think());
  }

  function act(t, you, move) {
    const s = t.seats[you];
    if (move === 'hit' && s.cards.length < 3) s.cards.push(draw(t));
    s.stood = true;
    t.turn = nextPlayer(t);
    if (t.turn < 0) return showdown(t);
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
      if (s.cards.length < 2) continue;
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
        s.result = s.bet === 0 ? 'Lose' : (pScore === 0 ? 'Sebo Loss' : 'Lose');
      }
    }
    banker.result = banker.chips > before ? 'Banker wins' : banker.chips < before ? 'Banker loses' : 'Banker even';
    t.banker = nextBanker;
    t.ended = Date.now();
    t.msg = `Banker total: ${bScore}${bScore === 0 ? ' (Sebo)' : ''}. Banker rotates to ${t.seats[t.banker].name}.`;
    send(t);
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
        table = { code, seats: [], deck: [], banker: 0, turn: null, bankerCards: [], phase: 'waiting', msg: 'Waiting for players.' };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        if (table.seats.length >= 6) return sock.emit('full');
        const av = typeof m.av === 'string' && m.av.length < 9 ? m.av : '😎';
        s = { token, id: sock.id, name: String(m.name || 'Player').slice(0, 12), av, chips: START, bet: 20, cards: [], stood: table.phase === 'playing', result: null };
        if (table.phase === 'playing') s.bet = 0;
        table.seats.push(s);
      } else s.id = sock.id;
      t = table; clearTimeout(t.empty);
      if (t.phase === 'results' && !t.next) return startRound(t); // never cut the pause short
      if (t.phase === 'waiting' && t.seats.length >= 2) startRound(t);
      else send(t);
    });

    const mine = () => t ? t.seats.findIndex(s => s.token === token && s.id === sock.id) : -1;
    sock.on('bet', n => {
      const you = mine();
      const val = Math.floor(Number(n));
      if (you < 0 || t.phase === 'playing' || !Number.isFinite(val) || val < 10 || val > 500) return;
      if (t.seats[you].chips >= val) { t.seats[you].bet = val; send(t); }
    });
    sock.on('action', move => {
      const you = mine();
      if (you >= 0 && t.phase === 'playing' && you === t.turn) act(t, you, move);
    });
    sock.on('bots', () => {
      if (mine() < 0 || t.phase !== 'waiting') return;
      while (t.seats.length < 3) t.seats.push({ token: 'bot' + t.seats.length, name: 'Bot ' + t.seats.length, av: '🤖', bot: true, chips: START, bet: 20, cards: [], stood: false, result: null });
      startRound(t);
    });
    sock.on('nextRound', () => {
      if (t && t.phase === 'results' && mine() >= 0 && Date.now() - (t.ended || 0) >= HOLD) startRound(t);
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (s) s.id = null;
      if (t.seats.every(x => !x.id)) t.empty = setTimeout(() => { clearTimeout(t.timer); clearTimeout(t.next); tables.delete(t.code); }, 60000);
      else if (t.seats[t.turn] === s) auto(t);
    });
  });
  return () => [...tables.keys()];
};
