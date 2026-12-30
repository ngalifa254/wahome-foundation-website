/*
 * The starter event sponsors, and the one-time write that puts them in place.
 *
 * This used to run inside listEventSponsors, so reading the sponsor list wrote
 * to Firestore. docs/rbac-audit.md flagged it: once sponsors.view and
 * sponsors.edit are separate permissions, a read-only account would still have
 * triggered a write. The seeding is a migration, not a read, so it lives here
 * and is run by scripts/seed-event-sponsors.cjs instead.
 *
 * Production has already seeded - dashboardSettings/eventSponsors exists - so
 * running it there is a no-op. It matters for a fresh project and for the
 * emulator, which is why it is kept rather than deleted.
 */
import {FieldValue, type Firestore} from "firebase-admin/firestore";

/** The three entries the dashboard started life with. */
export const DEFAULT_EVENT_SPONSORS = [
  {
    id: "SP-01",
    companyName: "Autism Allies Kenya",
    contactPerson: "Dr. Sarah Kimani",
    email: "sarah@autismallies.co.ke",
    amount: 100000,
    status: "Confirmed",
    logoSubmitted: true,
  },
  {
    id: "SP-02",
    companyName: "Coffee Bench Nanyuki",
    contactPerson: "Peter Njuguna",
    email: "info@coffeebench.co.ke",
    amount: 50000,
    status: "Confirmed",
    logoSubmitted: true,
  },
  {
    id: "SP-03",
    companyName: "Laikipia Heights Resort",
    contactPerson: "Grace Wamae",
    email: "management@laikipiaheights.com",
    amount: 25000,
    status: "Pledged",
    logoSubmitted: false,
  },
] as const;

/** What the seed did, so a script can report it. */
export interface EventSponsorSeedResult {
  /** Whether this call performed the seed. */
  readonly seeded: boolean;
  /** How many sponsor documents it wrote. */
  readonly written: number;
}

/**
 * Seeds the starter sponsors once, if they have never been seeded.
 *
 * Idempotent: the marker document decides, exactly as it did inside the list
 * callable, so a second run writes nothing and an already-seeded project is
 * left alone.
 * @param {Firestore} db The Firestore instance.
 * @param {string} eventSlug The event the sponsors belong to.
 * @return {Promise<EventSponsorSeedResult>} What the call did.
 */
export async function ensureEventSponsorSeed(
  db: Firestore,
  eventSlug: string,
): Promise<EventSponsorSeedResult> {
  const sponsorsRef = db.collection("eventSponsors");
  const sponsorSetupRef = db.doc("dashboardSettings/eventSponsors");
  return db.runTransaction(async (transaction) => {
    const setup = await transaction.get(sponsorSetupRef);
    if (setup.exists) return {seeded: false, written: 0};
    const currentSponsors = await transaction.get(sponsorsRef.limit(1));
    transaction.set(
      sponsorSetupRef, {initializedAt: FieldValue.serverTimestamp()});
    // Migrate the dashboard's existing starter entries only once.
    if (currentSponsors.empty) {
      for (const sponsor of DEFAULT_EVENT_SPONSORS) {
        transaction.set(sponsorsRef.doc(sponsor.id), {
          ...sponsor,
          eventSlug,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      return {seeded: true, written: DEFAULT_EVENT_SPONSORS.length};
    }
    return {seeded: true, written: 0};
  });
}
