import { useState } from "react";
import { PlayingCard, RANKS, shuffle } from "./cards";

type Meld = number[];

function rank(c: number) {
  return c % 13;
}
function suit(c: number) {
  return Math.floor(c / 13);
}
function deadwood(cards: number[]) {
  return cards.reduce((a, c) => a + Math.min(rank(c) + 1, 10), 0);
}
function isMeld(cs: number[]) {
  if (cs.length < 3) return false;
  const rs = cs.map(rank).sort((a, b) => a - b);
  if (rs.every((r) => r === rs[0])) return true;
  if (!cs.every((c) => suit(c) === suit(cs[0]))) return false;
  return rs.every((r, i) => i === 0 || r === rs[i - 1] + 1);
}

type Seat = { name: string; hand: number[]; melds: Meld[]; burned?: boolean };

function deal(): { seats: Seat[]; stock: number[]; discard: number[] } {
  const d = shuffle();
  const seats: Seat[] = [
    { name: "You", hand: d.splice(0, 12), melds: [] },
    { name: "Left", hand: d.splice(0, 12), melds: [] },
    { name: "Dealer", hand: d.splice(0, 13), melds: [] },
  ];
  return { seats, stock: d, discard: [] };
}

function botAct(seats: Seat[], stock: number[], discard: number[], who: number) {
  const s = seats[who];
  if (stock.length) s.hand.push(stock.pop()!);
  else if (discard.length) s.hand.push(discard.pop()!);
  const byRank = new Map<number, number[]>();
  for (const c of s.hand) {
    const r = rank(c);
    byRank.set(r, [...(byRank.get(r) || []), c]);
  }
  for (const group of byRank.values()) {
    if (group.length >= 3) {
      s.melds.push(group);
      s.hand = s.hand.filter((c) => !group.includes(c));
    }
  }
  if (!s.hand.length) return "tongits" as const;
  const dump = [...s.hand].sort((a, b) => rank(b) - rank(a))[0];
  s.hand = s.hand.filter((c) => c !== dump);
  discard.push(dump);
  if (!s.hand.length) return "tongits" as const;
  return "ok" as const;
}

