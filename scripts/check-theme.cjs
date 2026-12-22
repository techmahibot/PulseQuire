// Run against an isolated Chrome profile. No account or real reports required.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

async function check() {
  const base = process.argv[2] || "https://pulsequire.vercel.app";
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 320, height: 820 } });
    context.setDefaultTimeout(10000);
    const page = await context.newPage();
    const palette = async (tab, mode) => {
      await tab.locator(`html[data-theme="${mode}"]`).waitFor();
      assert.equal(await tab.evaluate(() => getComputedStyle(document.documentElement).colorScheme), mode);
    };
    const picker = page.locator(".themePicker summary");
    async function choose(name) {
      await picker.click();
      await page.getByRole("button", { name, exact: true }).click();
      await page.locator(".themeOptions").waitFor({ state: "hidden" });
    }
    await page.goto(base + "/demo");
    await palette(page, "dark");
    await picker.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Light", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".themeOptions").isVisible(), false);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await choose("Light");
    await page.reload();
    await palette(page, "light");
    const tab = await context.newPage();
    await tab.goto(base + "/privacy");
    await tab.getByLabel("Appearance, Light").waitFor();
    await choose("Dark");
    await palette(tab, "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await palette(page, "dark");
    await choose("System");
    await palette(page, "light");
    await page.emulateMedia({ colorScheme: "dark" });
    await palette(page, "dark");
    await page.emulateMedia({ media: "print" });
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "light");
    console.log("Appearance, keyboard, persistence, tab sync, device preference and print checks passed.");
  } finally {
    await browser.close();
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
