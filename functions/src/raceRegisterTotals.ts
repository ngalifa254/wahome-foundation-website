/*
 * The Race Register's head count and money tiles.
 *
 * Four separate money figures, never mixed: confirmed and pending, each split
 * into shillings and dollars. Pending is never added to confirmed, and KES is
 * never added to USD, because neither sum would mean anything.
 *
 * Every figure is summed from each participant's own stored share. A group's
 * money therefore lands exactly once, and the group document is never read
 * for money at all, so a group and its members can never be double counted.
 *
 * A record with no stored amount is left out and counted, never guessed. Old
 * registrations predate the amount field, and inventing a figure from today's
 * tier price would quietly turn a gap into a wrong total.
 *
 * Pure, so the arithmetic can be tested without Firestore or a browser.
 */

/** The fields these totals read from a registration row. */
export interface RaceMoneyRow {
  currency?: string | null;
  amount?: number | null;
  paymentStatus?: string;
  registrationStatus?: string;
  groupId?: string;
  memberStatus?: string;
  countsTowardMoney?: boolean;
}

/** Money in each currency. The two are never added together. */
export interface MoneyByCurrency {
  kes: number;
  usd: number;
}

/** What the tiles show. */
export interface RaceRegisterTotals {
  /** Live participants: not cancelled, not withdrawn. */
  participants: number;
  confirmedParticipants: number;
  pendingParticipants: number;
  /** Withdrawn group members, for the note beside the head count. */
  withdrawn: number;
  /** Money actually received. */
  confirmed: MoneyByCurrency;
  /** Money still owed. Never added to confirmed. */
  pending: MoneyByCurrency;
  /** Records left out of the money because they store no amount. */
  excludedNoAmount: number;
  /** Free entries, which carry no currency and are not money. */
  freeEntries: number;
}

/**
 * Whether a row is a group member who has been withdrawn.
 * @param {RaceMoneyRow} row The registration row.
 * @return {boolean} True for a withdrawn member.
 */
function isWithdrawn(row: RaceMoneyRow): boolean {
  return Boolean(row.groupId) && row.memberStatus === "withdrawn";
}

/**
 * Sums the register's head count and its four money figures.
 * @param {RaceMoneyRow[]} rows Every registration, not just the page shown.
 * @return {RaceRegisterTotals} The totals for the tiles.
 */
export function summariseRaceMoney(
  rows: readonly RaceMoneyRow[],
): RaceRegisterTotals {
  const totals: RaceRegisterTotals = {
    participants: 0,
    confirmedParticipants: 0,
    pendingParticipants: 0,
    withdrawn: 0,
    confirmed: {kes: 0, usd: 0},
    pending: {kes: 0, usd: 0},
    excludedNoAmount: 0,
    freeEntries: 0,
  };

  for (const row of rows) {
    const cancelled = row.registrationStatus === "cancelled";
    const withdrawn = isWithdrawn(row);
    const verified = row.paymentStatus === "verified";

    if (withdrawn) totals.withdrawn += 1;

    // The head count is who is actually running.
    if (!cancelled && !withdrawn) {
      totals.participants += 1;
      if (verified) totals.confirmedParticipants += 1;
      else if (row.paymentStatus === "pending") totals.pendingParticipants += 1;
    }

    /*
     * A member withdrawn before the group paid is money that never existed,
     * so it counts in neither pending nor received.
     */
    if (withdrawn && !row.countsTowardMoney) continue;

    // A free school place has no currency. It is not money, and not a gap.
    const currency = typeof row.currency === "string" ? row.currency : "";
    if (currency === "") {
      totals.freeEntries += 1;
      continue;
    }
    if (currency !== "KES" && currency !== "USD") {
      totals.excludedNoAmount += 1;
      continue;
    }

    // No stored amount: left out and counted, never inferred from a tier.
    if (typeof row.amount !== "number" || !Number.isFinite(row.amount)) {
      totals.excludedNoAmount += 1;
      continue;
    }

    const bucket = verified ? totals.confirmed : totals.pending;
    /*
     * A cancelled entry that was already paid keeps its money in the received
     * total: the payment really happened and is not refunded here. A
     * cancelled entry that was never paid is simply not owed any more.
     */
    if (cancelled && !verified) continue;

    if (currency === "KES") bucket.kes += row.amount;
    else bucket.usd += row.amount;
  }

  // Shares are whole cents, but repeated addition of fractional dollars can
  // still drift, so the dollar figures are rounded back to cents.
  totals.confirmed.usd = Math.round(totals.confirmed.usd * 100) / 100;
  totals.pending.usd = Math.round(totals.pending.usd * 100) / 100;
  return totals;
}

/**
 * Finds pending groups that are owed the very same amount.
 *
 * The Paybill account number is identical for every payer, so staff match a
 * payment by its amount, the contact's phone and the date. Two pending groups
 * owing the same figure is the one case where the amount stops being a
 * reliable clue, so the register says so rather than letting staff confirm
 * the wrong group.
 * @param {object[]} groups The pending groups.
 * @return {Map<string, string[]>} Group id to the references it clashes with.
 */
export function findGroupsSharingATotal(
  groups: readonly {
    id: string;
    groupReference: string;
    total: number;
    currency: string;
    paymentStatus: string;
    registrationStatus?: string;
  }[],
): Map<string, string[]> {
  const pending = groups.filter(
    (group) => group.paymentStatus === "pending" &&
      group.registrationStatus !== "cancelled",
  );
  const byAmount = new Map<string, typeof pending>();
  for (const group of pending) {
    const key = `${group.currency}:${group.total.toFixed(2)}`;
    const bucket = byAmount.get(key) ?? [];
    bucket.push(group);
    byAmount.set(key, bucket);
  }

  const clashes = new Map<string, string[]>();
  for (const bucket of byAmount.values()) {
    if (bucket.length < 2) continue;
    for (const group of bucket) {
      clashes.set(
        group.id,
        bucket
          .filter((other) => other.id !== group.id)
          .map((other) => other.groupReference),
      );
    }
  }
  return clashes;
}
