import { useMemo, useState } from "react";
import { playOutcome, playPieceClack } from "../audio";
import { STAGES, StageId, applyMatchResult, loadStats, stageForRating } from "../progression";

type Piece = "K" | "Q" | "R" | "B" | "N" | "P" | "k" | "q" | "r" | "b" | "n" | "p";
type Board = (Piece | "")[];
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";

function parse(fen: string): Board {
  const b: Board = [];
  for (const ch of fen.split(" ")[0]) {
    if (ch === "/") continue;
    if (/\d/.test(ch)) b.push(...Array(Number(ch)).fill(""));
    else b.push(ch as Piece);
  }
  return b;
}
const white = (p: string) => p === p.toUpperCase() && p !== "";
const val: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function rays(b: Board, i: number, asAttack = false): number[] {
  const p = b[i]; if (!p) return [];
  const mine = white(p), out: number[] = [], r = Math.floor(i / 8), c = i % 8;
  const push = (nr: number, nc: number) => {
    if (nr < 0 || nc < 0 || nr > 7 || nc > 7) return false;
    const j = nr * 8 + nc, t = b[j];
    if (!t) { out.push(j); return true; }
    if (white(t) !== mine) out.push(j);
    return false;
  };
  const slide = (dr: number, dc: number) => { for (let k = 1; k < 8; k++) if (!push(r + dr * k, c + dc * k)) break; };
  const u = p.toLowerCase();
  if (u === "p") {
    const dir = mine ? -1 : 1;
    for (const dc of [-1, 1]) {
      const nr = r + dir, nc = c + dc;
      if (nr < 0 || nc < 0 || nr > 7 || nc > 7) continue;
      const j = nr * 8 + nc;
      if (asAttack || (b[j] && white(b[j]) !== mine)) out.push(j);
    }
    if (!asAttack) {
      const one = r + dir;
      if (one >= 0 && one <= 7 && !b[one * 8 + c]) {
        out.push(one * 8 + c);
        if (r === (mine ? 6 : 1) && !b[(r + dir * 2) * 8 + c]) out.push((r + dir * 2) * 8 + c);
      }
    }
  } else if (u === "n") {
    for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) push(r + dr, c + dc);
  } else if (u === "k") {
    for (const dr of [-1, 0, 1]) for (const dc of [-1, 0, 1]) if (dr || dc) push(r + dr, c + dc);
  } else {
    const ortho = [[1,0],[-1,0],[0,1],[0,-1]], diag = [[1,1],[1,-1],[-1,1],[-1,-1]];
    for (const [dr, dc] of u === "r" ? ortho : u === "b" ? diag : [...ortho, ...diag]) slide(dr, dc);
  }
  return out;
}

function attacks(b: Board, side: "w" | "b") {
  const set = new Set<number>();
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p || (side === "w") !== white(p)) continue;
    for (const m of rays(b, i, true)) set.add(m);
  }
  return set;
}
const kingAt = (b: Board, side: "w" | "b") => b.indexOf((side === "w" ? "K" : "k") as Piece);
const inCheck = (b: Board, side: "w" | "b") => attacks(b, side === "w" ? "b" : "w").has(kingAt(b, side));

function legal(b: Board, side: "w" | "b") {
  const moves: [number, number][] = [];
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p || (side === "w") !== white(p)) continue;
    for (const j of rays(b, i)) {
      const next = b.slice();
      next[j] = p.toLowerCase() === "p" && (j < 8 || j >= 56) ? (side === "w" ? "Q" : "q") : p;
      next[i] = "";
      if (!inCheck(next, side)) moves.push([i, j]);
    }
  }
  return moves;
}

const GLYPH: Record<string, string> = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙", k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };

