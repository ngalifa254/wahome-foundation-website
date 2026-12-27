/* eslint-disable max-len */
import {getApps, initializeApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {FieldValue, Timestamp, getFirestore, type DocumentReference} from "firebase-admin/firestore";
import {randomBytes, randomInt, randomUUID} from "node:crypto";
import {setGlobalOptions} from "firebase-functions";
import {defineSecret, defineString} from "firebase-functions/params";
import {HttpsError, onCall, onRequest} from "firebase-functions/v2/https";
import {adminRemovalBlocker, canGrantAdminRole, hasAdminUserManagementAccess, type AdminRole} from "./adminUserAccess.js";
import {ALLOWED_RACE_CATEGORIES, MPESA_CODE_MESSAGE, normalizeEmailAddress, normalizeMpesaTransactionCode, normalizePhoneNumber, normalizeRequiredText} from "./fieldValidation.js";
import {GroupRegistrationError, normalizeGroupRegistration} from "./raceGroupRegistration.js";
import {composeGroupConfirmationEmail, FOUNDATION_CONTACT_EMAIL} from "./raceGroupEmail.js";
import {checkOrderUsable, reconciliationFields} from "./racePaymentGuards.js";
import {assertMpesaCodeUnused, groupHandConfirmRefusal, MpesaCodeReusedError, previewMemberWithdrawal, WithdrawalError} from "./raceGroupChanges.js";
import {priceGroup} from "./raceGroupPricing.js";
import {filterAdminDonationRows} from "./generalDonations.js";
import {MpesaDonationError, normalizeMpesaDonation} from "./mpesaDonations.js";
import {sortAdminTeam, toAdminTeamRow, type AdminAuthDetails, type AdminTeamRow} from "./adminTeam.js";
import {PayPalCaptureRefused} from "./paypalCaptureIssues.js";
import {capturePayPalOrder, createPayPalOrder, ensurePayPalCaptureWebhook, findPayPalCaptureIdByOrderId, getPayPalCapture, getPayPalOrder, verifyPayPalWebhook, type PayPalOrderResult, type PayPalWebhookEvent} from "./paypalClient.js";
import {createRaceOrderForRegistration, expectedRaceCaptureUsd, formatRaceUsdPrice, getRaceTierPricing, isLegacyRaceOrder, isMatchingRaceCapture, paypalOrderHasPayment, verifiedRacePaymentFields, verifyRacePayment} from "./racePricing.js";
import {getSponsorshipPackage, sponsorshipPledgeFields} from "./sponsorshipPackages.js";
import {isSupportedWebhookCapture} from "./webhookCapture.js";
import {aggregateDonationsReport, getNairobiDateRange, isSupportedReportAdminRole, type DonationReportRecord} from "./reports/donations.js";

const turnstileSecret = defineSecret("TURNSTILE_SECRET_KEY");
const paypalClientId = defineSecret("PAYPAL_CLIENT_ID");
const paypalClientSecret = defineSecret("PAYPAL_CLIENT_SECRET");
const paypalMode = defineString("PAYPAL_MODE", {default: "sandbox"});
// Group confirmation emails are off unless this is set to exactly "true".
const groupConfirmationEmail = defineString("GROUP_CONFIRMATION_EMAIL_ENABLED", {default: "false"});
// The Paybill numbers the site shows. Same account for every payer.
const MPESA_PAYBILL_BUSINESS_NUMBER = "247247";
const MPESA_PAYBILL_ACCOUNT_NUMBER = "208617";
const eventSlug = "miles-for-minds-2027";
const privacyNoticeVersion = "miles-for-minds-2027-v1";
const registrationClosesAt = Date.parse("2027-01-06T00:00:00+03:00");
// Shared with the group path, so the two cannot accept different categories.
const allowedCategories = new Set(ALLOWED_RACE_CATEGORIES);

setGlobalOptions({maxInstances: 10, region: "africa-south1"});

const app = getApps()[0] ?? initializeApp();
const db = getFirestore(app);
const donationCurrency = "USD";

/**
 * Produces a stable donation document ID from a PayPal capture ID.
 * @param {string} captureId Verified PayPal capture ID.
 * @return {string} The canonical donation document ID.
 */
function getVerifiedDonationId(captureId: string): string {
  return `paypal_${captureId}`;
}

/**
 * Creates one confirmed donation and marks its checkout attempt complete.
 * @param {DocumentReference} sourceRef New attempt or legacy pending donation.
 * @param {string} captureId Verified PayPal capture ID.
 * @param {string} orderId PayPal order ID associated with the capture.
 * @param {boolean} legacyDonation Whether the source is a legacy donation row.
 * @return {Promise<string>} The verified receipt ID.
 */
async function finalizeDonationAttempt(
  sourceRef: DocumentReference,
  captureId: string,
  orderId: string,
  legacyDonation = false,
): Promise<string> {
  const donationRef = db.collection("donations").doc(getVerifiedDonationId(captureId));
  return db.runTransaction(async (transaction) => {
    const [sourceSnapshot, donationSnapshot] = await Promise.all([
      transaction.get(sourceRef),
      transaction.get(donationRef),
    ]);
    if (!sourceSnapshot.exists) throw new HttpsError("not-found", "We could not find this donation attempt.");
    const source = sourceSnapshot.data() || {};
    if (source.paymentStatus === "verified" && typeof source.paymentReceipt === "string") {
      return source.paymentReceipt;
    }
    const amount = typeof source.amount === "number" ? source.amount : 0;
    const resolvedOrderId = orderId || (typeof source.paypalOrderId === "string" ? source.paypalOrderId : "");
    if (amount <= 0 || source.currency !== donationCurrency) {
      throw new HttpsError("failed-precondition", "The donation amount or currency does not match.");
    }
    if (donationSnapshot.exists) {
      const existing = donationSnapshot.data() || {};
      if (existing.paymentReceipt !== captureId || existing.amount !== amount || existing.currency !== donationCurrency) {
        throw new HttpsError("already-exists", "This PayPal capture is already linked to a different donation.");
      }
    } else {
      transaction.create(donationRef, {
        provider: "paypal",
        paymentStatus: "verified",
        paymentReference: captureId,
        paymentReceipt: captureId,
        paypalOrderId: resolvedOrderId,
        sourceAttemptId: sourceRef.id,
        donorName: typeof source.donorName === "string" ? source.donorName : "Anonymous donor",
        donorEmail: typeof source.donorEmail === "string" ? source.donorEmail : null,
        amount,
        currency: donationCurrency,
        givingFrequency: "One time",
        createdAt: FieldValue.serverTimestamp(),
        paidAt: FieldValue.serverTimestamp(),
      });
    }
    if (legacyDonation) {
      transaction.update(sourceRef, {
        paymentStatus: "migrated",
        paymentReceipt: captureId,
        migratedDonationId: donationRef.id,
        migratedAt: FieldValue.serverTimestamp(),
      });
    } else {
      transaction.update(sourceRef, {
        paymentStatus: "verified",
        paymentReceipt: captureId,
        donationId: donationRef.id,
        paidAt: FieldValue.serverTimestamp(),
      });
    }
    return captureId;
  });
}

type TurnstileResult = {
  success?: boolean;
  action?: string;
  hostname?: string;
  metadata?: {result_with_testing_key?: boolean};
  "error-codes"?: string[];
};

/**
 * Returns a trimmed, length-checked text field from the request.
 * @param {Record<string, unknown>} data Request fields.
 * @param {string} key Field name.
 * @param {number} maxLength Maximum number of characters.
 * @return {string} The validated field.
 */
function requiredText(data: Record<string, unknown>, key: string, maxLength: number): string {
  try {
    return normalizeRequiredText(data[key], key, maxLength);
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : `Please enter a valid ${key}.`);
  }
}

/**
 * Validates and normalizes the registration contact email.
 * @param {unknown} value Untrusted email value.
 * @return {string} The normalized email.
 */
function validateEmail(value: unknown): string {
  try {
    return normalizeEmailAddress(value);
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Please enter a valid email address.");
  }
}

/**
 * Validates a contact phone and preserves its display formatting.
 * @param {unknown} value Untrusted phone value.
 * @return {string} The validated phone.
 */
function validatePhone(value: unknown): string {
  try {
    return normalizePhoneNumber(value);
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Please enter a valid phone number.");
  }
}

/**
 * Verifies the one-use Turnstile token with Cloudflare Siteverify.
 * @param {string} token Turnstile response token.
 * @param {string} secret Server-side Siteverify key.
 * @param {string} expectedAction Expected Turnstile action.
 * @param {string=} origin Request origin, when supplied.
 * @return {Promise<void>} Resolves only for a valid token.
 */
async function verifyTurnstile(token: string, secret: string, expectedAction: string, origin?: string): Promise<void> {
  const parameters = new URLSearchParams({secret, response: token});
  let validation: TurnstileResult;
  let response: Response;
  try {
    response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: {"content-type": "application/x-www-form-urlencoded"},
      body: parameters,
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    console.error("Turnstile Siteverify request failed", error instanceof Error ? error.name : "unknown error");
    throw new HttpsError("unavailable", "Spam protection could not be reached. Please try again.");
  }

  try {
    validation = await response.json() as TurnstileResult;
  } catch (error) {
    console.error("Turnstile Siteverify returned invalid JSON", {
      httpStatus: response.status,
      errorName: error instanceof Error ? error.name : "unknown error",
    });
    throw new HttpsError("unavailable", "Spam protection could not be reached. Please try again.");
  }

  if (!response.ok) {
    console.error("Turnstile Siteverify returned a non-success HTTP status", {
      httpStatus: response.status,
      errorCodes: validation["error-codes"] || [],
    });
    throw new HttpsError("unavailable", "Spam protection could not be reached. Please try again.");
  }

  const isEmulatorTestToken = process.env.FUNCTIONS_EMULATOR === "true" &&
    validation.metadata?.result_with_testing_key === true;
  if (!validation.success || (validation.action !== expectedAction && !isEmulatorTestToken)) {
    throw new HttpsError("permission-denied", "Spam protection could not verify this submission. Please complete the check again.");
  }

  if (!isEmulatorTestToken && origin) {
    if (typeof validation.hostname !== "string" || validation.hostname.length === 0) {
      throw new HttpsError("permission-denied", "Spam protection could not verify this submission. Please refresh the check and try again.");
    }
    try {
      const originHostname = new URL(origin).hostname.toLowerCase();
      if (validation.hostname.toLowerCase() !== originHostname) {
        throw new HttpsError("permission-denied", "Spam protection could not verify this submission. Please refresh the check and try again.");
      }
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("invalid-argument", "The registration request has an invalid origin.");
    }
  }
}

export const registerEvent = onCall({
  secrets: [turnstileSecret],
  timeoutSeconds: 20,
}, async (request) => {
  if (typeof request.data !== "object" || request.data === null || Array.isArray(request.data)) {
    throw new HttpsError("invalid-argument", "The registration details are invalid.");
  }
  const data = request.data as Record<string, unknown>;
  const participantName = requiredText(data, "participantName", 150);
  const participantAge = data.participantAge;
  if (typeof participantAge !== "number" || !Number.isInteger(participantAge) || participantAge < 0 || participantAge > 120) {
    throw new HttpsError("invalid-argument", "Please enter a valid participant age.");
  }

  const gender = data.gender;
  if (gender !== "male" && gender !== "female") {
    throw new HttpsError("invalid-argument", "Please choose male or female for participant gender.");
  }

  const raceCategory = data.raceCategory;
  if (typeof raceCategory !== "string" || !allowedCategories.has(raceCategory)) {
    throw new HttpsError("invalid-argument", "Please choose a valid race category.");
  }
  const participantIsMinor = participantAge < 18;
  if ((raceCategory === "children_fun_run" || raceCategory === "children_5k") && !participantIsMinor) {
    throw new HttpsError("invalid-argument", "The Children's Fun Run is for participants under 18.");
  }

  const registrationTier = data.registrationTier;
  const tierPricing = getRaceTierPricing(registrationTier);
  const isBeneficiaryStudent = registrationTier === "Beneficiary school student";
  if (typeof registrationTier !== "string" || (!tierPricing && !isBeneficiaryStudent)) {
    throw new HttpsError("invalid-argument", "Please choose a valid registration package.");
  }
  const tierFeeKes = tierPricing?.kes ?? 0;

  /*
   * Which payment rail the participant chose. This only selects the price
   * column and the confirmation path; the amount itself is always derived from
   * the stored tier, never from the browser.
   *
   * An absent value means M-Pesa, which is what every registration was before
   * PayPal existed. Treating it as a default rather than an error keeps a
   * visitor on a stale cached bundle from losing their registration during a
   * deploy. A value that is present but not one of the two literals is still
   * rejected.
   *
   * Beneficiary-school students pay nothing, so they get no method, no
   * currency and no amount, exactly as before.
   */
  const requestedMethod = data.paymentMethod ?? "mpesa";
  if (requestedMethod !== "mpesa" && requestedMethod !== "paypal") {
    throw new HttpsError("invalid-argument", "Please choose how you would like to pay.");
  }
  const paymentMethod = isBeneficiaryStudent ? null : requestedMethod;
  const paymentCurrency = paymentMethod === "paypal" ? "USD" : paymentMethod === "mpesa" ? "KES" : null;
  const paymentAmount = paymentMethod === "paypal" ?
    (tierPricing?.usd ?? 0) :
    paymentMethod === "mpesa" ? tierFeeKes : 0;

  const beneficiarySchoolName = isBeneficiaryStudent ? requiredText(data, "beneficiarySchoolName", 150) : null;
  const schoolRepresentativeName = isBeneficiaryStudent ? requiredText(data, "schoolRepresentativeName", 150) : null;
  const schoolRepresentativeEmail = isBeneficiaryStudent ? validateEmail(data.schoolRepresentativeEmail) : null;
  const schoolRepresentativePhone = isBeneficiaryStudent ? validatePhone(data.schoolRepresentativePhone) : null;

  const guardianRequired = participantIsMinor;
  let guardianName: string | null = null;
  let guardianRelationship: string | null = null;
  if (guardianRequired) {
    guardianName = requiredText(data, "guardianName", 150);
    const relationship = data.guardianRelationship;
    if (relationship !== "parent" && relationship !== "legal_guardian" && relationship !== "other") {
      throw new HttpsError("invalid-argument", "Please select the parent or guardian’s relationship to the participant.");
    }
    guardianRelationship = relationship;
    if (data.guardianAuthorized !== true) {
      throw new HttpsError("failed-precondition", "A parent or authorised guardian must confirm the registration for anyone under 18.");
    }
  }

  const contactEmail = validateEmail(data.contactEmail);
  const contactPhone = validatePhone(data.contactPhone);
  if (data.privacyNoticeAccepted !== true) {
    throw new HttpsError("failed-precondition", "Accept the privacy notice to submit this registration.");
  }
  if (typeof data.futureEventUpdates !== "boolean") {
    throw new HttpsError("invalid-argument", "The future-events preference is invalid.");
  }

  if (Date.now() >= registrationClosesAt) {
    throw new HttpsError("failed-precondition", "Registration closed on January 5, 2027.");
  }

  const isDevMode = process.env.FUNCTIONS_EMULATOR === "true" || process.env.NODE_ENV === "development";

  // Verify Turnstile on production, bypass on local test
  if (!isDevMode) {
    const token = data.turnstileToken;
    if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
      throw new HttpsError("failed-precondition", "Complete the spam protection check before submitting.");
    }

    const secret = turnstileSecret.value() || "";
    if (!secret) {
      throw new HttpsError("unavailable", "Spam protection is not configured. Please try again later.");
    }
    const originHeader = request.rawRequest.headers.origin;
    await verifyTurnstile(token, secret, "event_registration", typeof originHeader === "string" ? originHeader : undefined);
  }

  /*
   * One id per filled-in form, so a retry is not a second registration.
   *
   * A submission that times out or loses its connection has very often
   * already been written: the browser simply never heard. Without this,
   * pressing the button again entered the same person twice, which the
   * group path has guarded against since it was built and the individual
   * path did not. A guard document created inside the transaction makes
   * the repeat return the original registration instead.
   *
   * An older browser that sends no id still registers; it just gets no
   * protection, exactly as before.
   */
  const submissionId = typeof data.submissionId === "string" &&
    data.submissionId.trim().length > 0 &&
    data.submissionId.trim().length <= 100 ?
    data.submissionId.trim() :
    "";

  const registrationFields = {
    eventSlug,
    submittedAt: FieldValue.serverTimestamp(),
    participantName,
    participantAge,
    gender,
    participantIsMinor,
    raceCategory,
    registrationTier,
    beneficiarySchoolName,
    schoolRepresentativeName,
    schoolRepresentativeEmail,
    schoolRepresentativePhone,
    guardianName,
    guardianRelationship,
    guardianAuthorized: guardianRequired,
    contactEmail,
    contactPhone,
    privacyNoticeAcceptedAt: FieldValue.serverTimestamp(),
    privacyNoticeVersion,
    futureEventUpdates: data.futureEventUpdates,
    feeKes: tierFeeKes,
    currency: paymentCurrency,
    amount: paymentAmount,
    paymentStatus: "pending",
    paymentReference: `WF${randomBytes(5).toString("hex").toUpperCase()}`,
    paymentMethod,
    paymentProvider: null,
    paidAt: null,
  };

  const result = {
    paymentStatus: "pending" as const,
    feeKes: tierFeeKes,
    paymentMethod,
    currency: paymentCurrency,
    amount: paymentAmount,
  };

  if (!submissionId) {
    const registration = await db.collection("eventRegistrations")
      .add(registrationFields);
    return {registrationId: registration.id, ...result};
  }

  const submissionRef = db.collection("raceRegistrationSubmissions")
    .doc(submissionId);
  const registrationRef = db.collection("eventRegistrations").doc();
  return await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(submissionRef);
    // A replay of the same submission returns the entry it already made.
    if (existing.exists) {
      return {
        registrationId: String(existing.data()?.registrationId || ""),
        ...result,
        duplicateSubmission: true,
      };
    }
    transaction.set(registrationRef, registrationFields);
    // create, not set: two submissions racing cannot both win.
    transaction.create(submissionRef, {
      registrationId: registrationRef.id,
      createdAt: FieldValue.serverTimestamp(),
    });
    return {registrationId: registrationRef.id, ...result};
  });
});

/** Thrown inside the group transaction when a reference is already taken. */
class GroupReferenceTaken extends Error {}

/*
 * Registers a group of 5 to 50 participants in one submission.
 *
 * Everything about the money is decided here, from the stored tiers: the
 * payload's own idea of a subtotal, a discount or a total is never read. The
 * group document and one registration per participant are written in a single
 * transaction, so a group is never half-saved.
 *
 * A repeat of the same submissionId returns the original group instead of
 * creating a second one, which is what makes a double-click or a retry safe.
 */
