export const REPORT_TIMEZONE = "Africa/Nairobi";
const NAIROBI_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
const MAX_RANGE_YEARS = 5;
const NAIROBI_MONTH_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: REPORT_TIMEZONE,
  year: "numeric",
  month: "2-digit",
});

/**
 * Builds a Date at UTC midnight for the given calendar date.
 * @param {number} year The full year.
 * @param {number} monthIndex The zero-based month.
 * @param {number} day The day of the month.
 * @return {Date} The UTC midnight Date.
 */
function utcMidnight(year: number, monthIndex: number, day: number): Date {
  const result = new Date(0);
  result.setUTCFullYear(year, monthIndex, day);
  result.setUTCHours(0, 0, 0, 0);
  return result;
}

export interface DonationReportRange {
  startDate: string;
  endDate: string;
  timezone: typeof REPORT_TIMEZONE;
  start: Date;
  end: Date;
}

export interface DonationReportRecord {
  id: string;
  [field: string]: unknown;
}

export interface DonationReportResult {
  range: {
    startDate: string;
    endDate: string;
    timezone: typeof REPORT_TIMEZONE;
  };
  totalsByCurrency: Record<string, {
    receivedAmount: number;
    receivedCount: number;
    averageDonation: number;
  }>;
  byMonth: Array<{
    month: string;
    currency: string;
    receivedAmount: number;
    receivedCount: number;
  }>;
  byStatus: Array<{
    status: string;
    currency: string;
    count: number;
    amount: number;
  }>;
  recent: Array<{
    id: string;
    donorName: string;
    donorEmail: string;
    amount: number;
    currency: string;
    status: string;
    date: string;
    receipt: string;
    reference: string;
  }>;
  warnings: Array<{id: string; status: string; message: string}>;
  generatedAt: string;
}

/**
 * Parses and validates a YYYY-MM-DD calendar date.
 * @param {string} value The date text to parse.
 * @param {string} name The parameter name, used in error messages.
 * @return {{year: number, month: number, day: number}} The date parts.
 */
