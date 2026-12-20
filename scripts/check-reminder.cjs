// Opt-in production check. Uses a temporary Chrome profile and a fictional account.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

async function check() {
  const base = "https://pulsequire.vercel.app";
  const context = await chromium.launchPersistentContext("", {
    channel: "chrome", headless: true, ignoreDefaultArgs: ["--disable-background-networking"],
  });
  const api = context.request;
  const password = randomUUID();
  async function post(path, data) {
    const response = await api.post(base + "/api/v1/" + path, { data });
    assert(response.ok(), path + " returned " + response.status());
    return response.json();
  }
  let created = false;
  try {
    await post("signup", { name: "Reminder QA", email: randomUUID() + "@example.invalid", password });
    created = true;
    await context.grantPermissions(["notifications"], { origin: base });
    const page = await context.newPage();
    await page.goto(base);
    await page.getByRole("button", { name: "Medicines", exact: true }).click();
    const toggle = page.getByRole("switch", { name: "Background reminders" });
    await toggle.click();
    await page.locator('.reminderSettings [role="status"]').waitFor({ timeout: 75000 });
    assert.equal(await toggle.getAttribute("aria-checked"), "true");
    const due = Math.ceil((Date.now() + 45000) / 60000) * 60000;
    const time = new Date(due).toLocaleTimeString("en-GB", {
      timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    const medicine = await post("medicines", { name: "Test", time, note: "" });
    assert.equal(medicine.scheduled, true);
    await page.close();
    console.log("Site closed. Waiting for", time, "IST");
    await new Promise(resolve => setTimeout(resolve, due + 40000 - Date.now()));
    const reopened = await context.newPage();
    await reopened.goto(base);
    const alerts = await reopened.evaluate(async () => {
      const worker = await navigator.serviceWorker.ready;
      return (await worker.getNotifications()).map(n => [n.title, n.body]);
    });
    assert.deepEqual(alerts, [["PulseQuire check-in", "Open PulseQuire to review your schedule."]]);
    console.log("Received a private reminder.");
  } finally {
    try {
      if (created) {
        const result = await api.delete(base + "/api/v1/account", { data: { password } });
        assert.equal(result.status(), 200, "Temporary account cleanup failed");
        console.log("Temporary account removed.");
      }
    } finally {
      await context.close();
    }
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
