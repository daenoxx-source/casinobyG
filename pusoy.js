function randomInt(max) {
  return Math.floor(Math.random() * max);
}
function arrange(hand) {
  const sorted = [...hand].sort((a, b) => a - b);
  return { front: sorted.slice(0, 3), middle: sorted.slice(3, 8), back: sorted.slice(8, 13) };
}
function botRows(hand) { return arrange(hand); }
function submit(t, seat, set) {
  if (!seat || seat.set) return;
  seat.set = set;
  if (t.seats.every((s) => s.set)) {
    clearTimeout(t.timer);
    t.phase = 'results';
    t.deadline = null;
    send(t);
  }
}
function send(t) {
  if (typeof t.broadcast === 'function') {
    t.broadcast('pusoy:state', { round: t.round, phase: t.phase, deadline: t.phase === 'arranging' ? t.deadline : null });
  }
}
function deal(t, deck) {
  clearTimeout(t.timer);
  t.round = (t.round || 0) + 1;
  t.phase = 'arranging';
  t.deadline = Date.now() + 300000;
  t.seats.forEach((s, i) => { s.hand = deck.slice(i * 13, i * 13 + 13); s.set = null; });
  t.seats.forEach((s) => {
    if (s.bot || s.gone) setTimeout(() => submit(t, s, botRows(s.hand, t.level)), 600 + randomInt(600));
  });
  t.timer = setTimeout(() => { t.seats.forEach((s) => { if (!s.set) submit(t, s, arrange(s.hand)); }); }, 300000);
  send(t);
}
function createPusoy(io) {
  const tables = new Map();
  if (io) {
    const nsp = io.of('/pusoy-rooms');
    nsp.on('connection', (sock) => {
      sock.on('pusoy:join', ({ code } = {}) => {
        const room = String(code || 'PUSOY').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'PUSOY';
        sock.join(room);
        if (!tables.has(room)) tables.set(room, { code: room, round: 0, phase: 'arranging', deadline: Date.now() + 300000, seats: [] });
        sock.emit('pusoy:joined', { code: room });
      });
    });
  }
  return () => [...tables.keys()];
}
createPusoy.deal = deal; createPusoy.submit = submit; createPusoy.arrange = arrange; createPusoy.send = send;
module.exports = createPusoy;
