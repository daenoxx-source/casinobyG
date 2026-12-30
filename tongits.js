// Tongits multiplayer (3 seats), authoritative server rules.
const { randomInt } = require('crypto');
const shuffle = d => { for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; };
const { opening, everyone, HOLD, think } = require('./turns');
const rank = c => c % 13;
const suit = c => (c / 13) | 0;
const pts = c => Math.min(rank(c) + 1, 10);

function isMeld(cs) {
  if (!Array.isArray(cs) || cs.length < 3 || new Set(cs).size !== cs.length) return false;
  if (cs.some(c => !Number.isInteger(c) || c < 0 || c > 51)) return false;

  const ranks = cs.map(rank).sort((a, b) => a - b);
  const isSet = (cs.length === 3 || cs.length === 4) && ranks.every(r => r === ranks[0]);
  const isRun = cs.every(c => suit(c) === suit(cs[0])) && ranks.every((r, i) => i === 0 || r === ranks[i - 1] + 1);

  return isSet || isRun;
}

function sortMeld(cs) {
  return [...cs].sort((a, b) => (rank(a) - rank(b)) || (suit(a) - suit(b)));
}

// Authoritative server check for Special Secret Meld (concealed 4-of-a-kind in hand)
function findSpecialSecretMelds(hand) {
  const byRank = new Map();
  for (const c of new Set(hand || [])) {
    if (typeof c !== 'number' || !Number.isInteger(c) || c < 0 || c > 51) continue;
    const r = rank(c);
    if (!byRank.has(r)) byRank.set(r, []);
    byRank.get(r).push(c);
  }
  const out = [];
  for (const cards of byRank.values()) {
    if (cards.length === 4) out.push(cards);
  }
  return out;
}

function hasSpecialSecretMeld(s) {
  return !!(s && findSpecialSecretMelds(s.hand).length > 0);
}

// Optimal partition of concealed hand into valid concealed melds + unmatched cards (minimizes deadwood)
function analyzeHand(hand) {
  const cards = [...new Set((hand || []).filter(c => Number.isInteger(c) && c >= 0 && c <= 51))];
  const n = cards.length;
  if (!n) return { deadwood: 0, concealedMelds: [], unmatchedCards: [] };

  const idxOf = new Map(cards.map((c, i) => [c, i]));
  const melds = [];

  // Rank sets (3 or 4 of a kind)
  const byRank = new Map();
  for (const c of cards) {
    const r = rank(c);
    if (!byRank.has(r)) byRank.set(r, []);
    byRank.get(r).push(c);
  }
  for (const arr of byRank.values()) {
    if (arr.length >= 3) {
      if (arr.length === 3) melds.push(arr);
      else {
        melds.push(arr);
        for (let skip = 0; skip < 4; skip++) melds.push(arr.filter((_, i) => i !== skip));
      }
    }
  }

  // Suit runs (3+ consecutive ranks, Ace is low)
  const bySuit = new Map();
  for (const c of cards) {
    const su = suit(c);
    if (!bySuit.has(su)) bySuit.set(su, []);
    bySuit.get(su).push(c);
  }
  for (const arr of bySuit.values()) {
    arr.sort((a, b) => rank(a) - rank(b));
    for (let i = 0; i < arr.length; i++) {
      const run = [arr[i]];
      for (let j = i + 1; j < arr.length; j++) {
        if (rank(arr[j]) === rank(run.at(-1)) + 1) {
          run.push(arr[j]);
          if (run.length >= 3) melds.push([...run]);
        } else break;
      }
    }
  }

  const meldMasks = melds.map(m => {
    let mask = 0;
    let score = 0;
    for (const c of m) {
      mask |= 1 << idxOf.get(c);
      score += pts(c);
    }
    return { cards: m, mask, score };
  });

  const totalPts = cards.reduce((a, c) => a + pts(c), 0);
  const memo = new Map();

  function solve(usedMask) {
    if (memo.has(usedMask)) return memo.get(usedMask);
    let best = { saved: 0, chosen: [] };
    // Pick the lowest-index unused card to prune duplicates, or iterate melds starting from any unused card
    let firstFree = -1;
    for (let i = 0; i < n; i++) {
      if (!(usedMask & (1 << i))) { firstFree = i; break; }
    }
    if (firstFree < 0) {
      memo.set(usedMask, best);
      return best;
    }
    // Option 1: leave firstFree unmatched
    const skipRes = solve(usedMask | (1 << firstFree));
    if (skipRes.saved > best.saved) best = skipRes;
    // Option 2: use a meld containing firstFree
    const bit = 1 << firstFree;
    for (const m of meldMasks) {
      if ((m.mask & bit) && !(m.mask & usedMask)) {
        const sub = solve(usedMask | m.mask);
        const total = m.score + sub.saved;
        if (total > best.saved) best = { saved: total, chosen: [m.cards, ...sub.chosen] };
      }
    }
    memo.set(usedMask, best);
    return best;
  }

  const res = solve(0);
  const usedCards = new Set(res.chosen.flat());
  return {
    deadwood: totalPts - res.saved,
    concealedMelds: res.chosen,
    unmatchedCards: cards.filter(c => !usedCards.has(c))
  };
}

function deadwood(hand) {
  return analyzeHand(hand).deadwood;
}

// Check if top discard can form a valid new meld with cards in hand (per Tongits discard-draw rule)
// Also checks extending the player's own existing meld if applicable
function findBestNewDiscardMeld(hand, top) {
  if (top == null) return null;
  const candidates = [];
  const sameRank = hand.filter(c => c !== top && rank(c) === rank(top));
  if (sameRank.length >= 2) candidates.push([...sameRank, top]);
  const ts = suit(top), tr = rank(top);
  const byRank = new Map();
  for (const c of hand) {
    if (c !== top && suit(c) === ts) byRank.set(rank(c), c);
  }
  const run = [top];
  for (let r = tr - 1; r >= 0 && byRank.has(r); r--) run.unshift(byRank.get(r));
  for (let r = tr + 1; r <= 12 && byRank.has(r); r++) run.push(byRank.get(r));
  if (run.length >= 3) candidates.push(run);
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const pa = a.filter(c => c !== top).reduce((x, c) => x + pts(c), 0);
    const pb = b.filter(c => c !== top).reduce((x, c) => x + pts(c), 0);
    return pb - pa || b.length - a.length;
  });
  return candidates[0];
}

