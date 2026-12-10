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
  ];

  it("lists verified donations and pending non-PayPal donations, but not abandoned PayPal checkouts", () => {
    assert.deepEqual(filterAdminDonationRows(rows, false).map(({id}) => id), ["verified", "mpesa-pending"]);
  });

  it("includes test records only when explicitly requested", () => {
    assert.deepEqual(filterAdminDonationRows(rows, true).map(({id}) => id), ["verified", "test", "mpesa-pending"]);
  });
});
