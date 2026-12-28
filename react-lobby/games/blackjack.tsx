import { useState } from "react";
import { PlayingCard, shuffle } from "./cards";

function pts(c: number) {
  return c % 13 === 0 ? 11 : Math.min((c % 13) + 1, 10);
}
function total(cs: number[]) {
  let t = 0, a = 0;
  for (const c of cs) {
    t += pts(c);
    if (c % 13 === 0) a++;
  }
  while (t > 21 && a--) t -= 10;
  return t;
}

export function Blackjack({ bank, setBank }: { bank: number; setBank: (n: number) => void }) {
  const [bet, setBet] = useState(50);
  const [phase, setPhase] = useState<"bet" | "play" | "done">("bet");
  const [deck, setDeck] = useState<number[]>([]);
  const [you, setYou] = useState<number[]>([]);
  const [dealer, setDealer] = useState<number[]>([]);
  const [msg, setMsg] = useState("Place a bet. Dealer stands on 17. Blackjack pays 3:2.");

  function deal() {
    if (bank < bet) return;
    const d = shuffle();
    const p = [d.pop()!, d.pop()!];
    const h = [d.pop()!, d.pop()!];
    const afterAnte = bank - bet;
    setBank(afterAnte);
    setDeck(d);
    setYou(p);
    setDealer(h);
    if (total(p) === 21) settle(p, h, d, afterAnte);
    else {
      setPhase("play");
      setMsg("Hit, stand, or double.");
    }
  }

  function settle(p: number[], h: number[], d: number[], bankNow: number) {
    const hh = [...h];
    const shoe = [...d];
    if (total(p) <= 21) {
      while (total(hh) < 17) {
        if (!shoe.length) shoe.push(...shuffle());
        hh.push(shoe.pop()!);
      }
    }
    const pt = total(p), dt = total(hh);
    const nat = p.length === 2 && pt === 21;
    let win = 0;
    let text = "You lose.";
    if (pt > 21) text = "Bust.";
    else if (nat && !(hh.length === 2 && dt === 21)) {
      win = Math.floor(bet * 2.5);
      text = "Blackjack.";
    } else if (dt > 21 || pt > dt) {
      win = bet * 2;
      text = "You win.";
    } else if (pt === dt) {
      win = bet;
      text = "Push.";
    }
    setDealer(hh);
    setDeck(shoe);
    setBank(Math.max(0, bankNow + win));
    setPhase("done");
    setMsg(`${text} You ${pt} · Dealer ${dt}`);
  }

  function hit() {
    const d = [...deck];
    if (!d.length) d.push(...shuffle());
    const p = [...you, d.pop()!];
    setYou(p);
    setDeck(d);
    if (total(p) >= 21) settle(p, dealer, d, bank);
  }
  function stand() {
    settle(you, dealer, [...deck], bank);
  }
  function double() {
    if (you.length !== 2 || bank < bet) return;
    const d = [...deck];
    if (!d.length) d.push(...shuffle());
    const p = [...you, d.pop()!];
    const afterDouble = bank - bet;
    setBank(afterDouble);
    setYou(p);
    setDeck(d);
    settle(p, dealer, d, afterDouble);
  }

  return (
    <section className="mx-auto flex max-w-3xl flex-col items-center gap-4 p-4">
      <p className="text-center text-muted">{msg}</p>
      <div className="flex flex-col items-center gap-2">
        <span className="text-sm uppercase tracking-wide text-gold">Dealer</span>
        <div className="flex gap-2">
          {dealer.map((c, i) => (
            <PlayingCard key={i} id={c} faceDown={phase === "play" && i === 1} />
          ))}
        </div>
      </div>
      <div className="flex flex-col items-center gap-2">
        <span className="text-sm uppercase tracking-wide text-gold">You {you.length ? total(you) : ""}</span>
        <div className="flex gap-2">
          {you.map((c, i) => (
            <PlayingCard key={i} id={c} />
          ))}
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
            <button className="rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={deal} disabled={bank < bet}>
              Deal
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
