// UNO No Mercy by G (6-14 players, 3x 168-card decks = 504 cards), in memory only.
const { randomInt } = require('crypto');
const { HOLD } = require('./turns');

const COLORS = ['R', 'Y', 'G', 'B'];
const COLOR_NAMES = { R: 'RED', Y: 'YELLOW', G: 'GREEN', B: 'BLUE' };
const DECKS = 3; // 3 x 168 = 504 cards
const HAND_SIZE = 7;
const MERCY_LIMIT = 25;
const MIN_PLAYERS = 6;
const MAX_PLAYERS = 14;
const VALID_TIMERS = [15, 30, 45];

const BOT_NAMES = [
  'Speedy_99', 'CardShark', 'Player 4', 'MegaUno', 'BluffMaster',
  'ToxicDraw', 'NeonAce', 'Mercy_No', 'GhostDeck', 'Rival_4',
  'WildCard', 'HexStack', 'Vortex_X', 'AceBurner'
];
const BOT_AVS = ['🤖', '🦊', '🐯', '🦁', '🐼', '🐉', '👑', '😎', '🔥', '⚡', '🎯', '🃏', '🦅'];

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Builds one exact 168-card UNO No Mercy deck.
// Per color (36 cards x 4 = 144): 0x1, 1-9x2 (18), Skipx3, Reversex3, SkipEveryonex2, DiscardAllx3, +2x3, +4x3
// Wilds (24 cards): Wild+6 x8, Wild+10 x4, WildRev+4 x8, Wild+4 x4
function makeOneDeck(startUid) {
  let uid = startUid;
  const cards = [];
  const push = (color, kind, value, drawValue = 0) => {
    cards.push({ id: uid++, color, kind, value, drawValue });
  };
  for (const c of COLORS) {
    push(c, 'num', 0);
    for (let n = 1; n <= 9; n++) { push(c, 'num', n); push(c, 'num', n); }
    for (let i = 0; i < 3; i++) push(c, 'skip', 'Skip');
    for (let i = 0; i < 3; i++) push(c, 'rev', 'Reverse');
    for (let i = 0; i < 2; i++) push(c, 'skipall', 'SkipAll');
    for (let i = 0; i < 3; i++) push(c, 'discardall', 'DiscardAll');
    for (let i = 0; i < 3; i++) push(c, 'draw', '+2', 2);
    for (let i = 0; i < 3; i++) push(c, 'draw', '+4', 4);
  }
  for (let i = 0; i < 8; i++) push('W', 'wild_draw', 'W+6', 6);
  for (let i = 0; i < 4; i++) push('W', 'wild_draw', 'W+10', 10);
  for (let i = 0; i < 8; i++) push('W', 'wild_rev_draw', 'WR+4', 4);
  for (let i = 0; i < 4; i++) push('W', 'wild_draw', 'W+4', 4);
  return { cards, nextUid: uid };
}

function makeShoe() {
  let uid = 1;
  let shoe = [];
  for (let d = 0; d < DECKS; d++) {
    const made = makeOneDeck(uid);
    shoe = shoe.concat(made.cards);
    uid = made.nextUid;
  }
  return shuffle(shoe);
}

const isDrawCard = c => c.drawValue > 0;
const isWild = c => c.color === 'W';

function canPlay(card, top, activeColor, stack, stackTopValue) {
  if (!card) return false;
  if (stack > 0) {
    return isDrawCard(card) && card.drawValue >= stackTopValue;
  }
  if (isWild(card)) return true;
  if (!top) return true;
  if (card.color === activeColor) return true;
  if (card.kind === 'num' && top.kind === 'num' && card.value === top.value) return true;
  if (card.kind !== 'num' && card.kind === top.kind && card.value === top.value) return true;
  return false;
}

function dominantColor(hand) {
  const tally = { R: 0, Y: 0, G: 0, B: 0 };
  for (const c of hand) if (tally[c.color] !== undefined) tally[c.color]++;
  let best = 'R', max = -1;
  for (const k of COLORS) {
    if (tally[k] > max) { max = tally[k]; best = k; }
  }
  return best;
}

function formatClock(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}

