import wahomeSlideshow from "@/imports/wahome_foundation_slideshow.mp4";
import image_mentorship_1 from "@/imports/mentorship-1.jpg";
import image_DSC_0332 from "@/imports/DSC_0332.jpg";
import image_DSC_0445 from "@/imports/DSC_0445.jpg";
import image_prize_giving_collage from "@/imports/prize-giving-collage.webp";
import image_Prizegiving_What_we_do from "@/imports/Prizegiving-What-we-do.png";
import image_wells_of_hope from "@/imports/wells_of_hope.jpg";
import image_fundeducation from "@/imports/fundeducation.jpg";
import alexPhoto from "@/imports/Alex.jpg";
import jedidahPhoto from "@/imports/Jedidah.jpg";
import jamesPhoto from "@/imports/James.jpg";
import wachiraWahomePhoto from "@/imports/Jamesw.jpg";
import jamesGachugiPhoto from "@/imports/Jamesg.jpg";
import wilsonKiriungiPhoto from "@/imports/Wilson.jpg";
import newtonPhoto from "@/imports/Newton.jpg";
import samuelPhoto from "@/imports/Samuel.jpg";
import thomasPhoto from "@/imports/thomas.jpg";
import wellsPhoto from "@/imports/wells.jpg";
import mentorshipPhoto from "@/imports/mentorship.jpg";
import dkPhoto from "@/imports/dk1.jpg";
import cynthiaPhoto from "@/imports/cynthia.jpeg";
import ritaGraduationPhoto from "@/imports/Rita1.jpg";
import amandaPhoto from "@/imports/Amanda.jpg";
import georgePhoto from "@/imports/george.jpg";
import issacKagunyaPhoto from "@/imports/Isaac.jpg";
import mainLogo from "@/imports/mainlogo.png";
import marathon1 from "@/imports/marathon1.jpg";
import marathon2 from "@/imports/marathon2.jpg";
import marathon3 from "@/imports/marathon3.jpg";
import marathon4 from "@/imports/marathon4.jpg";
import marathon5 from "@/imports/marathon5.jpg";
import marathon6 from "@/imports/marathon6.jpg";
import { EventPage, type EventDialog } from "./EventPage";

// Corrected Partner Logos Imports (Exact file names)
import logoAutismAllies from "@/imports/autismallies.PNG";
import logoCoffeeBench from "@/imports/Coffeebench.png";
import logoLaikipiaHeights from "@/imports/laikipiaheights.PNG";
import logoLuxo from "@/imports/Luxo.png";
import logoLioness from "@/imports/lioness.png"; // Fixed lowercase l
import logoPrestigeAFC from "@/imports/prestigeafc.PNG";
import logoSneakerama from "@/imports/sneakerama.PNG";
import logoTufahaResort from "@/imports/tufaharesort.PNG";
import logoKenyaRedCross from "@/imports/redcross.png";
import logoChandarana from "@/imports/chandarana.png";

import { useState, useEffect, useRef, useCallback, type FormEvent } from "react";
import { httpsCallable } from "firebase/functions";
import { motion, AnimatePresence } from 'motion/react';
import EventRegistrationsDashboard from "./EventRegistrationsDashboard";
import AdminLoginForm from "./components/AdminLoginForm";
import PayPalCheckoutButton from "./components/PayPalCheckoutButton";
import TurnstileField from "./components/TurnstileField";
import { MPESA_PAYBILL } from "@/lib/mpesa";
import type { User } from "firebase/auth";
import { onAuthStateChanged, auth, signOutAdmin, verifyAdminRole } from "../lib/adminAuth";
import { functions } from "../lib/firebase";
// Utility function to shuffle array
const shuffleArray = <T,>(array: T[]): T[] => {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
};

import {
  Menu,
  X,
  ChevronRight,
  ChevronLeft,
  Heart,
  Users,
  ArrowRight,
  Quote,
  MapPin,
  Phone,
  Mail,
  Facebook,
  Instagram,
  Youtube,
  CheckCircle,
  Loader2,
  FileText,
  PlayCircle,
  ExternalLink,
  Handshake,
  GraduationCap,
  Shirt,
  FileCheck2,
  HeartHandshake,
  School,
  TrendingUp,
} from "lucide-react";

type Page =
  | "home"
  | "about"
  | "scholarship"
  | "wells"
  | "prize"
  | "mentorship"
  | "event";

/** A link may ask for a section of the page it opens, rather than its top. */
type NavOptions = { section?: string };
type NavHandler = (page: Page, options?: NavOptions) => void;

const pagePaths: Record<Page, string> = {
  home: "/",
  about: "/about",
  scholarship: "/thomas-dk-wahome-scholarship",
  wells: "/wells-of-hope",
  prize: "/prize-giving",
  mentorship: "/mentorship",
  event: "/miles-for-minds",
};

const pageSEO: Record<Page, { title: string; description: string }> = {
  home: {
    title: "Wahome Foundation | Change Lives Through Direct Actions",
    description: "The Wahome Foundation supports education, clean water, and mentorship so children and communities can build brighter futures.",
  },
  about: {
    title: "About Wahome Foundation | Our Story and Impact",
    description: "Learn about Wahome Foundation’s work with Kenyan communities through education, clean water, scholarships, and opportunity.",
  },
  scholarship: {
    title: "Thomas D.K. Wahome Scholarship | Wahome Foundation",
    description: "Learn how the Thomas D.K. Wahome Scholarship helps academically gifted students continue their education with tuition and ongoing support.",
  },
  wells: {
    title: "Wells of Hope | Clean Water in Kenya | Wahome Foundation",
    description: "Discover how Wells of Hope brings reliable, community-managed clean water closer to families and schools in rural Kenya.",
  },
  prize: {
    title: "Prize Giving Day | Wahome Foundation",
    description: "Celebrate the students, families, teachers, and schools recognized through Wahome Foundation’s annual Prize Giving Day.",
  },
  mentorship: {
    title: "Professional Mentorship Program | Wahome Foundation",
    description: "The Wahome Foundation Professional Mentorship Program prepares Kenyan professionals for remote careers with U.S. employers through practical training, interview preparation, and placement support.",
  },
  event: {
    title: "Miles for Minds Run 2027 | Wahome Foundation",
    description: "Join Miles for Minds on January 9, 2027 at Mugumo Center. Choose a race distance and support children’s education through the Wahome Foundation.",
  },
};

const legacyPagePaths: Record<string, Page> = {
  "/service/thomas-d-k-wahome-scholarship": "scholarship",
  "/service/prize-giving": "prize",
  "/service/wells-of-hope": "wells",
  "/service/roaming-reads": "home",
  "/donations/thomas-d-k-wahome-scholarship": "scholarship",
  "/donations/prize-giving": "prize",
  "/donations/sponsor-for-trusted-and-pure-water-for-peoples": "wells",
  "/donations/roaming-reads": "home",
  "/donations/boston": "event",
  "/donations/boston-marathon-2": "event",
  "/boston": "event",
  // The page itself is gone; Hosting 301s this path, and this entry keeps a stale
  // cached index.html from dropping the visitor on the home page instead.
  "/the-success-story": "scholarship",
};

const pageFromPathname = (pathname: string): Page => {
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";
  const legacyPage = legacyPagePaths[normalizedPath];
  if (legacyPage) return legacyPage;

  const route = (Object.entries(pagePaths) as [Page, string][]).find(
    ([, path]) => path === normalizedPath
  );
  return route?.[0] ?? "home";
};

/*
 * Scrolling after a navigation.
 *
 * behavior "instant" throughout: redesign.css sets `html { scroll-behavior: smooth }`
 * and the default "auto" defers to it, which would animate a jump the reader should
 * never see, the destination page already being mounted.
 */

/** Gap left between the sticky header and the top of a section scrolled to. */
const SECTION_GAP = 24;

const scrollToTop = () => {
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  window.requestAnimationFrame(() =>
    window.scrollTo({ top: 0, left: 0, behavior: "instant" })
  );
};

/*
 * Scroll a section clear of the header and hold it there while the page settles.
 *
 * One pass is not enough. Anything above the section that gains height after the
 * first measurement — a photo arriving, a font swapping — moves the target out from
 * under the reader. So the offset is recomputed every frame and reapplied until the
 * page stops moving under it. The header is measured rather than assumed, since its
 * height differs between breakpoints.
 *
 * "Stops moving" needs both a settled target and a settled document height, held for
 * several frames and for at least HOLD_MS. Frame-stability alone released after about
 * 60ms, which looked settled only because the images that were about to move the page
 * had not finished decoding yet: landing on a section near the foot of a page pulls
 * lazy images just above it into range, and they then push it down. Four seconds is
 * the limit, after which the position is accepted as it stands.
 *
 * The section is not given a scroll-margin-top as well: redesign.css already sets
 * `scroll-padding-top: 115px` on html, which covers native fragment scrolling, and
 * the two offsets would stack and overshoot.
 *
 * Abandoned the moment the reader scrolls for themselves — correcting a position
 * they have just moved away from would be fighting them. Only real input counts:
 * our own scrollTo raises none of these events. pointerdown is in the list for the
 * scrollbar, which is dragged without touching wheel, key or touch.
 */
const SECTION_HOLD_MS = 900;

const scrollToSection = (id: string) => {
  let stableFrames = 0;
  let previousTop: number | null = null;
  let previousHeight: number | null = null;
  let cancelled = false;
  const startedAt = Date.now();
  const deadline = startedAt + 4000;
  const takeOver = () => { cancelled = true; };
  const handedBack = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
  handedBack.forEach((event) =>
    window.addEventListener(event, takeOver, { once: true, passive: true })
  );
  const release = () =>
    handedBack.forEach((event) => window.removeEventListener(event, takeOver));

  const step = () => {
    if (cancelled) return release();
    const target = document.getElementById(id);
    if (target) {
      const header = document.querySelector(".site-header");
      const headerHeight = header?.getBoundingClientRect().height ?? 0;
      const top = Math.max(
        0,
        target.getBoundingClientRect().top + window.scrollY - headerHeight - SECTION_GAP
      );
      const height = document.documentElement.scrollHeight;
      const steady =
        previousTop !== null &&
        Math.abs(top - previousTop) < 1 &&
        previousHeight !== null &&
        height === previousHeight;
      stableFrames = steady ? stableFrames + 1 : 0;
      previousTop = top;
      previousHeight = height;
      window.scrollTo({ top, left: 0, behavior: "instant" });
      if (stableFrames >= 6 && Date.now() - startedAt >= SECTION_HOLD_MS) return release();
    }
    if (Date.now() > deadline) return release();
    window.requestAnimationFrame(step);
  };
  window.requestAnimationFrame(step);
};

const ADMIN_ROUTE = "/admin/registrations";

// What people actually type or bookmark for the dashboard. A trailing slash
// and capitalisation are normalised away before the lookup, so /Admin/ and
// /admin/Registration land here too. Anything else, /adminx included, is left
// to the public site routing exactly as before.
const ADMIN_PATH_ALIASES = new Set([
  "/admin",
  "/admin/registration",
  ADMIN_ROUTE,
]);

/*
 * Settings has a path of its own, because for some accounts it is the only
 * page of this dashboard they can open. A scholarship officer reaches no list
 * here and is sent to Student Center on sight, so without an address that
 * survives that redirect there would be nowhere for them to change their own
 * name or password. Firebase Hosting already serves it: the catch-all rewrite
 * in firebase.json hands every unmatched path to index.html.
 */
const ADMIN_SETTINGS_ROUTE = "/admin/settings";

const normaliseAdminPathname = (pathname: string): string =>
  pathname.toLowerCase().replace(/\/+$/, "");

const isAdminSettingsPathname = (pathname: string): boolean =>
  normaliseAdminPathname(pathname) === ADMIN_SETTINGS_ROUTE;

const isAdminPathname = (pathname: string): boolean =>
  ADMIN_PATH_ALIASES.has(normaliseAdminPathname(pathname)) ||
  isAdminSettingsPathname(pathname);

// ─── Shared primitives ────────────────────────────────────────────────────────

