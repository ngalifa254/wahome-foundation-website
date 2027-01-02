/* eslint-disable max-len */
const {initializeApp} = require("firebase-admin/app");
const {rolesForLegacyRole} = require("../lib/permissions.js");
const {legacyRoleFor} = require("../lib/teamChanges.js");
const {getAuth} = require("firebase-admin/auth");
const {FieldValue, Timestamp, getFirestore} = require("firebase-admin/firestore");

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error("Refusing to seed: FIRESTORE_EMULATOR_HOST is not set. Start the local emulators first.");
  process.exit(1);
}

const projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT || "wahome-foundation-dev";
if (projectId !== "wahome-foundation-dev") {
  console.error(`Refusing to seed project '${projectId}'. Only wahome-foundation-dev is allowed.`);
  process.exit(1);
}

process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
const app = initializeApp({projectId});
const auth = getAuth(app);
const db = getFirestore(app);
const eventSlug = "miles-for-minds-2027";
const adminEmail = "admin.local@example.test";
const adminPassword = "LocalAdmin!2026";
const nonAdminEmail = "viewer.local@example.test";
const nonAdminPassword = "LocalViewer!2026";
const staffEmail = "staff.local@example.test";
const staffPassword = "LocalStaff!2026";

/*
 * One account per built-in role that is otherwise assigned to nobody, so the
 * four roles defined in permissions.ts can actually be signed into and looked
 * at. They exist only here: this script refuses to run against anything but
 * the emulator, and these addresses are @example.test, a reserved name that
 * cannot receive mail and cannot be registered.
 *
 * viewer.local@example.test is already taken, by a sign-in with no admins
 * document at all — the "signed in but not an administrator" case. The viewer
 * *role* therefore gets its own address rather than quietly changing what
 * that one tests.
 */
const ROLE_LOGINS = [
  {
    roleId: "race-coordinator",
    email: "race.local@example.test",
    password: "LocalRace!2026",
    displayName: "Local Race Coordinator",
  },
  {
    roleId: "finance",
    email: "finance.local@example.test",
    password: "LocalFinance!2026",
    displayName: "Local Finance",
  },
  {
    roleId: "scholarship-officer",
    email: "officer.local@example.test",
    password: "LocalOfficer!2026",
    displayName: "Local Scholarship Officer",
  },
  {
    roleId: "viewer",
    email: "viewer.role.local@example.test",
    password: "LocalViewerRole!2026",
    displayName: "Local Viewer Role",
  },
];

function date(value) {
  return Timestamp.fromDate(new Date(value));
}

async function ensureUser(email, password, displayName) {
  try {
    const existing = await auth.getUserByEmail(email);
    return await auth.updateUser(existing.uid, {password, displayName, emailVerified: true});
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
    return auth.createUser({email, password, displayName, emailVerified: true});
  }
}

