export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
export const SUITS = ["♣", "♠", "♥", "♦"] as const;

export function shuffle(n = 52) {
  const d = [...Array(n).keys()];
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

export function discardRotation(seed: number) {
  const deg = ((seed * 37) % 5) - 2; // -2deg to +2deg
  return `${deg}deg`;
}

export function WaterfallShuffle({ count = 10, active }: { count?: number; active: boolean }) {
  if (!active) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-black/15">
      <div className="relative h-[124px] w-[180px]">
        {Array.from({ length: count }).map((_, i) => (
          <div
            key={i}
            className="waterfall-card absolute left-8 top-0"
            style={{
              animationDelay: `${Math.min(i * 35, 420)}ms`,
              ["--discard-rot" as string]: `${((i % 5) - 2) * 1.2}deg`,
              zIndex: i,
            }}
          >
            <PlayingCard faceDown small />
          </div>
        ))}
      </div>
    </div>
  );
}

export function PlayingCard({
  id,
  faceDown,
  selected,
  onClick,
  small,
  highlight,
  rotation,
}: {
  id?: number;
  faceDown?: boolean;
  selected?: boolean;
  onClick?: () => void;
  small?: boolean;
  highlight?: boolean;
  rotation?: string;
}) {
  const Tag = onClick ? "button" : "span";
  const w = small ? "w-[64px] h-[90px]" : "w-[88px] h-[124px]";
  const rotStyle = rotation ? { transform: `rotate(${rotation})` } : undefined;
  if (faceDown || id == null || id < 0) {
    return (
      <Tag
        type={onClick ? "button" : undefined}
        onClick={onClick}
        style={rotStyle}
        aria-label="Face down card"
        className={`${w} card-tactile inline-flex shrink-0 rounded-[10px] border-2 border-gold bg-[radial-gradient(circle,var(--color-gold)_0_14%,transparent_16%),repeating-linear-gradient(45deg,transparent_0_5px,#d8b76a88_5px_6px),repeating-linear-gradient(-45deg,transparent_0_5px,#d8b76a88_5px_6px),#7d1128]`}
      />
    );
  }
  const r = RANKS[id % 13];
  const s = SUITS[Math.floor(id / 13) % 4];
  const red = s === "♥" || s === "♦";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      style={rotStyle}
      aria-label={`${r}${s}`}
      className={`${w} card-tactile relative inline-flex shrink-0 flex-col rounded-[10px] border border-gold-deep bg-[linear-gradient(160deg,#fffaf0,#f3e6cc)] p-1 text-left ${
        selected ? "ring-4 ring-gold -translate-y-2" : ""
      } ${highlight ? "ring-2 ring-emerald-400" : ""} ${red ? "text-red" : "text-ink"}`}
    >
      <span className="text-sm font-bold leading-none">{r}</span>
      <span className="text-base leading-none">{s}</span>
      <span className="absolute inset-0 flex items-center justify-center text-4xl">{s}</span>
      <span className="absolute bottom-1 right-1 rotate-180 text-sm font-bold leading-none">{r}</span>
    </Tag>
  );
}
