/** Marketing milestone for Road to 50 (not the founding discount inventory). */
export const ROAD_TO_50_GOAL = 50;

/** Five utility-credit prizes (total $2,000). Amount or 3 months, whichever comes first. */
export const ROAD_TO_50_UTILITY_PRIZES = [
  { place: 1, amountUsd: 750 },
  { place: 2, amountUsd: 500 },
  { place: 3, amountUsd: 400 },
  { place: 4, amountUsd: 250 },
  { place: 5, amountUsd: 100 },
] as const;

export const ROAD_TO_50_WINNER_COUNT = ROAD_TO_50_UTILITY_PRIZES.length;

export const ROAD_TO_50_PRIZE_POOL_USD = ROAD_TO_50_UTILITY_PRIZES.reduce(
  (sum, prize) => sum + prize.amountUsd,
  0,
);
