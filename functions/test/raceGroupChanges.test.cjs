const test = require("node:test");
const assert = require("node:assert/strict");
const {
  MpesaCodeReusedError,
  WithdrawalError,
  assertMpesaCodeUnused,
  groupFingerprint,
  groupHandConfirmRefusal,
  isLiveMember,
  previewMemberWithdrawal,
} = require("../lib/raceGroupChanges.js");
const {
  normalizeMpesaTransactionCode,
} = require("../lib/fieldValidation.js");

/**
 * Builds a list of group members.
 * @param {string[]} tiers Each member's tier.
 * @return {object[]} The members, with ids m0, m1 and so on.
 */
function members(tiers) {
  return tiers.map((registrationTier, index) => ({
    id: `m${index}`,
    registrationTier,
  }));
}

const fiveRegular = members(["Regular", "Regular", "Regular", "Regular", "Regular"]);

/**
 * Previews withdrawing a member from a pending group of five Regulars.
 * @param {object} overrides Fields to change.
 * @return {object} The preview.
 */
function preview(overrides = {}) {
  return previewMemberWithdrawal({
    members: fiveRegular,
    memberId: "m0",
    currency: "KES",
    currentTotal: 2250,
    paymentStatus: "pending",
    ...overrides,
  });
}

test("a pending group is re-priced when a member withdraws", () => {
  const result = preview();
  assert.equal(result.groupHasPaid, false);
  assert.equal(result.previousCount, 5);
  assert.equal(result.newCount, 4);
  assert.equal(result.previousTotal, 2250);
  assert.equal(result.newTotal, 1800);
  assert.equal(result.repriced.subtotal, 2000);
  assert.equal(result.repriced.discount, 200);
  assert.equal(
    result.repriced.shares.reduce((sum, share) => sum + share, 0),
    1800,
  );
});

test("a pending group keeps the ten percent below the minimum", () => {
  // Five down to four is already below the minimum of five.
  assert.equal(preview().repriced.discount, 200);

  // And further still: two members keep the discount too.
  const twoLeft = previewMemberWithdrawal({
    members: members(["Regular", "Regular", "Regular"]),
    memberId: "m0",
    currency: "KES",
    currentTotal: 1350,
    paymentStatus: "pending",
  });
  assert.equal(twoLeft.newCount, 2);
  assert.equal(twoLeft.repriced.subtotal, 1000);
  assert.equal(twoLeft.repriced.discount, 100);
  assert.equal(twoLeft.newTotal, 900);
});

test("a paid group keeps its total and the share stays in the money", () => {
  const result = preview({paymentStatus: "verified"});
  assert.equal(result.groupHasPaid, true);
  assert.equal(result.previousCount, 5);
  assert.equal(result.newCount, 4, "the head count drops");
  assert.equal(result.previousTotal, 2250);
  assert.equal(result.newTotal, 2250, "the money received is unchanged");
  assert.equal(result.repriced, null, "a paid group is never re-priced");
});

test("the last remaining member cannot be withdrawn", () => {
  const soleMember = [{id: "m0", registrationTier: "Regular"}];
  for (const paymentStatus of ["pending", "verified"]) {
    assert.throws(
      () => previewMemberWithdrawal({
        members: soleMember,
        memberId: "m0",
        currency: "KES",
        currentTotal: 450,
        paymentStatus,
      }),
      (error) => error instanceof WithdrawalError &&
        error.reason === "last-member" &&
        /Cancel the whole group/.test(error.message),
    );
  }
});

test("withdrawn members do not block the last-member rule", () => {
  // Four of five already withdrawn: the fifth is the last one standing.
  const mostlyWithdrawn = fiveRegular.map((member, index) => ({
    ...member,
    memberStatus: index === 4 ? "active" : "withdrawn",
  }));
  assert.throws(
    () => previewMemberWithdrawal({
      members: mostlyWithdrawn,
      memberId: "m4",
      currency: "KES",
      currentTotal: 450,
      paymentStatus: "pending",
    }),
    (error) => error.reason === "last-member",
  );
});

test("a member who is not in the group, or already gone, is refused", () => {
  assert.throws(
    () => preview({memberId: "nobody"}),
    (error) => error.reason === "not-a-member",
  );
  const withdrawn = fiveRegular.map((member, index) =>
    index === 0 ? {...member, memberStatus: "withdrawn"} : member);
  assert.throws(
    () => previewMemberWithdrawal({
      members: withdrawn,
      memberId: "m0",
      currency: "KES",
      currentTotal: 1800,
      paymentStatus: "pending",
    }),
    (error) => error.reason === "already-withdrawn",
  );
});

test("withdrawn and cancelled members are not live", () => {
  assert.equal(isLiveMember({id: "a", registrationTier: "Regular"}), true);
  assert.equal(isLiveMember({memberStatus: "withdrawn"}), false);
  assert.equal(isLiveMember({registrationStatus: "cancelled"}), false);
});