function SectionTag({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-block text-xs font-semibold tracking-[0.18em] uppercase text-[#2C6E9E] mb-3">
      {children}
    </span>
  );
}

// ─── CAMPAIGN SLIDESHOW ───────────────────────────────────────────────────────

function CampaignSlideshow({
  images,
  aspectClass = "aspect-[3/4]",
}: {
  images: string[];
  aspectClass?: string;
}) {
  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % images.length);
    }, 3500);
    return () => clearInterval(timer);
  }, [images.length]);

  return (
    <div
      className={`relative w-full ${aspectClass} rounded-2xl overflow-hidden bg-[#D7E0E8] shadow-md`}
    >
      {images.map((img, i) => (
        <img
          key={i}
          src={img}
          alt={`Campaign slide ${i + 1}`}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ease-in-out ${
            i === currentIndex ? "opacity-100" : "opacity-0"
          }`}
        />
      ))}
      <div className="absolute bottom-3 right-3 flex gap-1.5 z-10 bg-black/40 backdrop-blur px-2.5 py-1 rounded-full">
        {images.map((_, i) => (
          <div
            key={i}
            className={`h-1.5 rounded-full transition-all ${
              i === currentIndex ? "bg-white w-4" : "bg-white/50 w-1.5"
            }`}
          />
        ))}
      </div>
    </div>
  );
}

// ─── DONATION MODAL ───────────────────────────────────────────────────────────

function DonateModal({
  isOpen,
  onClose,
  initialAmount,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialAmount?: number;
}) {
  const [amount, setAmount] = useState<string>("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [isCapturingDonation, setIsCapturingDonation] = useState(false);
  const [donationReceipt, setDonationReceipt] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const donationAttemptRecordIdRef = useRef<string | null>(null);
  const donationAttemptIdRef = useRef<string | null>(null);
  const donationFormRef = useRef<HTMLFormElement>(null);
  const [method, setMethod] = useState<"paypal" | "mpesa">("paypal");
  const [mpesaAmount, setMpesaAmount] = useState("");
  const [mpesaCode, setMpesaCode] = useState("");
  const [mpesaPhone, setMpesaPhone] = useState("");
  const [mpesaToken, setMpesaToken] = useState("");
  const [mpesaTokenReset, setMpesaTokenReset] = useState(0);
  const [mpesaSubmitting, setMpesaSubmitting] = useState(false);
  const [mpesaError, setMpesaError] = useState("");
  const [mpesaReceivedCode, setMpesaReceivedCode] = useState("");

  useEffect(() => {
    if (isOpen && initialAmount) setAmount(String(initialAmount));
  }, [isOpen, initialAmount]);

  const handleCreateDonationOrder = useCallback(async () => {
    if (!functions) throw new Error("Donations are unavailable because the payment service is not configured.");
    setPaymentError("");
    const startDonation = httpsCallable<
      {amount: number; firstName: string; lastName: string; email: string; attemptId: string},
      {attemptId: string; donationId: string; orderId: string}
    >(functions, "startDonationPayPalOrder");
    donationAttemptIdRef.current ??= crypto.randomUUID();
    const result = await startDonation({amount: Number(amount), firstName, lastName, email, attemptId: donationAttemptIdRef.current});
    donationAttemptRecordIdRef.current = result.data.attemptId || result.data.donationId;
    return result.data.orderId;
  }, [amount, email, firstName, lastName]);

  const handleDonationApproval = useCallback(async ({orderID}: {orderID: string}) => {
    if (!functions || !donationAttemptRecordIdRef.current) throw new Error("We could not match this PayPal payment to the donation attempt.");
    setIsCapturingDonation(true);
    setPaymentError("");
    const captureDonation = httpsCallable<
      {attemptId: string; orderId: string},
      {paymentStatus: "verified"; receipt: string}
    >(functions, "captureDonationPayPalOrder");
    try {
      const result = await captureDonation({attemptId: donationAttemptRecordIdRef.current, orderId: orderID});
      setDonationReceipt(result.data.receipt);
      setSubmitted(true);
    } catch (cause) {
      setPaymentError(cause instanceof Error ? cause.message : "PayPal could not confirm the donation. Please try again.");
      throw cause;
    } finally {
      setIsCapturingDonation(false);
    }
  }, []);

  const handleDonationError = useCallback((cause: unknown) => {
    setPaymentError(cause instanceof Error ? cause.message : "PayPal could not complete the donation. Please try again.");
  }, []);

  // Records a donor-reported M-Pesa payment. It stays pending until staff match the code to the M-Pesa statement.
  const handleMpesaSubmit = async () => {
    setMpesaError("");
    if (!functions) {
      setMpesaError("Donations are unavailable right now. Please try again later.");
      return;
    }
    if (import.meta.env.VITE_TURNSTILE_SITE_KEY && !mpesaToken) {
      setMpesaError("Complete the spam protection check before submitting.");
      return;
    }
    setMpesaSubmitting(true);
    try {
      const recordMpesa = httpsCallable<
        {firstName: string; lastName: string; email: string; phone: string; amountKes: number; code: string; turnstileToken: string},
        {donationId: string; paymentStatus: "pending"}
      >(functions, "recordMpesaDonation");
      const code = mpesaCode.trim().toUpperCase();
      await recordMpesa({firstName, lastName, email, phone: mpesaPhone, amountKes: Number(mpesaAmount), code, turnstileToken: mpesaToken});
      setMpesaReceivedCode(code);
    } catch (cause) {
      // Strip the trailing HTTP status the callable adds, such as " [409]", so donors see only the sentence.
      setMpesaError((cause instanceof Error ? cause.message : "We could not record your M-Pesa payment. Please try again.").replace(/\s*\[\d{3}\]$/, ""));
      setMpesaTokenReset((count) => count + 1);
    } finally {
      setMpesaSubmitting(false);
    }
  };

  const handleDonateFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (method === "mpesa") void handleMpesaSubmit();
  };

  const closeDonationModal = () => {
    donationAttemptIdRef.current = null;
    donationAttemptRecordIdRef.current = null;
    if (mpesaReceivedCode) {
      setMpesaReceivedCode("");
      setMpesaCode("");
      setMpesaAmount("");
      setMpesaError("");
      setFirstName("");
      setLastName("");
      setEmail("");
    }
    if (submitted) {
      setSubmitted(false);
      setDonationReceipt("");
      setAmount("");
      setFirstName("");
      setLastName("");
      setEmail("");
    }
    onClose();
  };

  const currencySymbol = "$";

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-xl bg-white rounded-3xl shadow-2xl overflow-hidden my-8">
        <div className="support-modal-header flex items-center justify-between px-6 py-5 text-white">
          <h2
            className="font-bold text-lg"
            style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
          >
            {submitted ? "Donation confirmed" : mpesaReceivedCode ? "Thank you" : "Support Wahome Foundation"}
          </h2>
          <button
            type="button"
            onClick={closeDonationModal}
            disabled={isCapturingDonation}
            className="support-modal-close flex items-center justify-center transition-colors disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        {submitted ? (
          <div className="donation-confirmation p-10 text-center space-y-4" role="status" aria-live="polite">
            <div className="w-16 h-16 bg-[#F1F4F7] text-[#2C6E9E] rounded-full flex items-center justify-center mx-auto text-2xl font-bold">
              ✓
            </div>
            <h3 className="text-2xl font-bold text-[#1F3A52]">
              Donation confirmed. Thank you!
            </h3>
            <p className="text-[#5B6670] text-sm max-w-md mx-auto">
              Your ${Number(amount || 0).toFixed(2)} donation was processed successfully and helps empower students and communities across Kenya.
            </p>
            {donationReceipt && <p className="text-xs text-[#5B6670]">PayPal receipt: <strong>{donationReceipt}</strong></p>}
            <button
              type="button"
              onClick={closeDonationModal}
              className="mt-4 px-6 py-3 bg-[#2C6E9E] text-white font-semibold rounded-xl hover:bg-[#16324A] transition-colors"
            >
              Close Window
            </button>
          </div>
        ) : isCapturingDonation ? (
          <div className="p-10 text-center space-y-4" role="status" aria-live="polite">
            <Loader2 className="w-10 h-10 mx-auto animate-spin text-[#2C6E9E]" aria-hidden="true" />
            <h3 className="text-xl font-bold text-[#1F3A52]">Confirming your donation</h3>
            <p className="text-sm text-[#5B6670]">Please wait while PayPal confirms your payment.</p>
          </div>
        ) : mpesaReceivedCode ? (
          <div className="donation-confirmation p-10 text-center space-y-4" role="status" aria-live="polite">
            <div className="w-16 h-16 bg-[#F1F4F7] text-[#2C6E9E] rounded-full flex items-center justify-center mx-auto text-2xl font-bold">
              ✓
            </div>
            <h3 className="text-2xl font-bold text-[#1F3A52]">Thank you for giving!</h3>
            <p className="text-[#5B6670] text-sm max-w-md mx-auto">
              We have your M-Pesa confirmation code <strong>{mpesaReceivedCode}</strong>. We will confirm your donation once we match it to our M-Pesa statement.
            </p>
            <button
              type="button"
              onClick={closeDonationModal}
              className="mt-4 px-6 py-3 bg-[#2C6E9E] text-white font-semibold rounded-xl hover:bg-[#16324A] transition-colors"
            >
              Close Window
            </button>
          </div>
        ) : (
          <form ref={donationFormRef} className="p-6 md:p-8 space-y-8 max-h-[80vh] overflow-y-auto" onSubmit={handleDonateFormSubmit}>
            <div role="group" aria-label="Payment method" className="grid grid-cols-2 gap-2 rounded-xl border border-[#2C6E9E] p-1">
              {(["paypal", "mpesa"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={method === option}
                  onClick={() => {
                    setMethod(option);
                    setMpesaError("");
                  }}
                  className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${method === option ? "bg-[#2C6E9E] text-white" : "bg-white text-[#2C6E9E] hover:bg-[#F1F4F7]"}`}
                >
                  {option === "paypal" ? "PayPal or card" : "M-Pesa"}
                </button>
              ))}
            </div>

            {method === "paypal" && <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-lg text-[#1F3A52]">
                  How much would you like to contribute today?
                </h3>
                <span className="rounded-lg bg-[#F1F4F7] px-3 py-1 text-xs font-bold text-[#2C6E9E]">USD</span>
              </div>

              <p className="text-xs text-[#5B6670] mb-4">
                All contributions directly impact our students and help us further our mission.
              </p>

              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-[#5B6670]">
                  {currencySymbol}
                </span>
                <input
                  type="number"
                  required
                  placeholder="Enter amount in USD"
                  min="1"
                  max="10000"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full pl-14 pr-4 py-3.5 rounded-xl border border-[#DDE3E8] text-sm font-semibold focus:outline-none focus:border-[#2C6E9E] text-[#1F3A52]"
                />
              </div>
            </div>}

            <div className="space-y-3">
              <h3 className="font-bold text-base text-[#1F3A52]">Who&apos;s Giving Today?</h3>
              <p className="text-xs text-[#5B6670]">We&apos;ll never share this information with anyone.</p>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1F3A52] mb-1">
                    First name *
                  </label>
                  <input
                    required
                    placeholder="John"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3E8] text-sm focus:outline-none focus:border-[#2C6E9E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1F3A52] mb-1">
                    Last name (Optional)
                  </label>
                  <input
                    placeholder="Doe"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3E8] text-sm focus:outline-none focus:border-[#2C6E9E]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1F3A52] mb-1">
                  Email Address (Optional)
                </label>
                <input
                  type="email"
                  placeholder="john@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3E8] text-sm focus:outline-none focus:border-[#2C6E9E]"
                />
              </div>
            </div>

            {method === "paypal" && <div className="space-y-4">
              <h3 className="font-bold text-base text-[#1F3A52]">Pay securely with PayPal</h3>
              <p className="text-xs text-[#5B6670]">Your donation is charged in US dollars. You can pay with your PayPal account or an available card at checkout.</p>

              <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0] space-y-2 text-sm">
                <div className="flex justify-between text-[#5B6670]">
                  <span>Payment Amount</span>
                  <span className="font-semibold text-[#1F3A52]">
                    {currencySymbol}
                    {amount || "0"}
                  </span>
                </div>
                <div className="flex justify-between text-[#5B6670]">
                  <span>Giving Frequency</span>
                  <span className="font-semibold text-[#1F3A52]">One time</span>
                </div>
                <div className="border-t border-[#E2E8F0] pt-2 flex justify-between font-bold text-[#1F3A52]">
                  <span>Support Total</span>
                  <span className="text-[#2C6E9E]">
                    {currencySymbol}
                    {amount || "0"}
                  </span>
                </div>
              </div>
            </div>}

            {method === "paypal" && paymentError && <p className="text-sm text-red-700" role="alert">{paymentError}</p>}
            {method === "paypal" && <PayPalCheckoutButton
              createOrder={handleCreateDonationOrder}
              onApprove={handleDonationApproval}
              onError={handleDonationError}
              scrollContainerRef={donationFormRef}
            />}

            {method === "mpesa" && <>
              <div className="space-y-3">
                <h3 className="font-bold text-base text-[#1F3A52]">Pay with M-Pesa</h3>
                <ol className="list-decimal pl-5 space-y-1 text-sm text-[#1F3A52]">
                  <li>Open M-Pesa and choose <strong>Lipa na M-Pesa</strong>.</li>
                  <li>Select <strong>Pay Bill</strong>.</li>
                  <li>Business Number: <strong>{MPESA_PAYBILL.businessNumber}</strong></li>
                  <li>Account Number: <strong>{MPESA_PAYBILL.accountNumber}</strong></li>
                  <li>Enter your donation amount below and complete payment with your PIN.</li>
                  <li>Enter the confirmation code from the M-Pesa SMS below, then press <strong>I have paid</strong>.</li>
                </ol>
              </div>

              <div>
                <label htmlFor="mpesa-amount" className="block text-xs font-semibold text-[#1F3A52] mb-1">Amount in KES *</label>
                <input
                  id="mpesa-amount"
                  type="number"
                  required
                  min="10"
                  max="500000"
                  step="1"
                  placeholder="Enter amount in KES"
                  value={mpesaAmount}
                  onChange={(e) => setMpesaAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3E8] text-sm focus:outline-none focus:border-[#2C6E9E]"
                />
              </div>

              <div>
                <label htmlFor="mpesa-phone" className="block text-xs font-semibold text-[#1F3A52] mb-1">Phone number *</label>
                <input
                  id="mpesa-phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  placeholder="e.g. 0712 345 678"
                  value={mpesaPhone}
                  onChange={(e) => setMpesaPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3E8] text-sm focus:outline-none focus:border-[#2C6E9E]"
                />
              </div>

              <div>
                <label htmlFor="mpesa-code" className="block text-xs font-semibold text-[#1F3A52] mb-1">M-Pesa confirmation code *</label>
                <input
                  id="mpesa-code"
                  required
                  maxLength={10}
                  autoComplete="off"
                  placeholder="e.g. QWE123RTY4"
                  value={mpesaCode}
                  onChange={(e) => setMpesaCode(e.target.value.toUpperCase())}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE3E8] text-sm uppercase tracking-wide focus:outline-none focus:border-[#2C6E9E]"
                />
              </div>

              <TurnstileField action="donation_mpesa" resetKey={mpesaTokenReset} onTokenChange={setMpesaToken} />
              {mpesaError && <p className="text-sm text-red-700" role="alert">{mpesaError}</p>}
              <button
                type="submit"
                disabled={mpesaSubmitting}
                className="w-full px-6 py-3 bg-[#2C6E9E] text-white font-semibold rounded-xl hover:bg-[#16324A] transition-colors disabled:opacity-50"
              >
                {mpesaSubmitting ? "Sending…" : "I have paid"}
              </button>
            </>}
          </form>
        )}
      </div>
    </div>
  );
}

// ─── FLOATING SPLIT PILL NAVBAR ────────────────────

interface NavbarProps {
  current: Page;
  onNav: (p: Page) => void;
  onOpenDonate: (amount?: number) => void;
}

const navLinks: { label: string; page: Page }[] = [
  { label: "Home", page: "home" },
  { label: "About Us", page: "about" },
  { label: "Thomas D.K Wahome Scholarship", page: "scholarship" },
  { label: "Wells of Hope", page: "wells" },
  { label: "Prize Giving", page: "prize" },
  { label: "Professional Mentorship Program", page: "mentorship" },
  { label: "Miles for Minds Run", page: "event" },
];

