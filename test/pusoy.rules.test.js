const test = require('node:test');
const assert = require('node:assert/strict');
const { rules } = require('../pusoy');

// Helper matching card encoding in public/index.html:
// R = ['3','4','5','6','7','8','9','10','J','Q','K','A','2'], S = ['c','s','h','d']
const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const SUITS = ['c', 's', 'h', 'd'];
const C = s => {
  const suit = s.slice(-1);
  const rank = s.slice(0, -1);
  const ri = RANKS.indexOf(rank);
  const si = SUITS.indexOf(suit);
  assert.ok(ri >= 0 && si >= 0, `Invalid card: ${s}`);
  return (ri << 2) | si;
};
const hand = str => str.trim().split(/\s+/).map(C);

test('Ace base rank is always 13 and 2 is 1', () => {
  assert.equal(rules.cardVal(C('As')), 13);
  assert.equal(rules.cardVal(C('Ks')), 12);
  assert.equal(rules.cardVal(C('2s')), 1);
  assert.equal(rules.isFaceCard(C('As')), false);
  assert.equal(rules.isFaceCard(C('Ks')), true);
  assert.equal(rules.isFaceCard(C('Qs')), true);
  assert.equal(rules.isFaceCard(C('Js')), true);
  assert.equal(rules.isFaceCard(C('10s')), false);
});

test('Low-Ace allowed ONLY in A-2-3-4-5 and A-2-3; no wraparounds', () => {
  assert.equal(rules.isLowAceStraight(hand('Ac 2d 3h 4s 5c')), true);
  assert.equal(rules.isLowAceStraight(hand('Ac 2d 3h')), true);
  assert.equal(rules.isStraight(hand('Ac 2d 3h 4s 5c')), true);
  assert.equal(rules.isStraight(hand('Ac 2d 3h')), true);
  assert.equal(rules.isStraight(hand('Qc Kd Ah')), true);
  // Wraparounds invalid
  assert.equal(rules.isStraight(hand('Qd Kh As 2c 3d')), false);
  assert.equal(rules.isStraight(hand('Kh As 2c 3d 4h')), false);
  assert.equal(rules.isStraight(hand('Jh Qd Kh As 2c')), false);
  // Straight ordering: 10-J-Q-K-A > 2-3-4-5-6 > A-2-3-4-5
  assert.ok(rules.straightHigh(hand('10c Jd Qh Ks Ac')) > rules.straightHigh(hand('2c 3d 4h 5s 6c')));
  assert.ok(rules.straightHigh(hand('2c 3d 4h 5s 6c')) > rules.straightHigh(hand('Ac 2d 3h 4s 5c')));
  // Front special straight ordering: Q-K-A > 2-3-4 > A-2-3
  assert.ok(rules.straightHigh(hand('Qc Kd Ah')) > rules.straightHigh(hand('2c 3d 4h')));
  assert.ok(rules.straightHigh(hand('2c 3d 4h')) > rules.straightHigh(hand('Ac 2d 3h')));
});

test('5-card rankings include Royal Flush and Ace high kickers', () => {
  const rf = hand('10s Js Qs Ks As');
  const sf = hand('9s 10s Js Qs Ks');
  const sfLow = hand('As 2s 3s 4s 5s');
  const quadsA = hand('Ac Ad Ah As 2c');
  const quadsK = hand('Kc Kd Kh Ks Ac');
  const fh = hand('Jc Jd Jh 3c 3s');
  const flushA = hand('As 8s 6s 4s 2s');
  const flushK = hand('Ks Qs Js 9s 7s');

  assert.equal(rules.labelRow(rf, null), 'Royal Flush');
  assert.equal(rules.labelRow(sf, null), 'Straight Flush');
  assert.ok(rules.rate(rf).v > rules.rate(sf).v);
  assert.ok(rules.rate(sf).v > rules.rate(sfLow).v);
  assert.ok(rules.rate(sfLow).v > rules.rate(quadsA).v);
  assert.ok(rules.rate(quadsA).v > rules.rate(quadsK).v);
  assert.ok(rules.rate(quadsK).v > rules.rate(fh).v);
  assert.ok(rules.rate(fh).v > rules.rate(flushA).v);
  assert.ok(rules.rate(flushA).v > rules.rate(flushK).v);
});

test('Ordinary 3-card Front hand ranks ONLY trips, pair, high card', () => {
  const trips = hand('2c 2d 2h');
  const pair = hand('Ac Ad 2h');
  const strFlushFront = hand('Qs Ks As');
  const flushFront = hand('2s 7s 9s');
  assert.equal(rules.labelRow(trips, null), 'Three of a Kind');
  assert.equal(rules.labelRow(pair, null), 'One Pair');
  assert.equal(rules.labelRow(strFlushFront, null), 'High Card');
  assert.equal(rules.labelRow(flushFront, null), 'High Card');
  assert.ok(rules.rate(trips).v > rules.rate(pair).v);
  assert.ok(rules.rate(pair).v > rules.rate(strFlushFront).v);
});

