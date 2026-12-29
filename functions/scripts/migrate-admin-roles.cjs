/* eslint-disable max-len */
/*
 * Gives every existing admin a roles array alongside its role field.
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
 * A dry run is the default and prints the full list, grouped by the role each
 * account would get. Nothing is written without --apply, and --apply needs the
 * project named a second time with --confirm.
 *
 * It also checks the superadmins against EXPECTED_SUPERADMINS below and
 * refuses to apply if they do not match, because "who is a superadmin" is a
 * fact about the team that should be confirmed by eye before anything is
 * written. The check grants and revokes nothing: a role field is never changed
 * by this script.
 *
 *   Dry run:  node functions/scripts/migrate-admin-roles.cjs --project wahome-foundation-dev
 *   Apply:    node functions/scripts/migrate-admin-roles.cjs --project wahome-foundation-dev --apply --confirm wahome-foundation-dev
 */
const {planAdminRoleMigration, checkExpectedSuperadmins} = require("../lib/adminRoleMigration.js");
const {resolveTarget} = require("./rbac-target.cjs");

/*
 * The three accounts that should hold the superadmin role. Matched
 * case-insensitively against each record's email and display name, so a first
 * name or a full address both work.
 */
const EXPECTED_SUPERADMINS = ["george", "wilson", "wwanjeri@gmail.com"];

const {db, apply} = resolveTarget({script: "migrate-admin-roles.cjs"});

/**
 * Prints one group of the plan.
 * @param {string} heading The group's title.
 * @param {object[]} entries The plan entries in the group.
 * @param {boolean} apply Whether changes are being written.
 * @return {void}
 */
function printGroup(heading, entries, apply) {
  console.log(`${heading} (${entries.length})`);
  if (entries.length === 0) {
    console.log("  none");
    console.log("");
    return;
  }
  for (const entry of entries) {
    const mark = entry.status === "current" ? "=" : apply ? "+" : "~";
    console.log(`  ${mark} ${entry.label}`);
    console.log(`      ${entry.id}`);
    console.log(`      role: ${JSON.stringify(entry.currentRole)} (unchanged)`);
    if (entry.status === "current") {
      console.log(`      roles: ${JSON.stringify(entry.existingRoles)} - already correct`);
    } else {
      console.log(`      roles: ${JSON.stringify(entry.existingRoles)} -> ${JSON.stringify(entry.wantedRoles)}`);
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

  const plan = planAdminRoleMigration(
    snapshot.docs.map((document) => ({id: document.id, ...document.data()})),
  );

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
  console.log("Superadmin check");
  console.log(`  expected: ${EXPECTED_SUPERADMINS.join(", ")}`);
  console.log(`  matched:  ${check.matched.length ? check.matched.join(", ") : "none"}`);
  if (check.missing.length > 0) {
    console.log(`  MISSING:  ${check.missing.join(", ")} - no superadmin record matches`);
  }
  for (const entry of check.unexpected) {
    console.log(`  UNEXPECTED: ${entry.label} (${entry.id}) holds superadmin but is not on the expected list`);
  }
  console.log(`  result:   ${check.ok ? "exactly the three expected accounts" : "does NOT match the expected list"}`);
  console.log("");

  console.log(`${snapshot.size} admin record${snapshot.size === 1 ? "" : "s"}: ${plan.toChange.length} to change, ${plan.entries.length - plan.toChange.length - plan.unrecognized.length} already current, ${plan.unrecognized.length} unrecognized.`);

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
    console.log("Nothing to write: every record already holds the right roles array.");
    return;
  }

  const batch = db.batch();
  for (const entry of plan.toChange) {
    batch.update(db.doc(`admins/${entry.id}`), {roles: [...entry.wantedRoles]});
  }
  await batch.commit();
  console.log("");
  console.log(`Wrote the roles array onto ${plan.toChange.length} admin record${plan.toChange.length === 1 ? "" : "s"}.`);
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
