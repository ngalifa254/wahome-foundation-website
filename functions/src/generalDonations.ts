export interface AdminDonationListRow {
  paymentStatus?: unknown;
  provider?: unknown;
  isTest?: unknown;
}

type DonationRowLike = {data: () => AdminDonationListRow};

/**
 * Filters the donation documents exposed by the admin list without changing
 * stored data. Verified donations are always listed. Pending donations are
 * listed only when they were not taken through PayPal (for example M-Pesa,
 * which staff verify by hand). Abandoned PayPal checkouts stay hidden.
 * @param {T[]} rows The donation documents.
 * @param {boolean} includeTestRecords Whether to keep test records.
 * @return {T[]} The rows to show.
 */
export function filterAdminDonationRows<T extends DonationRowLike>(
  rows: readonly T[],
  includeTestRecords: boolean,
): T[] {
  return rows.filter((row) => {
    const data = row.data();
    const isPayPal = typeof data.provider === "string" &&
      data.provider.toLowerCase() === "paypal";
    const isPending = data.paymentStatus === "pending" && !isPayPal;
    const listed = data.paymentStatus === "verified" || isPending;
    return listed && (includeTestRecords || data.isTest !== true);
  });
}
