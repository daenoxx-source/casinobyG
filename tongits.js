// Tongits multiplayer (3 seats), in memory only.
const { randomInt } = require('crypto');
const shuffle = d => { for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; };
const { opening, everyone, HOLD, think } = require('./turns');
const rank = c => c % 13;
const suit = c => (c / 13) | 0;
const pts = c => Math.min(rank(c) + 1, 10);

function isMeld(cs) {
  if (!cs || cs.length < 3) return false;
  const rs = cs.map(rank).sort((a, b) => a - b);
  if (rs.every(r => r === rs[0])) return true;
  if (!cs.every(c => suit(c) === suit(cs[0]))) return false;
  return rs.every((r, i) => i === 0 || r === rs[i - 1] + 1);
}

function deadwood(hand, melds) {
  const used = new Set(melds.flat());
  return hand.filter(c => !used.has(c)).reduce((a, c) => a + pts(c), 0);
}

module.exports = io => {
  const nsp = io.of('/tongits'), tables = new Map();
  const bot = i => ({ name: 'Bot ' + (i + 1), av: '🤖', bot: true, hand: [], melds: [], token: 'bot' + i });

  function send(t) {
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      nsp.to(me.id).emit('state', {
        code: t.code, opening: t.opening, phase: t.phase, turn: t.turn, msg: t.msg, you, drew: !!t.seats[you]._drew,
        turnSeconds: t.turnSeconds || 30, turnDeadline: t.phase === 'playing' ? (t.turnDeadline || null) : null,
        discard: t.discard.at(-1) ?? null, stock: t.stock.length,
        seats: t.seats.map((s, i) => ({
          name: s.name, av: s.av, bot: !!s.bot, count: s.hand.length, melds: s.melds,
          hand: (i === you || t.phase === 'results') ? s.hand : [],
          dead: i === you || t.phase === 'results' ? deadwood(s.hand, s.melds) : null,
          result: s.result || null
        }))
      });
    });
  }

  function fillBots(t) {
    while (t.seats.length < 3) t.seats.push(bot(t.seats.length));
  }

  function clearTurn(t) {
    clearTimeout(t.turnTimer); t.turnTimer = null; t.turnDeadline = null;
  }

  function finishByStock(t) {
    clearTurn(t);
    t.phase = 'results'; t.ended = Date.now();
    let best = 1e9, win = 0;
    t.seats.forEach((x, i) => {
      const d = deadwood(x.hand, x.melds);
      x.result = d + ' pts';
      if (d < best) { best = d; win = i; }
    });
    t.seats[win].result = 'Win (' + best + ')';
    t.msg = t.seats[win].name + ' wins on points.';
    send(t);
  }

  function startTurnTimer(t) {
    clearTurn(t);
    if (t.phase !== 'playing') return;
    const secs = [15, 30, 60].includes(t.turnSeconds) ? t.turnSeconds : 30;
    t.turnSeconds = secs;
    const s = t.seats[t.turn];
    if (!s || s.bot || !s.id) return;
    t.turnDeadline = Date.now() + secs * 1000;
    t.turnTimer = setTimeout(() => {
      if (t.phase !== 'playing' || t.seats[t.turn] !== s) return;
      if (!s._drew) {
        if (t.stock.length) s.hand.push(t.stock.pop());
        else if (t.discard.length) s.hand.push(t.discard.pop());
        s._drew = true;
      }
      if (!s.hand.length) {
        clearTurn(t); t.phase = 'results'; t.ended = Date.now(); s.result = 'Tongits!'; t.msg = s.name + ' wins with Tongits!';
        return send(t);
      }
      const ri = randomInt(s.hand.length);
      const dumped = s.hand.splice(ri, 1)[0];
      t.discard.push(dumped);
      s._drew = false;
      t.msg = `${s.name} timed out — discarded a random card.`;
      if (!s.hand.length) {
        clearTurn(t); t.phase = 'results'; t.ended = Date.now(); s.result = 'Tongits!'; t.msg = s.name + ' wins with Tongits!';
        return send(t);
      }
      if (!t.stock.length) return finishByStock(t);
      nextTurn(t);
    }, secs * 1000);
  }

  function start(t) {
    clearTurn(t);
    fillBots(t);
    const deck = shuffle([...Array(52).keys()]);
    for (const s of t.seats) { s.hand = []; s.melds = []; s.result = null; s._drew = false; }
    t.opening = opening(everyone(t.seats));
    const first = t.opening.seat;
    t.seats.forEach((s, i) => { s.hand = deck.splice(0, i === first ? 13 : 12); });
    t.stock = deck;
    t.discard = [];
    t.phase = 'playing';
    t.turn = first;
    t.seats[first]._drew = true; // the starter holds 13 and discards first
    t.msg = 'Draw from stock or discard, meld, then discard.';
    startTurnTimer(t);
    send(t);
    botAct(t);
  }

  function nextTurn(t) {
    t.turn = (t.turn + 1) % t.seats.length;
    startTurnTimer(t);
    send(t);
    botAct(t);
  }

  function botAct(t) {
    if (t.phase !== 'playing') return;
    const s = t.seats[t.turn];
    if (!s || (!s.bot && s.id)) return;
    setTimeout(() => {
      if (t.phase !== 'playing' || t.seats[t.turn] !== s) return;
      if (s._drew) s._drew = false; // already holding the extra card
      else if (t.discard.length && randomInt(2)) s.hand.push(t.discard.pop());
      else if (t.stock.length) s.hand.push(t.stock.pop());
      // dump highest point card
      let best = 0, bi = 0;
      s.hand.forEach((c, i) => { if (pts(c) >= best) { best = pts(c); bi = i; } });
      t.discard.push(s.hand.splice(bi, 1)[0]);
      if (!s.hand.length) {
        clearTurn(t);
        t.phase = 'results'; t.ended = Date.now();
        s.result = 'Tongits!';
        t.msg = s.name + ' wins with Tongits!';
        return send(t);
      }
      if (!t.stock.length) return finishByStock(t);
      nextTurn(t);
    }, think());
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
        const initSecs = [15, 30, 60].includes(Number(m.timer)) ? Number(m.timer) : 30;
        table = { code, seats: [], phase: 'waiting', turn: 0, turnSeconds: initSecs, turnDeadline: null, stock: [], discard: [], msg: 'Invite friends, or start now and bots fill the empty seats.' };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        if (table.seats.filter(x => !x.bot).length >= 3) return sock.emit('full');
        const av = typeof m.av === 'string' && m.av.length < 9 ? m.av : '😎';
        s = { token, id: sock.id, name: String(m.name || 'Player').slice(0, 12), av, bot: false, hand: [], melds: [], result: null };
        // replace bot seat if any
        const bi = table.seats.findIndex(x => x.bot);
        if (bi >= 0 && table.phase !== 'playing') table.seats[bi] = s;
        else if (table.seats.length < 3) table.seats.push(s);
        else return sock.emit('full');
      } else s.id = sock.id;
      t = table; clearTimeout(t.empty);
      send(t);
    });

    sock.on('start', secs => {
      if (!t || t.phase === 'playing' || Date.now() - (t.ended || 0) < HOLD) return;
      if (t.seats.filter(s => !s.bot).length < 1) return;
      if ([15, 30, 60].includes(Number(secs))) t.turnSeconds = Number(secs);
      start(t);
    });

    sock.on('setTimer', secs => {
      if (!t || t.phase === 'playing' || ![15, 30, 60].includes(Number(secs))) return;
      t.turnSeconds = Number(secs);
      send(t);
    });

    sock.on('draw', fromDiscard => {
      if (!t || t.phase !== 'playing') return;
      const you = t.seats.findIndex(s => s.token === token && s.id === sock.id);
      if (you !== t.turn) return;
      const s = t.seats[you];
      if (s._drew) return;
      if (fromDiscard && t.discard.length) s.hand.push(t.discard.pop());
      else if (t.stock.length) s.hand.push(t.stock.pop());
      else return;
      t.msg = s.name + ' drew. Discard a card.';
      s._drew = true;
      send(t);
    });

    sock.on('meld', cards => {
      if (!t || t.phase !== 'playing') return;
      const you = t.seats.findIndex(s => s.token === token && s.id === sock.id);
      if (you !== t.turn) return;
      const s = t.seats[you];
      const set = Array.isArray(cards) ? cards.map(Number) : [];
      if (!isMeld(set) || !set.every(c => s.hand.includes(c))) return;
      for (const c of set) {
        const i = s.hand.indexOf(c);
        if (i >= 0) s.hand.splice(i, 1);
      }
      s.melds.push(set);
      if (!s.hand.length) {
        clearTurn(t);
        t.phase = 'results'; t.ended = Date.now(); s.result = 'Tongits!'; t.msg = s.name + ' wins with Tongits!';
      }
      send(t);
    });

    sock.on('discard', card => {
      if (!t || t.phase !== 'playing') return;
      const you = t.seats.findIndex(s => s.token === token && s.id === sock.id);
      if (you !== t.turn) return;
      const s = t.seats[you];
      const c = Number(card);
      const i = s.hand.indexOf(c);
      if (i < 0 || !s._drew) return;
      s.hand.splice(i, 1);
      t.discard.push(c);
      s._drew = false;
      if (!s.hand.length) {
        clearTurn(t);
        t.phase = 'results'; t.ended = Date.now(); s.result = 'Tongits!'; t.msg = s.name + ' wins with Tongits!';
        return send(t);
      }
      // fight / challenge simplified: if stock empty, lowest deadwood wins
      if (!t.stock.length) return finishByStock(t);
      nextTurn(t);
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (s) s.id = null;
      if (t.seats.every(x => !x.id)) t.empty = setTimeout(() => { clearTurn(t); tables.delete(t.code); }, 60000);
      else if (t.seats[t.turn] === s) { clearTurn(t); botAct(t); }
    });
  });

  return () => [...tables.keys()];
};
