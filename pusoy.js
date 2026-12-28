// Pusoy Dos server module - 300s (5-minute) arrangement timer & deadline sync
function randomInt(max) {
  return Math.floor(Math.random() * max);
}

function arrange(hand) {
  // Placeholder deterministic 3-row split (front 3, middle 5, back 5)
  const sorted = [...hand].sort((a, b) => a - b);
  return {
    front: sorted.slice(0, 3),
    middle: sorted.slice(3, 8),
    back: sorted.slice(8, 13),
  };
}

function botRows(hand, level) {
  return arrange(hand);
}

function submit(t, seat, set) {
  if (!seat || seat.set) return;
  seat.set = set;
  if (t.seats.every(s => s.set)) {
    clearTimeout(t.timer);
    t.phase = "results";
    t.deadline = null;
    send(t);
  }
}

function send(t) {
  if (typeof t.broadcast === "function") {
    t.broadcast("pusoy:state", {
      round: t.round,
      phase: t.phase,
      deadline: t.phase === "arranging" ? t.deadline : null,
    });
  }
}

function deal(t, deck) {
  clearTimeout(t.timer);
  t.round = (t.round || 0) + 1;
  t.phase = "arranging";
  t.deadline = Date.now() + 300000; // 5 minutes
  t.seats.forEach((s, i) => {
    s.hand = deck.slice(i * 13, i * 13 + 13);
    s.set = null;
  });
  t.seats.forEach(s => {
    if (s.bot || s.gone) {
      setTimeout(() => submit(t, s, botRows(s.hand, t.level)), 600 + randomInt(600));
    }
  });
  t.timer = setTimeout(() => {
    t.seats.forEach(s => {
      if (!s.set) submit(t, s, arrange(s.hand));
    });
  }, 300000);
  send(t);
}

module.exports = { deal, submit, arrange, send };
