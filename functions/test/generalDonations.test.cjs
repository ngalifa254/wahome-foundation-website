const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {filterAdminDonationRows} = require("../lib/generalDonations.js");

describe("admin general donations list", () => {
  const rows = [
    {id: "verified", data: () => ({paymentStatus: "verified", provider: "paypal", isTest: false})},
    {id: "test", data: () => ({paymentStatus: "verified", provider: "paypal", isTest: true})},
    {id: "paypal-pending", data: () => ({paymentStatus: "pending", provider: "paypal", isTest: false})},
    {id: "mpesa-pending", data: () => ({paymentStatus: "pending", provider: "mpesa", isTest: false})},
    {id: "failed", data: () => ({paymentStatus: "failed", provider: "mpesa", isTest: false})},
    {id: "hidden", data: () => ({paymentStatus: "verified", provider: "mpesa", isTest: false, adminHidden: true})},
    {id: "hidden-test", data: () => ({paymentStatus: "verified", provider: "mpesa", isTest: true, adminHidden: true})},
  ];

  it("lists verified donations and pending non-PayPal donations, but not abandoned PayPal checkouts", () => {
    assert.deepEqual(filterAdminDonationRows(rows, false).map(({id}) => id), ["verified", "mpesa-pending"]);
  });

  it("includes test records only when explicitly requested", () => {
    assert.deepEqual(filterAdminDonationRows(rows, true).map(({id}) => id), ["verified", "test", "mpesa-pending"]);
  });

  it("leaves out donations staff removed from the dashboard", () => {
    for (const includeTestRecords of [false, true]) {
      const listed = filterAdminDonationRows(rows, includeTestRecords).map(({id}) => id);
      assert.ok(!listed.includes("hidden"), "a removed donation must not be listed");
      assert.ok(!listed.includes("hidden-test"), "a removed test donation must not be listed");
    }
  });

  it("treats only an exact true as removed, so a stray value cannot hide a donation", () => {
    const odd = [
      {id: "string-true", data: () => ({paymentStatus: "verified", provider: "mpesa", adminHidden: "true"})},
      {id: "zero", data: () => ({paymentStatus: "verified", provider: "mpesa", adminHidden: 0})},
      {id: "absent", data: () => ({paymentStatus: "verified", provider: "mpesa"})},
    ];
    assert.deepEqual(
      filterAdminDonationRows(odd, false).map(({id}) => id),
      ["string-true", "zero", "absent"],
    );
  });
});
