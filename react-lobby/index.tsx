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

/**
 * Hotspot positions (% of the lobby image box).
 * Tuned to the Cozy Vintage Card Club Lobby art:
 * top row: Blackjack, In-Between, Lucky 9
 * bottom row: Unggoy, Tongits, Solitaire, Chess, Checkers
 */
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

  useEffect(() => {
    const raw = localStorage.getItem("casino-bank");
    if (raw != null) {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0) setBank(n);
    }
  }, []);
  useEffect(() => {
    localStorage.setItem("casino-bank", String(bank));
  }, [bank]);

  if (game) {
    return (
      <div className="felt-bg min-h-screen">
        <header className="game-topbar">
          <button className="back-lobby" onClick={() => setGame(null)}>
            ← Lobby
          </button>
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
        <img
          src="/lobby-bg.png"
          alt="Cozy Vintage Card Club Lobby"
          className="lobby-art-img"
          draggable={false}
        />

        {HOTSPOTS.map((h) => (
          <button
            key={h.id}
            type="button"
            className="hotspot"
            style={{
              top: h.top,
              left: h.left,
              width: h.width,
              height: h.height,
            }}
            onClick={() => setGame(h.id)}
            aria-label={GAMES.find((g) => g.id === h.id)?.name}
          />
        ))}
      </div>
    </div>
  );
}
