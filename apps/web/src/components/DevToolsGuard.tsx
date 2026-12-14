"use client";

import { useEffect } from "react";
import { isDevToolsShortcut, keepsContextMenu } from "@/lib/devtools-guard";

/**
 * On the built site only (never while developing), turns off the right-click menu outside text boxes and the keyboard
 * shortcuts for the developer tools and the page source. A deterrent, not protection: see lib/devtools-guard.ts.
 */
export function DevToolsGuard() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    const onContextMenu = (e: MouseEvent) => {
      if (!keepsContextMenu(e.target)) e.preventDefault();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isDevToolsShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      document.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  }, []);
  return null;
}
