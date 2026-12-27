const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {
  SPONSORSHIP_PACKAGES,
  formatSponsorshipUsd,
  getSponsorshipPackage,
  packageTakesRecurrence,
  recurrenceLabel,
  sponsorshipPledgeFields,
} = require("../lib/sponsorshipPackages.js");

/*
 * The sponsorship package list is the only place a sponsorship price lives.
 * These tests pin the figures themselves, and then the one rule that matters
 * about them: the amount stored on an enquiry comes from the package and from
 * nothing the browser sent.
 */

describe("the shared sponsorship package list", () => {
  it("is the sole price map for every package", () => {
    assert.deepEqual(
      SPONSORSHIP_PACKAGES.map((item) => [item.id, item.amountUsd]),
      [
        ["title", 5000],
        ["gold", 2000],
        ["silver", 1000],
        ["water_station", 500],
        ["community", 200],
      ],
    );
  });

  it("offers five packages, every one of them priced", () => {
    assert.equal(SPONSORSHIP_PACKAGES.length, 5);
    for (const item of SPONSORSHIP_PACKAGES) {
      assert.equal(typeof item.amountUsd, "number");
      assert.ok(item.amountUsd > 0, `${item.id} has no price`);
    }
  });

  it("no longer offers the in-kind or undecided choices", () => {
    assert.equal(getSponsorshipPackage("in_kind"), null);
    assert.equal(getSponsorshipPackage("undecided"), null);
  });

  it("names every package exactly once", () => {
    const ids = SPONSORSHIP_PACKAGES.map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length);
    const names = SPONSORSHIP_PACKAGES.map((item) => item.name);
    assert.equal(new Set(names).size, names.length);
  });

  it("makes only the Title Sponsor exclusive", () => {
    const exclusive = SPONSORSHIP_PACKAGES.filter((item) => item.exclusive);
    assert.deepEqual(exclusive.map((item) => item.id), ["title"]);
  });

  it("gives every package benefit text for its card", () => {
    for (const item of SPONSORSHIP_PACKAGES) {
      assert.ok(item.description.length > 10, `${item.id} has no description`);
      assert.ok(item.name.length > 0, `${item.id} has no name`);
    }
  });

  it("does not offer a package the form cannot show", () => {
    assert.equal(getSponsorshipPackage("platinum"), null);
    assert.equal(getSponsorshipPackage(""), null);
    assert.equal(getSponsorshipPackage(undefined), null);
    assert.equal(getSponsorshipPackage(5000), null);
    assert.equal(getSponsorshipPackage({id: "title"}), null);
  });
});

describe("the amount stored for a sponsorship pledge", () => {
  it("comes from the package and ignores any amount the browser sends", () => {
    for (const [id, amountUsd] of [
      ["title", 5000], ["gold", 2000], ["silver", 1000],
      ["water_station", 500], ["community", 200],
    ]) {
      const fields = sponsorshipPledgeFields(id, "one_time");
      assert.equal(fields.pledgedAmountUsd, amountUsd);
      assert.equal(fields.pledgeCurrency, "USD");
      assert.equal(fields.packageId, id);
      assert.equal(fields.packageName, getSponsorshipPackage(id).name);
      // Nothing else is returned to be written, so a crafted request body
      // cannot smuggle a figure of its own onto the record.
      assert.deepEqual(Object.keys(fields).sort(), [
        "packageId", "packageName", "pledgeCurrency", "pledgedAmountUsd", "recurrence",
      ]);
    }
  });

  it("refuses a package this event does not offer", () => {
    for (const id of ["platinum", "in_kind", "undecided", ""]) {
      assert.throws(
        () => sponsorshipPledgeFields(id, "one_time"),
        /Choose one of the sponsorship packages/,
      );
    }
    assert.throws(() => sponsorshipPledgeFields(undefined, "one_time"), /package/);
  });
});

describe("how often a sponsor gives", () => {
  it("is asked of the four partner packages, and not of Title Sponsor", () => {
    assert.deepEqual(
      SPONSORSHIP_PACKAGES.filter((item) => item.recurrenceApplies).map((item) => item.id),
      ["gold", "silver", "water_station", "community"],
    );
    assert.equal(packageTakesRecurrence("title"), false);
    assert.equal(packageTakesRecurrence("platinum"), false);
  });

  it("cannot be made yearly on the Title Sponsor's one-time commitment", () => {
    // The form hides the question for it; a request that asks for a yearly
    // pledge anyway is normalised rather than trusted. This holds for a
    // staff edit in the dashboard as much as for the public form.
    assert.equal(sponsorshipPledgeFields("title", "every_year").recurrence, "one_time");
  });

  it("is kept where the visitor was actually asked", () => {
    assert.equal(sponsorshipPledgeFields("gold", "every_year").recurrence, "every_year");
    assert.equal(sponsorshipPledgeFields("gold", "one_time").recurrence, "one_time");
    // Anything the form would never send falls back to a one-time pledge.
    assert.equal(sponsorshipPledgeFields("gold", "monthly").recurrence, "one_time");
    assert.equal(sponsorshipPledgeFields("gold", undefined).recurrence, "one_time");
  });

  it("reads as plain words in the dashboard and the export", () => {
    assert.equal(recurrenceLabel("every_year"), "Every year");
    assert.equal(recurrenceLabel("one_time"), "One-time");
    assert.equal(recurrenceLabel(undefined), "One-time");
  });
});

describe("how a package price is written", () => {
  it("shows US dollars with thousands separators", () => {
    assert.equal(formatSponsorshipUsd(5000), "US$5,000");
    assert.equal(formatSponsorshipUsd(500), "US$500");
    assert.equal(formatSponsorshipUsd(200), "US$200");
  });

  it("writes nothing for an enquiry that records no amount", () => {
    // Not a package this event offers: an enquiry filed before packages
    // existed, which the dashboard still has to render.
    assert.equal(formatSponsorshipUsd(null), "");
  });
});