export const registerEventGroup = onCall({
  secrets: [turnstileSecret],
  timeoutSeconds: 60,
}, async (request) => {
  if (typeof request.data !== "object" || request.data === null || Array.isArray(request.data)) {
    throw new HttpsError("invalid-argument", "The group registration details are invalid.");
  }
  const data = request.data as Record<string, unknown>;

  let group: ReturnType<typeof normalizeGroupRegistration>;
  try {
    group = normalizeGroupRegistration(data);
  } catch (error) {
    if (error instanceof GroupRegistrationError) {
      // The field faults travel in details so the form can mark each cell.
      throw new HttpsError("invalid-argument", error.message, {fieldErrors: error.errors});
    }
    throw new HttpsError("invalid-argument", "The group registration details are invalid.");
  }

  if (Date.now() >= registrationClosesAt) {
    throw new HttpsError("failed-precondition", "Registration closed on January 5, 2027.");
  }

  const isDevMode = process.env.FUNCTIONS_EMULATOR === "true" || process.env.NODE_ENV === "development";
  if (!isDevMode) {
    const token = data.turnstileToken;
    if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
      throw new HttpsError("failed-precondition", "Complete the spam protection check before submitting.");
    }
    const secret = turnstileSecret.value() || "";
    if (!secret) {
      throw new HttpsError("unavailable", "Spam protection is not configured. Please try again later.");
    }
    const originHeader = request.rawRequest.headers.origin;
    await verifyTurnstile(token, secret, "event_registration", typeof originHeader === "string" ? originHeader : undefined);
  }

  const submissionRef = db.collection("raceGroupSubmissions").doc(group.submissionId);

  /*
   * The reference is short enough to read down a phone, which means it is
   * also short enough to collide. A guard document reserves it inside the
   * transaction; if it is taken, the whole attempt is retried with a new one
   * rather than quietly reusing someone else's reference.
   */
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const groupReference = `MFM-G-${randomInt(1000, 10000)}`;
    const referenceRef = db.collection("raceGroupReferences").doc(groupReference);
    const groupRef = db.collection("raceGroups").doc();

    try {
      return await db.runTransaction(async (transaction) => {
        const [submissionSnapshot, referenceSnapshot] = await Promise.all([
          transaction.get(submissionRef),
          transaction.get(referenceRef),
        ]);

        // A replay of the same submission returns the group it already made.
        if (submissionSnapshot.exists) {
          const existing = submissionSnapshot.data() || {};
          return {
            groupId: String(existing.groupId || ""),
            groupReference: String(existing.groupReference || ""),
            participantCount: Number(existing.participantCount || 0),
            subtotal: Number(existing.subtotal || 0),
            discount: Number(existing.discount || 0),
            total: Number(existing.total || 0),
            currency: String(existing.currency || ""),
            paymentMethod: String(existing.paymentMethod || ""),
            paymentStatus: "pending" as const,
            duplicateSubmission: true,
          };
        }
        if (referenceSnapshot.exists) throw new GroupReferenceTaken();

        transaction.create(groupRef, {
          eventSlug,
          submittedAt: FieldValue.serverTimestamp(),
          groupReference,
          groupName: group.groupName,
          contactName: group.contactName,
          contactEmail: group.contactEmail,
          contactPhone: group.contactPhone,
          contactIsRunning: group.contactIsRunning,
          participantCount: group.participants.length,
          subtotal: group.subtotal,
          discount: group.discount,
          total: group.total,
          currency: group.currency,
          /*
           * Both rails, so a group that moves between M-Pesa and PayPal has a
           * server-computed total waiting rather than one derived on the spot.
           * Every write that changes the membership rewrites both.
           */
          subtotalKes: group.pricingKes.subtotal,
          discountKes: group.pricingKes.discount,
          totalKes: group.pricingKes.total,
          subtotalUsd: group.pricingUsd.subtotal,
          discountUsd: group.pricingUsd.discount,
          totalUsd: group.pricingUsd.total,
          paymentMethod: group.paymentMethod,
          paymentStatus: "pending",
          paymentProvider: null,
          paidAt: null,
          registrationStatus: "active",
          submissionId: group.submissionId,
          privacyNoticeAcceptedAt: FieldValue.serverTimestamp(),
          privacyNoticeVersion,
          permissionConfirmedAt: FieldValue.serverTimestamp(),
          guardianConsentConfirmed: group.participants.some((entry) => entry.participantIsMinor),
          futureEventUpdates: group.futureEventUpdates,
        });

        group.participants.forEach((participant, index) => {
          const memberRef = db.collection("eventRegistrations").doc();
          const tierPricing = getRaceTierPricing(participant.registrationTier);
          transaction.create(memberRef, {
            eventSlug,
            submittedAt: FieldValue.serverTimestamp(),
            participantName: participant.participantName,
            participantAge: participant.participantAge,
            gender: participant.gender,
            participantIsMinor: participant.participantIsMinor,
            raceCategory: participant.raceCategory,
            registrationTier: participant.registrationTier,
            beneficiarySchoolName: null,
            schoolRepresentativeName: null,
            schoolRepresentativeEmail: null,
            schoolRepresentativePhone: null,
            guardianName: null,
            guardianRelationship: null,
            guardianAuthorized: participant.participantIsMinor,
            // A row may carry its own details; otherwise the contact's stand.
            contactEmail: participant.contactEmail ?? group.contactEmail,
            contactPhone: participant.contactPhone ?? group.contactPhone,
            privacyNoticeAcceptedAt: FieldValue.serverTimestamp(),
            privacyNoticeVersion,
            futureEventUpdates: false,
            feeKes: tierPricing?.kes ?? 0,
            // The discounted share. Every share together equals the group total.
            currency: group.currency,
            amount: group.shares[index],
            shareKes: group.pricingKes.shares[index],
            shareUsd: group.pricingUsd.shares[index],
            paymentStatus: "pending",
            paymentReference: `WF${randomBytes(5).toString("hex").toUpperCase()}`,
            paymentMethod: group.paymentMethod,
            paymentProvider: null,
            paidAt: null,
            groupId: groupRef.id,
            groupReference,
            groupMemberIndex: index,
            memberStatus: "active",
          });
        });

        transaction.create(referenceRef, {
          groupId: groupRef.id,
          createdAt: FieldValue.serverTimestamp(),
        });
        transaction.create(submissionRef, {
          groupId: groupRef.id,
          groupReference,
          participantCount: group.participants.length,
          subtotal: group.subtotal,
          discount: group.discount,
          total: group.total,
          currency: group.currency,
          paymentMethod: group.paymentMethod,
          createdAt: FieldValue.serverTimestamp(),
        });

        return {
          groupId: groupRef.id,
          groupReference,
          participantCount: group.participants.length,
          subtotal: group.subtotal,
          discount: group.discount,
          total: group.total,
          currency: group.currency,
          paymentMethod: group.paymentMethod,
          paymentStatus: "pending" as const,
          duplicateSubmission: false,
        };
      });
    } catch (error) {
      if (error instanceof GroupReferenceTaken) continue;
      if (error instanceof HttpsError) throw error;
      console.error("Group registration failed", error instanceof Error ? error.message : "unknown error");
      throw new HttpsError("internal", "The group could not be registered. Please try again.");
    }
  }

  throw new HttpsError("unavailable", "The group could not be given a reference. Please try again.");
});

// A donor reports an M-Pesa Paybill payment. It is stored as pending and only counts as received once staff verify it.
export const recordMpesaDonation = onCall({
  secrets: [turnstileSecret],
  timeoutSeconds: 20,
}, async (request) => {
  if (typeof request.data !== "object" || request.data === null || Array.isArray(request.data)) {
    throw new HttpsError("invalid-argument", "The donation details are invalid.");
  }
  let input: ReturnType<typeof normalizeMpesaDonation>;
  try {
    input = normalizeMpesaDonation(request.data as Record<string, unknown>);
  } catch (error) {
    if (error instanceof MpesaDonationError) throw new HttpsError("invalid-argument", error.message);
    throw error;
  }

  const isDevMode = process.env.FUNCTIONS_EMULATOR === "true" || process.env.NODE_ENV === "development";
  if (!isDevMode) {
    const token = (request.data as Record<string, unknown>).turnstileToken;
    if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
      throw new HttpsError("failed-precondition", "Complete the spam protection check before submitting.");
    }
    const secret = turnstileSecret.value() || "";
    if (!secret) {
      throw new HttpsError("unavailable", "Spam protection is not configured. Please try again later.");
    }
    const originHeader = request.rawRequest.headers.origin;
    await verifyTurnstile(token, secret, "donation_mpesa", typeof originHeader === "string" ? originHeader : undefined);
  }

  // The M-Pesa code is the document id, so the same confirmation cannot be recorded twice.
  const donationId = `mpesa-${input.code}`;
  try {
    await db.collection("donations").doc(donationId).create({
      donorName: [input.firstName, input.lastName].filter(Boolean).join(" "),
      donorEmail: input.email,
      donorPhone: input.phone,
      amount: input.amountKes,
      currency: "KES",
      provider: "mpesa",
      paymentStatus: "pending",
      paymentReceipt: input.code,
      paymentReference: input.code,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    if ((error as {code?: number}).code === 6) {
      throw new HttpsError("already-exists", "This M-Pesa code has already been submitted.");
    }
    throw error;
  }
  return {donationId, paymentStatus: "pending" as const};
});

export const startDonationPayPalOrder = onCall({
  secrets: [paypalClientId, paypalClientSecret],
  timeoutSeconds: 30,
}, async (request) => {
  if (typeof request.data !== "object" || request.data === null || Array.isArray(request.data)) {
    throw new HttpsError("invalid-argument", "The donation details are invalid.");
  }
  const data = request.data as Record<string, unknown>;
  const firstName = requiredText(data, "firstName", 80);
  const lastName = typeof data.lastName === "string" ? data.lastName.trim().replace(/\s+/g, " ").slice(0, 80) : "";
  const email = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
  const requestedAttemptId = typeof data.attemptId === "string" ? data.attemptId.trim() : "";
  if (requestedAttemptId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedAttemptId)) {
    throw new HttpsError("invalid-argument", "The donation attempt is invalid. Please refresh and try again.");
  }
  // Keep compatibility with already-open pages while newer clients send a
  // stable attempt ID that survives retries and duplicate clicks.
  const attemptId = requestedAttemptId || randomUUID();
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new HttpsError("invalid-argument", "Please enter a valid email address.");
  }
  const amount = data.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 1 || amount > 10000) {
    throw new HttpsError("invalid-argument", "Enter a donation amount between $1 and $10,000.");
  }
  const roundedAmount = Math.round(amount * 100) / 100;
  const attemptRef = db.collection("donationAttempts").doc(attemptId);
  const donationAmount = roundedAmount.toFixed(2);
  const displayName = `${firstName} ${lastName}`.trim();
  const existingOrderId = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(attemptRef);
    const existing = snapshot.data();
    if (snapshot.exists) {
      if (existing?.provider !== "paypal" || existing.amount !== roundedAmount ||
        existing.currency !== donationCurrency || existing.donorName !== displayName ||
        (existing.donorEmail || "") !== (email || "")) {
        throw new HttpsError("already-exists", "This checkout attempt was already used with different details. Start a new donation.");
      }
      if (existing.paymentStatus === "verified" || existing.donationId) {
        throw new HttpsError("already-exists", "This donation has already been completed.");
      }
      if (typeof existing.paypalOrderId === "string" && existing.paypalOrderId) {
        return existing.paypalOrderId;
      }
      transaction.update(attemptRef, {paymentStatus: "pending", paymentError: FieldValue.delete()});
      return "";
    }
    transaction.create(attemptRef, {
      provider: "paypal",
      paymentStatus: "pending",
      paymentReference: attemptRef.id,
      checkoutAttemptId: attemptId,
      amount: roundedAmount,
      currency: donationCurrency,
      donorName: displayName,
      donorEmail: email || null,
      givingFrequency: "One time",
      createdAt: FieldValue.serverTimestamp(),
    });
    return "";
  });
  if (existingOrderId) return {attemptId: attemptRef.id, donationId: attemptRef.id, orderId: existingOrderId};

  try {
    const order = await createPayPalOrder({
      clientId: paypalClientId.value(),
      clientSecret: paypalClientSecret.value(),
      amount: donationAmount,
      currency: donationCurrency,
      reference: attemptRef.id,
      description: "Donation to Wahome Foundation",
      requestId: attemptId,
      landingPage: "GUEST_CHECKOUT",
      shippingPreference: "NO_SHIPPING",
    }, paypalMode.value());
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(attemptRef);
      const existing = snapshot.data();
      if (!snapshot.exists || existing?.provider !== "paypal") {
        throw new HttpsError("not-found", "We could not save this checkout attempt. Please contact the foundation before retrying.");
      }
      if (existing.paymentStatus === "verified" || existing.donationId) return;
      if (existing.paypalOrderId && existing.paypalOrderId !== order.id) {
        throw new HttpsError("already-exists", "A different PayPal order is already attached to this checkout attempt.");
      }
      transaction.update(attemptRef, {paypalOrderId: order.id, paymentStatus: "pending", paymentStartedAt: FieldValue.serverTimestamp()});
    });
    return {attemptId: attemptRef.id, donationId: attemptRef.id, orderId: order.id};
  } catch (error) {
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(attemptRef);
      if (snapshot.exists && !snapshot.data()?.paypalOrderId && snapshot.data()?.paymentStatus !== "verified") {
        transaction.update(attemptRef, {paymentStatus: "failed", paymentError: "checkout_creation_failed"});
      }
    });
    console.error("PayPal donation order creation failed", error instanceof Error ? error.message : "unknown error");
    throw new HttpsError("unavailable", "PayPal checkout could not start right now. Please try again.");
  }
});

export const captureDonationPayPalOrder = onCall({
  secrets: [paypalClientId, paypalClientSecret],
  timeoutSeconds: 30,
}, async (request) => {
  const data = request.data as Record<string, unknown> | null;
  const attemptId = typeof data?.attemptId === "string" ? data.attemptId.trim() :
    typeof data?.donationId === "string" ? data.donationId.trim() : "";
  const orderId = typeof data?.orderId === "string" ? data.orderId.trim() : "";
  if (!attemptId || !orderId) throw new HttpsError("invalid-argument", "The PayPal donation reference is invalid.");
  const attemptRef = db.collection("donationAttempts").doc(attemptId);
  const attemptSnapshot = await attemptRef.get();
  const legacyDonationRef = db.collection("donations").doc(attemptId);
  const isLegacyDonation = !attemptSnapshot.exists;
  const sourceRef = isLegacyDonation ? legacyDonationRef : attemptRef;
  const snapshot = isLegacyDonation ? await legacyDonationRef.get() : attemptSnapshot;
  const donation = snapshot.data();
  if (!snapshot.exists || donation?.provider !== "paypal") throw new HttpsError("not-found", "We could not find this donation attempt.");
  if (donation.paymentStatus === "verified") return {paymentStatus: "verified" as const, receipt: donation.paymentReceipt || orderId};
  if (donation.paypalOrderId !== orderId || donation.currency !== donationCurrency || typeof donation.amount !== "number") {
    throw new HttpsError("failed-precondition", "The PayPal order does not match this donation attempt.");
  }

  let capturedOrder: PayPalOrderResult | null = null;
  try {
    capturedOrder = await capturePayPalOrder({
      clientId: paypalClientId.value(),
      clientSecret: paypalClientSecret.value(),
      amount: donation.amount.toFixed(2),
      currency: donationCurrency,
      reference: attemptId,
      description: "Donation to Wahome Foundation",
    }, orderId, paypalMode.value());
  } catch (error) {
    console.error("PayPal donation capture failed", error instanceof Error ? error.message : "unknown error");
    const missingOrder = error instanceof Error &&
      /specified resource does not exist|resource not found/i.test(error.message);
    throw new HttpsError(
      missingOrder ? "not-found" : "unavailable",
      missingOrder ?
        "PayPal could not find this checkout order. If the payment completed, use the receipt's Merchant Transaction ID with Verify capture." :
        "PayPal could not confirm this donation right now. Please try again.",
    );
  }
  if (!capturedOrder) throw new HttpsError("failed-precondition", "PayPal could not verify the completed donation amount.");
  const capture = capturedOrder.purchase_units?.[0]?.payments?.captures?.[0];
  const receipt = capture?.id || orderId;
  const finalReceipt = await finalizeDonationAttempt(sourceRef, receipt, orderId, isLegacyDonation);
  return {paymentStatus: "verified" as const, receipt: finalReceipt};
});

// Retained for compatibility with any admin sessions still running the
// previous recovery interface. New payments are verified by the webhook.
export const reconcileDonationPayPalCapture = onCall({
  secrets: [paypalClientId, paypalClientSecret],
  timeoutSeconds: 30,
}, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in with an administrator account.");
  }
  const adminDoc = await db.doc(`admins/${request.auth.uid}`).get();
  const role = adminDoc.data()?.role;
  if (!adminDoc.exists || (role !== "superadmin" && role !== "staff")) {
    throw new HttpsError("permission-denied", "Only an administrator can verify a PayPal capture.");
  }
  const data = request.data as Record<string, unknown> | null;
  const attemptId = typeof data?.attemptId === "string" ? data.attemptId.trim() :
    typeof data?.donationId === "string" ? data.donationId.trim() : "";
  const captureId = typeof data?.captureId === "string" ? data.captureId.trim() : "";
  if (!attemptId || (captureId && !/^[A-Z0-9]{10,24}$/i.test(captureId))) {
    throw new HttpsError("invalid-argument", "The PayPal donation or capture reference is invalid.");
  }
  const attemptRef = db.collection("donationAttempts").doc(attemptId);
  const attemptSnapshot = await attemptRef.get();
  const legacyDonationRef = db.collection("donations").doc(attemptId);
  const isLegacyDonation = !attemptSnapshot.exists;
  const sourceRef = isLegacyDonation ? legacyDonationRef : attemptRef;
  const snapshot = isLegacyDonation ? await legacyDonationRef.get() : attemptSnapshot;
  const donation = snapshot.data();
  if (!snapshot.exists || !donation) {
    throw new HttpsError("not-found", "We could not find this PayPal checkout attempt.");
  }
  const provider = typeof donation.provider === "string" ? donation.provider.toLowerCase() : "";
  const hasPayPalOrder = typeof donation.paypalOrderId === "string" && donation.paypalOrderId.length > 0;
  if (provider !== "paypal" && !hasPayPalOrder) {
    throw new HttpsError("not-found", "We could not find this PayPal checkout attempt.");
  }
  if (donation.paymentStatus === "verified") {
    return {paymentStatus: "verified" as const, receipt: donation.paymentReceipt || captureId};
  }
  if (typeof donation.amount !== "number" || donation.currency !== donationCurrency) {
    throw new HttpsError("failed-precondition", "The donation amount or currency does not match.");
  }
  let resolvedCaptureId = captureId;
  if (!resolvedCaptureId) {
    if (!hasPayPalOrder) {
      throw new HttpsError("failed-precondition", "This donation has no saved PayPal order to search automatically.");
    }
    try {
      resolvedCaptureId = await findPayPalCaptureIdByOrderId({
        clientId: paypalClientId.value(),
        clientSecret: paypalClientSecret.value(),
        amount: donation.amount.toFixed(2),
        currency: donationCurrency,
        reference: attemptId,
        description: "Donation to Wahome Foundation",
      }, donation.paypalOrderId as string, paypalMode.value());
    } catch (error) {
      console.error("PayPal donation transaction search failed", error instanceof Error ? error.message : "unknown error");
      throw new HttpsError("unavailable", error instanceof Error ? error.message : "PayPal could not find this donation automatically. Try again later.");
    }
  }
  let capture;
  try {
    capture = await getPayPalCapture({
      clientId: paypalClientId.value(),
      clientSecret: paypalClientSecret.value(),
      amount: donation.amount.toFixed(2),
      currency: donationCurrency,
      reference: attemptId,
      description: "Donation to Wahome Foundation",
    }, resolvedCaptureId, paypalMode.value());
  } catch (error) {
    console.error("PayPal donation capture lookup failed", error instanceof Error ? error.message : "unknown error");
    const missing = error instanceof Error && /does not exist|not found/i.test(error.message);
    throw new HttpsError(
      missing ? "not-found" : "unavailable",
      missing ?
        "PayPal could not find that capture ID in this live account. Check the Merchant Transaction ID on the receipt." :
        "PayPal could not look up this capture. Please try again.",
    );
  }
  const matchesDonation = capture.custom_id === attemptId ||
    (typeof donation.paypalOrderId === "string" &&
      capture.supplementary_data?.related_ids?.order_id === donation.paypalOrderId);
  if (capture.status !== "COMPLETED" || capture.amount?.value !== donation.amount.toFixed(2) ||
    capture.amount?.currency_code !== donationCurrency || !matchesDonation) {
    throw new HttpsError("failed-precondition", "This capture does not match the pending donation.");
  }
  const finalReceipt = await finalizeDonationAttempt(sourceRef, capture.id, donation.paypalOrderId || "", isLegacyDonation);
  return {paymentStatus: "verified" as const, receipt: finalReceipt};
});

