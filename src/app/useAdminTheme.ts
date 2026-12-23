import { useEffect } from "react";
import "../styles/admin-theme.css";

/**
 * Puts the admin on Student Center's tokens for as long as the calling
 * component is mounted.
 *
 * The class goes on <html> rather than on the component's own wrapper because
 * Radix renders menus, dialogs and sheets through a portal into <body>, which
 * is outside it; see src/styles/admin-theme.css. Removing it on unmount is
 * what keeps the seven public pages on their own palette.
 *
 * Both the sign-in screen and the dashboard call this, and one replaces the
 * other on sign-in: React unmounts the first before mounting the second, so
 * the class is briefly removed and added again. Counting holders would avoid
 * that, but there is nothing to see in the gap - no frame is painted between
 * the two - and a count is one more thing to get wrong.
 */
export function useAdminTheme(): void {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("admin-theme");
    return () => root.classList.remove("admin-theme");
  }, []);
}
