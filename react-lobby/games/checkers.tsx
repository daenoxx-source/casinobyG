import { useState } from "react";
import { playOutcome, playPieceClack } from "../audio";
import { STAGES, StageId, applyMatchResult, loadStats, stageForRating } from "../progression";

type Cell = "" | "r" | "R" | "b" | "B";
const DARK = [...Array(64).keys()].filter((i) => (Math.floor(i / 8) + (i % 8)) % 2 === 1);

function start(): Cell[] {
  const b: Cell[] = Array(64).fill("");
  DARK.forEach((i) => { const row = Math.floor(i / 8); if (row < 3) b[i] = "b"; if (row > 4) b[i] = "r"; });
  return b;
}
const men = (side: "r" | "b", p: Cell) => (side === "r" ? p === "r" || p === "R" : p === "b" || p === "B");

function steps(b: Cell[], i: number, onlyJump = false): number[][] {
  const p = b[i]; if (!p) return [];
  const king = p === "R" || p === "B";
  const dirs = king ? [[-1,-1],[-1,1],[1,-1],[1,1]] : p === "r" ? [[-1,-1],[-1,1]] : [[1,-1],[1,1]];
  const r = Math.floor(i / 8), c = i % 8, quiet: number[][] = [], jumps: number[][] = [];
  for (const [dr, dc] of dirs) {
    const nr = r + dr, nc = c + dc;
    if (nr < 0 || nc < 0 || nr > 7 || nc > 7) continue;
    const j = nr * 8 + nc;
    if (!b[j] && !onlyJump) quiet.push([j]);
    else if (b[j] && men(p === "r" || p === "R" ? "b" : "r", b[j])) {
      const jr = nr + dr, jc = nc + dc;
      if (jr < 0 || jc < 0 || jr > 7 || jc > 7) continue;
      const k = jr * 8 + jc;
      if (!b[k]) jumps.push([k, j]);
    }
  }
  return jumps.length ? jumps : quiet;
}
const anyJump = (b: Cell[], side: "r" | "b") => b.some((p, i) => men(side, p) && steps(b, i, true).length);
const promote = (b: Cell[], i: number) => { if (b[i] === "r" && i < 8) b[i] = "R"; if (b[i] === "b" && i >= 56) b[i] = "B"; };

