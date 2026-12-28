// Solitaire race module - manual round advance after HOLD
const HOLD = 3000;

function start(t, dealFn) {
  if (t.phase === "results" && Date.now() - (t.ended || 0) < HOLD) {
    return false;
  }
  t.phase = "playing";
  t.ended = null;
  t.board = typeof dealFn === "function" ? dealFn() : null;
  return true;
}

function finish(t, winner) {
  t.phase = "results";
  t.winner = winner;
  t.ended = Date.now();
}

module.exports = { HOLD, start, finish };