export const reconcileRacePayPalCapture = onCall({
  secrets: [paypalClientId, paypalClientSecret],
  timeoutSeconds: 30,
}, async (request) => {
  await requirePaymentAdmin(request.auth?.uid);
  const data = request.data as Record<string, unknown> | null;

  // A group is reconciled as one unit, against its own discounted total.
  const reconcilingGroupId = readGroupId(data);
  if (reconcilingGroupId) {
    const groupCaptureId = typeof data?.captureId === "string" ? data.captureId.trim() : "";
    if (groupCaptureId && !/^[A-Z0-9]{10,24}$/i.test(groupCaptureId)) {
      throw new HttpsError("invalid-argument", "The PayPal capture reference is invalid.");
    }
    const {groupRef, group} = await loadRaceGroup(reconcilingGroupId);
    if (group.paymentStatus === "verified") {
      return {paymentStatus: "verified" as const, paymentReceipt: group.paymentReceipt || groupCaptureId};
    }
    const groupUsd = typeof group.totalUsd === "number" ? group.totalUsd : 0;
    const groupOrderId = typeof group.paypalOrderId === "string" ? group.paypalOrderId : "";
    let resolvedGroupCapture = groupCaptureId;
    if (!resolvedGroupCapture) {
      if (!groupOrderId) throw new HttpsError("failed-precondition", "This group has no saved PayPal order to search automatically.");
      try {
        resolvedGroupCapture = await findPayPalCaptureIdByOrderId({
          clientId: paypalClientId.value(),
          clientSecret: paypalClientSecret.value(),
          amount: formatRaceUsdPrice(groupUsd),
          currency: donationCurrency,
          reference: reconcilingGroupId,
          description: `Miles for Minds Run 2027 group ${group.groupReference}`,
        }, groupOrderId, paypalMode.value());
      } catch (error) {
        console.error("PayPal group transaction search failed", error instanceof Error ? error.message : "unknown error");
        throw new HttpsError("unavailable", error instanceof Error ? error.message : "PayPal could not find this group payment automatically. Try again later.");
      }
    }
    let groupCapture;
    try {
      groupCapture = await getPayPalCapture({
        clientId: paypalClientId.value(),
        clientSecret: paypalClientSecret.value(),
        amount: formatRaceUsdPrice(groupUsd),
        currency: donationCurrency,
        reference: reconcilingGroupId,
        description: `Miles for Minds Run 2027 group ${group.groupReference}`,
      }, resolvedGroupCapture, paypalMode.value());
    } catch (error) {
      console.error("PayPal group capture lookup failed", error instanceof Error ? error.message : "unknown error");
      throw new HttpsError("unavailable", "PayPal could not confirm this group capture right now. Please try again.");
    }
    const capturedGroupValue = Number(groupCapture?.amount?.value);
    if (!groupCapture || groupCapture.status !== "COMPLETED" ||
      groupCapture.amount?.currency_code !== "USD" ||
      capturedGroupValue.toFixed(2) !== formatRaceUsdPrice(groupUsd)) {
      await flagGroupForReconciliation(groupRef, resolvedGroupCapture, "The capture does not match this group's total.", Number.isFinite(capturedGroupValue) ? capturedGroupValue : undefined, groupCapture?.amount?.currency_code);
      throw new HttpsError("failed-precondition", "This PayPal capture does not match the group total. It has been flagged for review.");
    }
    const reconciled = await confirmGroupPayment(groupRef, {
      paymentMethod: "paypal",
      paymentProvider: "paypal",
      currency: "USD",
      total: groupUsd,
      amountPaid: capturedGroupValue,
      paypalCaptureId: resolvedGroupCapture,
      paymentReceipt: resolvedGroupCapture,
      paymentReconciliationRequired: FieldValue.delete(),
    }, {
      paymentMethod: "paypal",
      paymentProvider: "paypal",
      paymentReceipt: resolvedGroupCapture,
    });
    if (!reconciled.alreadyVerified) await queueGroupConfirmationEmail(groupRef.id);
    return {paymentStatus: "verified" as const, paymentReceipt: resolvedGroupCapture};
  }

  const registrationId = typeof data?.registrationId === "string" ? data.registrationId.trim() : "";
  const captureId = typeof data?.captureId === "string" ? data.captureId.trim() : "";
  if (!registrationId || (captureId && !/^[A-Z0-9]{10,24}$/i.test(captureId))) {
    throw new HttpsError("invalid-argument", "The PayPal registration or capture reference is invalid.");
  }
  const registrationRef = db.collection("eventRegistrations").doc(registrationId);
  const snapshot = await registrationRef.get();
  const registration = snapshot.data();
  if (!snapshot.exists || registration?.eventSlug !== eventSlug) {
    throw new HttpsError("not-found", "We could not find this PayPal race registration.");
  }
  if (registration.paymentStatus === "verified") {
    return {paymentStatus: "verified" as const, paymentReceipt: registration.paymentReceipt || captureId};
  }
  const pricing = getRaceTierPricing(registration.registrationTier);
  if (!pricing) {
    await registrationRef.update({paymentError: "This registration package is not eligible for PayPal checkout."});
    throw new HttpsError("failed-precondition", "This registration package does not have a PayPal price.");
  }
  const expectedUsd = expectedRaceCaptureUsd(registration);
  let resolvedCaptureId = captureId;
  if (!resolvedCaptureId) {
    if (typeof registration.paypalOrderId !== "string" || !registration.paypalOrderId) {
      throw new HttpsError("failed-precondition", "This registration has no saved PayPal order to search automatically.");
    }
    try {
      resolvedCaptureId = await findPayPalCaptureIdByOrderId({
        clientId: paypalClientId.value(),
        clientSecret: paypalClientSecret.value(),
        amount: expectedUsd,
        currency: donationCurrency,
        reference: registrationId,
        description: "Miles for Minds Run 2027 registration",
      }, registration.paypalOrderId, paypalMode.value());
    } catch (error) {
      console.error("PayPal race transaction search failed", error instanceof Error ? error.message : "unknown error");
      throw new HttpsError("unavailable", error instanceof Error ? error.message : "PayPal could not find this registration automatically. Try again later.");
    }
  }
  let capture;
  try {
    capture = await getPayPalCapture({
      clientId: paypalClientId.value(),
      clientSecret: paypalClientSecret.value(),
      amount: expectedUsd,
      currency: donationCurrency,
      reference: registrationId,
      description: "Miles for Minds Run 2027 registration",
    }, resolvedCaptureId, paypalMode.value());
  } catch (error) {
    console.error("PayPal race capture lookup failed", error instanceof Error ? error.message : "unknown error");
    const missing = error instanceof Error && /does not exist|not found/i.test(error.message);
    throw new HttpsError(
      missing ? "not-found" : "unavailable",
      missing ?
        "PayPal could not find that capture ID in this live account. Check the Merchant Transaction ID on the receipt." :
        "PayPal could not look up this capture. Please try again.",
    );
  }
  const matchesRegistration = capture.custom_id === registrationId ||
    (typeof registration.paypalOrderId === "string" &&
      capture.supplementary_data?.related_ids?.order_id === registration.paypalOrderId);
  if (!isMatchingRaceCapture(registration.registrationTier, capture, registrationId, registration.paypalOrderId, expectedUsd) || !matchesRegistration) {
    await registrationRef.update({paymentError: "PayPal payment amount or currency did not match this registration package."});
    throw new HttpsError("failed-precondition", "This completed capture does not match the selected race registration.");
  }
  await registrationRef.update({
    paymentMethod: "paypal",
    paymentProvider: "paypal",
    ...verifiedRacePaymentFields(registration.registrationTier, capture.amount!.value!),
    paymentError: FieldValue.delete(),
    paymentStatus: "verified",
    paymentReceipt: capture.id,
    paidAt: FieldValue.serverTimestamp(),
  });
  return {paymentStatus: "verified" as const, paymentReceipt: capture.id};
});

/** Registers the signed PayPal webhook once for the current REST app.
 * @param {string | undefined} uid Firebase Auth UID.
 * @return {Promise<void>} Resolves for an authorized administrator.
 */
async function requirePaymentAdmin(uid: string | undefined): Promise<void> {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in with an administrator account.");
  const adminDoc = await db.doc(`admins/${uid}`).get();
  const role = adminDoc.data()?.role;
  if (!adminDoc.exists || (role !== "superadmin" && role !== "staff")) {
    throw new HttpsError("permission-denied", "Only an administrator can configure PayPal verification.");
  }
}

type AdminManagementContext = {
  role: AdminRole;
  canManageUsers: boolean;
};

/**
 * Loads the signed-in administrator's user-management permissions.
 * @param {string | undefined} uid Firebase Auth UID.
 * @return {Promise<AdminManagementContext>} The role and management permission.
 */
async function getAdminManagementContext(uid: string | undefined): Promise<AdminManagementContext> {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in with an administrator account.");
  const adminDoc = await db.doc(`admins/${uid}`).get();
  const data = adminDoc.data();
  const role = data?.role;
  if (!adminDoc.exists || (role !== "staff" && role !== "superadmin")) {
    throw new HttpsError("permission-denied", "This account is not an authorized administrator.");
  }
  return {
    role,
    canManageUsers: hasAdminUserManagementAccess(data ?? {}),
  };
}

/** Returns user-management permissions for the signed-in administrator. */
export const getAdminUserManagementAccess = onCall({invoker: "public"}, async (request) => {
  const context = await getAdminManagementContext(request.auth?.uid);
  return {
    canManageUsers: context.canManageUsers,
    canCreateSuperadmin: context.role === "superadmin",
  };
});

/** Publicly invokable transport; authorization remains enforced by the callable handler. */
export const getAdminUserManagementAccessV2 = onCall({invoker: "public"}, async (request) => {
  const context = await getAdminManagementContext(request.auth?.uid);
  return {
    canManageUsers: context.canManageUsers,
    canCreateSuperadmin: context.role === "superadmin",
    role: context.role,
  };
});

/**
 * Loads each admin account's Firebase Auth email and name, in batches of 100.
 * Firebase Auth is the source of truth for both: an admin record created
 * outside the dashboard holds only a role, so without this the account has no
 * email to show. A lookup failure never hides a team member, because the row
 * falls back to whatever the Firestore document holds.
 * @param {string[]} uids The admin document ids (Firebase Auth UIDs).
 * @return {Promise<Map<string, AdminAuthDetails>>} Auth details by UID.
 */
async function getAdminAuthDetails(uids: string[]): Promise<Map<string, AdminAuthDetails>> {
  const details = new Map<string, AdminAuthDetails>();
  if (uids.length === 0) return details;
  const auth = getAuth(app);
  for (let start = 0; start < uids.length; start += 100) {
    const identifiers = uids.slice(start, start + 100).map((uid) => ({uid}));
    try {
      const {users} = await auth.getUsers(identifiers);
      for (const user of users) {
        details.set(user.uid, {email: user.email, displayName: user.displayName});
      }
    } catch (error) {
      console.error("Could not read Firebase Auth details for the team list", error instanceof Error ? error.message : "unknown error");
    }
  }
  return details;
}

/** Lists administrator accounts for users who can manage the team. */
export const listAdminUsers = onCall({invoker: "public"}, async (request) => {
  const context = await getAdminManagementContext(request.auth?.uid);
  if (!context.canManageUsers) {
    throw new HttpsError("permission-denied", "You do not have permission to view the team.");
  }
  const snapshot = await db.collection("admins").limit(200).get();
  const authDetails = await getAdminAuthDetails(snapshot.docs.map((document) => document.id));
  const users = snapshot.docs
    .map((document) => toAdminTeamRow(document.id, document.data(), authDetails.get(document.id)))
    .filter((row): row is AdminTeamRow => row !== null);
  return {users: sortAdminTeam(users)};
});

