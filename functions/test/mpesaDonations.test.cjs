const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {normalizeMpesaDonation, normalizeKenyanPhone, MpesaDonationError} = require("../lib/mpesaDonations.js");

const valid = {firstName: "  Jane  ", lastName: "", email: "Jane@Example.com", phone: "0712 345 678", amountKes: 1000, code: "qwe123rty4"};

describe("M-Pesa donation input", () => {
  it("accepts a complete donor report and normalises it", () => {
    assert.deepEqual(normalizeMpesaDonation(valid), {
      firstName: "Jane", lastName: "", email: "jane@example.com", phone: "254712345678", amountKes: 1000, code: "QWE123RTY4",
    });
  });

  it("requires a phone number (missing, empty or non-text)", () => {
    for (const phone of [undefined, null, "", 712345678]) {
      assert.throws(() => normalizeMpesaDonation({...valid, phone}), MpesaDonationError, String(phone));
    }
    assert.throws(() => normalizeMpesaDonation({...valid, phone: undefined}), /Please enter your phone number/);
  });

  it("rejects malformed phone numbers", () => {
    for (const phone of ["12345", "0812345678", "071234567", "07123456789", "+255712345678", "abc", "0712-34-56-7-8-9"]) {
      assert.throws(() => normalizeMpesaDonation({...valid, phone}), MpesaDonationError, phone);
    }
  });

  /*
   * M-Pesa is a Kenyan service and this number is the one the STK prompt is
   * sent to, so it stays Kenyan-only even though race registration now takes
   * an international contact number. The two rules are deliberately
   * different, and this pins the difference.
   */
  it("refuses a foreign number even though race registration accepts one", () => {
    for (const phone of [
      "+447700900123",  // UK
      "+44 7700 900123",
      "+14155552671",   // US
      "+256700123456",  // Uganda
      "+27821234567",   // South Africa
    ]) {
      assert.throws(
        () => normalizeKenyanPhone(phone),
        MpesaDonationError,
        `${phone} must not reach an STK push`,
      );
    }
  });

  it("normalises 07XX, 01XX, 2547XX and +2547XX to 2547XXXXXXXX", () => {
    for (const phone of ["0712345678", "0112345678", "254712345678", "+254712345678", "+254 712 345 678", "0712 345 678", "(0712) 345-678"]) {
      const expected = phone.startsWith("01") ? "254112345678" : "254712345678";
      assert.equal(normalizeKenyanPhone(phone), expected, phone);
    }
  });

  it("allows the last name and email to be left out", () => {
    const result = normalizeMpesaDonation({firstName: "Jane", phone: "0712345678", amountKes: 10, code: "ABCDEFGHJK"});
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
