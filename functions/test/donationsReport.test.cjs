const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {
  aggregateDonationsReport,
  getNairobiDateRange,
  isSupportedReportAdminRole,
} = require("../lib/reports/donations.js");

const fixedNow = new Date("2026-12-02T12:00:00.000Z");

function report({startDate = "2026-11-01", endDate = "2026-11-30", receivedRecords = [], createdRecords = [], verifiedRecordsMissingDate = [], knownCurrencies = ["USD"]} = {}) {
  return aggregateDonationsReport({
    range: getNairobiDateRange(startDate, endDate),
    receivedRecords,
    createdRecords,
    verifiedRecordsMissingDate,
    knownCurrencies,
    generatedAt: fixedNow,
  });
}

describe("donations reports", () => {
  it("uses Nairobi midnight boundaries, including 2026-11-30T21:00:00Z as December 1", () => {
    const range = getNairobiDateRange("2026-12-01", "2026-12-01");
    assert.equal(range.start.toISOString(), "2026-11-30T21:00:00.000Z");
    assert.equal(range.end.toISOString(), "2026-12-01T20:59:59.999Z");
    const result = report({
      startDate: "2026-12-01",
      endDate: "2026-12-01",
      receivedRecords: [{id: "dec1", paymentStatus: "verified", paidAt: new Date("2026-11-30T21:00:00.000Z"), amount: 2.35, currency: "USD"}],
    });
    assert.equal(result.totalsByCurrency.USD.receivedCount, 1);
    assert.equal(result.byMonth[0].month, "2026-12");
    assert.equal(result.byMonth[0].receivedAmount, 2.35);
    assert.equal(result.byMonth[0].receivedCount, 1);
  });

  it("buckets by Nairobi month and keeps monthly sums equal to received totals per currency", () => {
    const result = report({
      startDate: "2026-11-01",
      endDate: "2026-12-31",
      receivedRecords: [
        {id: "nov-usd", paymentStatus: "verified", paidAt: new Date("2026-11-12T10:05:00.000Z"), amount: 180, currency: "USD"},
        {id: "nairobi-midnight", paymentStatus: "verified", paidAt: new Date("2026-11-30T21:00:00.000Z"), amount: 210, currency: "USD"},
        {id: "nov-kes", paymentStatus: "verified", paidAt: new Date("2026-11-20T09:05:00.000Z"), amount: 5000, currency: "KES"},
      ],
    });
    const decemberUsd = result.byMonth.find((row) => row.month === "2026-12" && row.currency === "USD");
    assert.deepEqual(decemberUsd, {month: "2026-12", currency: "USD", receivedAmount: 210, receivedCount: 1});
    for (const [currency, totals] of Object.entries(result.totalsByCurrency)) {
      const monthly = result.byMonth.filter((row) => row.currency === currency);
      assert.equal(monthly.reduce((sum, row) => sum + row.receivedAmount, 0), totals.receivedAmount, `${currency} amount`);
      assert.equal(monthly.reduce((sum, row) => sum + row.receivedCount, 0), totals.receivedCount, `${currency} count`);
    }
  });

  it("keeps pending and failed amounts separate from received", () => {
    const result = report({
      createdRecords: [
        {id: "p", paymentStatus: "pending", createdAt: new Date("2026-11-08T00:00:00Z"), amount: 12.35, currency: "USD"},
        {id: "f", paymentStatus: "failed", createdAt: new Date("2026-11-09T00:00:00Z"), amount: 7.1, currency: "USD"},
      ],
    });
    assert.deepEqual(result.totalsByCurrency.USD, {receivedAmount: 0, receivedCount: 0, averageDonation: 0});
    assert.deepEqual(result.byStatus.filter((row) => row.count > 0), [
      {status: "pending", currency: "USD", count: 1, amount: 12.35},
      {status: "failed", currency: "USD", count: 1, amount: 7.1},
    ]);
  });

  it("deduplicates pending and failed donations across donations and donationAttempts", () => {
    const result = report({createdRecords: [
      {id: "legacy-pending", paymentStatus: "pending", paymentReference: "attempt-p", createdAt: new Date("2026-11-08T00:00:00Z"), amount: 12.35, currency: "USD"},
      {id: "attempt-p", paymentStatus: "pending", checkoutAttemptId: "attempt-p", paymentReference: "attempt-p", createdAt: new Date("2026-11-08T00:00:00Z"), amount: 12.35, currency: "USD"},
      {id: "legacy-failed", paymentStatus: "failed", donationId: "attempt-f", createdAt: new Date("2026-11-09T00:00:00Z"), amount: 7.1, currency: "USD"},
      {id: "attempt-f", paymentStatus: "failed", checkoutAttemptId: "attempt-f", paymentReference: "attempt-f", createdAt: new Date("2026-11-09T00:00:00Z"), amount: 7.1, currency: "USD"},
    ]});
    assert.deepEqual(result.byStatus.filter((row) => row.count > 0), [
      {status: "pending", currency: "USD", count: 1, amount: 12.35},
      {status: "failed", currency: "USD", count: 1, amount: 7.1},
    ]);
    assert.equal(result.recent.filter((record) => record.status === "pending").length, 1);
    assert.equal(result.recent.filter((record) => record.status === "failed").length, 1);
  });

  it("excludes migrated legacy source rows and de-duplicates verified rows by receipt", () => {
    const paidAt = new Date("2026-11-15T12:00:00Z");
    const result = report({receivedRecords: [
      {id: "canonical", paymentStatus: "verified", paymentReceipt: "CAP-1", paidAt, amount: 10.1, currency: "USD"},
      {id: "duplicate", paymentStatus: "verified", paymentReceipt: "cap-1", paidAt, amount: 10.1, currency: "USD"},
      {id: "legacy-source", paymentStatus: "migrated", paymentReceipt: "CAP-1", paidAt, amount: 10.1, currency: "USD"},
    ]});
    assert.deepEqual(result.totalsByCurrency.USD, {receivedAmount: 10.1, receivedCount: 1, averageDonation: 10.1});
  });

  it("excludes test records from totals and warnings", () => {
    const result = report({
      receivedRecords: [{id: "test", paymentStatus: "verified", isTest: true, paidAt: new Date("2026-11-15T12:00:00Z"), amount: 25, currency: "USD"}],
      createdRecords: [{id: "test-attempt", paymentStatus: "pending", isTest: true, createdAt: new Date("2026-11-15T12:00:00Z"), amount: 30, currency: "USD"}],
      verifiedRecordsMissingDate: [{id: "test-missing", paymentStatus: "verified", isTest: true}],
    });
    assert.equal(result.totalsByCurrency.USD.receivedAmount, 0);
    assert.equal(result.byStatus.every((row) => row.count === 0), true);
    assert.deepEqual(result.recent, []);
    assert.deepEqual(result.warnings, []);
  });

  it("keeps currency totals separate and sums amounts using integer minor units", () => {
    const result = report({receivedRecords: [
      {id: "u1", paymentStatus: "verified", paidAt: new Date("2026-11-10T12:00:00Z"), amount: 0.1, currency: "USD"},
      {id: "u2", paymentStatus: "verified", paidAt: new Date("2026-11-11T12:00:00Z"), amount: 0.2, currency: "USD"},
      {id: "c1", paymentStatus: "verified", paidAt: new Date("2026-11-12T12:00:00Z"), amount: 4.5, currency: "CAD"},
    ]});
    assert.equal(result.totalsByCurrency.USD.receivedAmount, 0.3);
    assert.equal(result.totalsByCurrency.USD.averageDonation, 0.15);
    assert.deepEqual(result.totalsByCurrency.CAD, {receivedAmount: 4.5, receivedCount: 1, averageDonation: 4.5});
    assert.equal(result.byMonth.filter((row) => row.month === "2026-11").length, 2);
  });

  it("zero-fills selected months when there are no donations", () => {
    const result = report({startDate: "2026-11-01", endDate: "2026-12-31"});
    assert.deepEqual(result.byMonth, [
      {month: "2026-11", currency: "USD", receivedAmount: 0, receivedCount: 0},
      {month: "2026-12", currency: "USD", receivedAmount: 0, receivedCount: 0},
    ]);
    assert.equal(result.totalsByCurrency.USD.receivedCount, 0);
  });

  it("reports verified records with missing paidAt as warnings", () => {
    const result = report({verifiedRecordsMissingDate: [{id: "missing-date", paymentStatus: "verified"}]});
    assert.equal(result.warnings[0].id, "missing-date");
    assert.match(result.warnings[0].message, /no valid paidAt/);
  });

  it("rejects non-admin roles", () => {
    assert.equal(isSupportedReportAdminRole("staff"), true);
    assert.equal(isSupportedReportAdminRole("superadmin"), true);
    assert.equal(isSupportedReportAdminRole("owner"), false);
    assert.equal(isSupportedReportAdminRole(null), false);
  });

  it("rejects invalid, reversed, and over-five-year dates", () => {
    assert.throws(() => getNairobiDateRange("2026-02-30", "2026-03-01"), /valid calendar date/);
    assert.throws(() => getNairobiDateRange("2026-11-31", "2026-12-01"), /valid calendar date/);
    assert.throws(() => getNairobiDateRange("2026-12-02", "2026-12-01"), /on or after/);
    assert.throws(() => getNairobiDateRange("2026-01-01", "2031-01-02"), /cannot exceed 5 years/);
  });
});
