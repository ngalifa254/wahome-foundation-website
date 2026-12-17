import React, { useLayoutEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import "./PasswordInput.css";

type PasswordInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & {
  /** Extra classes for the wrapper that positions the toggle over the field. */
  wrapperClassName?: string;
};

/**
 * A password field with a show/hide control inside it, on the right.
 *
 * Each field keeps its own visibility, which starts hidden and returns to
 * hidden whenever the field unmounts: closing Change password, leaving
 * Settings and signing out all unmount it, so a revealed password never
 * survives into the next session. The value is never copied anywhere - the
 * caller owns it, and only the input's type attribute changes.
 */
export default function PasswordInput({
  wrapperClassName = "",
  className = "",
  style,
  ...inputProps
}: PasswordInputProps) {
  const [isVisible, setIsVisible] = useState(false);
  const fieldRef = useRef<HTMLInputElement | null>(null);
  // Where the caret sat when the field was toggled, so it can be put back.
  const caretRef = useRef<{ start: number | null; end: number | null } | null>(null);

  const toggleVisibility = () => {
    const field = fieldRef.current;
    if (field && document.activeElement === field) {
      caretRef.current = { start: field.selectionStart, end: field.selectionEnd };
    }
    setIsVisible((shown) => !shown);
  };

  // Changing the type can drop the caret, so restore it before the next paint,
  // but only when the field held the caret already: a keyboard user who tabbed
  // to the toggle keeps their focus on the toggle.
  useLayoutEffect(() => {
    const caret = caretRef.current;
    caretRef.current = null;
    const field = fieldRef.current;
    if (!caret || !field) return;
    field.focus();
    try {
      field.setSelectionRange(caret.start, caret.end);
    } catch {
      // Some browsers refuse a selection range on a masked field; the value is
      // untouched either way.
    }
  }, [isVisible]);

  return (
    <span className={`password-field ${wrapperClassName}`.trim()}>
      <input
        {...inputProps}
        ref={fieldRef}
        type={isVisible ? "text" : "password"}
        className={className}
        style={{ paddingRight: 36, ...style }}
      />
      <button
        type="button"
        onClick={toggleVisibility}
        // Clicking the toggle while typing must not pull the caret out of the
        // field. Keyboard activation is unaffected.
        onMouseDown={(event) => event.preventDefault()}
        aria-label={isVisible ? "Hide password" : "Show password"}
        aria-pressed={isVisible}
        title={isVisible ? "Hide password" : "Show password"}
        className="password-field-toggle"
      >
        {isVisible ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
      </button>
    </span>
  );
}
