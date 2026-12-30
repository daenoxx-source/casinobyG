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

// Builds one exact official 168-card UNO Show 'Em No Mercy deck.
// Per color (36 cards x 4 = 144): 0-9 x2 (20), Skip x3, Reverse x3, SkipEveryone x2, DiscardAll x3, +2 x3, +4 x2
// Wilds (24 cards): Wild Color Roulette x8, Wild Reverse +4 x8, Wild +6 x4, Wild +10 x4
function makeOneDeck(startUid) {
  let uid = startUid;
  const cards = [];
  const push = (color, kind, value, drawValue = 0) => {
    cards.push({ id: uid++, color, kind, value, drawValue });
  };
  for (const c of COLORS) {
    for (let n = 0; n <= 9; n++) { push(c, 'num', n); push(c, 'num', n); }
    for (let i = 0; i < 3; i++) push(c, 'skip', 'Skip');
    for (let i = 0; i < 3; i++) push(c, 'rev', 'Reverse');
    for (let i = 0; i < 2; i++) push(c, 'skipall', 'SkipAll');
    for (let i = 0; i < 3; i++) push(c, 'discardall', 'DiscardAll');
    for (let i = 0; i < 3; i++) push(c, 'draw', '+2', 2);
    for (let i = 0; i < 2; i++) push(c, 'draw', '+4', 4);
  }
  for (let i = 0; i < 8; i++) push('W', 'wild_roulette', 'Roulette', 0);
  for (let i = 0; i < 8; i++) push('W', 'wild_rev_draw', 'WR+4', 4);
  for (let i = 0; i < 4; i++) push('W', 'wild_draw', 'W+6', 6);
  for (let i = 0; i < 4; i++) push('W', 'wild_draw', 'W+10', 10);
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

  function pushDrawFx(t, seat, count, kind = 'draw') {
    const n = Number(count) || 0;
    if (n <= 0) return;
    t.drawFx = { id: ++t.drawFxId, seat, count: n, kind, at: Date.now() };
  }

  function pushSwapFx(t, from, to, stage, fromCount, toCount) {
    t.swapFx = {
      id: ++t.swapFxId,
      from,
      to,
      stage,
      fromCount: Number(fromCount) || 0,
      toCount: Number(toCount) || 0,
      at: Date.now()
    };
  }

  function refillDrawIfNeeded(t) {
    if (t.drawPile.length > 0) return;
    const aside = Array.isArray(t.asidePile) ? t.asidePile : (t.asidePile = []);
    if (t.discardPile.length <= 1 && !aside.length) return;
    const top = t.discardPile.pop();
    const pool = t.discardPile.splice(0).concat(aside.splice(0));
    if (top) t.discardPile = [top];
    if (!pool.length) return;
    t.drawPile = shuffle(pool);
    addLog(t, 'Discard pile (and KO’d cards) reshuffled into draw pile.', 'info');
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
    clearTimeout(t.swapTimer);
    t.turnTimer = null;
    t.botTimer = null;
    t.swapTimer = null;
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
    promoteSpectators(t);
    send(t);
  }

  function promoteSpectators(t) {
    if (!Array.isArray(t.spectators) || !t.spectators.length) return;
    const queued = t.spectators.splice(0);
    for (const spec of queued) {
      if (!spec.id) continue;
      if (t.seats.some(s => s.token === spec.token)) continue;
      const person = {
        token: spec.token,
        id: spec.id,
        name: spec.name,
        av: spec.av,
        bot: false,
        ready: true,
        hand: [],
        eliminated: false,
        koCards: 0,
        wins: 0,
        saidUno: false
      };
      const botIdx = t.seats.findIndex(x => x.bot);
      if (botIdx >= 0) {
        const old = t.seats[botIdx];
        person.wins = old.wins || 0;
        t.seats[botIdx] = person;
        addLog(t, `${person.name} joined for the next round (replaced ${old.name}).`, 'info');
      } else if (t.seats.length < MAX_PLAYERS) {
        t.seats.push(person);
        addLog(t, `${person.name} joined for the next round.`, 'info');
      } else {
        t.spectators.push(spec);
      }
    }
  }

  // Mercy threshold check — can trigger mid-turn at any moment when hand >= 25.
  // Official rule: set eliminated player's cards aside until the draw pile runs out and reshuffles.
  function checkMercy(t, seatIdx) {
    const s = t.seats[seatIdx];
    if (!s || s.eliminated || s.hand.length < MERCY_LIMIT) return false;
    const count = s.hand.length;
    s.eliminated = true;
    s.koCards = count;
    s.saidUno = false;
    if (!Array.isArray(t.asidePile)) t.asidePile = [];
    t.asidePile.push(...s.hand);
    s.hand = [];
    addLog(t, `${s.name} KNOCKED OUT (${count}/${MERCY_LIMIT} cards)! Hand set aside until reshuffle.`, 'ko');
    pushBanner(t, 'ko', `${s.name} KNOCKED OUT!`, `${count}/${MERCY_LIMIT} cards — set aside until reshuffle`, seatIdx);
    return true;
  }

  function send(t) {
    const top = t.discardPile.at(-1) || null;
    const aliveCount = aliveSeats(t).length;
    const hostToken = t.seats.find(s => !s.bot && s.id)?.token || t.host;
    const notReadyCount = t.seats.filter(s => !s.bot && s.id && !s.ready).length;
    const allReady = t.seats.length >= 1 && notReadyCount === 0;
    const spectatorCount = (t.spectators || []).filter(sp => sp.id).length;
    const baseState = {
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
      allReady,
      notReadyCount,
      spectatorCount,
      aliveCount,
      msg: t.msg,
      winner: t.winner,
      winReason: t.winReason,
      banner: t.banner,
      drawFx: t.drawFx || null,
      swapFx: t.swapFx || null,
      pendingPublic: t.phase === 'playing' && t.pending?.type === 'swap'
        ? {
            type: 'swap',
            seat: t.turn,
            name: t.seats[t.turn]?.name || 'Player',
            stage: t.pending.stage || 'picking',
            target: Number.isInteger(t.pending.targetIdx) ? t.pending.targetIdx : null,
            targetName: Number.isInteger(t.pending.targetIdx) ? (t.seats[t.pending.targetIdx]?.name || 'Player') : null
          }
        : null,
      log: t.log.slice(-24),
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
    };
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      const myTurn = t.phase === 'playing' && t.turn === you && !me.eliminated;
      const playableIds = myTurn && !t.pending
        ? me.hand.filter(c => canPlay(c, top, t.activeColor, t.stack, t.stackTopValue)).map(c => c.id)
        : [];
      const pendingForMe = myTurn && t.pending ? t.pending : null;
      nsp.to(me.id).emit('state', {
        ...baseState,
        you,
        spectator: false,
        isHost: me.token === hostToken,
        playableIds,
        pending: pendingForMe,
        hand: me.hand
      });
    });
    (t.spectators || []).forEach(spec => {
      if (!spec.id) return;
      nsp.to(spec.id).emit('state', {
        ...baseState,
        you: -1,
        spectator: true,
        isHost: false,
        playableIds: [],
        pending: null,
        hand: []
      });
    });
  }

  function advanceTurn(t, steps = 1) {
    if (checkVictory(t)) return;
    clearTimeout(t.swapTimer);
    t.swapTimer = null;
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
      if (t.pending.type === 'swap' && t.pending.stage === 'preview') return;
      if (t.pending.type === 'color') {
        const col = dominantColor(s.hand);
        if (isTimeout) addLog(t, `${s.name} timed out — chose ${COLOR_NAMES[col]}.`, 'info');
        return resolvePendingColor(t, seatIdx, col);
      }
      if (t.pending.type === 'roulette') {
        const col = dominantColor(s.hand);
        if (isTimeout) addLog(t, `${s.name} timed out — Roulette picked ${COLOR_NAMES[col]}.`, 'info');
        return resolvePendingRoulette(t, seatIdx, col);
      }
      if (t.pending.type === 'swap') {
        const targets = aliveSeats(t).filter(x => x.i !== seatIdx);
        if (!targets.length) return advanceTurn(t, 1);
        targets.sort((a, b) => a.s.hand.length - b.s.hand.length);
        if (isTimeout) addLog(t, `${s.name} timed out — auto-swapped.`, 'info');
        return startSwapPreview(t, seatIdx, targets[0].i, 1250);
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
        if (s.hand.length === 2 && (s.bot ? randomInt(100) < 75 : false)) s.saidUno = true;
        return executePlay(t, seatIdx, chosen.id, color, null);
      }
      return takePenaltyStack(t, seatIdx, false);
    }

    if (isTimeout) {
      const c = drawOne(t);
      if (c) {
        s.hand.push(c);
        pushDrawFx(t, seatIdx, 1, 'timeout');
      }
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
        const rank = c => (c.kind === 'discardall' ? 5 : c.kind === 'skipall' ? 4 : c.kind === 'num' && c.value === 7 ? 3 : c.kind === 'wild_roulette' ? 3 : isDrawCard(c) ? 2 : 1);
        return rank(b) - rank(a);
      });
      const chosen = legal[0];
      const color = (isWild(chosen) && chosen.kind !== 'wild_roulette') ? dominantColor(s.hand) : chosen.color;
      let swapTarget = null;
      if (chosen.kind === 'num' && chosen.value === 7) {
        const targets = aliveSeats(t).filter(x => x.i !== seatIdx);
        targets.sort((a, b) => a.s.hand.length - b.s.hand.length);
        swapTarget = targets[0]?.i ?? null;
      }
      if (s.hand.length === 2 && s.bot && randomInt(100) < 75) s.saidUno = true;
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
    if (drawn > 0) pushDrawFx(t, seatIdx, drawn, isTimeout ? 'timeout' : 'stack');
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
        if (drawn > 0) pushDrawFx(t, seatIdx, drawn, 'ko');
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
    if (drawn > 0) pushDrawFx(t, seatIdx, drawn, 'draw');
    if (!found) {
      addLog(t, `${s.name} drew ${drawn} cards (deck empty). Turn passed.`, 'info');
      pushBanner(t, 'draw', 'DRAW EMPTY', `${s.name} drew +${drawn} — turn passed`, seatIdx);
      return advanceTurn(t, 1);
    }
    addLog(t, `${s.name} drew ${drawn} card${drawn === 1 ? '' : 's'} and immediately played ${cardLabel(found)}!`, 'info');
    if (drawn > 0) {
      pushBanner(t, 'draw', `AUTO-DREW +${drawn}`, `${s.name} played ${cardLabel(found)}`, seatIdx);
    }
    if (found.kind === 'wild_roulette') {
      return executePlay(t, seatIdx, found.id, null, null);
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
      t.pending = { type: 'swap', stage: 'picking' };
      t.msg = `${s.name}: Played 7 — choose a player to swap hands with!`;
      pushBanner(t, 'swap', '7 — SWAP!', `${s.name} is choosing someone to swap with…`, seatIdx);
      scheduleTurn(t);
      return send(t);
    }
    return executePlay(t, seatIdx, found.id, found.color, null);
  }

  function cardLabel(c) {
    if (!c) return '';
    if (c.kind === 'wild_roulette') return 'Wild Color Roulette';
    if (c.kind === 'wild_draw') return `Wild ${c.value.slice(1)}`;
    if (c.kind === 'wild_rev_draw') return 'Wild Reverse +4';
    const cn = COLOR_NAMES[c.color] || '';
    if (c.kind === 'num') return `${cn} ${c.value}`;
    if (c.kind === 'skipall') return `${cn} Skip Everyone`;
    if (c.kind === 'discardall') return `${cn} Discard All`;
    return `${cn} ${c.value}`;
  }

  function resolvePendingColor(t, seatIdx, color) {
    if (!t.pending || !COLORS.includes(color)) return;
    if (t.pending.type === 'roulette') {
      return resolvePendingRoulette(t, seatIdx, color);
    }
    if (t.pending.type !== 'color') return;
    const cardId = t.pending.cardId;
    t.pending = null;
    executePlay(t, seatIdx, cardId, color, null);
  }

  // Official Wild Color Roulette: next player chooses a color, reveals cards one by one
  // until hitting a non-wild card of that color, adds all revealed cards, and loses their turn.
  function resolvePendingRoulette(t, seatIdx, color) {
    if (!t.pending || t.pending.type !== 'roulette' || !COLORS.includes(color)) return;
    const s = t.seats[seatIdx];
    if (!s || s.eliminated) return;
    t.pending = null;
    t.activeColor = color;
    let drawn = 0;
    let matched = null;
    while (s.hand.length < MERCY_LIMIT) {
      const c = drawOne(t);
      if (!c) break;
      s.hand.push(c);
      drawn++;
      if (!isWild(c) && c.color === color) {
        matched = c;
        break;
      }
    }
    if (s.hand.length > 1) s.saidUno = false;
    if (drawn > 0) pushDrawFx(t, seatIdx, drawn, 'roulette');
    const hitText = matched ? `hit ${cardLabel(matched)}` : (s.hand.length >= MERCY_LIMIT ? `hit ${MERCY_LIMIT}-card KO!` : 'deck empty');
    addLog(t, `COLOR ROULETTE (${COLOR_NAMES[color]}): ${s.name} drew ${drawn} card${drawn === 1 ? '' : 's'} (${hitText}) & loses turn.`, 'stack');
    const ko = checkMercy(t, seatIdx);
    if (!ko) {
      pushBanner(t, 'draw', `ROULETTE: +${drawn} ${COLOR_NAMES[color]}`, `${s.name} ${hitText} — turn lost`, seatIdx);
    }
    if (checkVictory(t)) return;
    advanceTurn(t, 1);
  }

  function startSwapPreview(t, seatIdx, targetIdx, delayMs = 1400) {
    if (!t.pending || t.pending.type !== 'swap' || t.pending.stage === 'preview') return;
    const s = t.seats[seatIdx];
    const target = t.seats[targetIdx];
    if (!s || !target || target.eliminated || targetIdx === seatIdx) return;
    clearTimeout(t.turnTimer);
    clearTimeout(t.botTimer);
    clearTimeout(t.swapTimer);
    t.turnTimer = null;
    t.botTimer = null;
    t.turnDeadline = null;
    t.pending = { type: 'swap', stage: 'preview', targetIdx };
    t.msg = `${s.name} is swapping hands with ${target.name}!`;
    pushSwapFx(t, seatIdx, targetIdx, 'preview', s.hand.length, target.hand.length);
    pushBanner(t, 'swap', 'SWAPPING HANDS…', `${s.name} ↔ ${target.name} (${s.hand.length} ↔ ${target.hand.length})`, seatIdx);
    send(t);
    t.swapTimer = setTimeout(() => {
      t.swapTimer = null;
      resolvePendingSwap(t, seatIdx, targetIdx);
    }, delayMs);
  }

  function resolvePendingSwap(t, seatIdx, targetIdx) {
    if (!t.pending || t.pending.type !== 'swap') return;
    const s = t.seats[seatIdx];
    const target = t.seats[targetIdx];
    if (!target || target.eliminated || targetIdx === seatIdx) return;
    clearTimeout(t.swapTimer);
    t.swapTimer = null;
    t.pending = null;
    const tmp = s.hand;
    s.hand = target.hand;
    target.hand = tmp;
    s.saidUno = false;
    target.saidUno = false;
    pushSwapFx(t, seatIdx, targetIdx, 'done', s.hand.length, target.hand.length);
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

    if (card.kind !== 'wild_roulette' && isWild(card) && !COLORS.includes(chosenColor)) {
      t.pending = { type: 'color', cardId: card.id };
      t.msg = `${s.name}: Choose a color!`;
      scheduleTurn(t);
      return send(t);
    }

    s.hand.splice(idx, 1);
    t.discardPile.push(card);
    if (card.kind !== 'wild_roulette') {
      t.activeColor = isWild(card) ? chosenColor : card.color;
    }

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
    } else if (card.kind === 'wild_roulette') {
      addLog(t, `${s.name} played Wild Color Roulette! Next player must choose a color & reveal cards.`, 'special');
    } else if (isDrawCard(card)) {
      t.stack += card.drawValue;
      t.stackTopValue = card.drawValue;
      if (card.kind === 'wild_rev_draw') {
        t.direction *= -1;
        const aliveCnt = aliveSeats(t).length;
        if (aliveCnt === 2) {
          // Official 2-player rule: Wild Reverse Draw 4 skips opponent and bounces +4 back onto YOU (stackable!)
          addLog(t, `${s.name} played Wild Reverse +4 (${COLOR_NAMES[t.activeColor]}) in 2P — bounces back onto ${s.name}! STACK +${t.stack}`, 'stack');
          pushBanner(t, 'stack', `REV +4 BOUNCE • +${t.stack}`, `2P Reverse bounced back to ${s.name}! Stack or draw!`, seatIdx);
          if (s.hand.length === 0) return checkVictory(t);
          return advanceTurn(t, 0);
        }
        const revNext = nextAliveFrom(t, seatIdx, 1);
        addLog(t, `${s.name} played Wild Reverse +4 (${COLOR_NAMES[t.activeColor]})! STACK +${t.stack}`, 'stack');
        pushBanner(t, 'stack', `REV +4 • STACK +${t.stack}`, `${s.name} flipped ${t.direction === 1 ? 'CW' : 'CCW'} → ${t.seats[revNext]?.name || 'next'}`, seatIdx);
      } else {
        const nextP = nextAliveFrom(t, seatIdx, 1);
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

    // Wild Color Roulette: advance to the next player who must choose the color & draw until match
    if (card.kind === 'wild_roulette') {
      const nextP = nextAliveFrom(t, seatIdx, 1);
      if (nextP < 0) return checkVictory(t);
      t.turn = nextP;
      t.pending = { type: 'roulette' };
      const target = t.seats[nextP];
      t.msg = `${target.name}: Wild Color Roulette — pick a color!`;
      pushBanner(t, 'swap', 'COLOR ROULETTE!', `${target.name} must pick a color & reveal until match`, nextP);
      scheduleTurn(t);
      return send(t);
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
        t.pending = { type: 'swap', stage: 'picking' };
        return startSwapPreview(t, seatIdx, swapTarget, 1500);
      }
      if (s.bot || !s.id) {
        targets.sort((a, b) => a.s.hand.length - b.s.hand.length);
        t.pending = { type: 'swap', stage: 'picking' };
        return startSwapPreview(t, seatIdx, targets[0].i, 1500);
      }
      t.pending = { type: 'swap', stage: 'picking' };
      t.msg = `${s.name}: Choose a player to swap hands with!`;
      pushBanner(t, 'swap', '7 — SWAP!', `${s.name} is choosing someone to swap with…`, seatIdx);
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
    promoteSpectators(t);
    fillBotsToTarget(t);
    if (t.seats.length < MIN_PLAYERS) return;
    t.round = (t.round || 0) + 1;
    t.dealId = (t.dealId || 0) + 1;
    t.drawPile = makeShoe();
    t.discardPile = [];
    t.asidePile = [];
    t.direction = 1; // clockwise
    t.stack = 0;
    t.stackTopValue = 0;
    clearTimeout(t.swapTimer);
    t.swapTimer = null;
    t.pending = null;
    t.winner = null;
    t.winReason = null;
    t.banner = null;
    t.drawFx = null;
    t.swapFx = null;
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
          spectators: [],
          log: [],
          logId: 0,
          banner: null,
          bannerId: 0,
          drawFx: null,
          drawFxId: 0,
          swapFx: null,
          swapFxId: 0,
          swapTimer: null,
          host: m.token.slice(0, 40),
          msg: 'Set player count (6–14), ready up, and start!'
        };
        tables.set(code, table);
      }
      if (!table.spectators) table.spectators = [];
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      const existingSpec = !s ? table.spectators.find(x => x.token === token) : null;
      if (existingSpec) {
        existingSpec.id = sock.id;
      } else if (!s) {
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
        let botIdx = table.seats.findIndex(x => x.bot && !x.eliminated);
        if (botIdx < 0) botIdx = table.seats.findIndex(x => x.bot);
        if (table.phase === 'waiting') {
          if (botIdx >= 0) {
            const old = table.seats[botIdx];
            table.seats[botIdx] = person;
            addLog(table, `${person.name} replaced ${old.name}.`, 'info');
          } else if (table.seats.length < MAX_PLAYERS) {
            table.seats.push(person);
          } else {
            return sock.emit('full');
          }
        } else if (table.phase === 'playing') {
          const hasOtherHumans = table.seats.some(x => !x.bot && x.id);
          if (hasOtherHumans) {
            table.spectators.push({
              token,
              id: sock.id,
              name: person.name,
              av
            });
            addLog(table, `${person.name} is spectating and will join next round.`, 'info');
          } else if (botIdx >= 0) {
            const old = table.seats[botIdx];
            person.hand = Array.isArray(old.hand) ? old.hand : [];
            person.eliminated = !!old.eliminated;
            person.koCards = old.koCards || 0;
            person.wins = old.wins || 0;
            person.saidUno = !!old.saidUno;
            person.ready = true;
            table.seats[botIdx] = person;
            addLog(table, `${person.name} joined mid-round and replaced ${old.name}.`, 'info');
            if (table.turn === botIdx && !person.eliminated) {
              if (!table.pending) {
                table.msg = table.stack > 0
                  ? `${person.name}: Stack +${table.stackTopValue}+ or draw +${table.stack}!`
                  : `${person.name}'s turn`;
              }
              scheduleTurn(table);
            }
          } else {
            return sock.emit('full');
          }
        } else if (table.phase === 'results') {
          if (botIdx >= 0) {
            const old = table.seats[botIdx];
            person.wins = old.wins || 0;
            person.ready = true;
            table.seats[botIdx] = person;
            addLog(table, `${person.name} replaced ${old.name}.`, 'info');
          } else if (table.seats.length < MAX_PLAYERS) {
            table.seats.push(person);
          } else {
            return sock.emit('full');
          }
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
      if (t.phase === 'waiting') {
        const notReady = t.seats.filter(s => !s.bot && s.id && !s.ready);
        if (notReady.length > 0) {
          const names = notReady.map(s => s.name).join(', ');
          addLog(t, `Waiting for ${names} to ready up before starting.`, 'warn');
          sock.emit('note', `All players must be ready before starting (${names} not ready).`);
          send(t);
          return;
        }
      }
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
      startSwapPreview(t, idx, Number(targetIdx), 1200);
    });

    sock.on('draw', () => {
      const idx = myIdx();
      if (!t || t.phase !== 'playing' || idx < 0 || idx !== t.turn || t.pending) return;
      if (t.stack > 0) return takePenaltyStack(t, idx);
      const s = t.seats[idx];
      const top = t.discardPile.at(-1);
      if (s.hand.some(c => canPlay(c, top, t.activeColor, 0, 0))) {
        sock.emit('note', 'You have a playable card in hand — play it instead of drawing!');
        return;
      }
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
        let drawn = 0;
        for (let i = 0; i < 2; i++) {
          const c = drawOne(t);
          if (c) { s.hand.push(c); drawn++; }
        }
        s.saidUno = false;
        if (drawn > 0) pushDrawFx(t, idx, drawn, 'penalty');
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
        let drawn = 0;
        for (let i = 0; i < 2; i++) {
          const c = drawOne(t);
          if (c) { target.hand.push(c); drawn++; }
        }
        target.saidUno = false;
        if (drawn > 0) pushDrawFx(t, targetNum, drawn, 'penalty');
        addLog(t, `CAUGHT! ${target.name} didn't call UNO (+2 cards) — caught by ${caller.name}.`, 'warn');
        const ko = checkMercy(t, targetNum);
        if (!ko) {
          pushBanner(t, 'ko', `CAUGHT! ${target.name.toUpperCase()} DIDN'T CALL UNO`, `(+2 CARDS) — Caught by ${caller.name}`, targetNum);
        }
        if (!checkVictory(t)) send(t);
        return;
      }

      // False callout penalty aligned with false UNO: target is safe -> caller draws 2 cards
      let drawn = 0;
      for (let i = 0; i < 2; i++) {
        const c = drawOne(t);
        if (c) { caller.hand.push(c); drawn++; }
      }
      if (caller.hand.length > 1) caller.saidUno = false;
      if (drawn > 0) pushDrawFx(t, idx, drawn, 'penalty');
      addLog(t, `FALSE CALLOUT! ${caller.name} clicked ${target.name} (+2 cards).`, 'warn');
      const ko = checkMercy(t, idx);
      if (!ko) {
        pushBanner(t, 'ko', `FALSE CALLOUT! ${caller.name.toUpperCase()}`, `${target.name} is safe — +2 penalty cards!`, idx);
      }
      if (!checkVictory(t)) send(t);
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (s) s.id = null;
      let removedSpec = false;
      if (Array.isArray(t.spectators)) {
        const si = t.spectators.findIndex(x => x.token === token && x.id === sock.id);
        if (si >= 0) {
          t.spectators.splice(si, 1);
          removedSpec = true;
        }
      }
      const noHumans = t.seats.every(x => !x.id) && (t.spectators || []).every(x => !x.id);
      if (removedSpec && !noHumans) send(t);
      if (noHumans) {
        t.empty = setTimeout(() => {
          clearTimeout(t.turnTimer);
          clearTimeout(t.botTimer);
          clearTimeout(t.swapTimer);
          tables.delete(t.code);
        }, 60000);
      } else if (s && t.phase === 'playing' && t.seats[t.turn] === s && !(t.pending?.type === 'swap' && t.pending.stage === 'preview')) {
        clearTimeout(t.botTimer);
        t.botTimer = setTimeout(() => autoResolveTurn(t, t.turn, false), 500);
      }
    });
  });

  return () => [...tables.keys()];
};