/** Creates an admin account and its corresponding Firestore role record. */
export const createAdminUser = onCall({invoker: "public"}, async (request) => {
  const context = await getAdminManagementContext(request.auth?.uid);
  if (!context.canManageUsers) {
    throw new HttpsError("permission-denied", "You do not have permission to add administrators.");
  }

  const data = request.data as Record<string, unknown> | null;
  if (!data) throw new HttpsError("invalid-argument", "Enter the new administrator's details.");
  const displayName = requiredText(data, "displayName", 120);
  const email = validateEmail(data.email);
  const requestedRole = data.role === undefined || data.role === null || data.role === "" ? "staff" : data.role;
  if (requestedRole !== "staff" && requestedRole !== "superadmin") {
    throw new HttpsError("invalid-argument", "Choose a valid administrator role.");
  }
  if (!canGrantAdminRole(context.role, requestedRole)) {
    throw new HttpsError("permission-denied", "Only a superadmin can grant the superadmin role.");
  }

  const auth = getAuth(app);
  let createdUser: Awaited<ReturnType<typeof auth.createUser>> | undefined;
  try {
    createdUser = await auth.createUser({
      email,
      displayName,
      emailVerified: false,
      disabled: false,
    });
    await db.collection("admins").doc(createdUser.uid).create({
      email,
      displayName,
      role: requestedRole,
      createdBy: request.auth!.uid,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    if (createdUser) {
      try {
        await auth.deleteUser(createdUser.uid);
      } catch (rollbackError) {
        console.error("Could not roll back partially created admin account", rollbackError instanceof Error ? rollbackError.message : "unknown error");
      }
    }
    const errorCode = typeof error === "object" && error !== null && "code" in error ?
      String((error as {code: unknown}).code) : "";
    if (errorCode === "auth/email-already-exists") {
      throw new HttpsError("already-exists", "A Firebase Authentication account already uses this email.");
    }
    console.error("Admin account creation failed", error instanceof Error ? error.message : "unknown error");
    throw new HttpsError("internal", "Could not create the admin account. Please try again.");
  }

  return {
    uid: createdUser.uid,
    email,
    displayName,
    role: requestedRole,
  };
});

/**
 * Removes an admin account: deletes its role record and its sign-in account.
 * Access ends at once because every admin function checks the role record.
 */
export const removeAdminUser = onCall({invoker: "public"}, async (request) => {
  const context = await getAdminManagementContext(request.auth?.uid);
  const callerUid = request.auth!.uid;
  const data = request.data as Record<string, unknown> | null;
  const targetUid = typeof data?.uid === "string" ? data.uid.trim() : "";
  if (!targetUid || targetUid.length > 128 || targetUid.includes("/")) {
    throw new HttpsError("invalid-argument", "Choose a team member to remove.");
  }

  const targetRef = db.collection("admins").doc(targetUid);
  const removed = await db.runTransaction(async (transaction) => {
    const targetDoc = await transaction.get(targetRef);
    if (!targetDoc.exists) return null;
    const targetRole = targetDoc.data()?.role;
    const superadmins = await transaction.get(
      db.collection("admins").where("role", "==", "superadmin").limit(2),
    );
    const blocker = adminRemovalBlocker({
      callerUid,
      callerRole: context.role,
      callerCanManageUsers: context.canManageUsers,
      targetUid,
      targetRole,
      superadminCount: superadmins.size,
    });
    if (blocker) throw new HttpsError("permission-denied", blocker);
    transaction.delete(targetRef);
    return {email: String(targetDoc.data()?.email ?? "")};
  });
  if (!removed) {
    throw new HttpsError("not-found", "This team member was already removed.");
  }

  const auth = getAuth(app);
  try {
    await auth.deleteUser(targetUid);
  } catch (error) {
    const errorCode = typeof error === "object" && error !== null && "code" in error ?
      String((error as {code: unknown}).code) : "";
    if (errorCode !== "auth/user-not-found") {
      // The role record is gone, so dashboard access has already ended.
      console.error("Admin role removed but sign-in account deletion failed", targetUid,
        error instanceof Error ? error.message : "unknown error");
    }
  }
  console.info("Admin account removed", {removedUid: targetUid, removedBy: callerUid});
  return {uid: targetUid, email: removed.email};
});

export const ensurePayPalWebhook = onCall({
  secrets: [paypalClientId, paypalClientSecret],
  timeoutSeconds: 30,
}, async (request) => {
  await requirePaymentAdmin(request.auth?.uid);
  const webhookUrl = `https://africa-south1-${process.env.GCLOUD_PROJECT}.cloudfunctions.net/paypalWebhook`;
  const webhookRef = db.doc("system/paypalWebhook");
  const existing = await webhookRef.get();
  if (existing.data()?.url === webhookUrl && typeof existing.data()?.webhookId === "string") {
    return {configured: true};
  }
  try {
    const webhookId = await ensurePayPalCaptureWebhook({
      clientId: paypalClientId.value(),
      clientSecret: paypalClientSecret.value(),
      amount: "0.00",
      currency: donationCurrency,
      reference: "",
      description: "PayPal payment webhook setup",
    }, webhookUrl, paypalMode.value());
    await webhookRef.set({webhookId, url: webhookUrl, updatedAt: FieldValue.serverTimestamp()});
    return {configured: true};
  } catch (error) {
    console.error("PayPal webhook setup failed", error instanceof Error ? error.message : "unknown error");
    throw new HttpsError("unavailable", "Automatic PayPal verification could not be configured. Check the PayPal app webhook permissions.");
  }
});

/** Receives and verifies PayPal capture-completed notifications.
 * @param {import("firebase-functions/v2/https").Request} request Incoming request.
 * @param {import("express").Response} response HTTP response.
 * @return {Promise<void>} Resolves after responding to PayPal.
 */
export const paypalWebhook = onRequest({
  secrets: [paypalClientId, paypalClientSecret],
  timeoutSeconds: 30,
}, async (request, response) => {
  const event = request.body as PayPalWebhookEvent | null;
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    response.status(400).send("Invalid webhook event");
    return;
  }
  const config = await db.doc("system/paypalWebhook").get();
  const webhookId = config.data()?.webhookId;
  if (typeof webhookId !== "string" || !webhookId) {
    response.status(503).send("Webhook is not configured");
    return;
  }
  const paypalHeaders: Record<string, string> = {
    "paypal-auth-algo": String(request.header("paypal-auth-algo") || ""),
    "paypal-cert-url": String(request.header("paypal-cert-url") || ""),
    "paypal-transmission-id": String(request.header("paypal-transmission-id") || ""),
    "paypal-transmission-sig": String(request.header("paypal-transmission-sig") || ""),
    "paypal-transmission-time": String(request.header("paypal-transmission-time") || ""),
  };
  if (Object.values(paypalHeaders).some((value) => !value)) {
    response.status(400).send("Missing PayPal signature headers");
    return;
  }

  try {
    const signatureValid = await verifyPayPalWebhook({
      clientId: paypalClientId.value(),
      clientSecret: paypalClientSecret.value(),
      amount: "0.00",
      currency: donationCurrency,
      reference: "",
      description: "PayPal webhook verification",
    }, webhookId, paypalHeaders, event, paypalMode.value());
    if (!signatureValid) {
      response.status(400).send("Invalid PayPal signature");
      return;
    }
    if (event.event_type !== "PAYMENT.CAPTURE.COMPLETED") {
      response.status(200).send("Event ignored");
      return;
    }
    const capture = event.resource;
    const captureId = capture?.id;
    const amount = capture?.amount?.value;
    const currency = capture?.amount?.currency_code;
    const orderId = capture?.supplementary_data?.related_ids?.order_id;
    const referenceId = capture?.custom_id;
    if (!captureId || !isSupportedWebhookCapture(capture) || !amount) {
      response.status(200).send("Capture does not match a supported payment");
      return;
    }

    let attemptRef = referenceId ? db.collection("donationAttempts").doc(referenceId) : null;
    let attemptData = attemptRef ? (await attemptRef.get()).data() : undefined;
    if (!attemptData && orderId) {
      const attemptMatches = await db.collection("donationAttempts").where("paypalOrderId", "==", orderId).limit(2).get();
      if (attemptMatches.size === 1) {
        attemptRef = attemptMatches.docs[0].ref;
        attemptData = attemptMatches.docs[0].data();
      }
    }
    if (attemptRef && attemptData?.provider === "paypal" && typeof attemptData.amount === "number" &&
      attemptData.amount.toFixed(2) === amount && attemptData.currency === currency) {
      await finalizeDonationAttempt(attemptRef, captureId, orderId || "");
      response.status(200).send("Donation recorded");
      return;
    }

    let docRef = referenceId ? db.collection("donations").doc(referenceId) : null;
    let docData = docRef ? (await docRef.get()).data() : undefined;
    let isDonation = docData?.provider === "paypal";
    if (!docData && orderId) {
      const donationMatches = await db.collection("donations").where("paypalOrderId", "==", orderId).limit(2).get();
      if (donationMatches.size === 1) {
        docRef = donationMatches.docs[0].ref;
        docData = donationMatches.docs[0].data();
        isDonation = docData.provider === "paypal";
      }
    }
    if (docRef && isDonation && typeof docData?.amount === "number" && docData.amount.toFixed(2) === amount) {
      await finalizeDonationAttempt(docRef, captureId, orderId || docRef.id, true);
      response.status(200).send("Donation updated");
      return;
    }

    /*
     * A group pays once for everyone, so a capture may belong to a group
     * rather than a single registration. Groups are checked first, by the
     * reference PayPal carries or by the saved order id.
     */
    let groupRef = referenceId ? db.collection("raceGroups").doc(referenceId) : null;
    let groupData = groupRef ? (await groupRef.get()).data() : undefined;
    if (!groupData && orderId) {
      const groupMatches = await db.collection("raceGroups").where("paypalOrderId", "==", orderId).limit(2).get();
      if (groupMatches.size === 1) {
        groupRef = groupMatches.docs[0].ref;
        groupData = groupMatches.docs[0].data();
      }
    }
    if (groupRef && groupData?.eventSlug === eventSlug) {
      if (groupData.paymentStatus === "verified") {
        response.status(200).send("Group already confirmed");
        return;
      }
      const groupUsd = typeof groupData.totalUsd === "number" ? groupData.totalUsd : 0;
      const usable = checkOrderUsable(groupData, orderId || "", groupUsd);
      const amountMatches = amount === formatRaceUsdPrice(groupUsd);
      if (!usable.usable || !amountMatches) {
        /*
         * Money arrived for a total that is no longer current, or for a group
         * that can no longer accept it. It is flagged, never ignored and never
         * auto-confirmed.
         */
        await flagGroupForReconciliation(groupRef, captureId, usable.usable ?
          "A capture arrived for an amount that does not match the group total." :
          `A capture arrived but the order could not be used: ${usable.reason}.`,
        Number(amount), "USD");
        response.status(200).send("Group payment flagged for reconciliation");
        return;
      }
      const confirmedByHook = await confirmGroupPayment(groupRef, {
        paymentMethod: "paypal",
        paymentProvider: "paypal",
        currency: "USD",
        total: groupUsd,
        amountPaid: Number(amount),
        paypalCaptureId: captureId,
        paymentReceipt: captureId,
      }, {
        paymentMethod: "paypal",
        paymentProvider: "paypal",
        paymentReceipt: captureId,
      });
      if (!confirmedByHook.alreadyVerified) await queueGroupConfirmationEmail(groupRef.id);
      response.status(200).send("Group registration updated");
      return;
    }

    docRef = referenceId ? db.collection("eventRegistrations").doc(referenceId) : null;
    docData = docRef ? (await docRef.get()).data() : undefined;
    if (!docData && orderId) {
      const registrationMatches = await db.collection("eventRegistrations").where("paypalOrderId", "==", orderId).limit(2).get();
      if (registrationMatches.size === 1) {
        docRef = registrationMatches.docs[0].ref;
        docData = registrationMatches.docs[0].data();
      }
    }
    const registrationReferenceMatches = Boolean(docRef && (
      referenceId === docRef.id || (orderId && docData?.paypalOrderId === orderId)
    ));
    if (docRef && docData?.eventSlug === eventSlug && registrationReferenceMatches) {
      const pricing = getRaceTierPricing(docData.registrationTier);
      const matchingCapture = isMatchingRaceCapture(docData.registrationTier, capture, docRef.id, docData.paypalOrderId, expectedRaceCaptureUsd(docData));
      if (!pricing || !matchingCapture) {
        if (docData.paymentStatus !== "verified") {
          await docRef.update({paymentError: !pricing ?
            "This registration package is not eligible for PayPal checkout." :
            "PayPal payment amount or currency did not match this registration package."});
        }
        response.status(200).send("Registration payment did not match the expected package");
        return;
      }
      await db.runTransaction(async (transaction) => {
        const current = await transaction.get(docRef!);
        if (current.exists && current.data()?.paymentStatus !== "verified") {
          transaction.update(docRef!, {
            paymentMethod: "paypal",
            paymentProvider: "paypal",
            ...verifiedRacePaymentFields(docData.registrationTier, amount!),
            paymentStatus: "verified",
            paymentReceipt: captureId,
            paidAt: FieldValue.serverTimestamp(),
            paymentError: FieldValue.delete(),
          });
        }
      });
      response.status(200).send("Registration updated");
      return;
    }
    response.status(200).send("No matching payment record");
  } catch (error) {
    console.error("PayPal webhook processing failed", error instanceof Error ? error.message : "unknown error");
    response.status(500).send("Webhook processing failed");
  }
});

/**
 * Whether group confirmation emails may be queued at all.
 *
 * Off unless it is explicitly turned on. While it is off nothing whatsoever
 * is written to the mail collection, and confirmationEmailQueuedAt is left
 * absent, so a group never reads as having been emailed when it was not.
 * @return {boolean} True only when the setting is exactly "true".
 */
function groupEmailEnabled(): boolean {
  return groupConfirmationEmail.value().trim().toLowerCase() === "true";
}

/**
 * Queues the group's one confirmation email, if the setting allows it.
 *
 * Writes the mail document and the sentinel together, so the sentinel can
 * never claim an email that was not queued. A group already carrying the
 * sentinel is left alone, which is what keeps a capture and a webhook from
 * producing two emails.
 * @param {string} groupId The group document id.
 */
async function queueGroupConfirmationEmail(groupId: string): Promise<void> {
  if (!groupEmailEnabled()) return;
  try {
    const groupRef = db.collection("raceGroups").doc(groupId);
    const [groupSnapshot, memberSnapshot] = await Promise.all([
      groupRef.get(),
      db.collection("eventRegistrations").where("groupId", "==", groupId).get(),
    ]);
    const group = groupSnapshot.data();
    if (!group || group.confirmationEmailQueuedAt) return;
    const participants = memberSnapshot.docs
      .filter((document) => liveGroupMember(document.data()))
      .sort((left, right) => Number(left.data().groupMemberIndex ?? 0) - Number(right.data().groupMemberIndex ?? 0))
      .map((document) => {
        const member = document.data();
        return {
          name: String(member.participantName || ""),
          category: String(member.raceCategory || ""),
          tier: String(member.registrationTier || ""),
        };
      });
    const message = composeGroupConfirmationEmail({
      groupReference: String(group.groupReference || ""),
      groupName: typeof group.groupName === "string" ? group.groupName : null,
      contactName: String(group.contactName || ""),
      participants,
      subtotal: Number(group.subtotal || 0),
      discount: Number(group.discount || 0),
      total: Number(group.total || 0),
      currency: String(group.currency || "KES"),
      paymentStatus: group.paymentStatus === "verified" ? "verified" : "pending",
      paymentMethod: String(group.paymentMethod || "mpesa"),
      paybillBusinessNumber: MPESA_PAYBILL_BUSINESS_NUMBER,
      paybillAccountNumber: MPESA_PAYBILL_ACCOUNT_NUMBER,
    });
    await db.collection("mail").add({
      to: [String(group.contactEmail || "")],
      replyTo: FOUNDATION_CONTACT_EMAIL,
      message: {subject: message.subject, text: message.text, html: message.html},
      groupId,
      createdAt: FieldValue.serverTimestamp(),
    });
    await groupRef.update({confirmationEmailQueuedAt: FieldValue.serverTimestamp()});
  } catch (error) {
    // A failed email must not undo a confirmed payment.
    console.error("Group confirmation email could not be queued", error instanceof Error ? error.message : "unknown error");
  }
}

/**
 * Loads a race group by its document id.
 *
 * Only the 20-character document id opens a group. The short MFM-G reference
 * is a label for people, never a key: a four-digit label would be trivial to
 * walk through, so nothing public accepts one.
 * @param {string} groupId The group document id.
 * @return {Promise<object>} The group reference and its data.
 */
async function loadRaceGroup(groupId: string) {
  if (!groupId) throw new HttpsError("invalid-argument", "The group reference is invalid.");
  const groupRef = db.collection("raceGroups").doc(groupId);
  const snapshot = await groupRef.get();
  const group = snapshot.data();
  if (!snapshot.exists || !group || group.eventSlug !== eventSlug) {
    throw new HttpsError("not-found", "We could not find this group registration.");
  }
  return {groupRef, group};
}

/**
 * Reads the group id from a callable payload, if it carries one.
 * @param {unknown} raw The request data.
 * @return {string} The trimmed group id, or an empty string.
 */
function readGroupId(raw: unknown): string {
  const data = raw as Record<string, unknown> | null;
  return typeof data?.groupId === "string" ? data.groupId.trim() : "";
}

/**
 * The live members of a group: everyone not withdrawn and not cancelled.
 * @param {object} member The stored registration fields.
 * @return {boolean} True when the member still counts.
 */
const liveGroupMember = (member: FirebaseFirestore.DocumentData): boolean =>
  member.memberStatus !== "withdrawn" && member.registrationStatus !== "cancelled";

/**
 * Marks a whole group paid, in one transaction, exactly once.
 *
 * Returns without writing if the group is already verified, so a capture and
 * a webhook both arriving produce one confirmation and one email rather than
 * two. Withdrawn members are skipped: a member withdrawn before payment is
 * part of neither the head count nor the money.
 * @param {DocumentReference} groupRef The group document.
 * @param {object} payment The payment fields to stamp on the group.
 * @param {object} memberPayment The fields to stamp on each live member.
 * @return {Promise<object>} Whether this call was the one that confirmed it.
 */
async function confirmGroupPayment(
  groupRef: DocumentReference,
  payment: Record<string, unknown>,
  memberPayment: Record<string, unknown>,
): Promise<{alreadyVerified: boolean; memberCount: number}> {
  const membersQuery = db.collection("eventRegistrations").where("groupId", "==", groupRef.id);
  return db.runTransaction(async (transaction) => {
    const [groupSnapshot, memberSnapshot] = await Promise.all([
      transaction.get(groupRef),
      transaction.get(membersQuery),
    ]);
    const group = groupSnapshot.data();
    if (!groupSnapshot.exists || !group) {
      throw new HttpsError("not-found", "We could not find this group registration.");
    }
    if (group.paymentStatus === "verified") {
      return {alreadyVerified: true, memberCount: Number(group.participantCount || 0)};
    }
    const live = memberSnapshot.docs.filter((document) => liveGroupMember(document.data()));
    transaction.update(groupRef, {
      ...payment,
      paymentStatus: "verified",
      paidAt: FieldValue.serverTimestamp(),
      paymentError: FieldValue.delete(),
    });
    for (const member of live) {
      transaction.update(member.ref, {
        ...memberPayment,
        paymentStatus: "verified",
        paidAt: FieldValue.serverTimestamp(),
        paymentError: FieldValue.delete(),
      });
    }
    return {alreadyVerified: false, memberCount: live.length};
  });
}

/**
 * Records a payment that arrived for a group that could not accept it.
 *
 * An old total or a cancelled group. The money is never ignored and never
 * auto-confirmed: it is flagged so staff can reconcile it by hand.
 * @param {DocumentReference} groupRef The group document.
 * @param {string} captureId The capture PayPal reported.
 * @param {string} reason Why it could not be applied.
 * @param {number} [amount] The amount captured.
 * @param {string} [currency] The currency captured.
 */
async function flagGroupForReconciliation(
  groupRef: DocumentReference,
  captureId: string,
  reason: string,
  amount?: number,
  currency?: string,
): Promise<void> {
  await groupRef.update({
    ...reconciliationFields(captureId, reason, amount, currency),
    paymentReconciliationAt: FieldValue.serverTimestamp(),
  });
  console.error("Race group payment needs reconciliation", {groupId: groupRef.id, reason, captureId});
}

export const startRacePayPalOrder = onCall({
  secrets: [paypalClientId, paypalClientSecret],
  timeoutSeconds: 30,
}, async (request) => {
  const data = request.data as Record<string, unknown> | null;

  /*
   * A group pays once for everyone, at its own discounted dollar total. The
   * amount comes from the stored group, never from the browser.
   */
  const payingGroupId = readGroupId(data);
  if (payingGroupId) {
    const {groupRef, group} = await loadRaceGroup(payingGroupId);
    if (group.registrationStatus === "cancelled") {
      throw new HttpsError("failed-precondition", "This group has been cancelled.");
    }
    if (group.paymentStatus === "verified") {
      throw new HttpsError("failed-precondition", "This group has already been paid.");
    }
    const groupUsd = typeof group.totalUsd === "number" ? group.totalUsd : 0;
    if (groupUsd <= 0) {
      throw new HttpsError("failed-precondition", "This group has no PayPal total.");
    }
    // A saved order is reused only while it is still for the current total.
    if (
      group.paymentProvider === "paypal" &&
      typeof group.paypalOrderId === "string" && group.paypalOrderId &&
      group.paypalOrderAmountUsd === groupUsd
    ) {
      return {orderId: group.paypalOrderId, amountUsd: groupUsd, paymentStatus: "pending" as const};
    }
    let createdGroupOrder;
    try {
      createdGroupOrder = await createPayPalOrder({
        amount: formatRaceUsdPrice(groupUsd),
        currency: "USD",
        reference: payingGroupId,
        description: `Miles for Minds Run 2027 group ${group.groupReference}`,
        clientId: paypalClientId.value(),
        clientSecret: paypalClientSecret.value(),
        requestId: `race-group-${payingGroupId}-${groupUsd}`,
      }, paypalMode.value());
    } catch (error) {
      console.error("PayPal group order creation failed", error instanceof Error ? error.message : "unknown error");
      throw new HttpsError("unavailable", "PayPal checkout could not start right now. Please try again.");
    }
    await groupRef.update({
      paymentProvider: "paypal",
      paymentMethod: "paypal",
      currency: "USD",
      total: groupUsd,
      subtotal: typeof group.subtotalUsd === "number" ? group.subtotalUsd : group.subtotal,
      discount: typeof group.discountUsd === "number" ? group.discountUsd : group.discount,
      paypalOrderId: createdGroupOrder.id,
      paypalOrderAmountUsd: groupUsd,
      paymentError: FieldValue.delete(),
    });
    return {orderId: createdGroupOrder.id, amountUsd: groupUsd, paymentStatus: "pending" as const};
  }

  const registrationId = typeof data?.registrationId === "string" ? data.registrationId.trim() : "";
  if (!registrationId) throw new HttpsError("invalid-argument", "The registration reference is invalid.");
  const registrationRef = db.collection("eventRegistrations").doc(registrationId);
  const snapshot = await registrationRef.get();
  const registration = snapshot.data();
  if (!snapshot.exists || registration?.eventSlug !== eventSlug) throw new HttpsError("not-found", "We could not find this race registration.");
  if (registration.paymentStatus === "verified") throw new HttpsError("failed-precondition", "This registration has already been paid.");
  if (registration.groupId) throw new HttpsError("failed-precondition", "This entry is part of a group. The group pays once for everyone.");
  const pricing = getRaceTierPricing(registration.registrationTier);
  if (!pricing) {
    await registrationRef.update({paymentError: "This registration package is not eligible for PayPal checkout."});
    throw new HttpsError("failed-precondition", "This registration package does not have a PayPal price.");
  }
  /*
   * A saved order is reused only while its amount still matches the tier
   * price. Once the price moves, the saved order is abandoned and a fresh one
   * is created below instead of failing the checkout. PayPal's idempotency key
   * carries the price, so a new price produces a new key and a genuinely new
   * order rather than a duplicate of the stale one. Nothing is lost: an order
   * that was never captured took no money.
   */
  if (
    registration.paymentProvider === "paypal" &&
    typeof registration.paypalOrderId === "string" &&
    registration.paypalOrderId &&
    registration.paypalOrderAmountUsd === pricing.usd
  ) {
    return {orderId: registration.paypalOrderId, amountUsd: pricing.usd, paymentStatus: "pending" as const};
  }
  let created;
  try {
    created = await createRaceOrderForRegistration(registration, registrationId, (input) => createPayPalOrder({
      ...input,
      clientId: paypalClientId.value(),
      clientSecret: paypalClientSecret.value(),
      requestId: `race-${registrationId}-${pricing.usd}`,
    }, paypalMode.value()));
  } catch (error) {
    const message = error instanceof Error ? error.message : "PayPal checkout could not be created.";
    if (!getRaceTierPricing(registration.registrationTier)) {
      await registrationRef.update({paymentError: "This registration package is not eligible for PayPal checkout."});
      throw new HttpsError("failed-precondition", "This registration package does not have a PayPal price.");
    }
    console.error("PayPal race order creation failed", message);
    throw new HttpsError("unavailable", "PayPal checkout could not start right now. Please try again.");
  }
  await registrationRef.update({
    paymentProvider: "paypal",
    paypalOrderId: created.order.id,
    paypalOrderAmountUsd: created.amountUsd,
    paymentError: FieldValue.delete(),
  });
  return {orderId: created.order.id, amountUsd: created.amountUsd, paymentStatus: "pending" as const};
});

export const captureRacePayPalOrder = onCall({
  secrets: [paypalClientId, paypalClientSecret],
  timeoutSeconds: 30,
}, async (request) => {
  const data = request.data as Record<string, unknown> | null;
  const capturingGroupId = readGroupId(data);
  if (capturingGroupId) {
    const groupOrderId = typeof data?.orderId === "string" ? data.orderId.trim() : "";
    if (!groupOrderId) throw new HttpsError("invalid-argument", "The PayPal group reference is invalid.");
    const {groupRef, group} = await loadRaceGroup(capturingGroupId);
    if (group.paymentStatus === "verified") {
      return {paymentStatus: "verified" as const, paymentReceipt: group.paymentReceipt || groupOrderId, currency: "USD" as const, amount: Number(group.total || 0)};
    }
    const groupUsd = typeof group.totalUsd === "number" ? group.totalUsd : 0;

    /*
     * Refused before PayPal is asked to capture anything. Every refusal here
     * happens while no money has moved, which is the only safe moment: once a
     * capture exists, the payment has to be reconciled rather than rejected.
     */
    const usability = checkOrderUsable(group, groupOrderId, groupUsd);
    if (!usability.usable) {
      await groupRef.update({paymentError: usability.message ?? "This PayPal order can no longer be paid."});
      throw new HttpsError("failed-precondition", usability.message ?? "This PayPal order can no longer be paid.");
    }

    const expectedGroupUsd = formatRaceUsdPrice(groupUsd);
    let groupCapture;
    try {
      const capturedOrder = await capturePayPalOrder({
        amount: expectedGroupUsd,
        currency: "USD",
        reference: capturingGroupId,
        description: `Miles for Minds Run 2027 group ${group.groupReference}`,
        clientId: paypalClientId.value(),
        clientSecret: paypalClientSecret.value(),
      }, groupOrderId, paypalMode.value(), (diagnostics) => {
        console.error("PayPal group capture verification mismatch", {
          environment: paypalMode.value() === "live" ? "live" : "sandbox",
          ...diagnostics,
        });
      });
      groupCapture = capturedOrder?.purchase_units?.[0]?.payments?.captures?.[0];
      if (groupCapture) {
        groupCapture = {
          ...groupCapture,
          reference_id: capturedOrder?.purchase_units?.[0]?.reference_id,
          payer_email: capturedOrder?.payer?.email_address,
        };
      }
    } catch (error) {
      // The same split as the individual rail, for the same reason.
      if (error instanceof PayPalCaptureRefused) {
        await groupRef.update({paymentError: error.adminReason});
        throw new HttpsError("failed-precondition", error.buyerMessage);
      }
      console.error("PayPal group capture failed", error instanceof Error ? error.message : "unknown error");
      throw new HttpsError("unavailable", "PayPal could not confirm this group payment right now. Please try again.");
    }

    const capturedValue = Number(groupCapture?.amount?.value);
    const amountMatches = capturedValue.toFixed(2) === expectedGroupUsd;
    const currencyMatches = groupCapture?.amount?.currency_code === "USD";
    if (!groupCapture || groupCapture.status !== "COMPLETED" || !amountMatches || !currencyMatches) {
      /*
       * Money may well have been taken here. It is never ignored: the group is
       * flagged so staff reconcile it, rather than being auto-confirmed on a
       * figure that does not match.
       */
      if (groupCapture?.id) {
        await flagGroupForReconciliation(groupRef, groupCapture.id, "The captured amount or currency did not match the group total.", Number.isFinite(capturedValue) ? capturedValue : undefined, groupCapture?.amount?.currency_code);
      }
      throw new HttpsError("failed-precondition", "PayPal could not verify the group payment amount. The Foundation has been notified.");
    }

    const confirmed = await confirmGroupPayment(groupRef, {
      paymentMethod: "paypal",
      paymentProvider: "paypal",
      currency: "USD",
      total: groupUsd,
      amountPaid: capturedValue,
      paypalCaptureId: groupCapture.id || null,
      payerEmail: typeof groupCapture.payer_email === "string" ? groupCapture.payer_email : null,
      paymentReceipt: groupCapture.id || groupOrderId,
    }, {
      paymentMethod: "paypal",
      paymentProvider: "paypal",
      paymentReceipt: groupCapture.id || groupOrderId,
    });
    if (!confirmed.alreadyVerified) await queueGroupConfirmationEmail(groupRef.id);
    return {paymentStatus: "verified" as const, paymentReceipt: groupCapture.id || groupOrderId, currency: "USD" as const, amount: capturedValue};
  }

  const registrationId = typeof data?.registrationId === "string" ? data.registrationId.trim() : "";
  const orderId = typeof data?.orderId === "string" ? data.orderId.trim() : "";
  if (!registrationId || !orderId) throw new HttpsError("invalid-argument", "The PayPal registration reference is invalid.");
  const registrationRef = db.collection("eventRegistrations").doc(registrationId);
  const snapshot = await registrationRef.get();
  const registration = snapshot.data();
  if (!snapshot.exists || registration?.eventSlug !== eventSlug) throw new HttpsError("not-found", "We could not find this race registration.");
  if (registration.paymentStatus === "verified") return {paymentStatus: "verified" as const, paymentReceipt: registration.paymentReceipt || orderId};
  const pricing = getRaceTierPricing(registration.registrationTier);
  if (!pricing) {
    await registrationRef.update({paymentError: "This registration package is not eligible for PayPal checkout."});
    throw new HttpsError("failed-precondition", "This registration package does not have a PayPal price.");
  }
  const legacyOrder = isLegacyRaceOrder(registration);
  if (registration.paymentProvider !== "paypal" || registration.paypalOrderId !== orderId || (!legacyOrder && registration.paypalOrderAmountUsd !== pricing.usd)) {
    throw new HttpsError("failed-precondition", "The PayPal order does not match this race registration.");
  }

  const expectedUsd = expectedRaceCaptureUsd(registration);
  let verifiedCapture;
  try {
    verifiedCapture = await verifyRacePayment(registration.registrationTier, registrationId, orderId, async (input) => {
      const capturedOrder = await capturePayPalOrder({
        ...input,
        clientId: paypalClientId.value(),
        clientSecret: paypalClientSecret.value(),
      }, orderId, paypalMode.value(), (diagnostics) => {
        console.error("PayPal race capture verification mismatch", {
          environment: paypalMode.value() === "live" ? "live" : "sandbox",
          ...diagnostics,
        });
      });
      const capture = capturedOrder?.purchase_units?.[0]?.payments?.captures?.[0];
      const reference = capturedOrder?.purchase_units?.[0]?.reference_id;
      // The payer email sits on the order, not the capture, so carry it across.
      // It takes no part in verification; it is stored so staff can trace a refund.
      return capture ? {
        ...capture,
        reference_id: reference,
        payer_email: capturedOrder?.payer?.email_address,
      } : null;
    }, expectedUsd);
  } catch (error) {
    /*
     * PayPal refused the capture, so no money moved. Say which refusal
     * it was: a declined card is the buyer's to act on, and telling
     * them the amount did not match sent them looking in the wrong
     * place. The register keeps the same reason, so staff and buyer
     * are never told two different stories about one payment.
     */
    if (error instanceof PayPalCaptureRefused) {
      await registrationRef.update({paymentError: error.adminReason});
      throw new HttpsError("failed-precondition", error.buyerMessage);
    }
    const message = error instanceof Error ? error.message : "unknown error";
    if (message.includes("did not match this registration package")) {
      await registrationRef.update({paymentError: "PayPal payment amount or currency did not match this registration package."});
      throw new HttpsError("failed-precondition", "PayPal could not verify the completed registration amount.");
    }
    console.error("PayPal race capture failed", message);
    throw new HttpsError("unavailable", "PayPal could not confirm this registration payment right now. Please try again.");
  }
  const capture = verifiedCapture.capture;
  const capturedUsd = verifiedCapture.paymentFields.feeUsd;
  await registrationRef.update({
    ...verifiedCapture.paymentFields,
    paymentStatus: "verified",
    paymentMethod: "paypal",
    // The record's money of record: what PayPal actually captured, in its own
    // currency. feeKes stays the tier list price and is never added to this.
    currency: "USD",
    amount: capturedUsd,
    paypalCaptureId: capture?.id || null,
    payerEmail: verifiedCapture.payerEmail,
    paymentReceipt: capture?.id || orderId,
    paidAt: FieldValue.serverTimestamp(),
    paymentError: FieldValue.delete(),
  });
  return {
    paymentStatus: "verified" as const,
    paymentReceipt: capture?.id || orderId,
    currency: "USD" as const,
    amount: capturedUsd,
  };
});

/*
 * Staff only. The public checkout never needs this: captureRacePayPalOrder
 * returns the status directly. Left open, it lets anyone holding a
 * registration id read whether that registration was paid and its receipt.
 */
export const getRacePaymentStatus = onCall(async (request) => {
  await requirePaymentAdmin(request.auth?.uid);
  const data = request.data as Record<string, unknown> | null;
  /*
   * Status only, for a group as for an individual. No participant list, no
   * contact details: nothing here needs them, and a payment status call is
   * not the place to hand them out.
   */
  const statusGroupId = readGroupId(data);
  if (statusGroupId) {
    const {group} = await loadRaceGroup(statusGroupId);
    return {
      paymentStatus: group.paymentStatus || "pending",
      paymentReceipt: group.paymentReceipt || null,
    };
  }
  const registrationId = typeof data?.registrationId === "string" ? data.registrationId.trim() : "";
  if (!registrationId) throw new HttpsError("invalid-argument", "The registration reference is invalid.");
  const registration = await db.collection("eventRegistrations").doc(registrationId).get();
  const details = registration.data();
  if (!registration.exists || details?.eventSlug !== eventSlug) {
    throw new HttpsError("not-found", "We could not find this race registration.");
  }
  return {
    paymentStatus: details.paymentStatus || "pending",
    paymentReceipt: details.paymentReceipt || null,
  };
});

/*
 * Releases an abandoned PayPal order so the entry can be paid by M-Pesa.
 *
 * A participant who starts PayPal checkout and gives up leaves a registration
 * holding a PayPal order it will never pay. confirmRaceRegistration refuses
 * such a record on purpose, because marking it paid while an uncaptured order
 * exists could hide a real payment. This is the way out: it asks PayPal
 * whether that order ever took money, and only if it did not does it release
 * the order and put the record back on the M-Pesa rail, after which the
 * ordinary Confirm payment action works.
 *
 * The order id is kept in abandonedPaypalOrderId rather than thrown away, so
 * the trail from a later PayPal query back to this registration survives.
 *
 * If PayPal cannot be reached, or does not recognise the order, nothing is
 * changed. Guessing "probably unpaid" from a failed lookup is exactly the
 * mistake this action exists to prevent.
 */
export const switchRaceRegistrationToMpesa = onCall({
  secrets: [paypalClientId, paypalClientSecret],
  timeoutSeconds: 30,
}, async (request) => {
  await requirePaymentAdmin(request.auth?.uid);
  const adminUid = request.auth?.uid ?? "";
  const data = request.data as Record<string, unknown> | null;

  /*
   * A group moving to M-Pesa is re-priced in shillings on the server from its
   * stored shilling total, never from anything the browser sends.
   */
  const switchingGroupId = readGroupId(data);
  if (switchingGroupId) {
    const {groupRef, group} = await loadRaceGroup(switchingGroupId);
    if (group.paymentStatus === "verified") {
      throw new HttpsError("failed-precondition", "This group is already paid. There is nothing to switch.");
    }
    const groupOrderId = typeof group.paypalOrderId === "string" ? group.paypalOrderId : "";
    if (!groupOrderId) {
      throw new HttpsError("failed-precondition", "This group has no PayPal order to release.");
    }
    const groupKes = typeof group.totalKes === "number" ? group.totalKes : 0;
    if (groupKes <= 0) throw new HttpsError("failed-precondition", "This group has no M-Pesa total.");

    let groupOrder;
    try {
      groupOrder = await getPayPalOrder({
        clientId: paypalClientId.value(),
        clientSecret: paypalClientSecret.value(),
        amount: formatRaceUsdPrice(typeof group.paypalOrderAmountUsd === "number" ? group.paypalOrderAmountUsd : Number(group.totalUsd || 0)),
        currency: donationCurrency,
        reference: switchingGroupId,
        description: `Miles for Minds Run 2027 group ${group.groupReference}`,
      }, groupOrderId, paypalMode.value());
    } catch (error) {
      console.error("PayPal group order lookup failed", error instanceof Error ? error.message : "unknown error");
      throw new HttpsError("unavailable", "PayPal could not confirm whether this order was paid, so nothing was changed. Try again, or use the PayPal reconciliation tools.");
    }
    if (paypalOrderHasPayment(groupOrder)) {
      throw new HttpsError("failed-precondition", "This PayPal order has already taken a payment. Use the PayPal reconciliation tools to record it instead of switching to M-Pesa.");
    }

    const memberSnapshot = await db.collection("eventRegistrations").where("groupId", "==", switchingGroupId).get();
    const batch = db.batch();
    batch.update(groupRef, {
      paymentMethod: "mpesa",
      paymentProvider: "mpesa",
      currency: "KES",
      subtotal: typeof group.subtotalKes === "number" ? group.subtotalKes : group.subtotal,
      discount: typeof group.discountKes === "number" ? group.discountKes : group.discount,
      total: groupKes,
      abandonedPaypalOrderId: groupOrderId,
      paypalOrderId: FieldValue.delete(),
      paypalOrderAmountUsd: FieldValue.delete(),
      switchedToMpesaAt: FieldValue.serverTimestamp(),
      switchedToMpesaBy: adminUid,
      paymentError: FieldValue.delete(),
    });
    for (const member of memberSnapshot.docs) {
      const memberData = member.data();
      batch.update(member.ref, {
        paymentMethod: "mpesa",
        paymentProvider: "mpesa",
        currency: "KES",
        amount: typeof memberData.shareKes === "number" ? memberData.shareKes : memberData.amount ?? 0,
      });
    }
    await batch.commit();
    return {paymentMethod: "mpesa" as const, currency: "KES" as const, amount: groupKes};
  }

  const registrationId = typeof data?.registrationId === "string" ? data.registrationId.trim() : "";
  if (!registrationId) throw new HttpsError("invalid-argument", "The race registration reference is invalid.");

  const registrationRef = db.collection("eventRegistrations").doc(registrationId);
  const snapshot = await registrationRef.get();
  const registration = snapshot.data();
  if (!snapshot.exists || registration?.eventSlug !== eventSlug) {
    throw new HttpsError("not-found", "We could not find this race registration.");
  }
  if (registration.paymentStatus === "verified") {
    throw new HttpsError("failed-precondition", "This registration is already paid. There is nothing to switch.");
  }
  const orderId = typeof registration.paypalOrderId === "string" ? registration.paypalOrderId : "";
  if (!orderId) {
    throw new HttpsError("failed-precondition", "This registration has no PayPal order to release.");
  }
  const pricing = getRaceTierPricing(registration.registrationTier);
  if (!pricing) {
    throw new HttpsError("failed-precondition", "This registration package has no M-Pesa price.");
  }

  let order;
  try {
    order = await getPayPalOrder({
      clientId: paypalClientId.value(),
      clientSecret: paypalClientSecret.value(),
      amount: expectedRaceCaptureUsd(registration),
      currency: donationCurrency,
      reference: registrationId,
      description: "Miles for Minds Run 2027 registration",
    }, orderId, paypalMode.value());
  } catch (error) {
    console.error("PayPal race order lookup failed", error instanceof Error ? error.message : "unknown error");
    throw new HttpsError("unavailable", "PayPal could not confirm whether this order was paid, so nothing was changed. Try again, or use the PayPal reconciliation tools.");
  }

  if (paypalOrderHasPayment(order)) {
    throw new HttpsError("failed-precondition", "This PayPal order has already taken a payment. Use the PayPal reconciliation tools to record it instead of switching to M-Pesa.");
  }

  await registrationRef.update({
    paymentMethod: "mpesa",
    paymentProvider: "mpesa",
    currency: "KES",
    amount: pricing.kes,
    abandonedPaypalOrderId: orderId,
    paypalOrderId: FieldValue.delete(),
    paypalOrderAmountUsd: FieldValue.delete(),
    switchedToMpesaAt: FieldValue.serverTimestamp(),
    switchedToMpesaBy: adminUid,
    paymentError: FieldValue.delete(),
  });
  return {paymentMethod: "mpesa" as const, currency: "KES" as const, amount: pricing.kes};
});

export const confirmRaceRegistration = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in with an administrator account to confirm race registrations.");
  const adminDoc = await db.doc(`admins/${request.auth.uid}`).get();
  const role = adminDoc.data()?.role;
  if (!adminDoc.exists || (role !== "superadmin" && role !== "staff")) {
    throw new HttpsError("permission-denied", "Only event staff can confirm race registrations.");
  }
  const data = request.data as Record<string, unknown> | null;
  const registrationId = typeof data?.registrationId === "string" ? data.registrationId.trim() : "";
  if (!registrationId) throw new HttpsError("invalid-argument", "The race registration reference is invalid.");
  const registrationRef = db.collection("eventRegistrations").doc(registrationId);
  const snapshot = await registrationRef.get();
  const registration = snapshot.data();
  if (!snapshot.exists || registration?.eventSlug !== eventSlug) throw new HttpsError("not-found", "We could not find this race registration.");
  if (registration.paymentStatus === "verified") return {paymentStatus: "verified" as const};
  /*
   * A group pays once for everyone, so one member cannot be confirmed on
   * their own: doing so would record money nobody paid separately and leave
   * the group's own total disagreeing with its members.
   */
  if (registration.groupId) {
    throw new HttpsError("failed-precondition", "This entry is part of a group. Confirm the group's payment instead, which confirms every participant together.");
  }
  if (registration.paymentProvider === "paypal" && typeof registration.paypalOrderId === "string") {
    throw new HttpsError("failed-precondition", "This registration has an existing PayPal order. Verify that payment through the PayPal reconciliation tools.");
  }
  /*
   * An admin confirmation means the M-Pesa Paybill payment was found on the
   * statement, so the record is stamped with the rail and the tier's KES price
   * rather than the old "admin_confirmed" label. That also corrects a record
   * left reading as PayPal by an abandoned checkout.
   *
   * A registration already verified by PayPal never reaches here: the early
   * return above leaves PayPal's own currency and amount untouched.
   *
   * Beneficiary-school students pay nothing, so they keep school_sponsored
   * with no currency and no amount.
   *
   * The amount is the tier list price, which is what was asked for, not a
   * reading of the statement. M-Pesa does not report the paid figure back to
   * us, so an under- or over-payment is not visible here.
   */
  const schoolSponsored = registration.registrationTier === "Beneficiary school student";
  const confirmedPricing = getRaceTierPricing(registration.registrationTier);
  await registrationRef.update({
    paymentStatus: "verified",
    paymentMethod: schoolSponsored ? "school_sponsored" : "mpesa",
    currency: schoolSponsored ? null : "KES",
    amount: schoolSponsored ? 0 : (confirmedPricing?.kes ?? registration.feeKes ?? 0),
    paidAt: schoolSponsored ? null : FieldValue.serverTimestamp(),
    adminConfirmedAt: FieldValue.serverTimestamp(),
    adminConfirmedBy: request.auth.uid,
  });
  return {paymentStatus: "verified" as const};
});

