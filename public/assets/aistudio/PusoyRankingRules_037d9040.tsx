import React from "react";

/**
 * Pusoy / Chinese Poker — Complete House Rules and Ranking Reference
 *
 * This file is a self-contained TSX reference component. It documents the
 * agreed ranking rules and exposes structured constants for game logic.
 *
 * Important implementation rule:
 * - A's base rank is always 13.
 * - A may be treated as 1 only while detecting A-2-3-4-5 (five-card straight)
 *   or A-2-3 (three-card Front special straight).
 * - Never mutate or replace the card's base rank.
 *
 * House-rule items that may need configuration:
 * - Suit tie-break order: Spades > Hearts > Clubs > Diamonds.
 * - Special-hand priority and some special-hand tie-break procedures.
 */

export type Suit = "spades" | "hearts" | "clubs" | "diamonds";
export type Rank =
  | "A" | "K" | "Q" | "J" | "10" | "9" | "8"
  | "7" | "6" | "5" | "4" | "3" | "2";

export type Card = {
  rank: Rank;
  suit: Suit;
};

export type Section = "back" | "middle" | "front";

export const CARD_RANK_VALUE: Record<Rank, number> = {
  A: 13,
  K: 12,
  Q: 11,
  J: 10,
  "10": 9,
  "9": 8,
  "8": 7,
  "7": 6,
  "6": 5,
  "5": 4,
  "4": 3,
  "3": 2,
  "2": 1,
};

/** Used only for optional suit-based tie-breaking. */
export const SUIT_VALUE: Record<Suit, number> = {
  spades: 4,
  hearts: 3,
  clubs: 2,
  diamonds: 1,
};

export const CARD_RANKING_HIGH_TO_LOW: Rank[] = [
  "A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2",
];

export const FIVE_CARD_STRAIGHTS_HIGH_TO_LOW: Rank[][] = [
  ["10", "J", "Q", "K", "A"],
  ["9", "10", "J", "Q", "K"],
  ["8", "9", "10", "J", "Q"],
  ["7", "8", "9", "10", "J"],
  ["6", "7", "8", "9", "10"],
  ["5", "6", "7", "8", "9"],
  ["4", "5", "6", "7", "8"],
  ["3", "4", "5", "6", "7"],
  ["2", "3", "4", "5", "6"],
  ["A", "2", "3", "4", "5"],
];

/** Front special-straight sequences. A-2-3 is the low-Ace sequence. */
export const FRONT_SPECIAL_STRAIGHTS_HIGH_TO_LOW: Rank[][] = [
  ["Q", "K", "A"],
  ["J", "Q", "K"],
  ["10", "J", "Q"],
  ["9", "10", "J"],
  ["8", "9", "10"],
  ["7", "8", "9"],
  ["6", "7", "8"],
  ["5", "6", "7"],
  ["4", "5", "6"],
  ["3", "4", "5"],
  ["2", "3", "4"],
  ["A", "2", "3"],
];

export const FIVE_CARD_HAND_RANKS = [
  "Royal Flush",
  "Straight Flush",
  "Four of a Kind",
  "Full House",
  "Flush",
  "Straight",
  "Three of a Kind",
  "Two Pair",
  "One Pair",
  "High Card",
] as const;

export const FRONT_HAND_RANKS = [
  "Three of a Kind",
  "One Pair",
  "High Card",
] as const;

export const SPECIAL_HANDS = [
  "Dragon / Complete Straight",
  "Three Straight Flushes",
  "Three Straights",
  "Three Flushes",
  "Six Pairs",
  "No Face Cards",
] as const;

export type SpecialHand = (typeof SPECIAL_HANDS)[number];

/**
 * Proposed house-rule priority, strongest to weakest.
 * This is configurable and is not a universal Pusoy standard.
 */
export const SPECIAL_HAND_PRIORITY: Record<SpecialHand, number> = {
  "Dragon / Complete Straight": 6,
  "Three Straight Flushes": 5,
  "Three Straights": 4,
  "Three Flushes": 3,
  "Six Pairs": 2,
  "No Face Cards": 1,
};

