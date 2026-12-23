// Opt-in production check. Uses a temporary Chrome profile and a fictional account.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

async function check() {
  const refill = process.argv.includes("--refill");
  const zone = "America/New_York";
  const base = "https://pulsequire.vercel.app";
  const context = await chromium.launchPersistentContext("", {
    timezoneId: zone, channel: "chrome", headless: true, ignoreDefaultArgs: ["--disable-background-networking"],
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
    await post("signup", { name: "Reminder QA", email: randomUUID() + "@example.invalid", password, reminder_timezone: zone });
    created = true;
    await context.grantPermissions(["notifications"], { origin: base });
    const page = await context.newPage();
    await page.goto(base);
    await page.getByRole("button", { name: "Medicines", exact: true }).click();
    await page.getByRole("region", {name: "Reminder time zone"}).getByText("America/New York").waitFor();
    const toggle = page.getByRole("switch", { name: "Background reminders" });
    await toggle.click();
    await page.locator('.reminderSettings [role="status"]').waitFor({ timeout: 75000 });
    assert.equal(await toggle.getAttribute("aria-checked"), "true");
    await page.setViewportSize({ width: 390, height: 844 });
    const checkButton = page.getByRole("button", { name: "Test lock screen" });
    await checkButton.click();
    await page.getByText(/Lock your phone now/).waitFor();
    assert(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth));
    const due = Math.ceil((Date.now() + 45000) / 60000) * 60000;
    const time = new Date(due).toLocaleTimeString("en-GB", {
      timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    const times = refill ? [time, time === "13:00" ? "14:00" : "13:00"].sort() : [time];
    const medicine = await post("medicines", {
      name: "Test", time: times[0], times, note: "",
      inventory: refill ? { units: 1, stock: 3, threshold: 2, refill_time: time } : null,
    });
    if (refill) {
      // Logging the dose crosses the threshold. Only the refill should still fire.
      const day = (await (await api.get(base + "/api/v1/home")).json()).today;
      assert.equal(day, new Date(due).toLocaleDateString("sv-SE", { timeZone: zone }),
        "Run the refill check again after local midnight.");
      const logged = await api.put(base + "/api/v1/medicines/" + medicine.id, {
        data: { day, time, taken: true },
      });
      assert(logged.ok());
    }
    assert.equal(medicine.scheduled, true);
    await page.close();
    console.log("Site closed. Waiting for", time, zone);
    await new Promise(resolve => setTimeout(resolve, due + 40000 - Date.now()));
    const reopened = await context.newPage();
    await reopened.goto(base);
    const alerts = await reopened.evaluate(async () => {
      const worker = await navigator.serviceWorker.ready;
      return (await worker.getNotifications()).map(n => [n.title, n.body]);
    });
    assert.deepEqual(alerts.sort(), [
      ["PulseQuire check-in", refill ? "Open PulseQuire to review your supplies." : "Open PulseQuire to review your schedule."],
      ["PulseQuire test", "Test notification received. Tap to open PulseQuire."],
    ]);
    console.log("Received both a private reminder and a separate test alert.");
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
