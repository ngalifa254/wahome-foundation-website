import React, { useState } from "react";
import { sendPasswordResetEmail } from "firebase/auth";
import { signInWithEmailAndPassword, auth } from "../../lib/adminAuth";
import { useAdminTheme } from "../useAdminTheme";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import PasswordInput from "./PasswordInput";
import mainLogo from "../../imports/mainlogo.png";

interface AdminLoginFormProps {
  /**
   * Set by the gate in App when a sign-in succeeded but the account turned out
   * not to be an administrator. The gate owns it because the gate is what
   * discovered it, after this form had already handed off.
   */
  accessError?: string | null;
  /** Clears accessError: the previous attempt is no longer what happened. */
  onAttempt?: () => void;
}

/**
 * Sign-in failures, told apart. This used to answer every one of them with
 * "Invalid admin credentials or unauthorized account", which made a dead
 * emulator, a missing config and a typo in the password indistinguishable.
 *
 * Wrong address and wrong password still share one message, deliberately, so
 * the form cannot be used to find out which addresses have accounts.
 */
function signInErrorMessage(code: string): string {
  switch (code) {
    case "auth/network-request-failed":
      return "Could not reach the sign-in service. Check your connection and try again.";
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email":
      return "Wrong email or password.";
    case "auth/user-disabled":
      return "This account is disabled.";
    case "auth/too-many-requests":
      return "Too many failed attempts. Wait a few minutes and try again.";
    default:
      return "Could not sign you in. Please try again.";
  }
}

/**
 * The design system's field: h-10 rounded-md border-input bg-card px-3,
 * plus a 2px focus halo hugging the border. The shared ui/Input is h-9 with
 * a 3px half-opacity one, because it also dresses the public site and must
 * keep doing so - cn() runs twMerge, so naming the same utilities here
 * replaces them for this screen alone. bg-card and bg-input-background are
 * both #ffffff under the admin tokens; bg-card is named because that is what
 * the design system calls for.
 *
 * text-base md:text-sm, not the design system's flat text-sm: iOS Safari
 * zooms the whole page when a field under 16px takes focus, and does not zoom
 * back out. Every desktop is past md, so it still reads 14px there.
 */
const ADMIN_FIELD_CLASS =
  "h-10 bg-card text-base md:text-sm focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring";

function errorCodeOf(err: unknown): string {
  return typeof err === "object" && err !== null && "code" in err
    ? String((err as { code: unknown }).code)
    : "";
}

/**
 * The admin sign-in screen, laid out the way Student Center lays out its own:
 * a secondary-tinted panel carrying the logo and the product's name, and a
 * 384px form beside it. On a phone the panel stacks above the form.
 *
 * It calls useAdminTheme for the same reason the dashboard does - this is the
 * first admin screen anyone sees, and it should already be on the admin's
 * tokens rather than inheriting the public site's.
 */
export default function AdminLoginForm({ accessError = null, onAttempt }: AdminLoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"signin" | "reset">("signin");
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  useAdminTheme();

  const switchMode = (next: "signin" | "reset") => {
    setMode(next);
    setError(null);
    setResetMessage(null);
    setPassword("");
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth) {
      setError("Firebase Auth is not configured for this deployment.");
      return;
    }
    setLoading(true);
    setError(null);
    setResetMessage(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setResetMessage(`If an admin account uses ${email.trim()}, a password reset link is on its way. Check your inbox and spam folder. The link expires in 1 hour.`);
    } catch (err: unknown) {
      const code = errorCodeOf(err);
      if (code === "auth/user-not-found") {
        // Same message as success, so the form never reveals which emails have accounts.
        setResetMessage(`If an admin account uses ${email.trim()}, a password reset link is on its way. Check your inbox and spam folder. The link expires in 1 hour.`);
      } else if (code === "auth/invalid-email") {
        setError("Enter a valid email address.");
      } else if (code === "auth/too-many-requests") {
        setError("Too many requests. Wait a few minutes and try again.");
      } else {
        setError("The reset email could not be sent. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth) {
      setError("Firebase Auth is not configured for this deployment.");
      return;
    }
    setLoading(true);
    setError(null);
    onAttempt?.();

    try {
      // No onSuccess: the gate in App is listening for the auth state change
      // and decides what happens next, once it has checked admins/{uid}.
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err: unknown) {
      const code = errorCodeOf(err);
      console.error("Admin sign-in failed:", code || err);
      setError(signInErrorMessage(code));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="grid min-h-screen w-full antialiased md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="flex flex-col justify-between gap-10 bg-secondary p-8 lg:p-12">
        <img src={mainLogo} alt="Wahome Foundation" width={220} height={64} className="h-auto w-[180px] lg:w-[220px]" />
        <div className="max-w-md">
          <p className="font-heading text-4xl font-bold leading-tight lg:text-5xl">Wahome Foundation Admin</p>
          <p className="mt-3 text-lg leading-relaxed text-muted-foreground">
            Registrations, sponsors, donations and reports for foundation staff.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <div className="mb-6">
            <h1 className="text-2xl font-bold">{mode === "reset" ? "Set a new password" : "Staff sign in"}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {mode === "reset"
                ? "We will email you a link to choose a password."
                : "Use your Wahome Foundation admin account."}
            </p>
          </div>

          <form onSubmit={mode === "reset" ? handleReset : handleLogin} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="admin-email">Email</Label>
              <Input
                id="admin-email"
                name="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={ADMIN_FIELD_CLASS}
              />
            </div>

            {mode === "signin" && <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <Label htmlFor="admin-password">Password</Label>
                <button
                  type="button"
                  onClick={() => switchMode("reset")}
                  className="cursor-pointer rounded-sm text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Forgot password?
                </button>
              </div>
              <PasswordInput
                id="admin-password"
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                wrapperClassName="block"
                className={`h-10 w-full min-w-0 rounded-md border border-input px-3 py-1 outline-none transition-[color,box-shadow] ${ADMIN_FIELD_CLASS}`}
              />
            </div>}

            {resetMessage && <p role="status" className="rounded-md bg-[var(--leaf-soft)] px-4 py-2.5 text-sm">{resetMessage}</p>}
            {(error || accessError) && <p role="alert" className="text-sm text-destructive">{error || accessError}</p>}

            <Button type="submit" className="h-10 w-full" disabled={loading || !auth}>
              {mode === "reset"
                ? (loading ? "Sending…" : "Send link")
                : (loading ? "Signing in…" : "Sign in")}
            </Button>

            {mode === "reset" && (
              <Button type="button" variant="ghost" className="h-10 w-full" onClick={() => switchMode("signin")}>
                Back to sign in
              </Button>
            )}
          </form>
        </div>
      </div>
    </main>
  );
}
