/*
 * Group registration rules and money for the Miles for Minds race.
 *
 * The one place that knows the group minimum, the group maximum and the
 * discount rate. Both the server and the public site read these from here, so
 * the figure the browser shows and the figure PayPal charges cannot disagree.
 *
 * Prices are never redeclared here: every amount is derived from the single
 * tier table in racePricing.ts.
 *
 * All arithmetic is in integer cents. Money is never held in a float and never
 * divided in a way that could leave a share unaccounted for: the allocation
 * below guarantees the participant shares add up to the group total exactly.
 */
import {getRaceTierPricing} from "./racePricing.js";

/**
 * The group rules. The minimum and maximum apply when a group is submitted;
 * re-pricing an existing group after a withdrawal deliberately does not
 * re-check them, because a group that loses people keeps its discount.
 */
export const RACE_GROUP_CONFIG = {
  minParticipants: 5,
  maxParticipants: 50,
  discountBasisPoints: 1000,
} as const;

/** The currencies a group can be charged in. */
export type GroupCurrency = "KES" | "USD";

/** The priced result for a whole group, every figure in integer cents. */
export interface GroupPricing {
  currency: GroupCurrency;
  /** The undiscounted sum of every participant's list price. */
  subtotalCents: number;
  /** The amount taken off the subtotal. */
  discountCents: number;
  /** What the group actually pays: subtotal minus discount. */
  totalCents: number;
  /** Each discounted share, in input order. Always sums to totalCents. */
  shareCents: number[];
}

const NOT_PAYABLE_MESSAGE =
  "Every group participant must have a paid registration type.";

/**
 * The discount rate as a percentage, for display only.
 * @return {number} The rate, for example 10 for ten percent.
 */
export function groupDiscountPercent(): number {
  return RACE_GROUP_CONFIG.discountBasisPoints / 100;
}

/**
 * Checks a participant count against the submission rules.
 *
 * Called when a group is created. Not called when an existing group is
 * re-priced after a withdrawal: a group that drops below the minimum keeps
 * its discount, and the rule against emptying a group is enforced separately.
 * @param {number} count The number of participants submitted.
 */
export function assertGroupSize(count: number): void {
  const {minParticipants, maxParticipants} = RACE_GROUP_CONFIG;
  if (!Number.isInteger(count) || count < minParticipants) {
    throw new Error(
      `A group needs at least ${minParticipants} participants.`,
    );
  }
  if (count > maxParticipants) {
    throw new Error(
      `A group can have at most ${maxParticipants} participants.`,
    );
  }
}

/**
 * One participant's list price in cents, read from the shared tier table.
 * @param {unknown} tier The registration tier.
 * @param {GroupCurrency} currency The currency column to read.
 * @return {number} The list price in cents.
 */
export function tierListCents(
  tier: unknown,
  currency: GroupCurrency,
): number {
  const pricing = getRaceTierPricing(tier);
  if (!pricing) throw new Error(NOT_PAYABLE_MESSAGE);
  return (currency === "USD" ? pricing.usd : pricing.kes) * 100;
}

/**
 * Prices a group and allocates each participant's discounted share.
 *
 * The shares are allocated by largest remainder: each share starts as its
 * proportional floor, and the cents left over by flooring go to the shares
 * with the largest fractional parts, earliest participant first. That makes
 * the sum of the shares equal the group total exactly, whatever the prices
 * or the rate, so no cent is ever created or lost.
 * @param {unknown[]} tiers Every participant's registration tier, in order.
 * @param {GroupCurrency} currency The currency to price in.
 * @return {GroupPricing} The subtotal, discount, total and shares, in cents.
 */
export function priceGroupInCents(
  tiers: readonly unknown[],
  currency: GroupCurrency,
): GroupPricing {
  if (tiers.length === 0) {
    throw new Error("A group must have at least one participant.");
  }
  const listCents = tiers.map((tier) => tierListCents(tier, currency));
  const subtotalCents = listCents.reduce((sum, cents) => sum + cents, 0);
  const discountCents = Math.round(
    (subtotalCents * RACE_GROUP_CONFIG.discountBasisPoints) / 10000,
  );
  const totalCents = subtotalCents - discountCents;

  /*
   * Proportional floors first, then hand out the remainder. Ordering by the
   * fractional part and then by position keeps the result deterministic, so
   * the same group always produces the same shares.
   */
  const scaled = listCents.map((cents, index) => {
    const exact = (cents * totalCents) / subtotalCents;
    const floor = Math.floor(exact);
    return {index, floor, remainder: exact - floor};
  });
  const shareCents = scaled.map((entry) => entry.floor);
  let leftover = totalCents - shareCents.reduce((sum, cents) => sum + cents, 0);
  const byRemainder = [...scaled].sort(
    (a, b) => b.remainder - a.remainder || a.index - b.index,
  );
  for (const entry of byRemainder) {
    if (leftover <= 0) break;
    shareCents[entry.index] += 1;
    leftover -= 1;
  }

  return {currency, subtotalCents, discountCents, totalCents, shareCents};
}

/**
 * Converts cents to the major unit the rest of the code stores and displays.
 * @param {number} cents An amount in cents.
 * @return {number} The amount in shillings or dollars.
 */
export function centsToMajor(cents: number): number {
  return cents / 100;
}

/**
 * Prices a group and returns the figures in major units, ready to store.
 * @param {unknown[]} tiers Every participant's registration tier, in order.
 * @param {GroupCurrency} currency The currency to price in.
 * @return {object} The subtotal, discount, total and shares, in major units.
 */
export function priceGroup(
  tiers: readonly unknown[],
  currency: GroupCurrency,
): {
  currency: GroupCurrency;
  subtotal: number;
  discount: number;
  total: number;
  shares: number[];
} {
  const priced = priceGroupInCents(tiers, currency);
  return {
    currency,
    subtotal: centsToMajor(priced.subtotalCents),
    discount: centsToMajor(priced.discountCents),
    total: centsToMajor(priced.totalCents),
    shares: priced.shareCents.map(centsToMajor),
  };
}