export const RULES = {
  handSize: 13,
  sections: {
    back: 5,
    middle: 5,
    front: 3,
  },
  arrangement: {
    backMustBeAtLeastAsStrongAsMiddle: true,
    middleMustBeAtLeastAsStrongAsFront: true,
    foulIsAutomaticRoundLoss: true,
    foulPlayerCannotContinueRound: true,
  },
  ace: {
    normalValue: 13,
    lowValue: 1,
    lowAllowedOnlyIn: ["A-2-3-4-5", "A-2-3"] as const,
    remainsHighForKickers: true,
    remainsHighForHighCard: true,
    remainsHighForPairsAndTrips: true,
    remainsHighForFlushComparisons: true,
    remainsHighOutsideLowStraightDetection: true,
  },
  suitTieBreak: {
    enabledByDefault: false,
    orderHighToLow: ["spades", "hearts", "clubs", "diamonds"] as Suit[],
  },
  specialHands: {
    bypassOrdinaryFoulValidation: true,
    priority: SPECIAL_HAND_PRIORITY,
    priorityIsProposedHouseRule: true,
  },
} as const;

/**
 * Returns a card's ordinary value. Always use this for comparisons,
 * including kickers. Do not use the low-Ace value here.
 */
export function getCardValue(card: Card): number {
  return CARD_RANK_VALUE[card.rank];
}

/**
 * Returns true only for the exact low-Ace straight patterns.
 * This helper does not mutate cards or change their base rank.
 */
export function isLowAceStraight(cards: Card[]): boolean {
  const ranks = cards.map((card) => card.rank).sort();
  if (cards.length === 5) {
    return ["2", "3", "4", "5", "A"].every((rank) => ranks.includes(rank as Rank));
  }
  if (cards.length === 3) {
    return ["2", "3", "A"].every((rank) => ranks.includes(rank as Rank));
  }
  return false;
}

/** A face card means J, Q, or K. Ace is not a face card for this rule. */
export function hasNoFaceCards(cards: Card[]): boolean {
  return cards.length === 13 &&
    cards.every((card) => !["J", "Q", "K"].includes(card.rank));
}

/** Validate the required 5-5-3 section sizes. */
export function hasValidSectionSizes(
  back: Card[],
  middle: Card[],
  front: Card[],
): boolean {
  return back.length === 5 && middle.length === 5 && front.length === 3;
}

/**
 * Core ranking reference:
 *
 * BACK and MIDDLE (five cards), strongest to weakest:
 * 1. Royal Flush
 * 2. Straight Flush
 * 3. Four of a Kind
 * 4. Full House
 * 5. Flush
 * 6. Straight
 * 7. Three of a Kind
 * 8. Two Pair
 * 9. One Pair
 * 10. High Card
 *
 * FRONT (three cards), strongest to weakest:
 * 1. Three of a Kind
 * 2. One Pair
 * 3. High Card
 *
 * Do not rank an ordinary Front straight or flush. Front sequences and flushes
 * are evaluated only by the relevant special-hand detector.
 */

const SectionTable = ({
  title,
  rows,
}: {
  title: string;
  rows: { rank: string; hand: string; rule: string }[];
}) => (
  <section className="rules-section">
    <h2>{title}</h2>
    <table>
      <thead>
        <tr><th>Order</th><th>Hand</th><th>Comparison / rule</th></tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.rank}>
            <td>{row.rank}</td>
            <td>{row.hand}</td>
            <td>{row.rule}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </section>
);

