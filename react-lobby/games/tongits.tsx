import { useEffect, useState } from "react";
import { PlayingCard, RANKS, WaterfallShuffle, discardRotation, shuffle } from "./cards";
import { playCardSnap, playOutcome, playTimerTick, playWaterfallShuffle } from "../audio";

type Meld = number[];
const rank = (c: number) => c % 13;
const suit = (c: number) => Math.floor(c / 13);
const deadwood = (cards: number[]) => cards.reduce((a, c) => a + Math.min(rank(c) + 1, 10), 0);

function isMeld(cs: number[]) {
  if (cs.length < 3) return false;
  const rs = cs.map(rank).sort((a, b) => a - b);
  if (rs.every((r) => r === rs[0])) return true;
  if (!cs.every((c) => suit(c) === suit(cs[0]))) return false;
  return rs.every((r, i) => i === 0 || r === rs[i - 1] + 1);
}

type Seat = { name: string; hand: number[]; melds: Meld[] };

function deal(): { seats: Seat[]; stock: number[]; discard: number[] } {
  const d = shuffle();
  const seats: Seat[] = [
    { name: "You", hand: d.splice(0, 12), melds: [] },
    { name: "Player 2", hand: d.splice(0, 12), melds: [] },
    { name: "Player 3", hand: d.splice(0, 13), melds: [] },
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
  return !s.hand.length ? ("tongits" as const) : ("ok" as const);
}

export function Tongits() {
  const [fresh] = useState(deal);
  const [seats, setSeats] = useState(fresh.seats);
  const [stock, setStock] = useState(fresh.stock);
  const [discard, setDiscard] = useState<number[]>(fresh.discard);
  const [picked, setPicked] = useState<number[]>([]);
  const [drew, setDrew] = useState(false);
  const [turn, setTurn] = useState(0);
  const [turnSec, setTurnSec] = useState<15 | 30 | 60>(30);
  const [timeLeft, setTimeLeft] = useState(30);
  const [msg, setMsg] = useState("Draw from the stock, meld sets/runs of 3+, then discard.");
  const [over, setOver] = useState(false);
  const [shuffling, setShuffling] = useState(false);

  function snapshot() {
    return {
      seats: seats.map((s) => ({ ...s, hand: [...s.hand], melds: s.melds.map((m) => [...m]) })),
      stock: [...stock],
      discard: [...discard],
    };
  }

  function finish(next: ReturnType<typeof snapshot>, note: string, win = false) {
    setSeats(next.seats); setStock(next.stock); setDiscard(next.discard);
    setOver(true); setMsg(note); setPicked([]);
    playOutcome(win ? "win" : "loss");
  }

  function runBots(start: ReturnType<typeof snapshot>) {
    const state = start;
    for (const who of [1, 2]) {
      const result = botAct(state.seats, state.stock, state.discard, who);
      if (result === "tongits") {
        finish(state, `${state.seats[who].name} calls Tongits!`);
        return;
      }
    }
    setSeats(state.seats); setStock(state.stock); setDiscard(state.discard);
    setTurn(0); setDrew(false); setPicked([]); setTimeLeft(turnSec);
    setMsg("Your draw.");
  }

  // Turn countdown timer with random auto-discard on timeout
  useEffect(() => {
    if (over || turn !== 0) return;
    if (timeLeft <= 5 && timeLeft > 0) playTimerTick();
    if (timeLeft <= 0) {
      const next = snapshot();
      if (!drew && next.stock.length) next.seats[0].hand.push(next.stock.pop()!);
      if (next.seats[0].hand.length) {
        const ri = Math.floor(Math.random() * next.seats[0].hand.length);
        const [card] = next.seats[0].hand.splice(ri, 1);
        next.discard.push(card);
      }
      setPicked([]);
      setMsg("Time out! Random card discarded.");
      setTurn(1);
      setTimeLeft(turnSec);
      setTimeout(() => runBots(next), 700);
      return;
    }
    const id = setTimeout(() => setTimeLeft((t) => t - 1), 1000);
    return () => clearTimeout(id);
  }, [over, turn, timeLeft, drew, turnSec]);

  function drawStock() {
    if (over || turn !== 0 || drew || !stock.length) return;
    playCardSnap();
    const next = snapshot();
    next.seats[0].hand.push(next.stock.pop()!);
    setSeats(next.seats); setStock(next.stock); setDrew(true);
    setMsg("Lay a meld or discard one card.");
  }

  function toggle(c: number) {
    if (!drew || over) return;
    playCardSnap();
    setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
  }

  function lay() {
    if (!drew || picked.length < 3 || !isMeld(picked)) {
      setMsg("A meld is 3+ of a rank or a suited run.");
      return;
    }
    playCardSnap();
    const next = snapshot();
    next.seats[0].hand = next.seats[0].hand.filter((c) => !picked.includes(c));
    next.seats[0].melds.push(picked);
    setSeats(next.seats); setPicked([]);
    if (!next.seats[0].hand.length) finish(next, "Tongits! Your hand is clear.", true);
  }

  function dump() {
    if (!drew || picked.length !== 1) { setMsg("Select exactly one card to discard."); return; }
    playCardSnap();
    const next = snapshot();
    const card = picked[0];
    next.seats[0].hand = next.seats[0].hand.filter((c) => c !== card);
    next.discard.push(card);
    if (!next.seats[0].hand.length) { finish(next, "Tongits on the discard!", true); return; }
    if (!next.stock.length && next.discard.length > 8) {
      const winner = [...next.seats].sort((a, b) => deadwood(a.hand) - deadwood(b.hand))[0];
      finish(next, `Deck empty. Lowest deadwood: ${winner.name}.`, winner.name === "You");
      return;
    }
    setMsg("Opponents are thinking...");
    setTurn(1); setTimeLeft(turnSec);
    setTimeout(() => runBots(next), 650 + Math.floor(Math.random() * 800));
  }

  function fight() {
    if (over || !seats[0].melds.length) { setMsg("You need a meld down before you can fight."); return; }
    const winner = [...seats].sort((a, b) => deadwood(a.hand) - deadwood(b.hand))[0];
    setOver(true);
    playOutcome(winner.name === "You" ? "win" : "loss");
    setMsg(`Fight! ${winner.name} has the lowest deadwood (${deadwood(winner.hand)}).`);
  }

  function restart() {
    const n = deal();
    setSeats(n.seats); setStock(n.stock); setDiscard([]); setPicked([]);
    setDrew(false); setTurn(0); setOver(false); setTimeLeft(turnSec);
    setShuffling(true); playWaterfallShuffle();
    setTimeout(() => setShuffling(false), 550);
    setMsg("New deal. You have 12, Player 3 has 13.");
  }

  const you = seats[0], p2 = seats[1], p3 = seats[2];

  return (
    <section className={`table-surface mx-auto mt-3 flex max-w-6xl flex-col gap-3 p-4 ${over && msg.includes("Tongits!") ? "win-pulse" : ""}`}>
      <WaterfallShuffle active={shuffling} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted">{msg}</p>
        <div className="flex items-center gap-2">
          <span className="text-gold font-bold">Timer:</span>
          {([15, 30, 60] as const).map((s) => (
            <button key={s} className={`rounded-full border px-3 py-1 text-xs ${turnSec === s ? "bg-gold text-ink font-bold" : "border-gold"}`} onClick={() => { setTurnSec(s); setTimeLeft(s); }}>{s}s</button>
          ))}
          {!over && turn === 0 && (
            <span className={`rounded-full px-3 py-1 font-bold ${timeLeft <= 5 ? "bg-red text-white" : "bg-black/40 text-gold"}`}>{timeLeft}s</span>
          )}
        </div>
      </div>

      {/* 3-column table layout: P2 far left-middle, center piles + inner meld lanes, P3 far right-middle */}
      <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-[200px_1fr_200px]">
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-gold/50 bg-black/25 p-3">
          <span className="font-bold text-gold">{p2.name}</span>
          <span className="text-xs text-muted">{p2.hand.length} cards</span>
          <div className="flex flex-wrap justify-center gap-1">
            {p2.melds.map((m, i) => (
              <div key={i} className="flex -space-x-4 rounded border border-gold/40 p-1">
                {m.map((c) => <PlayingCard key={c} id={c} small />)}
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col items-center justify-center gap-3 py-4">
          <div className="flex items-center gap-6">
            <div className="flex flex-col items-center gap-1">
              <PlayingCard faceDown onClick={drawStock} />
              <span className="text-xs text-gold">Stock ({stock.length})</span>
            </div>
            <div className="flex flex-col items-center gap-1">
              {discard.length ? (
                <PlayingCard id={discard.at(-1)} rotation={discardRotation(discard.at(-1)!)} />
              ) : (
                <span className="inline-flex h-[124px] w-[88px] items-center justify-center rounded-[10px] border border-dashed border-gold/50 text-xs text-muted">Discard</span>
              )}
              <span className="text-xs text-gold">Discard</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 rounded-2xl border border-gold/50 bg-black/25 p-3">
          <span className="font-bold text-gold">{p3.name}</span>
          <span className="text-xs text-muted">{p3.hand.length} cards</span>
          <div className="flex flex-wrap justify-center gap-1">
            {p3.melds.map((m, i) => (
              <div key={i} className="flex -space-x-4 rounded border border-gold/40 p-1">
                {m.map((c) => <PlayingCard key={c} id={c} small />)}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Your melds */}
      {you.melds.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {you.melds.map((m, i) => (
            <div key={i} className="flex gap-1 rounded-xl border border-gold/40 bg-black/20 p-1">
              {m.map((c) => <PlayingCard key={c} id={c} small />)}
            </div>
          ))}
        </div>
      )}

      {/* Your hand */}
      <div className="flex flex-wrap justify-center gap-1">
        {[...you.hand].sort((a, b) => rank(a) - rank(b) || suit(a) - suit(b)).map((c) => (
          <PlayingCard key={c} id={c} small selected={picked.includes(c)} onClick={() => toggle(c)} />
        ))}
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        {over ? (
          <button className="rounded-full bg-gold px-6 py-2 font-bold text-ink" onClick={restart}>Start / Next Round</button>
        ) : (
          <>
            <button className="rounded-full bg-gold px-4 py-2 font-bold text-ink" disabled={drew} onClick={drawStock}>Draw</button>
            <button className="rounded-full border border-gold px-4 py-2" disabled={!drew} onClick={lay}>Meld</button>
            <button className="rounded-full border border-gold px-4 py-2" disabled={!drew} onClick={dump}>Discard</button>
            <button className="rounded-full border border-gold px-4 py-2" onClick={fight}>Fight</button>
          </>
        )}
      </div>
      <p className="text-center text-xs text-muted">Ranks {RANKS.join(" ")}. Face cards count 10 toward deadwood. Ace counts 1.</p>
    </section>
  );
}