/*
 * Staff confirm a whole group's payment in one action.
 *
 * An M-Pesa group must be confirmed with the confirmation code from the
 * statement. The account number is the same for every payer, so the code is
 * the only thing that ties a particular payment to a particular group, and a
 * code already used to confirm another group is refused inside the
 * transaction rather than silently confirming two groups from one payment.
 *
 * Withdrawn members are skipped: a member withdrawn before payment is part of
 * neither the head count nor the money.
 */
export const confirmRaceGroup = onCall(async (request) => {
  const uid = await requireRegistrationStaff(request, "Sign in with an administrator account to confirm group registrations.");
  const data = request.data as Record<string, unknown> | null;
  const groupId = readGroupId(data);
  const {groupRef, group} = await loadRaceGroup(groupId);
  if (group.paymentStatus === "verified") {
    return {paymentStatus: "verified" as const, alreadyVerified: true, memberCount: Number(group.participantCount || 0)};
  }
  // The rule itself lives in raceGroupChanges, so the register and this
  // callable cannot disagree about what may be confirmed by hand.
  const handRefusal = groupHandConfirmRefusal(group as Record<string, string>);
  if (handRefusal) {
    throw new HttpsError("failed-precondition", handRefusal);
  }

  const isMpesaGroup = group.paymentMethod !== "paypal";
  let transactionCode = "";
  if (isMpesaGroup) {
    try {
      transactionCode = normalizeMpesaTransactionCode(data?.mpesaTransactionCode);
    } catch (error) {
      throw new HttpsError("invalid-argument", error instanceof Error ? error.message : MPESA_CODE_MESSAGE);
    }
  }

  const membersQuery = db.collection("eventRegistrations").where("groupId", "==", groupId);
  const codeRef = transactionCode ? db.collection("raceGroupMpesaCodes").doc(transactionCode) : null;
  const confirmedKes = typeof group.totalKes === "number" ? group.totalKes : Number(group.total || 0);

  const result = await db.runTransaction(async (transaction) => {
    const reads = await Promise.all([
      transaction.get(groupRef),
      transaction.get(membersQuery),
      ...(codeRef ? [transaction.get(codeRef)] : []),
    ]);
    const groupSnapshot = reads[0] as FirebaseFirestore.DocumentSnapshot;
    const memberSnapshot = reads[1] as FirebaseFirestore.QuerySnapshot;
    const current = groupSnapshot.data();
    if (!current) throw new HttpsError("not-found", "We could not find this group registration.");
    if (current.paymentStatus === "verified") {
      return {alreadyVerified: true, memberCount: Number(current.participantCount || 0)};
    }
    if (codeRef) {
      const codeSnapshot = reads[2] as FirebaseFirestore.DocumentSnapshot;
      try {
        assertMpesaCodeUnused(codeSnapshot.exists ? codeSnapshot.data() ?? null : null, groupId);
      } catch (error) {
        if (error instanceof MpesaCodeReusedError) {
          throw new HttpsError("already-exists", error.message, {reason: "mpesa-code-reused"});
        }
        throw error;
      }
    }

    const live = memberSnapshot.docs.filter((document) => liveGroupMember(document.data()));
    transaction.update(groupRef, {
      paymentStatus: "verified",
      paymentMethod: isMpesaGroup ? "mpesa" : "paypal",
      paymentProvider: isMpesaGroup ? "mpesa" : "paypal",
      currency: isMpesaGroup ? "KES" : current.currency || "USD",
      total: isMpesaGroup ? confirmedKes : Number(current.total || 0),
      mpesaTransactionCode: transactionCode || null,
      paymentReceipt: transactionCode || current.paymentReceipt || null,
      paidAt: FieldValue.serverTimestamp(),
      adminConfirmedAt: FieldValue.serverTimestamp(),
      adminConfirmedBy: uid,
      paymentError: FieldValue.delete(),
    });
    for (const member of live) {
      const memberData = member.data();
      transaction.update(member.ref, {
        paymentStatus: "verified",
        paymentMethod: isMpesaGroup ? "mpesa" : "paypal",
        paymentProvider: isMpesaGroup ? "mpesa" : "paypal",
        currency: isMpesaGroup ? "KES" : memberData.currency || "USD",
        amount: isMpesaGroup ?
          (typeof memberData.shareKes === "number" ? memberData.shareKes : memberData.amount ?? 0) :
          memberData.amount ?? 0,
        mpesaTransactionCode: transactionCode || null,
        paymentReceipt: transactionCode || memberData.paymentReceipt || null,
        paidAt: FieldValue.serverTimestamp(),
        adminConfirmedAt: FieldValue.serverTimestamp(),
        adminConfirmedBy: uid,
      });
    }
    if (codeRef) {
      transaction.set(codeRef, {
        groupId,
        groupReference: current.groupReference || null,
        confirmedAt: FieldValue.serverTimestamp(),
        confirmedBy: uid,
      });
    }
    return {alreadyVerified: false, memberCount: live.length};
  });

  if (!result.alreadyVerified) await queueGroupConfirmationEmail(groupId);
  return {paymentStatus: "verified" as const, ...result};
});

