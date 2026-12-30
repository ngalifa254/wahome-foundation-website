/* eslint-disable max-len */
/*
 * Gives every existing admin a roles array alongside its role field, and fills
 * in an email or display name the record is missing from Firebase Auth.
 *
 *   staff      ->  roles: ["staff-legacy"]
 *   superadmin ->  roles: ["superadmin"]
 *
 * The role field is left exactly as it is. Nothing reads roles in preference to
 * a role of "superadmin", and an account with no roles array still resolves
 * through the legacy field, so this migration changes nobody's access either
 * before or after it runs. It can be run twice with no effect, and it can be
 * left unrun indefinitely.
 *
 * The email and display name are a separate, smaller job. An admin record
 * created by hand in the Firebase console usually holds only a role, which
 * leaves the team list and this script's own output with nothing to call the
 * person - one of the three superadmins is in exactly that state. Firebase Auth
 * knows both, so they are copied across. A stored value is never overwritten,
 * and a record whose role is unrecognized is not written to at all.
 *
 * A dry run is the default and prints the full list, grouped by the role each
 * account would get, with every field that would be filled in. Nothing is
 * written without --apply, and --apply needs the project named a second time
 * with --confirm.
 *
 * It also checks the superadmins against EXPECTED_SUPERADMINS below and
 * refuses to apply if they do not match, because who holds superadmin is a
 * fact about the team that should be confirmed by eye before anything is
 * written. The check grants and revokes nothing: a role field is never changed
 * by this script.
 *
 *   Dry run:  node functions/scripts/migrate-admin-roles.cjs --project wahome-foundation-dev
 *   Apply:    node functions/scripts/migrate-admin-roles.cjs --project wahome-foundation-dev --apply --confirm wahome-foundation-dev
 */
const {getAuth} = require("firebase-admin/auth");
const {planAdminRoleMigration, checkExpectedSuperadmins, migrationUpdateFor} = require("../lib/adminRoleMigration.js");
const {resolveTarget} = require("./rbac-target.cjs");

/*
 * The three accounts that should hold the superadmin role, matched on uid and
 * nothing else. The labels are for this script's output and are never matched
 * against: one of these records carries no email in Firestore at all, emails
 * change, and a substring match on a name is a guess. The uid is both the
 * admins/{uid} document id and the Firebase Auth uid, and it does not change.
 */
const EXPECTED_SUPERADMINS = [
  {uid: "AK2Ss4JXx3OPaOUcnRg8QMBxGBj1", label: "wilson@autismallies.com"},
  {uid: "eIqfXf3azdRgwK9hD9LVJLvmePn2", label: "gnganga@gsdkenya.com (George)"},
  {uid: "St78gEdQaxffmkIlp3p6Z5l8sxn2", label: "wwanjeri@gmail.com (no email on the Firestore record)"},
];

const {db, apply} = resolveTarget({script: "migrate-admin-roles.cjs"});

/**
 * Reads each account's Firebase Auth email and name, in batches of 100.
 *
 * A lookup failure is logged and otherwise ignored: a migration that cannot
 * reach Auth should still write the roles arrays, which are the point.
 * @param {string[]} uids The admin document ids.
 * @return {Promise<Map<string, object>>} Auth details by uid.
 */
async function readAuthDetails(uids) {
  const details = new Map();
  if (uids.length === 0) return details;
  const auth = getAuth();
  for (let start = 0; start < uids.length; start += 100) {
    const identifiers = uids.slice(start, start + 100).map((uid) => ({uid}));
    try {
      const {users} = await auth.getUsers(identifiers);
      for (const user of users) {
        details.set(user.uid, {email: user.email, displayName: user.displayName});
      }
    } catch (error) {
      console.error(`  (could not read Firebase Auth for ${identifiers.length} accounts: ${error instanceof Error ? error.message : "unknown error"})`);
    }
  }
  return details;
}

/**
 * Prints one group of the plan.
 * @param {string} heading The group's title.
 * @param {object[]} entries The plan entries in the group.
 * @param {boolean} writing Whether changes are being written.
 * @return {void}
 */
