import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Blackjack } from "@/games/blackjack";
import { Checkers } from "@/games/checkers";
import { Chess } from "@/games/chess";
import { InBetween } from "@/games/inbetween";
import { Lucky9 } from "@/games/lucky9";
import { Solitaire } from "@/games/solitaire";
import { Tongits } from "@/games/tongits";
import { Unggoy } from "@/games/unggoy";
import { isMuted, setMuted } from "./audio";

export const Route = createFileRoute("/")({ component: Home });

const GAMES = [
  { id: "bj", name: "Blackjack" },
  { id: "between", name: "In-Between" },
  { id: "lucky", name: "Lucky 9" },
  { id: "unggoy", name: "Unggoy-Unggoy" },
  { id: "tong", name: "Tongits" },
  { id: "sol", name: "Solitaire" },
  { id: "chess", name: "Chess" },
  { id: "check", name: "Checkers" },
] as const;

type Id = (typeof GAMES)[number]["id"];
type FeltTheme = "green" | "burgundy" | "midnight";

const HOTSPOTS: { id: Id; top: string; left: string; width: string; height: string }[] = [
  { id: "bj", top: "24%", left: "19%", width: "19%", height: "24%" },
  { id: "between", top: "24%", left: "40.5%", width: "19%", height: "24%" },
  { id: "lucky", top: "24%", left: "62%", width: "19%", height: "24%" },
  { id: "unggoy", top: "51%", left: "7%", width: "15%", height: "23%" },
  { id: "tong", top: "51%", left: "23.5%", width: "15%", height: "23%" },
  { id: "sol", top: "51%", left: "40%", width: "15%", height: "23%" },
  { id: "chess", top: "51%", left: "56.5%", width: "15%", height: "23%" },
  { id: "check", top: "51%", left: "73%", width: "15%", height: "23%" },
];

function Home() {
  const [bank, setBank] = useState(1250);
  const [game, setGame] = useState<Id | null>(null);
  const [felt, setFelt] = useState<FeltTheme>("green");
  const [muted, setMutedState] = useState(false);

  useEffect(() => {
    const raw = localStorage.getItem("casino-bank");
    if (raw != null) {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0) setBank(n);
    }
    const savedFelt = localStorage.getItem("casino-felt") as FeltTheme | null;
    if (savedFelt && ["green", "burgundy", "midnight"].includes(savedFelt)) setFelt(savedFelt);
    setMutedState(isMuted());
  }, []);

  useEffect(() => { localStorage.setItem("casino-bank", String(bank)); }, [bank]);
  useEffect(() => {
    document.documentElement.dataset.felt = felt;
    localStorage.setItem("casino-felt", felt);
  }, [felt]);

  function toggleMute() {
    const next = !muted;
    setMutedState(next);
    setMuted(next);
  }

  function claimRefill() {
    if (bank < 100) setBank(bank + 500);
  }

  if (game) {
    return (
      <div className="felt-bg min-h-screen px-2 pb-6">
        <header className="game-topbar">
          <button className="back-lobby" onClick={() => setGame(null)}>← Lobby</button>
          <select value={felt} onChange={(e) => setFelt(e.target.value as FeltTheme)} className="rounded-full border border-gold bg-black/50 px-3 py-1 text-xs text-ivory">
            <option value="green">Classic Green</option>
            <option value="burgundy">Burgundy</option>
            <option value="midnight">Midnight Blue</option>
          </select>
          <button onClick={toggleMute} className="rounded-full border border-gold px-3 py-1 text-xs text-gold">
            {muted ? "🔇 Muted" : "🔊 SFX"}
          </button>
          {bank < 100 && (
            <button onClick={claimRefill} className="rounded-full bg-gold px-3 py-1 text-xs font-bold text-ink">
              +500 Refill
            </button>
          )}
          <span className="coin-pill">
            <span className="coin-icon">🪙</span>
            {bank.toLocaleString()}
          </span>
        </header>
        <main>
          {game === "bj" && <Blackjack bank={bank} setBank={setBank} />}
          {game === "between" && <InBetween bank={bank} setBank={setBank} />}
          {game === "lucky" && <Lucky9 bank={bank} setBank={setBank} />}
          {game === "unggoy" && <Unggoy />}
          {game === "sol" && <Solitaire />}
          {game === "chess" && <Chess />}
          {game === "check" && <Checkers />}
          {game === "tong" && <Tongits />}
        </main>
      </div>
    );
  }

  return (
    <div className="lobby-root">
      <div className="lobby-art" role="img" aria-label="Cozy Vintage Card Club Lobby">
        <img src="/lobby-bg.png" alt="Cozy Vintage Card Club Lobby" className="lobby-art-img" draggable={false} />
        {HOTSPOTS.map((h) => (
          <button
            key={h.id}
            type="button"
            className="hotspot"
            style={{ top: h.top, left: h.left, width: h.width, height: h.height }}
            onClick={() => setGame(h.id)}
            aria-label={GAMES.find((g) => g.id === h.id)?.name}
          />
        ))}
      </div>
    </div>
  );
}