function findAutoDiscardMeld(s, top) {
  if (!s || top == null) return null;
  const newMeld = findBestNewDiscardMeld(s.hand, top);
  if (newMeld) return { type: 'new', cards: newMeld };
  for (let i = 0; i < s.melds.length; i++) {
    if (!s.melds[i].includes(top) && isMeld([...s.melds[i], top])) {
      return { type: 'extend', index: i, card: top };
    }
  }
  return null;
}

function applyDiscardMeld(s, card, plan) {
  if (plan.type === 'new') {
    for (const c of plan.cards) {
      if (c === card) continue;
      const idx = s.hand.indexOf(c);
      if (idx >= 0) s.hand.splice(idx, 1);
    }
    s.melds.push(sortMeld(plan.cards));
    markOpeningMeldExposed(s);
    return true; // exposed a new opening meld
  }
  const m = sortMeld([...s.melds[plan.index], card]);
  s.melds[plan.index] = m;
  return false;
}

function markOpeningMeldExposed(s) {
  // Burned status is irreversible for the current round and cannot be cleared by exposing a late meld.
  if (!s || s.burned) return;
  s.hasExposedMeld = true;
  s.meldRoundsLeft = 0;
  s.burnExempt = false;
}

module.exports = io => {
  const nsp = io.of('/tongits'), tables = new Map();
  const bot = i => ({
    name: 'Bot ' + (i + 1), av: '🤖', bot: true, hand: [], melds: [], token: 'bot' + i, wins: 0,
    hasExposedMeld: false, meldRoundsLeft: 0, burned: false, burnExempt: false,
    _drawBlocked: false, _sapawedSelfThisTurn: false, banner: null, bannerAt: 0
  });

  function setBanner(s, type, text, persistent = false) {
    // Burned banner is permanent for the remainder of the round and cannot be overwritten.
    if (s.burned && type !== 'burned') return;
    s.banner = { type, text, persistent, at: Date.now() };
  }

  function markBurned(s) {
    s.burned = true;
    s.burnExempt = false;
    s.meldRoundsLeft = 0;
    s.result = 'Burned (Lost)';
    setBanner(s, 'burned', 'BURNED! — OPENING MELD DEADLINE EXPIRED', true);
  }

  function evaluateBurnOrExempt(t, s) {
    if (s.burned) {
      markBurned(s);
      return;
    }
    if (s.hasExposedMeld) {
      s.burnExempt = false;
      return;
    }
    if (!t.deadlineActive || s.meldRoundsLeft > 0) return;
    // MANDATORY: Verify Special Secret Meld BEFORE marking player burned
    if (hasSpecialSecretMeld(s)) {
      s.burnExempt = true;
      setBanner(s, 'secret', 'SPECIAL SECRET — BURN EXEMPTION', true);
    } else {
      markBurned(s);
    }
  }

  function activateOpeningDeadlineIfNeeded(t, melderSeatIdx) {
    if (t.deadlineActive) return;
    t.deadlineActive = true;
    t.firstMelderSeat = melderSeatIdx;
    t.seats.forEach((seat, idx) => {
      if (idx !== melderSeatIdx && !seat.hasExposedMeld && !seat.burned) {
        seat.meldRoundsLeft = 2;
        seat.burnExempt = false;
      }
    });
  }

  function send(t) {
    const now = Date.now();
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      const mySecret = hasSpecialSecretMeld(me);
      nsp.to(me.id).emit('state', {
        code: t.code, opening: t.opening, phase: t.phase, turn: t.turn, msg: t.msg, you,
        paused: !!t.paused, pausedBy: t.pausedBy || null,
        pausedRem: t.paused ? (t.drawChallenge ? (t.challengeRemainingMs ? Math.ceil(t.challengeRemainingMs / 1000) : null) : (t.turnRemainingMs ? Math.ceil(t.turnRemainingMs / 1000) : null)) : null,
        drew: !!me._drew,
        drawnCard: me._drawnCard ?? null,
        drewDiscard: !!me._drewDiscard,
        deadlineActive: !!t.deadlineActive,
        turnSeconds: t.turnSeconds || 30,
        turnDeadline: t.phase === 'playing' && !t.paused ? (t.turnDeadline || null) : null,
        discard: t.discard.at(-1) ?? null,
        stock: t.stock.length,
        drawChallenge: t.drawChallenge ? {
          caller: t.drawChallenge.caller,
          responses: { ...t.drawChallenge.responses },
          deadline: !t.paused ? (t.drawChallenge.deadline || null) : null
        } : null,
        breakdown: t.phase === 'results' ? (t.breakdown || null) : null,
        seats: t.seats.map((s, i) => {
          const revealHand = i === you || t.phase === 'results';
          const isMe = i === you;
          const isBurned = !!s.burned;
          const secretRevealed = t.phase === 'results' || !!s.burnExempt;
          const canShowSecretBanner = !isBurned && ((isMe && hasSpecialSecretMeld(s) && !s.hasExposedMeld) || s.burnExempt);
          let statusBanner = s.banner && (s.banner.persistent || (now - s.banner.at < 4500)) ? s.banner : null;
          // Ensure banner state never contradicts actual player status
          if (isBurned) {
            statusBanner = { type: 'burned', text: 'BURNED! — OPENING MELD DEADLINE EXPIRED', persistent: true };
          } else if (statusBanner?.type === 'burned') {
            statusBanner = null;
          }
          return {
            name: s.name, av: s.av, bot: !!s.bot, wins: s.wins || 0, count: s.hand.length, melds: s.melds,
            concealedMelds: isMe && t.phase === 'playing' ? analyzeHand(s.hand).concealedMelds : [],
            hand: revealHand ? s.hand : [],
            dead: revealHand ? deadwood(s.hand) : null,
            result: s.result || null,
            hasExposedMeld: !!s.hasExposedMeld,
            meldRoundsLeft: !isBurned && !s.hasExposedMeld && t.deadlineActive ? (s.meldRoundsLeft || 0) : 0,
            burned: isBurned,
            burnExempt: !isBurned && !!s.burnExempt,
            hasSpecialSecret: isMe ? mySecret : (secretRevealed ? hasSpecialSecretMeld(s) : false),
            drawBlocked: isMe ? !!s._drawBlocked : false,
            sapawedSelf: isMe ? !!s._sapawedSelfThisTurn : false,
            showSecretBanner: !!canShowSecretBanner,
            banner: statusBanner
          };
        })
      });
    });
  }

  function fillBots(t) {
    while (t.seats.length < 3) t.seats.push(bot(t.seats.length));
  }

  function clearTurn(t) {
    clearTimeout(t.turnTimer); t.turnTimer = null; t.turnDeadline = null;
    clearTimeout(t.botTimer); t.botTimer = null;
    clearTimeout(t.challengeTimer); t.challengeTimer = null;
    if (Array.isArray(t.challengeBotTimers)) {
      for (const id of t.challengeBotTimers) clearTimeout(id);
      t.challengeBotTimers = [];
    }
  }

  function resetPause(t) {
    t.paused = false; t.pausedBy = null; t.turnRemainingMs = null; t.challengeRemainingMs = null;
  }

  function buildBreakdown(t) {
    return t.seats.map((s, i) => {
      const a = analyzeHand(s.hand);
      const secrets = findSpecialSecretMelds(s.hand);
      return {
        seat: i,
        name: s.name,
        av: s.av,
        exposedMelds: s.melds.map(m => [...m]),
        concealedMelds: a.concealedMelds,
        unmatchedCards: a.unmatchedCards,
        deadwood: a.deadwood,
        burned: !!s.burned,
        burnExempt: !!s.burnExempt,
        specialSecret: secrets.length > 0,
        folded: !!(t.drawChallenge && t.drawChallenge.responses[i] === 'fold'),
        result: s.result || ''
      };
    });
  }

  function finishByStock(t) {
    clearTurn(t);
    resetPause(t);
    t.drawChallenge = null;
    t.phase = 'results'; t.ended = Date.now();
    // Apply Special Secret Meld exemption BEFORE burned-player checks
    t.seats.forEach(s => evaluateBurnOrExempt(t, s));
    const eligible = t.seats.map((s, i) => ({ s, i })).filter(({ s }) => !s.burned);
    if (!eligible.length) {
      t.seats.forEach(x => {
        const d = deadwood(x.hand);
        x.result = `Burned (${d} pts)`;
      });
      t.breakdown = buildBreakdown(t);
      t.msg = 'All players were burned — no winner.';
      send(t);
      return;
    }
    let best = 1e9, win = eligible[0].i;
    // Clockwise order starting after current turn for tie-breaking (strictly excluding burned seats)
    const ordered = [];
    for (let step = 1; step <= t.seats.length; step++) {
      const idx = (t.turn + step) % t.seats.length;
      if (eligible.some(p => p.i === idx)) ordered.push(idx);
    }
    ordered.forEach(i => {
      const d = deadwood(t.seats[i].hand);
      if (d < best) { best = d; win = i; }
    });
    t.lastWinner = t.seats[win].token;
    t.seats[win].wins = (t.seats[win].wins || 0) + 1;
    t.seats.forEach((x, i) => {
      const d = deadwood(x.hand);
      if (x.burned) x.result = `Burned (${d} pts)`;
      else x.result = i === win ? `Win (${d} pts)` : `${d} pts`;
    });
    setBanner(t.seats[win], 'win', 'WINNER!', true);
    t.breakdown = buildBreakdown(t);
    t.msg = `${t.seats[win].name} wins on stockpile exhaustion (${best} pts).`;
    send(t);
  }

  function finishByTongits(t, winIdx, message) {
    const winner = t.seats[winIdx];
    // Burned players are permanently eliminated and can never win through Tongits.
    if (!winner || winner.burned) return false;
    clearTurn(t);
    resetPause(t);
    t.drawChallenge = null;
    t.phase = 'results'; t.ended = Date.now();
    t.lastWinner = winner.token;
    winner.wins = (winner.wins || 0) + 1;
    t.seats.forEach((x, i) => {
      const d = deadwood(x.hand);
      if (i === winIdx) x.result = 'Tongits!';
      else if (x.burned) x.result = `Burned (${d} pts)`;
      else x.result = `${d} pts`;
    });
    setBanner(winner, 'tongits', `TONGITS! — ${winner.name} wins!`, true);
    t.breakdown = buildBreakdown(t);
    t.msg = message || `${winner.name} wins with Tongits!`;
    send(t);
    return true;
  }

  function checkTongitsAfterDiscard(t, winIdx, message) {
    const s = t.seats[winIdx];
    if (!s || s.burned) return false;
    if (!s.hand.length) return finishByTongits(t, winIdx, message);
    const analysis = analyzeHand(s.hand);
    if (analysis.unmatchedCards.length === 0 && analysis.concealedMelds.length > 0) {
      for (const m of analysis.concealedMelds) s.melds.push(sortMeld(m));
      s.hand = [];
      markOpeningMeldExposed(s);
      return finishByTongits(t, winIdx, message);
    }
    return false;
  }

  function finishByLastEligible(t, winIdx) {
    const winner = t.seats[winIdx];
    if (!winner || winner.burned) return false;
    clearTurn(t);
    resetPause(t);
    t.drawChallenge = null;
    t.phase = 'results'; t.ended = Date.now();
    t.lastWinner = winner.token;
    winner.wins = (winner.wins || 0) + 1;
    t.seats.forEach((x, i) => {
      const d = deadwood(x.hand);
      if (x.burned) x.result = `Burned (${d} pts)`;
      else x.result = i === winIdx ? `Win (${d} pts)` : `${d} pts`;
    });
    setBanner(winner, 'win', `WINNER — ${winner.name}`, true);
    t.breakdown = buildBreakdown(t);
    t.msg = `${winner.name} wins — all other players were burned!`;
    send(t);
    return true;
  }

  function resolveDrawChallenge(t) {
    if (!t.drawChallenge || t.phase !== 'playing') return;
    clearTurn(t);
    const ch = t.drawChallenge;
    const caller = ch.caller;
    // Check Special Secret Meld exemption BEFORE burned-player penalties during Draw resolution
    t.seats.forEach(s => evaluateBurnOrExempt(t, s));

    const n = t.seats.length;
    const fighters = [];
    for (let step = 1; step < n; step++) {
      const idx = (caller + step) % n;
      if (ch.responses[idx] === 'fight' && !t.seats[idx].burned && (t.seats[idx].hasExposedMeld || hasSpecialSecretMeld(t.seats[idx]))) {
        fighters.push(idx);
      }
    }

    t.phase = 'results'; t.ended = Date.now();
    const callerBurned = !!t.seats[caller]?.burned;
    const compareOrder = callerBurned ? [...fighters] : [...fighters, caller];

    if (!compareOrder.length) {
      t.seats.forEach(x => {
        const d = deadwood(x.hand);
        if (x.burned) x.result = `Burned (${d} pts)`;
        else if (ch.responses[t.seats.indexOf(x)] === 'fold') x.result = `Folded (${d} pts)`;
        else x.result = `${d} pts`;
      });
      t.breakdown = buildBreakdown(t);
      t.msg = 'No eligible players remained in the Draw challenge.';
      send(t);
      return;
    }

    // Clockwise challengers first, then caller last:
    // - If caller ties with challenger -> challenger wins (challenger comes first, caller < fails)
    // - If challengers tie -> earlier clockwise challenger wins
    let winIdx = compareOrder[0];
    let best = 1e9;
    for (const idx of compareOrder) {
      const d = deadwood(t.seats[idx].hand);
      if (d < best) { best = d; winIdx = idx; }
    }

    t.lastWinner = t.seats[winIdx].token;
    resetPause(t);
    t.seats[winIdx].wins = (t.seats[winIdx].wins || 0) + 1;
    t.seats.forEach((x, i) => {
      const d = deadwood(x.hand);
      if (i === winIdx) x.result = fighters.length ? `Win (${d} pts)` : 'Win (Opponents Folded)';
      else if (x.burned) x.result = `Burned (${d} pts)`;
      else if (ch.responses[i] === 'fold') x.result = `Folded (${d} pts)`;
      else x.result = `${d} pts`;
    });

    if (fighters.length === 0 && !callerBurned) {
      setBanner(t.seats[winIdx], 'win', `DRAW WON — ${t.seats[winIdx].name}`, true);
      t.msg = `All eligible opponents folded — ${t.seats[winIdx].name} wins the Draw!`;
    } else {
      const winPts = deadwood(t.seats[winIdx].hand);
      setBanner(t.seats[winIdx], 'win', `WINNER (${winPts} pts)`, true);
      t.msg = `${t.seats[winIdx].name} wins the Draw comparison (${winPts} pts)!`;
    }
    t.breakdown = buildBreakdown(t);
    send(t);
  }

  function canOpponentFight(t, idx) {
    if (!t.drawChallenge || idx === t.drawChallenge.caller) return false;
    const s = t.seats[idx];
    evaluateBurnOrExempt(t, s);
    if (s.burned) return false;
    // Special Secret holders may Fight without an exposed meld (burn exemption applies).
    return !!(s.hasExposedMeld || hasSpecialSecretMeld(s));
  }

  function submitDrawResponse(t, idx, choice) {
    if (!t.drawChallenge || t.phase !== 'playing') return false;
    if (idx === t.drawChallenge.caller || t.drawChallenge.responses[idx]) return false;
    const s = t.seats[idx];
    evaluateBurnOrExempt(t, s);
    if (s.burned) return false;
    const wantsFight = choice === 'fight';
    if (wantsFight && !canOpponentFight(t, idx)) return false;

    t.drawChallenge.responses[idx] = wantsFight ? 'fight' : 'fold';
    if (wantsFight) {
      setBanner(s, 'fight', `FIGHT! — ${s.name}`, true);
      t.msg = `${s.name} challenges with FIGHT!`;
    } else {
      setBanner(s, 'fold', `FOLDED — ${s.name}`, true);
      t.msg = `${s.name} FOLDED.`;
    }
    const allDone = t.seats.every((seat, i) => i === t.drawChallenge.caller || seat.burned || !!t.drawChallenge.responses[i]);
    if (allDone) {
      resolveDrawChallenge(t);
    } else {
      send(t);
    }
    return true;
  }

  function scheduleChallengeBotsAndTimer(t, overrideMs) {
    if (!t.drawChallenge || t.phase !== 'playing' || t.paused) return;
    t.challengeBotTimers = [];
    t.seats.forEach((s, i) => {
      if (i === t.drawChallenge.caller || s.burned || t.drawChallenge.responses[i]) return;
      if (s.bot || !s.id) {
        const id = setTimeout(() => {
          if (!t.drawChallenge || t.phase !== 'playing' || t.paused || s.burned || t.drawChallenge.responses[i]) return;
          const canFight = canOpponentFight(t, i);
          const d = deadwood(s.hand);
          const choice = canFight && d <= 14 ? 'fight' : 'fold';
          submitDrawResponse(t, i, choice);
        }, think());
        t.challengeBotTimers.push(id);
      }
    });
    const secs = Math.min(30, t.turnSeconds || 30);
    const delayMs = overrideMs != null && overrideMs > 0 ? overrideMs : secs * 1000;
    t.drawChallenge.deadline = Date.now() + delayMs;
    t.challengeTimer = setTimeout(() => {
      if (!t.drawChallenge || t.phase !== 'playing' || t.paused) return;
      t.seats.forEach((seat, i) => {
        if (i !== t.drawChallenge.caller && !seat.burned && !t.drawChallenge.responses[i]) {
          t.drawChallenge.responses[i] = 'fold';
          setBanner(seat, 'fold', `FOLDED — ${seat.name}`, true);
        }
      });
      resolveDrawChallenge(t);
    }, delayMs);
  }

  function endSeatTurn(t, s) {
    s._drew = false;
    s._drawnCard = null;
    s._drewDiscard = false;
    // Update Sapaw Draw restriction for player's NEXT turn
    s._drawBlocked = !!s._sapawedSelfThisTurn;
    s._sapawedSelfThisTurn = false;
    // Decrement opening-meld turn counter when this seat completes its turn
    if (t.deadlineActive && !s.hasExposedMeld && !s.burned) {
      if (s.meldRoundsLeft > 0) s.meldRoundsLeft -= 1;
      if (s.meldRoundsLeft === 0) evaluateBurnOrExempt(t, s);
    }
  }

  function startTurnTimer(t, overrideMs) {
    clearTurn(t);
    if (t.phase !== 'playing' || t.paused || t.drawChallenge) return;
    const secs = [15, 30, 60].includes(t.turnSeconds) ? t.turnSeconds : 30;
    t.turnSeconds = secs;
    const s = t.seats[t.turn];
    if (!s || s.bot || !s.id || s.burned) return;
    const delayMs = overrideMs != null && overrideMs > 0 ? overrideMs : secs * 1000;
    t.turnDeadline = Date.now() + delayMs;
    t.turnTimer = setTimeout(() => {
      if (t.phase !== 'playing' || t.paused || t.drawChallenge || t.seats[t.turn] !== s || s.burned) return;
      if (!s._drew) {
        if (t.stock.length) s.hand.push(t.stock.pop());
        else return finishByStock(t);
        s._drew = true;
      }
      if (!s.hand.length) return finishByTongits(t, t.turn, `${s.name} wins with Tongits!`);
      const ri = randomInt(s.hand.length);
      const dumped = s.hand.splice(ri, 1)[0];
      t.discard.push(dumped);
      endSeatTurn(t, s);
      t.msg = s.burned
        ? `${s.name} missed the opening-meld deadline and is BURNED!`
        : `${s.name} timed out — discarded a card.`;
      if (checkTongitsAfterDiscard(t, t.turn, `${s.name} wins with Tongits!`)) return;
      const alive = t.seats.map((seat, idx) => ({ seat, idx })).filter(({ seat }) => !seat.burned);
      if (alive.length === 1) return finishByLastEligible(t, alive[0].idx);
      if (!alive.length || !t.stock.length) return finishByStock(t);
      nextTurn(t);
    }, delayMs);
  }

  function start(t) {
    clearTurn(t);
    resetPause(t);
    fillBots(t);
    const deck = shuffle([...Array(52).keys()]);
    for (const s of t.seats) {
      s.hand = []; s.melds = []; s.result = null;
      s._drew = false; s._drawnCard = null; s._drewDiscard = false;
      s.hasExposedMeld = false; s.meldRoundsLeft = 0;
      s.burned = false; s.burnExempt = false;
      s._drawBlocked = false; s._sapawedSelfThisTurn = false;
      s.banner = null;
    }
    const winnerIdx = t.lastWinner != null ? t.seats.findIndex(s => s.token === t.lastWinner) : -1;
    let first;
    if (winnerIdx >= 0) {
      first = winnerIdx;
      t.opening = { seat: first, name: t.seats[first].name, id: Date.now() };
    } else {
      t.opening = opening(everyone(t.seats));
      first = t.opening.seat;
    }
    t.seats.forEach((s, i) => { s.hand = deck.splice(0, i === first ? 13 : 12); });
    t.stock = deck;
    t.discard = [];
    t.phase = 'playing';
    t.turn = first;
    t.deadlineActive = false;
    t.firstMelderSeat = null;
    t.drawChallenge = null;
    t.breakdown = null;
    t.seats[first]._drew = true; // winner/dealer receives 13 cards and discards first
    t.msg = winnerIdx >= 0
      ? `${t.seats[first].name} won last round — starts with 13 cards!`
      : 'Dealer starts with 13 cards — meld or discard.';
    startTurnTimer(t);
    send(t);
    botAct(t);
  }

  function nextTurn(t) {
    const n = t.seats.length;
    for (let step = 1; step <= n; step++) {
      const idx = (t.turn + step) % n;
      if (!t.seats[idx].burned) {
        t.turn = idx;
        startTurnTimer(t);
        send(t);
        botAct(t);
        return;
      }
    }
    finishByStock(t);
  }

  function botAct(t) {
    if (t.phase !== 'playing' || t.paused || t.drawChallenge) return;
    const turnIdx = t.turn;
    const s = t.seats[turnIdx];
    if (!s || (!s.bot && s.id) || s.burned) return;
    clearTimeout(t.botTimer);
    t.botTimer = setTimeout(() => {
      t.botTimer = null;
      if (t.phase !== 'playing' || t.paused || t.drawChallenge || t.seats[t.turn] !== s || s.burned) return;
      // Optional Bot Call Draw before drawing if eligible with very low deadwood
      if (!s._drew && s.hasExposedMeld && !s._drawBlocked) {
        evaluateBurnOrExempt(t, s);
        if (!s.burned && deadwood(s.hand) <= 4 && randomInt(3) === 0) {
          t.drawChallenge = { caller: turnIdx, responses: {}, deadline: null };
          setBanner(s, 'draw', `DRAW! — ${s.name}`, true);
          t.msg = `${s.name} calls DRAW! Choose Fight or Fold.`;
          clearTurn(t);
          scheduleChallengeBotsAndTimer(t);
          send(t);
          return;
        }
      }

      if (!s._drew) {
        const top = t.discard.at(-1);
        const plan = top != null ? findAutoDiscardMeld(s, top) : null;
        if (plan) {
          const card = t.discard.pop();
          const newOpened = applyDiscardMeld(s, card, plan);
          if (newOpened) activateOpeningDeadlineIfNeeded(t, turnIdx);
          if (plan.type === 'extend') s._sapawedSelfThisTurn = true;
          if (!s.hand.length) return finishByTongits(t, turnIdx, `${s.name} took the discard, melded, and won with Tongits!`);
        } else if (t.stock.length) {
          s.hand.push(t.stock.pop());
        } else {
          return finishByStock(t);
        }
        s._drew = true;
      }

      // Bot lays down natural melds from hand (keep a valid Special Secret 4-of-a-kind if desired, or lay down sets/runs)
      let laid = true;
      while (laid && s.hand.length >= 3) {
        laid = false;
        const byR = {};
        for (const c of s.hand) (byR[rank(c)] ??= []).push(c);
        const setM = Object.values(byR).find(a => a.length >= 3);
        if (setM) {
          for (const c of setM) s.hand.splice(s.hand.indexOf(c), 1);
          s.melds.push(setM);
          markOpeningMeldExposed(s);
          activateOpeningDeadlineIfNeeded(t, turnIdx);
          laid = true;
          continue;
        }
        const byS = {};
        for (const c of s.hand) (byS[suit(c)] ??= []).push(c);
        for (const arr of Object.values(byS)) {
          arr.sort((a, b) => rank(a) - rank(b));
          let run = [arr[0]];
          for (let i = 1; i < arr.length; i++) {
            if (rank(arr[i]) === rank(run.at(-1)) + 1) run.push(arr[i]);
            else if (run.length >= 3) break;
            else run = [arr[i]];
          }
          if (run.length >= 3) {
            for (const c of run) s.hand.splice(s.hand.indexOf(c), 1);
            s.melds.push(run);
            markOpeningMeldExposed(s);
            activateOpeningDeadlineIfNeeded(t, turnIdx);
            laid = true;
            break;
          }
        }
      }
      if (!s.hand.length) return finishByTongits(t, turnIdx, `${s.name} wins with Tongits!`);

      // Bot may Sapaw a single card onto any exposed meld
      if (s.hand.length > 1) {
        sapawLoop:
        for (let oi = 0; oi < t.seats.length; oi++) {
          const owner = t.seats[oi];
          for (let mi = 0; mi < owner.melds.length; mi++) {
            for (let hi = 0; hi < s.hand.length; hi++) {
              const cand = s.hand[hi];
              if (isMeld([...owner.melds[mi], cand])) {
                s.hand.splice(hi, 1);
                owner.melds[mi] = sortMeld([...owner.melds[mi], cand]);
                if (oi === turnIdx) s._sapawedSelfThisTurn = true;
                else owner._drawBlocked = true;
                setBanner(s, 'sapaw', `SAPAW! — ${s.name}`, false);
                if (!s.hand.length) return finishByTongits(t, turnIdx, `${s.name} wins with Tongits!`);
                break sapawLoop;
              }
            }
          }
        }
      }

      // Dump highest-point unmatched card
      const analysis = analyzeHand(s.hand);
      const dumpPool = analysis.unmatchedCards.length ? analysis.unmatchedCards : s.hand;
      let dumpCard = dumpPool[0], best = -1;
      for (const c of dumpPool) {
        if (pts(c) >= best) { best = pts(c); dumpCard = c; }
      }
      const di = s.hand.indexOf(dumpCard);
      t.discard.push(s.hand.splice(di >= 0 ? di : 0, 1)[0]);
      endSeatTurn(t, s);
      if (checkTongitsAfterDiscard(t, turnIdx, `${s.name} wins with Tongits!`)) return;
      const alive = t.seats.map((seat, idx) => ({ seat, idx })).filter(({ seat }) => !seat.burned);
      if (alive.length === 1) return finishByLastEligible(t, alive[0].idx);
      if (!alive.length || !t.stock.length) return finishByStock(t);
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
        table = {
          code, seats: [], phase: 'waiting', turn: 0, paused: false, pausedBy: null,
          turnRemainingMs: null, challengeRemainingMs: null, turnSeconds: initSecs, turnDeadline: null,
          stock: [], discard: [], deadlineActive: false, firstMelderSeat: null, drawChallenge: null, breakdown: null,
          msg: 'Invite friends, or start now and bots fill the empty seats.'
        };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        if (table.seats.filter(x => !x.bot).length >= 3) return sock.emit('full');
        const av = typeof m.av === 'string' && m.av.length < 9 ? m.av : '😎';
        s = {
          token, id: sock.id, name: String(m.name || 'Player').slice(0, 12), av, bot: false, wins: 0,
          hand: [], melds: [], result: null,
          hasExposedMeld: false, meldRoundsLeft: 0, burned: false, burnExempt: false,
          _drawBlocked: false, _sapawedSelfThisTurn: false, banner: null
        };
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

    sock.on('togglePause', () => {
      if (!t || t.phase !== 'playing') return;
      const you = t.seats.findIndex(s => s.token === token && s.id === sock.id);
      if (you < 0) return;
      const byName = t.seats[you].name;
      if (!t.paused) {
        t.paused = true;
        t.pausedBy = byName;
        if (t.drawChallenge) {
          t.challengeRemainingMs = t.drawChallenge.deadline ? Math.max(1000, t.drawChallenge.deadline - Date.now()) : null;
          t.turnRemainingMs = null;
        } else {
          t.turnRemainingMs = t.turnDeadline ? Math.max(1000, t.turnDeadline - Date.now()) : null;
          t.challengeRemainingMs = null;
        }
        clearTurn(t);
        t.msg = `${byName} paused the game.`;
        send(t);
      } else {
        t.paused = false;
        t.pausedBy = null;
        const remTurn = t.turnRemainingMs;
        const remCh = t.challengeRemainingMs;
        t.turnRemainingMs = null;
        t.challengeRemainingMs = null;
        t.msg = `${byName} resumed the game.`;
        if (t.drawChallenge) {
          scheduleChallengeBotsAndTimer(t, remCh);
          send(t);
        } else {
          startTurnTimer(t, remTurn);
          send(t);
          botAct(t);
        }
      }
    });

    sock.on('draw', payload => {
      if (!t || t.phase !== 'playing' || t.paused || t.drawChallenge) return;
      const you = t.seats.findIndex(s => s.token === token && s.id === sock.id);
      if (you < 0) return;
      const s = t.seats[you];
      if (s.burned) return sock.emit('note', 'You are burned and eliminated for this round.');
      if (you !== t.turn) return;
      if (s._drew) return;
      const isObj = payload && typeof payload === 'object';
      const fromDiscard = isObj ? !!payload.fromDiscard : !!payload;
      if (fromDiscard) {
        const top = t.discard.at(-1);
        if (top == null) return;
        let plan = null;
        if (isObj && payload.mode === 'extend') {
          const mi = Number(payload.meldIndex);
          if (Number.isInteger(mi) && mi >= 0 && mi < s.melds.length && !s.melds[mi].includes(top) && isMeld([...s.melds[mi], top])) {
            plan = { type: 'extend', index: mi, card: top };
          } else {
            return sock.emit('note', 'Selected exposed meld cannot accept this discard card.');
          }
        } else if (isObj && Array.isArray(payload.cards)) {
          const chosen = payload.cards.map(Number);
          const uniqueOk = chosen.length >= 3 && new Set(chosen).size === chosen.length;
          const includesTop = chosen.includes(top);
          const ownedOk = chosen.every(c => c === top || (Number.isInteger(c) && s.hand.includes(c)));
          if (uniqueOk && includesTop && ownedOk && isMeld(chosen)) {
            plan = { type: 'new', cards: sortMeld(chosen) };
          } else {
            return sock.emit('note', 'Selected cards do not form a valid meld with the discard card.');
          }
        } else {
          plan = findAutoDiscardMeld(s, top);
          if (!plan) {
            return sock.emit('note', 'You can only take the discard if it completes or joins a meld.');
          }
        }
        const card = t.discard.pop();
        const newOpened = applyDiscardMeld(s, card, plan);
        if (newOpened) activateOpeningDeadlineIfNeeded(t, you);
        if (plan.type === 'extend') {
          s._sapawedSelfThisTurn = true;
          setBanner(s, 'sapaw', `SAPAW! — ${s.name}`, false);
        }
        s._drew = true;
        s._drawnCard = null;
        s._drewDiscard = true;
        if (!s.hand.length) return finishByTongits(t, you, `${s.name} took the discard, melded, and won with Tongits!`);
        t.msg = s.name + ' took the discard and melded! Discard a card.';
        return send(t);
      }
      if (!t.stock.length) return;
      const card = t.stock.pop();
      s._drewDiscard = false;
      s.hand.push(card);
      s._drawnCard = card;
      t.msg = s.name + ' drew from stock. Meld, Sapaw, or discard.';
      s._drew = true;
      send(t);
    });

    sock.on('meld', cards => {
      if (!t || t.phase !== 'playing' || t.paused || t.drawChallenge) return;
      const you = t.seats.findIndex(s => s.token === token && s.id === sock.id);
      if (you < 0) return;
      const s = t.seats[you];
      if (s.burned) return sock.emit('note', 'You are burned and eliminated for this round.');
      if (you !== t.turn) return;
      const set = Array.isArray(cards) ? cards.map(Number) : [];
      if (!isMeld(set) || !set.every(c => s.hand.includes(c))) {
        return sock.emit('note', 'Invalid meld.');
      }
      for (const c of set) {
        const i = s.hand.indexOf(c);
        if (i >= 0) s.hand.splice(i, 1);
      }
      if (set.includes(s._drawnCard)) { s._drawnCard = null; s._drewDiscard = false; }
      s.melds.push(sortMeld(set));
      markOpeningMeldExposed(s);
      activateOpeningDeadlineIfNeeded(t, you);
      t.msg = `${s.name} exposed a meld.`;
      if (!s.hand.length) return finishByTongits(t, you, `${s.name} wins with Tongits!`);
      send(t);
    });

    sock.on('sapaw', payload => {
      if (!t || t.phase !== 'playing' || t.paused || t.drawChallenge || !payload) return;
      const you = t.seats.findIndex(s => s.token === token && s.id === sock.id);
      if (you < 0) return;
      const s = t.seats[you];
      if (s.burned) return sock.emit('note', 'You are burned and eliminated for this round.');
      if (you !== t.turn) return;
      if (!s._drew) return sock.emit('note', 'Draw a card first before performing Sapaw.');
      const ownerIdx = Number(payload.owner);
      const meldIdx = Number(payload.meldIndex);
      if (!Number.isInteger(ownerIdx) || ownerIdx < 0 || ownerIdx >= t.seats.length) return;
      const owner = t.seats[ownerIdx];
      if (!Number.isInteger(meldIdx) || meldIdx < 0 || meldIdx >= owner.melds.length) return;
      const addCards = Array.isArray(payload.cards) ? payload.cards.map(Number)
        : (payload.card != null ? [Number(payload.card)] : []);
      if (!addCards.length || new Set(addCards).size !== addCards.length) return;
      if (!addCards.every(c => Number.isInteger(c) && s.hand.includes(c))) {
        return sock.emit('note', 'Selected card is not in your hand.');
      }
      const targetMeld = owner.melds[meldIdx];
      if (addCards.some(c => targetMeld.includes(c)) || !isMeld([...targetMeld, ...addCards])) {
        return sock.emit('note', 'Invalid Sapaw: card does not fit this meld.');
      }
      for (const c of addCards) {
        const i = s.hand.indexOf(c);
        if (i >= 0) s.hand.splice(i, 1);
      }
      if (addCards.includes(s._drawnCard)) { s._drawnCard = null; s._drewDiscard = false; }
      owner.melds[meldIdx] = sortMeld([...targetMeld, ...addCards]);
      // Sapaw on another player's meld does NOT count as exposing opening meld for 2-round deadline!
      if (ownerIdx === you) {
        s._sapawedSelfThisTurn = true;
      } else {
        owner._drawBlocked = true;
      }
      setBanner(s, 'sapaw', `SAPAW! — ${s.name}`, false);
      t.msg = ownerIdx === you
        ? `${s.name} added a card to their own meld (Sapaw).`
        : `${s.name} performed Sapaw on ${owner.name}’s meld!`;
      if (!s.hand.length) return finishByTongits(t, you, `${s.name} wins with Tongits!`);
      send(t);
    });

    sock.on('callDraw', () => {
      if (!t || t.phase !== 'playing' || t.paused || t.drawChallenge) return;
      const you = t.seats.findIndex(s => s.token === token && s.id === sock.id);
      if (you < 0) return;
      const s = t.seats[you];
      evaluateBurnOrExempt(t, s);
      if (s.burned) return sock.emit('note', 'Burned players cannot call Draw.');
      if (you !== t.turn) return sock.emit('note', 'You can only call Draw on your turn.');
      if (s._drew) return sock.emit('note', 'Call Draw at the start of your turn before drawing.');
      // Established Tongits rule: initiating Draw requires an exposed meld (Special Secret allows Fighting, not calling Draw unexposed).
      if (!s.hasExposedMeld) return sock.emit('note', 'You must have an exposed meld to call Draw.');
      if (s._drawBlocked) return sock.emit('note', 'You cannot call Draw this turn due to a Sapaw restriction.');

      // Apply Special Secret Meld exemption BEFORE evaluating burned status of all players
      t.seats.forEach(seat => evaluateBurnOrExempt(t, seat));
      t.drawChallenge = { caller: you, responses: {}, deadline: null };
      setBanner(s, 'draw', `DRAW! — ${s.name}`, true);
      const anyActiveOpp = t.seats.some((seat, i) => i !== you && !seat.burned);
      if (!anyActiveOpp) {
        resolveDrawChallenge(t);
        return;
      }
      t.msg = `${s.name} called DRAW! Other eligible players choose FIGHT or FOLD.`;
      clearTurn(t);
      scheduleChallengeBotsAndTimer(t);
      send(t);
    });

    sock.on('drawResponse', choice => {
      if (!t || t.phase !== 'playing' || t.paused || !t.drawChallenge) return;
      const you = t.seats.findIndex(s => s.token === token && s.id === sock.id);
      if (you < 0 || you === t.drawChallenge.caller) return;
      const s = t.seats[you];
      if (s.burned) return sock.emit('note', 'Burned players are eliminated and cannot respond to Draw challenges.');
      if (t.drawChallenge.responses[you]) return; // prevent duplicate submission
      const act = choice === 'fight' ? 'fight' : (choice === 'fold' ? 'fold' : null);
      if (!act) return;
      if (act === 'fight' && !canOpponentFight(t, you)) {
        return sock.emit('note', 'You cannot Fight without an eligible meld (or if burned).');
      }
      submitDrawResponse(t, you, act);
    });

    sock.on('discard', card => {
      if (!t || t.phase !== 'playing' || t.paused || t.drawChallenge) return;
      const you = t.seats.findIndex(s => s.token === token && s.id === sock.id);
      if (you < 0) return;
      const s = t.seats[you];
      if (s.burned) return sock.emit('note', 'You are burned and eliminated for this round.');
      if (you !== t.turn) return;
      const c = Number(card);
      const i = s.hand.indexOf(c);
      if (i < 0 || !s._drew) return;
      s.hand.splice(i, 1);
      t.discard.push(c);
      endSeatTurn(t, s);
      if (checkTongitsAfterDiscard(t, you, `${s.name} wins with Tongits!`)) return;
      const alive = t.seats.map((seat, idx) => ({ seat, idx })).filter(({ seat }) => !seat.burned);
      if (alive.length === 1) return finishByLastEligible(t, alive[0].idx);
      if (!alive.length || !t.stock.length) return finishByStock(t);
      nextTurn(t);
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (s) s.id = null;
      if (t.seats.every(x => !x.id)) {
        t.empty = setTimeout(() => { clearTurn(t); tables.delete(t.code); }, 60000);
      } else if (!t.paused && t.drawChallenge && s && !s.burned) {
        const idx = t.seats.indexOf(s);
        if (idx >= 0 && idx !== t.drawChallenge.caller && !t.drawChallenge.responses[idx]) {
          submitDrawResponse(t, idx, 'fold');
        }
      } else if (!t.paused && t.seats[t.turn] === s && !s.burned) {
        clearTurn(t); botAct(t);
      }
    });
  });

  return () => [...tables.keys()];
};