module.exports = io => {
  const nsp = io.of('/unonomercy');
  const tables = new Map();

  function addLog(t, text, kind = 'info') {
    const stamp = t.startedAt ? formatClock(Date.now() - t.startedAt) : '00:00';
    t.log.push({ id: ++t.logId, time: stamp, text, kind });
    if (t.log.length > 40) t.log.shift();
  }

  function pushBanner(t, kind, title, subtitle, seat = null) {
    t.banner = { id: ++t.bannerId, kind, title, subtitle, seat, at: Date.now() };
  }

  function refillDrawIfNeeded(t) {
    if (t.drawPile.length > 0) return;
    if (t.discardPile.length <= 1) return;
    const top = t.discardPile.pop();
    t.drawPile = shuffle(t.discardPile.splice(0));
    t.discardPile = [top];
    addLog(t, 'Discard pile reshuffled into draw pile.', 'info');
  }

  function drawOne(t) {
    refillDrawIfNeeded(t);
    if (!t.drawPile.length) return null;
    return t.drawPile.pop();
  }

  function aliveSeats(t) {
    return t.seats.map((s, i) => ({ s, i })).filter(({ s }) => !s.eliminated);
  }

  function nextAliveFrom(t, fromIdx, steps = 1, dir = t.direction) {
    const n = t.seats.length;
    if (!n) return -1;
    let idx = fromIdx;
    let remaining = steps;
    let guard = 0;
    while (remaining > 0 && guard++ < n * 4) {
      idx = (idx + dir + n) % n;
      if (!t.seats[idx].eliminated) remaining--;
    }
    return t.seats[idx]?.eliminated ? -1 : idx;
  }

  function checkVictory(t) {
    if (t.phase !== 'playing') return true;
    const winnerShed = t.seats.findIndex(s => !s.eliminated && s.hand.length === 0);
    if (winnerShed >= 0) {
      endRound(t, winnerShed, 'shed');
      return true;
    }
    const alive = aliveSeats(t);
    if (alive.length <= 1) {
      endRound(t, alive[0]?.i ?? 0, 'mercy');
      return true;
    }
    return false;
  }

  function endRound(t, winIdx, reason) {
    clearTimeout(t.turnTimer);
    clearTimeout(t.botTimer);
    t.turnTimer = null;
    t.botTimer = null;
    t.turnDeadline = null;
    t.pending = null;
    t.phase = 'results';
    t.ended = Date.now();
    t.winner = winIdx;
    t.winReason = reason;
    const w = t.seats[winIdx];
    w.wins = (w.wins || 0) + 1;
    const msg = reason === 'mercy'
      ? `${w.name} is the LAST PLAYER STANDING!`
      : `${w.name} emptied their hand and wins!`;
    t.msg = msg;
    addLog(t, msg, 'win');
    pushBanner(t, 'win', `${w.name} WINS!`, reason === 'mercy' ? 'Last Player Standing (Mercy Victory)' : 'Shedding Victory — 0 Cards Left!', winIdx);
    send(t);
  }

  // Mercy threshold check — can trigger mid-turn at any moment when hand >= 25.
  function checkMercy(t, seatIdx) {
    const s = t.seats[seatIdx];
    if (!s || s.eliminated || s.hand.length < MERCY_LIMIT) return false;
    const count = s.hand.length;
    s.eliminated = true;
    s.koCards = count;
    s.saidUno = false;
    t.drawPile = shuffle(t.drawPile.concat(s.hand));
    s.hand = [];
    addLog(t, `${s.name} KNOCKED OUT (${count}/${MERCY_LIMIT} cards)! Cards returned to deck.`, 'ko');
    pushBanner(t, 'ko', `${s.name} KNOCKED OUT!`, `${count}/${MERCY_LIMIT} cards — shuffled back into deck`, seatIdx);
    return true;
  }

  function send(t) {
    const top = t.discardPile.at(-1) || null;
    const aliveCount = aliveSeats(t).length;
    const hostToken = t.seats.find(s => !s.bot && s.id)?.token || t.host;
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      const myTurn = t.phase === 'playing' && t.turn === you && !me.eliminated;
      const playableIds = myTurn && !t.pending
        ? me.hand.filter(c => canPlay(c, top, t.activeColor, t.stack, t.stackTopValue)).map(c => c.id)
        : [];
      const pendingForMe = myTurn && t.pending ? t.pending : null;
      nsp.to(me.id).emit('state', {
        code: t.code,
        round: t.round,
        dealId: t.dealId || 0,
        phase: t.phase,
        targetPlayers: t.targetPlayers,
        turnSeconds: t.turnSeconds,
        turnDeadline: t.phase === 'playing' ? t.turnDeadline : null,
        startedAt: t.startedAt || null,
        direction: t.direction,
        turn: t.turn,
        activeColor: t.activeColor,
        stack: t.stack,
        stackTopValue: t.stackTopValue,
        drawCount: t.drawPile.length,
        topCard: top,
        you,
        isHost: me.token === hostToken,
        aliveCount,
        msg: t.msg,
        winner: t.winner,
        winReason: t.winReason,
        banner: t.banner,
        log: t.log.slice(-24),
        playableIds,
        pending: pendingForMe,
        hand: me.hand,
        seats: t.seats.map((s, i) => ({
          seatNum: i + 1,
          name: s.name,
          av: s.av,
          bot: !!s.bot,
          ready: !!s.ready,
          count: s.hand.length,
          eliminated: !!s.eliminated,
          koCards: s.koCards || 0,
          wins: s.wins || 0,
          saidUno: !!s.saidUno,
          connected: !!s.id || !!s.bot
        }))
      });
    });
  }

  function advanceTurn(t, steps = 1) {
    if (checkVictory(t)) return;
    t.pending = null;
    if (steps === 0) {
      // Skip Everyone: current player keeps turn
      if (t.seats[t.turn]?.eliminated) {
        t.turn = nextAliveFrom(t, t.turn, 1);
      }
    } else {
      t.turn = nextAliveFrom(t, t.turn, steps);
    }
    if (t.turn < 0) return checkVictory(t);
    const cur = t.seats[t.turn];
    t.msg = t.stack > 0
      ? `${cur.name}: Stack +${t.stackTopValue}+ or draw +${t.stack}!`
      : `${cur.name}'s turn`;
    scheduleTurn(t);
    send(t);
  }

  function scheduleTurn(t) {
    clearTimeout(t.turnTimer);
    clearTimeout(t.botTimer);
    t.turnTimer = null;
    t.botTimer = null;
    if (t.phase !== 'playing') return;
    const s = t.seats[t.turn];
    if (!s || s.eliminated) return;
    const secs = VALID_TIMERS.includes(t.turnSeconds) ? t.turnSeconds : 30;
    t.turnDeadline = Date.now() + secs * 1000;
    t.turnTimer = setTimeout(() => autoResolveTurn(t, t.turn, true), secs * 1000);
    if (s.bot || !s.id) {
      t.botTimer = setTimeout(() => autoResolveTurn(t, t.turn, false), 1100 + randomInt(700));
    }
  }

  function autoResolveTurn(t, seatIdx, isTimeout) {
    if (t.phase !== 'playing' || t.turn !== seatIdx) return;
    const s = t.seats[seatIdx];
    if (!s || s.eliminated) return;

    if (t.pending) {
      if (t.pending.type === 'color') {
        const col = dominantColor(s.hand);
        if (isTimeout) addLog(t, `${s.name} timed out — chose ${COLOR_NAMES[col]}.`, 'info');
        return resolvePendingColor(t, seatIdx, col);
      }
      if (t.pending.type === 'swap') {
        const targets = aliveSeats(t).filter(x => x.i !== seatIdx);
        if (!targets.length) return advanceTurn(t, 1);
        targets.sort((a, b) => a.s.hand.length - b.s.hand.length);
        if (isTimeout) addLog(t, `${s.name} timed out — auto-swapped.`, 'info');
        return resolvePendingSwap(t, seatIdx, targets[0].i);
      }
    }

    const top = t.discardPile.at(-1);
    const legal = s.hand.filter(c => canPlay(c, top, t.activeColor, t.stack, t.stackTopValue));

    if (t.stack > 0) {
      if (isTimeout) {
        return takePenaltyStack(t, seatIdx, true);
      }
      if (legal.length) {
        // Stack lowest qualifying draw card to save huge wilds when possible
        legal.sort((a, b) => a.drawValue - b.drawValue);
        const chosen = legal[0];
        const color = isWild(chosen) ? dominantColor(s.hand) : chosen.color;
        if (s.hand.length === 2 && (s.bot ? randomInt(100) < 88 : false)) s.saidUno = true;
        return executePlay(t, seatIdx, chosen.id, color, null);
      }
      return takePenaltyStack(t, seatIdx, false);
    }

    if (isTimeout) {
      const c = drawOne(t);
      if (c) s.hand.push(c);
      if (s.hand.length > 1) s.saidUno = false;
      addLog(t, `TIME'S UP! ${s.name} didn't discard in time (+1 card).`, 'warn');
      const ko = checkMercy(t, seatIdx);
      if (!ko) {
        pushBanner(t, 'timeout', `TIME'S UP! ${s.name.toUpperCase()}`, `No card discarded — +1 penalty card`, seatIdx);
      }
      if (checkVictory(t)) return;
      return advanceTurn(t, 1);
    }

    if (legal.length) {
      // Smart priority for bots: draw cards & special actions when threatening
      legal.sort((a, b) => {
        const rank = c => (c.kind === 'discardall' ? 5 : c.kind === 'skipall' ? 4 : c.kind === 'num' && c.value === 7 ? 3 : isDrawCard(c) ? 2 : 1);
        return rank(b) - rank(a);
      });
      const chosen = legal[0];
      const color = isWild(chosen) ? dominantColor(s.hand) : chosen.color;
      let swapTarget = null;
      if (chosen.kind === 'num' && chosen.value === 7) {
        const targets = aliveSeats(t).filter(x => x.i !== seatIdx);
        targets.sort((a, b) => a.s.hand.length - b.s.hand.length);
        swapTarget = targets[0]?.i ?? null;
      }
      if (s.hand.length === 2 && s.bot && randomInt(100) < 88) s.saidUno = true;
      return executePlay(t, seatIdx, chosen.id, color, swapTarget);
    }

    drawUntilPlayable(t, seatIdx, true);
  }

  function takePenaltyStack(t, seatIdx, isTimeout = false) {
    const s = t.seats[seatIdx];
    const stackAmt = t.stack;
    const total = stackAmt + (isTimeout ? 1 : 0);
    let drawn = 0;
    for (let i = 0; i < total; i++) {
      const c = drawOne(t);
      if (!c) break;
      s.hand.push(c);
      drawn++;
      if (s.hand.length >= MERCY_LIMIT) break;
    }
    if (s.hand.length > 1) s.saidUno = false;
    t.stack = 0;
    t.stackTopValue = 0;
    if (isTimeout) {
      addLog(t, `TIME'S UP! ${s.name} drew ${drawn} cards (+${stackAmt} stack, +1 timeout) — now ${s.hand.length}/${MERCY_LIMIT}.`, 'warn');
    } else {
      addLog(t, `${s.name} drew ${drawn} penalty cards (now ${s.hand.length}/${MERCY_LIMIT}).`, 'warn');
    }
    const ko = checkMercy(t, seatIdx);
    if (!ko && isTimeout) {
      pushBanner(t, 'timeout', `TIME'S UP! ${s.name.toUpperCase()}`, `No card discarded — drew +${drawn} (+${stackAmt} stack, +1 timeout)`, seatIdx);
    } else if (!ko) {
      pushBanner(t, 'stack', `DREW +${drawn} PENALTY`, `${s.name} took the stack (${s.hand.length}/${MERCY_LIMIT})`, seatIdx);
    }
    if (ko && checkVictory(t)) return;
    advanceTurn(t, 1);
  }

  function drawUntilPlayable(t, seatIdx, isAuto = false) {
    const s = t.seats[seatIdx];
    const top = t.discardPile.at(-1);
    let drawn = 0;
    let found = null;
    while (drawn < 25) {
      const c = drawOne(t);
      if (!c) break;
      s.hand.push(c);
      drawn++;
      if (s.hand.length > 1) s.saidUno = false;
      if (s.hand.length >= MERCY_LIMIT) {
        addLog(t, `${s.name} drew ${drawn} card${drawn === 1 ? '' : 's'} and hit ${s.hand.length}/${MERCY_LIMIT}!`, 'ko');
        checkMercy(t, seatIdx);
        if (checkVictory(t)) return;
        return advanceTurn(t, 1);
      }
      if (canPlay(c, top, t.activeColor, 0, 0)) {
        found = c;
        break;
      }
    }
    if (!found) {
      addLog(t, `${s.name} drew ${drawn} cards (deck empty). Turn passed.`, 'info');
      pushBanner(t, 'draw', 'DRAW EMPTY', `${s.name} drew +${drawn} — turn passed`, seatIdx);
      return advanceTurn(t, 1);
    }
    addLog(t, `${s.name} drew ${drawn} card${drawn === 1 ? '' : 's'} and immediately played ${cardLabel(found)}!`, 'info');
    if (drawn > 0) {
      pushBanner(t, 'draw', `AUTO-DREW +${drawn}`, `${s.name} played ${cardLabel(found)}`, seatIdx);
    }
    if (isWild(found)) {
      if (isAuto || s.bot || !s.id) {
        return executePlay(t, seatIdx, found.id, dominantColor(s.hand), null);
      }
      // Pause to let the human choose wild color (card stays in hand until chosen)
      t.pending = { type: 'color', cardId: found.id, fromDraw: true };
      t.msg = `${s.name}: Pick a color for ${cardLabel(found)}!`;
      scheduleTurn(t);
      return send(t);
    }
    if (found.kind === 'num' && found.value === 7) {
      if (isAuto || s.bot || !s.id) {
        const targets = aliveSeats(t).filter(x => x.i !== seatIdx);
        targets.sort((a, b) => a.s.hand.length - b.s.hand.length);
        return executePlay(t, seatIdx, found.id, found.color, targets[0]?.i ?? null);
      }
      t.discardPile.push(s.hand.splice(s.hand.findIndex(x => x.id === found.id), 1)[0]);
      t.activeColor = found.color;
      t.pending = { type: 'swap' };
      t.msg = `${s.name}: Played 7 — choose a player to swap hands with!`;
      scheduleTurn(t);
      return send(t);
    }
    return executePlay(t, seatIdx, found.id, found.color, null);
  }

  function cardLabel(c) {
    if (!c) return '';
    if (c.kind === 'wild_draw') return `Wild ${c.value.slice(1)}`;
    if (c.kind === 'wild_rev_draw') return 'Wild Reverse +4';
    const cn = COLOR_NAMES[c.color] || '';
    if (c.kind === 'num') return `${cn} ${c.value}`;
    if (c.kind === 'skipall') return `${cn} Skip Everyone`;
    if (c.kind === 'discardall') return `${cn} Discard All`;
    return `${cn} ${c.value}`;
  }

  function resolvePendingColor(t, seatIdx, color) {
    if (!t.pending || t.pending.type !== 'color' || !COLORS.includes(color)) return;
    const cardId = t.pending.cardId;
    t.pending = null;
    executePlay(t, seatIdx, cardId, color, null);
  }

  function resolvePendingSwap(t, seatIdx, targetIdx) {
    if (!t.pending || t.pending.type !== 'swap') return;
    const s = t.seats[seatIdx];
    const target = t.seats[targetIdx];
    if (!target || target.eliminated || targetIdx === seatIdx) return;
    t.pending = null;
    const tmp = s.hand;
    s.hand = target.hand;
    target.hand = tmp;
    s.saidUno = false;
    target.saidUno = false;
    addLog(t, `${s.name} swapped hands with ${target.name} (${s.hand.length} ↔ ${target.hand.length})!`, 'special');
    pushBanner(t, 'swap', 'HAND SWAP!', `${s.name} ↔ ${target.name}`, seatIdx);
    if (checkVictory(t)) return;
    advanceTurn(t, 1);
  }

  function executePlay(t, seatIdx, cardId, chosenColor, swapTarget) {
    const s = t.seats[seatIdx];
    if (!s || s.eliminated) return;
    const idx = s.hand.findIndex(c => c.id === cardId);
    if (idx < 0) return;
    const card = s.hand[idx];
    const top = t.discardPile.at(-1);
    if (!canPlay(card, top, t.activeColor, t.stack, t.stackTopValue)) return;

    if (isWild(card) && !COLORS.includes(chosenColor)) {
      t.pending = { type: 'color', cardId: card.id };
      t.msg = `${s.name}: Choose a color!`;
      scheduleTurn(t);
      return send(t);
    }

    s.hand.splice(idx, 1);
    t.discardPile.push(card);
    t.activeColor = isWild(card) ? chosenColor : card.color;

    if (s.hand.length > 1) s.saidUno = false;

    // Discard All: dump every card matching that color at once
    if (card.kind === 'discardall') {
      const dropped = [];
      for (let i = s.hand.length - 1; i >= 0; i--) {
        if (s.hand[i].color === card.color) {
          dropped.push(s.hand.splice(i, 1)[0]);
        }
      }
      if (dropped.length) {
        t.discardPile.pop();
        t.discardPile.push(...dropped, card);
      }
      addLog(t, `${s.name} played ${cardLabel(card)} — dropped ${dropped.length + 1} ${COLOR_NAMES[card.color]} cards!`, 'special');
      pushBanner(t, 'discardall', 'DISCARD ALL!', `${s.name} dumped ${dropped.length + 1} ${COLOR_NAMES[card.color]} cards`, seatIdx);
    } else if (isDrawCard(card)) {
      t.stack += card.drawValue;
      t.stackTopValue = card.drawValue;
      const nextP = nextAliveFrom(t, seatIdx, 1);
      if (card.kind === 'wild_rev_draw') {
        t.direction *= -1;
        const revNext = nextAliveFrom(t, seatIdx, 1);
        addLog(t, `${s.name} played Wild Reverse +4 (${COLOR_NAMES[t.activeColor]})! STACK +${t.stack}`, 'stack');
        pushBanner(t, 'stack', `REV +4 • STACK +${t.stack}`, `${s.name} flipped ${t.direction === 1 ? 'CW' : 'CCW'} → ${t.seats[revNext]?.name || 'next'}`, seatIdx);
      } else {
        addLog(t, `${s.name} stacked ${cardLabel(card)}${isWild(card) ? ` (${COLOR_NAMES[t.activeColor]})` : ''}! STACK +${t.stack}`, 'stack');
        pushBanner(t, 'stack', `STACK +${t.stack}!`, `${s.name} played ${cardLabel(card)} → ${t.seats[nextP]?.name || 'next'}`, seatIdx);
      }
    } else {
      addLog(t, `${s.name} played ${cardLabel(card)}.`, 'play');
    }

    // Immediate shedding check (if emptying hand ends game)
    if (s.hand.length === 0) {
      return checkVictory(t);
    }

    // Special effect resolution
    if (card.kind === 'num' && card.value === 0) {
      // Pass All hands in current direction
      const alive = aliveSeats(t);
      const hands = alive.map(({ s: seat }) => seat.hand);
      for (let k = 0; k < alive.length; k++) {
        const dest = t.direction === 1 ? (k + 1) % alive.length : (k - 1 + alive.length) % alive.length;
        alive[dest].s.hand = hands[k];
        alive[dest].s.saidUno = false;
      }
      addLog(t, `${s.name} played 0 — ALL HANDS PASSED ${t.direction === 1 ? 'clockwise' : 'counterclockwise'}!`, 'special');
      pushBanner(t, 'pass', '0 — PASS ALL!', `Every player passed their hand ${t.direction === 1 ? 'clockwise' : 'counterclockwise'}`, seatIdx);
      return advanceTurn(t, 1);
    }

    if (card.kind === 'num' && card.value === 7) {
      const targets = aliveSeats(t).filter(x => x.i !== seatIdx);
      if (!targets.length) return advanceTurn(t, 1);
      if (swapTarget != null && !t.seats[swapTarget]?.eliminated && swapTarget !== seatIdx) {
        t.pending = { type: 'swap' };
        return resolvePendingSwap(t, seatIdx, swapTarget);
      }
      if (s.bot || !s.id) {
        targets.sort((a, b) => a.s.hand.length - b.s.hand.length);
        t.pending = { type: 'swap' };
        return resolvePendingSwap(t, seatIdx, targets[0].i);
      }
      t.pending = { type: 'swap' };
      t.msg = `${s.name}: Choose a player to swap hands with!`;
      scheduleTurn(t);
      return send(t);
    }

    if (card.kind === 'skip') {
      const skipped = nextAliveFrom(t, seatIdx, 1);
      addLog(t, `${t.seats[skipped]?.name || 'Next player'} skipped!`, 'special');
      pushBanner(t, 'skip', 'SKIPPED!', `${t.seats[skipped]?.name || 'Next player'} skipped by ${s.name}`, skipped);
      return advanceTurn(t, 2);
    }

    if (card.kind === 'skipall') {
      addLog(t, `${s.name} skipped EVERYONE and goes again!`, 'special');
      pushBanner(t, 'skipall', 'SKIP EVERYONE!', `${s.name} takes another turn immediately!`, seatIdx);
      return advanceTurn(t, 0);
    }

    if (card.kind === 'rev') {
      t.direction *= -1;
      const aliveCount = aliveSeats(t).length;
      addLog(t, `Direction flipped ${t.direction === 1 ? 'clockwise' : 'counterclockwise'}!`, 'special');
      if (aliveCount === 2) {
        const skipped = nextAliveFrom(t, seatIdx, 1);
        pushBanner(t, 'rev', 'REVERSED — SKIPPED!', `${t.seats[skipped]?.name || 'Opponent'} skipped by ${s.name}`, skipped);
        return advanceTurn(t, 2);
      }
      pushBanner(t, 'rev', 'REVERSED!', `${s.name} flipped play ${t.direction === 1 ? '↻ CW' : '↺ CCW'}`, seatIdx);
      return advanceTurn(t, 1);
    }

    advanceTurn(t, 1);
  }

  function makeBot(idx) {
    const name = BOT_NAMES[idx % BOT_NAMES.length];
    const av = BOT_AVS[idx % BOT_AVS.length];
    return {
      token: 'bot-' + idx + '-' + randomInt(999999),
      id: null,
      name,
      av,
      bot: true,
      ready: true,
      hand: [],
      eliminated: false,
      koCards: 0,
      wins: 0,
      saidUno: false
    };
  }

  function fillBotsToTarget(t) {
    const wanted = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, t.targetPlayers || 14));
    while (t.seats.length < wanted) {
      t.seats.push(makeBot(t.seats.length));
    }
    if (t.seats.length > wanted) {
      // Remove only trailing bots when lowering seat cap before game start
      while (t.seats.length > wanted) {
        const bi = [...t.seats].map((s, i) => (s.bot ? i : -1)).filter(x => x >= 0).pop();
        if (bi == null) break;
        t.seats.splice(bi, 1);
      }
    }
  }

  function startMatch(t) {
    if (t.phase === 'playing') return;
    fillBotsToTarget(t);
    if (t.seats.length < MIN_PLAYERS) return;
    t.round = (t.round || 0) + 1;
    t.dealId = (t.dealId || 0) + 1;
    t.drawPile = makeShoe();
    t.discardPile = [];
    t.direction = 1; // clockwise
    t.stack = 0;
    t.stackTopValue = 0;
    t.pending = null;
    t.winner = null;
    t.winReason = null;
    t.banner = null;
    t.log = [];
    t.startedAt = Date.now();
    t.ended = null;

    for (const s of t.seats) {
      s.hand = [];
      s.eliminated = false;
      s.koCards = 0;
      s.saidUno = false;
      for (let k = 0; k < HAND_SIZE; k++) {
        const c = drawOne(t);
        if (c) s.hand.push(c);
      }
    }

    // Flip a clean starting number card (avoid wild/draw/0/7 on opening flip)
    let firstCard = drawOne(t);
    const putBack = [];
    while (firstCard && (firstCard.kind !== 'num' || firstCard.value === 0 || firstCard.value === 7)) {
      putBack.push(firstCard);
      firstCard = drawOne(t);
    }
    if (!firstCard) firstCard = { id: 99999, color: 'R', kind: 'num', value: 5, drawValue: 0 };
    if (putBack.length) t.drawPile = shuffle(t.drawPile.concat(putBack));
    t.discardPile.push(firstCard);
    t.activeColor = firstCard.color;
    t.turn = 0;
    t.phase = 'playing';
    t.msg = `${t.seats[0].name}'s turn`;
    addLog(t, `Round ${t.round} started! ${t.seats.length} players • 3 decks (504 cards).`, 'win');
    addLog(t, `Opening card: ${cardLabel(firstCard)}. Play clockwise!`, 'info');
    scheduleTurn(t);
    send(t);
  }

  nsp.on('connection', sock => {
    let t, token;
    const myIdx = () => (t ? t.seats.findIndex(s => s.token === token && s.id === sock.id) : -1);

    sock.on('join', m => {
      if (t || !m || typeof m.token !== 'string' || m.token.length < 8) return;
      const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) return sock.emit('missing');
      let table = tables.get(code);
      if (!table && m.create === false) return sock.emit('missing');
      if (!table) {
        if (tables.size >= 100) return sock.emit('full');
        const secs = VALID_TIMERS.includes(Number(m.unoTimer)) ? Number(m.unoTimer) : 30;
        table = {
          code,
          round: 0,
          dealId: 0,
          phase: 'waiting',
          targetPlayers: 14,
          turnSeconds: secs,
          turnDeadline: null,
          direction: 1,
          stack: 0,
          stackTopValue: 0,
          activeColor: 'R',
          drawPile: [],
          discardPile: [],
          pending: null,
          seats: [],
          log: [],
          logId: 0,
          banner: null,
          bannerId: 0,
          host: m.token.slice(0, 40),
          msg: 'Set player count (6–14), ready up, and start!'
        };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        const av = typeof m.av === 'string' && (m.av.length < 9 || (m.av.length < 20000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(m.av))) ? m.av : '😎';
        const person = {
          token,
          id: sock.id,
          name: String(m.name || 'Player').slice(0, 12),
          av,
          bot: false,
          ready: true,
          hand: [],
          eliminated: false,
          koCards: 0,
          wins: 0,
          saidUno: false
        };
        const botIdx = table.seats.findIndex(x => x.bot);
        if (table.phase === 'waiting' && table.seats.length < MAX_PLAYERS) {
          if (botIdx >= 0) table.seats[botIdx] = person;
          else table.seats.push(person);
        } else if (table.phase === 'results' && botIdx >= 0) {
          table.seats[botIdx] = person;
        } else {
          return sock.emit('full');
        }
      } else {
        s.id = sock.id;
      }
      t = table;
      clearTimeout(t.empty);
      send(t);
    });

    sock.on('setTarget', n => {
      if (!t || t.phase !== 'waiting' || myIdx() < 0) return;
      const val = Math.floor(Number(n));
      if (!Number.isFinite(val) || val < MIN_PLAYERS || val > MAX_PLAYERS) return;
      t.targetPlayers = val;
      if (t.seats.some(s => s.bot)) fillBotsToTarget(t);
      send(t);
    });

    sock.on('setTimer', secs => {
      if (!t || t.phase === 'playing' || myIdx() < 0) return;
      const val = Number(secs);
      if (!VALID_TIMERS.includes(val)) return;
      t.turnSeconds = val;
      send(t);
    });

    sock.on('fillBots', () => {
      if (!t || t.phase !== 'waiting' || myIdx() < 0) return;
      fillBotsToTarget(t);
      addLog(t, `Filled lobby to ${t.seats.length} players with bots.`, 'info');
      send(t);
    });

    sock.on('toggleReady', () => {
      const idx = myIdx();
      if (!t || t.phase !== 'waiting' || idx < 0) return;
      t.seats[idx].ready = !t.seats[idx].ready;
      send(t);
    });

    sock.on('start', () => {
      if (!t || t.phase === 'playing' || myIdx() < 0) return;
      if (t.phase === 'results' && Date.now() - (t.ended || 0) < HOLD) return;
      startMatch(t);
    });

    sock.on('play', ({ cardId, color, swapTarget } = {}) => {
      const idx = myIdx();
      if (!t || t.phase !== 'playing' || idx < 0 || idx !== t.turn || t.pending) return;
      executePlay(t, idx, Number(cardId), COLORS.includes(color) ? color : null, Number.isInteger(swapTarget) ? swapTarget : null);
    });

    sock.on('pickColor', color => {
      const idx = myIdx();
      if (!t || t.phase !== 'playing' || idx < 0 || idx !== t.turn) return;
      resolvePendingColor(t, idx, color);
    });

    sock.on('pickSwap', targetIdx => {
      const idx = myIdx();
      if (!t || t.phase !== 'playing' || idx < 0 || idx !== t.turn) return;
      resolvePendingSwap(t, idx, Number(targetIdx));
    });

    sock.on('draw', () => {
      const idx = myIdx();
      if (!t || t.phase !== 'playing' || idx < 0 || idx !== t.turn || t.pending) return;
      if (t.stack > 0) return takePenaltyStack(t, idx);
      drawUntilPlayable(t, idx, false);
    });

    sock.on('uno', () => {
      const idx = myIdx();
      if (!t || t.phase !== 'playing' || idx < 0) return;
      const s = t.seats[idx];
      if (s.eliminated) return;
      if (s.hand.length === 1) {
        if (!s.saidUno) {
          s.saidUno = true;
          addLog(t, `${s.name} called UNO ✓`, 'uno');
          send(t);
        }
        return;
      }
      // Anti-UNO / False UNO spam penalty when holding 2 or more cards
      if (s.hand.length >= 2) {
        const held = s.hand.length;
        for (let i = 0; i < 2; i++) {
          const c = drawOne(t);
          if (c) s.hand.push(c);
        }
        s.saidUno = false;
        addLog(t, `FALSE UNO! ${s.name} pressed UNO with ${held} cards (+2 cards).`, 'warn');
        const ko = checkMercy(t, idx);
        if (!ko) {
          pushBanner(t, 'ko', `FALSE UNO! ${s.name.toUpperCase()}`, `Had ${held} cards — +2 penalty cards!`, idx);
        }
        if (!checkVictory(t)) send(t);
      }
    });

    sock.on('catchUno', targetIdx => {
      const idx = myIdx();
      const targetNum = Number(targetIdx);
      const caller = t?.seats[idx];
      const target = t?.seats[targetNum];
      if (!t || t.phase !== 'playing' || idx < 0 || !caller || caller.eliminated || !target || target.eliminated) return;
      if (targetNum === idx) return;

      // Valid silent catch: opponent holds 1 card and hasn't pressed UNO!
      if (!target.eliminated && target.hand.length === 1 && !target.saidUno) {
        for (let i = 0; i < 2; i++) {
          const c = drawOne(t);
          if (c) target.hand.push(c);
        }
        target.saidUno = false;
        addLog(t, `CAUGHT! ${target.name} didn't call UNO (+2 cards) — caught by ${caller.name}.`, 'warn');
        const ko = checkMercy(t, targetNum);
        if (!ko) {
          pushBanner(t, 'ko', `CAUGHT! ${target.name.toUpperCase()} DIDN'T CALL UNO`, `(+2 CARDS) — Caught by ${caller.name}`, targetNum);
        }
        if (!checkVictory(t)) send(t);
        return;
      }

      // False callout protection: target is safe (already called UNO, 2+ cards, or out) -> caller draws 1 card
      const c = drawOne(t);
      if (c) caller.hand.push(c);
      if (caller.hand.length > 1) caller.saidUno = false;
      addLog(t, `FALSE CALLOUT! ${caller.name} clicked ${target.name} (+1 card).`, 'warn');
      const ko = checkMercy(t, idx);
      if (!ko) {
        pushBanner(t, 'ko', `FALSE CALLOUT! ${caller.name.toUpperCase()}`, `${target.name} is safe — +1 penalty card!`, idx);
      }
      if (!checkVictory(t)) send(t);
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (s) s.id = null;
      if (t.seats.every(x => !x.id)) {
        t.empty = setTimeout(() => {
          clearTimeout(t.turnTimer);
          clearTimeout(t.botTimer);
          tables.delete(t.code);
        }, 60000);
      } else if (t.phase === 'playing' && t.seats[t.turn] === s) {
        clearTimeout(t.botTimer);
        t.botTimer = setTimeout(() => autoResolveTurn(t, t.turn, false), 500);
      }
    });
  });

  return () => [...tables.keys()];
};
