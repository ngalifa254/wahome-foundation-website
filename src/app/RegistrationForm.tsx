import React, { useEffect, useRef, useState } from "react";
import { ArrowRight, Loader2, Sparkles } from "lucide-react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../lib/firebase"; // Uses existing functions export from lib/firebase.ts
import PayPalCheckoutButton from "./components/PayPalCheckoutButton";
import {
  formatGroupAmount,
  formatKes,
  formatUsdAmount,
  groupDiscountPercent,
  RACE_GROUP_CONFIG,
  summariseGroup,
  tierKes,
  tierPriceShort,
  tierUsd,
  type GroupCurrency,
} from "../lib/racePricing";
import GroupParticipantRows, {
  emptyParticipantRow,
  type GroupFieldError,
  type GroupParticipantRow,
  type GroupTier,
} from "./components/GroupParticipantRows";

/*
 * Which server field each row field reports faults against, so correcting a
 * cell clears the mark on that cell rather than on the whole row.
 */
const FIELD_TO_SERVER: Record<string, string> = {
  fullName: "participantName",
  age: "participantAge",
  gender: "gender",
  category: "raceCategory",
  tier: "registrationTier",
  email: "contactEmail",
  phone: "contactPhone",
};

export type Category = "Children's Fun Run" | "5KM Run/Walk" | "10KM Run" | "21KM Half Marathon";
type RegistrationTier = "Regular" | "VIP" | "VVIP" | "Beneficiary school student";
type PaymentMethod = "mpesa" | "paypal";
type Gender = "male" | "female";
type GuardianRelationship = "parent" | "legal_guardian" | "other";

interface RegisterEventPayload {
  participantName: string;
  participantAge: number;
  gender: Gender;
  raceCategory: "21k" | "10k" | "5k" | "children_fun_run";
  registrationTier: RegistrationTier;
  beneficiarySchoolName: string | null;
  schoolRepresentativeName: string | null;
  schoolRepresentativeEmail: string | null;
  schoolRepresentativePhone: string | null;
  guardianName: string | null;
  guardianRelationship: GuardianRelationship | null;
  guardianAuthorized: boolean;
  contactEmail: string;
  contactPhone: string;
  privacyNoticeAccepted: boolean;
  futureEventUpdates: boolean;
  paymentMethod: PaymentMethod;
  turnstileToken: string;
}

interface RegisterEventResponse {
  registrationId: string;
  paymentStatus: "pending";
  feeKes?: number;
  currency?: string | null;
  amount?: number;
}

interface StartPayPalOrderResponse {
  orderId: string;
  amountUsd: number;
}

interface CapturePayPalOrderResponse {
  paymentStatus: "verified";
  paymentReceipt: string;
  currency: "USD";
  amount: number;
}

export interface RegistrationConfirmation {
  registrationId: string;
  category: Category;
  tier: RegistrationTier;
  /** How the entry fee is being paid. Free school entries are school_sponsored. */
  paymentMethod: "mpesa" | "paypal" | "school_sponsored";
  /** Only a verified PayPal capture arrives here as verified. */
  paymentStatus: "pending" | "verified";
  /** The currency of amount. Empty for a free entry. */
  currency: "KES" | "USD" | "";
  /** The figure to pay or paid, in currency. Never a sum across currencies. */
  amount: number;
  /** The PayPal capture id, once paid. */
  paymentReceipt?: string;
  /** The tier's shilling list price, kept for the M-Pesa Paybill steps. */
  feeKes: number;
}

/** A submitted registration waiting for its PayPal payment. */
interface PendingPayPalPayment {
  confirmation: RegistrationConfirmation;
  amountUsd: number;
}

/** Individual entry, or a group of 5 to 50 paying once with the discount. */
export type RegistrationMode = "individual" | "group";

/** What the server returns once a group is saved. */
interface RegisterGroupResponse {
  groupId: string;
  groupReference: string;
  participantCount: number;
  subtotal: number;
  discount: number;
  total: number;
  currency: "KES" | "USD";
  paymentMethod: "mpesa" | "paypal";
  duplicateSubmission?: boolean;
}

/** A saved group that still has to be paid for. */
interface PendingGroupPayment {
  confirmation: GroupConfirmation;
}

/** A saved group, as the confirmation screen shows it. */
export interface GroupConfirmation {
  kind: "group";
  groupId: string;
  groupReference: string;
  groupName: string;
  contactName: string;
  participants: Array<{ name: string; category: Category; tier: string }>;
  subtotal: number;
  discount: number;
  total: number;
  currency: "KES" | "USD";
  paymentMethod: "mpesa" | "paypal";
  paymentStatus: "pending" | "verified";
  paymentReceipt?: string;
}

/**
 * A fresh submission id. crypto.randomUUID is not available on every browser
 * the site supports, so there is a plain fallback.
 */
function createSubmissionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Maps a display category to the code the server stores. */
function toRaceCategoryCode(category: Category): "21k" | "10k" | "5k" | "children_fun_run" {
  if (category === "21KM Half Marathon") return "21k";
  if (category === "10KM Run") return "10k";
  if (category === "5KM Run/Walk") return "5k";
  return "children_fun_run";
}

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: {
        sitekey: string;
        action: string;
        callback: (token: string) => void;
        "expired-callback"?: () => void;
        "error-callback"?: (errorCode: string) => void;
      }) => string;
      reset: (widgetId?: string) => void;
      remove?: (widgetId: string) => void;
    };
  }
}