/*
 * Shows what withdrawing one participant would do, changing nothing.
 *
 * The fingerprint it returns is handed back to withdrawRaceGroupMember, which
 * refuses to save if the group has moved on in the meantime.
 */
export const previewRaceGroupWithdrawal = onCall(async (request) => {
  await requireRegistrationStaff(request, "Sign in with an administrator account to change group registrations.");
  const data = request.data as Record<string, unknown> | null;
  const groupId = readGroupId(data);
  const memberId = typeof data?.registrationId === "string" ? data.registrationId.trim() : "";
  const {group} = await loadRaceGroup(groupId);
  const memberSnapshot = await db.collection("eventRegistrations").where("groupId", "==", groupId).get();
  try {
    const preview = previewMemberWithdrawal({
      members: memberSnapshot.docs.map((document) => ({
        id: document.id,
        registrationTier: String(document.data().registrationTier || ""),
        memberStatus: document.data().memberStatus,
        registrationStatus: document.data().registrationStatus,
      })),
      memberId,
      currency: group.currency === "USD" ? "USD" : "KES",
      currentTotal: Number(group.total || 0),
      paymentStatus: String(group.paymentStatus || "pending"),
    });
    return {
      ...preview,
      groupReference: group.groupReference || "",
      paymentMethod: group.paymentMethod || "mpesa",
      hasOpenPayPalOrder: Boolean(group.paypalOrderId),
    };
  } catch (error) {
    if (error instanceof WithdrawalError) {
      throw new HttpsError(error.reason === "last-member" ? "failed-precondition" : "invalid-argument", error.message, {reason: error.reason});
    }
    throw error;
  }
});

/*
 * Withdraws one participant from a group.
 *
 * A pending group is re-priced on the server and any PayPal order open for
 * the old total is released, so it can never be captured afterwards. A paid
 * group keeps its total and the share stays in the money received.
 *
 * The group is re-read inside the transaction and compared with the
 * fingerprint the preview was taken from. If anything has changed, nothing is
 * written and the caller is told to take a fresh preview.
 */
export const withdrawRaceGroupMember = onCall({
  secrets: [paypalClientId, paypalClientSecret],
  timeoutSeconds: 30,
}, async (request) => {
  const uid = await requireRegistrationStaff(request, "Sign in with an administrator account to change group registrations.");
  const data = request.data as Record<string, unknown> | null;
  const groupId = readGroupId(data);
  const memberId = typeof data?.registrationId === "string" ? data.registrationId.trim() : "";
  const expectedFingerprint = typeof data?.fingerprint === "string" ? data.fingerprint : "";
  if (!expectedFingerprint) throw new HttpsError("invalid-argument", "Take a fresh preview before withdrawing a participant.");

  const {groupRef, group} = await loadRaceGroup(groupId);

  /*
   * An order open for the old total must stop being payable. PayPal is asked
   * first whether it took money: if it did, nothing is changed and the admin
   * is sent to reconciliation, exactly as the switch to M-Pesa does.
   */
  const openOrderId = typeof group.paypalOrderId === "string" ? group.paypalOrderId : "";
  let releaseOrder = false;
  if (group.paymentStatus !== "verified" && openOrderId) {
    let openOrder;
    try {
      openOrder = await getPayPalOrder({
        clientId: paypalClientId.value(),
        clientSecret: paypalClientSecret.value(),
        amount: formatRaceUsdPrice(typeof group.paypalOrderAmountUsd === "number" ? group.paypalOrderAmountUsd : Number(group.totalUsd || 0)),
        currency: donationCurrency,
        reference: groupId,
        description: `Miles for Minds Run 2027 group ${group.groupReference}`,
      }, openOrderId, paypalMode.value());
    } catch (error) {
      console.error("PayPal group order lookup failed during withdrawal", error instanceof Error ? error.message : "unknown error");
      throw new HttpsError("unavailable", "PayPal could not confirm whether this group's order was paid, so nothing was changed. Try again, or use the PayPal reconciliation tools.");
    }
    if (paypalOrderHasPayment(openOrder)) {
      throw new HttpsError("failed-precondition", "This group's PayPal order has already taken a payment. Use the PayPal reconciliation tools before withdrawing anyone.");
    }
    releaseOrder = true;
  }

  const membersQuery = db.collection("eventRegistrations").where("groupId", "==", groupId);
  return db.runTransaction(async (transaction) => {
    const [groupSnapshot, memberSnapshot] = await Promise.all([
      transaction.get(groupRef),
      transaction.get(membersQuery),
    ]);
    const current = groupSnapshot.data();
    if (!current) throw new HttpsError("not-found", "We could not find this group registration.");

    const members = memberSnapshot.docs.map((document) => ({
      id: document.id,
      registrationTier: String(document.data().registrationTier || ""),
      memberStatus: document.data().memberStatus,
      registrationStatus: document.data().registrationStatus,
    }));

    let preview;
    try {
      preview = previewMemberWithdrawal({
        members,
        memberId,
        currency: current.currency === "USD" ? "USD" : "KES",
        currentTotal: Number(current.total || 0),
        paymentStatus: String(current.paymentStatus || "pending"),
      });
    } catch (error) {
      if (error instanceof WithdrawalError) {
        throw new HttpsError(error.reason === "last-member" ? "failed-precondition" : "invalid-argument", error.message, {reason: error.reason});
      }
      throw error;
    }

    /*
     * The group as it is now must be the group the preview was taken from.
     * Anything else and the figures an admin approved are already out of
     * date, so nothing is written and a new preview is returned instead.
     */
    if (preview.fingerprint !== expectedFingerprint) {
      throw new HttpsError("aborted", "This group changed while you were reviewing it. Check the new figures and try again.", {
        reason: "stale-preview",
        preview: {
          previousCount: preview.previousCount,
          newCount: preview.newCount,
          previousTotal: preview.previousTotal,
          newTotal: preview.newTotal,
          currency: preview.currency,
          groupHasPaid: preview.groupHasPaid,
          fingerprint: preview.fingerprint,
        },
      });
    }

    const memberRef = db.collection("eventRegistrations").doc(memberId);
    transaction.update(memberRef, {
      memberStatus: "withdrawn",
      withdrawnAt: FieldValue.serverTimestamp(),
      withdrawnBy: uid,
      /*
       * A member withdrawn after the group paid keeps their share in the
       * money received, so the record still matches what was taken. One
       * withdrawn before payment counts for nothing.
       */
      countsTowardMoney: preview.groupHasPaid,
    });

    if (preview.groupHasPaid) {
      transaction.update(groupRef, {
        participantCount: preview.newCount,
        withdrawnCount: FieldValue.increment(1),
      });
      return {
        groupHasPaid: true,
        participantCount: preview.newCount,
        total: preview.newTotal,
        currency: preview.currency,
        totalChanged: false,
      };
    }

    // Pending: re-price the group and re-share the new total.
    const repriced = preview.repriced!;
    const tiers = repriced.memberIds.map((id) => members.find((member) => member.id === id)!.registrationTier);
    const repricedKes = priceGroup(tiers, "KES");
    const repricedUsd = priceGroup(tiers, "USD");
    transaction.update(groupRef, {
      participantCount: preview.newCount,
      withdrawnCount: FieldValue.increment(1),
      subtotal: repriced.subtotal,
      discount: repriced.discount,
      total: repriced.total,
      subtotalKes: repricedKes.subtotal,
      discountKes: repricedKes.discount,
      totalKes: repricedKes.total,
      subtotalUsd: repricedUsd.subtotal,
      discountUsd: repricedUsd.discount,
      totalUsd: repricedUsd.total,
      repricedAt: FieldValue.serverTimestamp(),
      repricedBy: uid,
      ...(releaseOrder ? {
        abandonedPaypalOrderId: openOrderId,
        paypalOrderId: FieldValue.delete(),
        paypalOrderAmountUsd: FieldValue.delete(),
      } : {}),
    });
    repriced.memberIds.forEach((id, index) => {
      transaction.update(db.collection("eventRegistrations").doc(id), {
        amount: repriced.shares[index],
        shareKes: repricedKes.shares[index],
        shareUsd: repricedUsd.shares[index],
      });
    });
    transaction.update(memberRef, {amount: 0});

    return {
      groupHasPaid: false,
      participantCount: preview.newCount,
      total: repriced.total,
      currency: preview.currency,
      totalChanged: repriced.total !== preview.previousTotal,
      releasedPayPalOrder: releaseOrder ? openOrderId : null,
    };
  });
});

/*
 * Cancels a whole group.
 *
 * A pending group's PayPal order is checked with PayPal first, exactly as a
 * withdrawal does, and released only if it took no money. A paid group keeps
 * its money in the received totals and is not refunded here.
 */
export const cancelRaceGroup = onCall({
  secrets: [paypalClientId, paypalClientSecret],
  timeoutSeconds: 30,
}, async (request) => {
  const uid = await requireRegistrationStaff(request, "Sign in with an administrator account to change group registrations.");
  const groupId = readGroupId(request.data);
  const {groupRef, group} = await loadRaceGroup(groupId);
  if (group.registrationStatus === "cancelled") {
    return {registrationStatus: "cancelled" as const, alreadyCancelled: true, moneyKept: group.paymentStatus === "verified"};
  }

  const openOrderId = typeof group.paypalOrderId === "string" ? group.paypalOrderId : "";
  let releaseOrder = false;
  if (group.paymentStatus !== "verified" && openOrderId) {
    let openOrder;
    try {
      openOrder = await getPayPalOrder({
        clientId: paypalClientId.value(),
        clientSecret: paypalClientSecret.value(),
        amount: formatRaceUsdPrice(typeof group.paypalOrderAmountUsd === "number" ? group.paypalOrderAmountUsd : Number(group.totalUsd || 0)),
        currency: donationCurrency,
        reference: groupId,
        description: `Miles for Minds Run 2027 group ${group.groupReference}`,
      }, openOrderId, paypalMode.value());
    } catch (error) {
      console.error("PayPal group order lookup failed during cancellation", error instanceof Error ? error.message : "unknown error");
      throw new HttpsError("unavailable", "PayPal could not confirm whether this group's order was paid, so nothing was changed. Try again, or use the PayPal reconciliation tools.");
    }
    if (paypalOrderHasPayment(openOrder)) {
      throw new HttpsError("failed-precondition", "This group's PayPal order has already taken a payment. Use the PayPal reconciliation tools before cancelling.");
    }
    releaseOrder = true;
  }

  const memberSnapshot = await db.collection("eventRegistrations").where("groupId", "==", groupId).get();
  const batch = db.batch();
  batch.update(groupRef, {
    registrationStatus: "cancelled",
    cancelledAt: FieldValue.serverTimestamp(),
    cancelledBy: uid,
    ...(releaseOrder ? {
      abandonedPaypalOrderId: openOrderId,
      paypalOrderId: FieldValue.delete(),
      paypalOrderAmountUsd: FieldValue.delete(),
    } : {}),
  });
  for (const member of memberSnapshot.docs) {
    batch.update(member.ref, {
      registrationStatus: "cancelled",
      cancelledAt: FieldValue.serverTimestamp(),
      cancelledBy: uid,
    });
  }
  await batch.commit();
  return {
    registrationStatus: "cancelled" as const,
    alreadyCancelled: false,
    // A paid group's money stays in the received totals. Nothing is refunded.
    moneyKept: group.paymentStatus === "verified",
    memberCount: memberSnapshot.size,
  };
});

/**
 * Confirms the caller is event staff for a race registration change.
 * @param {object} request The callable request.
 * @param {string} message The message for unauthenticated callers.
 * @return {Promise<string>} The caller uid.
 */
async function requireRegistrationStaff(request: {auth?: {uid: string}}, message: string): Promise<string> {
  if (!request.auth) throw new HttpsError("unauthenticated", message);
  const adminDoc = await db.doc(`admins/${request.auth.uid}`).get();
  const role = adminDoc.data()?.role;
  if (!adminDoc.exists || (role !== "superadmin" && role !== "staff")) {
    throw new HttpsError("permission-denied", "Only event staff can change race registrations.");
  }
  return request.auth.uid;
}

/**
 * Loads the race registration named in a callable request.
 * @param {object} request The callable request with registrationId.
 * @return {Promise<object>} The registration reference and data.
 */
async function loadRaceRegistration(request: {data: unknown}) {
  const data = request.data as Record<string, unknown> | null;
  const registrationId = typeof data?.registrationId === "string" ? data.registrationId.trim() : "";
  if (!registrationId) throw new HttpsError("invalid-argument", "The race registration reference is invalid.");
  const registrationRef = db.collection("eventRegistrations").doc(registrationId);
  const snapshot = await registrationRef.get();
  const registration = snapshot.data();
  if (!snapshot.exists || registration?.eventSlug !== eventSlug) throw new HttpsError("not-found", "We could not find this race registration.");
  return {registrationRef, registration};
}

// Reverses an admin or school confirmation so the entry can be verified again.
// PayPal payments are excluded: their records must stay tied to the capture.
export const unconfirmRaceRegistration = onCall(async (request) => {
  const uid = await requireRegistrationStaff(request, "Sign in with an administrator account to change race registrations.");
  const {registrationRef, registration} = await loadRaceRegistration(request);
  if (registration.paymentStatus !== "verified") {
    throw new HttpsError("failed-precondition", "Only confirmed registrations can be marked unpaid.");
  }
  if (registration.paymentMethod !== "admin_confirmed" && registration.paymentMethod !== "school_sponsored") {
    throw new HttpsError("failed-precondition", "PayPal payments cannot be marked unpaid here. Use the PayPal reconciliation tools.");
  }
  await registrationRef.update({
    paymentStatus: "pending",
    paymentMethod: FieldValue.delete(),
    paidAt: null,
    adminConfirmedAt: null,
    adminConfirmedBy: null,
    unconfirmedAt: FieldValue.serverTimestamp(),
    unconfirmedBy: uid,
  });
  return {paymentStatus: "pending" as const};
});

// Cancels an entry but keeps its record and any payment history. It does not refund anything.
export const cancelRaceRegistration = onCall(async (request) => {
  const uid = await requireRegistrationStaff(request, "Sign in with an administrator account to change race registrations.");
  const {registrationRef, registration} = await loadRaceRegistration(request);
  if (registration.registrationStatus === "cancelled") return {registrationStatus: "cancelled" as const};
  /*
   * A group member leaves through withdrawRaceGroupMember, which knows
   * whether the group has paid and re-prices it when it has not. Cancelling
   * one member here would skip all of that.
   */
  if (registration.groupId) {
    throw new HttpsError("failed-precondition", "This entry is part of a group. Withdraw the participant from the group instead, or cancel the whole group.");
  }
  await registrationRef.update({
    registrationStatus: "cancelled",
    cancelledAt: FieldValue.serverTimestamp(),
    cancelledBy: uid,
  });
  return {registrationStatus: "cancelled" as const};
});

