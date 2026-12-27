import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CalendarDays, CheckCircle2, Clock3, MapPin, HeartHandshake, X } from "lucide-react";
import { httpsCallable } from "firebase/functions";
import posterImage from "@/imports/poster.jpg";
import { functions } from "@/lib/firebase";
import RegistrationForm, { type GroupConfirmation, type RegistrationConfirmation } from "./RegistrationForm";
import GroupRegistrationOutcome from "./components/GroupRegistrationOutcome";
import PayPalCheckoutButton from "./components/PayPalCheckoutButton";
import {callableMessage} from "../../functions/src/callableErrors";
import { PAID_RACE_TIERS, formatKes, formatUsd, formatUsdAmount, tierKes, tierPriceLine, tierUsd } from "@/lib/racePricing";
import {
  SPONSORSHIP_COPY,
  SPONSORSHIP_PACKAGES,
  describeSponsorshipChoice,
  formatSponsorshipUsd,
  getSponsorshipPackage,
  packageTakesRecurrence,
  sponsorCardVariant,
  type SponsorshipPackage,
  type SponsorshipRecurrence,
} from "@/lib/sponsorshipPackages";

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

type Category = "Children's Fun Run" | "5KM Run/Walk" | "10KM Run" | "21KM Half Marathon";
type PaidRegistrationTier = "Regular" | "VIP" | "VVIP";
export type EventDialog = "registration" | "sponsor";

/*
 * What the page shows once an enquiry is filed: the reference, the package in
 * the words the visitor chose it by, and whether that package is the exclusive
 * one. Carrying the package through means the confirmation names it without
 * the page having to look it up again.
 */
export interface SponsorConfirmation {
  inquiryId: string;
  packageSummary: string;
  exclusive: boolean;
}

const fieldClass = "run-field";

function SponsorField({
  id,
  name = id,
  label,
  type = "text",
  required = true,
  autoComplete,
}: {
  id: string;
  name?: string;
  label: string;
  type?: string;
  required?: boolean;
  autoComplete?: string;
}) {
  return <div className={fieldClass}>
    <label htmlFor={id}>{label}{required ? " *" : ""}</label>
    <input id={id} name={name} type={type} required={required} autoComplete={autoComplete} />
  </div>;
}

/** A fresh id for one filled-in form, so a retry is not a second enquiry. */
function createSponsorSubmissionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sponsor-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/*
 * One sponsorship package, drawn as a card.
 *
 * Every word and every figure comes from the shared package list, so a card
 * cannot offer a price the server would not record. The radio fills the card
 * and is visually hidden: the label is the control, which keeps the whole card
 * clickable while the keyboard and a screen reader still get a real radio.
 */
function SponsorPackageCard({ item, checked, onChoose }: {
  item: SponsorshipPackage;
  checked: boolean;
  onChoose: (id: string) => void;
}) {
  const variant = sponsorCardVariant(item.id);
  const price = formatSponsorshipUsd(item.amountUsd);
  const input = <input
    type="radio"
    name="sponsorshipPackage"
    value={item.id}
    checked={checked}
    required
    onChange={() => onChoose(item.id)}
  />;

  if (variant === "title") {
    return <label className="sp-title">
      {input}
      <div className="sp-left">
        <h3>{item.name}</h3>
        <span className="sp-price">{price}</span>
        <small>{item.commitment}</small>
      </div>
      <div className="sp-right">
        <div className="sp-rights">{item.rights}</div>
        <b>{item.editions}</b>
        <p>{item.description}</p>
        {item.caveat && <em>{item.caveat}</em>}
      </div>
    </label>;
  }

  if (variant === "plain") {
    return <label className="sp-plain">
      {input}
      <h3>{item.name}</h3>
      <p>{item.description}</p>
    </label>;
  }

  return <label className={`sp-card sp-${variant}`}>
    {input}
    <h3>{item.name}</h3>
    <span className="sp-price">{price}</span>
    <p>{item.description}</p>
  </label>;
}

