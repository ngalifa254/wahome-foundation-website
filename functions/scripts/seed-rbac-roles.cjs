/* eslint-disable max-len */
/*
 * Writes the built-in roles to roles/{roleId}. Idempotent: run it as often as
 * you like, it only writes when a document is missing or out of step with the
 * catalogue.
 *
 * Six roles: superadmin and staff-legacy, which between them describe exactly
 * what the two existing roles could already do, and race-coordinator, finance,
 * scholarship-officer and viewer, which are new and assigned to nobody.
 * Seeding a role grants nothing - a role only takes effect when an
 * admins/{uid} document names it in its roles array.
 *
 * Access does not depend on these documents. resolvePermissions reads the
 * built-in roles out of functions/src/permissions.ts, so a missing or edited
 * seed cannot lock a superadmin out or quietly widen a role. They exist so a
 * future admin screen can list the roles beside any custom ones, and so the
 * permission sets are visible in the console.
 *
 *   Dry run:  node functions/scripts/seed-rbac-roles.cjs --project wahome-foundation-dev
 *   Apply:    node functions/scripts/seed-rbac-roles.cjs --project wahome-foundation-dev --apply --confirm wahome-foundation-dev
 */
const {FieldValue} = require("firebase-admin/firestore");
const {BUILT_IN_ROLES, BUILT_IN_ROLE_IDS, UNASSIGNED_BUILT_IN_ROLE_IDS} = require("../lib/permissions.js");
const {resolveTarget} = require("./rbac-target.cjs");

const {db, apply} = resolveTarget({script: "seed-rbac-roles.cjs"});

/**
 * Tells whether a stored role already matches the catalogue.
 * @param {object | undefined} stored The roles/{roleId} document data.
 * @param {object} role The built-in role definition.
 * @return {boolean} True when nothing needs writing.
 */
function matches(stored, role) {
  if (!stored) return false;
  if (stored.name !== role.name) return false;
  if (stored.description !== role.description) return false;
  if (stored.builtIn !== true) return false;
  if (!Array.isArray(stored.permissions)) return false;
  if (stored.permissions.length !== role.permissions.length) return false;
  const have = new Set(stored.permissions);
  return role.permissions.every((permission) => have.has(permission));
}

/**
 * Seeds every built-in role.
 * @return {Promise<void>} Resolves when the run is finished.
 */
async function main() {
  let changed = 0;
  for (const roleId of BUILT_IN_ROLE_IDS) {
    const role = BUILT_IN_ROLES[roleId];
    const ref = db.doc(`roles/${roleId}`);
    const snapshot = await ref.get();
    if (matches(snapshot.data(), role)) {
      console.log(`  = roles/${roleId} is already current (${role.permissions.length} permissions)`);
      continue;
    }
    changed += 1;
    const verb = snapshot.exists ? "update" : "create";
    const assigned = UNASSIGNED_BUILT_IN_ROLE_IDS.includes(roleId) ? " (assigned to nobody)" : "";
    console.log(`  ${apply ? "+" : "~"} ${verb} roles/${roleId}: "${role.name}", ${role.permissions.length} permissions${assigned}`);
    if (!apply) continue;
    await ref.set({
      name: role.name,
      description: role.description,
      permissions: [...role.permissions],
      builtIn: true,
      updatedAt: FieldValue.serverTimestamp(),
      ...(snapshot.exists ? {} : {createdAt: FieldValue.serverTimestamp()}),
    }, {merge: true});
  }

  console.log("");
  if (changed === 0) {
    console.log("Nothing to do: both built-in roles are already current.");
  } else if (apply) {
    console.log(`Wrote ${changed} role document${changed === 1 ? "" : "s"}.`);
  } else {
    console.log(`${changed} role document${changed === 1 ? "" : "s"} would change. Re-run with --apply --confirm <projectId> to write.`);
  }
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
