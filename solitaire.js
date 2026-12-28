const HOLD = 3000;
function start(t, dealFn) {
  if (t.phase === 'results' && Date.now() - (t.ended || 0) < HOLD) return false;
  t.phase = 'playing'; t.ended = null;
  t.board = typeof dealFn === 'function' ? dealFn() : null;
  return true;
}
function finish(t, winner) { t.phase = 'results'; t.winner = winner; t.ended = Date.now(); }
function createSolitaire(io) {
  const tables = new Map();
  if (io) {
    const nsp = io.of('/solitaire-rooms');
    nsp.on('connection', (sock) => {
      sock.on('solitaire:join', ({ code } = {}) => {
        const room = String(code || 'SOL').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'SOL';
        sock.join(room);
        if (!tables.has(room)) tables.set(room, { code: room, phase: 'playing', ended: null });
        sock.emit('solitaire:joined', { code: room });
      });
    });
  }
  return () => [...tables.keys()];
}
createSolitaire.HOLD = HOLD; createSolitaire.start = start; createSolitaire.finish = finish;
module.exports = createSolitaire;
