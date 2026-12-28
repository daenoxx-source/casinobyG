import { useMemo, useState } from "react";
import { PlayingCard, shuffle } from "./cards";

/** Unggoy-Unggoy: Old Maid. One card is removed so a single rank is odd. Draw from the neighbor, discard pairs. Last card left is the Unggoy. */
type Seat = { name: string; hand: number[]; discards: number[][] };

function strip(cards: number[]) {
  const map = new Map<number, number>();
  const pairs: number[][] = [];
  const rest: number[] = [];
  for (const c of cards) {
    const r = c % 13;
    if (map.has(r)) {
      pairs.push([map.get(r)!, c]);
      map.delete(r);
    } else map.set(r, c);
  }
  rest.push(...map.values());
  return { pairs, hand: rest };
}

function fresh(): Seat[] {
  const deck = shuffle().slice(0, 51);
  const seats: Seat[] = [
    { name: "You", hand: [], discards: [] },
    { name: "Bot L", hand: [], discards: [] },
    { name: "Bot R", hand: [], discards: [] },
  ];
  deck.forEach((c, i) => seats[i % 3].hand.push(c));
  for (const s of seats) {
    const { pairs, hand } = strip(s.hand);
    s.discards = pairs;
    s.hand = hand.sort(() => Math.random() - 0.5);
  }
  return seats;
}

export function Unggoy() {
  const [seats, setSeats] = useState<Seat[]>(() => fresh());
  const [turn, setTurn] = useState(0);
  const [msg, setMsg] = useState("Draw one hidden card from the neighbor on your right, then drop any pair.");
  const [over, setOver] = useState(false);

  const alive = useMemo(() => seats.map((s, i) => (s.hand.length ? i : -1)).filter((i) => i >= 0), [seats]);

  function after(nextSeats: Seat[], who: number, note: string) {
    const live = nextSeats.map((s, i) => (s.hand.length ? i : -1)).filter((i) => i >= 0);
    if (live.length <= 1) {
      setOver(true);
      setMsg(live.length === 1 ? `${nextSeats[live[0]].name} is the Unggoy.` : "Round complete.");
      setSeats(nextSeats);
      return;
    }
    let t = who;
    for (let k = 0; k < 3; k++) {
      t = (t + 1) % 3;
      if (nextSeats[t].hand.length) break;
    }
    setSeats(nextSeats);
    setTurn(t);
    setMsg(note);
    if (t !== 0) setTimeout(() => bot(nextSeats, t), 500);
  }

  function draw(from: Seat[], who: number, pick: number) {
    const target = (who + 1) % 3;
    const copy = from.map((s) => ({ ...s, hand: [...s.hand], discards: [...s.discards] }));
    if (!copy[target].hand.length) return;
    const idx = Math.min(pick, copy[target].hand.length - 1);
    const [card] = copy[target].hand.splice(idx, 1);
    copy[who].hand.push(card);
    const { pairs, hand } = strip(copy[who].hand);
    copy[who].discards = [...copy[who].discards, ...pairs];
    copy[who].hand = hand;
    after(copy, who, `${copy[who].name} drew from ${copy[target].name}${pairs.length ? " and matched a pair" : ""}.`);
  }

  function bot(from: Seat[], who: number) {
    const targetLen = from[(who + 1) % 3].hand.length;
    if (!targetLen) return;
    draw(from, who, Math.floor(Math.random() * targetLen));
  }

  return (
    <section className="mx-auto flex max-w-4xl flex-col gap-4 p-4">
      <p className="text-center text-muted">{msg}</p>
      <div className="grid gap-4 md:grid-cols-3">
        {seats.map((s, i) => (
          <div key={s.name} className={`rounded-2xl border p-3 ${turn === i && !over ? "border-gold" : "border-gold/30"}`}>
            <div className="mb-2 flex justify-between text-gold">
              <span>{s.name}</span>
              <span>{s.hand.length} left · {s.discards.length} pairs</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {i === 0
                ? s.hand.map((c, k) => <PlayingCard key={k} id={c} small />)
                : s.hand.map((_, k) => (
                    <PlayingCard
                      key={k}
                      faceDown
                      small
                      onClick={!over && turn === 0 && i === 1 ? () => draw(seats, 0, k) : undefined}
                    />
                  ))}
            </div>
          </div>
        ))}
      </div>
      <p className="text-center text-sm text-muted">Tap a face-down card in Bot L when it is your turn. That seat is the neighbor you draw from.</p>
      {over && (
        <button className="mx-auto rounded-full bg-gold px-5 py-2 font-bold text-ink" onClick={() => { setSeats(fresh()); setTurn(0); setOver(false); setMsg("New deal. One rank is short a mate."); }}>
          New deal
        </button>
      )}
      {alive.length === 0 ? null : null}
    </section>
  );
}
