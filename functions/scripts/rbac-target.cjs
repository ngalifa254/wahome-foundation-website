/* eslint-disable max-len */
/*
 * Shared argument handling for the RBAC scripts.
 *
 * Every one of them writes to a real database, so none of them picks a project
 * for you. The project is always named on the command line, and a script that
 * writes also needs --apply and a --confirm matching that project, so a stray
 * --apply cannot land on the wrong database.
 */
const {initializeApp, getApps} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");

const PRODUCTION_PROJECT = "wahome-foundation";

/**
 * Reads a --name value from the arguments.
 * @param {string[]} argv The process arguments.
 * @param {string} name The flag name, without dashes.
 * @return {string} The value, or "" when the flag is absent.
 */
function flag(argv, name) {
  const index = argv.indexOf(`--${name}`);
  if (index === -1) return "";
  return argv[index + 1] && !argv[index + 1].startsWith("--") ? argv[index + 1] : "";
}

/**
 * Works out what to connect to and whether to write, or exits with guidance.
 * @param {object} options How this script should be invoked.
 * @param {string} options.script The script's filename, for the usage text.
 * @param {boolean} [options.writes] Whether the script can write at all.
 * @return {{db: object, projectId: string, apply: boolean, emulator: boolean}}
 *   The Firestore handle and what the caller asked for.
 */
function resolveTarget({script, writes = true}) {
  const argv = process.argv.slice(2);
  const projectId = flag(argv, "project");
  const apply = argv.includes("--apply");
  const confirmed = flag(argv, "confirm");

  if (!projectId) {
    console.error(`Usage: node functions/scripts/${script} --project <projectId>${writes ? " [--apply --confirm <projectId>]" : ""}`);
    console.error("No project is assumed. Pass --project wahome-foundation-dev for the dev project.");
    process.exit(1);
  }

  if (apply && !writes) {
    console.error("This script never writes, so --apply means nothing here.");
    process.exit(1);
  }

  if (apply && confirmed !== projectId) {
    console.error(`Refusing to write: --apply needs --confirm ${projectId} as well.`);
    console.error("Naming the project twice is what stops an --apply meant for dev landing on production.");
    process.exit(1);
  }

  const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const where = emulator ? `the emulator at ${process.env.FIRESTORE_EMULATOR_HOST}` : "the live database";
  console.log(`Project: ${projectId} (${where})`);
  if (projectId === PRODUCTION_PROJECT && !emulator) {
    console.log("This is PRODUCTION.");
  }
  if (writes) {
    console.log(apply ? "Mode: APPLY - changes will be written." : "Mode: dry run - nothing will be written. Add --apply --confirm <projectId> to write.");
  }
  console.log("");

  const app = getApps()[0] ?? initializeApp({projectId});
  return {db: getFirestore(app), projectId, apply, emulator};
}

module.exports = {resolveTarget, PRODUCTION_PROJECT};
