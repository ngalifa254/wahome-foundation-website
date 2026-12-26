const test = require("node:test");
const assert = require("node:assert/strict");
const {
  GroupRegistrationError,
  normalizeGroupRegistration,
} = require("../lib/raceGroupRegistration.js");

/**
 * Builds one valid participant row.
 * @param {object} overrides Fields to change.
 * @return {object} The participant row.
 */
function participant(overrides = {}) {
  return {
    participantName: "Jane Runner",
    participantAge: 30,
    gender: "female",
    raceCategory: "10k",
    registrationTier: "Regular",
    ...overrides,
  };
}

/**
 * Builds a valid submission payload.
 * @param {object} overrides Fields to change.
 * @return {object} The payload.
 */
function submission(overrides = {}) {
  return {
    submissionId: "11111111-2222-3333-4444-555555555555",
    groupName: "Nanyuki Runners",
    contactName: "Grace Contact",
    contactEmail: "grace@example.com",
    contactPhone: "+254712345678",
    contactIsRunning: false,
    participants: Array.from({length: 5}, () => participant()),
    permissionConfirmed: true,
    privacyNoticeAccepted: true,
    futureEventUpdates: false,
    paymentMethod: "mpesa",
    ...overrides,
  };
}

/**
 * Collects the field faults a payload produces.
 * @param {object} payload The submission payload.
 * @return {object[]} The faults.
 */
function faults(payload) {
  try {
    normalizeGroupRegistration(payload);
    return [];
  } catch (error) {
    assert.ok(error instanceof GroupRegistrationError, "expected a group error");
    return error.errors;
  }
}

test("a valid group of five is accepted and priced by the server", () => {
  const result = normalizeGroupRegistration(submission());
  assert.equal(result.participants.length, 5);
  assert.equal(result.currency, "KES");
  assert.equal(result.subtotal, 2500);
  assert.equal(result.discount, 250);
  assert.equal(result.total, 2250);
  assert.equal(result.shares.reduce((sum, share) => sum + share, 0), 2250);
});

test("four participants are rejected and five accepted", () => {
  const tooFew = faults(submission({
    participants: Array.from({length: 4}, () => participant()),
  }));
  assert.ok(tooFew.some((fault) => fault.field === "participants" &&
    /at least 5/.test(fault.message)));
  assert.equal(faults(submission()).length, 0);
});

test("fifty-one participants are rejected", () => {
  const tooMany = faults(submission({
    participants: Array.from({length: 51}, () => participant()),
  }));
  assert.ok(tooMany.some((fault) => /at most 50/.test(fault.message)));
});

test("a PayPal group is priced in dollars", () => {
  const result = normalizeGroupRegistration(submission({
    paymentMethod: "paypal",
    participants: [
      participant(), participant(), participant(),
      participant({registrationTier: "VIP"}),
      participant({registrationTier: "VIP"}),
    ],
  }));
  assert.equal(result.currency, "USD");
  assert.equal(result.total, 31.5);
  assert.deepEqual(result.shares, [4.5, 4.5, 4.5, 9, 9]);
});

test("a tampered price, discount or total in the payload is ignored", () => {
  const result = normalizeGroupRegistration(submission({
    subtotal: 1,
    discount: 9999,
    total: 1,
    amount: 1,
    shares: [1, 1, 1, 1, 1],
    price: 1,
  }));
  assert.equal(result.subtotal, 2500);
  assert.equal(result.discount, 250);
  assert.equal(result.total, 2250);
  assert.deepEqual(result.shares, [450, 450, 450, 450, 450]);
});

test("a fault names the exact row and field", () => {
  const found = faults(submission({
    participants: [
      participant(),
      participant({participantName: "x"}),
      participant({participantAge: 200}),
      participant({gender: "other"}),
      participant({registrationTier: "Free"}),
    ],
  }));
  assert.deepEqual(
    found.map((fault) => [fault.index, fault.field]),
    [
      [1, "participantName"],
      [2, "participantAge"],
      [3, "gender"],
      [4, "registrationTier"],
    ],
  );
});