function printGroup(heading, entries, writing) {
  console.log(`${heading} (${entries.length})`);
  if (entries.length === 0) {
    console.log("  none");
    console.log("");
    return;
  }
  for (const entry of entries) {
    const mark = entry.status === "current" ? "=" : writing ? "+" : "~";
    console.log(`  ${mark} ${entry.label}`);
    console.log(`      ${entry.id}`);
    console.log(`      role: ${JSON.stringify(entry.currentRole)} (unchanged)`);
    if (entry.rolesStatus === "current") {
      console.log(`      roles: ${JSON.stringify(entry.existingRoles)} - already correct`);
    } else {
      console.log(`      roles: ${JSON.stringify(entry.existingRoles)} -> ${JSON.stringify(entry.wantedRoles)}`);
    }
    if (entry.fills.email !== undefined) {
      console.log(`      email: (missing) -> ${JSON.stringify(entry.fills.email)}  [from Firebase Auth]`);
    }
    if (entry.fills.displayName !== undefined) {
      console.log(`      displayName: (missing) -> ${JSON.stringify(entry.fills.displayName)}  [from Firebase Auth]`);
    }
  }
  console.log("");
}

/**
 * Prints, and optionally applies, the roles array every admin should carry.
 * @return {Promise<void>} Resolves when the run is finished.
 */
async function main() {
  const snapshot = await db.collection("admins").get();
  if (snapshot.empty) {
    console.log("No admins/{uid} documents found. Nothing to migrate.");
    return;
  }

  const records = snapshot.docs.map((document) => ({id: document.id, ...document.data()}));
  const authDetails = await readAuthDetails(records.map((record) => record.id));
  const plan = planAdminRoleMigration(records, authDetails);

  printGroup("SUPERADMIN", plan.superadmins, apply);
  printGroup("STAFF-LEGACY", plan.staffLegacy, apply);
  if (plan.unrecognized.length > 0) {
    console.log(`UNRECOGNIZED (${plan.unrecognized.length}) - left untouched, these accounts resolve to no permissions`);
    for (const entry of plan.unrecognized) {
      console.log(`  ! ${entry.label}`);
      console.log(`      ${entry.id}`);
      console.log(`      role: ${JSON.stringify(entry.currentRole)} is neither "staff" nor "superadmin"`);
    }
    console.log("");
  }

  const check = checkExpectedSuperadmins(plan, EXPECTED_SUPERADMINS);
  console.log("Superadmin check (matched on uid)");
  for (const item of EXPECTED_SUPERADMINS) {
    const held = check.matched.some((entry) => entry.uid === item.uid);
    console.log(`  ${held ? "ok  " : "MISS"} ${item.uid}  ${item.label}`);
  }
  for (const item of check.missing) {
    console.log(item.present === "absent" ?
      `  MISSING: ${item.expected.uid} has no admins/{uid} document at all` :
      `  MISSING: ${item.expected.uid} holds role ${JSON.stringify(item.actualRole)}, not superadmin`);
  }
  for (const entry of check.unexpected) {
    console.log(`  UNEXPECTED: ${entry.id} (${entry.label}) holds superadmin but is not on the expected list`);
  }
  console.log(`  result: ${check.ok ? "exactly the three expected accounts" : "does NOT match the expected list"}`);
  console.log("");

  const alreadyCurrent = plan.entries.length - plan.toChange.length - plan.unrecognized.length;
  console.log(`${snapshot.size} admin record${snapshot.size === 1 ? "" : "s"}: ${plan.toChange.length} to change, ${alreadyCurrent} already current, ${plan.unrecognized.length} unrecognized.`);
  if (plan.toFill.length > 0) {
    console.log(`${plan.toFill.length} record${plan.toFill.length === 1 ? "" : "s"} would have an email or display name filled in from Firebase Auth.`);
  }

  if (!apply) {
    console.log("");
    console.log("Dry run: nothing was written. Re-run with --apply --confirm <projectId> to write.");
    return;
  }

  if (!check.ok) {
    console.log("");
    console.error("Refusing to apply: the superadmins on this project are not the three expected ones.");
    console.error("Check the list above. Fix the role fields, or edit EXPECTED_SUPERADMINS, then run again.");
    process.exit(1);
  }

  if (plan.toChange.length === 0) {
    console.log("");
    console.log("Nothing to write: every record is already as this migration would leave it.");
    return;
  }

  const batch = db.batch();
  let written = 0;
  for (const entry of plan.toChange) {
    const update = migrationUpdateFor(entry);
    if (!update) continue;
    batch.update(db.doc(`admins/${entry.id}`), update);
    written += 1;
  }
  await batch.commit();
  console.log("");
  console.log(`Updated ${written} admin record${written === 1 ? "" : "s"}.`);
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
