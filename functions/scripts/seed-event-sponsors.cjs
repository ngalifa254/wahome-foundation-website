/* eslint-disable max-len */
/*
 * Runs the starter-sponsor seed that used to live inside listEventSponsors.
 *
 * Reading the sponsor list wrote to Firestore, which docs/rbac-audit.md
 * flagged: once sponsors.view and sponsors.edit are separate, a read-only
 * account would still have triggered a write. The seed is a one-time
 * migration, so it runs from here instead.
 *
 * Production has already seeded - dashboardSettings/eventSponsors exists - so
 * running it there writes nothing. It matters for a fresh project and for the
 * emulator.
 *
 *   Dry run:  node functions/scripts/seed-event-sponsors.cjs --project wahome-foundation-dev
 *   Apply:    node functions/scripts/seed-event-sponsors.cjs --project wahome-foundation-dev --apply --confirm wahome-foundation-dev
 */
const {ensureEventSponsorSeed, DEFAULT_EVENT_SPONSORS} = require("../lib/eventSponsorSeed.js");
const {resolveTarget} = require("./rbac-target.cjs");

const EVENT_SLUG = "miles-for-minds-2027";
const {db, apply} = resolveTarget({script: "seed-event-sponsors.cjs"});

/**
 * Seeds the starter sponsors, or reports that they are already in place.
 * @return {Promise<void>} Resolves when the run is finished.
 */
async function main() {
  const marker = await db.doc("dashboardSettings/eventSponsors").get();
  if (marker.exists) {
    console.log("Already seeded: dashboardSettings/eventSponsors exists. Nothing to do.");
    return;
  }

  const existing = await db.collection("eventSponsors").limit(1).get();
  if (!existing.empty) {
    console.log("eventSponsors already holds records, so only the marker would be written.");
  } else {
    console.log(`Would write ${DEFAULT_EVENT_SPONSORS.length} starter sponsors and the marker:`);
    for (const sponsor of DEFAULT_EVENT_SPONSORS) {
      console.log(`  + eventSponsors/${sponsor.id}  ${sponsor.companyName}  KES ${sponsor.amount}  ${sponsor.status}`);
    }
  }

  if (!apply) {
    console.log("");
    console.log("Dry run: nothing was written. Re-run with --apply --confirm <projectId> to write.");
    return;
  }

  const result = await ensureEventSponsorSeed(db, EVENT_SLUG);
  console.log("");
  console.log(result.seeded ? `Seeded. ${result.written} sponsor document${result.written === 1 ? "" : "s"} written.` : "Nothing to do; it was already seeded.");
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
