import { expect, test, type Page } from "@playwright/test";

// The privacy notice and terms are public pages, linked from the footer of every public page and from registration.

async function noSidewaysScroll(page: Page, what: string) {
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
        message: `${what} at ${width} px wide`,
      })
      .toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("privacy_notice_opens_with_its_sections_and_contact", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page).toHaveTitle("Privacy notice · Stem Examspace");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Privacy\s+notice/);
  await expect(page.getByText(/^Last updated \d{1,2} \w+ 20\d\d$/)).toBeVisible();

  const contents = page.getByRole("navigation", { name: "Contents" });
  for (const title of ["Who we are", "What we collect", "Who can see it", "How long we keep it", "Your rights", "Cookies"]) {
    await expect(page.getByRole("heading", { level: 2, name: new RegExp(title) })).toBeVisible();
    await expect(contents.getByRole("link", { name: title })).toHaveAttribute("href", /^#/);
  }
  await expect(page.getByRole("link", { name: "hello@stemexamspace.co.uk" }).first()).toHaveAttribute(
    "href",
    "mailto:hello@stemexamspace.co.uk",
  );
  await expect(page.getByRole("link", { name: "ico.org.uk/make-a-complaint" })).toBeVisible();
  await noSidewaysScroll(page, "the privacy notice");
});

test("terms_state_the_7_day_refund_and_link_the_privacy_notice", async ({ page }) => {
  await page.goto("/terms");
  await expect(page).toHaveTitle("Terms of use · Stem Examspace");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Terms of\s+use/);
  await expect(page.getByText("If you cancel 7 days or more before the exam starts")).toBeVisible();
  await expect(page.getByText("If you cancel less than 7 days before")).toBeVisible();
  await expect(page.getByText("If we cancel an exam")).toBeVisible();
  await page.getByRole("article").getByRole("link", { name: "privacy notice" }).first().click();
  await expect(page).toHaveURL(/\/privacy$/);
  await noSidewaysScroll(page, "the terms");
});

test("footer_links_both_policies", async ({ page }) => {
  await page.goto("/");
  const policies = page.getByRole("navigation", { name: "Policies" });
  await expect(policies.getByRole("link", { name: "Privacy notice" })).toHaveAttribute("href", "/privacy");
  await expect(policies.getByRole("link", { name: "Terms of use" })).toHaveAttribute("href", "/terms");
  await page.goto("/exams");
  await policies.getByRole("link", { name: "Terms of use" }).click();
  await expect(page).toHaveURL(/\/terms$/);
});

test("registration_links_the_terms_and_privacy_notice", async ({ page }) => {
  await page.goto("/register");
  await expect(page.getByRole("link", { name: "terms of use" })).toHaveAttribute("href", "/terms");
  await expect(page.getByRole("link", { name: "Read our privacy notice" })).toHaveAttribute("href", "/privacy");
  // The links open in a new tab, so a half-filled form is not lost; the box still ticks from its label.
  await expect(page.getByRole("link", { name: "terms of use" })).toHaveAttribute("target", "_blank");
  await page.getByText("I confirm these details are correct").click();
  await expect(page.getByRole("checkbox")).toBeChecked();
});