function Navbar({ current, onNav, onOpenDonate }: NavbarProps) {
  const headerRef = useRef<HTMLElement>(null);
  const programmeButtonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [programmesOpen, setProgrammesOpen] = useState(false);
  const [scholarsOpen, setScholarsOpen] = useState(false);
  const [eventsOpen, setEventsOpen] = useState(false);
  // navLinks also drives the mobile list, so anything with its own top-level nav slot
  // (or its own dropdown entry) must be excluded here or it lands under "Our programmes".
  const programmes = navLinks.filter(link => !["home", "about", "scholarship", "prize", "event"].includes(link.page));
  const programmeActive = programmes.some(link => link.page === current);
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (headerRef.current?.querySelector("#programme-menu")) programmeButtonRef.current?.focus();
        setOpen(false); setProgrammesOpen(false); setScholarsOpen(false); setEventsOpen(false);
      }
    };
    const closeOutside = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) { setOpen(false); setProgrammesOpen(false); setScholarsOpen(false); setEventsOpen(false); }
    };
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("pointerdown", closeOutside);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("pointerdown", closeOutside);
    };
  }, []);
  // No scroll here: onNav is the app's navigate(), which now takes every link to the
  // top of the new page. This copy also passed behavior "auto", which the stylesheet
  // turned into a smooth animation.
  const go = (page: Page) => {
    onNav(page);
    setOpen(false); setProgrammesOpen(false); setScholarsOpen(false); setEventsOpen(false);
  };
  return (
    <header ref={headerRef} className="site-header">
      <div className="header-inner">
        <button className="brand" onClick={() => go("home")} aria-label="Wahome Foundation home"><img src={mainLogo} alt="Wahome Foundation" /></button>
        <nav className="desktop-nav" aria-label="Main navigation">
          <button onClick={() => go("home")} aria-current={current === "home" ? "page" : undefined}>Home</button>
          <button onClick={() => go("about")} aria-current={current === "about" ? "page" : undefined}>Who we are</button>
          <div className="programme-nav" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setProgrammesOpen(false); }}>
            <button ref={programmeButtonRef} aria-expanded={programmesOpen} data-active={programmeActive} aria-controls="programme-menu" onClick={() => { setProgrammesOpen(!programmesOpen); setScholarsOpen(false); setEventsOpen(false); }}>Our programmes <ChevronRight size={13} className={programmesOpen ? "chevron-open" : "chevron-down"} /></button>
            {programmesOpen && <div id="programme-menu" className="programme-dropdown">{programmes.map(link => <button key={link.page} onClick={() => go(link.page)} aria-current={current === link.page ? "page" : undefined}>{link.label}<ArrowRight size={15} /></button>)}</div>}
          </div>
          <div className="programme-nav" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setScholarsOpen(false); }}>
            <button aria-expanded={scholarsOpen} data-active={current === "scholarship"} aria-controls="scholarship-menu" onClick={() => { setScholarsOpen(!scholarsOpen); setProgrammesOpen(false); setEventsOpen(false); }}>Scholarships <ChevronRight size={13} className={scholarsOpen ? "chevron-open" : "chevron-down"} /></button>
            {scholarsOpen && <div id="scholarship-menu" className="programme-dropdown"><button onClick={() => go("scholarship")} aria-current={current === "scholarship" ? "page" : undefined}>Thomas D.K Wahome Scholarship <ArrowRight size={15} /></button></div>}
          </div>
          <div className="programme-nav" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setEventsOpen(false); }}>
            <button aria-expanded={eventsOpen} data-active={current === "prize" || current === "event"} aria-controls="events-menu" onClick={() => { setEventsOpen(!eventsOpen); setProgrammesOpen(false); setScholarsOpen(false); }}>Community & events <ChevronRight size={13} className={eventsOpen ? "chevron-open" : "chevron-down"} /></button>
            {eventsOpen && <div id="events-menu" className="programme-dropdown"><button onClick={() => go("event")} aria-current={current === "event" ? "page" : undefined}>Miles for Minds <ArrowRight size={15} /></button><button onClick={() => go("prize")} aria-current={current === "prize" ? "page" : undefined}>Prizegiving 2027 <ArrowRight size={15} /></button></div>}
          </div>
        </nav>
        <div className="header-actions">
          <button className="button button-dark header-donate" onClick={() => { setOpen(false); setProgrammesOpen(false); onOpenDonate(); }}>Make a change <Heart size={15} /></button>
          <button className="menu-toggle" aria-label={open ? "Close navigation" : "Open navigation"} aria-expanded={open} aria-controls="mobile-navigation" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
        </div>
      </div>
      {open && <nav id="mobile-navigation" className="mobile-nav" aria-label="Mobile navigation">{navLinks.map(link => <button key={link.page} onClick={() => go(link.page)} aria-current={current === link.page ? "page" : undefined}>{link.label}<ArrowRight size={16} /></button>)}</nav>}
    </header>
  );
}

// ─── PAGE HERO COMPONENT ──────────────────────────────────────────────────────

function PageHero({
  title,
  subtitle,
  breadcrumb,
}: {
  title?: string;
  subtitle?: string;
  breadcrumb?: string;
}) {
  // Returning null strips the sub-banner section across all pages
  return null;
}

// ─── FOOTER ─────────────────────────────────────────────────

function Footer({ onNav, onOpenDonate }: { onNav: (p: Page) => void; onOpenDonate: (amount?: number) => void }) {
  return <footer className="site-footer">
    <div className="layout footer-grid">
      <div className="footer-intro">
        <div className="footer-brand-row">
          <button className="footer-brand" onClick={() => onNav("home")} aria-label="Wahome Foundation home"><img src={mainLogo} alt="Wahome Foundation" /></button>
          <div className="footer-social">
            <a href="https://web.facebook.com/p/The-Wahome-Foundation-61551130312703/?_rdc=1&_rdr#" aria-label="Wahome Foundation on Facebook" target="_blank" rel="noreferrer"><Facebook size={16} /></a>
            <a href="https://www.instagram.com/wahomefoundation/" aria-label="Wahome Foundation on Instagram" target="_blank" rel="noreferrer"><Instagram size={16} /></a>
            <a href="https://www.youtube.com/@WahomeFoundation" aria-label="Wahome Foundation on YouTube" target="_blank" rel="noreferrer"><Youtube size={16} /></a>
          </div>
        </div>
        <a className="footer-email" href="mailto:info@wahomefoundation.com"><Mail size={14} /> info@wahomefoundation.com</a>
        <button className="footer-support" onClick={() => onOpenDonate()}>Support our work <ArrowRight size={17} /></button>
      </div>
      <div className="footer-offices-group">
        <div className="footer-office"><h3>Kenya</h3><address><MapPin size={14} /> Laikipia Heights-Haile Salasie Road<br />Nanyuki</address></div>
        <div className="footer-office"><h3>United States</h3><address><MapPin size={14} /> 560 Boston Turnpike<br />Shrewsbury, Massachusetts</address></div>
      </div>
    </div>
    <div className="layout footer-bottom"><span>© {new Date().getFullYear()} Wahome Foundation</span></div>
  </footer>;
}

// ─── PORTFOLIO CAROUSEL ───────────────────────────────────────────────────────

const portfolioItems = [
  {
    id: "01",
    tag: "OUR PORTFOLIOS",
    title: "Thomas D.K. Wahome Scholarship",
    category: "EDUCATION & TUITION",
    description:
      "Providing full tuition, learning materials, and exam fee coverage for exceptional students who dare to dream across Kenya.",
    image: thomasPhoto,
    page: "scholarship" as Page,
    btnText: "EXPLORE SCHOLARSHIP",
  },
  {
    id: "02",
    tag: "OUR PORTFOLIOS",
    title: "Wells of Hope Water Project",
    category: "CLEAN WATER & SANITATION",
    description:
      "Clean, reliable water access transforming community health, sanitation, and regional economic stability in dryland areas.",
    image: wellsPhoto,
    page: "wells" as Page,
    btnText: "EXPLORE WATER PROGRAMME",
  },
  {
    id: "03",
    tag: "OUR PORTFOLIOS",
    title: "Professional Mentorship Program",
    category: "REMOTE CAREERS & GUIDANCE",
    description:
      "Connecting promising students with professionals across Kenya and the diaspora for career guidance and global remote job placement.",
    image: mentorshipPhoto,
    page: "mentorship" as Page,
    btnText: "DISCOVER THE PROGRAM",
  },
];

