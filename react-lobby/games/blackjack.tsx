import { useState } from "react";
import { PlayingCard, WaterfallShuffle, shuffle } from "./cards";
import { playCardSnap, playChipClink, playOutcome, playWaterfallShuffle } from "../audio";

function pts(c: number) { return c % 13 === 0 ? 11 : Math.min((c % 13) + 1, 10); }
function total(cs: number[]) {
  let t = 0, a = 0;
  for (const c of cs) { t += pts(c); if (c % 13 === 0) a++; }
  while (t > 21 && a--) t -= 10;
  return t;
}

export function Blackjack({ bank, setBank }: { bank: number; setBank: (n: number) => void }) {
  const [bet, setBet] = useState(50);
  const [phase, setPhase] = useState<"bet" | "play" | "done">("bet");
  const [deck, setDeck] = useState<number[]>([]);
  const [you, setYou] = useState<number[]>([]);
  const [dealer, setDealer] = useState<number[]>([]);
  const [msg, setMsg] = useState("Place a bet and press Start. Dealer stands on 17. Blackjack pays 3:2.");
  const [shuffling, setShuffling] = useState(false);

  function triggerShuffle() {
    setShuffling(true);
    playWaterfallShuffle();
    setTimeout(() => setShuffling(false), 550);
  }

  function deal() {
    if (bank < bet) return;
    playChipClink();
    triggerShuffle();
    const d = shuffle();
    const p = [d.pop()!, d.pop()!];
    const h = [d.pop()!, d.pop()!];
    setBank(bank - bet);
    setDeck(d);
    setYou(p);
    setDealer(h);
    if (total(p) === 21) settle(p, h, d, bank - bet);
    else { setPhase("play"); setMsg("Hit, stand, or double."); }
  }

  function settle(p: number[], h: number[], d: number[], bankNow: number) {
    const hh = [...h];
    if (total(p) <= 21) while (total(hh) < 17) hh.push(d.pop()!);
    const pt = total(p), dt = total(hh);
    const nat = p.length === 2 && pt === 21;
    let win = 0, text = "You lose.", outcome: "win" | "loss" | "draw" = "loss";
    if (pt > 21) text = "Bust.";
    else if (nat && !(hh.length === 2 && dt === 21)) { win = Math.floor(bet * 2.5); text = "Blackjack!"; outcome = "win"; }
    else if (dt > 21 || pt > dt) { win = bet * 2; text = "You win!"; outcome = "win"; }
    else if (pt === dt) { win = bet; text = "Push."; outcome = "draw"; }
    playOutcome(outcome);
    setDealer(hh); setDeck(d); setBank(bankNow + win); setPhase("done");
    setMsg(`${text} You ${pt} · Dealer ${dt}`);
  }

  function hit() {
    playCardSnap();
    const d = [...deck];
    const p = [...you, d.pop()!];
    setYou(p); setDeck(d);
    if (total(p) >= 21) settle(p, dealer, d, bank);
  }
  function stand() { playCardSnap(); settle(you, dealer, [...deck], bank); }
  function double() {
    if (you.length !== 2 || bank < bet) return;
    playChipClink();
    const d = [...deck];
    const p = [...you, d.pop()!];
    setBank(bank - bet); setYou(p); setDeck(d);
    settle(p, dealer, d, bank - bet);
  }

  return (
    <section className={`table-surface mx-auto mt-4 flex max-w-3xl flex-col items-center gap-4 p-6 ${phase === "done" && msg.includes("Blackjack") ? "win-pulse" : ""}`}>
      <WaterfallShuffle active={shuffling} />
      <p className="text-center text-muted">{msg}</p>
      <div className="flex flex-col items-center gap-2">
        <span className="text-sm uppercase tracking-wide text-gold">Dealer</span>
        <div className="flex gap-2">
          {dealer.map((c, i) => <PlayingCard key={i} id={c} faceDown={phase === "play" && i === 1} />)}
        </div>
      </div>
      <div className="flex flex-col items-center gap-2">
        <span className="text-sm uppercase tracking-wide text-gold">You {you.length ? total(you) : ""}</span>
        <div className="flex gap-2">
          {you.map((c, i) => <PlayingCard key={i} id={c} />)}
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {phase === "bet" || phase === "done" ? (
          <>
            {[25, 50, 100].map((n) => (
              <button key={n} className={`rounded-full border px-4 py-2 ${bet === n ? "bg-gold text-ink" : "border-gold"}`} onClick={() => setBet(n)}>
                {n}
              </button>
            ))}
            <button className="rounded-full bg-gold px-6 py-2 font-bold text-ink" onClick={deal} disabled={bank < bet}>
              {phase === "done" ? "Start / Next Round" : "Start"}
            </button>
          </>
        ) : (
          <>
            <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={hit}>Hit</button>
            <button className="rounded-full border border-gold px-5 py-2" onClick={stand}>Stand</button>
            <button className="rounded-full border border-gold px-5 py-2" onClick={double} disabled={you.length !== 2 || bank < bet}>Double</button>
          </>
        )}
      </div>
    </section>
  );
}
