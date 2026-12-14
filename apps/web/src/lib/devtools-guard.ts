// The owners asked that visitors can't casually open the browser's developer tools or view the page source on the
// live site. A website can't truly stop that (the browser's own menus still open them), so this only takes away the
// easy ways in: the right-click menu and the keyboard shortcuts. Nothing secret is ever sent to the browser anyway;
// the database and its rules stay on the server.

/** The keys we care about, by physical key, so Shift and keyboard layouts don't matter. */
type Key = { code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean };

/**
 * True for the shortcuts that open the developer tools or the page source:
 * F12; Ctrl+Shift+I, J, C or K (Windows, Linux, ChromeOS; K is Firefox's console); Cmd+Option+I, J, C or U (Mac);
 * and Ctrl+U (view source on Windows and Linux).
 */
export function isDevToolsShortcut(e: Key): boolean {
  if (e.code === "F12") return true;
  const letter = e.code.startsWith("Key") ? e.code.slice(3) : "";
  if (!letter) return false;
  if (e.ctrlKey && e.shiftKey && !e.altKey && "IJCK".includes(letter)) return true;
  if (e.metaKey && e.altKey && "IJCU".includes(letter)) return true;
  if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && letter === "U") return true;
  return false;
}

/** Text boxes keep their right-click menu, so people can still paste and fix spellings. */
export function keepsContextMenu(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  return Boolean(target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']"));
}
