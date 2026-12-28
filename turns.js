// Who goes first: draw a number from 1 to 52 and count it around the players, starting at the first seat.
// Turns then move up the seat numbers, which the page shows counterclockwise.
const { randomInt } = require('crypto');
let serial = 0;
function opening(players) { // players: [{seat, name}] in turn order
  const n = randomInt(52) + 1, p = players[(n - 1) % players.length];
  return { id: Date.now() + '-' + (++serial), n, seat: p.seat, name: p.name };
}
const everyone = seats => seats.map((s, seat) => ({ seat, name: s.name }));
// How long a finished round stays on the table before anything else can happen.
const PAUSE = +process.env.PAUSE || 7000, HOLD = +process.env.HOLD || 1500;
const think = () => +process.env.THINK || 600 + randomInt(1201); // human-like 0.6s-1.8s computer delay
module.exports = { opening, everyone, PAUSE, HOLD, think };
