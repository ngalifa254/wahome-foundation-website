const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {normalizeMpesaDonation, MpesaDonationError} = require("../lib/mpesaDonations.js");

const valid = {firstName: "  Jane  ", lastName: "", email: "Jane@Example.com", amountKes: 1000, code: "qwe123rty4"};

describe("M-Pesa donation input", () => {
  it("accepts a complete donor report and normalises it", () => {
    assert.deepEqual(normalizeMpesaDonation(valid), {
      firstName: "Jane", lastName: "", email: "jane@example.com", amountKes: 1000, code: "QWE123RTY4",
    });
  });

  it("allows the last name and email to be left out", () => {
    const result = normalizeMpesaDonation({firstName: "Jane", amountKes: 10, code: "ABCDEFGHJK"});
    assert.equal(result.lastName, "");
    assert.equal(result.email, "");
  });

  it("requires a first name", () => {
    assert.throws(() => normalizeMpesaDonation({...valid, firstName: "   "}), MpesaDonationError);
  });

  it("rejects amounts that are not whole KES within limits", () => {
    for (const amountKes of [9, 500001, 10.5, "1000", NaN]) {
      assert.throws(() => normalizeMpesaDonation({...valid, amountKes}), MpesaDonationError, String(amountKes));
    }
  });

  it("accepts the limits themselves", () => {
    assert.equal(normalizeMpesaDonation({...valid, amountKes: 10}).amountKes, 10);
    assert.equal(normalizeMpesaDonation({...valid, amountKes: 500000}).amountKes, 500000);
  });

  it("requires a 10-character confirmation code", () => {
    for (const code of ["SHORT", "TOOLONGCODE1", "BAD-CODE!!", ""]) {
      assert.throws(() => normalizeMpesaDonation({...valid, code}), MpesaDonationError, code);
    }
  });

  it("rejects a malformed email but allows an empty one", () => {
    assert.throws(() => normalizeMpesaDonation({...valid, email: "not-an-email"}), MpesaDonationError);
    assert.equal(normalizeMpesaDonation({...valid, email: ""}).email, "");
  });

  it("limits names to 100 characters", () => {
    assert.throws(() => normalizeMpesaDonation({...valid, firstName: "A".repeat(101)}), MpesaDonationError);
  });
});
