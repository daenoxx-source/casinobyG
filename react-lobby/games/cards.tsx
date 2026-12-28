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

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function PlayingCard({
  id,
  faceDown,
  selected,
  onClick,
  small,
}: {
  id?: number;
  faceDown?: boolean;
  selected?: boolean;
  onClick?: () => void;
  small?: boolean;
}) {
  const Tag = onClick ? "button" : "span";
  const w = small ? "w-[64px] h-[90px]" : "w-[88px] h-[124px]";
  if (faceDown || id == null || id < 0) {
    return (
      <Tag
        type={onClick ? "button" : undefined}
        onClick={onClick}
        aria-label="Face down card"
        className={`${w} inline-flex shrink-0 rounded-[10px] border-2 border-gold bg-[radial-gradient(circle,var(--color-gold)_0_14%,transparent_16%),repeating-linear-gradient(45deg,transparent_0_5px,#d8b76a88_5px_6px),repeating-linear-gradient(-45deg,transparent_0_5px,#d8b76a88_5px_6px),#7d1128] shadow-md`}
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
      aria-label={`${r}${s}`}
      className={`${w} relative inline-flex shrink-0 flex-col rounded-[10px] border border-gold-deep bg-[linear-gradient(160deg,#fffaf0,#f3e6cc)] p-1 text-left shadow-md ${
        selected ? "ring-4 ring-gold -translate-y-2" : ""
      } ${red ? "text-red" : "text-ink"}`}
    >
      <span className="text-sm font-bold leading-none">{r}</span>
      <span className="text-base leading-none">{s}</span>
      <span className="absolute inset-0 flex items-center justify-center text-4xl">{s}</span>
      <span className="absolute bottom-1 right-1 rotate-180 text-sm font-bold leading-none">{r}</span>
    </Tag>
  );
}

export function WaterfallShuffle({ count = 12, onDone }: { count?: number; onDone?: () => void }) {
  return (
    <div
      className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center"
      aria-hidden="true"
      onAnimationEnd={(e) => {
        if (e.currentTarget.lastElementChild === e.target) onDone?.();
      }}
    >
      <div className="relative h-40 w-72">
        {Array.from({ length: count }, (_, i) => (
          <span
            key={i}
            className="waterfall-card"
            style={{
              animationDelay: `${i * 36}ms`,
              zIndex: i,
              ["--arc" as string]: `${(i - (count - 1) / 2) * 14}px`,
              ["--rot" as string]: `${(i - (count - 1) / 2) * 3.5}deg`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