export default function PusoyRankingRules() {
  return (
    <main className="pusoy-rules">
      <header>
        <h1>Pusoy / Chinese Poker — Complete Ranking and Rules</h1>
        <p>
          A standard 13-card hand is arranged into Back (5 cards), Middle
          (5 cards), and Front (3 cards).
        </p>
      </header>

      <section>
        <h2>1. Individual Card Ranking</h2>
        <p>Highest to lowest: Ace, King, Queen, Jack, 10 down to 2.</p>
        <table>
          <thead>
            <tr><th>Order</th><th>Card</th><th>Normal value</th><th>Low-straight value</th></tr>
          </thead>
          <tbody>
            {CARD_RANKING_HIGH_TO_LOW.map((rank, index) => (
              <tr key={rank}>
                <td>{13 - index}</td>
                <td>{rank}</td>
                <td>{CARD_RANK_VALUE[rank]}</td>
                <td>{rank === "A" ? "1 (only in A-2-3-4-5 or A-2-3)" : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          <strong>Important:</strong> Ace is always 13 for normal comparisons,
          including kickers. It becomes 1 only to recognize A-2-3-4-5 or the
          Front special sequence A-2-3. Never change the card's stored rank.
        </p>
      </section>

      <section>
        <h2>2. Suit Ranking (Optional House Rule)</h2>
        <p>
          If suit tie-breaking is enabled: Spades (4) &gt; Hearts (3) &gt;
          Clubs (2) &gt; Diamonds (1). Suits should not break ties unless this
          option is enabled.
        </p>
      </section>

      <SectionTable
        title="3. Back and Middle — Five-Card Rankings"
        rows={[
          { rank: "1", hand: "Royal Flush", rule: "10-J-Q-K-A, all one suit. Highest straight flush." },
          { rank: "2", hand: "Straight Flush", rule: "Five consecutive ranks, all one suit. Compare the highest card; A-2-3-4-5 is lowest." },
          { rank: "3", hand: "Four of a Kind", rule: "Compare the four matching cards, then the kicker. Ace kicker is highest." },
          { rank: "4", hand: "Full House", rule: "Compare the three-of-a-kind rank, then the pair rank." },
          { rank: "5", hand: "Flush", rule: "Compare all five card ranks from highest to lowest. Ace is 13." },
          { rank: "6", hand: "Straight", rule: "Compare the highest card. A-2-3-4-5 is the lowest straight." },
          { rank: "7", hand: "Three of a Kind", rule: "Compare trip rank, then the two kickers from highest to lowest." },
          { rank: "8", hand: "Two Pair", rule: "Compare the higher pair, lower pair, then kicker." },
          { rank: "9", hand: "One Pair", rule: "Compare pair rank, then the three kickers from highest to lowest." },
          { rank: "10", hand: "High Card", rule: "Compare all five cards from highest to lowest. Ace is highest." },
        ]}
      />

      <SectionTable
        title="4. Front — Three-Card Rankings"
        rows={[
          { rank: "1", hand: "Three of a Kind", rule: "Compare the rank of the three matching cards." },
          { rank: "2", hand: "One Pair", rule: "Compare the pair rank, then the remaining kicker. Ace kicker is highest." },
          { rank: "3", hand: "High Card", rule: "Compare all three cards from highest to lowest. Ace is highest." },
        ]}
      />
      <p>
        An ordinary Front hand does not receive a Straight, Flush, Full House,
        or Four of a Kind ranking. Front A-2-3 and same-suit Front cards are
        checked only for qualifying special hands.
      </p>

      <section>
        <h2>5. Straight Sequences</h2>
        <p>Five-card straights, strongest to weakest:</p>
        <ol>
          {FIVE_CARD_STRAIGHTS_HIGH_TO_LOW.map((sequence) => (
            <li key={sequence.join("-")}>{sequence.join("-")}</li>
          ))}
        </ol>
        <p>
          The highest straight is 10-J-Q-K-A. The lowest is A-2-3-4-5.
          No wraparound sequences are allowed: Q-K-A-2-3, K-A-2-3-4, and
          J-Q-K-A-2 are invalid.
        </p>
        <p>
          For a Front special straight, A-2-3 is the lowest sequence.
          No wraparound is allowed there either.
        </p>
      </section>

      <section>
        <h2>6. Arrangement and Fouling</h2>
        <ul>
          <li>Back must contain exactly 5 cards.</li>
          <li>Middle must contain exactly 5 cards.</li>
          <li>Front must contain exactly 3 cards.</li>
          <li>Back must be stronger than or equal to Middle.</li>
          <li>Middle must be stronger than or equal to Front.</li>
          <li>If Back is weaker than Middle, or Middle is weaker than Front, the arrangement is a foul.</li>
          <li>A fouled player automatically loses the round and cannot continue playing that round.</li>
          <li>A qualifying special hand bypasses ordinary positional foul validation, subject to the special-hand rules below.</li>
          <li>All 13 cards must be used exactly once; no card may be duplicated or omitted.</li>
        </ul>
      </section>

      <section>
        <h2>7. Special Hands</h2>
        <p>
          These are treated as automatic winning hands under this ruleset.
          The proposed priority below is a house-rule configuration, not a
          universal Pusoy standard.
        </p>
        <ol>
          <li>
            <strong>Dragon / Complete Straight:</strong> The 13 cards contain
            one card of every rank from 2 through Ace, with no repeated rank.
            Suits do not matter.
          </li>
          <li>
            <strong>Three Straight Flushes:</strong> Back and Middle each form
            a five-card straight flush, and Front forms a three-card
            same-suit consecutive sequence. Suits may differ between sections.
            Front A-2-3 is valid.
          </li>
          <li>
            <strong>Three Straights:</strong> Back and Middle each form a
            five-card straight, and Front forms a three-card consecutive
            sequence. Suits do not matter. Front A-2-3 is valid.
          </li>
          <li>
            <strong>Three Flushes:</strong> Back and Middle are each five cards
            of one suit, and Front is three cards of one suit. Suits may differ
            between sections.
          </li>
          <li>
            <strong>Six Pairs:</strong> The full 13-card hand contains exactly
            six distinct pairs and one unmatched card.
          </li>
          <li>
            <strong>No Face Cards:</strong> None of the 13 cards is a Jack,
            Queen, or King. Ace is allowed and is not treated as a face card.
          </li>
        </ol>
        <p>
          Special-hand priority, strongest to weakest: Dragon, Three Straight
          Flushes, Three Straights, Three Flushes, Six Pairs, No Face Cards.
          If more than one player qualifies, compare special-hand category
          using this priority first.
        </p>
      </section>

      <section>
        <h2>8. Special-Hand Tie-Breaking</h2>
        <ul>
          <li><strong>Dragon:</strong> If both have a Dragon, tie if suits are irrelevant and both contain the same ranks.</li>
          <li><strong>Three Straight Flushes:</strong> Compare Back, then Middle, then Front straight-flush strength.</li>
          <li><strong>Three Straights:</strong> Compare Back, then Middle, then Front straight strength.</li>
          <li><strong>Three Flushes:</strong> Compare Back, then Middle, then Front flush strength, using descending card ranks within each section.</li>
          <li><strong>Six Pairs:</strong> Compare the six pair ranks from highest to lowest, then compare the unmatched card.</li>
          <li><strong>No Face Cards:</strong> Compare valid Back, Middle, and Front section strengths if the game defines a valid arrangement; otherwise treat identical qualifying hands as a tie.</li>
        </ul>
        <p>
          These special-hand tie-break procedures are proposed house rules.
          Apply suit tie-breaking only if the optional suit rule is enabled.
        </p>
      </section>

      <section>
        <h2>9. Implementation Requirements</h2>
        <ul>
          <li>Store and compare Ace with base rank value 13.</li>
          <li>Use a separate straight-detection rule for the low-Ace sequences.</li>
          <li>Never lower Ace to 1 for kickers, pairs, trips, flushes, or high-card comparisons.</li>
          <li>Evaluate Back and Middle with the full five-card ranking system.</li>
          <li>Evaluate ordinary Front hands using only trips, pair, and high card.</li>
          <li>Run special-hand detection separately from ordinary section ranking.</li>
          <li>Check whole-hand specials (Dragon, Six Pairs, No Face Cards) across all 13 cards.</li>
          <li>Check section-based specials (Three Straights, Three Flushes, Three Straight Flushes) against a 5-5-3 arrangement.</li>
          <li>Resolve special-hand category priority before ordinary hand comparisons.</li>
          <li>Validate that the 13 cards are unique and every card is assigned to exactly one section.</li>
          <li>Do not allow a fouled player to continue the round; record an automatic round loss.</li>
        </ul>
      </section>
    </main>
  );
}
