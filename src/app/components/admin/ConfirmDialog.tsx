import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";

export type ConfirmRequest = {
  /** Names what will happen, and for a destructive action the exact count. */
  title: string;
  /** Plain words: what goes, what survives. */
  body: string;
  /** The confirm button's label. Repeat the action, never "OK". */
  confirmLabel: string;
  /** A destructive action gets the warning icon and the solid red button. */
  destructive?: boolean;
  /**
   * Adds "This cannot be undone." Separate from `destructive` on purpose:
   * several of these actions are red because they take a row off a staff
   * member's screen, yet keep the record in Firestore. Saying the change is
   * permanent when it is not teaches people to ignore the sentence on the
   * one dialog where it is true.
   */
  irreversible?: boolean;
};

type PendingConfirm = ConfirmRequest & { resolve: (confirmed: boolean) => void };

/**
 * An in-page replacement for window.confirm.
 *
 * The native dialog cannot be themed, cannot say more than one undifferentiated
 * paragraph, and labels the only button that matters "OK" - so a staff member
 * about to delete a record reads the same word as one about to confirm a
 * payment. This gives the question a title, a body, and a button that repeats
 * the action it performs.
 *
 * Returns the `confirm` function to call and the element to render. `confirm`
 * is stable, so it is safe in a dependency list; it resolves false if the
 * dialog is dismissed by Escape, by the backdrop, or by Cancel.
 */
export function useConfirm(): [(request: ConfirmRequest) => Promise<boolean>, React.ReactElement | null] {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  // Held in a ref so the dialog can answer a request that is already resolving
  // without the component having to re-render first.
  const pendingRef = useRef<PendingConfirm | null>(null);
  pendingRef.current = pending;

  const confirm = useCallback((request: ConfirmRequest) => new Promise<boolean>((resolve) => {
    setPending({ ...request, resolve });
  }), []);

  const answer = useCallback((confirmed: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    current?.resolve(confirmed);
  }, []);

  return [confirm, pending ? <ConfirmDialog request={pending} onAnswer={answer} /> : null];
}

function ConfirmDialog({ request, onAnswer }: { request: ConfirmRequest; onAnswer: (confirmed: boolean) => void }) {
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);

  // The question is the only thing on screen that matters, so the keyboard
  // starts on the button that answers it, Escape says no, and Tab cannot leave.
  useEffect(() => {
    const frame = requestAnimationFrame(() => confirmRef.current?.focus());

    // These dialogs are usually opened from a Radix ⋯ menu, which puts focus
    // back on its trigger as it closes - on its own schedule, which is not
    // reliably before or after the line above. Rather than race it, anything
    // that takes focus outside the dialog hands it straight back; that also
    // makes the trap hold against a click, not just against Tab.
    const onFocusIn = (event: FocusEvent) => {
      const surface = surfaceRef.current;
      if (surface && !surface.contains(event.target as Node)) confirmRef.current?.focus();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onAnswer(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = surfaceRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])");
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      // Wrap at both ends, and pull focus back in if it has escaped entirely.
      if (!surfaceRef.current?.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusin", onFocusIn, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusin", onFocusIn, true);
    };
  }, [onAnswer]);

  return (
    <div
      className="admin-modal-overlay"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onAnswer(false); }}
    >
      <div
        ref={surfaceRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="admin-confirm-title"
        aria-describedby="admin-confirm-body"
        className="admin-form admin-modal-surface grid w-full max-w-lg gap-4"
      >
        <h2
          id="admin-confirm-title"
          className={`flex items-center gap-2 text-base font-semibold ${request.destructive ? "text-destructive" : "text-foreground"}`}
        >
          {request.destructive && <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />}
          {request.title}
        </h2>
        <p id="admin-confirm-body" className="whitespace-pre-line text-sm text-muted-foreground">
          {request.body}
          {request.irreversible && <> <span className="font-medium text-foreground">This cannot be undone.</span></>}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="admin-secondary-button" onClick={() => onAnswer(false)}>Cancel</button>
          <button
            ref={confirmRef}
            type="button"
            className={request.destructive ? "admin-primary-button admin-destructive-button" : "admin-primary-button"}
            onClick={() => onAnswer(true)}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
