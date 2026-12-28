import { useState } from "react";

/** American checkers. Dark squares only. You are red and move first. Captures are mandatory, including chains. Kings move one step and capture one step. */
type Cell = "" | "r" | "R" | "b" | "B";
const DARK = [...Array(64).keys()].filter((i) => (Math.floor(i / 8) + (i % 8)) % 2 === 1);

function start(): Cell[] {
  const b: Cell[] = Array(64).fill("");
  DARK.forEach((i) => {
    const row = Math.floor(i / 8);
    if (row < 3) b[i] = "b";
    if (row > 4) b[i] = "r";
  });
  return b;
}

function men(side: "r" | "b", p: Cell) {
  return side === "r" ? p === "r" || p === "R" : p === "b" || p === "B";
}

function steps(b: Cell[], i: number, onlyJump = false): number[][] {
  const p = b[i];
  if (!p) return [];
  const king = p === "R" || p === "B";
  const dirs = king ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] : p === "r" ? [[-1, -1], [-1, 1]] : [[1, -1], [1, 1]];
  const r = Math.floor(i / 8), c = i % 8;
  const quiet: number[][] = [];
  const jumps: number[][] = [];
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

function anyJump(b: Cell[], side: "r" | "b") {
  return b.some((p, i) => men(side, p) && steps(b, i, true).length);
}

function promote(b: Cell[], i: number) {
  if (b[i] === "r" && i < 8) b[i] = "R";
  if (b[i] === "b" && i >= 56) b[i] = "B";
}

export function Checkers() {
  const [board, setBoard] = useState<Cell[]>(start);
  const [sel, setSel] = useState<number | null>(null);
  const [turn, setTurn] = useState<"r" | "b">("r");
  const [chain, setChain] = useState<number | null>(null);
  const [note, setNote] = useState("You are red, at the bottom. Jump when you can.");

  function endIf(b: Cell[], side: "r" | "b") {
    const has = b.some((p) => men(side, p));
    const can = b.some((p, i) => men(side, p) && steps(b, i, anyJump(b, side)).length);
    if (!has || !can) setNote(side === "b" ? "You win." : "Black wins.");
  }

  function bot(b0: Cell[]) {
    const must = anyJump(b0, "b");
    const opts: { i: number; mv: number[] }[] = [];
    b0.forEach((p, i) => {
      if (!men("b", p)) return;
      for (const mv of steps(b0, i, must)) opts.push({ i, mv });
    });
    if (!opts.length) {
      setNote("You win.");
      setTurn("r");
      return;
    }
    opts.sort((a, c) => c.mv.length - a.mv.length);
    let b = b0.slice();
    let { i, mv } = opts[0];
    const apply = () => {
      const j = mv[0];
      b[j] = b[i];
      b[i] = "";
      if (mv[1] != null) b[mv[1]] = "";
      promote(b, j);
      i = j;
    };
    apply();
    while (mv.length > 1) {
      const more = steps(b, i, true);
      if (!more.length) break;
      mv = more[0];
      apply();
    }
    setBoard(b);
    setTurn("r");
    endIf(b, "r");
    if (!note.startsWith("You") && !note.startsWith("Black")) setNote("Your move.");
  }

  function tap(i: number) {
    if (turn !== "r") return;
    const must = anyJump(board, "r");
    const from = chain ?? sel;
    if (from != null && men("r", board[from])) {
      const mv = steps(board, from, must || chain != null).find((m) => m[0] === i);
      if (mv) {
        const b = board.slice();
        b[i] = b[from];
        b[from] = "";
        if (mv[1] != null) b[mv[1]] = "";
        promote(b, i);
        if (mv.length > 1 && steps(b, i, true).length && b[i] === "r" || (mv.length > 1 && steps(b, i, true).length)) {
          setBoard(b);
          setSel(i);
          setChain(i);
          setNote("Keep jumping.");
          return;
        }
        setBoard(b);
        setSel(null);
        setChain(null);
        setTurn("b");
        setNote("Black is moving.");
        setTimeout(() => bot(b), 280);
        return;
      }
    }
    if (chain != null) return;
    if (men("r", board[i]) && steps(board, i, must).length) setSel(i);
  }

  const must = anyJump(board, "r");
  const targets = sel != null ? steps(board, sel, must || chain != null).map((m) => m[0]) : [];

  return (
    <section className="mx-auto flex max-w-xl flex-col items-center gap-3 p-3">
      <p className="text-muted">{note}</p>
      <div className="grid grid-cols-8 overflow-hidden rounded-lg border-4 border-gold-deep">
        {board.map((p, i) => {
          const dark = (Math.floor(i / 8) + (i % 8)) % 2 === 1;
          return (
            <button
              key={i}
              onClick={() => dark && tap(i)}
              className={`flex h-11 w-11 items-center justify-center sm:h-14 sm:w-14 ${dark ? "bg-[#6d1430]" : "bg-[#f3e6cc]"} ${targets.includes(i) || sel === i ? "outline outline-2 outline-gold" : ""}`}
            >
              {p ? (
                <span className={`block h-8 w-8 rounded-full border-2 ${p === "r" || p === "R" ? "border-gold bg-[#c4122f]" : "border-ivory bg-[#14110f]"} ${p === "R" || p === "B" ? "ring-2 ring-gold" : ""}`} />
              ) : null}
            </button>
          );
        })}
      </div>
      <button className="rounded-full border border-gold px-4 py-2" onClick={() => { setBoard(start()); setSel(null); setChain(null); setTurn("r"); setNote("New game. Reds move up the board."); }}>New game</button>
    </section>
  );
}
