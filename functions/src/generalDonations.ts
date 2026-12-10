export interface AdminDonationListRow {
  paymentStatus?: unknown;
  provider?: unknown;
  isTest?: unknown;
}

/**
 * Filters the donation documents exposed by the admin list without changing stored data.
 * Verified donations are always listed. Pending donations are listed only when they were not taken
 * through PayPal (for example M-Pesa, which staff verify by hand). Abandoned PayPal checkouts stay hidden.
 */
export function filterAdminDonationRows<T extends {data: () => AdminDonationListRow}>(rows: readonly T[], includeTestRecords: boolean): T[] {
  return rows.filter((row) => {
    const data = row.data();
    const isPayPal = typeof data.provider === "string" && data.provider.toLowerCase() === "paypal";
    const listed = data.paymentStatus === "verified" || (data.paymentStatus === "pending" && !isPayPal);
    return listed && (includeTestRecords || data.isTest !== true);
  });
}