/**
 * Confirms the caller is event staff for a donation change.
 * @param {object} request The callable request.
 * @param {string} message The message for unauthenticated callers.
 * @return {Promise<string>} The caller uid.
 */
async function requireDonationStaff(request: {auth?: {uid: string}}, message: string): Promise<string> {
  if (!request.auth) throw new HttpsError("unauthenticated", message);
  const adminDoc = await db.doc(`admins/${request.auth.uid}`).get();
  const role = adminDoc.data()?.role;
  if (!adminDoc.exists || (role !== "superadmin" && role !== "staff")) {
    throw new HttpsError("permission-denied", "Only event staff can change donations.");
  }
  return request.auth.uid;
}

// Only donations that were not taken through PayPal (for example M-Pesa) can be confirmed or unmarked here.
// PayPal donations keep their capture record and must be handled with the PayPal reconciliation tools.
/**
 * Loads the donation named in a callable request.
 * @param {object} request The callable request with donationId.
 * @return {Promise<object>} The donation reference and data.
 */
async function loadManualDonation(request: {data: unknown}) {
  const data = request.data as Record<string, unknown> | null;
  const donationId = typeof data?.donationId === "string" ? data.donationId.trim() : "";
  if (!donationId) throw new HttpsError("invalid-argument", "The donation reference is invalid.");
  const donationRef = db.collection("donations").doc(donationId);
  const snapshot = await donationRef.get();
  const donation = snapshot.data();
  if (!snapshot.exists || !donation) throw new HttpsError("not-found", "We could not find this donation.");
  if (typeof donation.provider === "string" && donation.provider.toLowerCase() === "paypal") {
    throw new HttpsError("failed-precondition", "PayPal donations cannot be changed here. Use the PayPal reconciliation tools.");
  }
  return {donationRef, donation};
}

export const confirmGeneralDonation = onCall(async (request) => {
  const uid = await requireDonationStaff(request, "Sign in with an administrator account to change donations.");
  const {donationRef, donation} = await loadManualDonation(request);
  if (donation.paymentStatus === "verified") return {paymentStatus: "verified" as const};
  await donationRef.update({
    paymentStatus: "verified",
    paymentMethod: "admin_confirmed",
    paidAt: FieldValue.serverTimestamp(),
    adminConfirmedAt: FieldValue.serverTimestamp(),
    adminConfirmedBy: uid,
  });
  return {paymentStatus: "verified" as const};
});

export const unconfirmGeneralDonation = onCall(async (request) => {
  const uid = await requireDonationStaff(request, "Sign in with an administrator account to change donations.");
  const {donationRef, donation} = await loadManualDonation(request);
  if (donation.paymentStatus !== "verified") {
    throw new HttpsError("failed-precondition", "Only confirmed donations can be marked unpaid.");
  }
  if (donation.paymentMethod !== "admin_confirmed") {
    throw new HttpsError("failed-precondition", "Only donations confirmed by an administrator can be marked unpaid.");
  }
  await donationRef.update({
    paymentStatus: "pending",
    paymentMethod: FieldValue.delete(),
    paidAt: null,
    adminConfirmedAt: null,
    adminConfirmedBy: null,
    unconfirmedAt: FieldValue.serverTimestamp(),
    unconfirmedBy: uid,
  });
  return {paymentStatus: "pending" as const};
});

/**
 * Takes a donation off the dashboard without destroying it.
 *
 * A donation is a payment record: it carries a PayPal capture or an M-Pesa
 * receipt, and it is summed by the donation reports, so deleting the document
 * would rewrite history that has already been reported. This marks it instead,
 * and `filterAdminDonationRows` leaves marked rows out of the one list staff
 * asked to clear. The reports are deliberately untouched, so past totals stay
 * as they were.
 *
 * Unlike confirming or unconfirming, this is allowed for PayPal donations too:
 * nothing about the payment changes, only whether the row is listed.
 */
export const hideGeneralDonation = onCall(async (request) => {
  const uid = await requireDonationStaff(request, "Sign in with an administrator account to change donations.");
  const donationId = typeof (request.data as Record<string, unknown> | undefined)?.donationId === "string" ?
    ((request.data as Record<string, unknown>).donationId as string).trim() : "";
  if (!donationId) throw new HttpsError("invalid-argument", "Choose a valid donation.");

  const donationRef = db.collection("donations").doc(donationId);
  const donation = await donationRef.get();
  if (!donation.exists) throw new HttpsError("not-found", "We could not find this donation.");
  if (donation.data()?.adminHidden === true) return {hidden: true as const};

  await donationRef.update({
    adminHidden: true,
    adminHiddenAt: FieldValue.serverTimestamp(),
    adminHiddenBy: uid,
  });
  return {hidden: true as const};
});

export const listEventRegistrations = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in with an administrator account to view registrations.");
  }

  const uid = request.auth.uid;
  const adminDoc = await db.doc(`admins/${uid}`).get();
  const role = adminDoc.data()?.role;

  // Require an admin record with an explicitly supported role.
  if (!adminDoc.exists || (role !== "superadmin" && role !== "staff")) {
    throw new HttpsError("permission-denied", "Check that this signed-in account has a staff or superadmin record.");
  }

  /*
   * Only show registrations for the current event.
   *
   * Deliberately unlimited. The dashboard's money tiles are summed over every
   * record this returns, so a limit here would silently make the totals a
   * subset rather than the truth. If this field grows large enough to need
   * paging, the tiles have to move to a server-side aggregate first.
   */
  const snapshot = await db.collection("eventRegistrations")
    .where("eventSlug", "==", eventSlug)
    .get();

  const registrations = snapshot.docs.map((document) => {
    const data = document.data();
    const submittedAt = data.submittedAt || data.createdAt;
    const createdAt = submittedAt && typeof submittedAt.toDate === "function" ?
      submittedAt.toDate().toISOString() :
      new Date().toISOString();

    const storedCategory = data.raceCategory ?? data.category;
    const category = storedCategory === "21k" || storedCategory === "21K" || storedCategory === "21KM Half Marathon" ? "21KM Half Marathon" :
      storedCategory === "10k" || storedCategory === "10K" || storedCategory === "10KM Run" ? "10KM Run" :
        storedCategory === "5k" || storedCategory === "5k_run_walk" || storedCategory === "5KM Run/Walk" ? "5KM Run/Walk" :
          "Children's Fun Run";

    /*
     * One place where old and new records are made to agree, so the table, the
     * payment filter, the Summary totals and the Excel export all read the
     * same values. Nothing downstream re-derives any of this.
     *
     * Registrations written before PayPal existed carry no paymentMethod,
     * currency or amount. "admin_confirmed" was the old label for a Paybill
     * payment found on the statement by staff, so it now reads as M-Pesa. A
     * record with nothing at all also reads as M-Pesa, which is what every
     * paid registration was before this change.
     *
     * A record left with paymentProvider "paypal" by an abandoned checkout
     * reads as PayPal until it is either captured or confirmed by an admin.
     */
    const storedMethod = typeof data.paymentMethod === "string" ? data.paymentMethod : "";
    const storedProvider = typeof data.paymentProvider === "string" ? data.paymentProvider : "";
    const schoolSponsored = storedMethod === "school_sponsored" ||
      data.registrationTier === "Beneficiary school student";
    const paymentMethod = schoolSponsored ? "school_sponsored" :
      storedMethod === "paypal" || storedProvider === "paypal" ? "paypal" :
        "mpesa";

    /*
     * The currency each figure is in. Beneficiary-school entries are free and
     * get none, so the dashboard shows "Free" rather than a zero with a badge.
     * KES and USD amounts are never converted and never added together.
     */
    const feeKes = typeof data.feeKes === "number" ? data.feeKes : null;
    const feeUsd = typeof data.feeUsd === "number" ? data.feeUsd : null;
    const currency = typeof data.currency === "string" && data.currency ? data.currency :
      schoolSponsored ? "" :
        paymentMethod === "paypal" ? "USD" : "KES";
    const amount = typeof data.amount === "number" ? data.amount :
      currency === "USD" ? feeUsd : feeKes;

    return {
      id: document.id,
      fullName: data.participantName || data.fullName || "Anonymous Participant",
      age: data.participantAge || data.age || 0,
      gender: data.gender === "male" || data.gender === "female" ? data.gender : "",
      category,
      registrationTier: typeof data.registrationTier === "string" ? data.registrationTier : "Legacy registration",
      feeKes,
      feeUsd,
      currency,
      amount,
      beneficiarySchoolName: typeof data.beneficiarySchoolName === "string" ? data.beneficiarySchoolName : "",
      schoolRepresentativeName: typeof data.schoolRepresentativeName === "string" ? data.schoolRepresentativeName : "",
      schoolRepresentativeEmail: typeof data.schoolRepresentativeEmail === "string" ? data.schoolRepresentativeEmail : "",
      schoolRepresentativePhone: typeof data.schoolRepresentativePhone === "string" ? data.schoolRepresentativePhone : "",
      email: data.contactEmail || data.email || "",
      phone: data.contactPhone || data.phone || "",
      paymentStatus: data.paymentStatus || "pending",
      paymentMethod,
      paypalOrderId: typeof data.paypalOrderId === "string" ? data.paypalOrderId : "",
      paypalCaptureId: typeof data.paypalCaptureId === "string" ? data.paypalCaptureId : "",
      abandonedPaypalOrderId: typeof data.abandonedPaypalOrderId === "string" ? data.abandonedPaypalOrderId : "",
      paymentReceipt: data.paymentReceipt || "",
      paymentError: typeof data.paymentError === "string" ? data.paymentError : "",
      registrationStatus: data.registrationStatus === "cancelled" ? "cancelled" : "active",
      /*
       * Group membership. groupId is what every group action keys on; the
       * short reference is only a label. memberStatus tells the register
       * whether a participant is still running, and countsTowardMoney
       * whether a withdrawn member's share stays in the money received,
       * which it does only when the group had already paid.
       */
      groupId: typeof data.groupId === "string" ? data.groupId : "",
      groupReference: typeof data.groupReference === "string" ? data.groupReference : "",
      memberStatus: data.memberStatus === "withdrawn" ? "withdrawn" : data.groupId ? "active" : "",
      countsTowardMoney: data.countsTowardMoney === true,
      mpesaTransactionCode: typeof data.mpesaTransactionCode === "string" ? data.mpesaTransactionCode : "",
      createdAt,
    };
  });

  return {registrations};
});

/*
 * The groups behind the grouped registrations, for the register's group view.
 *
 * Staff only, like every other list here. It carries contact details because
 * staff need them to chase a payment; nothing public ever returns these.
 */
export const listRaceGroups = onCall(async (request) => {
  await requireRegistrationStaff(request, "Sign in with an administrator account to view groups.");
  const snapshot = await db.collection("raceGroups").where("eventSlug", "==", eventSlug).get();
  const groups = snapshot.docs.map((document) => {
    const data = document.data();
    const createdAt = data.submittedAt && typeof data.submittedAt.toDate === "function" ?
      data.submittedAt.toDate().toISOString() :
      new Date().toISOString();
    return {
      id: document.id,
      groupReference: typeof data.groupReference === "string" ? data.groupReference : "",
      groupName: typeof data.groupName === "string" ? data.groupName : "",
      contactName: typeof data.contactName === "string" ? data.contactName : "",
      contactEmail: typeof data.contactEmail === "string" ? data.contactEmail : "",
      contactPhone: typeof data.contactPhone === "string" ? data.contactPhone : "",
      participantCount: typeof data.participantCount === "number" ? data.participantCount : 0,
      withdrawnCount: typeof data.withdrawnCount === "number" ? data.withdrawnCount : 0,
      subtotal: typeof data.subtotal === "number" ? data.subtotal : 0,
      discount: typeof data.discount === "number" ? data.discount : 0,
      total: typeof data.total === "number" ? data.total : 0,
      currency: typeof data.currency === "string" ? data.currency : "KES",
      paymentMethod: typeof data.paymentMethod === "string" ? data.paymentMethod : "mpesa",
      paymentStatus: data.paymentStatus === "verified" ? "verified" : "pending",
      registrationStatus: data.registrationStatus === "cancelled" ? "cancelled" : "active",
      mpesaTransactionCode: typeof data.mpesaTransactionCode === "string" ? data.mpesaTransactionCode : "",
      paymentReceipt: typeof data.paymentReceipt === "string" ? data.paymentReceipt : "",
      paypalOrderId: typeof data.paypalOrderId === "string" ? data.paypalOrderId : "",
      paypalCaptureId: typeof data.paypalCaptureId === "string" ? data.paypalCaptureId : "",
      paymentReconciliationRequired: data.paymentReconciliationRequired === true,
      paymentReconciliationReason: typeof data.paymentReconciliationReason === "string" ? data.paymentReconciliationReason : "",
      paymentError: typeof data.paymentError === "string" ? data.paymentError : "",
      createdAt,
    };
  });
  return {groups};
});

export const listGeneralDonations = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in with an administrator account to view donations.");
  }

  const adminDoc = await db.doc(`admins/${request.auth.uid}`).get();
  const role = adminDoc.data()?.role;
  if (!adminDoc.exists || (role !== "superadmin" && role !== "staff")) {
    throw new HttpsError("permission-denied", "Check that this signed-in account has a staff or superadmin record.");
  }

  const includeTestRecords = typeof request.data === "object" && request.data !== null && !Array.isArray(request.data) &&
    (request.data as Record<string, unknown>).includeTestRecords === true;
  const snapshot = await db.collection("donations")
    .orderBy("createdAt", "desc")
    .limit(1000)
    .get();

  const donations = filterAdminDonationRows(snapshot.docs, includeTestRecords).slice(0, 500).map((document) => {
    const data = document.data();
    const createdAt = data.createdAt && typeof data.createdAt.toDate === "function" ?
      data.createdAt.toDate().toISOString() : "";
    const paymentStatus = data.paymentStatus === "verified" || data.paymentStatus === "failed" ?
      data.paymentStatus : "pending";

    return {
      id: document.id,
      donorName: typeof data.donorName === "string" && data.donorName.trim() ? data.donorName : "Anonymous donor",
      donorEmail: typeof data.donorEmail === "string" ? data.donorEmail : "",
      amount: typeof data.amount === "number" ? data.amount : 0,
      currency: typeof data.currency === "string" ? data.currency : donationCurrency,
      paymentStatus,
      paymentProvider: typeof data.provider === "string" && data.provider.toLowerCase() === "paypal" ?
        "paypal" : typeof data.provider === "string" ? data.provider : "",
      paypalOrderId: typeof data.paypalOrderId === "string" ? data.paypalOrderId : "",
      paymentReceipt: typeof data.paymentReceipt === "string" ? data.paymentReceipt : "",
      paymentReference: typeof data.paymentReference === "string" ? data.paymentReference : document.id,
      createdAt,
      paymentMethod: typeof data.paymentMethod === "string" ? data.paymentMethod : "",
      isTest: data.isTest === true,
    };
  });

  return {donations};
});

// Retained for older admin clients; the current dashboard only displays confirmed donations.
export const listDonationAttempts = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in with an administrator account to view checkout attempts.");
  }
  const adminDoc = await db.doc(`admins/${request.auth.uid}`).get();
  const role = adminDoc.data()?.role;
  if (!adminDoc.exists || (role !== "superadmin" && role !== "staff")) {
    throw new HttpsError("permission-denied", "Check that this signed-in account has a staff or superadmin record.");
  }

  const [attemptSnapshot, legacyDonationSnapshot] = await Promise.all([
    db.collection("donationAttempts").orderBy("createdAt", "desc").limit(500).get(),
    db.collection("donations").orderBy("createdAt", "desc").limit(500).get(),
  ]);
  const attemptDocuments = [
    ...attemptSnapshot.docs.filter((document) =>
      document.data().paymentStatus === "pending" || document.data().paymentStatus === "failed"),
    ...legacyDonationSnapshot.docs.filter((document) =>
      document.data().paymentStatus === "pending" || document.data().paymentStatus === "failed"),
  ];
  const attempts = attemptDocuments.map((document) => {
    const data = document.data();
    const createdAt = data.createdAt && typeof data.createdAt.toDate === "function" ?
      data.createdAt.toDate().toISOString() : "";
    return {
      id: document.id,
      donorName: typeof data.donorName === "string" && data.donorName.trim() ? data.donorName : "Anonymous donor",
      donorEmail: typeof data.donorEmail === "string" ? data.donorEmail : "",
      amount: typeof data.amount === "number" ? data.amount : 0,
      currency: typeof data.currency === "string" ? data.currency : donationCurrency,
      paymentStatus: data.paymentStatus === "failed" ? "failed" as const : "pending" as const,
      paymentProvider: typeof data.provider === "string" && data.provider.toLowerCase() === "paypal" ? "paypal" :
        typeof data.provider === "string" ? data.provider : "",
      paypalOrderId: typeof data.paypalOrderId === "string" ? data.paypalOrderId : "",
      paymentReceipt: typeof data.paymentReceipt === "string" ? data.paymentReceipt : "",
      paymentReference: typeof data.paymentReference === "string" ? data.paymentReference : document.id,
      createdAt,
    };
  }).sort((left, right) => Date.parse(right.createdAt || "") - Date.parse(left.createdAt || "")).slice(0, 500);

  return {attempts};
});

const defaultEventSponsors = [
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
];

/** Checks whether the caller may manage event sponsor records.
 * @param {string | undefined} uid Firebase Auth UID for the caller.
 * @return {Promise<void>} Resolves only for an authorized staff member.
 */
async function requireEventSponsorAdmin(uid: string | undefined): Promise<string> {
  if (!uid) {
    throw new HttpsError("unauthenticated", "Sign in with an administrator account to manage sponsors.");
  }
  const adminDoc = await db.doc(`admins/${uid}`).get();
  const role = adminDoc.data()?.role;
  if (!adminDoc.exists || (role !== "superadmin" && role !== "staff")) {
    throw new HttpsError("permission-denied", "Check that this signed-in account has a staff or superadmin record.");
  }
  // Returned so a caller can record who made a change, as requireDonationStaff
  // already does. Existing callers ignore it.
  return uid;
}

