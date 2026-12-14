// On the built site, the right-click menu (outside text boxes) and the developer-tool shortcuts are turned off.
import { expect, test, type Page } from "@playwright/test";

/** Sends an event the way the browser would and says whether the page cancelled it. */
type Keys = { code: string; key: string; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean };

function cancelled(page: Page, selector: string, kind: "contextmenu" | "keydown", init: Partial<Keys> = {}): Promise<boolean> {
  return page.locator(selector).first().evaluate(
    (el, { kind, init }) => {
      const e = kind === "contextmenu"
        ? new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
        : new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
      return !el.dispatchEvent(e);
    },
    { kind, init },
  );
}

test("right-click and the developer-tool shortcuts are turned off; text boxes and copy still work", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();

  expect(await cancelled(page, "h1, h2", "contextmenu")).toBe(true);
  expect(await cancelled(page, "input", "contextmenu")).toBe(false);

  expect(await cancelled(page, "body", "keydown", { code: "F12", key: "F12" })).toBe(true);
  expect(await cancelled(page, "body", "keydown", { code: "KeyI", key: "I", ctrlKey: true, shiftKey: true })).toBe(true);
  expect(await cancelled(page, "body", "keydown", { code: "KeyU", key: "u", ctrlKey: true })).toBe(true);
  expect(await cancelled(page, "body", "keydown", { code: "KeyI", key: "i", metaKey: true, altKey: true })).toBe(true);

  // Everyday shortcuts and typing are untouched.
  expect(await cancelled(page, "input", "keydown", { code: "KeyC", key: "c", ctrlKey: true })).toBe(false);
  expect(await cancelled(page, "input", "keydown", { code: "KeyV", key: "v", ctrlKey: true })).toBe(false);
  await page.getByLabel("Email or index number").fill("someone@example.com");
  await expect(page.getByLabel("Email or index number")).toHaveValue("someone@example.com");
});