export function Chess() {
  const [board, setBoard] = useState<Board>(() => parse(START));
  const [sel, setSel] = useState<number | null>(null);
  const [turn, setTurn] = useState<"w" | "b">("w");
  const [lastMove, setLastMove] = useState<[number, number] | null>(null);
  const [over, setOver] = useState(false);
  const [oppStage, setOppStage] = useState<StageId>("casual");
  const [stats, setStats] = useState(() => loadStats("chess", 1200));
  const [delta, setDelta] = useState<number | null>(null);
  const [note, setNote] = useState("You play white. Tap a piece, then a square.");

  const moves = useMemo(() => (turn === "w" && !over ? legal(board, "w") : []), [board, turn, over]);
  const targets = sel == null ? [] : moves.filter((m) => m[0] === sel).map((m) => m[1]);

  function finish(res: "win" | "loss" | "draw", text: string) {
    setOver(true);
    playOutcome(res);
    const updated = applyMatchResult("chess", oppStage, res, false);
    setStats(updated.stats);
    setDelta(updated.delta);
    setNote(`${text} (${updated.delta >= 0 ? "+" : ""}${updated.delta} Elo)`);
  }

  function botMove(b: Board) {
    const ms = legal(b, "b");
    if (!ms.length) {
      finish(inCheck(b, "b") ? "win" : "draw", inCheck(b, "b") ? "Checkmate! You win." : "Stalemate.");
      setTurn("w"); return;
    }
    ms.sort((a, c) => (val[b[c[1]].toLowerCase()] || 0) - (val[b[a[1]].toLowerCase()] || 0));
    const pickIdx = oppStage === "beginner" ? Math.min(ms.length - 1, Math.floor(Math.random() * 3)) : 0;
    const [i, j] = ms[pickIdx];
    const next = b.slice();
    next[j] = b[i].toLowerCase() === "p" && j >= 56 ? "q" : b[i];
    next[i] = "";
    playPieceClack();
    setBoard(next); setLastMove([i, j]); setTurn("w");
    if (!legal(next, "w").length) finish(inCheck(next, "w") ? "loss" : "draw", inCheck(next, "w") ? "Checkmate! Black wins." : "Stalemate.");
    else setNote(inCheck(next, "w") ? "Check!" : "Your move.");
  }

  function tap(i: number) {
    if (turn !== "w" || over) return;
    if (sel != null && targets.includes(i)) {
      const next = board.slice();
      const p = board[sel];
      next[i] = p.toLowerCase() === "p" && i < 8 ? "Q" : p;
      next[sel] = "";
      playPieceClack();
      setBoard(next); setLastMove([sel, i]); setSel(null);
      if (!legal(next, "b").length) { finish(inCheck(next, "b") ? "win" : "draw", inCheck(next, "b") ? "Checkmate!" : "Stalemate."); return; }
      setTurn("b"); setNote("Black is thinking...");
      setTimeout(() => botMove(next), 600 + Math.floor(Math.random() * 600));
      return;
    }
    if (board[i] && white(board[i])) setSel(i);
    else setSel(null);
  }

  function restart() {
    setBoard(parse(START)); setSel(null); setTurn("w"); setLastMove(null); setOver(false); setDelta(null); setNote("New game.");
  }

  const myStage = stageForRating(stats.rating);

  return (
    <section className={`table-surface mx-auto mt-3 flex max-w-xl flex-col items-center gap-3 p-4 ${over ? "win-pulse" : ""}`}>
      <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs">
        <span className="rounded-full border border-gold/60 bg-black/40 px-3 py-1 text-gold">
          {myStage.name} · {stats.rating} Elo {delta != null ? `(${delta >= 0 ? "+" : ""}${delta})` : ""}
        </span>
        <select value={oppStage} onChange={(e) => setOppStage(e.target.value as StageId)} className="rounded-full border border-gold bg-black/60 px-3 py-1 text-ivory">
          {STAGES.map((s) => <option key={s.id} value={s.id}>AI: {s.name} ({s.chessLabel})</option>)}
        </select>
      </div>
      <p className="text-muted text-sm">{note}</p>
      <div className="grid grid-cols-8 overflow-hidden rounded-lg border-4 border-gold-deep shadow-2xl">
        {board.map((p, i) => {
          const dark = (Math.floor(i / 8) + (i % 8)) % 2 === 1;
          const isLast = lastMove && (lastMove[0] === i || lastMove[1] === i);
          const on = targets.includes(i) || sel === i;
          return (
            <button
              key={i}
              onClick={() => tap(i)}
              className={`flex h-11 w-11 items-center justify-center text-3xl sm:h-14 sm:w-14 ${dark ? "bg-felt" : "bg-[#f3e6cc]"} ${isLast ? "ring-2 ring-inset ring-yellow-300" : ""} ${on ? "outline outline-2 outline-gold" : ""}`}
              style={{ color: p && white(p) ? "#fbf6e9" : "#14110f", textShadow: "0 0 2px #000, 0 1px 0 #000" }}
            >
              {p ? GLYPH[p] : ""}
            </button>
          );
        })}
      </div>
      <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={restart}>
        {over ? "Start / Next Round" : "New game"}
      </button>
    </section>
  );
}