export function Checkers() {
  const [board, setBoard] = useState<Cell[]>(start);
  const [sel, setSel] = useState<number | null>(null);
  const [turn, setTurn] = useState<"r" | "b">("r");
  const [chain, setChain] = useState<number | null>(null);
  const [lastMove, setLastMove] = useState<[number, number] | null>(null);
  const [over, setOver] = useState(false);
  const [oppStage, setOppStage] = useState<StageId>("casual");
  const [stats, setStats] = useState(() => loadStats("checkers", 1200));
  const [delta, setDelta] = useState<number | null>(null);
  const [note, setNote] = useState("You are red, at the bottom. Jump when you can.");

  function finish(res: "win" | "loss", text: string) {
    setOver(true);
    playOutcome(res);
    const updated = applyMatchResult("checkers", oppStage, res, true);
    setStats(updated.stats);
    setDelta(updated.delta);
    setNote(`${text} (${updated.delta >= 0 ? "+" : ""}${updated.delta} Elo)`);
  }

  function bot(b0: Cell[]) {
    const must = anyJump(b0, "b"), opts: { i: number; mv: number[] }[] = [];
    b0.forEach((p, i) => { if (men("b", p)) for (const mv of steps(b0, i, must)) opts.push({ i, mv }); });
    if (!opts.length) { finish("win", "You win!"); setTurn("r"); return; }
    opts.sort((a, c) => c.mv.length - a.mv.length);
    const b = b0.slice();
    let { i, mv } = opts[0];
    const fromIdx = i;
    const apply = () => {
      const j = mv[0]; b[j] = b[i]; b[i] = "";
      if (mv[1] != null) b[mv[1]] = "";
      promote(b, j); i = j;
    };
    apply();
    while (mv.length > 1) { const more = steps(b, i, true); if (!more.length) break; mv = more[0]; apply(); }
    playPieceClack();
    setBoard(b); setLastMove([fromIdx, i]); setTurn("r");
    const has = b.some((p) => men("r", p)), can = b.some((p, k) => men("r", p) && steps(b, k, anyJump(b, "r")).length);
    if (!has || !can) finish("loss", "Black wins.");
    else setNote("Your move.");
  }

  function tap(i: number) {
    if (turn !== "r" || over) return;
    const must = anyJump(board, "r"), from = chain ?? sel;
    if (from != null && men("r", board[from])) {
      const mv = steps(board, from, must || chain != null).find((m) => m[0] === i);
      if (mv) {
        const b = board.slice();
        b[i] = b[from]; b[from] = "";
        if (mv[1] != null) b[mv[1]] = "";
        promote(b, i);
        playPieceClack();
        setLastMove([from, i]);
        if (mv.length > 1 && steps(b, i, true).length) {
          setBoard(b); setSel(i); setChain(i); setNote("Keep jumping."); return;
        }
        setBoard(b); setSel(null); setChain(null);
        const has = b.some((p) => men("b", p)), can = b.some((p, k) => men("b", p) && steps(b, k, anyJump(b, "b")).length);
        if (!has || !can) { finish("win", "You win!"); return; }
        setTurn("b"); setNote("Black is thinking...");
        setTimeout(() => bot(b), 600 + Math.floor(Math.random() * 500));
        return;
      }
    }
    if (chain != null) return;
    if (men("r", board[i]) && steps(board, i, must).length) setSel(i);
  }

  const must = anyJump(board, "r");
  const targets = sel != null ? steps(board, sel, must || chain != null).map((m) => m[0]) : [];
  const myStage = stageForRating(stats.rating);

  return (
    <section className={`table-surface mx-auto mt-3 flex max-w-xl flex-col items-center gap-3 p-4 ${over ? "win-pulse" : ""}`}>
      <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs">
        <span className="rounded-full border border-gold/60 bg-black/40 px-3 py-1 text-gold">
          {myStage.name} · {stats.rating} Elo {delta != null ? `(${delta >= 0 ? "+" : ""}${delta})` : ""}
        </span>
        <select value={oppStage} onChange={(e) => setOppStage(e.target.value as StageId)} className="rounded-full border border-gold bg-black/60 px-3 py-1 text-ivory">
          {STAGES.map((s) => <option key={s.id} value={s.id}>AI: {s.name} ({s.checkersLabel})</option>)}
        </select>
      </div>
      <p className="text-muted text-sm">{note}</p>
      <div className="grid grid-cols-8 overflow-hidden rounded-lg border-4 border-gold-deep shadow-2xl">
        {board.map((p, i) => {
          const dark = (Math.floor(i / 8) + (i % 8)) % 2 === 1;
          const isLast = lastMove && (lastMove[0] === i || lastMove[1] === i);
          return (
            <button
              key={i}
              onClick={() => dark && tap(i)}
              className={`flex h-11 w-11 items-center justify-center sm:h-14 sm:w-14 ${dark ? "bg-[#6d1430]" : "bg-[#f3e6cc]"} ${isLast ? "ring-2 ring-inset ring-yellow-300" : ""} ${targets.includes(i) || sel === i ? "outline outline-2 outline-gold" : ""}`}
            >
              {p ? <span className={`block h-8 w-8 rounded-full border-2 ${p === "r" || p === "R" ? "border-gold bg-[#c4122f]" : "border-ivory bg-[#14110f]"} ${p === "R" || p === "B" ? "ring-2 ring-gold" : ""}`} /> : null}
            </button>
          );
        })}
      </div>
      <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={() => { setBoard(start()); setSel(null); setChain(null); setTurn("r"); setLastMove(null); setOver(false); setDelta(null); setNote("New game."); }}>
        {over ? "Start / Next Round" : "New game"}
      </button>
    </section>
  );
}
