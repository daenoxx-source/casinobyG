// In-Between (Ace-low, no Joker by default), in memory only.
const { randomInt } = require('crypto');
const START = 1000, ANTE = 20;
const rank = c => c % 13; // 0 = Ace (lowest), 12 = King
const shuffle = d => { for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; };

module.exports = io => {
  const nsp = io.of('/inbetween'), tables = new Map();

  function freshDeck(t) {
    if (!t.deck || t.deck.length < 6) t.deck = shuffle([...Array(52).keys()]);
    return t.deck;
  }

  function send(t) {
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      nsp.to(me.id).emit('state', {
        code: t.code, phase: t.phase, pot: t.pot, dealer: t.dealer, turn: t.turn,
        posts: t.posts, middle: t.middle, mode: t.mode, msg: t.msg, you,
        doublePenalty: !!t.doublePenalty, aceLow: true,
        seats: t.seats.map(s => ({ name: s.name, av: s.av, chips: s.chips, bet: s.bet }))
      });
    });
  }

  function dealPosts(t) {
    if (t.seats.length < 2) return;
    if (t.pot <= 0) for (const s of t.seats) { const a = Math.min(ANTE, s.chips); s.chips -= a; t.pot += a; }
    const d = freshDeck(t);
    t.posts = [d.pop(), d.pop()];
    t.middle = null;
    t.mode = null;
    const r0 = rank(t.posts[0]), r1 = rank(t.posts[1]);
    if (r0 === r1) {
      t.mode = 'pair'; t.phase = 'choice';
      t.msg = 'Matching posts! Choose Above or Below.';
    } else if (Math.abs(r0 - r1) === 1) {
      const forfeit = Math.min(ANTE, t.seats[t.turn].chips);
      t.seats[t.turn].chips -= forfeit; t.pot += forfeit;
      t.phase = 'resolved';
      t.msg = `Consecutive posts! ${t.seats[t.turn].name} forfeits ${forfeit} to the pot.`;
      setTimeout(() => rotate(t), 2200);
    } else {
      t.phase = 'wager';
      t.msg = 'Bet from minimum up to the pot (or pass).';
    }
    send(t);
  }

  function rotate(t) {
    if (!t.seats.length) return;
    t.dealer = (t.dealer + 1) % t.seats.length;
    t.turn = (t.dealer + 1) % t.seats.length;
    for (const s of t.seats) s.bet = 0;
    dealPosts(t);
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
        table = { code, seats: [], deck: [], pot: 0, dealer: 0, turn: 0, posts: [], middle: null, phase: 'waiting', doublePenalty: !!m.doublePenalty, msg: 'Waiting for players.' };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        const av = typeof m.av === 'string' && m.av.length < 9 ? m.av : '😎';
        s = { token, id: sock.id, name: String(m.name || 'Player').slice(0, 12), av, chips: START, bet: 0 };
        table.seats.push(s);
      } else s.id = sock.id;
      t = table;
      if (t.phase === 'waiting' && t.seats.length >= 2) rotate(t);
      else send(t);
    });

    sock.on('wager', ({ amount, choice }) => {
      if (!t || !['wager', 'choice'].includes(t.phase)) return;
      const you = t.seats.findIndex(s => s.token === token && s.id === sock.id);
      if (you !== t.turn) return;
      const s = t.seats[you];
      if (amount === 0) { t.msg = `${s.name} passed.`; return rotate(t); }
      const bet = Math.max(10, Math.min(Number(amount) || 0, t.pot, s.chips));
      s.chips -= bet; s.bet = bet;
      const mid = freshDeck(t).pop();
      t.middle = mid;
      const rm = rank(mid), r0 = rank(t.posts[0]), r1 = rank(t.posts[1]);
      let win = false;
      if (t.mode === 'pair') {
        win = choice === 'above' ? rm > r0 : choice === 'below' ? rm < r0 : false;
      } else {
        const lo = Math.min(r0, r1), hi = Math.max(r0, r1);
        win = rm > lo && rm < hi;
      }
      if (win) {
        const payout = Math.min(t.pot, bet * 2);
        t.pot -= payout; s.chips += payout;
        t.msg = `${s.name} won ${payout}!`;
      } else {
        const hitPost = rm === r0 || rm === r1;
        const extra = hitPost && t.doublePenalty ? Math.min(bet, s.chips) : 0;
        s.chips -= extra;
        t.pot += bet + extra;
        t.msg = `${s.name} lost${hitPost ? ' (hit post)' : ''} (+${bet + extra} to pot).`;
      }
      t.phase = 'resolved';
      send(t);
      setTimeout(() => rotate(t), 2400);
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (s) s.id = null;
      if (t.seats.every(x => !x.id)) tables.delete(t.code);
    });
  });
};
