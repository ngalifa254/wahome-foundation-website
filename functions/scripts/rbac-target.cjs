/* eslint-disable max-len */
/*
 * Shared argument handling for the RBAC scripts.
 *
 * Every one of them writes to a real database, so none of them picks a project
 * for you. The project is always named on the command line, and a script that
 * writes also needs --apply and a --confirm matching that project, so a stray
 * --apply cannot land on the wrong database.
 *
 * The rules themselves live in src/rbacScriptTarget.ts, pure and unit-tested,
 * and are applied here before any Firestore handle is created. This file only
 * prints and connects.
 */
const {initializeApp, getApps} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");
const {decideScriptTarget} = require("../lib/rbacScriptTarget.js");

const PRODUCTION_PROJECT = "wahome-foundation";

/**
 * Works out what to connect to and whether to write, or exits with guidance.
 * @param {object} options How this script should be invoked.
 * @param {string} options.script The script's filename, for the usage text.
 * @param {boolean} [options.writes] Whether the script can write at all.
 * @return {{db: object, projectId: string, apply: boolean, emulator: boolean}}
 *   The Firestore handle and what the caller asked for.
 */
function resolveTarget({script, writes = true}) {
  const decision = decideScriptTarget(process.argv.slice(2), {script, writes});
  if (!decision.ok) {
    for (const message of decision.messages) console.error(message);
    process.exit(1);
  }

  const {projectId, apply} = decision;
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