export function Tongits() {
  const [init] = useState(() => deal());
  const [seats, setSeats] = useState(init.seats);
  const [stock, setStock] = useState(init.stock);
  const [discard, setDiscard] = useState<number[]>(init.discard);
  const [picked, setPicked] = useState<number[]>([]);
  const [drew, setDrew] = useState(false);
  const [turn, setTurn] = useState(0);
  const [msg, setMsg] = useState("Draw from the stock, meld if you can, then discard. A run must be the same suit.");
  const [over, setOver] = useState(false);

  function snapshot() {
    return {
      seats: seats.map((s) => ({ ...s, hand: [...s.hand], melds: s.melds.map((m) => [...m]) })),
      stock: [...stock],
      discard: [...discard],
    };
  }

  function finish(next: ReturnType<typeof snapshot>, note: string) {
    setSeats(next.seats);
    setStock(next.stock);
    setDiscard(next.discard);
    setOver(true);
    setMsg(note);
    setPicked([]);
  }

  function runBots(start: ReturnType<typeof snapshot>) {
    const state = start;
    for (const who of [1, 2]) {
      const result = botAct(state.seats, state.stock, state.discard, who);
      if (result === "tongits") {
        finish(state, `${state.seats[who].name} calls Tongits.`);
        return;
      }
    }
    setSeats(state.seats);
    setStock(state.stock);
    setDiscard(state.discard);
    setTurn(0);
    setDrew(false);
    setPicked([]);
    setMsg("Your draw.");
  }

  function drawStock() {
    if (over || turn !== 0 || drew || !stock.length) return;
    const next = snapshot();
    next.seats[0].hand.push(next.stock.pop()!);
    setSeats(next.seats);
    setStock(next.stock);
    setDrew(true);
    setMsg("Lay a meld or discard one card.");
  }

  function toggle(c: number) {
    if (!drew || over) return;
    setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
  }

  function lay() {
    if (!drew || picked.length < 3 || !isMeld(picked)) {
      setMsg("A meld is three or more of a rank, or a suited run.");
      return;
    }
    const next = snapshot();
    next.seats[0].hand = next.seats[0].hand.filter((c) => !picked.includes(c));
    next.seats[0].melds.push(picked);
    setSeats(next.seats);
    setPicked([]);
    if (!next.seats[0].hand.length) finish(next, "Tongits. Your hand is clear.");
  }

  function dump() {
    if (!drew || picked.length !== 1) {
      setMsg("Select exactly one card to discard.");
      return;
    }
    const next = snapshot();
    const card = picked[0];
    next.seats[0].hand = next.seats[0].hand.filter((c) => c !== card);
    next.discard.push(card);
    if (!next.seats[0].hand.length) {
      finish(next, "Tongits on the discard.");
      return;
    }
    if (!next.stock.length && next.discard.length > 8) {
      const scores = next.seats.map((s) => `${s.name} ${deadwood(s.hand)}`).join(" · ");
      const winner = [...next.seats].sort((a, b) => deadwood(a.hand) - deadwood(b.hand))[0];
      finish(next, `Deck is thin. Lowest deadwood: ${winner.name}. ${scores}`);
      return;
    }
    setMsg("Opponents are playing.");
    setTurn(1);
    setTimeout(() => runBots(next), 400);
  }

  function fight() {
    if (over || !seats[0].melds.length) {
      setMsg("You need a meld down before you can fight.");
      return;
    }
    const yours = deadwood(seats[0].hand);
    const updated = seats.map((s, idx) => {
      const d = deadwood(s.hand);
      const burned = idx !== 0 && d >= yours && !s.melds.length;
      return { ...s, burned };
    });
    const eligible = updated.filter((s) => !s.burned);
    const winner = [...(eligible.length ? eligible : updated)].sort(
      (a, b) => deadwood(a.hand) - deadwood(b.hand)
    )[0];
    const notes = updated.map((s) => `${s.name} ${deadwood(s.hand)}${s.burned ? " burned" : ""}`);
    setSeats(updated);
    setOver(true);
    setMsg(`Fight. ${winner.name} wins. ${notes.join(" · ")}`);
  }

  function restart() {
    const n = deal();
    setSeats(n.seats);
    setStock(n.stock);
    setDiscard([]);
    setPicked([]);
    setDrew(false);
    setTurn(0);
    setOver(false);
    setMsg("New deal. You have 12. The dealer has 13.");
  }

  const you = seats[0];

  return (
    <section className="mx-auto flex max-w-5xl flex-col gap-3 p-3">
      <p className="text-center text-muted">{msg}</p>
      <div className="flex flex-wrap justify-center gap-6 text-sm text-gold">
        {seats.slice(1).map((s) => (
          <div key={s.name} className="text-center">
            <div>{s.name} · {s.hand.length} cards · deadwood hidden</div>
            <div className="mt-1 text-ivory">{s.melds.length} melds</div>
          </div>
        ))}
        <div>Stock {stock.length}</div>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {you.melds.map((m, i) => (
          <div key={i} className="flex gap-1 rounded-xl border border-gold/40 p-1">
            {m.map((c) => (
              <PlayingCard key={c} id={c} small />
            ))}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-1">
        {[...you.hand].sort((a, b) => rank(a) - rank(b) || suit(a) - suit(b)).map((c) => (
          <PlayingCard key={c} id={c} small selected={picked.includes(c)} onClick={() => toggle(c)} />
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <button className="rounded-full bg-gold px-4 py-2 font-bold text-ink" disabled={drew || over} onClick={drawStock}>Draw</button>
        <button className="rounded-full border border-gold px-4 py-2" disabled={!drew || over} onClick={lay}>Meld</button>
        <button className="rounded-full border border-gold px-4 py-2" disabled={!drew || over} onClick={dump}>Discard</button>
        <button className="rounded-full border border-gold px-4 py-2" disabled={over} onClick={fight}>Fight</button>
        {over && (
          <button className="rounded-full bg-gold px-4 py-2 font-bold text-ink" onClick={restart}>New deal</button>
        )}
      </div>
      <p className="text-center text-xs text-muted">Ranks {RANKS.join(" ")}. Face cards count 10 toward deadwood. Ace counts 1.</p>
    </section>
  );
}
