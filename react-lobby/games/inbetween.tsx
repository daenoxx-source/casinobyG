import { useState } from "react";
import { PlayingCard, WaterfallShuffle, shuffle } from "./cards";
import { playCardSnap, playChipClink, playOutcome, playWaterfallShuffle } from "../audio";

export function InBetween({ bank, setBank }: { bank: number; setBank: (n: number) => void }) {
  const ANTE = 20;
  const [deck, setDeck] = useState(() => shuffle());
  const [posts, setPosts] = useState<number[] | null>(null);
  const [mid, setMid] = useState<number | null>(null);
  const [pot, setPot] = useState(200);
  const [wager, setWager] = useState(20);
  const [mode, setMode] = useState<"gap" | "pair" | "consec" | null>(null);
  const [msg, setMsg] = useState("Ante is taken each round. Bet that the next card falls strictly between the posts.");
  const [phase, setPhase] = useState<"ready" | "bet" | "choice" | "done">("ready");
  const [shuffling, setShuffling] = useState(false);

  function drawFrom(d: number[]) { return d.length < 6 ? shuffle() : d; }

  function open() {
    if (bank < ANTE) return;
    setShuffling(true);
    playWaterfallShuffle();
    setTimeout(() => setShuffling(false), 550);
    const d = drawFrom([...deck]);
    const a = d.pop()!, b = d.pop()!;
    const r0 = a % 13, r1 = b % 13;
    setBank(bank - ANTE);
    setPot((p) => p + ANTE);
    setPosts([a, b]);
    setMid(null);
    setDeck(d);
    if (r0 === r1) {
      setMode("pair"); setPhase("choice");
      setMsg("Matching posts. Bet that the next card is above or below that rank.");
    } else if (Math.abs(r0 - r1) === 1) {
      const forfeit = Math.min(ANTE, bank - ANTE);
      setBank(bank - ANTE - forfeit);
      setPot((p) => p + ANTE + forfeit);
      setMode("consec"); setPhase("done");
      playOutcome("loss");
      setMsg(`Consecutive posts. You forfeit ${forfeit} more to the pot.`);
    } else {
      setMode("gap"); setPhase("bet");
      setMsg("Bet from 10 up to the pot, or pass.");
    }
  }

  function resolve(amount: number, choice?: "above" | "below") {
    if (!posts) return;
    if (amount === 0) { setPhase("done"); setMsg("Passed."); return; }
    playChipClink(); playCardSnap();
    const bet = Math.max(10, Math.min(amount, pot, bank));
    const d = drawFrom([...deck]);
    const m = d.pop()!;
    setDeck(d); setMid(m);
    const rm = m % 13, r0 = posts[0] % 13, r1 = posts[1] % 13;
    const win = mode === "pair" ? (choice === "above" ? rm > r0 : rm < r0) : rm > Math.min(r0, r1) && rm < Math.max(r0, r1);
    if (win) {
      const payout = Math.min(pot, bet * 2);
      setPot((p) => p - payout);
      setBank(bank - bet + payout);
      playOutcome("win");
      setMsg(`Inside! You take ${payout}.`);
    } else {
      const hitPost = rm === r0 || rm === r1;
      const extra = hitPost ? Math.min(bet, bank - bet) : 0;
      setBank(bank - bet - extra);
      setPot((p) => p + bet + extra);
      playOutcome("loss");
      setMsg(hitPost ? `Hit a post! Double penalty: ${bet + extra} to the pot.` : `Outside. ${bet} to the pot.`);
    }
    setPhase("done");
  }

  return (
    <section className="table-surface mx-auto mt-4 flex max-w-3xl flex-col items-center gap-4 p-6">
      <WaterfallShuffle active={shuffling} />
      <div className="rounded-full border border-gold bg-black/40 px-4 py-1 text-gold font-bold">Pot: 🪙 {pot}</div>
      <p className="text-center text-muted">{msg}</p>
      <div className="flex items-center gap-3">
        {posts ? <PlayingCard id={posts[0]} /> : null}
        {mid != null ? <PlayingCard id={mid} selected /> : posts && <PlayingCard faceDown />}
        {posts ? <PlayingCard id={posts[1]} /> : null}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {(phase === "ready" || phase === "done") && (
          <button className="rounded-full bg-gold px-6 py-2 font-bold text-ink" onClick={open} disabled={bank < ANTE}>
            {phase === "done" ? "Start / Next Round" : "Start"}
          </button>
        )}
        {phase === "bet" && (
          <>
            {[20, 50, 100].map((n) => (
              <button key={n} className={`rounded-full border px-4 py-2 ${wager === n ? "bg-gold text-ink" : "border-gold"}`} onClick={() => setWager(n)}>{n}</button>
            ))}
            <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={() => resolve(wager)}>Bet {wager}</button>
            <button className="rounded-full border border-gold px-5 py-2" onClick={() => resolve(0)}>Pass</button>
          </>
        )}
        {phase === "choice" && (
          <>
            <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={() => resolve(Math.min(50, pot, bank), "above")}>Above</button>
            <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={() => resolve(Math.min(50, pot, bank), "below")}>Below</button>
            <button className="rounded-full border border-gold px-5 py-2" onClick={() => resolve(0)}>Pass</button>
          </>
        )}
      </div>
    </section>
  );
}