test("every bad row is reported at once, not just the first", () => {
  const found = faults(submission({
    participants: Array.from({length: 5}, () => participant({gender: ""})),
  }));
  assert.equal(found.filter((fault) => fault.field === "gender").length, 5);
});

test("a free school place cannot be put in a group", () => {
  const found = faults(submission({
    participants: [
      participant({registrationTier: "Beneficiary school student"}),
      participant(), participant(), participant(), participant(),
    ],
  }));
  assert.ok(found.some((fault) => fault.index === 0 &&
    /registered separately/.test(fault.message)));
});

test("the children's category requires a participant under eighteen", () => {
  const found = faults(submission({
    participants: [
      participant({raceCategory: "children_fun_run", participantAge: 25}),
      participant(), participant(), participant(), participant(),
    ],
  }));
  assert.ok(found.some((fault) => fault.index === 0 &&
    fault.field === "raceCategory" && /under 18/.test(fault.message)));
});

test("a group with a minor needs guardian consent", () => {
  const withMinor = submission({
    participants: [
      participant({participantAge: 12, raceCategory: "children_fun_run"}),
      participant(), participant(), participant(), participant(),
    ],
  });
  assert.ok(faults(withMinor).some(
    (fault) => fault.field === "guardianConsentConfirmed",
  ));
  const consented = normalizeGroupRegistration({
    ...withMinor,
    guardianConsentConfirmed: true,
  });
  assert.equal(consented.participants[0].participantIsMinor, true);
});

test("an adults-only group does not need guardian consent", () => {
  assert.equal(faults(submission()).length, 0);
});

test("permission and privacy confirmations are required", () => {
  assert.ok(faults(submission({permissionConfirmed: false})).some(
    (fault) => fault.field === "permissionConfirmed",
  ));
  assert.ok(faults(submission({privacyNoticeAccepted: false})).some(
    (fault) => fault.field === "privacyNoticeAccepted",
  ));
});

test("contact details are validated", () => {
  const found = faults(submission({
    contactName: "",
    contactEmail: "not-an-email",
    contactPhone: "123",
  }));
  assert.deepEqual(
    found.map((fault) => fault.field),
    ["contactName", "contactEmail", "contactPhone"],
  );
  assert.ok(found.every((fault) => fault.index === null));
});

test("the group name is optional but validated when given", () => {
  assert.equal(normalizeGroupRegistration(
    submission({groupName: "   "}),
  ).groupName, null);
  assert.equal(normalizeGroupRegistration(
    submission({groupName: undefined}),
  ).groupName, null);
  assert.ok(faults(submission({groupName: "x"})).some(
    (fault) => fault.field === "groupName",
  ));
});

test("per-participant contact details are optional but validated", () => {
  const result = normalizeGroupRegistration(submission({
    participants: [
      participant({contactEmail: "RUNNER@Example.COM", contactPhone: "+254700111222"}),
      participant({contactEmail: "  "}),
      participant(), participant(), participant(),
    ],
  }));
  assert.equal(result.participants[0].contactEmail, "runner@example.com");
  assert.equal(result.participants[1].contactEmail, null);
  assert.equal(result.participants[2].contactPhone, null);

  assert.ok(faults(submission({
    participants: [
      participant({contactEmail: "bad"}),
      participant(), participant(), participant(), participant(),
    ],
  })).some((fault) => fault.index === 0 && fault.field === "contactEmail"));
});

test("a submission id is required so a retry can be recognised", () => {
  assert.ok(faults(submission({submissionId: ""})).some(
    (fault) => fault.field === "submissionId",
  ));
  assert.ok(faults(submission({submissionId: "short"})).some(
    (fault) => fault.field === "submissionId",
  ));
  assert.ok(faults(submission({submissionId: "has spaces in it!!"})).some(
    (fault) => fault.field === "submissionId",
  ));
});

test("the payment method decides the currency and must be valid", () => {
  assert.equal(normalizeGroupRegistration(submission()).currency, "KES");
  assert.ok(faults(submission({paymentMethod: "bitcoin"})).some(
    (fault) => fault.field === "paymentMethod",
  ));
});

test("participants must be a list", () => {
  assert.ok(faults(submission({participants: "five"})).some(
    (fault) => fault.field === "participants",
  ));
});