async function main() {
  const [admin, viewer, staff] = await Promise.all([
    ensureUser(adminEmail, adminPassword, "Local Report Admin"),
    ensureUser(nonAdminEmail, nonAdminPassword, "Local Non-admin"),
    ensureUser(staffEmail, staffPassword, "Local Staff Admin"),
  ]);
  // Both fields, as createAdminUser now writes them: role for compatibility,
  // roles for resolvePermissions.
  await db.doc(`admins/${admin.uid}`).set({email: adminEmail, role: "superadmin", roles: rolesForLegacyRole("superadmin"), createdAt: FieldValue.serverTimestamp()});
  await db.doc(`admins/${viewer.uid}`).delete();
  // Staff admin who may add users (mirrors a real team member such as Cynthia).
  await db.doc(`admins/${staff.uid}`).set({email: staffEmail, role: "staff", roles: rolesForLegacyRole("staff"), createdAt: FieldValue.serverTimestamp()});

  /*
   * The four roles nobody holds in production, one account each.
   *
   * role is written from legacyRoleFor, the same function setTeamMemberRoles
   * uses, rather than being left out or guessed. resolvePermissions reads the
   * roles array ahead of a legacy role of "staff", so these accounts resolve
   * to their own role and not to staff-legacy — but writing only one of the
   * two fields is exactly the disagreement phase 2 closed, and a seed that
   * writes records real code would never write is a seed that tests nothing.
   */
  await Promise.all(ROLE_LOGINS.map(async (login) => {
    const user = await ensureUser(login.email, login.password, login.displayName);
    await db.doc(`admins/${user.uid}`).set({
      email: login.email,
      role: legacyRoleFor([login.roleId]),
      roles: [login.roleId],
      createdAt: FieldValue.serverTimestamp(),
    });
  }));

  const donations = [
    ["don-2025-jan", {amount: 100, currency: "USD", status: "verified", created: "2025-01-12T12:00:00Z", paid: "2025-01-12T12:02:00Z"}],
    ["don-2025-may", {amount: 250, currency: "USD", status: "verified", created: "2025-05-18T10:00:00Z", paid: "2025-05-18T10:05:00Z"}],
    ["don-2025-dec", {amount: 75, currency: "USD", status: "verified", created: "2025-12-02T10:00:00Z", paid: "2025-12-02T10:05:00Z"}],
    ["don-2026-feb", {amount: 120, currency: "USD", status: "verified", created: "2026-02-08T10:00:00Z", paid: "2026-02-08T10:05:00Z"}],
    ["don-2026-jun", {amount: 300, currency: "USD", status: "verified", created: "2026-06-22T10:00:00Z", paid: "2026-06-22T10:05:00Z"}],
    ["don-2026-nov", {amount: 180, currency: "USD", status: "verified", created: "2026-11-12T10:00:00Z", paid: "2026-11-12T10:05:00Z"}],
    ["don-nairobi-midnight", {amount: 210, currency: "USD", status: "verified", created: "2026-11-30T20:55:00Z", paid: "2026-11-30T21:00:00Z"}],
    ["don-2026-kes", {amount: 5000, currency: "KES", status: "verified", created: "2026-11-20T09:00:00Z", paid: "2026-11-20T09:05:00Z"}],
    ["don-no-paid-at", {amount: 55, currency: "USD", status: "verified", created: "2026-11-26T09:00:00Z"}],
    ["don-pending", {amount: 40, currency: "USD", status: "pending", created: "2026-11-27T09:00:00Z"}],
    ["don-failed", {amount: 30, currency: "USD", status: "failed", created: "2026-11-28T09:00:00Z"}],
    ["don-test", {amount: 999, currency: "USD", status: "verified", created: "2026-11-29T09:00:00Z", paid: "2026-11-29T09:05:00Z", isTest: true}],
  ];
  const batch = db.batch();
  for (const [id, item] of donations) {
    const ref = db.collection("donations").doc(id);
    const paymentReceipt = item.receipt || (item.status === "verified" ? `receipt-${id}` : "");
    batch.set(ref, {
      donorName: `Seed ${id}`,
      donorEmail: `${id}@example.test`,
      amount: item.amount,
      currency: item.currency,
      provider: "paypal",
      paymentStatus: item.status,
      paymentReference: `reference-${id}`,
      paymentReceipt,
      createdAt: date(item.created),
      ...(item.paid ? {paidAt: date(item.paid)} : {}),
      ...(item.isTest ? {isTest: true} : {}),
    });
  }
  // Donor-reported M-Pesa Paybill payments, using the same id rule as the recordMpesaDonation callable.
  const mpesaDonations = [
    ["SEEDMPESA01", {amount: 2500, status: "pending", created: "2026-12-02T09:00:00Z"}],
    ["SEEDMPESA02", {amount: 1000, status: "pending", created: "2026-12-04T09:00:00Z"}],
    ["SEEDMPESA03", {amount: 5000, status: "verified", created: "2026-12-01T09:00:00Z", paid: "2026-12-01T10:00:00Z", confirmedByAdmin: true}],
  ];
  for (const [code, item] of mpesaDonations) {
    batch.set(db.collection("donations").doc(`mpesa-${code}`), {
      donorName: `Seed mpesa ${code}`, donorEmail: `mpesa-${code.toLowerCase()}@example.test`,
      amount: item.amount, currency: "KES", provider: "mpesa", paymentStatus: item.status,
      paymentReceipt: code, paymentReference: code, createdAt: date(item.created),
      ...(item.paid ? {paidAt: date(item.paid)} : {}),
      ...(item.confirmedByAdmin ? {paymentMethod: "admin_confirmed", adminConfirmedAt: date(item.paid)} : {}),
    });
  }

  // A legacy migrated row shares the canonical receipt with the verified row.
  batch.set(db.collection("donations").doc("don-legacy-duplicate"), {
    donorName: "Seed legacy duplicate", donorEmail: "legacy@example.test", amount: 180, currency: "USD",
    provider: "paypal", paymentStatus: "migrated", paymentReference: "legacy-reference-nov", paymentReceipt: "receipt-don-2026-nov",
    createdAt: date("2026-11-12T10:00:00Z"),
  });
  batch.set(db.collection("donations").doc("don-2026-nov"), {
    donorName: "Seed November donor", donorEmail: "don-2026-nov@example.test", amount: 180, currency: "USD",
    provider: "paypal", paymentStatus: "verified", paymentReference: "reference-don-2026-nov", paymentReceipt: "receipt-don-2026-nov",
    createdAt: date("2026-11-12T10:00:00Z"), paidAt: date("2026-11-12T10:05:00Z"),
  });

  for (const id of ["don-pending", "don-failed"]) {
    const source = donations.find(([donationId]) => donationId === id)[1];
    batch.set(db.collection("donationAttempts").doc(`attempt-${id}`), {
      donorName: `Seed ${id}`, donorEmail: `${id}@example.test`, amount: source.amount, currency: source.currency,
      provider: "paypal", paymentStatus: source.status, paymentReference: `reference-${id}`,
      paymentReceipt: "", createdAt: date(source.created),
    });
  }

  // Fees in KES per package, matching RACE_REGISTRATION_PRICING in functions/src/racePricing.ts.
  const RACE_FEES_KES = {Regular: 500, VIP: 1000, VVIP: 1500};
  // The last field is the package tier; every seeded registration stores one.
  const registrations = [
    ["reg-21k-verified", "21k", "verified", "2026-09-14T08:30:00Z", false, "VIP"],
    ["reg-10k-pending", "10k", "pending", "2026-10-02T09:15:00Z", false, "Regular"],
    ["reg-5k-verified", "5k", "verified", "2026-10-05T11:00:00Z", false, "Regular"],
    ["reg-children-fun-run", "children_fun_run", "pending", "2026-11-01T07:30:00Z", true, "Regular"],
    ["reg-children-5k-fee-usd", "children_5k", "verified", "2026-11-03T08:00:00Z", true, "VVIP"],
  ];
  for (const [id, category, paymentStatus, createdAt, isMinor, tier] of registrations) {
    batch.set(db.collection("eventRegistrations").doc(id), {
      eventSlug, bibNumber: id, participantName: `Seed ${id}`, participantAge: isMinor ? 12 : 35, category, paymentStatus,
      isMinor, dateOfBirth: isMinor ? "2016-04-12" : "1990-04-12", email: `${id}@example.test`,
      phone: "+254700000000", emergencyContactName: "Seed Contact", emergencyContactPhone: "+254711111111",
      createdAt: date(createdAt), ...(tier ? {registrationTier: tier, feeKes: RACE_FEES_KES[tier]} : {}),
      // Confirmed entries record how they were confirmed, as the server does.
      ...(paymentStatus === "verified" ? {paymentMethod: "admin_confirmed"} : {}),
      ...(id === "reg-children-5k-fee-usd" ? {feeUsd: "8.00"} : {}),
    });
  }

  const sponsors = [
    ["seed-sponsor-confirmed-large", "Acacia Health", "Confirmed", 250000],
    ["seed-sponsor-confirmed-small", "Rift Valley Books", "Confirmed", 25000],
    ["seed-sponsor-pledged", "Savannah Telecom", "Pledged", 100000],
  ];
  for (const [id, companyName, status, amount] of sponsors) {
    batch.set(db.collection("eventSponsors").doc(id), {
      eventSlug, companyName, contactPerson: "Seed Contact", email: `${id}@example.test`, amount, status,
      logoSubmitted: status === "Confirmed", createdAt: date("2026-11-01T10:00:00Z"), updatedAt: date("2026-11-01T10:00:00Z"),
    });
  }
  const inquiries = [
    ["seed-inquiry-acacia", "Acacia Health"],
    ["seed-inquiry-independent", "Northern Trails Co-op"],
    ["seed-inquiry-acacia-followup", "Acacia Health"],
  ];
  for (const [id, organization] of inquiries) {
    batch.set(db.collection("eventSponsorshipInquiries").doc(id), {
      eventSlug, contactName: "Seed Contact", organization, contactEmail: `${id}@example.test`, contactPhone: "+254700000000",
      supportMessage: `Local test inquiry from ${organization}.`, status: "new", submittedAt: date("2026-11-15T10:00:00Z"),
    });
  }

  await batch.commit();
  console.log(`Seeded ${projectId} emulator.`);
  console.log(`Admin login: ${adminEmail} / ${adminPassword}`);
  console.log(`Non-admin login: ${nonAdminEmail} / ${nonAdminPassword}`);
  console.log(`Staff admin (can add users): ${staffEmail} / ${staffPassword}`);
  for (const login of ROLE_LOGINS) {
    console.log(`${login.roleId}: ${login.email} / ${login.password}`);
  }
  console.log(`Admin UID: ${admin.uid}; non-admin UID: ${viewer.uid}`);
}

main().then(() => process.exit(0)).catch((error) => {
  console.error("Emulator seed failed:", error);
  process.exit(1);
});
