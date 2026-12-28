// Socket / round-flow hooks for ended timestamp, manual nextRound gate, and session progression
const HOLD = 3000;
const ratings = new Map();

function finish(t, payload = {}) {
  t.phase = "results";
  t.ended = Date.now();
  t.lastResult = payload;
}

function attachRoundHandlers(io, tables) {
  io.on("connection", socket => {
    socket.on("nextRound", ({ tableId } = {}) => {
      const t = tables.get(tableId);
      if (!t) return;
      if (t.phase !== "results") return;
      if (Date.now() - (t.ended || 0) < HOLD) return;
      t.phase = "betting";
      t.ended = null;
      io.to(tableId).emit("round:next", { tableId, phase: t.phase });
    });

    socket.on("rating:update", ({ playerId, delta, rating, stageId } = {}) => {
      if (!playerId) return;
      const prev = ratings.get(playerId) || { rating: 1200, stageId: "casual", delta: 0 };
      const next = {
        rating: typeof rating === "number" ? rating : prev.rating + (Number(delta) || 0),
        stageId: stageId || prev.stageId,
        delta: Number(delta) || 0,
        updatedAt: Date.now(),
      };
      ratings.set(playerId, next);
      socket.emit("rating:synced", next);
    });
  });
}

module.exports = { HOLD, finish, attachRoundHandlers, ratings };
