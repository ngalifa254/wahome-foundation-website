const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {describe, it} = require("node:test");

/*
 * What submitSponsorInquiry promises about money and about repeats.
 *
 * Source-contract checks, in the same spirit as racePaypalAccess.test.cjs and
 * for the same reason: nothing in this suite loads index.js, which would
 * initialise firebase-admin, and filing an enquiry for real needs the
 * emulator. What is pinned here is the shape of the code: that the amount is
 * never read from the request, that a replayed submission cannot file a second
 * enquiry, and that an enquiry never carries a payment field.
 */

const source = fs.readFileSync(
  path.join(__dirname, "..", "src", "index.ts"),
  "utf8",
);

/**
 * Returns the source of one exported callable, up to the next export.
 * @param {string} name The exported callable name.
 * @return {string} The callable's source text.
 */
function callableSource(name) {
  const start = source.indexOf(`export const ${name} = onCall(`);
  assert.notEqual(start, -1, `${name} is no longer an onCall export`);
  const next = source.indexOf("\nexport ", start + 1);
  return source.slice(start, next === -1 ? source.length : next);
}

const submit = callableSource("submitSponsorInquiry");

describe("a sponsor enquiry's amount", () => {
  it("is set from the shared package list, not from the request", () => {
    assert.match(
      submit,
      /sponsorshipPledgeFields\(chosenPackage\.id, data\.recurrence\)/,
      "The pledge must be built from the looked-up package.",
    );
    assert.match(
      submit,
      /getSponsorshipPackage\(data\.sponsorshipPackage\)/,
      "The package must be looked up from the id the browser sent.",
    );
  });

  it("never reads an amount out of the request body", () => {
    for (const field of [
      "data.amount",
      "data.pledgedAmountUsd",
      "data.amountUsd",
      "data.price",
    ]) {
      assert.ok(
        !submit.includes(field),
        `submitSponsorInquiry must not read ${field}: the package is the ` +
        "price, and a browser that names its own figure must be ignored.",
      );
    }
  });

  it("refuses a package this event does not offer", () => {
    assert.match(
      submit,
      /if \(!chosenPackage\) \{\s*\n\s*throw new HttpsError\("invalid-argument"/,
      "An unknown package id must be refused outright.",
    );
    // The refusal has to come before anything is written, or an enquiry
    // could be filed with no package at all.
    assert.ok(
      submit.indexOf("if (!chosenPackage)") < submit.indexOf("inquiryFields"),
      "The package check must run before the enquiry fields are built.",
    );
  });
});

describe("a sponsor enquiry is a pledge, never a payment", () => {
  it("stores the figure under a name no report sums", () => {
    assert.match(
      submit,
      /\.\.\.pledge,/,
      "The pledge fields come from the shared module in one spread.",
    );
  });

  it("writes no payment field onto the enquiry", () => {
    // The fields an enquiry must never carry. Any one of them would let a
    // pledge be read, or reported, as money that has arrived.
    const start = submit.indexOf("const inquiryFields = {");
    assert.notEqual(start, -1, "inquiryFields is no longer built in one place");
    const fields = submit.slice(start, submit.indexOf("};", start));
    for (const field of [
      "paymentStatus",
      "paidAt",
      "paymentMethod",
      "paymentProvider",
      "paymentReceipt",
      "feeKes",
      "feeUsd",
    ]) {
      assert.ok(
        !fields.includes(field),
        `A sponsor enquiry must not store ${field}. An unfulfilled pledge is ` +
        "not money received.",
      );
    }
  });

  it("files the enquiry as new, for staff to follow up", () => {
    assert.match(submit, /status: "new",/);
  });

  it("accepts an enquiry with no message, because the package says enough", () => {
    assert.ok(
      !submit.includes("requiredText(data, \"supportMessage\""),
      "The message must not be required: the package is the enquiry.",
    );
    assert.match(
      submit,
      /const supportMessage = typeof supportMessageValue === "string" \?/,
      "A missing message must become an empty one, not a refusal.",
    );
  });
});

describe("a repeated sponsor submission", () => {
  it("is guarded by a submission id the browser supplies", () => {
    assert.match(
      submit,
      /const submissionId = typeof data\.submissionId === "string"/,
      "The guard id must be read from the request.",
    );
    assert.match(
      submit,
      /db\.collection\("sponsorInquirySubmissions"\)/,
      "The guard document belongs in its own collection.",
    );
  });

  it("returns the first enquiry instead of filing a second", () => {
    assert.match(
      submit,
      /if \(existing\.exists\) \{[\s\S]*?inquiryId: String\(existing\.data\(\)\?\.inquiryId \|\| ""\),[\s\S]*?duplicateSubmission: true,/,
      "A replay must return the enquiry it already filed.",
    );
  });

  it("creates the guard inside the transaction, so a race cannot file twice", () => {
    assert.match(
      submit,
      /return await db\.runTransaction\(async \(transaction\) => \{/,
      "The guard and the enquiry must be written together.",
    );
    assert.match(
      submit,
      /transaction\.create\(submissionRef, \{/,
      "create, not set: two submissions racing cannot both win.",
    );
    assert.ok(
      submit.indexOf("transaction.set(inquiryRef, inquiryFields)") <
        submit.indexOf("transaction.create(submissionRef"),
      "The enquiry and its guard are written in the same transaction.",
    );
  });

  it("still files an enquiry for a browser that sends no id", () => {
    assert.match(
      submit,
      /if \(!submissionId\) \{[\s\S]*?\.add\(inquiryFields\);/,
      "An older browser must still be able to enquire, unguarded as before.",
    );
  });
});

describe("billing details on a sponsor enquiry", () => {
  it("are kept only when an invoice was asked for", () => {
    assert.match(
      submit,
      /const needsInvoice = data\.needsInvoice === true;/,
      "The invoice request must be an explicit true.",
    );
    assert.match(
      submit,
      /const billingOrganization = needsInvoice \?\s*\n\s*requiredText\(data, "billingOrganization", 150\) :\s*\n\s*null;/,
      "A billing organisation is required when an invoice is, and null when not.",
    );
    assert.match(
      submit,
      /const billingEmail = needsInvoice \? validateEmail\(data\.billingEmail\) : null;/,
      "A billing email must pass the same validator as every other address.",
    );
  });
});

describe("what the dashboard is given back", () => {
  const list = callableSource("listSponsorInquiries");

  it("carries the package, the pledge and the billing details", () => {
    for (const field of [
      "packageId",
      "packageName",
      "pledgedAmountUsd",
      "recurrence",
      "needsInvoice",
      "billingOrganization",
      "billingEmail",
    ]) {
      assert.ok(list.includes(`${field}:`), `listSponsorInquiries omits ${field}`);
    }
  });

  it("shows an enquiry filed before packages existed as having none", () => {
    // Older records carry no package. They must come back as an empty id and
    // a null amount so the dashboard can say "Not recorded" rather than
    // invent a package, or a pledge of zero, for a record that never had one.
    assert.match(
      list,
      /packageId: typeof data\.packageId === "string" \? data\.packageId : "",/,
    );
    assert.match(
      list,
      /pledgedAmountUsd: typeof data\.pledgedAmountUsd === "number" &&\s*\n\s*Number\.isFinite\(data\.pledgedAmountUsd\) \? data\.pledgedAmountUsd : null,/,
    );
  });
});

describe("a staff correction to a sponsor enquiry", () => {
  const update = callableSource("updateSponsorInquiry");

  it("may move the enquiry to another package", () => {
    assert.match(
      update,
      /const chosenPackage = getSponsorshipPackage\(packageValue\);/,
      "A staff edit must look the package up in the shared list.",
    );
    assert.match(
      update,
      /packageFields = sponsorshipPledgeFields\(chosenPackage\.id, recurrenceValue\);/,
      "The new amount must be built by the same function the public form uses.",
    );
  });

  it("sets the amount from the package, never from the request", () => {
    for (const field of [
      "data.pledgedAmountUsd",
      "data.amount",
      "data.amountUsd",
      "data.pledgeCurrency",
    ]) {
      assert.ok(
        !update.includes(field),
        `updateSponsorInquiry must not read ${field}. Staff choose a ` +
        "package; the figure that goes with it is not theirs to type.",
      );
    }
  });

  it("refuses a package this event does not offer", () => {
    assert.match(
      update,
      /if \(!chosenPackage\) \{\s*\n\s*throw new HttpsError\("invalid-argument"/,
    );
  });

  it("records who changed the package and when", () => {
    assert.match(
      update,
      /if \(stored\.packageId !== chosenPackage\.id\) \{\s*\n\s*packageFields\.packageChangedAt = FieldValue\.serverTimestamp\(\);\s*\n\s*packageFields\.packageChangedBy = uid;/,
      "A changed figure nobody can account for is worse than no figure.",
    );
    assert.match(update, /updatedBy: uid,/);
    assert.match(update, /updatedAt: FieldValue\.serverTimestamp\(\),/);
  });

  it("validates a corrected billing email like any other address", () => {
    assert.match(update, /if \(billingEmailValue\) validateEmail\(billingEmailValue\);/);
  });
});