function parseDateOnly(
  value: string,
  name: string,
): {year: number; month: number; day: number} {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${name} must use YYYY-MM-DD format.`);
  }
  const [year, month, day] = value.split("-").map(Number);
  const parsed = utcMidnight(year, month - 1, day);
  const isSameDate = parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day;
  if (!isSameDate) {
    throw new Error(`${name} must be a valid calendar date.`);
  }
  return {year, month, day};
}

/**
 * Converts inclusive calendar dates in Nairobi (UTC+03:00) to UTC boundaries.
 * @param {string} startDate The first day, as YYYY-MM-DD.
 * @param {string} endDate The last day, as YYYY-MM-DD.
 * @return {DonationReportRange} The range with UTC start and end instants.
 */
export function getNairobiDateRange(
  startDate: string,
  endDate: string,
): DonationReportRange {
  const startParts = parseDateOnly(startDate, "startDate");
  const endParts = parseDateOnly(endDate, "endDate");
  const startUtcMidnight = utcMidnight(
    startParts.year,
    startParts.month - 1,
    startParts.day,
  ).getTime();
  const endUtcMidnight = utcMidnight(
    endParts.year,
    endParts.month - 1,
    endParts.day,
  ).getTime();
  if (endUtcMidnight < startUtcMidnight) {
    throw new Error("endDate must be on or after startDate.");
  }

  const maxEndDate = utcMidnight(
    startParts.year + MAX_RANGE_YEARS,
    startParts.month - 1,
    startParts.day,
  );
  if (maxEndDate.getUTCMonth() !== startParts.month - 1) {
    maxEndDate.setUTCDate(0);
  }
  if (endUtcMidnight > maxEndDate.getTime()) {
    throw new Error("Date range cannot exceed 5 years.");
  }

  const oneDayMs = 24 * 60 * 60 * 1000;
  return {
    startDate,
    endDate,
    timezone: REPORT_TIMEZONE,
    start: new Date(startUtcMidnight - NAIROBI_UTC_OFFSET_MS),
    end: new Date(
      endUtcMidnight - NAIROBI_UTC_OFFSET_MS + oneDayMs - 1,
    ),
  };
}

/**
 * Coerces a Firestore timestamp, string, number or Date to a valid Date.
 * @param {unknown} value The value to convert.
 * @return {Date | null} The Date, or null when the value is not a valid date.
 */
function asDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "string" || typeof value === "number") {
    const result = new Date(value);
    return Number.isNaN(result.getTime()) ? null : result;
  }
  if (typeof value === "object" && value !== null &&
    "toDate" in value && typeof value.toDate === "function") {
    const result = value.toDate();
    return result instanceof Date && !Number.isNaN(result.getTime()) ?
      result :
      null;
  }
  return null;
}

/**
 * Converts a money amount to integer cents, so totals never drift.
 * @param {unknown} value The amount in major units.
 * @return {number} The amount in cents, or 0 for a non-finite value.
 */
function amountInMinorUnits(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100);
}

/**
 * Converts integer cents back to major units.
 * @param {number} value The amount in cents.
 * @return {number} The amount in major units.
 */
function majorUnits(value: number): number {
  return value / 100;
}

/**
 * Reads and normalises the currency code of a donation record.
 * @param {DonationReportRecord} record The donation record.
 * @return {string} The upper-case currency code, or "UNKNOWN".
 */
function currencyOf(record: DonationReportRecord): string {
  const currency = record.currency;
  if (typeof currency === "string" && currency.trim()) {
    return currency.trim().toUpperCase();
  }
  return "UNKNOWN";
}

/**
 * Lists every YYYY-MM month between two inclusive dates.
 * @param {string} startDate The first day, as YYYY-MM-DD.
 * @param {string} endDate The last day, as YYYY-MM-DD.
 * @return {string[]} The month keys, in order.
 */
function monthKeys(startDate: string, endDate: string): string[] {
  const [startYear, startMonth] = startDate.split("-").map(Number);
  const [endYear, endMonth] = endDate.split("-").map(Number);
  const months: string[] = [];
  let year = startYear;
  let month = startMonth;
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month === 13) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/**
 * Builds the de-duplication key for a verified donation.
 * @param {DonationReportRecord} record The donation record.
 * @return {string} The receipt or reference key, or the record id.
 */
function donationKey(record: DonationReportRecord): string {
  for (const field of ["paymentReceipt", "paymentReference"]) {
    const value = record[field];
    if (typeof value === "string" && value.trim()) {
      return `${field}:${value.trim().toLowerCase()}`;
    }
  }
  return `id:${record.id}`;
}

/**
 * Collects every identifier a payment attempt can be matched by.
 * @param {DonationReportRecord} record The donation attempt record.
 * @return {Set<string>} The lower-case identity keys.
 */
function paymentIdentityKeys(record: DonationReportRecord): Set<string> {
  const keys = new Set<string>();
  for (const field of ["paymentReference", "checkoutAttemptId", "donationId"]) {
    const value = record[field];
    if (typeof value === "string" && value.trim()) {
      keys.add(value.trim().toLowerCase());
    }
  }
  if (typeof record.id === "string" && record.id.trim()) {
    keys.add(record.id.trim().toLowerCase());
  }
  return keys;
}

/**
 * Formats a date as the Nairobi calendar month, YYYY-MM.
 * @param {Date} date The instant to format.
 * @return {string} The Nairobi month key.
 */
function nairobiMonthKey(date: Date): string {
  const parts = Object.fromEntries(
    NAIROBI_MONTH_FORMATTER.formatToParts(date).map(
      (part) => [part.type, part.value],
    ),
  );
  return `${parts.year}-${parts.month}`;
}

/**
 * Pure aggregation over query results. All totals are accumulated as
 * integer cents.
 * @param {object} input The records and range to aggregate.
 * @return {DonationReportResult} The aggregated report.
 */
export function aggregateDonationsReport(input: {
  range: DonationReportRange;
  receivedRecords: DonationReportRecord[];
  createdRecords: DonationReportRecord[];
  verifiedRecordsMissingDate: DonationReportRecord[];
  generatedAt?: Date;
  knownCurrencies?: string[];
}): DonationReportResult {
  const currencies = new Set(
    (input.knownCurrencies || []).map((currency) => currency.toUpperCase()),
  );
  const receivedByCurrency = new Map<string, {amount: number; count: number}>();
  const receivedByMonth = new Map<string, {amount: number; count: number}>();
  const statusTotals = new Map<string, {amount: number; count: number}>();
  const recent: DonationReportResult["recent"] = [];
  const seenDonations = new Set<string>();
  const seenPaymentKeys = new Set<string>();

  const addStatus = (status: string, currency: string, amount: number) => {
    const key = `${status}\u0000${currency}`;
    const total = statusTotals.get(key) || {amount: 0, count: 0};
    total.amount += amount;
    total.count += 1;
    statusTotals.set(key, total);
  };

  for (const record of input.receivedRecords) {
    if (record.paymentStatus !== "verified" || record.isTest === true) continue;
    const date = asDate(record.paidAt);
    if (!date || date < input.range.start || date > input.range.end) continue;
    const key = donationKey(record);
    if (seenDonations.has(key)) continue;
    seenDonations.add(key);
    const currency = currencyOf(record);
    const amount = amountInMinorUnits(record.amount);
    const total = receivedByCurrency.get(currency) || {amount: 0, count: 0};
    total.amount += amount;
    total.count += 1;
    receivedByCurrency.set(currency, total);
    const monthKey = `${nairobiMonthKey(date)}\u0000${currency}`;
    const monthly = receivedByMonth.get(monthKey) || {amount: 0, count: 0};
    monthly.amount += amount;
    monthly.count += 1;
    receivedByMonth.set(monthKey, monthly);
    addStatus("verified", currency, amount);
    recent.push({
      id: record.id,
      donorName: typeof record.donorName === "string" &&
        record.donorName.trim() ?
        record.donorName :
        "Anonymous donor",
      donorEmail: typeof record.donorEmail === "string" ?
        record.donorEmail :
        "",
      amount: majorUnits(amount),
      currency,
      status: "verified",
      date: date.toISOString(),
      receipt: typeof record.paymentReceipt === "string" ?
        record.paymentReceipt :
        "",
      reference: typeof record.paymentReference === "string" ?
        record.paymentReference :
        record.id,
    });
  }

  for (const record of input.createdRecords) {
    const status = record.paymentStatus;
    if ((status !== "pending" && status !== "failed") ||
      record.isTest === true) {
      continue;
    }
    const date = asDate(record.createdAt);
    if (!date || date < input.range.start || date > input.range.end) continue;
    const identityKeys = paymentIdentityKeys(record);
    if ([...identityKeys].some((key) => seenPaymentKeys.has(key))) continue;
    for (const key of identityKeys) seenPaymentKeys.add(key);
    const currency = currencyOf(record);
    const amount = amountInMinorUnits(record.amount);
    currencies.add(currency);
    addStatus(status, currency, amount);
    recent.push({
      id: record.id,
      donorName: typeof record.donorName === "string" &&
        record.donorName.trim() ?
        record.donorName :
        "Anonymous donor",
      donorEmail: typeof record.donorEmail === "string" ?
        record.donorEmail :
        "",
      amount: majorUnits(amount),
      currency,
      status,
      date: date.toISOString(),
      receipt: typeof record.paymentReceipt === "string" ?
        record.paymentReceipt :
        "",
      reference: typeof record.paymentReference === "string" ?
        record.paymentReference :
        record.id,
    });
  }

  for (const currency of receivedByCurrency.keys()) currencies.add(currency);
  for (const [key] of statusTotals) {
    currencies.add(key.split("\u0000")[1]);
  }
  if (currencies.size === 0) currencies.add("USD");

  const totalsByCurrency: DonationReportResult["totalsByCurrency"] = {};
  for (const currency of [...currencies].sort()) {
    const total = receivedByCurrency.get(currency) || {amount: 0, count: 0};
    totalsByCurrency[currency] = {
      receivedAmount: majorUnits(total.amount),
      receivedCount: total.count,
      averageDonation: total.count ?
        majorUnits(Math.round(total.amount / total.count)) :
        0,
    };
  }

  const byMonth = monthKeys(
    input.range.startDate,
    input.range.endDate,
  ).flatMap((month) => [...currencies].sort().map((currency) => {
    const key = `${month}\u0000${currency}`;
    const total = receivedByMonth.get(key) || {amount: 0, count: 0};
    return {
      month,
      currency,
      receivedAmount: majorUnits(total.amount),
      receivedCount: total.count,
    };
  }));

  const statusOrder = ["verified", "pending", "failed"];
  const byStatus = [...currencies].sort().flatMap((currency) =>
    statusOrder.map((status) => {
      const key = `${status}\u0000${currency}`;
      const total = statusTotals.get(key) || {amount: 0, count: 0};
      return {
        status,
        currency,
        count: total.count,
        amount: majorUnits(total.amount),
      };
    }));

  const warnings = input.verifiedRecordsMissingDate
    .filter((record) =>
      record.paymentStatus === "verified" &&
      record.isTest !== true &&
      !asDate(record.paidAt))
    .map((record) => ({
      id: record.id,
      status: "verified",
      message: "Verified donation has no valid paidAt timestamp " +
        "and cannot be assigned to a date range.",
    }));

  recent.sort((left, right) => right.date.localeCompare(left.date));
  return {
    range: {
      startDate: input.range.startDate,
      endDate: input.range.endDate,
      timezone: input.range.timezone,
    },
    totalsByCurrency,
    byMonth,
    byStatus,
    recent: recent.slice(0, 50),
    warnings,
    generatedAt: (input.generatedAt || new Date()).toISOString(),
  };
}

/**
 * Tells whether a role value is one the reports can be opened by.
 * @param {unknown} role The role read from the admin record.
 * @return {boolean} True for "staff" or "superadmin".
 */
export function isSupportedReportAdminRole(
  role: unknown,
): role is "staff" | "superadmin" {
  return role === "staff" || role === "superadmin";
}
