import { useState } from "react";
import { PlayingCard, WaterfallShuffle, shuffle } from "./cards";
import { playCardSnap, playChipClink, playOutcome, playWaterfallShuffle } from "../audio";

function pip(c: number) { const r = (c % 13) + 1; return r >= 10 ? 0 : r; }
const score = (cs: number[]) => cs.reduce((a, c) => a + pip(c), 0) % 10;

export function Lucky9({ bank, setBank }: { bank: number; setBank: (n: number) => void }) {
  const [bet, setBet] = useState(20);
  const [phase, setPhase] = useState<"ready" | "play" | "done">("ready");
  const [you, setYou] = useState<number[]>([]);
  const [banker, setBanker] = useState<number[]>([]);
  const [deck, setDeck] = useState<number[]>([]);
  const [msg, setMsg] = useState("Beat the banker. Closest to 9 wins. 0 is sebo.");
  const [shuffling, setShuffling] = useState(false);

  function deal() {
    if (bank < bet) return;
    playChipClink();
    setShuffling(true);
    playWaterfallShuffle();
    setTimeout(() => setShuffling(false), 550);
    const d = shuffle();
    const p = [d.pop()!, d.pop()!];
    const b = [d.pop()!, d.pop()!];
    setBank(bank - bet);
    setDeck(d); setYou(p); setBanker(b);
    if (score(p) === 9) finish(p, b, d, bank - bet);
    else { setPhase("play"); setMsg(`You have ${score(p)}. Draw a third card or stand.`); }
  }

  function finish(p: number[], b0: number[], d0: number[], bankNow: number) {
    const d = [...d0], b = [...b0];
    while (score(b) < 5 && b.length < 3 && d.length) b.push(d.pop()!);
    const ps = score(p), bs = score(b);
    const pNat = p.length === 2 && ps === 9, bNat = b.length === 2 && bs === 9;
    let text = "Lose", next = bankNow, out: "win" | "loss" | "draw" = "loss";
    if (ps === bs && pNat === bNat) { next += bet; text = ps === 0 ? "Push (sebo)" : "Push"; out = "draw"; }
    else if ((pNat && !bNat) || (!bNat && ps > bs)) { next += bet * 2; text = pNat ? "Natural 9!" : "Win!"; out = "win"; }
    else text = ps === 0 ? "Sebo loss" : "Lose";
    playOutcome(out);
    setBanker(b); setDeck(d); setBank(next); setPhase("done");
    setMsg(`${text} You ${ps} · Banker ${bs}${bs === 0 ? " (sebo)" : ""}`);
  }

  function draw() {
    playCardSnap();
    const d = deck.length ? [...deck] : shuffle();
    const p = [...you, d.pop()!];
    setYou(p);
    finish(p, banker, d, bank);
  }

  return (
    <section className={`table-surface mx-auto mt-4 flex max-w-3xl flex-col items-center gap-4 p-6 ${phase === "done" && msg.includes("Natural 9") ? "win-pulse" : ""}`}>
      <WaterfallShuffle active={shuffling} />
      <div className="rounded-full border border-gold bg-black/40 px-4 py-1 text-gold font-bold">Bet: 🪙 {bet}</div>
      <p className="text-center text-muted">{msg}</p>
      <div className="flex flex-wrap items-center justify-center gap-6">
        <div className="flex flex-col items-center gap-2">
          <span className="text-sm uppercase tracking-wide text-gold">Banker {phase === "done" ? score(banker) : ""}</span>
          <div className="flex gap-2">
            {banker.map((c, i) => <PlayingCard key={i} id={c} faceDown={phase !== "done"} />)}
          </div>
        </div>
        <div className="flex flex-col items-center gap-2">
          <span className="text-sm uppercase tracking-wide text-gold">You {you.length ? score(you) : ""}</span>
          <div className="flex gap-2">
            {you.map((c, i) => <PlayingCard key={i} id={c} />)}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {phase !== "play" ? (
          <>
            {[10, 20, 50, 100].map((n) => (
              <button key={n} className={`rounded-full border px-4 py-2 ${bet === n ? "bg-gold text-ink" : "border-gold"}`} onClick={() => setBet(n)}>{n}</button>
            ))}
            <button className="rounded-full bg-gold px-6 py-2 font-bold text-ink" disabled={bank < bet} onClick={deal}>
              {phase === "done" ? "Start / Next Round" : "Start"}
            </button>
          </>
        ) : (
          <>
            <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={draw} disabled={you.length >= 3}>Third card</button>
            <button className="rounded-full border border-gold px-5 py-2" onClick={() => finish(you, banker, deck, bank)}>Stand</button>
          </>
        )}
      </div>
    </section>
  );
}