export default function RegistrationForm({ initialCategory = "21KM Half Marathon", initialTier = "Regular", onRegistered, onGroupRegistered, onPaymentStepChange }: { initialCategory?: Category; initialTier?: Exclude<RegistrationTier, "Beneficiary school student">; onRegistered?: (confirmation: RegistrationConfirmation) => void; onGroupRegistered?: (confirmation: GroupConfirmation) => void; onPaymentStepChange?: (pending: RegistrationConfirmation | null) => void }) {
  const [formData, setFormData] = useState({
    fullName: "",
    age: "",
    gender: "" as Gender | "",
    category: initialCategory,
    registrationTier: initialTier as RegistrationTier,
    email: "",
    phone: "",
    agreedToTerms: false,
    optInMarketing: false,
    guardianName: "",
    guardianRelationship: "parent" as GuardianRelationship,
    guardianAuthorized: false,
    beneficiarySchoolName: "",
    schoolRepresentativeName: "",
  });

  /*
   * M-Pesa is the default, unlike the donation modal, which opens on PayPal.
   * Most participants are in Kenya and pay by Paybill; PayPal is here for
   * supporters abroad.
   */
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("mpesa");

  /*
   * Individual or group. The two keep entirely separate state, which is what
   * lets someone switch between them without losing what they have typed:
   * nothing is copied across and nothing is cleared.
   */
  const [mode, setMode] = useState<RegistrationMode>("individual");
  const [groupData, setGroupData] = useState({
    groupName: "",
    contactName: "",
    contactEmail: "",
    contactPhone: "",
    contactIsRunning: false,
    permissionConfirmed: false,
    guardianConsentConfirmed: false,
    agreedToTerms: false,
    optInMarketing: false,
  });
  const [participantRows, setParticipantRows] = useState<GroupParticipantRow[]>(
    () => Array.from({ length: RACE_GROUP_CONFIG.minParticipants }, () =>
      emptyParticipantRow(initialCategory, initialTier as GroupTier)),
  );
  const [fieldErrors, setFieldErrors] = useState<GroupFieldError[]>([]);
  const [pendingGroup, setPendingGroup] = useState<PendingGroupPayment | null>(null);
  /*
   * One id per filled-in form. The server returns the original group for a
   * repeat of the same id, so a double-click or a retry cannot create a
   * second group. A new id is minted only once a group is really saved.
   */
  const submissionId = useRef<string>(createSubmissionId());

  const [pendingPayPal, setPendingPayPal] = useState<PendingPayPalPayment | null>(null);
  const [paymentError, setPaymentError] = useState("");
  const [loading, setLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileError, setTurnstileError] = useState("");
  const [error, setError] = useState("");
  const stepRef = useRef<HTMLDivElement>(null);
  const turnstileContainer = useRef<HTMLDivElement>(null);
  const turnstileWidgetId = useRef<string | null>(null);
  const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  const participantIsMinor = formData.age !== "" && Number(formData.age) < 18;
  const isBeneficiaryStudent = formData.registrationTier === "Beneficiary school student";
  const selectedTierUsd = tierUsd(formData.registrationTier);

  useEffect(() => {
    if (!turnstileSiteKey || !turnstileContainer.current) return;

    let timer = 0;
    const renderWidget = () => {
      if (!window.turnstile || !turnstileContainer.current || turnstileWidgetId.current) return;
      turnstileWidgetId.current = window.turnstile.render(turnstileContainer.current, {
        sitekey: turnstileSiteKey,
        action: "event_registration",
        callback: (token) => {
          setTurnstileToken(token);
          setTurnstileError("");
        },
        "expired-callback": () => setTurnstileToken(""),
        "error-callback": (errorCode) => {
          setTurnstileToken("");
          console.warn("Turnstile widget error", errorCode);
          setTurnstileError(errorCode === "110200" ?
            "This website address is not authorized for the spam protection check. Please contact us." :
            "The spam protection check could not connect. Refresh the page or try another network.");
        },
      });
      window.clearInterval(timer);
    };

    timer = window.setInterval(renderWidget, 250);
    renderWidget();
    return () => {
      window.clearInterval(timer);
      if (turnstileWidgetId.current) window.turnstile?.remove?.(turnstileWidgetId.current);
      turnstileWidgetId.current = null;
    };
  }, [turnstileSiteKey]);

  /*
   * The dialog scrolls, and submitting happens at its foot. Without this the
   * payment step would open already scrolled to the bottom, with the heading
   * and the amount above the fold. Scroll whichever ancestor is doing the
   * scrolling back to the top whenever the step changes.
   */
  useEffect(() => {
    let element: HTMLElement | null = stepRef.current;
    while (element) {
      const overflowY = window.getComputedStyle(element).overflowY;
      if ((overflowY === "auto" || overflowY === "scroll") && element.scrollHeight > element.clientHeight) {
        element.scrollTop = 0;
        return;
      }
      element = element.parentElement;
    }
  }, [pendingPayPal]);

  /*
   * Tell the dialog when the payment step is open, so that closing the dialog
   * without paying can show the participant their reference and how to pay,
   * rather than dropping a saved but unpaid registration silently. Deliberately
   * no cleanup on unmount: the dialog replaces this form with that notice, and
   * a cleanup call would wipe the very thing it needs to show.
   */
  useEffect(() => {
    onPaymentStepChange?.(pendingPayPal ? pendingPayPal.confirmation : null);
  }, [pendingPayPal]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // One form, two modes. Only the fields of the active mode are rendered,
    // so nothing hidden can block or contribute to a submission.
    if (mode === "group") {
      await handleGroupSubmit();
      return;
    }
    setError("");
    if (!functions) {
      setError("Registration is unavailable because the event service is not configured.");
      return;
    }
    if (!turnstileToken) {
      setError("Complete the spam protection check before submitting.");
      return;
    }
    setLoading(true);

    try {
      const registerEventFn = httpsCallable<RegisterEventPayload, RegisterEventResponse>(
        functions,
        "registerEvent",
      );

      const result = await registerEventFn({
        participantName: formData.fullName,
        participantAge: Number(formData.age),
        gender: formData.gender as Gender,
        raceCategory: formData.category === "21KM Half Marathon" ? "21k" :
          formData.category === "10KM Run" ? "10k" :
            formData.category === "5KM Run/Walk" ? "5k" : "children_fun_run",
        registrationTier: formData.registrationTier,
        beneficiarySchoolName: isBeneficiaryStudent ? formData.beneficiarySchoolName : null,
        schoolRepresentativeName: isBeneficiaryStudent ? formData.schoolRepresentativeName : null,
        schoolRepresentativeEmail: isBeneficiaryStudent ? formData.email : null,
        schoolRepresentativePhone: isBeneficiaryStudent ? formData.phone : null,
        guardianName: participantIsMinor ? formData.guardianName : null,
        guardianRelationship: participantIsMinor ? formData.guardianRelationship : null,
        guardianAuthorized: participantIsMinor && formData.guardianAuthorized,
        contactEmail: formData.email,
        contactPhone: formData.phone,
        privacyNoticeAccepted: formData.agreedToTerms,
        futureEventUpdates: formData.optInMarketing,
        paymentMethod: isBeneficiaryStudent ? "mpesa" : paymentMethod,
        turnstileToken,
      });

      /*
       * The server is the authority on the fee. This falls back to the shared
       * price table only if an older deployment answers without the figure.
       */
      const feeKes = typeof result.data.feeKes === "number" ?
        result.data.feeKes :
        tierKes(formData.registrationTier);
      const payingWithPayPal = !isBeneficiaryStudent && paymentMethod === "paypal";
      const amountUsd = selectedTierUsd ?? 0;
      const confirmation: RegistrationConfirmation = {
        registrationId: result.data.registrationId,
        category: formData.category,
        tier: formData.registrationTier,
        paymentMethod: isBeneficiaryStudent ? "school_sponsored" : paymentMethod,
        paymentStatus: "pending",
        currency: isBeneficiaryStudent ? "" : payingWithPayPal ? "USD" : "KES",
        amount: payingWithPayPal ? amountUsd : feeKes,
        feeKes,
      };

      /*
       * The registration is saved either way. A PayPal participant now pays in
       * this same dialog; the entry stays pending until the capture verifies,
       * so closing the dialog costs them nothing but the payment.
       */
      if (payingWithPayPal) {
        setPendingPayPal({ confirmation, amountUsd });
        setPaymentError("");
      } else {
        onRegistered?.(confirmation);
      }
      setFormData({
        fullName: "", age: "", gender: "", category: "21KM Half Marathon", registrationTier: "Regular", email: "", phone: "",
        agreedToTerms: false, optInMarketing: false, guardianName: "",
        guardianRelationship: "parent", guardianAuthorized: false,
        beneficiarySchoolName: "", schoolRepresentativeName: "",
      });
      setTurnstileToken("");
      if (turnstileWidgetId.current) window.turnstile?.reset(turnstileWidgetId.current);
    } catch (cause) {
      console.error("Cloud function error:", cause);
      setError(cause instanceof Error ? cause.message : "Registration failed. Please try again.");
      setTurnstileToken("");
      if (turnstileWidgetId.current) window.turnstile?.reset(turnstileWidgetId.current);
    } finally {
      setLoading(false);
    }
  };

  /*
   * The live summary. Every figure comes from the shared pricing module, the
   * same code the server charges with, so what is shown here and what PayPal
   * takes cannot disagree. Rows with no tier yet are simply not counted.
   */
  const groupCurrency: GroupCurrency = paymentMethod === "paypal" ? "USD" : "KES";
  const groupSummary = summariseGroup(participantRows.map((row) => row.tier), groupCurrency);
  const groupHasMinor = participantRows.some(
    (row) => row.age !== "" && Number(row.age) < 18,
  );
  const contactFaults = fieldErrors.filter((fault) => fault.index === null);
  const faultFor = (field: string): string =>
    contactFaults.find((fault) => fault.field === field)?.message ?? "";

  const updateParticipantRow = (index: number, patch: Partial<GroupParticipantRow>) => {
    setParticipantRows((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row));
    // Clear the faults on the field being corrected, so the mark goes away.
    setFieldErrors((faults) => faults.filter(
      (fault) => fault.index !== index || !Object.keys(patch).some((key) => FIELD_TO_SERVER[key] === fault.field),
    ));
  };

  const handleGroupSubmit = async () => {
    setError("");
    setFieldErrors([]);
    if (!functions) {
      setError("Registration is unavailable because the event service is not configured.");
      return;
    }
    if (!turnstileToken) {
      setError("Complete the spam protection check before submitting.");
      return;
    }
    setLoading(true);
    try {
      const registerGroupFn = httpsCallable<Record<string, unknown>, RegisterGroupResponse>(
        functions,
        "registerEventGroup",
      );
      const result = await registerGroupFn({
        submissionId: submissionId.current,
        groupName: groupData.groupName,
        contactName: groupData.contactName,
        contactEmail: groupData.contactEmail,
        contactPhone: groupData.contactPhone,
        contactIsRunning: groupData.contactIsRunning,
        participants: participantRows.map((row) => ({
          participantName: row.fullName,
          participantAge: row.age === "" ? null : Number(row.age),
          gender: row.gender,
          raceCategory: toRaceCategoryCode(row.category),
          registrationTier: row.tier,
          contactEmail: row.email,
          contactPhone: row.phone,
        })),
        permissionConfirmed: groupData.permissionConfirmed,
        guardianConsentConfirmed: groupData.guardianConsentConfirmed,
        privacyNoticeAccepted: groupData.agreedToTerms,
        futureEventUpdates: groupData.optInMarketing,
        paymentMethod,
        turnstileToken,
      });

      const confirmation: GroupConfirmation = {
        kind: "group",
        groupId: result.data.groupId,
        groupReference: result.data.groupReference,
        groupName: groupData.groupName.trim(),
        contactName: groupData.contactName.trim(),
        participants: participantRows.map((row) => ({
          name: row.fullName.trim(),
          category: row.category,
          tier: row.tier,
        })),
        // The server's own figures, never the ones worked out above.
        subtotal: result.data.subtotal,
        discount: result.data.discount,
        total: result.data.total,
        currency: result.data.currency,
        paymentMethod: result.data.paymentMethod,
        paymentStatus: "pending",
      };

      // A new id, so the next group the contact enters is a new submission.
      submissionId.current = createSubmissionId();

      if (result.data.paymentMethod === "paypal") {
        setPendingGroup({ confirmation });
        setPaymentError("");
      } else {
        onGroupRegistered?.(confirmation);
      }
      setTurnstileToken("");
      if (turnstileWidgetId.current) window.turnstile?.reset(turnstileWidgetId.current);
    } catch (cause) {
      /*
       * The rows stay exactly as they were. A contact who has typed forty
       * participants must never have to type them again because one age was
       * wrong, so nothing is cleared on failure.
       */
      console.error("Group registration error:", cause);
      const details = (cause as { details?: { fieldErrors?: GroupFieldError[] } })?.details;
      if (Array.isArray(details?.fieldErrors)) setFieldErrors(details.fieldErrors);
      setError(cause instanceof Error ? cause.message : "The group could not be registered. Please try again.");
      setTurnstileToken("");
      if (turnstileWidgetId.current) window.turnstile?.reset(turnstileWidgetId.current);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateGroupPayPalOrder = async (): Promise<string> => {
    if (!functions || !pendingGroup) throw new Error("PayPal checkout is unavailable right now.");
    setPaymentError("");
    const startOrder = httpsCallable<{ groupId: string }, StartPayPalOrderResponse>(
      functions,
      "startRacePayPalOrder",
    );
    const result = await startOrder({ groupId: pendingGroup.confirmation.groupId });
    return result.data.orderId;
  };

  const handleGroupPayPalApproval = async (data: { orderID: string }) => {
    if (!functions || !pendingGroup) return;
    setPaymentError("");
    try {
      const captureOrder = httpsCallable<
        { groupId: string; orderId: string },
        CapturePayPalOrderResponse
      >(functions, "captureRacePayPalOrder");
      const result = await captureOrder({
        groupId: pendingGroup.confirmation.groupId,
        orderId: data.orderID,
      });
      onGroupRegistered?.({
        ...pendingGroup.confirmation,
        paymentStatus: result.data.paymentStatus,
        paymentReceipt: result.data.paymentReceipt,
        currency: "USD",
        total: typeof result.data.amount === "number" ? result.data.amount : pendingGroup.confirmation.total,
      });
      setPendingGroup(null);
    } catch (cause) {
      console.error("PayPal group capture error:", cause);
      setPaymentError(cause instanceof Error ?
        cause.message :
        "PayPal could not confirm this payment. Please try again.");
    }
  };

  const handleCreatePayPalOrder = async (): Promise<string> => {
    if (!functions || !pendingPayPal) throw new Error("PayPal checkout is unavailable right now.");
    setPaymentError("");
    const startOrder = httpsCallable<{ registrationId: string }, StartPayPalOrderResponse>(
      functions,
      "startRacePayPalOrder",
    );
    const result = await startOrder({ registrationId: pendingPayPal.confirmation.registrationId });
    return result.data.orderId;
  };

  const handlePayPalApproval = async (data: { orderID: string }) => {
    if (!functions || !pendingPayPal) return;
    setPaymentError("");
    try {
      const captureOrder = httpsCallable<
        { registrationId: string; orderId: string },
        CapturePayPalOrderResponse
      >(functions, "captureRacePayPalOrder");
      const result = await captureOrder({
        registrationId: pendingPayPal.confirmation.registrationId,
        orderId: data.orderID,
      });
      /*
       * Only the server's verified capture marks a registration paid, and only
       * the amount it reports is shown. Nothing here decides either.
       */
      onRegistered?.({
        ...pendingPayPal.confirmation,
        paymentStatus: result.data.paymentStatus,
        paymentReceipt: result.data.paymentReceipt,
        currency: "USD",
        amount: typeof result.data.amount === "number" ? result.data.amount : pendingPayPal.amountUsd,
      });
      setPendingPayPal(null);
    } catch (cause) {
      console.error("PayPal race capture error:", cause);
      setPaymentError(cause instanceof Error ?
        cause.message :
        "PayPal could not confirm this payment. Please try again.");
    }
  };

  const handlePayPalError = (cause: unknown) => {
    console.error("PayPal checkout error:", cause);
    setPaymentError("PayPal checkout could not start. Please try again, or contact the Foundation with your registration reference.");
  };

  /*
   * The payment step. The registration already exists and is pending, so this
   * is only about paying for it: the form fields are gone and the reference is
   * shown first, in case the participant leaves to pay another way.
   */
  /*
   * The group payment step. The group is already saved, so a cancelled or
   * failed PayPal attempt costs nothing: this screen stays, the group keeps
   * its reference, and the button can simply be pressed again. The
   * participants are never re-entered.
   */
  if (pendingGroup) {
    const { confirmation } = pendingGroup;
    return (
      <div className="w-full" ref={stepRef}>
        <div className="relative mb-6 px-6 md:px-8">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/80 px-3 py-1 text-xs font-semibold text-emerald-800 shadow-sm">
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
            <span>Group saved</span>
          </div>
          <h2 className="mt-3 text-2xl font-black tracking-tight text-slate-900 md:text-3xl">
            Pay for your group
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Reference: <strong>{confirmation.groupReference}</strong>. Keep this. Every place is saved and stays pending until this payment is confirmed.
          </p>
        </div>

        <div className="space-y-4 px-6 pb-6 md:px-8 md:pb-8">
          <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal ({confirmation.participants.length} participants)</span>
              <span className="font-medium text-slate-900">{formatGroupAmount("USD", confirmation.subtotal)}</span>
            </div>
            <div className="flex justify-between text-emerald-700">
              <span>Group discount ({groupDiscountPercent()}%)</span>
              <span className="font-medium">−{formatGroupAmount("USD", confirmation.discount)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-slate-900">
              <span>Amount due</span>
              <span>{formatGroupAmount("USD", confirmation.total)}</span>
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Charged in US dollars, once, for the whole group. You can pay with your PayPal account or an available card at checkout.
          </p>

          {paymentError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{paymentError}</p>}

          <PayPalCheckoutButton
            createOrder={handleCreateGroupPayPalOrder}
            onApprove={handleGroupPayPalApproval}
            onError={handlePayPalError}
          />

          <button
            type="button"
            onClick={() => onGroupRegistered?.(confirmation)}
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            Pay later — show my group details
          </button>
        </div>
      </div>
    );
  }

  if (pendingPayPal) {
    const { confirmation, amountUsd } = pendingPayPal;
    return (
      <div className="w-full" ref={stepRef}>
        <div className="relative mb-6 px-6 md:px-8">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/80 px-3 py-1 text-xs font-semibold text-emerald-800 shadow-sm">
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
            <span>Registration saved</span>
          </div>
          <h2 className="mt-3 text-2xl font-black tracking-tight text-slate-900 md:text-3xl">
            Pay your {confirmation.tier} entry fee
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Reference: <strong>{confirmation.registrationId}</strong>. Keep this. Your place is saved and stays pending until this payment is confirmed.
          </p>
        </div>

        <div className="space-y-4 px-6 pb-6 md:px-8 md:pb-8">
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>{confirmation.category}</span>
              <span className="font-semibold text-slate-900">{confirmation.tier}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-slate-900">
              <span>Amount due</span>
              <span>{formatUsdAmount(amountUsd)}</span>
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Charged in US dollars. You can pay with your PayPal account or an available card at checkout.
          </p>

          {paymentError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{paymentError}</p>}

          <PayPalCheckoutButton
            createOrder={handleCreatePayPalOrder}
            onApprove={handlePayPalApproval}
            onError={handlePayPalError}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full" ref={stepRef}>
      {/*
        * Header. The same horizontal padding as the form below it: the
        * dialog's content area adds none, so without this the heading and
        * the intro sat hard against the left edge while every field started
        * an inch further in.
        */}
      <div className="relative mb-2 px-6 md:px-8">
        <h2 className="text-2xl font-black tracking-tight text-slate-900 md:text-3xl">
          Take your place at the start
        </h2>
        {/*
          * One line, deliberately. When a payment is confirmed is explained
          * where the participant chooses how to pay, and in the note beside
          * this form, so repeating it here only cost height.
          */}
        <p className="mt-1.5 text-sm text-slate-600">
          Beneficiary school students register free through a school representative.
        </p>
      </div>

      {/*
        * The dialog is only ~615px tall on a 1366x768 laptop, so the form is
        * kept compact enough that the payment choice and Submit are both in
        * view when it opens. Font sizes are unchanged; the space between
        * things is what gives.
        */}
      <form onSubmit={handleSubmit} className="space-y-3 px-6 pb-5 pt-1 md:px-8 md:pb-6 md:pt-1">
        {/*
          * Individual or group, in the same two-way toggle as the payment
          * choice below. Switching keeps whatever has already been typed in
          * either mode: the two hold separate state and neither is cleared.
          */}
        <div className="space-y-1.5">
          <span className="block text-xs font-bold uppercase tracking-wider text-slate-700">Who are you registering?</span>
          <div role="group" aria-label="Registration mode" className="grid grid-cols-2 gap-2 rounded-xl border border-[#2C6E9E] p-1">
            {(["individual", "group"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={mode === option}
                onClick={() => {
                  setMode(option);
                  setError("");
                  setFieldErrors([]);
                }}
                className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${mode === option ? "bg-[#2C6E9E] text-white" : "bg-white text-[#2C6E9E] hover:bg-[#F1F4F7]"}`}
              >
                {option === "group" ? `Group (${groupDiscountPercent()}% off)` : "Individual"}
              </button>
            ))}
          </div>
          {mode === "group" && (
            <p className="text-xs text-slate-500">
              {RACE_GROUP_CONFIG.minParticipants}–{RACE_GROUP_CONFIG.maxParticipants} participants, paid together, with {groupDiscountPercent()}% off the group total. Free beneficiary-school places are registered separately.
            </p>
          )}
        </div>

        {mode === "individual" && <>
        {/*
          * One three-column grid for every field, so the boxes line up and
          * each is the same width: name / age / gender, then category /
          * registration type / email, then phone. Two columns on a tablet,
          * one on a phone.
          */}
        <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 md:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">
              Participant full name <span className="text-emerald-600">*</span>
            </label>
            <input
              type="text"
              required
              value={formData.fullName}
              onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
              className="w-full rounded-2xl border-2 border-slate-300 bg-white/80 px-4 py-2.5 text-sm text-slate-900 outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
              placeholder="John Doe"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">
              Participant age (years) <span className="text-emerald-600">*</span>
            </label>
            <input
              type="number"
              required
              min="0"
              max="120"
              value={formData.age}
              onChange={(e) => setFormData({ ...formData, age: e.target.value })}
              className="w-full rounded-2xl border-2 border-slate-300 bg-white/80 px-4 py-2.5 text-sm text-slate-900 outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
              placeholder="36"
            />
          </div>
          <div>
            <label htmlFor="participant-gender" className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">
              Gender <span className="text-emerald-600">*</span>
            </label>
            <select
              id="participant-gender"
              required
              value={formData.gender}
              onChange={(e) => setFormData({ ...formData, gender: e.target.value as Gender | "" })}
              className="w-full cursor-pointer rounded-2xl border-2 border-slate-300 bg-white/80 px-4 py-2.5 text-sm text-slate-900 outline-none transition-all duration-200 focus:border-slate-900 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
            >
              <option value="" disabled>Select gender</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">
              Category <span className="text-emerald-600">*</span>
            </label>
            <select
              value={formData.category}
              onChange={(e) => setFormData({ ...formData, category: e.target.value as Category })}
              className="w-full cursor-pointer rounded-2xl border-2 border-slate-300 bg-white/80 px-4 py-2.5 text-sm text-slate-900 outline-none transition-all duration-200 focus:border-slate-900 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
            >
              <option value="Children's Fun Run">Children&apos;s Fun Run</option>
              <option value="5KM Run/Walk">5KM Run/Walk</option>
              <option value="10KM Run">10KM Run</option>
              <option value="21KM Half Marathon">21KM Half Marathon</option>
            </select>
          </div>

          {/*
            * The option labels carry the prices and nothing else. What each
            * tier includes is listed on the page beside this form and on the
            * registration-type cards, and a select cannot wrap: with the
            * benefits spelled out here the price was cut off.
            */}
          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">Race registration type *</label>
            <select value={formData.registrationTier} onChange={(e) => setFormData({ ...formData, registrationTier: e.target.value as RegistrationTier })} className="w-full cursor-pointer rounded-2xl border-2 border-slate-300 bg-white/80 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5">
              <option value="Regular">Regular · {tierPriceShort("Regular")}</option>
              <option value="VIP">VIP · {tierPriceShort("VIP")}</option>
              <option value="VVIP">VVIP · {tierPriceShort("VVIP")}</option>
              <option value="Beneficiary school student">Beneficiary school student · Free</option>
            </select>
          </div>

          {isBeneficiaryStudent && <div className="grid grid-cols-1 gap-4 rounded-2xl border border-blue-200 bg-blue-50/50 p-4 md:col-span-2 md:grid-cols-2 lg:col-span-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 md:col-span-2">School representative submission — one student per registration</h3>
            <input aria-label="Beneficiary school" placeholder="Beneficiary school *" required maxLength={150} value={formData.beneficiarySchoolName} onChange={(e) => setFormData({ ...formData, beneficiarySchoolName: e.target.value })} className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm" />
            <input aria-label="School representative full name" placeholder="Representative full name *" required maxLength={150} value={formData.schoolRepresentativeName} onChange={(e) => setFormData({ ...formData, schoolRepresentativeName: e.target.value })} className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm" />
            <p className="text-xs leading-relaxed text-slate-600 md:col-span-2 lg:col-span-3">School registrations remain pending until an administrator confirms beneficiary-school eligibility.</p>
          </div>}

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">
              {isBeneficiaryStudent ? "Representative email (for updates)" : "Participant email"} <span className="text-emerald-600">*</span>
            </label>
            <input
              type="email"
              required
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              className="w-full rounded-2xl border-2 border-slate-300 bg-white/80 px-4 py-2.5 text-sm text-slate-900 outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
              placeholder="john.doe@example.com"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">
              {isBeneficiaryStudent ? "Representative phone (for updates)" : "Participant phone"} <span className="text-emerald-600">*</span>
            </label>
            <input
              type="tel"
              required
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              className="w-full rounded-2xl border-2 border-slate-300 bg-white/80 px-4 py-2.5 text-sm text-slate-900 outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:ring-4 focus:ring-slate-900/5"
              placeholder="+254 700 000 000"
            />
          </div>
        </div>

        {participantIsMinor && (
          <fieldset className="space-y-4 rounded-2xl border border-slate-200 bg-white/70 p-4">
            <legend className="px-2 text-xs font-bold uppercase tracking-wider text-slate-700">Parent or guardian details</legend>
            <div>
              <label htmlFor="guardian-name" className="mb-1 block text-xs font-bold text-slate-700">Parent or guardian full name *</label>
              <input
                id="guardian-name"
                type="text"
                required
                maxLength={150}
                value={formData.guardianName}
                onChange={(e) => setFormData({ ...formData, guardianName: e.target.value })}
                className="w-full rounded-2xl border-2 border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5"
              />
            </div>
            <div>
              <label htmlFor="guardian-relationship" className="mb-1 block text-xs font-bold text-slate-700">Relationship to participant *</label>
              <select
                id="guardian-relationship"
                required
                value={formData.guardianRelationship}
                onChange={(e) => setFormData({ ...formData, guardianRelationship: e.target.value as GuardianRelationship })}
                className="w-full rounded-2xl border-2 border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5"
              >
                <option value="parent">Parent</option>
                <option value="legal_guardian">Legal guardian</option>
                <option value="other">Other authorized guardian</option>
              </select>
            </div>
            <label className="flex items-start gap-3 text-xs text-slate-600">
              <input
                type="checkbox"
                required
                checked={formData.guardianAuthorized}
                onChange={(e) => setFormData({ ...formData, guardianAuthorized: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span>{isBeneficiaryStudent ? "I confirm the parent or guardian has consented to this student's participation and that the school is authorized to submit this entry. *" : "I confirm I am authorized to register this participant and consent to their participation. *"}</span>
            </label>
          </fieldset>
        )}
        </>}

        {mode === "group" && <>
          {/* Group contact: one person the Foundation deals with. */}
          <div className="space-y-2">
            <span className="block text-xs font-bold uppercase tracking-wider text-slate-700">Group contact</span>
            <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 md:grid-cols-2">
              <div className="md:col-span-2">
                <input
                  type="text"
                  maxLength={150}
                  aria-label="Group or organisation name (optional)"
                  value={groupData.groupName}
                  onChange={(event) => setGroupData({ ...groupData, groupName: event.target.value })}
                  aria-invalid={Boolean(faultFor("groupName"))}
                  className={`w-full rounded-2xl border-2 bg-white/80 px-4 py-2.5 text-base text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:bg-white md:text-sm ${faultFor("groupName") ? "border-red-500 bg-red-50/60" : "border-slate-300 focus:border-slate-900"}`}
                  placeholder="Group or organisation name (optional)"
                />
                {faultFor("groupName") && <p role="alert" className="mt-1 text-xs font-medium text-red-700">{faultFor("groupName")}</p>}
              </div>
              {([
                { key: "contactName", label: "Contact full name *", type: "text", server: "contactName" },
                { key: "contactEmail", label: "Contact email *", type: "email", server: "contactEmail" },
                { key: "contactPhone", label: "Contact phone *", type: "tel", server: "contactPhone" },
              ] as const).map((field) => (
                <div key={field.key} className={field.key === "contactName" ? "md:col-span-2" : ""}>
                  <input
                    type={field.type}
                    required
                    maxLength={field.type === "email" ? 254 : 150}
                    aria-label={field.label}
                    value={groupData[field.key]}
                    onChange={(event) => setGroupData({ ...groupData, [field.key]: event.target.value })}
                    aria-invalid={Boolean(faultFor(field.server))}
                    className={`w-full rounded-2xl border-2 bg-white/80 px-4 py-2.5 text-base text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:bg-white md:text-sm ${faultFor(field.server) ? "border-red-500 bg-red-50/60" : "border-slate-300 focus:border-slate-900"}`}
                    placeholder={field.label}
                  />
                  {faultFor(field.server) && <p role="alert" className="mt-1 text-xs font-medium text-red-700">{faultFor(field.server)}</p>}
                </div>
              ))}
            </div>
            <label className="flex items-start gap-3 cursor-pointer text-xs text-slate-600 select-none">
              <input
                type="checkbox"
                checked={groupData.contactIsRunning}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setGroupData({ ...groupData, contactIsRunning: checked });
                  // Fill participant one from the contact, as a convenience.
                  if (checked && groupData.contactName.trim()) {
                    updateParticipantRow(0, { fullName: groupData.contactName.trim() });
                  }
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span>I am also running (fills participant 1 with the contact name).</span>
            </label>
          </div>

          <GroupParticipantRows
            rows={participantRows}
            errors={fieldErrors}
            disabled={loading}
            onChange={updateParticipantRow}
            onAdd={() => setParticipantRows((rows) => [...rows, emptyParticipantRow(initialCategory, "Regular")])}
            onRemove={(index) => {
              setParticipantRows((rows) => rows.filter((_, rowIndex) => rowIndex !== index));
              setFieldErrors([]);
            }}
            onApplyToAll={(field) => setParticipantRows((rows) => rows.map((row) => ({
              ...row,
              [field]: field === "category" ? rows[0].category : rows[0].tier,
            })))}
          />

          {faultFor("participants") && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{faultFor("participants")}</p>}

          {/*
            * The live summary. Shown in shillings for M-Pesa and dollars for
            * PayPal, the two never added. The figures come from the shared
            * pricing module, and the server recomputes them on submit.
            */}
          <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal ({groupSummary.shares.length} {groupSummary.shares.length === 1 ? "participant" : "participants"})</span>
              <span className="font-medium text-slate-900">{formatGroupAmount(groupCurrency, groupSummary.subtotal)}</span>
            </div>
            <div className="flex justify-between text-emerald-700">
              <span>Group discount ({groupDiscountPercent()}%)</span>
              <span className="font-medium">−{formatGroupAmount(groupCurrency, groupSummary.discount)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-slate-900">
              <span>Total</span>
              <span>{formatGroupAmount(groupCurrency, groupSummary.total)}</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="flex items-start gap-3 cursor-pointer text-xs text-slate-600 select-none">
              <input
                type="checkbox"
                required
                checked={groupData.permissionConfirmed}
                onChange={(event) => setGroupData({ ...groupData, permissionConfirmed: event.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span>I have each participant&apos;s permission to submit their details for this event. *</span>
            </label>
            {groupHasMinor && (
              <label className="flex items-start gap-3 cursor-pointer text-xs text-slate-600 select-none">
                <input
                  type="checkbox"
                  required
                  checked={groupData.guardianConsentConfirmed}
                  onChange={(event) => setGroupData({ ...groupData, guardianConsentConfirmed: event.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span>A parent or guardian has consented for every participant under 18. *</span>
              </label>
            )}
            {(faultFor("permissionConfirmed") || faultFor("guardianConsentConfirmed")) && (
              <p role="alert" className="text-xs font-medium text-red-700">
                {faultFor("permissionConfirmed") || faultFor("guardianConsentConfirmed")}
              </p>
            )}
          </div>
        </>}

        <div className="space-y-1.5">
          <label className="flex items-start gap-3 cursor-pointer text-xs text-slate-600 select-none">
            <input
              type="checkbox"
              required
              checked={mode === "group" ? groupData.agreedToTerms : formData.agreedToTerms}
              onChange={(e) => mode === "group" ?
                setGroupData({ ...groupData, agreedToTerms: e.target.checked }) :
                setFormData({ ...formData, agreedToTerms: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <span>I have read the privacy notice and agree that these details may be used to administer this event. *</span>
          </label>

          {/* Marketing is the contact's own choice; it is never taken to
              cover the other participants in a group. */}
          <label className="flex items-start gap-3 cursor-pointer text-xs text-slate-600 select-none">
            <input
              type="checkbox"
              checked={mode === "group" ? groupData.optInMarketing : formData.optInMarketing}
              onChange={(e) => mode === "group" ?
                setGroupData({ ...groupData, optInMarketing: e.target.checked }) :
                setFormData({ ...formData, optInMarketing: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <span>{mode === "group" ?
              "I would like to receive information about future Wahome Foundation events (optional, covers me as the contact only)." :
              "I would like to receive information about future Wahome Foundation events (optional)."}</span>
          </label>
          {faultFor("privacyNoticeAccepted") && <p role="alert" className="text-xs font-medium text-red-700">{faultFor("privacyNoticeAccepted")}</p>}
        </div>

        {/*
          * The same two-way toggle as the donation modal in App.tsx, copied
          * rather than shared, down to its colours: the Foundation blue when
          * selected, white when not. Extracting it would mean editing App.tsx,
          * which holds every public page; a short duplicate is the cheaper
          * risk. Keep the two in step by hand if the styling changes.
          */}
        {(mode === "group" || !isBeneficiaryStudent) && (
          <div className="space-y-1.5">
            <span className="block text-xs font-bold uppercase tracking-wider text-slate-700">How would you like to pay?</span>
            <div role="group" aria-label="Payment method" className="grid grid-cols-2 gap-2 rounded-xl border border-[#2C6E9E] p-1">
              {(["mpesa", "paypal"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={paymentMethod === option}
                  onClick={() => {
                    setPaymentMethod(option);
                    setPaymentError("");
                  }}
                  className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${paymentMethod === option ? "bg-[#2C6E9E] text-white" : "bg-white text-[#2C6E9E] hover:bg-[#F1F4F7]"}`}
                >
                  {option === "paypal" ? "PayPal or card" : "M-Pesa"}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              {mode === "group" ?
                paymentMethod === "paypal" ?
                  `Pay ${formatGroupAmount("USD", groupSummary.total)} for the whole group by PayPal or card next. Every place is confirmed as soon as the payment clears.` :
                  `Pay ${formatGroupAmount("KES", groupSummary.total)} for the whole group by M-Pesa Paybill after submitting. The group stays pending until the Foundation confirms it.` :
                paymentMethod === "paypal" ?
                  selectedTierUsd === null ?
                    "This registration type has no online price." :
                    `Pay ${formatUsdAmount(selectedTierUsd)} by PayPal or card next. Your entry is confirmed as soon as the payment clears.` :
                  `Pay ${formatKes(tierKes(formData.registrationTier))} by M-Pesa Paybill after submitting. Stays pending until the Foundation confirms it.`}
            </p>
          </div>
        )}

        {turnstileSiteKey ? (
          <div>
            <div ref={turnstileContainer} />
            {turnstileError && <p role="alert" className="mt-2 text-xs text-red-700">{turnstileError}</p>}
            {!turnstileToken && <p className="mt-2 text-xs text-slate-500">Complete the spam protection check to submit.</p>}
          </div>
        ) : (
          <p role="status" className="text-sm text-amber-700">Registration is unavailable because spam protection is not configured.</p>
        )}
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <button
          type="submit"
          disabled={loading || !functions || !turnstileSiteKey || !turnstileToken}
          className="group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white shadow-xl shadow-slate-900/20 transition-all duration-200 hover:bg-slate-800 hover:shadow-slate-900/30 active:scale-[0.99] disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{mode === "group" ? "Submitting group..." : "Submitting registration..."}</span>
            </>
          ) : (
            <>
              <span>{mode === "group" ?
                `Register ${participantRows.length} participants` :
                "Submit registration"}</span>
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
            </>
          )}
        </button>
      </form>

    </div>
  );
}