export const listEventSponsors = onCall(async (request) => {
  await requireEventSponsorAdmin(request.auth?.uid);
  const sponsorsRef = db.collection("eventSponsors");
  const sponsorSetupRef = db.doc("dashboardSettings/eventSponsors");
  await db.runTransaction(async (transaction) => {
    const setup = await transaction.get(sponsorSetupRef);
    if (setup.exists) return;
    const currentSponsors = await transaction.get(sponsorsRef.limit(1));
    transaction.set(sponsorSetupRef, {initializedAt: FieldValue.serverTimestamp()});
    // Migrate the dashboard's existing starter entries only once.
    if (currentSponsors.empty) {
      for (const sponsor of defaultEventSponsors) {
        transaction.set(sponsorsRef.doc(sponsor.id), {
          ...sponsor,
          eventSlug,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
  });
  const snapshot = await sponsorsRef.orderBy("createdAt", "asc").get();

  return {
    sponsors: snapshot.docs.map((document) => {
      const data = document.data();
      return {
        id: document.id,
        companyName: data.companyName,
        contactPerson: data.contactPerson,
        email: data.email,
        amount: data.amount,
        status: data.status,
        logoSubmitted: data.logoSubmitted === true,
        inKindContribution: typeof data.inKindContribution === "string" ? data.inKindContribution : "",
      };
    }),
  };
});

export const saveEventSponsor = onCall(async (request) => {
  await requireEventSponsorAdmin(request.auth?.uid);
  if (typeof request.data !== "object" || request.data === null || Array.isArray(request.data)) {
    throw new HttpsError("invalid-argument", "Enter valid sponsor details.");
  }
  const data = request.data as Record<string, unknown>;
  const text = (key: string, maxLength: number) => {
    const value = data[key];
    if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
      throw new HttpsError("invalid-argument", `Enter a valid ${key} (up to ${maxLength} characters).`);
    }
    return value.trim().replace(/\s+/g, " ");
  };
  const companyName = text("companyName", 150);
  const contactPerson = text("contactPerson", 150);
  const email = text("email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpsError("invalid-argument", "Enter a valid sponsor email address.");
  }
  const amount = data.amount;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0) {
    throw new HttpsError("invalid-argument", "Enter a valid sponsor amount in KSh.");
  }
  const status = data.status;
  if (status !== "Confirmed" && status !== "Pledged") {
    throw new HttpsError("invalid-argument", "Choose Confirmed or Pledged status.");
  }
  if (typeof data.logoSubmitted !== "boolean") {
    throw new HttpsError("invalid-argument", "Choose whether the sponsor logo was submitted.");
  }
  const inKindContribution = typeof data.inKindContribution === "string" ? data.inKindContribution.trim().replace(/\s+/g, " ") : "";
  if (inKindContribution.length > 300) {
    throw new HttpsError("invalid-argument", "Describe the other contribution in up to 300 characters.");
  }
  const sponsorId = typeof data.id === "string" ? data.id.trim() : "";
  const sponsorRef = sponsorId ? db.collection("eventSponsors").doc(sponsorId) : db.collection("eventSponsors").doc();
  const existing = sponsorId ? await sponsorRef.get() : null;
  if (sponsorId && (!existing?.exists || existing.data()?.eventSlug !== eventSlug)) {
    throw new HttpsError("not-found", "We could not find this event sponsor.");
  }
  await sponsorRef.set({
    eventSlug,
    companyName,
    contactPerson,
    email,
    tier: FieldValue.delete(),
    amount,
    status,
    logoSubmitted: data.logoSubmitted,
    inKindContribution: inKindContribution || FieldValue.delete(),
    ...(existing?.exists ? {} : {createdAt: FieldValue.serverTimestamp()}),
    updatedAt: FieldValue.serverTimestamp(),
  }, {merge: true});
  return {id: sponsorRef.id};
});

export const deleteEventSponsor = onCall(async (request) => {
  await requireEventSponsorAdmin(request.auth?.uid);
  const sponsorId = typeof request.data?.id === "string" ? request.data.id.trim() : "";
  if (!sponsorId) throw new HttpsError("invalid-argument", "Choose a valid event sponsor.");
  const sponsorRef = db.collection("eventSponsors").doc(sponsorId);
  const sponsor = await sponsorRef.get();
  if (!sponsor.exists || sponsor.data()?.eventSlug !== eventSlug) {
    throw new HttpsError("not-found", "We could not find this event sponsor.");
  }
  await sponsorRef.delete();
  return {deleted: true as const};
});

export const submitSponsorInquiry = onCall({
  secrets: [turnstileSecret],
  timeoutSeconds: 20,
}, async (request) => {
  if (typeof request.data !== "object" || request.data === null || Array.isArray(request.data)) {
    throw new HttpsError("invalid-argument", "The sponsor inquiry details are invalid.");
  }
  const data = request.data as Record<string, unknown>;
  const contactName = requiredText(data, "contactName", 150);
  const organizationValue = data.organization;
  if (organizationValue !== undefined && typeof organizationValue !== "string") {
    throw new HttpsError("invalid-argument", "Please enter a valid organization name.");
  }
  const organization = typeof organizationValue === "string" ?
    organizationValue.trim().replace(/\s+/g, " ").slice(0, 150) || null : null;
  if (typeof organizationValue === "string" && organizationValue.trim().length > 150) {
    throw new HttpsError("invalid-argument", "Organization must be 150 characters or fewer.");
  }
  const contactEmail = validateEmail(data.contactEmail);
  const contactPhone = validatePhone(data.contactPhone);
  /*
   * The message is optional. The package already says what is being offered,
   * so an enquiry with nothing to add is a complete enquiry.
   */
  const supportMessageValue = data.supportMessage;
  if (supportMessageValue !== undefined && supportMessageValue !== null &&
    typeof supportMessageValue !== "string") {
    throw new HttpsError("invalid-argument", "Please enter a valid message.");
  }
  const supportMessage = typeof supportMessageValue === "string" ?
    supportMessageValue.trim().replace(/\s+/g, " ") :
    "";
  if (supportMessage.length > 2000) {
    throw new HttpsError("invalid-argument", "That message is too long.");
  }

  /*
   * The package, and with it the money.
   *
   * The browser sends an id and nothing else about the amount:
   * sponsorshipPledgeFields reads the figure out of the shared package list,
   * so a request that carries its own amount, or that asks for a yearly
   * pledge on a one-time package, changes nothing about what is stored.
   */
  const chosenPackage = getSponsorshipPackage(data.sponsorshipPackage);
  if (!chosenPackage) {
    throw new HttpsError("invalid-argument", "Choose one of the sponsorship packages.");
  }
  const pledge = sponsorshipPledgeFields(chosenPackage.id, data.recurrence);

  /*
   * Billing details, kept only when an invoice was actually asked for, so no
   * enquiry carries a billing address nobody asked us to invoice.
   */
  const needsInvoice = data.needsInvoice === true;
  const billingOrganization = needsInvoice ?
    requiredText(data, "billingOrganization", 150) :
    null;
  const billingEmail = needsInvoice ? validateEmail(data.billingEmail) : null;

  /*
   * The id that makes a repeat submission safe. A double-click or a retry
   * after a dropped connection carries the same id, and the transaction below
   * returns the enquiry it already filed instead of filing a second one.
   * An older browser that sends none still gets through, with no protection,
   * exactly as every sponsor enquiry did before this.
   */
  const submissionId = typeof data.submissionId === "string" &&
    data.submissionId.trim().length > 0 &&
    data.submissionId.trim().length <= 100 ?
    data.submissionId.trim() :
    "";
  const token = data.turnstileToken;
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
    throw new HttpsError("failed-precondition", "Complete the spam protection check before submitting.");
  }

  const secret = turnstileSecret.value() || (
    process.env.FUNCTIONS_EMULATOR === "true" ?
      "1x0000000000000000000000000000000AA" : ""
  );
  if (!secret) {
    throw new HttpsError("unavailable", "Spam protection is not configured. Please try again later.");
  }
  const originHeader = request.rawRequest.headers.origin;
  await verifyTurnstile(token, secret, "event_sponsor_inquiry", typeof originHeader === "string" ? originHeader : undefined);

  /*
   * A pledge, and never a payment. No paymentStatus, no paidAt, no amount in
   * any field a report reads: the figure is stored as pledgedAmountUsd so
   * that nothing can add an enquiry to money received.
   */
  const inquiryFields = {
    eventSlug,
    submittedAt: FieldValue.serverTimestamp(),
    contactName,
    organization,
    contactEmail,
    contactPhone,
    supportMessage,
    ...pledge,
    needsInvoice,
    billingOrganization,
    billingEmail,
    status: "new",
  };

  if (!submissionId) {
    const inquiry = await db.collection("eventSponsorshipInquiries")
      .add(inquiryFields);
    return {inquiryId: inquiry.id};
  }

  const submissionRef = db.collection("sponsorInquirySubmissions")
    .doc(submissionId);
  const inquiryRef = db.collection("eventSponsorshipInquiries").doc();
  return await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(submissionRef);
    // A replay of the same submission returns the enquiry it already filed.
    if (existing.exists) {
      return {
        inquiryId: String(existing.data()?.inquiryId || ""),
        duplicateSubmission: true,
      };
    }
    transaction.set(inquiryRef, inquiryFields);
    // create, not set: two submissions racing cannot both win.
    transaction.create(submissionRef, {
      inquiryId: inquiryRef.id,
      createdAt: FieldValue.serverTimestamp(),
    });
    return {inquiryId: inquiryRef.id};
  });
});

export const listSponsorInquiries = onCall(async (request) => {
  await requireEventSponsorAdmin(request.auth?.uid);
  const snapshot = await db.collection("eventSponsorshipInquiries")
    .where("eventSlug", "==", eventSlug)
    .limit(500)
    .get();

  const inquiries = snapshot.docs.map((document) => {
    const data = document.data();
    const submittedAt = data.submittedAt && typeof data.submittedAt.toDate === "function" ?
      data.submittedAt.toDate().toISOString() : "";
    return {
      id: document.id,
      contactName: typeof data.contactName === "string" ? data.contactName : "",
      organization: typeof data.organization === "string" ? data.organization : "",
      contactEmail: typeof data.contactEmail === "string" ? data.contactEmail : "",
      contactPhone: typeof data.contactPhone === "string" ? data.contactPhone : "",
      supportMessage: typeof data.supportMessage === "string" ? data.supportMessage : "",
      /*
       * The package fields, absent from every enquiry filed before packages
       * existed. Those read back as an empty id and a null amount, which the
       * dashboard shows as "Not recorded" rather than inventing a package or
       * a figure for a record that never had one.
       */
      packageId: typeof data.packageId === "string" ? data.packageId : "",
      packageName: typeof data.packageName === "string" ? data.packageName : "",
      pledgedAmountUsd: typeof data.pledgedAmountUsd === "number" &&
        Number.isFinite(data.pledgedAmountUsd) ? data.pledgedAmountUsd : null,
      recurrence: data.recurrence === "every_year" ? "every_year" : "one_time",
      needsInvoice: data.needsInvoice === true,
      billingOrganization: typeof data.billingOrganization === "string" ? data.billingOrganization : "",
      billingEmail: typeof data.billingEmail === "string" ? data.billingEmail : "",
      // Only set once a staff member has moved the enquiry to another
      // package, so the dashboard can say who changed the figure and when.
      packageChangedAt: data.packageChangedAt &&
        typeof data.packageChangedAt.toDate === "function" ?
        data.packageChangedAt.toDate().toISOString() : "",
      status: typeof data.status === "string" ? data.status : "new",
      submittedAt,
    };
  }).sort((left, right) => right.submittedAt.localeCompare(left.submittedAt));

  return {inquiries};
});

/** The statuses a sponsor enquiry may be moved between from the dashboard. */
const sponsorInquiryStatuses = new Set(["new", "in_progress", "closed"]);

/**
 * Loads a sponsor enquiry belonging to the current event.
 * @param {unknown} data The callable request payload, which must carry an id.
 * @return {Promise<object>} The enquiry reference and what it holds now.
 */
async function loadSponsorInquiry(data: unknown): Promise<{
  ref: DocumentReference;
  stored: Record<string, unknown>;
}> {
  const id = typeof (data as Record<string, unknown> | undefined)?.id === "string" ?
    ((data as Record<string, unknown>).id as string).trim() : "";
  if (!id) throw new HttpsError("invalid-argument", "Choose a valid sponsor enquiry.");
  const inquiryRef = db.collection("eventSponsorshipInquiries").doc(id);
  const inquiry = await inquiryRef.get();
  // The eventSlug check is what stops an id from another event being edited
  // or deleted through this dashboard, exactly as deleteEventSponsor does.
  if (!inquiry.exists || inquiry.data()?.eventSlug !== eventSlug) {
    throw new HttpsError("not-found", "We could not find this sponsor enquiry.");
  }
  return {ref: inquiryRef, stored: inquiry.data() ?? {}};
}

/**
 * Corrects the details on a sponsor enquiry.
 *
 * Staff retype what a sponsor sent in: a mistyped email or phone number is the
 * common case, and an enquiry nobody can reply to is of no use. The submission
 * itself is not re-validated against Turnstile — it was already accepted — but
 * every field is bounded and trimmed the same way submitSponsorInquiry bounds
 * it, so an edit cannot store something the public form could not.
 */
export const updateSponsorInquiry = onCall(async (request) => {
  const uid = await requireEventSponsorAdmin(request.auth?.uid);
  if (typeof request.data !== "object" || request.data === null || Array.isArray(request.data)) {
    throw new HttpsError("invalid-argument", "The sponsor enquiry details are invalid.");
  }
  const data = request.data as Record<string, unknown>;
  const {ref: inquiryRef, stored} = await loadSponsorInquiry(data);

  const contactName = requiredText(data, "contactName", 150);
  // The same validator the public form uses, so an edit cannot store an
  // address the submission itself would have rejected.
  const contactEmail = validateEmail(data.contactEmail);

  /**
   * Trims an optional field, or returns null when it is blank.
   * @param {string} key The field name.
   * @param {number} maxLength The longest value allowed.
   * @return {string | null} The cleaned value.
   */
  const optionalText = (key: string, maxLength: number): string | null => {
    const value = data[key];
    if (value === undefined || value === null) return null;
    if (typeof value !== "string") {
      throw new HttpsError("invalid-argument", `Please enter a valid ${key}.`);
    }
    const trimmed = value.trim().replace(/\s+/g, " ");
    if (trimmed.length > maxLength) {
      throw new HttpsError("invalid-argument", `That ${key} is too long.`);
    }
    return trimmed || null;
  };

  const status = data.status === undefined ? undefined : String(data.status);
  if (status !== undefined && !sponsorInquiryStatuses.has(status)) {
    throw new HttpsError("invalid-argument", "Choose a valid status.");
  }

  /*
   * Staff may move an enquiry to a different package, which is a real thing
   * that happens: a sponsor says Gold on the form and settles on Silver on
   * the phone. They choose a package, never a figure. The amount is read out
   * of the shared package list exactly as the public form's submission is,
   * so no amount in this request body is ever stored, and moving to the
   * Title Sponsor's one-time commitment drops a yearly pledge with it.
   *
   * Who moved it and when is written alongside, because a changed figure
   * that nobody can account for is worse than no figure at all.
   */
  const packageValue = data.sponsorshipPackage;
  let packageFields: Record<string, unknown> = {};
  if (packageValue !== undefined) {
    const chosenPackage = getSponsorshipPackage(packageValue);
    if (!chosenPackage) {
      throw new HttpsError("invalid-argument", "Choose one of the sponsorship packages.");
    }
    const recurrenceValue = data.recurrence === undefined ?
      stored.recurrence :
      data.recurrence;
    packageFields = sponsorshipPledgeFields(chosenPackage.id, recurrenceValue);
    if (stored.packageId !== chosenPackage.id) {
      packageFields.packageChangedAt = FieldValue.serverTimestamp();
      packageFields.packageChangedBy = uid;
    }
  }

  /*
   * Billing details staff may correct too: an invoice sent to a mistyped
   * address is as useless as an unanswerable enquiry.
   */
  const needsInvoice = data.needsInvoice === undefined ?
    undefined :
    data.needsInvoice === true;
  const billingEmailValue = optionalText("billingEmail", 254);
  if (billingEmailValue) validateEmail(billingEmailValue);

  await inquiryRef.update({
    contactName,
    contactEmail,
    organization: optionalText("organization", 150),
    contactPhone: optionalText("contactPhone", 40),
    supportMessage: optionalText("supportMessage", 2000),
    ...(needsInvoice === undefined ? {} : {needsInvoice}),
    ...(data.billingOrganization === undefined ? {} : {billingOrganization: optionalText("billingOrganization", 150)}),
    ...(data.billingEmail === undefined ? {} : {billingEmail: billingEmailValue}),
    ...packageFields,
    ...(status === undefined ? {} : {status}),
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: uid,
  });
  return {updated: true as const};
});

/**
 * Deletes a sponsor enquiry.
 *
 * A hard delete, unlike a donation: an enquiry carries no payment and is not
 * summed by any report, so there is no history to preserve. It is also the
 * only way to clear spam that gets past Turnstile on the public form.
 */
export const deleteSponsorInquiry = onCall(async (request) => {
  await requireEventSponsorAdmin(request.auth?.uid);
  const {ref: inquiryRef} = await loadSponsorInquiry(request.data);
  await inquiryRef.delete();
  return {deleted: true as const};
});

/** Returns an admin-only donations report for an inclusive Nairobi calendar-date range. */
export const getAdminReport = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in with an administrator account to view reports.");
  const adminSnapshot = await db.doc(`admins/${request.auth.uid}`).get();
  if (!adminSnapshot.exists || !isSupportedReportAdminRole(adminSnapshot.data()?.role)) {
    throw new HttpsError("permission-denied", "Only staff or superadmins can view reports.");
  }

  const data = request.data as Record<string, unknown> | null;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new HttpsError("invalid-argument", "Provide reportType, startDate, and endDate.");
  }
  if (data.reportType !== "donations") {
    throw new HttpsError("invalid-argument", "Unsupported reportType. Supported reportType: donations.");
  }
  if (typeof data.startDate !== "string" || typeof data.endDate !== "string") {
    throw new HttpsError("invalid-argument", "startDate and endDate must use YYYY-MM-DD format.");
  }

  let range;
  try {
    range = getNairobiDateRange(data.startDate, data.endDate);
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "The report date range is invalid.");
  }

  const donations = db.collection("donations");
  const [receivedSnapshot, createdDonationSnapshot, createdAttemptSnapshot] = await Promise.all([
    donations
      .where("paidAt", ">=", Timestamp.fromDate(range.start))
      .where("paidAt", "<=", Timestamp.fromDate(range.end))
      .get(),
    donations
      .where("createdAt", ">=", Timestamp.fromDate(range.start))
      .where("createdAt", "<=", Timestamp.fromDate(range.end))
      .get(),
    db.collection("donationAttempts")
      .where("createdAt", ">=", Timestamp.fromDate(range.start))
      .where("createdAt", "<=", Timestamp.fromDate(range.end))
      .get(),
  ]);

  // A missing paidAt cannot be located by a date-range query. Scan only verified
  // records with a narrow projection, paging results so the full collection is
  // never materialized in memory; these rows are used for warnings only.
  const verifiedRecordsMissingDate: DonationReportRecord[] = [];
  let page = await donations.where("paymentStatus", "==", "verified")
    .select("paidAt", "isTest", "paymentStatus")
    .limit(500)
    .get();
  while (!page.empty) {
    for (const document of page.docs) {
      const record = {id: document.id, ...document.data()} as DonationReportRecord;
      if (!record.paidAt) verifiedRecordsMissingDate.push(record);
    }
    if (page.size < 500) break;
    page = await donations.where("paymentStatus", "==", "verified")
      .select("paidAt", "isTest", "paymentStatus")
      .startAfter(page.docs[page.docs.length - 1])
      .limit(500)
      .get();
  }

  const toRecords = (snapshot: typeof receivedSnapshot): DonationReportRecord[] => snapshot.docs.map((document) => ({
    id: document.id,
    ...document.data(),
  }));
  return aggregateDonationsReport({
    range,
    receivedRecords: toRecords(receivedSnapshot),
    createdRecords: [...toRecords(createdDonationSnapshot), ...toRecords(createdAttemptSnapshot)],
    verifiedRecordsMissingDate,
    knownCurrencies: [donationCurrency],
  });
});

