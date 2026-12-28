import { useState } from "react";
import { PlayingCard, shuffle } from "./cards";

export function InBetween({ bank, setBank }: { bank: number; setBank: (n: number) => void }) {
  const ANTE = 20;
  const [deck, setDeck] = useState(() => shuffle());
  const [posts, setPosts] = useState<number[] | null>(null);
  const [mid, setMid] = useState<number | null>(null);
  const [pot, setPot] = useState(200);
  const [wager, setWager] = useState(20);
  const [mode, setMode] = useState<"gap" | "pair" | "consec" | null>(null);
  const [msg, setMsg] = useState("Ante is taken from the pot each hand. Bet that the next card falls strictly between the posts.");
  const [phase, setPhase] = useState<"ready" | "bet" | "choice" | "done">("ready");

  function drawFrom(d: number[]) {
    if (d.length < 6) return shuffle();
    return d;
  }

  function open() {
    if (bank < ANTE) return;
    const d = drawFrom([...deck]);
    const a = d.pop()!, b = d.pop()!;
    const r0 = a % 13, r1 = b % 13;
    const afterAnte = bank - ANTE;
    setBank(afterAnte);
    setPot((p) => p + ANTE);
    setPosts([a, b]);
    setMid(null);
    setDeck(d);
    if (r0 === r1) {
      setMode("pair");
      setPhase("choice");
      setMsg("Matching posts. Bet that the next card is above or below that rank.");
    } else if (Math.abs(r0 - r1) === 1) {
      const forfeit = Math.min(ANTE, afterAnte);
      setBank(afterAnte - forfeit);
      setPot((p) => p + forfeit);
      setMode("consec");
      setPhase("done");
      setMsg(`Consecutive posts. You forfeit ${forfeit} more to the pot.`);
    } else {
      setMode("gap");
      setPhase("bet");
      setMsg("Bet from 10 up to the pot, or pass.");
    }
  }

  function resolve(amount: number, choice?: "above" | "below") {
    if (!posts) return;
    if (amount === 0) {
      setPhase("done");
      setMsg("Passed.");
      return;
    }
    const maxBet = Math.min(pot, bank);
    if (maxBet <= 0) {
      setPhase("done");
      setMsg("No chips left to bet.");
      return;
    }
    const bet = maxBet >= 10 ? Math.max(10, Math.min(amount, maxBet)) : maxBet;
    const d = drawFrom([...deck]);
    const m = d.pop()!;
    setDeck(d);
    setMid(m);
    const rm = m % 13, r0 = posts[0] % 13, r1 = posts[1] % 13;
    let win = false;
    if (mode === "pair") win = choice === "above" ? rm > r0 : rm < r0;
    else {
      const lo = Math.min(r0, r1), hi = Math.max(r0, r1);
      win = rm > lo && rm < hi;
    }
    if (win) {
      const payout = Math.min(pot, bet * 2);
      setPot((p) => Math.max(0, p - payout));
      setBank(Math.max(0, bank - bet + payout));
      setMsg(`Inside. You take ${payout}.`);
    } else {
      const hitPost = rm === r0 || rm === r1;
      const afterBet = bank - bet;
      const extra = hitPost ? Math.min(bet, afterBet) : 0;
      setBank(Math.max(0, afterBet - extra));
      setPot((p) => p + bet + extra);
      setMsg(hitPost ? `Hit a post. Double penalty: ${bet + extra} to the pot.` : `Outside. ${bet} to the pot.`);
    }
    setPhase("done");
  }

  const maxWager = Math.max(0, Math.min(pot, bank));

  return (
    <section className="mx-auto flex max-w-3xl flex-col items-center gap-4 p-4">
      <p className="text-center text-muted">Pot {pot}. Ace is low. {msg}</p>
      <div className="flex items-center gap-3">
        {posts?.map((c, i) => <PlayingCard key={i} id={c} />)}
        {mid != null ? <PlayingCard id={mid} selected /> : posts && <PlayingCard faceDown />}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {phase === "ready" || phase === "done" ? (
          <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={open} disabled={bank < ANTE}>Deal posts</button>
        ) : null}
        {phase === "bet" && (
          <>
            {[20, 50, 100].map((n) => (
              <button
                key={n}
                className={`rounded-full border px-4 py-2 ${wager === Math.min(n, maxWager) ? "bg-gold text-ink" : "border-gold"}`}
                onClick={() => setWager(Math.min(n, maxWager))}
                disabled={maxWager <= 0}
              >
                {n}
              </button>
            ))}
            <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={() => resolve(wager)} disabled={maxWager <= 0}>Bet {Math.min(wager, maxWager)}</button>
            <button className="rounded-full border border-gold px-5 py-2" onClick={() => resolve(0)}>Pass</button>
          </>
        )}
        {phase === "choice" && (
          <>
            <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={() => resolve(Math.min(50, maxWager), "above")} disabled={maxWager <= 0}>Above</button>
            <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={() => resolve(Math.min(50, maxWager), "below")} disabled={maxWager <= 0}>Below</button>
            <button className="rounded-full border border-gold px-5 py-2" onClick={() => resolve(0)}>Pass</button>
          </>
        )}
      </div>
    </section>
  );
}
