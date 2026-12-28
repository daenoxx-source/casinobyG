import { useMemo, useState } from "react";

/** Standard movement, captures, and queen promotion. You play white. The bot takes the highest-value capture it can see. */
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

function attacks(b: Board, side: "w" | "b") {
  const set = new Set<number>();
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p || (side === "w") !== white(p)) continue;
    for (const m of rays(b, i, true)) set.add(m);
  }
  return set;
}

function rays(b: Board, i: number, asAttack = false): number[] {
  const p = b[i];
  if (!p) return [];
  const mine = white(p);
  const out: number[] = [];
  const r = Math.floor(i / 8), c = i % 8;
  const push = (nr: number, nc: number) => {
    if (nr < 0 || nc < 0 || nr > 7 || nc > 7) return false;
    const j = nr * 8 + nc;
    const t = b[j];
    if (!t) { out.push(j); return true; }
    if (white(t) !== mine) out.push(j);
    return false;
  };
  const slide = (dr: number, dc: number) => {
    for (let k = 1; k < 8; k++) if (!push(r + dr * k, c + dc * k)) break;
  };
  const u = p.toLowerCase();
  if (u === "p") {
    const dir = mine ? -1 : 1;
    for (const dc of [-1, 1]) {
      const nr = r + dir, nc = c + dc;
      if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
      const j = nr * 8 + nc;
      if (asAttack || (b[j] && white(b[j]) !== mine)) out.push(j);
    }
    if (!asAttack) {
      const one = r + dir;
      if (one >= 0 && one <= 7 && !b[one * 8 + c]) {
        out.push(one * 8 + c);
        const start = mine ? 6 : 1;
        if (r === start && !b[(r + dir * 2) * 8 + c]) out.push((r + dir * 2) * 8 + c);
      }
    }
  } else if (u === "n") {
    for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) push(r + dr, c + dc);
  } else if (u === "k") {
    for (const dr of [-1, 0, 1]) for (const dc of [-1, 0, 1]) if (dr || dc) push(r + dr, c + dc);
  } else {
    const ortho = [[1,0],[-1,0],[0,1],[0,-1]];
    const diag = [[1,1],[1,-1],[-1,1],[-1,-1]];
    for (const [dr, dc] of u === "r" ? ortho : u === "b" ? diag : [...ortho, ...diag]) slide(dr, dc);
  }
  return out;
}

function kingAt(b: Board, side: "w" | "b") {
  const k = side === "w" ? "K" : "k";
  return b.indexOf(k as Piece);
}

function inCheck(b: Board, side: "w" | "b") {
  return attacks(b, side === "w" ? "b" : "w").has(kingAt(b, side));
}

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
  const [note, setNote] = useState("You play white. Tap a piece, then a square.");

  const moves = useMemo(() => (turn === "w" ? legal(board, "w") : []), [board, turn]);
  const targets = sel == null ? [] : moves.filter((m) => m[0] === sel).map((m) => m[1]);

  function botMove(b: Board) {
    const ms = legal(b, "b");
    if (!ms.length) {
      setNote(inCheck(b, "b") ? "Checkmate. You win." : "Stalemate.");
      setTurn("w");
      return;
    }
    ms.sort((a, c) => (val[b[c[1]].toLowerCase()] || 0) - (val[b[a[1]].toLowerCase()] || 0));
    const [i, j] = ms[0];
    const next = b.slice();
    next[j] = b[i].toLowerCase() === "p" && j >= 56 ? "q" : b[i];
    next[i] = "";
    setBoard(next);
    setTurn("w");
    if (!legal(next, "w").length) setNote(inCheck(next, "w") ? "Checkmate. Black wins." : "Stalemate.");
    else setNote(inCheck(next, "w") ? "Check." : "Your move.");
  }

  function tap(i: number) {
    if (turn !== "w") return;
    if (sel != null && targets.includes(i)) {
      const next = board.slice();
      const p = board[sel];
      next[i] = p.toLowerCase() === "p" && i < 8 ? "Q" : p;
      next[sel] = "";
      setBoard(next);
      setSel(null);
      if (!legal(next, "b").length) {
        setNote(inCheck(next, "b") ? "Checkmate." : "Stalemate.");
        return;
      }
      setTurn("b");
      setNote("Black is thinking.");
      setTimeout(() => botMove(next), 280);
      return;
    }
    if (board[i] && white(board[i])) setSel(i);
    else setSel(null);
  }

  return (
    <section className="mx-auto flex max-w-xl flex-col items-center gap-3 p-3">
      <p className="text-muted">{note}</p>
      <div className="grid grid-cols-8 overflow-hidden rounded-lg border-4 border-gold-deep">
        {board.map((p, i) => {
          const dark = (Math.floor(i / 8) + (i % 8)) % 2 === 1;
          const on = targets.includes(i) || sel === i;
          return (
            <button
              key={i}
              onClick={() => tap(i)}
              className={`flex h-11 w-11 items-center justify-center text-3xl sm:h-14 sm:w-14 ${dark ? "bg-felt" : "bg-[#f3e6cc]"} ${on ? "outline outline-2 outline-gold" : ""}`}
              style={{ color: p && white(p) ? "#fbf6e9" : "#14110f", textShadow: "0 0 2px #000, 0 1px 0 #000" }}
            >
              {p ? GLYPH[p] : ""}
            </button>
          );
        })}
      </div>
      <button className="rounded-full border border-gold px-4 py-2" onClick={() => { setBoard(parse(START)); setSel(null); setTurn("w"); setNote("New game."); }}>New game</button>
    </section>
  );
}