function SponsorForm({ onComplete }: { onComplete: (confirmation: SponsorConfirmation) => void }) {
  const [status, setStatus] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileError, setTurnstileError] = useState("");
  const [packageId, setPackageId] = useState("");
  const [recurrence, setRecurrence] = useState<SponsorshipRecurrence>("one_time");
  const [needsInvoice, setNeedsInvoice] = useState(false);
  const turnstileContainer = useRef<HTMLDivElement>(null);
  const turnstileWidgetId = useRef<string | null>(null);
  // One id per filled-in form. A second click, or a retry after a failed
  // network call, carries the same id and so returns the first enquiry
  // instead of filing another one.
  const submissionId = useRef<string>(createSponsorSubmissionId());
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  const configured = Boolean(functions && siteKey);
  const chosen = getSponsorshipPackage(packageId);
  const asksRecurrence = chosen?.recurrenceApplies === true;

  useEffect(() => {
    if (!siteKey || !turnstileContainer.current) return;
    let timer = 0;
    const renderWidget = () => {
      if (!window.turnstile || !turnstileContainer.current || turnstileWidgetId.current) return;
      turnstileWidgetId.current = window.turnstile.render(turnstileContainer.current, {
        sitekey: siteKey,
        action: "event_sponsor_inquiry",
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
  }, [siteKey]);

  /*
   * A package that is not asked the yearly question is always a one-time
   * commitment. Resetting here means switching from Gold to Title Sponsor
   * cannot leave "every year" selected behind the hidden control; the server
   * normalises it as well, so neither side depends on the other getting it
   * right.
   */
  const choosePackage = (id: string) => {
    setPackageId(id);
    if (!packageTakesRecurrence(id)) setRecurrence("one_time");
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    if (!functions) {
      setStatus("Sponsor inquiries are unavailable in this environment.");
      return;
    }
    if (!siteKey) {
      setStatus("Spam protection is not configured, so this inquiry cannot be submitted yet.");
      return;
    }
    if (!chosen) {
      setStatus("Choose a sponsorship package before submitting.");
      return;
    }
    if (!turnstileToken) {
      setStatus("Complete the spam protection check before submitting.");
      return;
    }

    // No amount is sent. The server reads the package id and sets the figure
    // from the shared package list, so the browser cannot name its own price.
    const input = {
      contactName: String(formData.get("contactName") ?? ""),
      organization: String(formData.get("organization") ?? ""),
      contactEmail: String(formData.get("contactEmail") ?? ""),
      contactPhone: String(formData.get("contactPhone") ?? ""),
      supportMessage: String(formData.get("supportMessage") ?? ""),
      sponsorshipPackage: chosen.id,
      recurrence: asksRecurrence ? recurrence : "one_time",
      needsInvoice,
      billingOrganization: needsInvoice ? String(formData.get("billingOrganization") ?? "") : "",
      billingEmail: needsInvoice ? String(formData.get("billingEmail") ?? "") : "",
      submissionId: submissionId.current,
      turnstileToken,
    };

    setIsSubmitting(true);
    setStatus("Submitting your inquiry…");
    try {
      const submitInquiry = httpsCallable<typeof input, { inquiryId: string }>(functions, "submitSponsorInquiry");
      const response = await submitInquiry(input);
      form.reset();
      setTurnstileToken("");
      if (turnstileWidgetId.current) window.turnstile?.reset(turnstileWidgetId.current);
      // A new id, so a second enquiry from the same visitor is a real one.
      submissionId.current = createSponsorSubmissionId();
      onComplete({
        inquiryId: response.data.inquiryId,
        packageSummary: describeSponsorshipChoice(chosen.id, input.recurrence as SponsorshipRecurrence),
        exclusive: chosen.exclusive,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Your inquiry could not be submitted. Please try again.";
      setStatus(message);
      setTurnstileToken("");
      if (turnstileWidgetId.current) window.turnstile?.reset(turnstileWidgetId.current);
    } finally {
      setIsSubmitting(false);
    }
  }

  return <form className="run-form" onSubmit={handleSubmit}>
    <div className="run-form-heading"><span className="eyebrow">Partner with the run</span><h2>Become a Sponsor</h2><p>Choose a sponsorship package and tell us a little about your organization. Your enquiry will be saved for the Foundation team to follow up; submitting it does not confirm sponsorship, and no payment is taken here.</p></div>

    <fieldset className="sponsor-packages run-form-packages" aria-labelledby="sponsor-packages-heading">
      <h2 id="sponsor-packages-heading">{SPONSORSHIP_COPY.heading}</h2>
      <p className="sp-intro">{SPONSORSHIP_COPY.intro}</p>
      <div className="sp-grid">
        {SPONSORSHIP_PACKAGES.map((item) => <SponsorPackageCard
          key={item.id}
          item={item}
          checked={packageId === item.id}
          onChoose={choosePackage}
        />)}
      </div>
      <p className="sp-note">{SPONSORSHIP_COPY.smallPrint}</p>
    </fieldset>

    {chosen && <p className="run-sponsor-chosen" role="status" aria-live="polite">
      You have chosen <strong>{describeSponsorshipChoice(chosen.id, recurrence)}</strong>. Nothing is paid here — the Foundation will be in touch to confirm it and share payment details.
      {chosen.exclusive && <span className="run-sponsor-exclusive">Only one organization can be Title Sponsor, so this package is subject to confirmation.</span>}
    </p>}

    {asksRecurrence && <fieldset className="run-sponsor-fieldset">
      <legend>How often would you like to give? *</legend>
      <div className="run-sponsor-choices">
        <label className="run-sponsor-choice"><input type="radio" name="recurrence" value="one_time" checked={recurrence === "one_time"} onChange={() => setRecurrence("one_time")} />This year only</label>
        <label className="run-sponsor-choice"><input type="radio" name="recurrence" value="every_year" checked={recurrence === "every_year"} onChange={() => setRecurrence("every_year")} />Every year</label>
      </div>
    </fieldset>}

    <div className="run-form-grid">
      <SponsorField id="sponsor-contact" name="contactName" label="Contact name" autoComplete="name" />
      <SponsorField id="sponsor-organization" name="organization" label="Organization (optional)" required={false} autoComplete="organization" />
      <SponsorField id="sponsor-email" name="contactEmail" label="Email" type="email" autoComplete="email" />
      <SponsorField id="sponsor-phone" name="contactPhone" label="Phone" type="tel" autoComplete="tel" />
      <div className={`${fieldClass} run-field-wide`}>
        <label htmlFor="sponsor-message">{chosen?.id === "in_kind" ? "What would you like to give? *" : "How would you like to support the event? *"}</label>
        <textarea id="sponsor-message" name="supportMessage" rows={5} minLength={10} maxLength={2000} required />
      </div>
    </div>

    <label className="run-consent"><input type="checkbox" name="needsInvoice" checked={needsInvoice} onChange={(event) => setNeedsInvoice(event.target.checked)} />I need an invoice</label>
    {needsInvoice && <div className="run-form-grid">
      <SponsorField id="sponsor-billing-organization" name="billingOrganization" label="Billing organisation name" autoComplete="organization" />
      <SponsorField id="sponsor-billing-email" name="billingEmail" label="Billing email" type="email" autoComplete="email" />
    </div>}

    {siteKey && <div ref={turnstileContainer} />}
    {turnstileError && <p className="run-form-status" role="alert">{turnstileError}</p>}
    {!configured && <p className="run-form-status" role="status">Sponsor inquiry submission is not configured in this environment.</p>}
    <button className="button button-green" type="submit" disabled={isSubmitting || !configured}>{isSubmitting ? "Submitting…" : "Send sponsor inquiry"} <ArrowRight size={17} /></button>
    <p className="run-form-status" role="status" aria-live="polite">{status}</p>
  </form>;
}

/*
 * What a saved registration means for the participant, and what they do next.
 * Shared by the page-level confirmation and by the notice the dialog shows
 * when someone closes it on the payment step, so the two can never drift.
 *
 * Four outcomes, and each says plainly where the entry stands: a verified
 * PayPal payment, a PayPal entry left unpaid, an M-Pesa entry awaiting its
 * Paybill payment, and a free school entry. Only the server marks an entry
 * paid, so "confirmed" here can only follow a capture it verified.
 */
function RegistrationOutcome({ confirmation, onDone, onCreateOrder, onApproveOrder, paymentError, onPaymentError }: {
  confirmation: RegistrationConfirmation;
  onDone: () => void;
  onCreateOrder?: () => Promise<string>;
  onApproveOrder?: (data: { orderID: string }) => Promise<void>;
  paymentError?: string;
  onPaymentError?: (error: unknown) => void;
}) {
  /*
   * An M-Pesa entry is saved but not paid, and the heading says so rather
   * than thanking someone for a payment they still have to make. An unpaid
   * PayPal entry is in the same position, so it says the same thing and
   * offers the button to settle it rather than telling anyone to start over.
   */
  const unpaid = confirmation.paymentStatus !== "verified";
  const awaitingMpesa = unpaid && confirmation.paymentMethod !== "paypal" && confirmation.feeKes > 0;
  const awaitingPayPal = unpaid && confirmation.paymentMethod === "paypal";
  const canPayHere = awaitingPayPal && Boolean(onCreateOrder && onApproveOrder);
  return <>
    <div className="run-confirmation-heading"><CheckCircle2 size={25} aria-hidden="true" /><div><span className="eyebrow">Registration received</span><h2 tabIndex={-1}>{awaitingMpesa || awaitingPayPal ? "Registration received – payment pending" : "Thank you for registering!"}</h2><p>Your {confirmation.category} registration is saved. Reference: <strong>{confirmation.registrationId}</strong></p></div></div>
    {canPayHere && <div className="run-payment-instructions run-pay-now">
      <h3>Pay {formatUsdAmount(confirmation.amount)} by PayPal or card</h3>
      <p className="run-payment-amount">{formatUsdAmount(confirmation.amount)}</p>
      <p className="run-group-body">Charged once, in US dollars. Your place is confirmed as soon as the payment clears.</p>
      {paymentError && <p role="alert" className="run-payment-error">{paymentError}</p>}
      <PayPalCheckoutButton createOrder={onCreateOrder!} onApprove={onApproveOrder!} onError={onPaymentError ?? (() => {})} />
    </div>}
    {confirmation.paymentStatus === "verified" ? <div className="run-payment-instructions">
      <h3>Payment confirmed</h3>
      <p className="run-payment-amount">{formatUsdAmount(confirmation.amount)}</p>
      <p className="run-group-body">Your {confirmation.tier} entry is paid and confirmed. No further payment is needed.</p>
      {confirmation.paymentReceipt && <p className="run-payment-pending">PayPal receipt: <strong>{confirmation.paymentReceipt}</strong>. Keep this with your registration reference.</p>}
    </div> : confirmation.paymentMethod === "paypal" ? <div className="run-payment-instructions">
      {!canPayHere && <>
        <h3>Your {confirmation.tier} entry fee is not yet paid</h3>
        <p className="run-payment-amount">{formatUsdAmount(confirmation.amount)}</p>
        <p className="run-group-body">Your place is saved. To pay by PayPal or card, register again with this reference to hand, or contact the Foundation and quote it.</p>
      </>}
      {confirmation.feeKes > 0 && <>
        <h3>Or pay {formatKes(confirmation.feeKes)} by M-Pesa instead</h3>
        <ol><li>Open M-Pesa and choose <strong>Lipa na M-Pesa</strong>.</li><li>Select <strong>Pay Bill</strong>.</li><li>Business Number: <strong>247247</strong></li><li>Account Number: <strong>208617</strong></li><li>Enter <strong>{formatKes(confirmation.feeKes)}</strong> and complete payment with your PIN.</li></ol>
        <p>Then send the Foundation your registration reference, <strong>{confirmation.registrationId}</strong>, so staff can match the payment. They will update your record to M-Pesa when they confirm it.</p>
      </>}
      <p className="run-payment-pending">Your registration remains pending until payment is confirmed. Keep your registration reference for your records.</p>
    </div> : confirmation.feeKes > 0 ? <div className="run-payment-instructions">
      <h3>Pay your {confirmation.tier} entry fee</h3>
      <p className="run-payment-amount">{formatKes(confirmation.feeKes)}</p>
      <ol><li>Open M-Pesa and choose <strong>Lipa na M-Pesa</strong>.</li><li>Select <strong>Pay Bill</strong>.</li><li>Business Number: <strong>247247</strong></li><li>Account Number: <strong>208617</strong></li><li>Enter <strong>{formatKes(confirmation.feeKes)}</strong> and complete payment with your PIN.</li></ol>
      <p className="run-payment-pending">Your registration remains pending until the Foundation confirms payment. Keep your registration reference for your records.</p>
    </div> : <p className="run-payment-pending run-student-confirmation">Your beneficiary-school entry is free and is pending school eligibility confirmation.</p>}
    <div className="run-group-actions">
      <button type="button" className="run-confirmation-dismiss" onClick={onDone}>Back to event page</button>
    </div>
  </>;
}

export function EventPage({
  requestedDialog = null,
  onDialogRequestHandled,
}: {
  requestedDialog?: EventDialog | null;
  onDialogRequestHandled?: () => void;
}) {
  const [activeDialog, setActiveDialog] = useState<EventDialog | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<Category>("21KM Half Marathon");
  const [selectedTier, setSelectedTier] = useState<PaidRegistrationTier>("Regular");
  const [registrationConfirmation, setRegistrationConfirmation] = useState<RegistrationConfirmation | null>(null);
  const [sponsorConfirmation, setSponsorConfirmation] = useState<SponsorConfirmation | null>(null);
  const [groupConfirmation, setGroupConfirmation] = useState<GroupConfirmation | null>(null);
  const [confirmationPaymentError, setConfirmationPaymentError] = useState("");
  /*
   * The registration the form is currently asking PayPal to pay for, and the
   * unpaid notice shown in its place when someone closes the dialog without
   * paying. A saved registration must never vanish without the participant
   * being told its reference and how to pay it.
   */
  const [pendingPayPalConfirmation, setPendingPayPalConfirmation] = useState<RegistrationConfirmation | null>(null);
  const [unpaidNotice, setUnpaidNotice] = useState<RegistrationConfirmation | null>(null);
  /*
   * The confirmation replaces the page, so there is nothing to scroll past.
   * The window still starts wherever the event page left it, so it is put
   * back to the top and focus moved to the heading for keyboard and screen
   * reader users.
   */
  useEffect(() => {
    if (!registrationConfirmation && !groupConfirmation) return;
    window.scrollTo({ top: 0, behavior: "auto" });
    const frame = window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(".run-confirmation-page h2")
        ?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [registrationConfirmation, groupConfirmation]);

  const backToEvent = () => {
    setRegistrationConfirmation(null);
    setGroupConfirmation(null);
    setConfirmationPaymentError("");
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  /*
   * A failure inside PayPal's own button, before any call of ours is made:
   * the SDK failing to load, or the buyer's window being closed on it. It
   * shows where every other payment error on this screen shows, rather
   * than only in the console, because the registration is saved and the
   * person needs to know they can still pay.
   */
  const handlePaymentSdkError = (error: unknown) => {
    console.error("PayPal checkout error:", error);
    setConfirmationPaymentError(callableMessage(
      error,
      "PayPal could not be reached. Your registration is saved — you can try again, or switch to M-Pesa.",
    ));
  };

  /*
   * Paying from the confirmation view. Someone who closed the dialog, chose
   * "pay later", or had a PayPal attempt fail still has a saved entry and a
   * reference; this is where they settle it, without entering anything
   * again. A capture updates the confirmation in place, so the same view
   * becomes the paid receipt.
   */
  const handleCreateGroupOrder = async (): Promise<string> => {
    if (!functions || !groupConfirmation) throw new Error("PayPal checkout is unavailable right now.");
    setConfirmationPaymentError("");
    const startOrder = httpsCallable<{ groupId: string }, { orderId: string }>(functions, "startRacePayPalOrder");
    const result = await startOrder({ groupId: groupConfirmation.groupId });
    return result.data.orderId;
  };

  const handleApproveGroupOrder = async (data: { orderID: string }) => {
    if (!functions || !groupConfirmation) return;
    setConfirmationPaymentError("");
    try {
      const capture = httpsCallable<
        { groupId: string; orderId: string },
        { paymentStatus: "pending" | "verified"; paymentReceipt?: string; amount?: number }
      >(functions, "captureRacePayPalOrder");
      const result = await capture({ groupId: groupConfirmation.groupId, orderId: data.orderID });
      setGroupConfirmation({
        ...groupConfirmation,
        paymentStatus: result.data.paymentStatus,
        paymentReceipt: result.data.paymentReceipt,
        currency: "USD",
        total: typeof result.data.amount === "number" ? result.data.amount : groupConfirmation.total,
      });
    } catch (cause) {
      setConfirmationPaymentError(callableMessage(cause, "PayPal could not confirm this payment. Please try again."));
    }
  };

  const handleCreateIndividualOrder = async (): Promise<string> => {
    if (!functions || !registrationConfirmation) throw new Error("PayPal checkout is unavailable right now.");
    setConfirmationPaymentError("");
    const startOrder = httpsCallable<{ registrationId: string }, { orderId: string }>(functions, "startRacePayPalOrder");
    const result = await startOrder({ registrationId: registrationConfirmation.registrationId });
    return result.data.orderId;
  };

  const handleApproveIndividualOrder = async (data: { orderID: string }) => {
    if (!functions || !registrationConfirmation) return;
    setConfirmationPaymentError("");
    try {
      const capture = httpsCallable<
        { registrationId: string; orderId: string },
        { paymentStatus: "pending" | "verified"; paymentReceipt?: string; amount?: number }
      >(functions, "captureRacePayPalOrder");
      const result = await capture({ registrationId: registrationConfirmation.registrationId, orderId: data.orderID });
      setRegistrationConfirmation({
        ...registrationConfirmation,
        paymentStatus: result.data.paymentStatus,
        paymentReceipt: result.data.paymentReceipt,
        amount: typeof result.data.amount === "number" ? result.data.amount : registrationConfirmation.amount,
      });
    } catch (cause) {
      setConfirmationPaymentError(callableMessage(cause, "PayPal could not confirm this payment. Please try again."));
    }
  };

  const closeDialog = () => {
    setActiveDialog(null);
    setSponsorConfirmation(null);
    setPendingPayPalConfirmation(null);
    setUnpaidNotice(null);
  };

  const handleRegistrationSuccess = (confirmation: RegistrationConfirmation) => {
    setRegistrationConfirmation(confirmation);
    closeDialog();
  };

  const handleGroupRegistrationSuccess = (confirmation: GroupConfirmation) => {
    setGroupConfirmation(confirmation);
    closeDialog();
  };

  /*
   * Closing the dialog from the PayPal payment step would otherwise abandon a
   * registration that is already saved and still unpaid. The first close shows
   * the participant what that means and how to pay; closing again, from there,
   * closes the dialog and leaves the same notice on the page so the reference
   * stays in front of them.
   */
  const requestCloseDialog = () => {
    if (activeDialog === "registration" && pendingPayPalConfirmation && !unpaidNotice) {
      setUnpaidNotice(pendingPayPalConfirmation);
      return;
    }
    if (unpaidNotice) {
      handleRegistrationSuccess(unpaidNotice);
      return;
    }
    closeDialog();
  };

  const openRegistration = () => {
    setRegistrationConfirmation(null);
    setPendingPayPalConfirmation(null);
    setUnpaidNotice(null);
    setActiveDialog("registration");
  };

  const choosePackage = (tier: PaidRegistrationTier) => {
    setSelectedTier(tier);
    openRegistration();
  };

  const chooseCategory = (category: Category) => {
    setRegistrationConfirmation(null);
    setSelectedCategory(category);
  };

  const openSponsorDialog = () => {
    setSponsorConfirmation(null);
    setActiveDialog("sponsor");
  };

  useEffect(() => {
    if (!requestedDialog) return;
    setActiveDialog(requestedDialog);
    onDialogRequestHandled?.();
  }, [requestedDialog]);

  useEffect(() => {
    if (!activeDialog) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") requestCloseDialog();
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [activeDialog, pendingPayPalConfirmation, unpaidNotice]);

  /*
   * A finished registration replaces the page rather than being appended to
   * it. Leaving the hero in place meant landing on the banner with the
   * reference somewhere below, and no amount of scrolling makes that the
   * first thing someone sees on a small screen. The site header stays; the
   * event page is one button away.
   */
  if (registrationConfirmation || groupConfirmation) {
    return <div className="run-page run-confirmation-page">
      <section className="layout run-registration-confirmation" role="status" aria-live="polite">
        {groupConfirmation ? (
          <GroupRegistrationOutcome
            confirmation={groupConfirmation}
            onDone={backToEvent}
            onCreateOrder={handleCreateGroupOrder}
            onApproveOrder={handleApproveGroupOrder}
            paymentError={confirmationPaymentError}
            onPaymentError={handlePaymentSdkError}
          />
        ) : registrationConfirmation ? (
          <RegistrationOutcome
            confirmation={registrationConfirmation}
            onDone={backToEvent}
            onCreateOrder={handleCreateIndividualOrder}
            onApproveOrder={handleApproveIndividualOrder}
            paymentError={confirmationPaymentError}
            onPaymentError={handlePaymentSdkError}
          />
        ) : null}
      </section>
    </div>;
  }

  return <div className="run-page">
    <section className="run-hero"><div className="layout run-hero-inner"><div className="run-hero-copy"><span className="eyebrow">Move for education</span><h1>Miles for Minds:<br /><em>The Wahome Foundation Run</em></h1><p>Join us to support children’s education through the Thomas D.K. Wahome Scholarship Program.</p><div className="run-hero-details"><span><CalendarDays size={18} /> Saturday, January 9, 2027</span><span><Clock3 size={18} /> 7:00 AM</span><span><MapPin size={18} /> Mugumo Center</span></div><div className="run-hero-actions"><button type="button" className="button button-gold" onClick={openRegistration}>Register <ArrowRight size={17} /></button><button type="button" className="button button-outline" onClick={() => setActiveDialog("sponsor")}>Become a Sponsor <HeartHandshake size={17} /></button></div></div></div></section>
    <section className="run-signup-section">
      <div className="layout">
        <div className="run-purpose">
          <span className="eyebrow">Every mile makes a difference</span>
          <h2>Run for the next generation</h2>
          <p>Whether you’re lacing up for the first time or chasing a personal best, there is a place for you. Every shilling raised supports children’s education through the Thomas D.K. Wahome Scholarship Program.</p>
        </div>
        <div className="run-category-grid" aria-label="Choose a race distance">
          {([
            ["01", "Children's Fun Run", "For participants under 18", "Our youngest runners set the pace. A joyful start to the day, and a first taste of being part of something bigger. Parent or guardian authorization needed."],
            ["02", "5KM Run/Walk", "Open to everyone", "Run, jog or stroll. Bring family, friends and first-timers. No pressure, just good company for a good cause."],
            ["03", "10KM Run", "Open to everyone", "A real challenge for those ready to stretch. Steady, rewarding, and the perfect middle ground."],
            ["04", "21KM Half Marathon", "Open to everyone", "For the dedicated. Go the full distance and know every kilometre carries a child closer to their education."],
          ] as const).map(([number, category, audience, description]) => (
            <button type="button" className={`run-category-card${selectedCategory === category ? " is-selected" : ""}`} key={category} onClick={() => chooseCategory(category)} aria-pressed={selectedCategory === category}>
              <span className="run-category-number">{number}</span>
              <h2>{category}</h2>
              <p className="run-category-audience">{audience}</p>
              <p className="run-category-description">{description}</p>
            </button>
          ))}
        </div>
        <section className="run-packages" aria-labelledby="run-packages-title">
          <h2 id="run-packages-title">Choose Your Race Registration Type</h2>
          <p className="run-packages-intro">Pick any distance, then pick the race registration type that suits you.</p>
          <div className="run-package-grid">
            {([
              ["Regular", tierPriceLine("Regular"), "Entry ticket"],
              ["VIP", tierPriceLine("VIP"), "Includes a medal of participation"],
              ["VVIP", tierPriceLine("VVIP"), "Includes a medal of participation and a T-shirt"],
            ] as const).map(([tier, price, description]) => (
              <article className={`run-package-card${tier === "VIP" ? " run-package-featured" : ""}`} key={tier}>
                <span className="run-package-label">{tier}</span>
                <h3>{price}</h3>
                <p>{description}</p>
                <button type="button" className="run-package-button" onClick={() => choosePackage(tier)} aria-label={`Choose ${tier} registration type for ${selectedCategory}`}>Choose {tier}</button>
              </article>
            ))}
          </div>
          <p className="run-student-note">Students from beneficiary schools participate free through school representative registration.</p>
      <button type="button" className="run-sponsor-link" onClick={openSponsorDialog}>Interested in sponsoring the run? <span>Get in touch <HeartHandshake size={15} /></span></button>
        </section>
      </div>
    </section>    <section className="run-info-band"><div className="layout run-info-grid"><div><span className="eyebrow">Event information</span><h2>Details to follow</h2><p>We’ll share more information when it is confirmed.</p></div><dl><div><dt>Route</dt><dd>To be announced</dd></div><div><dt>Registration deadline</dt><dd>To be announced</dd></div><div><dt>Participant capacity</dt><dd>To be announced</dd></div><div><dt>Event-day guidance</dt><dd>To be announced</dd></div></dl></div></section>
    <section className="run-poster-section"><div className="layout run-poster-grid"><div className="run-poster-info"><span className="eyebrow">Save the date</span><h2>Invite someone to run with you</h2><p>The poster provides an event overview. Use the current registration type details on this page when registering.</p><dl className="run-poster-details"><div><dt>Date</dt><dd>Saturday, January 9, 2027</dd></div><div><dt>Time &amp; venue</dt><dd>7:00 AM · Mugumo Center</dd></div><div><dt>Distances</dt><dd>Children&apos;s Fun Run · 5KM Run/Walk · 10KM Run · 21KM Half Marathon</dd></div><div><dt>Registration types</dt><dd>{PAID_RACE_TIERS.map((tier) => `${tier} ${formatKes(tierKes(tier))} / ${formatUsd(tierUsd(tier) ?? 0)}`).join(" · ")} · Beneficiary school students free</dd></div></dl><p className="run-poster-cause">Every step supports children’s education through the Thomas D.K. Wahome Scholarship Program.</p></div><div className="run-poster-preview"><img src={posterImage} alt="Miles for Minds Run 2027 event poster." /></div></div></section>
    {activeDialog && <div className="run-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) requestCloseDialog(); }}>
      <div className={`run-dialog${activeDialog === "sponsor" ? " run-dialog-sponsor" : ""}`} role="dialog" aria-modal="true" aria-labelledby="run-dialog-title">
        <header className="run-dialog-header support-modal-header"><h2 id="run-dialog-title">{activeDialog === "registration" ? "Participant Registration" : sponsorConfirmation ? "Sponsor inquiry received" : "Become a Sponsor"}</h2><button type="button" className="run-dialog-close support-modal-close" onClick={requestCloseDialog} aria-label="Close dialog"><X size={20} /></button></header>
        <div className={`run-dialog-content${activeDialog === "registration" ? " registration-dialog-content" : ""}`}>
          {activeDialog === "registration" ? (unpaidNotice ? <div className="run-registration-confirmation run-dialog-confirmation" role="status" aria-live="polite"><RegistrationOutcome confirmation={unpaidNotice} onDone={() => handleRegistrationSuccess(unpaidNotice)} /></div> : <><RegistrationForm initialCategory={selectedCategory} initialTier={selectedTier} onRegistered={handleRegistrationSuccess} onGroupRegistered={handleGroupRegistrationSuccess} onPaymentStepChange={setPendingPayPalConfirmation} /><aside className="run-payment-note"><span className="eyebrow">Registration types</span><h2>Choose your registration type</h2><p>Regular: {tierPriceLine("Regular")} — entry ticket.</p><p>VIP: {tierPriceLine("VIP")} — entry ticket, participation medal, and VIP tent access.</p><p>VVIP: {tierPriceLine("VVIP")} — entry ticket, participation medal, T-shirt, and sponsor lounge access.</p><p>Pay the shilling price by M-Pesa Paybill, or the dollar price by PayPal or card. You pay one or the other, never both.</p><p>Students from beneficiary schools register free through a school representative. M-Pesa registrations stay pending until an administrator confirms payment; a PayPal payment confirms the entry straight away; student entries stay pending until eligibility is confirmed.</p></aside></>) : sponsorConfirmation ? <div className="run-sponsor-confirmation" role="status" aria-live="polite"><CheckCircle2 size={42} aria-hidden="true" /><span className="eyebrow">Thank you for reaching out</span><h2>Your sponsor request has been received.</h2><p className="run-sponsor-package">You chose <strong>{sponsorConfirmation.packageSummary}</strong>.</p><p>No payment has been taken. The Wahome Foundation team will be in touch to confirm this package with you and share the payment details.</p>{sponsorConfirmation.exclusive && <p>Title Sponsor is exclusive to one organization, so it stays subject to confirmation until the Foundation writes to you.</p>}<p className="run-sponsor-reference">Inquiry reference: <strong>{sponsorConfirmation.inquiryId}</strong></p><button type="button" className="button button-green" onClick={() => { setActiveDialog(null); setSponsorConfirmation(null); }}>Done</button></div> : <SponsorForm onComplete={setSponsorConfirmation} />}
        </div>
      </div>
    </div>}
  </div>;
}