test("the fingerprint changes when the group changes", () => {
  const base = {memberIds: ["a", "b", "c"], total: 2250, paymentStatus: "pending"};
  const unchanged = groupFingerprint(base);
  assert.equal(groupFingerprint({...base, memberIds: ["c", "b", "a"]}), unchanged,
    "member order must not matter");

  assert.notEqual(groupFingerprint({...base, memberIds: ["a", "b"]}), unchanged,
    "losing a member must change it");
  assert.notEqual(groupFingerprint({...base, total: 1800}), unchanged,
    "a new total must change it");
  assert.notEqual(groupFingerprint({...base, paymentStatus: "verified"}), unchanged,
    "becoming paid must change it");
  assert.notEqual(
    groupFingerprint({...base, memberIds: ["a", "b", "d"]}), unchanged,
    "swapping a member must change it");
});

test("a preview carries the fingerprint of the state it was taken from", () => {
  const result = preview();
  assert.equal(result.fingerprint, groupFingerprint({
    memberIds: fiveRegular.map((member) => member.id),
    total: 2250,
    paymentStatus: "pending",
  }));
  // The saved state is compared against this, so a group that has since
  // changed produces a different value and the save is abandoned.
  const afterAnotherWithdrawal = groupFingerprint({
    memberIds: ["m1", "m2", "m3", "m4"],
    total: 1800,
    paymentStatus: "pending",
  });
  assert.notEqual(afterAnotherWithdrawal, result.fingerprint);
});

test("an M-Pesa code is trimmed and upper-cased", () => {
  assert.equal(normalizeMpesaTransactionCode("  qlj7h2k9p1 "), "QLJ7H2K9P1");
  assert.equal(normalizeMpesaTransactionCode("ABC1234567"), "ABC1234567");
});

test("an M-Pesa code must be ten characters", () => {
  for (const bad of ["", "SHORT", "WAYTOOLONGCODE123", "ABC 123456", null, 42]) {
    assert.throws(
      () => normalizeMpesaTransactionCode(bad),
      /10-character M-Pesa confirmation code/,
    );
  }
});

test("the same M-Pesa code cannot confirm two groups", () => {
  const owner = {groupId: "group-a", groupReference: "MFM-G-1111"};
  assert.throws(
    () => assertMpesaCodeUnused(owner, "group-b"),
    (error) => error instanceof MpesaCodeReusedError &&
      error.ownerGroupId === "group-a" &&
      /MFM-G-1111/.test(error.message) &&
      /cannot confirm two groups/.test(error.message),
  );
});

test("an unused M-Pesa code is accepted", () => {
  assert.doesNotThrow(() => assertMpesaCodeUnused(null, "group-b"));
  assert.doesNotThrow(() => assertMpesaCodeUnused(undefined, "group-b"));
});

test("re-confirming the same group with the same code is a retry", () => {
  // Not a second payment: the same group and the same code may run again.
  assert.doesNotThrow(() => assertMpesaCodeUnused(
    {groupId: "group-a", groupReference: "MFM-G-1111"},
    "group-a",
  ));
});

/*
 * Confirming by hand: a PayPal group never can be.
 *
 * A staff member cannot see a PayPal payment from the register, so letting
 * them tick one off records money that may never have arrived. The register
 * and the callable read this one rule.
 */
test("an M-Pesa group pending payment can be confirmed by hand", () => {
  assert.equal(groupHandConfirmRefusal({
    paymentMethod: "mpesa",
    paymentStatus: "pending",
    registrationStatus: "active",
  }), "");
});

test("a group with no method recorded is treated as M-Pesa", () => {
  assert.equal(groupHandConfirmRefusal({paymentStatus: "pending"}), "");
});

test("a PayPal group is refused, and the refusal names the route", () => {
  const refusal = groupHandConfirmRefusal({
    paymentMethod: "paypal",
    paymentStatus: "pending",
    registrationStatus: "active",
  });
  assert.match(refusal, /cannot be confirmed by hand/);
  assert.match(refusal, /reconciliation tools/);
});

test("a group whose provider is PayPal is refused too", () => {
  // The method may say mpesa while the money actually came through PayPal.
  const refusal = groupHandConfirmRefusal({
    paymentMethod: "mpesa",
    paymentProvider: "paypal",
    paymentStatus: "pending",
  });
  assert.match(refusal, /cannot be confirmed by hand/);
});

test("a PayPal group with no order open is still refused", () => {
  // Refusing only while an order exists would leave a window in which a
  // PayPal group could be ticked off by hand.
  assert.match(groupHandConfirmRefusal({
    paymentMethod: "paypal",
    paymentStatus: "pending",
  }), /cannot be confirmed by hand/);
});

test("a cancelled group is refused before anything else", () => {
  assert.equal(groupHandConfirmRefusal({
    paymentMethod: "mpesa",
    paymentStatus: "pending",
    registrationStatus: "cancelled",
  }), "This group has been cancelled.");
});

test("a group already paid is refused, so it cannot be confirmed twice", () => {
  assert.match(groupHandConfirmRefusal({
    paymentMethod: "mpesa",
    paymentStatus: "verified",
  }), /already confirmed/);
});