function PortfolioCarousel({ onNav }: { onNav: (p: Page) => void }) {
  const [active, setActive] = useState(0);
  const isHovered = useRef(false);

  const prevSlide = () => {
    setActive((curr: number) => (curr === 0 ? portfolioItems.length - 1 : curr - 1));
  };

  const nextSlide = () => {
    setActive((curr: number) => (curr === portfolioItems.length - 1 ? 0 : curr + 1));
  };

  useEffect(() => {
    const timer = setInterval(() => {
      if (!isHovered.current) {
        setActive((curr: number) => (curr === portfolioItems.length - 1 ? 0 : curr + 1));
      }
    }, 4500);
    return () => clearInterval(timer);
  }, []);

  const currentItem = portfolioItems[active];

  return (
    <div
      onMouseEnter={() => (isHovered.current = true)}
      onMouseLeave={() => (isHovered.current = false)}
      className="relative max-w-6xl mx-auto py-2 px-4 select-none overflow-hidden"
    >
      <div className="relative h-[280px] sm:h-[320px] flex items-center justify-center perspective-[1000px]">
        <div className="relative w-full max-w-4xl h-full flex items-center justify-center">
          {portfolioItems.map((item, idx) => {
            const total = portfolioItems.length;
            let offset = (idx - active + total) % total;
            if (offset > total / 2) offset -= total;

            const isCenter = offset === 0;
            const translateX = offset * 210;
            const translateZ = Math.abs(offset) * -110;
            const rotateY = offset * -18;
            const scale = isCenter ? 1.05 : 0.82;
            const opacity = isCenter ? 1 : Math.abs(offset) === 1 ? 0.65 : 0.25;

            return (
              <div
                key={item.id}
                onClick={() => setActive(idx)}
                style={{
                  transform: `translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                  opacity,
                  zIndex: isCenter ? 30 : 20 - Math.abs(offset),
                }}
                className={`absolute w-52 sm:w-64 h-64 sm:h-72 rounded-2xl overflow-hidden cursor-pointer transition-all duration-700 ease-out shadow-xl border-2 ${
                  isCenter
                    ? "border-[#2C6E9E] ring-4 ring-[#2C6E9E]/20 shadow-[#2C6E9E]/20"
                    : "border-white/80 grayscale"
                }`}
              >
                <img
                  src={item.image}
                  alt={item.title}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent p-4 flex flex-col justify-end text-white">
                  <span className="text-xs font-extrabold tracking-widest text-[#B9C9D6] uppercase mb-0.5">
                    {item.category}
                  </span>
                  <h4 className="font-serif text-xs sm:text-sm font-bold line-clamp-2">
                    {item.title}
                  </h4>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-2 text-center max-w-xl mx-auto space-y-2">
        <div className="text-xs font-serif font-bold tracking-widest text-[#5B6670]">
          {currentItem.id} <span className="opacity-40">/ 0{portfolioItems.length}</span>
        </div>

        <h3
          className="font-serif text-xl sm:text-2xl font-bold text-[#1F3A52] leading-tight"
          style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
        >
          {currentItem.title}
        </h3>
        <p className="text-xs text-[#5B6670] leading-relaxed max-w-md mx-auto line-clamp-2">
          {currentItem.description}
        </p>

        <div className="pt-2 flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={prevSlide}
            aria-label="Previous card"
            className="w-9 h-9 rounded-full bg-white border border-[#DDE3E8] text-[#1F3A52] flex items-center justify-center hover:border-[#2C6E9E] hover:text-[#2C6E9E] transition-all shadow-sm active:scale-95"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onNav(currentItem.page)}
            className="px-6 py-2.5 rounded-full bg-[#16324A] hover:bg-[#1A3A52] text-white font-bold text-xs tracking-wider uppercase transition-all shadow-md hover:scale-105"
          >
            {currentItem.btnText}
          </button>

          <button
            type="button"
            onClick={nextSlide}
            aria-label="Next card"
            className="w-9 h-9 rounded-full bg-white border border-[#DDE3E8] text-[#1F3A52] flex items-center justify-center hover:border-[#2C6E9E] hover:text-[#2C6E9E] transition-all shadow-sm active:scale-95"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── PAST CAMPAIGN SHOWCASE DATA ─────────────────────────────────────────────

function PastCampaignsShowcase({ onNav }: { onNav: (p: Page) => void }) {
  return (
    <div className="relative max-w-6xl mx-auto px-2 select-none">
      <div className="grid lg:grid-cols-2 gap-4 items-stretch">
        <div className="bg-[#F1F4F7]/50 rounded-2xl p-3 border border-[#DDE3E8] shadow-sm grid grid-cols-12 gap-3 items-center hover:border-[#2C6E9E]/40 transition-all">
          <div className="col-span-5 relative aspect-[3/4] w-full rounded-xl overflow-hidden bg-[#D7E0E8] shadow-sm">
            <CampaignSlideshow
              images={[
                marathon1,
                marathon2,
                marathon3,
                marathon4,
                marathon5,
                marathon6,
              ]}
              aspectClass="aspect-[3/4]"
            />
          </div>

          <div className="col-span-7 flex flex-col justify-between h-full py-1 text-left">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-extrabold tracking-widest text-[#2C6E9E] uppercase truncate">
                  BOSTON RUN
                </span>
                <span className="text-xs font-serif font-bold text-[#5B6670]">
                  01/02
                </span>
              </div>

              <h3
                className="font-serif text-base font-bold text-[#1F3A52] leading-tight mb-0.5"
                style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
              >
                Boston Marathon
              </h3>
              <p className="text-xs font-semibold text-[#2C6E9E] mb-1.5">
                26.2 Miles for Kenya
              </p>

              <p className="text-xs text-[#5B6670] leading-snug line-clamp-3">
                Founding Trustee Wilson Wahome ran the Boston Marathon to raise tuition funds and expand clean water access across regional schools.
              </p>
            </div>

            <div className="pt-2 border-t border-[#DDE3E8]/80 mt-2">
              <button
                type="button"
                onClick={() => onNav("scholarship")}
                className="inline-flex items-center gap-1.5 text-[#2C6E9E] font-bold text-xs uppercase tracking-wider hover:gap-2 transition-all"
              >
                Read Full Story <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div className="bg-[#F1F4F7]/50 rounded-2xl p-3 border border-[#DDE3E8] shadow-sm grid grid-cols-12 gap-3 items-center hover:border-[#2C6E9E]/40 transition-all">
          <div className="col-span-5 relative aspect-[3/4] w-full rounded-xl overflow-hidden bg-[#D7E0E8] shadow-sm">
            <CampaignSlideshow
              images={[
                "https://images.unsplash.com/photo-1644174547761-de211415598e?w=800&h=1000&fit=crop&auto=format",
                "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=800&h=1000&fit=crop&auto=format",
                "https://images.unsplash.com/photo-1511578314322-379afb476865?w=800&h=1000&fit=crop&auto=format",
              ]}
              aspectClass="aspect-[3/4]"
            />
          </div>

          <div className="col-span-7 flex flex-col justify-between h-full py-1 text-left">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-extrabold tracking-widest text-[#2C6E9E] uppercase truncate">
                  THANK YOU DINNER
                </span>
                <span className="text-xs font-serif font-bold text-[#5B6670]">
                  02/02
                </span>
              </div>

              <h3
                className="font-serif text-base font-bold text-[#1F3A52] leading-tight mb-0.5"
                style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
              >
                Thank You Dinner
              </h3>
              <p className="text-xs font-semibold text-[#2C6E9E] mb-1.5">
                Celebrating Donor Impact
              </p>

              <p className="text-xs text-[#5B6670] leading-snug line-clamp-3">
                An evening in Boston honoring U.S. partners and donors, celebrating milestones in scholarship distributions, mentorship, and new water wells.
              </p>
            </div>

            <div className="pt-2 border-t border-[#DDE3E8]/80 mt-2">
              <button
                type="button"
                onClick={() => onNav("about")}
                className="inline-flex items-center gap-1.5 text-[#2C6E9E] font-bold text-xs uppercase tracking-wider hover:gap-2 transition-all"
              >
                Read Full Story <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── VIBRANT PRIZE GIVING EVENT BANNER ───────────────────────────────────────

function PrizeGivingBanner({
  onNav,
  onOpenDonate,
}: {
  onNav: (p: Page) => void;
  onOpenDonate: (amount?: number) => void;
}) {
  return (
    <section className="py-16 px-6 bg-[#F1F4F7]">
      <div className="max-w-6xl mx-auto">
        <div className="relative rounded-3xl overflow-hidden bg-[#1F3A52] text-white p-6 sm:p-10 border border-[#1E3F58] shadow-2xl">
          <div className="absolute -top-24 -right-24 w-96 h-96 bg-[#16324A]/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-[#2C6E9E]/20 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 grid lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 relative group rounded-2xl overflow-hidden shadow-xl aspect-[4/3] bg-[#162B38]">
              <img
                src={image_DSC_0332}
                alt="Prize Giving Day Celebrations"
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#1F3A52]/90 via-transparent to-black/20" />
              
              <div className="absolute top-4 left-4 bg-[#16324A] text-white text-xs font-extrabold uppercase tracking-widest px-3 py-1.5 rounded-full shadow-lg border border-white/20">
                Annual Flagship Event
              </div>

              <div className="absolute bottom-4 left-4 right-4">
                <p className="text-xs text-white/90 font-medium italic drop-shadow">
                  “Honoring academic effort & inspiring future leaders across Kenya.”
                </p>
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-between text-left space-y-6">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="w-2 h-2 rounded-full bg-[#B9C9D6] animate-pulse" />
                  <span className="text-xs font-extrabold tracking-widest text-[#B9C9D6] uppercase">
                    SAVE THE DATE · 2027
                  </span>
                </div>

                <h2
                  className="font-serif text-3xl sm:text-4xl font-bold text-white leading-tight mb-3"
                  style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
                >
                  Prize Giving Day 2027
                </h2>

                <p className="text-xs sm:text-sm text-[#C3CBD1] leading-relaxed">
                  Every year, Wahome Foundation convenes hundreds of students, parents, and community leaders to honor academic excellence and reward top performers across regional partner schools.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="bg-white/5 border border-white/10 backdrop-blur-md rounded-xl p-3.5 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[#2C6E9E]/20 flex items-center justify-center shrink-0 text-[#B9C9D6] text-sm">
                    📅
                  </div>
                  <div>
                    <span className="block text-xs font-bold text-[#C3CBD1] uppercase tracking-wider">
                      Date & Time
                    </span>
                    <span className="text-xs font-semibold text-white">
                      Sat, 9 Jan 2027 · 10:00 AM
                    </span>
                  </div>
                </div>

                <div className="bg-white/5 border border-white/10 backdrop-blur-md rounded-xl p-3.5 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[#2C6E9E]/20 flex items-center justify-center shrink-0 text-[#B9C9D6] text-sm">
                    📍
                  </div>
                  <div>
                    <span className="block text-xs font-bold text-[#C3CBD1] uppercase tracking-wider">
                      Venue
                    </span>
                    <span className="text-xs font-semibold text-white line-clamp-1">
                      Mugumo Comprehensive, Nanyuki
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNav("prize")}
                  className="px-6 py-3 rounded-full bg-[#16324A] hover:bg-[#1A3A52] text-white font-bold text-xs uppercase tracking-wider transition-all shadow-lg hover:scale-105"
                >
                  Learn More About Ceremony
                </button>

                <button
                  type="button"
                  onClick={() => onOpenDonate()}
                  className="px-6 py-3 rounded-full bg-white/10 hover:bg-white/20 text-white font-bold text-xs uppercase tracking-wider backdrop-blur border border-white/20 transition-all"
                >
                  Partner With Us
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}




// ─── MEDIA ITEM DATA & CARD ───────────────────────────────────────────────────

type MediaItem = {
  type: "article" | "video" | "link";
  title: string;
  excerpt: string;
  image: string;
  url?: string;
  videoEmbedUrl?: string;
};

const blogNewsItems: MediaItem[] = [
  {
    type: "video",
    title: "Wahome Foundation Supports Primary School Learners in Laikipia County",
    excerpt:
      "KBC Channel 1 news coverage on how our school feeding program is helping primary school learners stay in class in Laikipia County.",
    image: "https://img.youtube.com/vi/8zWCP9I1B6U/hqdefault.jpg",
    videoEmbedUrl: "https://www.youtube.com/embed/8zWCP9I1B6U",
  },
  {
    type: "article",
    title: "Running with Purpose",
    excerpt:
      "Worcester State alumnus Wilson Kiriungi '10 completed the Boston Marathon to champion Kenya and raise scholarship funds through the Wahome Foundation.",
    image:
      "https://webcdn.worcester.edu/magazine/wp-content/uploads/sites/71/2026/06/IMG_0862-scaled.jpg.optimal.jpg",
    url: "https://www.worcester.edu/magazine/2026/06/30/running-with-purpose/",
  },
  {
    type: "article",
    title: "Thank You Dinner",
    excerpt:
      "An evening honoring U.S. partners and donors, celebrating milestones in scholarship distributions, mentorship, and new water wells.",
    image: image_DSC_0445,
  },
];

function MediaCard({
  type,
  title,
  excerpt,
  image,
  url,
  videoEmbedUrl,
}: MediaItem) {
  const [isPlaying, setIsPlaying] = useState(false);

  const typeMeta = {
    article: { label: "Article", icon: FileText },
    video: { label: "Video", icon: PlayCircle },
    link: { label: "Link", icon: ExternalLink },
  }[type];

  const TypeIcon = typeMeta.icon;

  return (
    <div className="bg-white rounded-2xl overflow-hidden shadow-sm border border-[#F1F4F7]">
      <div className="relative aspect-[16/10] bg-[#F1F4F7]">
        {type === "video" && isPlaying ? (
          <iframe
            src={videoEmbedUrl}
            title={title}
            className="w-full h-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <>
            <img src={image} alt={title} className="w-full h-full object-cover" />
            {type === "video" && (
              <button
                onClick={() => setIsPlaying(true)}
                className="absolute inset-0 flex items-center justify-center bg-black/30 hover:bg-black/40 transition-colors"
              >
                <PlayCircle className="w-14 h-14 text-white" />
              </button>
            )}
          </>
        )}
      </div>
      <div className="p-4 text-left">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2C6E9E] mb-1.5">
          <TypeIcon className="w-3.5 h-3.5" />
          {typeMeta.label}
        </div>
        <h3 className="font-semibold text-sm text-[#1F3A52] mb-1.5">{title}</h3>
        <p className="text-xs text-[#5B6670] leading-relaxed mb-3">{excerpt}</p>
        {type !== "video" && url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm font-semibold text-[#2C6E9E] hover:text-[#1F3A52] transition-colors"
          >
            {type === "article" ? "Read More" : "Visit Link"}
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>
    </div>
  );
}

// ─── HERO STORY CTA ──────────────────────────────────────────────────────────

function HeroStoryCTA({ onNav }: { onNav: (page: Page) => void }) {
  return (
    <div className="hero-story-cta">
      <button className="hero-story-link" onClick={() => onNav("about")}>
        Our Story <ArrowRight size={17} />
      </button>
    </div>
  );
}

// ─── HOME PAGE ────────────────────────────────────────────────────────────────

function HomePage({ onNav, onOpenEventDialog, onPartnersClick }: { onNav: NavHandler; onOpenEventDialog: (dialog: EventDialog) => void; onPartnersClick: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      if (preference.matches) videoRef.current?.pause();
      else videoRef.current?.play().catch(() => setPlaying(false));
    };
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  const programmes = [
    { title: "Thomas D.K. Wahome Scholarship", category: "Education", description: "Opening the classroom door for bright students through tuition support, learning materials, and the encouragement to dream bigger.", image: image_fundeducation, page: "scholarship" as Page },
    { title: "Wells of Hope", category: "Clean water", description: "Bringing reliable water closer to home, so communities can build healthier, more resilient futures.", image: image_wells_of_hope, page: "wells" as Page },
    { title: "Professional Mentorship Program", category: "Opportunity", description: "Connecting Kenyan talent with practical skills, professional guidance, and global career opportunities.", image: image_mentorship_1, page: "mentorship" as Page },
  ];
  return (
    <div className="home-page">
      <section className="eden-hero" aria-label="Welcome to Wahome Foundation">
        <video ref={videoRef} muted loop playsInline preload="metadata" poster={image_DSC_0332} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} aria-hidden="true">
          <source src={wahomeSlideshow} type="video/mp4" />
        </video>
        <div className="layout hero-layout hero-layout-split">
          <div className="hero-panel">
            <h1>People, purpose, <em>possibility.</em></h1>
            <p>Education, clean water, and guidance for the next generation. Together with communities in Kenya, we turn opportunity into lasting change.</p>
          </div>
          <HeroStoryCTA onNav={onNav} />
        </div>
        <div className="hero-controls"><span>Our community. Our shared future.</span><button onClick={() => { if (playing) videoRef.current?.pause(); else videoRef.current?.play().catch(() => setPlaying(false)); }} aria-label={playing ? "Pause background video" : "Play background video"}>{playing ? <><span aria-hidden="true">Ⅱ</span> Pause</> : <><PlayCircle size={16} /> Play</>}</button></div>
      </section>

      <section className="partner-section partner-section-under-hero" aria-label="Our partners"><div className="layout"><h2>Our Trusted Partners</h2><div className="partner-logos">{[{name:"Autism Allies",src:logoAutismAllies},{name:"Coffee Bench",src:logoCoffeeBench},{name:"Laikipia Heights",src:logoLaikipiaHeights},{name:"Luxo",src:logoLuxo},{name:"Tufaha Resort",src:logoTufahaResort}].map(partner => <div key={partner.name}><img src={partner.src} alt={partner.name} loading="lazy" /></div>)}</div><button className="text-link" onClick={onPartnersClick}>Meet our community of partners <ArrowRight size={17} /></button></div></section>

      <section className="run-promo-section" aria-labelledby="run-promo-section-title">
        <div className="layout">
          <h2 className="run-promo-section-title" id="run-promo-section-title">Miles for Minds</h2>
          <div className="run-promo" aria-labelledby="run-promo-title">
            <div className="run-promo-photo" role="img" aria-label="Runners taking part in a community run" style={{ backgroundImage: `url(${marathon1})` }} />
            <div className="run-promo-content">
              <span className="eyebrow">Run for a brighter future</span>
              <h2 id="run-promo-title">Miles for Minds: The Wahome Foundation Run</h2>
              <div className="run-promo-facts"><span>Saturday, January 9, 2027</span><span>7:00 AM · Mugumo Center</span></div>
              <p>Every step supports children’s education through the Thomas D.K. Wahome Scholarship Program.</p>
              <div className="run-promo-actions"><button type="button" className="button button-green" onClick={() => onOpenEventDialog("registration")}>Register <ArrowRight size={17} /></button><button type="button" className="button button-run-outline" onClick={() => onOpenEventDialog("sponsor")}>Become a Sponsor <ArrowRight size={17} /></button></div>
            </div>
          </div>
        </div>
      </section>

      <section className="layout programmes-section" id="our-work"><div className="section-heading"><div><span className="eyebrow">How we make a difference</span><h2>Our programmes</h2></div><p>Education, clean water, and mentorship.<br />Connected pathways to a brighter future.</p></div><div className="programme-grid">{programmes.map(programme => <article className="programme-card" key={programme.page}><button className="programme-image" onClick={() => onNav(programme.page)} aria-label={`Explore ${programme.title}`}><img src={programme.image} alt={programme.title} loading="lazy" /></button><div className="programme-body"><span className="eyebrow">{programme.category}</span><h3>{programme.title}</h3><p>{programme.description}</p><button className="text-link" onClick={() => onNav(programme.page)}>Explore programme <ArrowRight size={17} /></button></div></article>)}</div></section>

      <section className="community-feature" style={{backgroundImage:`url(${image_prize_giving_collage})`}}><div className="layout"><div className="feature-panel"><span className="eyebrow">Celebrating the next generation</span><h2>When one child succeeds,<br />a community rises.</h2><p>Our annual Prize Giving Day brings students, families, teachers, and supporters together to celebrate hard work—and all that comes next.</p><button className="button button-outline" onClick={() => onNav("prize")}>Discover prize giving <ArrowRight size={17} /></button></div></div></section>

      <section className="layout approach-section"><div className="approach-heading"><span className="eyebrow">Our approach</span><h2>People at the heart<br />of every possibility.</h2><p>Lasting change grows from local relationships, shared purpose, and support that meets people where they are.</p><button className="button button-green" onClick={() => onNav("about")}>Get to know us <ArrowRight size={17} /></button></div><div className="approach-grid">{[{Icon:Handshake,title:"Community first",text:"Working alongside families, schools, and local leaders to respond to real needs."},{Icon:Heart,title:"Personal support",text:"Seeing the person behind every scholarship, every ambition, and every new beginning."},{Icon:GraduationCap,title:"Long-term commitment",text:"Creating pathways through education, essential resources, and ongoing guidance."},{Icon:TrendingUp,title:"Opportunity in action",text:"Connecting the next generation with the tools and people to move forward."}].map(({Icon,title,text}) => <div key={title}><span className="approach-icon"><Icon size={22} strokeWidth={1.6} /></span><h3>{title}</h3><p>{text}</p></div>)}</div></section>

      <section className="scholar-section"><div className="layout scholar-grid"><img src={jedidahPhoto} alt="Jedidah Watetu, a Wahome Foundation scholar" loading="lazy" /><div className="scholar-quote"><span className="eyebrow">The people behind the impact</span><h2>A chance to learn.<br />A future to imagine.</h2><blockquote>“The Wahome Foundation’s support helped me join high school. I hope to become a doctor in the future.”</blockquote><p className="quote-credit"><strong>Jedidah Watetu</strong><span>Wahome Foundation scholar</span></p><button className="text-link" onClick={() => onNav("scholarship", { section: "scholars" })}>Meet our scholars <ArrowRight size={17} /></button></div></div></section>

      <section className="layout news-section"><div className="section-heading"><div><span className="eyebrow">From our community</span><h2>Stories & updates</h2></div><p>The people, partnerships, and everyday<br />actions that move our mission forward.</p></div><div className="grid md:grid-cols-3 gap-6">{blogNewsItems.map((item,i) => <MediaCard key={i} {...item} />)}</div></section>

    </div>
  );
}

// ─── ABOUT PAGE ───────────

function AboutPage({ onNav }: { onNav: (p: Page) => void }) {
  const partners = [
    { name: "Kenya Red Cross", src: logoKenyaRedCross },
    { name: "Autism Allies", src: logoAutismAllies },
    { name: "Chandarana Foodplus", src: logoChandarana },
    { name: "Coffee Bench", src: logoCoffeeBench },
    { name: "Laikipia Heights", src: logoLaikipiaHeights },
    { name: "Luxo", src: logoLuxo },
    { name: "Lioness", src: logoLioness },
    { name: "Prestige AFC", src: logoPrestigeAFC },
    { name: "Sneakerama", src: logoSneakerama },
    { name: "Tufaha Resort", src: logoTufahaResort },
  ];

  return (
    <div className="about-page pt-28 md:pt-32 min-h-screen bg-white">
      <section className="py-6 sm:py-8 px-6 bg-white">
        <div className="max-w-7xl mx-auto grid lg:grid-cols-2 gap-16 items-center text-left">
          <div>
            <SectionTag>OUR STORY</SectionTag>
            <h1
              className="font-serif text-3xl md:text-4xl font-bold text-[#1F3A52] mb-6"
              style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
            >
              Founded in 2006 with a single promise
            </h1>
            <p className="text-[#5B6670] leading-relaxed mb-4">
              Wahome Foundation was established in Laikipia County to address a clear and urgent need:
              too many brilliant children were being left behind by poverty, lack of water, and absence
              of role models. From the beginning, our approach has been direct and transparent — get
              resources where they matter most.
            </p>
            <p className="text-[#5B6670] leading-relaxed mb-4">
              Over nearly two decades, we have supported students through full scholarships, drilled
              and commissioned community boreholes, and staged annual prize-giving ceremonies that
              celebrate excellence and inspire many more.
            </p>
            <p className="text-[#5B6670] leading-relaxed">
              Every programme traces back to the legacy of Thomas D.K. Wahome — educator, community
              leader, and believer in the transformative power of opportunity.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <img
              src={image_wells_of_hope}
              alt="Community borehole project"
              className="rounded-2xl w-full h-64 object-cover"
            />
            <img
              src={image_fundeducation}
              alt="Students at school"
              className="rounded-2xl w-full h-64 object-cover mt-8"
            />
          </div>
        </div>
      </section>

      <section className="py-20 px-6 bg-[#F1F4F7]">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-12">
            <SectionTag>Our Approach</SectionTag>
            <h2
              className="font-serif text-3xl font-bold text-[#1F3A52]"
              style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
            >
              How we create lasting change
            </h2>
          </div>
          <div className="bg-white rounded-2xl p-10 border border-[#DDE3E8]">
            <p className="text-[#5B6670] leading-relaxed text-center">
              Lasting change starts with a child able to stay in school and a community with clean water to
              come home to. We select only the most deserving, academically bright students for our
              scholarships — carefully assessed so opportunity goes where it can do the most good — while
              Wells of Hope works alongside their families, bringing clean, reliable water closer to homes
              and schools. Education and wellbeing reinforce each other: an educated generation grows up in
              healthier, more resilient communities, and stronger communities are better placed to keep
              their children in school.
            </p>
          </div>
        </div>
      </section>

      <section className="py-20 px-6 bg-[#F1F4F7]">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-12">
            <SectionTag>Our Board of Trustees</SectionTag>
            <h2
              className="font-serif text-3xl font-bold text-[#1F3A52]"
              style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
            >
              The people who guide our mission
            </h2>
          </div>
          <div className="max-w-6xl mx-auto space-y-16">
            {[
              {
                name: "Wilson Kiriungi",
                role: "Chairperson",
                photo: wilsonKiriungiPhoto,
                zoomClass: "scale-[1.2] origin-[center_35%]",
                zoomFromTop: false,
                bio: [
                  "Wilson Kiriungi is the founder and Chairperson of the Wahome Foundation’s Board of Trustees. He has been dedicated to the Foundation since its inception 20 years ago. With his compassion for community wellness, strong networking skills, and ability to bring resources together, he has helped drive the Foundation’s growth and impact.",
                  "Wilson is also a member of the Worcester State University Foundation Board and serves on its Faculty and Staff Research Award Committee. He is the driving force behind brightTARS, an AI-powered practice management platform, and BCBAfinder, a national marketplace that connects families and professionals to ABA services with greater transparency and access.",
                ],
              },
              {
                name: "Wachira Wahome",
                role: "Vice Chairperson",
                photo: wachiraWahomePhoto,
                zoomClass: "scale-100 origin-[center_35%]",
                bio: [
                  "Wachira Wahome is a seasoned finance professional with 26 years of experience in financial management, budgeting, reporting, cash-flow management, and financial controls. As Board Treasurer of Wahome Global Foundation, he provides financial oversight and supports sound governance, transparency, and responsible stewardship of the Foundation’s resources.",
                  "He is committed to ensuring the Foundation’s resources are effectively managed and aligned with its programmes and objectives, guided by integrity, accountability, transparency, teamwork, and financial discipline.",
                ],
              },
              {
                name: "Cynthia Wanjiru Wachira",
                role: "Board Secretary",
                photo: cynthiaPhoto,
                zoomClass: "scale-100 origin-[center_35%]",
                zoomFromTop: false,
                bio: [
                  "Cynthia Wanjiru Wachira serves as the Board Secretary of Wahome Foundation. She holds a Bachelor of Commerce (BCOM) degree in Finance and is a Certified Public Accountant (CPA). With experience in record keeping, organization, and administration, she brings valuable skills in documentation, financial accountability, and governance to support the Foundation’s effective operations.",
                  "In her role, Cynthia helps ensure proper documentation of Board meetings, accurate record management, and effective coordination of the Foundation’s activities. Her financial expertise and attention to detail contribute to transparency, accountability, and responsible stewardship of resources.",
                  "Cynthia is passionate about education and believes every child deserves an opportunity to learn and reach their full potential. She is committed to advancing Wahome Foundation’s mission of supporting children in need through education and creating lasting, positive change in their lives and communities.",
                ],
              },
              {
                name: "James Gachugi Ngatia",
                role: "Education Representative",
                photo: jamesGachugiPhoto,
                zoomClass: "scale-[1.2] origin-top",
                bio: [
                  "James Gachugi Ngatia is an experienced education professional with 35 years of service in the teaching profession and school leadership. He is the Principal of Ndemu Comprehensive School and serves as the Secretary to the School’s Board of Management. Throughout his career, he has demonstrated a strong commitment to quality education, effective school administration, learner development, and the promotion of a supportive learning environment.",
                  "He trained as a professional teacher at Kamwenja Teachers College, where he attained a P1 Certificate. He later advanced his professional qualifications at the Kenya Education Management Institute, obtaining a Diploma in School Management and Financial Management. He has also received training in Guidance and Counselling for Junior School, equipping him with skills to support learners’ academic, social, and personal development.",
                  "As the Education Representative on the Wahome Foundation Board, James brings extensive practical experience in education management, institutional leadership, financial accountability, and student welfare. His knowledge of the education system will help the Foundation identify educational needs, develop impactful programmes, promote access to quality education, and ensure that its initiatives respond to the realities faced by learners, teachers, and schools. His leadership experience, professional expertise, and longstanding dedication to education will be valuable in guiding the Foundation’s educational initiatives, strengthening partnerships with learning institutions, and advancing its mission of creating meaningful and sustainable opportunities for children and young people.",
                ],
              },
              {
                name: "Amanda-Louise Smith",
                role: "Member",
                photo: amandaPhoto,
                zoomClass: "scale-100 origin-[center_35%]",
                bio: [
                  "Amanda-Louise brings 18 years of frontline policing and 4 years of education experience to the Wahome Foundation, where she draws on her leadership, communication, and people-engagement skills to support the Foundation's work within the community. Her journey into conservation began unexpectedly after watching a television documentary about the plight of rhinos and the devastating impact of poaching. The documentary inspired her to leave her career in UK policing and dedicate herself to supporting anti-poaching efforts in South Africa. She subsequently trained and worked alongside anti-poaching teams, developing a strong understanding of the challenges faced by rangers on the frontline.",
                  "Her conservation journey eventually brought her to Kenya, where she now works as a ranger fitness and anti-poaching instructor, using her background as a competitive sprinter, fitness professional, and former police officer to help develop the physical and operational capabilities of wildlife rangers.",
                  "Alongside her work in conservation, Amanda-Louise has also worked in education, supporting autistic young people aged 16–19 as they completed their college education. She balanced this role with her work in Africa, spending periods in the UK during college term time and returning to Africa during the holidays. This experience gave her a deeper understanding of the importance of education and the additional support some young people need to overcome barriers and achieve their potential.",
                  "Amanda-Louise is passionate about people, community, and creating opportunities for those who may otherwise be disadvantaged or overlooked. She believes that strong communities are built through personal responsibility, teamwork, leadership, and meaningful engagement. She brings these values to her role with the Wahome Foundation, supporting its commitment to helping young people access education and creating opportunities for individuals and communities to build a better future and lasting impact.",
                ],
              },
              {
                name: "Isaac Kagunya",
                role: "Member",
                photo: issacKagunyaPhoto,
                zoomClass: "scale-100 origin-[center_35%]",
                bio: [
                  "Isaac Kagunya is a community development professional who knows how to get people moving in the same direction. He has served as a Ward Administrator in Laikipia County, where he worked at the front line of public service, bringing government, community leaders, and residents together to get things done.",
                  "A respected community leader and a gifted mobiliser, Isaac has a rare talent for turning people’s goodwill into action. He understands how villages and wards really work, who needs to be at the table, and how to earn the trust that makes lasting change possible. That grassroots credibility helps the Foundation connect with the communities it serves and keep its programmes rooted in real needs.",
                  "On the Board, Isaac brings a practical, people-first perspective. He believes strong communities are built when everyone is heard and every child has a fair chance to learn, and he is committed to helping the Foundation reach more families, open more doors, and leave a lasting mark on the lives of the children it supports.",
                ],
              },
              {
                name: "George Nganga",
                role: "Member",
                photo: georgePhoto,
                zoomClass: "scale-100 origin-[center_35%]",
                bio: [
                  "George Nganga is an electrical engineer who turns good intentions into systems that actually work. He brings strong project planning experience and has spent years working alongside community-based organizations on rural development and small-scale farming, where ideas only count if they deliver results on the ground.",
                  "George is also a builder. He designs and develops the digital tools and platforms that power the Foundation’s work, including the scholarship management system that helps the Foundation reach and support students more efficiently, with greater transparency and accountability.",
                  "On the Board, George brings a practical, engineer’s mindset: plan carefully, build smart, measure what matters, and keep going until the work delivers for the families the Foundation serves. He believes every child deserves a real opportunity to learn, and he is committed to making sure that opportunity reaches the communities that need it most.",
                ],
              },
            ].map((member) => (
              <article
                key={member.name}
                className="grid md:grid-cols-[280px_minmax(0,1fr)] lg:grid-cols-[360px_minmax(0,1fr)] gap-8 lg:gap-14 items-center text-left"
              >
                <div className="relative mx-auto aspect-[3/4] w-full max-w-sm overflow-hidden rounded-2xl shadow-md md:mx-0 md:max-w-none">
                  {member.photo ? (
                    <img
                      src={member.photo}
                      alt={member.name}
                      className={`h-full w-full object-cover object-center ${member.zoomClass ?? ""}`}
                      loading="lazy"
                    />
                  ) : (
                    <div
                      role="img"
                      aria-label={`${member.name} photo placeholder`}
                      className="flex h-full w-full items-center justify-center bg-[#DDE3E8] font-serif text-6xl font-bold text-[#2C6E9E]"
                    >
                      AS
                    </div>
                  )}
                </div>
                <div>
                  <p className="text-[#2C6E9E] font-semibold text-lg mb-2">
                    {member.role}
                  </p>
                  <h3
                    className="font-bold text-[#1F3A52] font-serif text-3xl sm:text-4xl mb-6"
                    style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
                  >
                    {member.name}
                  </h3>
                  <div className="space-y-5 text-[#30465A] leading-relaxed">
                    {member.bio.map((paragraph) => (
                      <p key={paragraph}>{paragraph}</p>
                    ))}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Powered By Partners Section (Interactive Grayscale Logo Cards) */}
      <section className="py-24 px-6 bg-white border-t border-[#F1F4F7]">
        <div className="max-w-6xl mx-auto text-center">
          <p className="text-xs uppercase font-extrabold tracking-widest text-[#5B6670] mb-14">
            Powered by our partners
          </p>

          <div id="powered-by-partners" className="partner-marquee scroll-mt-28" role="region" aria-label="Foundation partners">
            <div className="partner-marquee-track">
              {[0, 1].map((copy) => (
                <div
                  key={copy}
                  className="partner-marquee-group"
                  role={copy === 0 ? "list" : undefined}
                  aria-hidden={copy === 1 ? "true" : undefined}
                >
                  {partners.map((partner) => (
                    <div key={partner.name} role={copy === 0 ? "listitem" : undefined} className="flex shrink-0 items-center justify-center p-2">
                      <img src={partner.src} alt={copy === 0 ? partner.name : ""} loading="lazy" className="h-15 sm:h-18 w-auto max-w-[210px] object-contain opacity-100" />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

// ─── WELLS OF HOPE PAGE ──────────────────────────────────────────────────────

function WellsPage({
  onNav,
  onOpenDonate,
}: {
  onNav: (p: Page) => void;
  onOpenDonate: (amount?: number) => void;
}) {
  return (
    <div className="pt-28 md:pt-32 min-h-screen bg-white">
      <section className="py-6 sm:py-8 px-6 bg-white">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-[1.1fr_0.9fr] gap-10 xl:gap-14 items-center text-left">
          <div>
            <SectionTag>Why Water</SectionTag>
            <h1
              className="font-serif text-3xl md:text-4xl font-bold text-[#1F3A52] mb-6"
              style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
            >
              Water is the foundation of everything
            </h1>
            {/* Measure capped so lines stay near 65 characters rather than running the full column. */}
            <div className="max-w-[34rem]">
              <p className="text-[#5B6670] leading-relaxed mb-4">
                In rural Kenya, children — particularly girls — spend hours each day walking to collect water.
                Every hour spent on that journey is an hour not spent in class. Clean water close to home
                means girls stay in school, mothers are healthier, and entire communities flourish.
              </p>
              <p className="text-[#5B6670] leading-relaxed">
                Wells of Hope drills and commissions community boreholes, bringing clean water within reach
                of the people who need it. Each well is community-managed with a local oversight committee
                trained by our team to ensure long-term sustainability.
              </p>
            </div>
          </div>
          {/*
            The source file is portrait (780x1040). A landscape frame cropped 44% of its
            height, cutting off her head and feet, so the frame is near-portrait and
            width-capped. Same treatment as the scholarship hero and the board rows.
          */}
          <div className="mx-auto w-full max-w-[20rem] overflow-hidden rounded-2xl shadow-md bg-[#D7E0E8] aspect-[4/5]">
            <img
              src={image_wells_of_hope}
              alt="Clean water well in Kenya"
              className="w-full h-full object-cover object-center"
            />
          </div>
        </div>
      </section>
    </div>
  );
}

// ─── SCHOLARSHIP PAGE ────────────────────────────────────────────────────────

/*
 * RITA WANJIRA — SUCCESS STORY CARD
 *
 * Only three facts about Rita Wanjira have been supplied: her name, that she is a
 * past beneficiary of the Thomas D.K. Wahome Scholarship, and that she graduated as
 * a nurse. Every sentence below is built from those three and nothing else, written
 * in the Foundation's own third-person voice.
 *
 * DO NOT add her school or college, home area, family or financial circumstances,
 * dates, hardships, ambitions or feelings, and do not put words in her mouth. None
 * of that has been supplied, and she is a real, named person.
 *
 * This card replaced the standalone /the-success-story page, which was removed; that
 * path now 301s to this one. Rita2.jpg is still in `src/imports/` but is no longer
 * referenced, so it is not bundled. Her photographs must stay out of
 * `src/imports/gallery/`, which is swept into the Prize Giving slider by the glob
 * further down this file.
 */
// Her name stands on its own; what the scholarship did for her is the line under it.
const RITA_NAME = "Rita Wanjira";
const RITA_STANDFIRST = "From scholarship to graduate nurse";
const RITA_BODY =
  "Rita Wanjira is a past beneficiary of the Thomas D.K. Wahome Scholarship, and today " +
  "she is a qualified nurse. The scholarship removed the cost of her education — the " +
  "qualification she earned is hers for life.";

function ScholarshipPage({
  onNav,
  onOpenDonate,
}: {
  onNav: (p: Page) => void;
  onOpenDonate: (amount?: number) => void;
}) {
  return (
    <div className="scholarship-page min-h-screen bg-white">
      <section className="py-6 sm:py-8 px-6 bg-[#F1F4F7]">
        <div className="max-w-7xl mx-auto grid lg:grid-cols-[1.05fr_0.95fr] gap-8 xl:gap-12 items-start text-left">
          <div>
            <SectionTag>About the Scholarship</SectionTag>
            <h1
              className="text-3xl sm:text-4xl font-extrabold text-[#1F3A52] leading-tight mb-4"
              style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
            >
              Breaking financial barriers to education
            </h1>
            <p className="text-[#5B6670] leading-relaxed text-xs sm:text-sm mb-4">
              The Thomas D.K. Wahome Scholarship is our flagship programme, providing comprehensive financial
              support for academically gifted students from low-income households in Laikipia County and
              beyond.
            </p>
            <p className="text-[#5B6670] leading-relaxed text-xs sm:text-sm mb-6">
              Scholarship recipients receive full tuition cover, school supplies, examination fees, and
              ongoing pastoral support throughout their secondary education — giving them the freedom to
              focus entirely on learning.
            </p>
            <div className="mt-8">
              <p className="mb-3 text-xs font-bold uppercase tracking-[0.16em] text-[#2C6E9E]">
                Scholarship support includes
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[
                  { label: "Full secondary school tuition coverage", Icon: GraduationCap },
                  { label: "School uniforms and study materials", Icon: Shirt },
                  { label: "National examination fee sponsorship", Icon: FileCheck2 },
                  { label: "Pastoral check-ins and mentorship pairing", Icon: HeartHandshake },
                  { label: "University application guidance", Icon: School },
                ].map(({ label, Icon }, index) => (
                  <div
                    key={label}
                    className={`flex min-h-[80px] items-center gap-3 rounded-xl border border-[#DDE8F0] bg-[#F7FAFC] px-3 py-2.5 ${index === 4 ? "sm:col-span-2" : ""}`}
                  >
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#DFEAF1] text-[#1F3A52]" aria-hidden="true">
                      <Icon size={27} strokeWidth={1.7} />
                    </span>
                    <span className="text-xs font-medium leading-snug text-[#334155] sm:text-sm">
                      {label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="min-w-0">
            {/*
              Rita1.jpg is a 1000x1430 portrait, so a square crop at object-position 52%
              frames her from just above the cap to just below her folded arms. The file
              itself is untouched.

              The frame is landscape and the full column width, so that square sits inside
              it with bare frame showing either side. Those flanks are painted to continue
              her backdrop. Sampling Rita1.jpg's own edge pixels shows the backdrop varies on
              both axes: it reads about #012350 down the left edge but #003770 down the right,
              the studio light falling from the right, and each edge brightens toward the
              middle of the frame and falls away top and bottom. A single flat fill, a radial
              gradient, or a purely horizontal ramp all leave a visible seam — the first
              version of this did, a soft vertical line where the flat flank met an edge that
              was still changing down its height.

              So each flank is its own element carrying the measured profile of the edge it
              touches, stop for stop, and meets that edge at its own colour at every height.
              They are flex-1, so they split whatever width the square leaves over and the
              seam stays matched at any frame size; on mobile the square fills the frame and
              they collapse to nothing. The second layer on each carries the vignette on
              outwards, since the backdrop keeps darkening away from her.

              The min-w-0 pair matters: below lg the grid track is sized by its content, and
              the photo is 1000px wide on disk. Left to contribute that as its minimum, it
              dragged the whole column out to 1000px and the page scrolled sideways. They
              let the track win instead, and the square then follows the frame height.

              aspect-[5/4] on a ~585px column gives a ~468px frame. 600px would need a
              750px column, which is wider than the grid gives this side.

              100svh - 22rem is the room the header, section padding and the text below
              leave; on a short 1366x768 window the frame flattens rather than pushing the
              words off-screen. svh, not vh, so a collapsing mobile URL bar cannot either.
              Below lg the frame is square and the photo fills it edge to edge, no flanks.

              lg:mt-1 drops the frame by the half-leading above the eyebrow text opposite,
              so its top edge lines up with ABOUT THE SCHOLARSHIP rather than with the
              invisible top of that line box.
            */}
            <div className="lg:mt-1">
              <div className="flex w-full min-w-0 overflow-hidden rounded-2xl aspect-square lg:aspect-[5/4] lg:max-h-[calc(100svh-22rem)]">
                <div
                  aria-hidden="true"
                  className="flex-1"
                  style={{
                    background:
                      "linear-gradient(to left, rgba(0,0,0,0) 0%, rgba(0,0,0,0.18) 100%)," +
                      "linear-gradient(to bottom, #001D43 0%, #001F46 10%, #01224D 30%, #012350 50%, #002049 70%, #001D45 90%, #001B42 100%)",
                  }}
                />
                <img
                  src={ritaGraduationPhoto}
                  alt="Rita Wanjira in cap and gown at her nursing graduation, wearing a stethoscope"
                  loading="eager"
                  decoding="async"
                  className="aspect-square h-full w-auto object-cover object-[center_52%]"
                />
                <div
                  aria-hidden="true"
                  className="flex-1"
                  style={{
                    background:
                      "linear-gradient(to right, rgba(0,0,0,0) 0%, rgba(0,0,0,0.12) 100%)," +
                      "linear-gradient(to bottom, #013169 0%, #01346D 10%, #003770 30%, #003770 50%, #013066 70%, #012D5E 90%, #012B5A 100%)",
                  }}
                />
              </div>
              <div className="mt-4">
                <SectionTag>Success Story</SectionTag>
                {/*
                  redesign.css sets `.inner-page h2 { font-weight: 400 }`, which outranks
                  Tailwind's font-bold, so the weight is set inline to make it stick.
                */}
                <h2
                  className="text-2xl leading-tight text-[#1F3A52] mb-1"
                  style={{ fontFamily: "'Montserrat', Arial, sans-serif", fontWeight: 700 }}
                >
                  {RITA_NAME}
                </h2>
                {/*
                  A standfirst, not a second heading: it reads as the line under her name
                  rather than as another step in the page outline. Set larger than the body
                  below it, since both are #5B6670 and size is what separates them.
                */}
                <p
                  className="text-lg leading-snug text-[#5B6670] mb-3"
                  style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
                >
                  {RITA_STANDFIRST}
                </p>
                <p className="text-[#5B6670] leading-relaxed text-xs sm:text-sm">{RITA_BODY}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Meet Our Scholars */}
      <section id="scholars" className="py-16 px-6 bg-white">
        <div className="max-w-5xl mx-auto">
          <div className="text-center max-w-xl mx-auto mb-8">
            <SectionTag>Meet Our Scholars</SectionTag>
            <h2
              className="text-3xl sm:text-4xl font-normal text-[#1F3A52] tracking-tight"
              style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
            >
              Scholar Profiles
            </h2>
          </div>

          <div className="mb-8 border-b border-[#DDE3E8]" />
          <div className="space-y-6">
            {[
              {
                name: "Jedidah Watetu",
                label: "FUTURE DOCTOR",
                headline: "Today a student.\nTomorrow a doctor.",
                quote:
                  "The Wahome Foundation’s support helped me join high school. I hope to become a doctor in the future.",
                context:
                  "Jedidah is now in Grade 10 at St Rita Kiaragana Girls. With the Foundation’s support, she has taken her place in high school and is working toward her dream of becoming a doctor.",
                photo: jedidahPhoto,
                objectPosition: "object-[center_15%]",
                headlineSize: "text-[clamp(2.05rem,3.1vw,2.9rem)]",
              },
              {
                name: "Alex Karani",
                label: "FUTURE AGRONOMIST",
                headline: "A chance to learn.\nA future to imagine.",
                quote:
                  "The Foundation helped me join high school and gave me hope of pursuing a career in Agricultural Engineering.",
                context:
                  "Alex is now in Grade 10 at Ontilili Boys. With the Foundation’s support covering for his education, he is working toward his goals, with his sights set on Agricultural Engineering.",
                photo: alexPhoto,
                objectPosition: "object-[center_15%]",
                headlineSize: "text-[clamp(2.15rem,3.4vw,3.15rem)]",
              },
              {
                name: "James Ndungu",
                label: "FUTURE NEUROSURGEON",
                headline: "A sharp mind.\nA steady hand.",
                quote:
                  "The Thomas D.K. Wahome Scholarship helped me join Endarasha Senior School. I hope to become a neurosurgeon.",
                context:
                  "James is in Grade 10 at Endarasha Boys, where the Thomas D.K. Wahome Scholarship opened the door to senior school. He is aiming high, with his sights set on becoming a neurosurgeon.",
                photo: jamesPhoto,
                objectPosition: "object-[center_15%]",
                headlineSize: "text-[clamp(2.2rem,3.2vw,3rem)]",
              },
              {
                name: "Newton Njenga",
                label: "FUTURE ARMY CADET OFFICER",
                headline: "Discipline today.\nLeadership tomorrow.",
                quote:
                  "The Foundation helped me join high school and move closer to my dream of becoming an army cadet officer.",
                context:
                  "Newton is in Grade 10 at Kaheti Boys. The Foundation’s support helped him start high school, bringing him a step closer to a future as an army cadet officer.",
                photo: newtonPhoto,
                objectPosition: "object-[center_15%]",
                headlineSize: "text-[clamp(2rem,3vw,2.75rem)]",
              },
              {
                name: "Samuel Mutero",
                label: "FUTURE BIOLOGIST",
                headline: "Curious about life.\nReady to study it.",
                quote:
                  "I’m grateful to the Wahome Foundation for helping me join high school. Its support gives me the chance to pursue my dream of becoming a biologist.",
                context:
                  "Samuel is in Grade 10 at Naromuru Boys. Grateful for the Foundation’s support, he is using his place in high school to pursue his dream of becoming a biologist.",
                photo: samuelPhoto,
                objectPosition: "object-[center_15%]",
                headlineSize: "text-[clamp(2.1rem,3.2vw,2.95rem)]",
              },
            ].map((s) => (
              <div
                key={s.name}
                className="relative flex min-w-0 flex-col text-left md:flex-row md:items-center md:py-5"
              >
                <div className="relative z-10 mx-auto -mb-8 h-56 w-[72%] max-w-[280px] shrink-0 overflow-hidden rounded-lg bg-[#0B0B0B] md:mx-0 md:mb-0 md:h-[340px] md:w-[34%]">
                  <img
                    src={s.photo}
                    alt={s.name}
                    className={`w-full h-full object-cover ${s.objectPosition}`}
                  />
                </div>
                <div className="relative z-0 flex min-h-[290px] flex-col justify-center bg-[#F1F4F7] px-6 pb-7 pt-14 md:-ml-5 md:min-h-[340px] md:flex-1 md:px-9 md:py-8 md:pl-10 md:pr-8">
                  <span className="mb-3 text-[0.72rem] font-bold tracking-[0.2em] text-[#2C6E9E]">
                    {s.label}
                  </span>
                  <h3
                    className={`${s.headlineSize} whitespace-pre-line font-bold leading-[1.08] tracking-[-0.035em] text-[#1F3A52]`}
                    style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
                  >
                    {s.headline}
                  </h3>
                  <blockquote className="mt-5 font-serif text-[1.2rem] leading-[1.5] text-[#1F3A52] md:text-[1.35rem]">
                    “{s.quote}”
                  </blockquote>
                  <div className="mt-5 border-t border-[#D5DEE5] pt-3">
                    <p className="font-bold text-[#1F3A52]">{s.name}</p>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#536477]">
                      {s.context}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

// ─── PRIZE GIVING PAGE ────────────────────────────────────────────────────────

// 1. Dynamic glob import for Vite
const galleryImageModules = import.meta.glob<{ default: string }>(
  '../imports/gallery/*.{png,jpg,jpeg,webp,PNG,JPG,JPEG}',
  { eager: true }
);

/*
 * Portraits of people — trustees, scholars and protégés — must never appear in the
 * Prize Giving slideshow. Their files live outside `src/imports/gallery/`, and this
 * filter is the second line of defence: the glob above sweeps the whole folder, so a
 * portrait dropped in there by mistake would otherwise be published in the gallery.
 * Add any new person photo to this set.
 */
const peoplePhotos = new Set<string>([
  // Board of Trustees
  wilsonKiriungiPhoto, wachiraWahomePhoto, jamesGachugiPhoto, amandaPhoto, issacKagunyaPhoto,
  thomasPhoto, dkPhoto,
  // Scholars
  alexPhoto, jedidahPhoto, jamesPhoto, newtonPhoto, samuelPhoto,
  // Mentorship protégés
  cynthiaPhoto, georgePhoto,
  // Success story
  ritaGraduationPhoto,
]);

const dynamicImages = Object.values(galleryImageModules)
  .map((mod) => mod.default)
  .filter((src) => !peoplePhotos.has(src));

// 2. Fallback static imports matching files in your src/imports/gallery folder
import img_0011 from "../imports/gallery/DSC_0011.jpg";
import img_0019 from "../imports/gallery/DSC_0019.jpg";
import img_0029 from "../imports/gallery/DSC_0029.jpg";
import img_0030 from "../imports/gallery/DSC_0030.jpg";
import img_0048 from "../imports/gallery/DSC_0048.jpg";
import img_0067 from "../imports/gallery/DSC_0067.jpg";

const fallbackImages = [img_0011, img_0019, img_0029, img_0030, img_0048, img_0067];

// Combine dynamic glob results with fallbacks
const allGalleryImages = dynamicImages.length > 0 ? dynamicImages : fallbackImages;

function SliderSpectra() {
  const [images, setImages] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(true);
  const [selectedImageIndex, setSelectedImageIndex] = useState<number | null>(null);

  useEffect(() => {
    if (allGalleryImages.length > 0) {
      const shuffled = [...allGalleryImages];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      setImages(shuffled);
    }
  }, []);

  // Continuous Auto-Scroll Effect (Paused when hovering or modal open)
  useEffect(() => {
    if (!isAutoPlaying || images.length === 0 || selectedImageIndex !== null) return;
    const timer = setInterval(() => {
      setActive((curr) => (curr === images.length - 1 ? 0 : curr + 1));
    }, 3500);
    return () => clearInterval(timer);
  }, [isAutoPlaying, images.length, selectedImageIndex]);

  // Full-Screen Modal Keyboard Controls (Arrow Keys & Escape)
  useEffect(() => {
    if (selectedImageIndex === null) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        setSelectedImageIndex((prev) => (prev !== null ? (prev + 1) % images.length : 0));
      } else if (e.key === "ArrowLeft") {
        setSelectedImageIndex((prev) =>
          prev !== null ? (prev - 1 + images.length) % images.length : 0
        );
      } else if (e.key === "Escape") {
        setSelectedImageIndex(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedImageIndex, images.length]);

  // Full-Screen Modal Mouse Wheel Scroll Handler
  const handleModalWheel = (e: React.WheelEvent) => {
    if (selectedImageIndex === null) return;
    if (e.deltaY > 0) {
      setSelectedImageIndex((prev) => (prev !== null ? (prev + 1) % images.length : 0));
    } else if (e.deltaY < 0) {
      setSelectedImageIndex((prev) =>
        prev !== null ? (prev - 1 + images.length) % images.length : 0
      );
    }
  };

  if (images.length === 0) return null;

  const prevSlide = () => setActive((curr) => (curr === 0 ? images.length - 1 : curr - 1));
  const nextSlide = () => setActive((curr) => (curr === images.length - 1 ? 0 : curr + 1));

  return (
    <>
      <div 
        className="relative w-full flex flex-col items-center"
        onMouseEnter={() => setIsAutoPlaying(false)}
        onMouseLeave={() => setIsAutoPlaying(true)}
      >
        {/* Compact 3D Coverflow Stage */}
        <div className="relative w-full max-w-5xl h-[300px] sm:h-[340px] flex items-center justify-center perspective-[1000px] overflow-x-clip lg:overflow-x-visible">
          {images.map((src, idx) => {
            let offset = idx - active;

            if (offset < -Math.floor(images.length / 2)) offset += images.length;
            if (offset > Math.floor(images.length / 2)) offset -= images.length;

            if (Math.abs(offset) > 3) return null;

            const isCenter = offset === 0;

            return (
              <div
                key={idx}
                onClick={() => {
                  if (isCenter) {
                    setSelectedImageIndex(idx);
                  } else {
                    setActive(idx);
                  }
                }}
                style={{
                  transform: `translateX(${offset * 140}px) scale(${
                    isCenter ? 1.05 : 0.85 - Math.abs(offset) * 0.08
                  }) rotateY(${offset * -18}deg)`,
                  zIndex: 10 - Math.abs(offset),
                  opacity: Math.abs(offset) > 2 ? 0 : 1 - Math.abs(offset) * 0.25,
                }}
                className={`absolute w-[220px] sm:w-[270px] h-[270px] sm:h-[320px] rounded-2xl overflow-hidden cursor-pointer transition-all duration-500 ease-out shadow-lg border ${
                  isCenter
                    ? "border-[#2C6E9E] shadow-[0_10px_25px_rgba(29,149,184,0.3)] ring-2 ring-[#2C6E9E]/30"
                    : "border-gray-200/50 filter brightness-90 hover:brightness-100"
                }`}
              >
                <img src={src} alt={`Gallery image ${idx + 1}`} className="w-full h-full object-cover" />
              </div>
            );
          })}
        </div>

        {/* Navigation Buttons */}
        <div className="relative z-20 flex items-center gap-4 mt-3">
          <button
            type="button"
            onClick={prevSlide}
            aria-label="Previous image"
            className="w-10 h-10 rounded-full bg-white hover:bg-[#F1F4F7] text-[#1F3A52] border border-[#DDE3E8] shadow-md flex items-center justify-center transition-all hover:scale-105 active:scale-95"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={nextSlide}
            aria-label="Next image"
            className="w-10 h-10 rounded-full bg-white hover:bg-[#F1F4F7] text-[#1F3A52] border border-[#DDE3E8] shadow-md flex items-center justify-center transition-all hover:scale-105 active:scale-95"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Interactive Full-Screen Lightbox Modal */}
      {selectedImageIndex !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex items-center justify-center p-4 select-none"
          onClick={() => setSelectedImageIndex(null)}
          onWheel={handleModalWheel}
        >
          {/* Close Button */}
          <button
            type="button"
            onClick={() => setSelectedImageIndex(null)}
            className="absolute top-6 right-6 z-50 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center border border-white/20 transition-all hover:scale-105"
            aria-label="Close full screen view"
          >
            <X className="w-6 h-6" />
          </button>

          {/* Full Screen Prev Arrow */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedImageIndex((prev) => (prev !== null ? (prev - 1 + images.length) % images.length : 0));
            }}
            className="absolute left-6 z-50 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 text-white border border-white/20 flex items-center justify-center transition-all hover:scale-110 active:scale-95"
            aria-label="Previous photo"
          >
            <ChevronLeft className="w-7 h-7" />
          </button>

          {/* Active Image */}
          <img
            src={images[selectedImageIndex]}
            alt={`Full screen view ${selectedImageIndex + 1}`}
            className="max-w-full max-h-[88vh] object-contain rounded-2xl shadow-2xl transition-all duration-300"
            onClick={(e) => e.stopPropagation()}
          />

          {/* Full Screen Next Arrow */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedImageIndex((prev) => (prev !== null ? (prev + 1) % images.length : 0));
            }}
            className="absolute right-6 z-50 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 text-white border border-white/20 flex items-center justify-center transition-all hover:scale-110 active:scale-95"
            aria-label="Next photo"
          >
            <ChevronRight className="w-7 h-7" />
          </button>

          {/* Helper Instruction Prompt */}
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-white/50 text-xs font-medium tracking-wide bg-black/40 px-4 py-2 rounded-full border border-white/10">
            Scroll mouse wheel or press ← / → to navigate • Esc to close
          </div>
        </div>
      )}
    </>
  );
}

function PrizePage({
  onNav,
  onOpenDonate,
}: {
  onNav: (p: Page) => void;
  onOpenDonate: (amount?: number) => void;
}) {
  return (
    <div className="pt-28 md:pt-32 min-h-screen bg-white">
      <section className="py-6 sm:py-8 px-6 bg-white">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-[1.05fr_0.95fr] gap-10 xl:gap-12 items-center text-left">
          <div>
            <SectionTag>Annual Celebration</SectionTag>
            <h1
              className="font-serif text-3xl md:text-4xl font-bold text-[#1F3A52] mb-6"
              style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
            >
              Excellence deserves to be seen
            </h1>
            {/* Measure capped so lines stay near 65 characters rather than running the full column. */}
            <div className="max-w-[34rem]">
              <p className="text-[#5B6670] leading-relaxed mb-4">
                Every year, Wahome Foundation convenes hundreds of students, parents, teachers, and community
                leaders for our flagship Prize Giving Day, a vibrant ceremony that honours top academic
                performers across our partner schools.
              </p>
              <p className="text-[#5B6670] leading-relaxed">
                More than an award ceremony, it is a community statement: that academic effort is valued,
                that hard work is recognized, and that excellence is possible regardless of a student&apos;s
                background.
              </p>
            </div>
          </div>

          {/* 3:2 is the file's own ratio (3600x2400), so nothing is cropped. */}
          <div className="relative rounded-3xl overflow-hidden shadow-lg bg-[#D7E0E8] aspect-[3/2]">
            <img
              src={image_DSC_0332}
              alt="Prize giving ceremony cheer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#1F3A52]/60 via-transparent to-transparent flex items-end p-6">
              <p className="text-white text-sm font-medium italic">
                “Celebrating the hard work and dedication of our brilliant students each year.”
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="py-20 px-6 bg-[#F1F4F7]">
        <div className="max-w-5xl mx-auto">
          <div className="text-center max-w-xl mx-auto mb-10">
            <h2
              className="font-serif text-3xl md:text-4xl font-bold text-[#1F3A52] mb-4"
              style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
            >
              Our Gallery
            </h2>
            <p className="text-[#5B6670] text-sm leading-relaxed">
              Explore images from our annual Prize Giving ceremonies, highlighting inspiring student
              achievements, proud families, and community celebrations across our regional partner schools.
            </p>
          </div>

          {/* New Spectra Slider Component */}
          <SliderSpectra />
        </div>
      </section>

      <section id="save-the-date" className="py-6 sm:py-8 px-6 bg-white">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-10">
            <SectionTag>Save The Date</SectionTag>
            <h2
              className="font-serif text-3xl md:text-4xl font-bold text-[#1F3A52]"
              style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
            >
              Prize Giving Day 2027
            </h2>
          </div>

          <div className="bg-[#F1F4F7]/50 rounded-3xl p-8 md:p-12 border border-[#DDE3E8] shadow-sm grid md:grid-cols-2 gap-10 items-center text-left">
            <div>
              <h3 className="text-xl font-bold text-[#1F3A52] mb-6">Event Details</h3>
              <div className="space-y-4">
                {[
                  { label: "Date", value: "Saturday, 9 January 2027" },
                  {
                    label: "Venue",
                    value: "Mugumo Comprehensive School Grounds, Nanyuki",
                  },
                  { label: "Time", value: "10:00 AM – 4:00 PM EAT" },
                  {
                    label: "Attendees",
                    value: "Scholars, Guardians, Teachers, Donors & Community members",
                  },
                ].map((d) => (
                  <div key={d.label} className="flex gap-4 border-b border-[#DDE3E8]/60 pb-3">
                    <span className="text-sm font-semibold text-[#2C6E9E] w-28 shrink-0">
                      {d.label}
                    </span>
                    <span className="text-sm text-[#5B6670]">{d.value}</span>
                  </div>
                ))}
              </div>

              <div className="mt-8 flex flex-wrap gap-4">
                <button
                  onClick={() => onOpenDonate()}
                  className="px-6 py-3 rounded-xl bg-[#16324A] text-white font-semibold text-sm hover:bg-[#1A3A52] transition-colors"
                >
                  Become a Partner
                </button>
              </div>
            </div>

            <div className="bg-[#1F3A52] text-white p-8 rounded-2xl space-y-4">
              <Quote className="w-8 h-8 text-[#2C6E9E]" />
              <p className="text-sm text-[#C3CBD1] leading-relaxed">
                “When a child stands on that stage in front of their entire community, something shifts
                inside them. They realize that their dreams are valid and achievable.”
              </p>
              <div className="border-t border-[#1E3F58] pt-3">
                <p className="font-bold text-white text-sm">Wilson Kiriungi</p>
                <p className="text-xs text-[#2C6E9E]">Chairperson, Board of Trustees</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

// ─── MENTORSHIP PAGE ──────────────────────────────────────────────────────────


/*
 * Mentorship hero portraits.
 *
 * TO SWAP IN A SINGLE JOINT PHOTO LATER: import the new file and replace the two
 * entries below with one. The grid collapses to a single full-width frame on its
 * own — no other change is needed anywhere.
 *
 * These photos are above the fold, so <MentorshipHeroPortraits /> loads them
 * eagerly. Do not add loading="lazy" here; it would delay the largest paint.
 */
const MENTORSHIP_HERO_PORTRAITS = [
  {
    photo: cynthiaPhoto,
    caption: "Cynthia Wachira, Business Support Associate",
    alt: "Cynthia Wachira, smiling in a navy blazer, photographed in an office",
  },
  {
    photo: georgePhoto,
    caption: "George Nganga, Remote IT Assistance",
    alt: "George Nganga in a white collared shirt, photographed against a plain grey background",
  },
];

function MentorshipHeroPortraits() {
  const single = MENTORSHIP_HERO_PORTRAITS.length === 1;
  return (
    <ul
      className={`m-0 grid list-none gap-3 p-0 sm:gap-4 ${single ? "grid-cols-1" : "grid-cols-2"}`}
    >
      {MENTORSHIP_HERO_PORTRAITS.map((person) => (
        <li key={person.caption}>
          <figure className="m-0">
            <div className="aspect-[3/4] overflow-hidden rounded-3xl border-t-4 border-[#2C6E9E] bg-[#D7E0E8]">
              <img
                src={person.photo}
                alt={person.alt}
                loading="eager"
                decoding="async"
                className="h-full w-full object-cover object-top"
              />
            </div>
            <figcaption className="mt-2 text-xs leading-snug text-[#5B6670] sm:text-sm">
              {person.caption}
            </figcaption>
          </figure>
        </li>
      ))}
    </ul>
  );
}

function MentorshipPage({
  onNav,
  onOpenDonate,
}: {
  onNav: (p: Page) => void;
  onOpenDonate: (amount?: number) => void;
}) {
  return (
    <div className="pt-28 md:pt-32 min-h-screen bg-white">
      <section className="py-6 sm:py-8 px-6 bg-white">
        <div className="max-w-7xl mx-auto grid lg:grid-cols-2 gap-16 items-center text-left">
          <div>
            <SectionTag>Professional Mentorship Program</SectionTag>
            <h1
              className="font-serif text-3xl md:text-4xl font-bold text-[#1F3A52] mb-5"
              style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
            >
              Kenyan talent, working for the world
            </h1>

            {/*
              DRAFT COPY — awaiting client approval.
              Written only from claims already made elsewhere on this page (readiness
              training, interview preparation, matching with U.S.-based employers, no
              relocation). No new facts and no figures have been introduced.
              Replace wholesale with the Foundation's own wording when supplied.
            */}
            <p className="text-lg text-[#30465A] leading-relaxed mb-6">
              The Professional Mentorship Program prepares skilled Kenyan professionals for remote
              work with employers in the United States — pairing practical readiness training and
              interview preparation with direct introductions to companies hiring remotely.
            </p>

            <p className="text-[#5B6670] leading-relaxed mb-4">
              The program connects skilled Kenyan professionals with employers in the United States,
              opening the door to meaningful remote work without requiring anyone to leave home.
            </p>
            <p className="text-[#5B6670] leading-relaxed mb-6">
              Participants receive interview preparation and remote-work readiness support, then are
              matched with U.S.-based companies — for many, their first international employer.
            </p>
            <div className="grid grid-cols-2 gap-4">
              {[
                {
                  icon: Users,
                  label: "Skills Readiness",
                  desc: "Interview prep and remote-work training to get participants job-ready.",
                },
                {
                  icon: MapPin,
                  label: "Remote Placement",
                  desc: "Matched with U.S. companies for fully remote roles — no relocation needed.",
                },
              ].map((m) => (
                <div key={m.label} className="bg-[#F1F4F7] rounded-xl p-5 border border-[#DDE3E8]">
                  <m.icon className="w-6 h-6 text-[#2C6E9E] mb-2" />
                  <p className="font-bold text-[#1F3A52] text-sm mb-1">{m.label}</p>
                  <p className="text-xs text-[#5B6670]">{m.desc}</p>
                </div>
              ))}
            </div>
          </div>
          <MentorshipHeroPortraits />
        </div>
      </section>

      <section className="py-20 px-6 bg-[#F1F4F7]">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-16">
            <SectionTag>Our Protégé</SectionTag>
            <h2
              className="font-serif text-3xl font-bold text-[#1F3A52]"
              style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
            >
              Kenyan professionals, working remotely
            </h2>
          </div>

          <div className="max-w-6xl mx-auto space-y-16">
            {[
              {
                name: "Cynthia Wachira",
                role: "Remote Business Support Associate",
                quote:
                  "I am a Business Support Associate working remotely from Kenya for a U.S.-based company, an opportunity made possible through the Wahome Foundation. As a fresh graduate with a Bachelor of Commerce degree in Finance and a CPA qualification, I received valuable mentorship and professional training from the Foundation, which equipped me with the practical skills and confidence to thrive in the workplace. Today, I am proud to be building my career and gaining international work experience without leaving Kenya. I am truly grateful to the Wahome Foundation for believing in my potential, opening doors, and helping turn my dreams into reality. Viva Wahome Foundation!",
                img: cynthiaPhoto,
              },
              {
                name: "George Nganga",
                role: "Remote IT Assistance",
                quote:
                  "I work remotely from Kenya for a U.S. company thanks to the Wahome Foundation for making my dream come true. I am deeply grateful for their mentorship, which bridged the gap between my technical skills and international remote career opportunities. This program truly proves that Kenyan talent is resourceful and can thrive on the global stage without leaving home! Viva Wahome Foundation!",
                img: georgePhoto,
              },
            ].map((m) => (
              <article
                key={m.name}
                className="grid md:grid-cols-[280px_minmax(0,1fr)] lg:grid-cols-[360px_minmax(0,1fr)] gap-8 lg:gap-14 items-center text-left"
              >
                <img
                  src={m.img}
                  alt={m.name}
                  className="w-full max-w-sm mx-auto md:max-w-none aspect-[3/4] object-cover rounded-2xl shadow-md"
                  loading="lazy"
                />

                <div>
                  <p className="text-[#2C6E9E] font-semibold text-lg mb-2">
                    {m.role}
                  </p>
                  <h3
                    className="font-bold text-[#1F3A52] text-3xl sm:text-4xl mb-6"
                    style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
                  >
                    {m.name}
                  </h3>
                  <blockquote className="text-[#30465A] leading-relaxed text-base">
                    “{m.quote}”
                  </blockquote>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

// ─── FLOATING DONATE WIDGET ───────────────────────────────────────────────────

// ─── ROOT APP ──────────────────────────────────────────────────────────────

export default function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(
    () => isAdminPathname(window.location.pathname)
  );
  // Signed in is not the same as allowed in. "checking" covers the gap between
  // Firebase handing us a user and admins/{uid} saying whether that user is an
  // administrator; without it the dashboard renders the moment sign-in resolves
  // and has to be yanked away again. It is the starting state whenever there is
  // an auth client to hear from, so a returning admin does not see the sign-in
  // screen flash past on every reload.
  const [adminAccess, setAdminAccess] = useState<"checking" | "signed-out" | "admin">(
    () => (auth ? "checking" : "signed-out")
  );
  const [accessError, setAccessError] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(() => !auth);
  const [page, setPage] = useState<Page>(() => pageFromPathname(window.location.pathname));
  const [isDonateOpen, setIsDonateOpen] = useState<boolean>(false);
  const [donateAmount, setDonateAmount] = useState<number | undefined>(undefined);
  const [eventDialogRequest, setEventDialogRequest] = useState<EventDialog | null>(null);

  useEffect(() => {
    const syncRoute = () => {
      const pathname = window.location.pathname;
      setIsAdminRoute(isAdminPathname(pathname));
      setPage(pageFromPathname(pathname));
    };

    window.addEventListener("popstate", syncRoute);
    // This only records who Firebase says is signed in. Whether that person
    // may use the dashboard is decided by the effect below, which runs on
    // admin routes alone - the public site must not read Firestore, and must
    // never sign anybody out, just because a session happens to exist.
    const unsubscribe = auth ? onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
    }) : undefined;

    return () => {
      window.removeEventListener("popstate", syncRoute);
      unsubscribe?.();
    };
  }, []);

  // The admin gate. Being signed in is not enough: admins/{uid} has to say so.
  // It runs on admin routes only, and re-runs whenever the signed-in user
  // changes - which covers a fresh sign-in and a session restored on load
  // alike, with no race against the sign-in form, which has already handed off
  // by the time Firebase reports the new user.
  useEffect(() => {
    if (!isAdminRoute || !authReady) return;
    if (!authUser) {
      setAdminAccess("signed-out");
      return;
    }
    let cancelled = false;
    setAdminAccess("checking");
    void verifyAdminRole(authUser).then(async (result) => {
      if (cancelled) return;
      if (result.status === "admin") {
        setAccessError(null);
        setAdminAccess("admin");
        return;
      }
      setAccessError(
        result.status === "not-admin"
          ? "This account doesn't have admin access."
          : "Your admin access could not be confirmed. Check your connection and try again."
      );
      // Left open, the session would just fail the gate again on every reload.
      try {
        await signOutAdmin();
      } catch (error) {
        console.error("Could not sign out after a failed admin check:", error);
        if (!cancelled) setAdminAccess("signed-out");
      }
    });
    return () => { cancelled = true; };
  }, [isAdminRoute, authReady, authUser]);

  // A link opened in a new tab arrives with its fragment already in the URL, but the
  // section it names does not exist until React has rendered, so the browser's own
  // jump finds nothing. Run it again now that there is something to find.
  useEffect(() => {
    const section = window.location.hash.slice(1);
    if (section) scrollToSection(section);
  }, []);

  useEffect(() => {
    const canonicalUrl = new URL(pagePaths[page], "https://wahomefoundation.com").href;
    const { title, description } = pageSEO[page];
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const descriptionMeta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (canonical) canonical.href = canonicalUrl;
    if (descriptionMeta) descriptionMeta.content = description;
    document.title = title;
    const updateMeta = (selector: string, content: string) => {
      const meta = document.querySelector<HTMLMetaElement>(selector);
      if (meta) meta.content = content;
    };
    updateMeta('meta[property="og:title"]', title);
    updateMeta('meta[property="og:description"]', description);
    updateMeta('meta[property="og:url"]', canonicalUrl);
    updateMeta('meta[name="twitter:title"]', title);
    updateMeta('meta[name="twitter:description"]', description);
  }, [page]);

  // An alias such as /admin put the visitor on the dashboard but left the
  // address bar on the path they typed, so a refresh or a shared link kept
  // using it. Settle on the canonical path without adding a history entry;
  // any query string or fragment is carried over rather than dropped. This
  // only tidies the URL: the gate below still decides what is shown.
  useEffect(() => {
    if (!isAdminRoute) return;
    if (window.location.pathname === ADMIN_ROUTE) return;
    // Settings is a destination, not an alias: tidying it to /admin/registrations
    // would throw away the one address some accounts can use.
    if (isAdminSettingsPathname(window.location.pathname)) return;
    const { search, hash } = window.location;
    window.history.replaceState(null, "", `${ADMIN_ROUTE}${search}${hash}`);
  }, [isAdminRoute]);

  // 1. ADMIN AUTHENTICATION GUARD
  if (isAdminRoute) {
    if (adminAccess === "checking") {
      return (
        <main className="grid min-h-screen place-items-center p-8">
          <p role="status" className="text-sm text-muted-foreground">Checking your admin access…</p>
        </main>
      );
    }
    if (adminAccess === "signed-out") {
      return <AdminLoginForm accessError={accessError} onAttempt={() => setAccessError(null)} />;
    }
    return (
      <EventRegistrationsDashboard
        onSignOut={signOutAdmin}
        initialView={isAdminSettingsPathname(window.location.pathname) ? "settings" : undefined}
      />
    );
  }

  // 2. WEBSITE ROUTING CONTROLLERS

  /*
   * Every forward navigation lands at the top of the new page, unless the link names
   * a section of it.
   *
   * This belongs here and nowhere else. All in-page links call onNav, which is this
   * function, so one rule here covers the site; the navbar used to carry its own copy
   * in go() and every other link — "Explore programme" and the rest — therefore kept
   * whatever scroll offset the previous page had, and opened part way down.
   *
   * A section is carried in the URL as a fragment, so the result of a click can be
   * bookmarked and reopened, and the mount effect above honours it on a cold load.
   *
   * Only forward navigation scrolls. Back and forward go through the popstate listener,
   * which deliberately does not, leaving the browser to restore where the reader was.
   */
  const navigate: NavHandler = (next, options) => {
    const section = options?.section;
    const nextUrl = pagePaths[next] + (section ? `#${section}` : "");
    if (window.location.pathname + window.location.hash !== nextUrl) {
      window.history.pushState(null, "", nextUrl);
    }
    setPage(next);
    if (section) scrollToSection(section);
    else scrollToTop();
  };

  const navigateToPartners = () => navigate("about", { section: "powered-by-partners" });

  const openEventDialog = (dialog: EventDialog) => {
    setEventDialogRequest(dialog);
    navigate("event");
  };

  const openDonate = (amount?: number) => {
    if (typeof amount === "number") setDonateAmount(amount);
    setIsDonateOpen(true);
  };

  const closeDonate = () => setIsDonateOpen(false);

  const pages: Record<Page, React.ReactNode> = {
    home: <HomePage onNav={navigate} onOpenEventDialog={openEventDialog} onPartnersClick={navigateToPartners} />,
    about: <AboutPage onNav={navigate} />,
    scholarship: (
      <ScholarshipPage onNav={navigate} onOpenDonate={openDonate} />
    ),
    wells: <WellsPage onNav={navigate} onOpenDonate={openDonate} />,
    prize: <PrizePage onNav={navigate} onOpenDonate={openDonate} />,
    mentorship: (
      <MentorshipPage onNav={navigate} onOpenDonate={openDonate} />
    ),
    event: <EventPage requestedDialog={eventDialogRequest} onDialogRequestHandled={() => setEventDialogRequest(null)} />,
  };

  return (
    <div
      className="site-shell min-h-screen bg-white text-[#1F3A52]"
      style={{ fontFamily: "'Montserrat', Arial, sans-serif" }}
    >
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Navbar current={page} onNav={navigate} onOpenDonate={openDonate} />

      <main id="main-content" className={page === "home" ? "" : "inner-page"}>
        {pages[page]}
      </main>

      <Footer onNav={navigate} onOpenDonate={openDonate} />
      <DonateModal isOpen={isDonateOpen} onClose={closeDonate} initialAmount={donateAmount} />
    </div>
  );
}