test('All 6 special hands detected in exact priority order (6 -> 1)', () => {
  // 6. Dragon
  const dragon = [hand('Ac 2d 3h'), hand('4s 5c 6d 7h 8s'), hand('9c 10d Jh Qs Kc')];
  assert.equal(rules.specialType(dragon), 'dragon');
  assert.equal(rules.specialPriority(dragon), 6);
  assert.equal(rules.fouled(dragon), false);

  // 5. Three Straight Flushes (front A-2-3 valid, suits differ)
  const tsf = [hand('As 2s 3s'), hand('3h 4h 5h 6h 7h'), hand('8d 9d 10d Jd Qd')];
  assert.equal(rules.specialType(tsf), 'threeStraightFlushes');
  assert.equal(rules.specialPriority(tsf), 5);
  assert.equal(rules.labelRow(tsf[0], 'threeStraightFlushes'), 'Straight Flush');

  // 4. Three Straights (with duplicate ranks so not Dragon)
  const ts = [hand('2c 3d 4h'), hand('3s 4c 5d 6h 7s'), hand('8c 9d 10h Js Qc')];
  assert.equal(rules.specialType(ts), 'threeStraights');
  assert.equal(rules.specialPriority(ts), 4);
  assert.equal(rules.labelRow(ts[0], 'threeStraights'), 'Straight');

  // 3. Three Flushes
  const tf = [hand('Kh 10h 9h'), hand('Qd 10d 9d 6d 4d'), hand('As Js 9s 8s 6s')];
  assert.equal(rules.specialType(tf), 'threeFlushes');
  assert.equal(rules.specialPriority(tf), 3);
  assert.equal(rules.labelRow(tf[0], 'threeFlushes'), 'Flush');

  // 2. Six Pairs (distinct pairs + 1 unmatched)
  const sp = [hand('2c 2d Ah'), hand('3s 3h 4c 4d 5s'), hand('6c 6d 7h 7s 5c')];
  // Wait: that has 6 pairs (2,3,4,5,6,7) + A = 13 cards!
  assert.equal(rules.specialType(sp), 'sixPairs');
  assert.equal(rules.specialPriority(sp), 2);

  // Four of a kind does NOT count as two distinct pairs for Six Pairs
  const notSixPairs = [hand('2c 2d 2h'), hand('2s 3c 3d 4h 4s'), hand('5c 5d 6h 6s Kc')];
  assert.equal(rules.isSixPairs(notSixPairs.flat()), false);
  assert.equal(rules.specialType(notSixPairs), null);

  // 1. No Face Cards (Ace allowed!)
  const nfc = [hand('Ac 2d 3h'), hand('5s 5c 7d 7h 9s'), hand('10c 10d 8h 6s 4c')];
  assert.equal(rules.specialType(nfc), 'noFaceCards');
  assert.equal(rules.specialPriority(nfc), 1);

  // J/Q/K breaks No Face Cards
  const hasFace = [hand('Jc 2d 3h'), hand('5s 5c 7d 7h 9s'), hand('10c 10d 8h 6s 4c')];
  assert.equal(rules.specialType(hasFace), null);
});

test('Special-hand tie-breaking (Section 8)', () => {
  // Dragon vs Dragon -> tie
  const d1 = [hand('Ac 2d 3h'), hand('4s 5c 6d 7h 8s'), hand('9c 10d Jh Qs Kc')];
  const d2 = [hand('Ad 2h 3s'), hand('4c 5d 6h 7s 8c'), hand('9d 10h Js Qc Kd')];
  assert.equal(rules.compareSpecialSameType('dragon', d1, d2), 0);

  // Three Straights: higher Back wins
  const tsHigh = [hand('2c 3d 4h'), hand('3s 4c 5d 6h 7s'), hand('9c 10d Jh Qs Kc')];
  const tsLow = [hand('2c 3d 4h'), hand('3s 4c 5d 6h 7s'), hand('8c 9d 10h Js Qc')];
  assert.equal(rules.compareSpecialSameType('threeStraights', tsHigh, tsLow), 1);

  // Three Flushes: higher Back card (Ace > King) wins
  const tfA = [hand('Kh 10h 9h'), hand('Qd 10d 9d 6d 4d'), hand('As Js 9s 8s 6s')];
  const tfK = [hand('Kh 10h 9h'), hand('Qd 10d 9d 6d 4d'), hand('Ks Js 9s 8s 6s')];
  assert.equal(rules.compareSpecialSameType('threeFlushes', tfA, tfK), 1);

  // Six Pairs: higher top pair wins
  const spA = [hand('2c 2d 9h'), hand('3s 3h 4c 4d 5s'), hand('Ac Ad 7h 7s 5c')];
  const spK = [hand('2c 2d 9h'), hand('3s 3h 4c 4d 5s'), hand('Kc Kd 7h 7s 5c')];
  assert.equal(rules.compareSpecialSameType('sixPairs', spA, spK), 1);
});

test('Auto arrange detects special hands in priority order', () => {
  const rawTF = hand('Kh 10h 9h Qd 10d 9d 6d 4d As Js 9s 8s 6s');
  const arrTF = rules.arrange(rawTF);
  assert.equal(rules.specialType(arrTF), 'threeFlushes');

  const rawTSF = hand('As 2s 3s 3h 4h 5h 6h 7h 8d 9d 10d Jd Qd');
  const arrTSF = rules.arrange(rawTSF);
  assert.equal(rules.specialType(arrTSF), 'threeStraightFlushes');
  assert.equal(arrTSF.flat().length, 13);
  assert.equal(new Set(arrTSF.flat()).size, 13);

  const rawSP = hand('2c 2d Ah 3s 3h 4c 4d 5s 6c 6d 7h 7s 5c');
  const arrSP = rules.arrange(rawSP);
  assert.equal(rules.specialType(arrSP), 'sixPairs');
});
