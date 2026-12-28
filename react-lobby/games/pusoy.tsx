import { useMemo, useState } from "react";
import { PlayingCard, RANKS, shuffle } from "./cards";

function rankVal(c: number) {
  const r = c % 13;
  return r === 0 ? 13 : r;
}

function handStrength(cards: number[]) {
  const vals = cards.map(rankVal).sort((a, b) => b - a);
  const suits = cards.map((c) => Math.floor(c / 13));
  const flush = suits.length === 5 && suits.every((s) => s === suits[0]);
  const counts = new Map<number, number>();
  for (const v of vals) counts.set(v, (counts.get(v) || 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  let cat = 1;
  if (groups[0]?.[1] === 4) cat = 7;
  else if (groups[0]?.[1] === 3 && groups[1]?.[1] === 2) cat = 6;
  else if (flush) cat = 5;
  else if (groups[0]?.[1] === 3) cat = 3;
  else if (groups[0]?.[1] === 2 && groups[1]?.[1] === 2) cat = 2.5;
  else if (groups[0]?.[1] === 2) cat = 2;
  return cat * 100 + vals[0];
}

export function Pusoy({ bank, setBank }: { bank: number; setBank: (n: number) => void }) {
  const STAKE = 25;
  const [hand, setHand] = useState<number[]>(() => shuffle().slice(0, 13));
  const [front, setFront] = useState<number[]>([]);
  const [mid, setMid] = useState<number[]>([]);
  const [back, setBack] = useState<number[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [result, setResult] = useState<string | null>(null);

  const assigned = useMemo(() => new Set([...front, ...mid, ...back]), [front, mid, back]);
  const pool = useMemo(() => hand.filter((c) => !assigned.has(c)), [hand, assigned]);

  function toggle(c: number) {
    if (result) return;
    setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
  }

  function assign(row: "front" | "mid" | "back") {
    if (result || !picked.length) return;
    const limit = row === "front" ? 3 : 5;
    const cur = row === "front" ? front : row === "mid" ? mid : back;
    const take = picked.slice(0, Math.max(0, limit - cur.length));
    if (!take.length) return;
    if (row === "front") setFront([...front, ...take]);
    if (row === "mid") setMid([...mid, ...take]);
    if (row === "back") setBack([...back, ...take]);
    setPicked((p) => p.filter((c) => !take.includes(c)));
  }

  function autoArrange() {
    const sorted = [...hand].sort((a, b) => rankVal(b) - rankVal(a));
    setBack(sorted.slice(0, 5));
    setMid(sorted.slice(5, 10));
    setFront(sorted.slice(10, 13));
    setPicked([]);
  }

  function showdown() {
    if (front.length !== 3 || mid.length !== 5 || back.length !== 5 || bank < STAKE) return;
    const bot = shuffle().slice(0, 13).sort((a, b) => rankVal(b) - rankVal(a));
    const bBack = bot.slice(0, 5), bMid = bot.slice(5, 10), bFront = bot.slice(10, 13);
    const foul = handStrength(front) > handStrength(mid) || handStrength(mid) > handStrength(back);
    if (foul) {
      setBank(Math.max(0, bank - STAKE * 3));
      setResult(`Foul arrangement (front > middle > back violated). Lost ${STAKE * 3}.`);
      return;
    }
    let pts = 0;
    pts += handStrength(front) >= handStrength(bFront) ? 1 : -1;
    pts += handStrength(mid) >= handStrength(bMid) ? 1 : -1;
    pts += handStrength(back) >= handStrength(bBack) ? 1 : -1;
    const delta = pts * STAKE;
    setBank(Math.max(0, bank + delta));
    setResult(`${pts > 0 ? "Won" : pts < 0 ? "Lost" : "Tied"} ${Math.abs(delta)} (${pts} hands vs bot).`);
  }

  function redeal() {
    setHand(shuffle().slice(0, 13));
    setFront([]);
    setMid([]);
    setBack([]);
    setPicked([]);
    setResult(null);
  }

  return (
    <section className="mx-auto flex max-w-5xl flex-col gap-3 p-4">
      <p className="text-center text-muted">{result ?? "Arrange 13 cards: Front (3) ≤ Middle (5) ≤ Back (5)."}</p>
      <div className="grid gap-2 md:grid-cols-3">
        {[
          { key: "front" as const, label: "Front (3)", cards: front },
          { key: "mid" as const, label: "Middle (5)", cards: mid },
          { key: "back" as const, label: "Back (5)", cards: back },
        ].map((row) => (
          <div key={row.key} className="rounded-xl border border-gold/40 p-2">
            <div className="mb-1 flex items-center justify-between text-xs text-gold">
              <span>{row.label}</span>
              <button className="rounded border border-gold/60 px-2 py-0.5" onClick={() => assign(row.key)} disabled={!!result || !picked.length}>Place</button>
            </div>
            <div className="flex flex-wrap gap-1">
              {row.cards.map((c) => <PlayingCard key={c} id={c} small />)}
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-1">
        {pool.map((c) => <PlayingCard key={c} id={c} small selected={picked.includes(c)} onClick={() => toggle(c)} />)}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <button className="rounded-full border border-gold px-4 py-2" onClick={autoArrange} disabled={!!result}>Auto arrange</button>
        <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={showdown} disabled={!!result || front.length !== 3 || mid.length !== 5 || back.length !== 5 || bank < STAKE}>Showdown ({STAKE}/hand)</button>
        <button className="rounded-full border border-gold px-4 py-2" onClick={redeal}>New hand</button>
      </div>
      <p className="text-center text-xs text-muted">Ranks: {RANKS.join(" ")} (Ace high).</p>
    </section>
  );
}
