import { describe, expect, it } from "vitest";
import { isDevToolsShortcut } from "@/lib/devtools-guard";

const key = (code: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
  code,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("isDevToolsShortcut", () => {
  it("catches F12", () => {
    expect(isDevToolsShortcut(key("F12"))).toBe(true);
  });

  it("catches Ctrl+Shift+I, J, C and K", () => {
    for (const k of ["KeyI", "KeyJ", "KeyC", "KeyK"]) expect(isDevToolsShortcut(key(k, { ctrlKey: true, shiftKey: true }))).toBe(true);
  });

  it("catches Cmd+Option+I, J, C and U on a Mac", () => {
    for (const k of ["KeyI", "KeyJ", "KeyC", "KeyU"]) expect(isDevToolsShortcut(key(k, { metaKey: true, altKey: true }))).toBe(true);
  });

  it("catches Ctrl+U (view source)", () => {
    expect(isDevToolsShortcut(key("KeyU", { ctrlKey: true }))).toBe(true);
  });

  it("leaves everyday shortcuts alone", () => {
    const everyday = [
      key("KeyC", { ctrlKey: true }), // copy
      key("KeyV", { ctrlKey: true }), // paste
      key("KeyX", { ctrlKey: true }), // cut
      key("KeyZ", { ctrlKey: true }), // undo
      key("KeyC", { metaKey: true }), // copy on a Mac
      key("KeyU", { ctrlKey: true, shiftKey: true }),
      key("KeyI"), // typing the letter i
      key("KeyI", { shiftKey: true }), // a capital I
      key("F5"),
      key("Enter"),
    ];
    for (const k of everyday) expect(isDevToolsShortcut(k)).toBe(false);
  });
});
