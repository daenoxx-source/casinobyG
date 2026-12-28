import { useState } from "react";
import { PlayingCard, shuffle } from "./cards";

/** Klondike. Build foundations Ace to King by suit. Tableau builds down alternating colors. Only the top card moves by tap: stock, then waste, then tableau, then onto a legal pile. */
type Pile = number[];
const red = (c: number) => Math.floor(c / 13) % 2 === 1;
const rank = (c: number) => c % 13;
const suit = (c: number) => Math.floor(c / 13);

function deal() {
  const d = shuffle();
  const tab: { cards: number[]; up: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const cards = d.splice(0, i + 1);
    tab.push({ cards, up: i });
  }
  return { stock: d, waste: [] as number[], found: [[], [], [], []] as Pile[], tab };
}

export function Solitaire() {
  const [g, setG] = useState(deal);
  const [sel, setSel] = useState<{ from: "w" | "t"; col?: number } | null>(null);
  const [moves, setMoves] = useState(0);

  function top(p: "w" | "t", col?: number) {
    if (p === "w") return g.waste.at(-1);
    const pile = g.tab[col!];
    return pile.cards.length > pile.up ? pile.cards.at(-1) : undefined;
  }

  function canOnFound(c: number, f: number[]) {
    if (!f.length) return rank(c) === 0;
    const t = f.at(-1)!;
    return suit(c) === suit(t) && rank(c) === rank(t) + 1;
  }
  function canOnTab(c: number, pile: { cards: number[]; up: number }) {
    if (!pile.cards.length) return rank(c) === 12;
    const t = pile.cards.at(-1)!;
    return pile.cards.length > pile.up && red(c) !== red(t) && rank(c) === rank(t) - 1;
  }

  function takeSelected(): number | undefined {
    if (!sel) return;
    if (sel.from === "w") return g.waste.at(-1);
    const pile = g.tab[sel.col!];
    if (pile.cards.length > pile.up) return pile.cards.at(-1);
  }

  function removeSelected(next: typeof g) {
    if (!sel) return;
    if (sel.from === "w") next.waste.pop();
    else {
      const pile = next.tab[sel.col!];
      pile.cards.pop();
      if (pile.up >= pile.cards.length) pile.up = Math.max(0, pile.cards.length - 1);
    }
  }

  function clickStock() {
    setSel(null);
    setG((prev) => {
      const stock = [...prev.stock];
      const waste = [...prev.waste];
      if (!stock.length) return { ...prev, stock: waste.reverse(), waste: [] };
      waste.push(stock.pop()!);
      return { ...prev, stock, waste };
    });
  }

  function selectWaste() {
    if (!g.waste.length) return;
    setSel({ from: "w" });
  }

  function playToFound(fi: number) {
    const c = takeSelected();
    if (c == null || !canOnFound(c, g.found[fi])) return;
    setG((prev) => {
      const next = structuredClone(prev);
      removeSelected(next);
      next.found[fi].push(c);
      return next;
    });
    setMoves((m) => m + 1);
    setSel(null);
  }

  function playToTab(ci: number) {
    const c = takeSelected();
    if (c == null) {
      const pile = g.tab[ci];
      if (pile.cards.length > pile.up) setSel({ from: "t", col: ci });
      return;
    }
    if (sel?.from === "t" && sel.col === ci) {
      setSel(null);
      return;
    }
    if (!canOnTab(c, g.tab[ci])) return;
    setG((prev) => {
      const next = structuredClone(prev);
      removeSelected(next);
      next.tab[ci].cards.push(c);
      return next;
    });
    setMoves((m) => m + 1);
    setSel(null);
  }

  const won = g.found.every((f) => f.length === 13);

  return (
    <section className="mx-auto flex max-w-5xl flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted">{won ? "The tableau is clear." : "Tap a card, then a legal pile. Stock cycles when empty."} Moves {moves}</p>
        <button className="rounded-full border border-gold px-4 py-2" onClick={() => { setG(deal()); setSel(null); setMoves(0); }}>Redeal</button>
      </div>
      <div className="flex flex-wrap gap-3">
        <button onClick={clickStock} className="rounded-[10px]">
          {g.stock.length ? <PlayingCard faceDown /> : <span className="inline-flex h-[124px] w-[88px] items-center justify-center rounded-[10px] border border-dashed border-gold text-sm text-gold">Stock</span>}
        </button>
        <button onClick={selectWaste}>{g.waste.length ? <PlayingCard id={g.waste.at(-1)} selected={sel?.from === "w"} /> : <span className="inline-flex h-[124px] w-[88px]" />}</button>
        <div className="ml-auto flex gap-2">
          {g.found.map((f, i) => (
            <button key={i} onClick={() => playToFound(i)}>
              {f.length ? <PlayingCard id={f.at(-1)} /> : <span className="inline-flex h-[124px] w-[88px] items-center justify-center rounded-[10px] border border-gold/50 text-gold">A</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {g.tab.map((pile, ci) => (
          <button key={ci} className="flex min-h-[160px] flex-col items-center" onClick={() => playToTab(ci)}>
            {pile.cards.map((c, i) => (
              <span key={i} className="-mt-16 first:mt-0">
                <PlayingCard id={i >= pile.up ? c : undefined} faceDown={i < pile.up} small selected={sel?.from === "t" && sel.col === ci && i === pile.cards.length - 1} />
              </span>
            ))}
          </button>
        ))}
      </div>
    </section>
  );
}
