/*
 * Proves that retrying a submission does not enter anyone twice.
 *
 * A dropped connection very often means the write already happened and
 * the browser simply never heard. The form therefore keeps its
 * submission id across a failure and sends the same one again. This
 * drives that through the real callables and counts what landed in
 * Firestore, for individuals as well as for groups.
 *
 * Run with the emulators up:
 *   node functions/scripts/retry-no-duplicate.cjs
 */

const {initializeApp} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
}
const projectId = "wahome-foundation-dev";
const base = `http://127.0.0.1:5001/${projectId}/africa-south1`;

initializeApp({projectId});
const db = getFirestore();

const results = [];

/**
 * Records one check.
 *
 * @param {boolean} ok Whether the check held.
 * @param {string} detail What was checked.
 */
function check(ok, detail) {
  results.push({ok, detail});
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${detail}`);
}

/**
 * Calls a callable over HTTP, as the browser does.
 *
 * @param {string} name The callable's exported name.
 * @param {object} data Its payload.
 * @return {Promise<object>} The callable's result.
 */
async function call(name, data) {
  const response = await fetch(`${base}/${name}`, {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify({data}),
  });
  const payload = await response.json();
  if (payload.error) throw new Error(payload.error.message);
  return payload.result;
}

/**
 * Counts the registrations stored under one participant name.
 *
 * @param {string} name The participant name to count.
 * @return {Promise<number>} How many documents carry it.
 */
async function countByName(name) {
  const snapshot = await db.collection("eventRegistrations")
    .where("participantName", "==", name).get();
  return snapshot.size;
}

/**
 * One individual, submitted twice with the same submission id.
 *
 * @return {Promise<void>} Resolves when the checks are done.
 */
async function individualRetry() {
  console.log("\nIndividual: the same submission sent twice");
  const submissionId = `retry-ind-${Date.now()}`;
  const participantName = `Retry Individual ${Date.now()}`;
  const payload = {
    participantName,
    participantAge: 30,
    gender: "female",
    raceCategory: "10k",
    registrationTier: "Regular",
    contactEmail: "retry.individual@example.test",
    contactPhone: "0712345678",
    paymentMethod: "mpesa",
    privacyNoticeAccepted: true,
    futureEventUpdates: false,
    turnstileToken: "emulator",
    submissionId,
  };

  const first = await call("registerEvent", payload);
  const second = await call("registerEvent", payload);

  check(Boolean(first.registrationId), "the first attempt registers");
  check(second.registrationId === first.registrationId,
    "the retry returns the same registration id");
  check(second.duplicateSubmission === true,
    "the retry says it was a repeat, not a new entry");
  check(await countByName(participantName) === 1,
    "exactly one registration is stored");
}

/**
 * A third attempt with a fresh id is a genuinely new person.
 *
 * @return {Promise<void>} Resolves when the checks are done.
 */
async function individualNewId() {
  console.log("\nIndividual: a new submission id is a new entry");
  const participantName = `Retry Second Person ${Date.now()}`;
  const base2 = {
    participantName,
    participantAge: 41,
    gender: "male",
    raceCategory: "5k",
    registrationTier: "Regular",
    contactEmail: "retry.second@example.test",
    contactPhone: "0712345679",
    paymentMethod: "mpesa",
    privacyNoticeAccepted: true,
    futureEventUpdates: false,
    turnstileToken: "emulator",
  };

  const one = await call("registerEvent",
    {...base2, submissionId: `retry-new-a-${Date.now()}`});
  const two = await call("registerEvent",
    {...base2, submissionId: `retry-new-b-${Date.now()}`});

  check(one.registrationId !== two.registrationId,
    "two different ids make two registrations");
  check(!two.duplicateSubmission,
    "the second is not reported as a repeat");
  check(await countByName(participantName) === 2,
    "both entries are stored, so the guard blocks nothing real");
}

/**
 * An older browser that sends no id still registers.
 *
 * @return {Promise<void>} Resolves when the checks are done.
 */
async function individualWithoutId() {
  console.log("\nIndividual: no submission id at all");
  const participantName = `Retry No Id ${Date.now()}`;
  const result = await call("registerEvent", {
    participantName,
    participantAge: 22,
    gender: "female",
    raceCategory: "5k",
    registrationTier: "Regular",
    contactEmail: "retry.noid@example.test",
    contactPhone: "0712345670",
    paymentMethod: "mpesa",
    privacyNoticeAccepted: true,
    futureEventUpdates: false,
    turnstileToken: "emulator",
  });
  check(Boolean(result.registrationId),
    "a submission with no id still registers");
  check(await countByName(participantName) === 1,
    "and is stored once");
}

/**
 * A group, submitted twice with the same submission id.
 *
 * @return {Promise<void>} Resolves when the checks are done.
 */
async function groupRetry() {
  console.log("\nGroup: the same submission sent twice");
  const stamp = Date.now();
  const groupName = `Retry Group ${stamp}`;
  const payload = {
    submissionId: `retry-group-${stamp}`,
    groupName,
    contactName: "Retry Contact",
    contactEmail: "retry.group@example.test",
    contactPhone: "0722333445",
    contactIsRunning: false,
    paymentMethod: "mpesa",
    permissionConfirmed: true,
    privacyNoticeAccepted: true,
    futureEventUpdates: false,
    participants: [
      "Group Retry One", "Group Retry Two", "Group Retry Three",
      "Group Retry Four", "Group Retry Five",
    ].map((participantName, index) => ({
      participantName: `${participantName} ${stamp}`,
      participantAge: 25 + index,
      gender: index % 2 ? "male" : "female",
      raceCategory: "10k",
      registrationTier: "Regular",
    })),
    turnstileToken: "emulator",
  };

  const first = await call("registerEventGroup", payload);
  const second = await call("registerEventGroup", payload);

  check(Boolean(first.groupId), "the first attempt registers the group");
  check(second.groupId === first.groupId,
    "the retry returns the same group id");
  check(second.duplicateSubmission === true,
    "the retry says it was a repeat");

  const groups = await db.collection("raceGroups")
    .where("groupName", "==", groupName).get();
  check(groups.size === 1, "exactly one group is stored");

  const members = await db.collection("eventRegistrations")
    .where("groupId", "==", first.groupId).get();
  check(members.size === 5, "exactly five participants are stored");
}

/**
 * Runs every check and reports.
 *
 * @return {Promise<void>} Resolves when the run is finished.
 */
async function main() {
  await individualRetry();
  await individualNewId();
  await individualWithoutId();
  await groupRetry();

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${
    results.length} checks passed`);
  if (failed.length > 0) {
    for (const f of failed) console.log(`  FAILED: ${f.detail}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
