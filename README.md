# PulseQuire

[![CI](https://github.com/techmahibot/PulseQuire/actions/workflows/ci.yml/badge.svg)](https://github.com/techmahibot/PulseQuire/actions/workflows/ci.yml)

**Review lab reports, compare readings over time, and keep track of medicines.**

[Try the interactive demo](https://pulsequire.vercel.app/demo) · [Open the app](https://pulsequire.vercel.app) · [Releases](https://github.com/techmahibot/PulseQuire/releases) · [Run locally](#run-locally)

The interactive demo opens without an account and uses fictional lab data. If PulseQuire is useful to you, starring the repository helps others find it.

[![PulseQuire’s sample report with reference-range flags, original page numbers, and an interactive report guide](docs/screenshots/live-report-demo.png)](https://pulsequire.vercel.app/demo)

## What you can do

| Area | Features |
| --- | --- |
| **Review lab reports** | Upload up to five PDFs or take a report photo. Review OCR readings, edit values, and trace readings back to the original page. |
| **Compare results** | See changes over time, check each lab’s printed ranges, and prepare a doctor-visit PDF. |
| **Track medicines** | Log individual doses, view weekly and monthly adherence, monitor supplies, and schedule time zone-aware reminders. |
| **Manage family records** | Keep profiles separate and share a selected profile with another verified account. |

[Two-minute walkthrough](#two-minute-demo) · [Architecture](#architecture) · [Verification and scope](#verification-and-scope)

## Two-minute demo

> **Interview walkthrough**
>
> I built PulseQuire so I could see what changed between two lab reports and trace each number back to the original page. I’ll show how a scanned page becomes a reviewed reading, why the comparison skips incompatible units, and how a reminder reaches a device after the app closes.

**Appearance.** Use the monitor, sun or moon button by the sign-in heading or in the top bar. Choose **System** to follow the device, or **Light** or **Dark** to override it. The preference stays in your browser and syncs across its tabs. Printouts remain light.

**Start without an account.** Open the [sample report](https://pulsequire.vercel.app/demo), select **Outside range**, and compare the two flagged readings with the original PDF. Switch to **Lipid panel** and select **Check details**. HDL has no printed range, so the app leaves its status unresolved. Use the report guide to explain a reading in English or Hindi.

The public preview uses pre-extracted data from two fictional PDFs. The signed-in upload flow runs the extraction pipeline on demand. Use fictional details and the samples built into the app. On an empty dashboard, **Try a sample report** opens the sample picker. Use **Search workspace** or **⌘/Ctrl+K** to jump to a report or tool.

1. **Review a report.** After signing up, go to **Reports → Upload report → Standard CBC**. Check the readings, enter a collection date, and save. The synthetic sample shows platelets above the reported range, haemoglobin below it, and WBC within it.
2. **Compare two reports.** Save **Missing range** with a different date. Open it to see **Unable to assess** beside haemoglobin, then use **Compare** to see which measurements can be compared across both reports.
3. **Share or track.** Select **Print summary** to save a PDF with source page numbers. In **Medicines**, add a fictional medicine and mark it as taken to see the daily streak. Use **Undo** to reverse the check-in.

**Scan a report on your phone.** Open **Reports → Upload report → Take photo**. Check the preview and choose **Upload and extract** after confirming. You can retake the photo, use an existing image, or rescan with a different rotation. Review the extracted text, values and ranges before saving. Take one page at a time.

**Upload several PDFs.** In **Reports → Upload report → Browse files**, select up to five PDFs, each within the per-file limit. Confirm upload to extract the files one at a time. Review and save each successful report separately. Retry failed files from the batch screen. Keep the upload screen open until you’ve saved the reports you want to keep.

**Scanned PDF demo.** In the live app, go to **Reports → Upload report → Scanned CBC**. Look for **Page 1 · OCR** and choose **Open original PDF** to check the extracted values before saving.

**Lipid panel table.** Open the fictional **Lipid panel table** to see labelled PDF columns parsed without pipe separators. Its HDL row has a blank range, so the app leaves it **Unable to assess**.

**Account recovery.** In **Profile → Account recovery**, enter your current password and generate a code. Store it privately. On the sign-in screen, select **Forgot password?** and enter the saved code with your email and a new password. A successful reset consumes the code and revokes active sessions. Generating a new code replaces the previous one.

**Trend charts.** Save two or more reports for the same person, then open **Trends**. Match a test and unit to see readings by date and a table with the printed ranges and source pages.

**Report guide.** Open a saved report and use **Ask about this report** for the recorded value, range context, or a doctor discussion question. Select **हिन्दी** to read the explanation in Hindi.

**Explain with Gemini** is optional on a saved report with reviewed readings. It sends recognized test labels, counts and range categories to Google. Other labels become “other test”. Exact measurements, ranges, source text, names and dates stay out of the prompt. The server computes all range flags independently of Gemini. A labeled local summary appears if the provider is unavailable.

**Prepare for a doctor visit → Download doctor PDF** exports the selected profile name, report title and date, reviewed readings, range flags, original page numbers and optional visit notes. The server renders notes without saving them. Extracted text and AI responses stay out of the file. Keep downloaded copies private.

**Family and data controls.** Use **Profile** to manage private family profiles, download your account data as JSON, or delete the account after confirming your password. Choose a person when saving a report. Comparisons and trends keep each person's results separate.

### Medicine reminders

- Choose **Medicines → Add medicine** and set up to eight distinct daily times in your account’s reminder time zone. New accounts use the browser’s detected time zone. Existing accounts keep India time until you choose **Use [device time zone]** in Medicines. When travelling, visit Medicines to review and accept the detected zone. Switching keeps the scheduled clock times and saved check-in dates. Log or undo each dose separately. All scheduled doses must be logged for a day to count toward a streak. Past completed days stay intact when editing.
- Enable **Track stock and refill reminders** to enter whole units on hand, a fixed number of units per dose, a low-stock threshold and a reminder time. Logging deducts the recorded quantity down to zero. Undo restores the actual deduction. Check-ins remain available even when the recorded count is zero.
- **Refill** adds units with a preview of the new total. Use the pencil to correct a count. Low stock shows immediately in Medicines and Overview. When background alerts are enabled, the device gets a private daily reminder at the chosen time while stock is at or below the threshold. A simultaneous dose and refill produce one combined alert.
- Choose **Install PulseQuire** on the sign-in page or in Profile. On iOS or iPadOS 16.4 and later, use Safari’s Share menu to add the app to your Home Screen and launch it there. See [WebKit’s Home Screen Web Push documentation](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
- Turn on **Medicines → Background reminders** and allow notifications on each supported device. This also applies if you previously enabled the open-tab reminders. Alerts continue after sign-out. Disable them before sharing a device.
- The service worker only caches a generic offline page. A network connection is required for account access, check-ins and delivery. Device settings and network delays can suppress alerts.
- For an independent calendar reminder, choose **Add to calendar**, import the downloaded file once and check the calendar app’s notification settings. Each export includes up to one year of daily occurrences in the saved zone. Update or delete imported events separately when the schedule changes. Notifications and event titles omit medicine names.
- Open **View adherence charts** in Medicines for weekly or monthly dose counts. Filter by medicine and select any date for details. The rate uses past days with a known schedule. Today’s check-ins remain visible, and older records with unavailable counts are marked separately.
- Select a date in the calendar to review logs. The current streak counts consecutive days through today or yesterday. The best streak spans the entire saved history for each medicine. A blank log does not establish whether a medicine was taken.

## Architecture

[System overview](#system-overview) · [Report pipeline](#from-pdf-to-comparison) · [Background reminders](#reminders-with-the-app-closed) · [Engineering decisions](#engineering-decisions)

### System overview

I deploy the Next.js app and FastAPI API under one Vercel domain. The browser sends its session cookie with same-origin requests. FastAPI checks the account before loading records or processing an upload.

```mermaid
flowchart LR
    UI["Browser or installed app<br/>React and TypeScript"]
    subgraph Host["Vercel"]
        Web["Next.js<br/>Pages and app shell"]
        API["FastAPI<br/>Sessions and account data"]
        PDF["PyMuPDF and Tesseract<br/>Report extraction"]
        Jobs["Next.js routes<br/>Reminder scheduling"]
    end
    UI -->|Load app| Web
    UI -->|/api/v1| API
    API --> PDF
    API <--> DB[("Neon PostgreSQL")]
    API -->|Scheduled times| Jobs
    API --> AI["Gemini<br/>Food prompts and opt-in range summaries"]
    API --> Mail["Gmail API<br/>Account links"]
    classDef app fill:#dff5ec,stroke:#167560,color:#103f35
    classDef data fill:#e8efff,stroke:#4269a6,color:#203c68
    class UI,API app
    class DB data
```

**What crosses the service boundary?** FastAPI extracts reports on the server. The food assistant maps a question to preset topics and preferences before calling Gemini. Gmail receives the recipient and account link. The reminder queue receives a signed timestamp. These integrations do not need the uploaded report.

[Deployment configuration](scripts/prepare-vercel.sh) · [API routes](backend/app/main.py) · [SQLite and PostgreSQL storage](backend/app/store.py) · [Food prompt construction](backend/app/services/food.py)

### From PDF to comparison

The upload and save requests are separate. This gives the user a chance to catch an OCR error before it affects a trend.

```mermaid
flowchart TB
    Read["PyMuPDF reads each uploaded page"]
    Read -->|Selectable text| Parse["Parse rows with page numbers"]
    Read -->|No text| Scan["Tesseract OCR"]
    Scan --> Parse
    Parse --> Review["Review and edit readings"]
    Review -->|Edits| Check["Recheck ranges"]
    Check --> Review
    Review -->|Confirm and save| Save[("Reviewed reports")]
    Save --> Pair["Compare two reports for one person"]
    Pair -->|Same name and unit| Delta["Show change and both range statuses"]
    Pair -->|No match| Skip["Exclude reading"]
    classDef review fill:#fff0cf,stroke:#aa711b,color:#67400a
    classDef result fill:#dff5ec,stroke:#167560,color:#103f35
    class Review,Check review
    class Delta result
```

**An OCR regression test.** The sideways CBC in the [eight-case synthetic benchmark](docs/report-benchmark.md) originally yielded **0 of 3 rows**. Automatic rotation now recovers **3 of 3** on that fixture. This is why the review screen exposes rotation, original pages and editable values. The fixtures cover a limited set of layouts.

**How comparison works.** The API matches test names case-insensitively and requires identical units. It calculates the absolute change with decimal arithmetic and shows a percentage only for a positive baseline. Each value keeps its own lab’s reference range. A missing range can leave a status unknown even when the two values can be compared.

[Upload and range preview](backend/app/controllers/reports.py) · [Page extraction](backend/app/services/pdf_service.py) · [Comparison logic](backend/app/services/history.py) · [Range rules](backend/app/services/ranges.py)

### Reminders with the app closed

A page timer stops when the user closes the tab. I moved scheduling to the server and kept the service worker responsible for displaying the notification.

```mermaid
sequenceDiagram
    participant App as Installed app
    participant API as FastAPI
    participant Jobs as Next.js jobs
    participant Q as Vercel Queue
    participant Push as Push service
    participant SW as Service worker
    App->>API: Register device after permission
    API->>API: Encrypt subscription
    API->>Jobs: Schedule active times
    Jobs->>Q: Enqueue signed timestamp
    Note over App,Q: The user can close the app
    Q->>Jobs: Deliver job at scheduled time
    Jobs->>API: Dispatch for this time slot
    API->>API: Check schedules, logs and prior delivery
    alt Dose outstanding or stock low
        API->>Push: Send generic check-in
        Push->>SW: Deliver push event
        SW->>SW: Display private reminder
    else Already logged, removed or duplicate
        API->>API: Skip delivery
    end
    API-->>Jobs: Is the schedule still active?
    opt Active time slot
        Jobs->>Q: Schedule the next day
    end
```

**What if the queue retries?** The API records a claim for each device and time slot before sending. Two medicines due together share one alert. A daily repair job rebuilds schedules, and expired subscriptions are removed. On a daylight-saving change, a nonexistent clock time is skipped, and a repeated clock time triggers once. Delivery still depends on connectivity and device settings.

**Where would I scale first?** The dispatcher currently reads schedules for all subscribed accounts to find matching times. As usage grows, I would index a separate next-delivery timestamp and process due devices in batches. This would reduce database reads while keeping medicine details encrypted.

[Scheduling](frontend/src/app/api/reminder-schedule/route.ts) · [Queue consumer](frontend/src/app/api/reminder-delivery/route.ts) · [Delivery checks](backend/app/services/push.py) · [Service worker](frontend/public/medicine-worker.js)

## Engineering decisions

| Decision | Why it matters |
| --- | --- |
| **Review before saving** | OCR can misread a decimal or unit. Users see the extracted text, can open the original PDF, and confirm editable readings before those values enter their history. |
| **Deterministic range checks** | The API uses decimal arithmetic and the range printed on that report. A missing, ambiguous, or incompatible range yields **Unable to assess**. Comparisons pair measurements by test name and unit. |
| **Server-side account boundaries** | Account-scoped queries keep reports and medicine logs separate. Passwords use Argon2id, sessions use HTTP-only cookies, and profile, report, and medicine details are encrypted before storage. |
| **Login cooldown** | Ten failed sign-ins within five minutes pause attempts on that account for the rest of the window. Successful sign-in or password recovery clears the counter. |
| **Idempotent daily check-ins** | An encrypted daily record tracks each scheduled time. A transaction updates stock and the day’s completion together. Duplicate check-ins do not deduct stock twice. Check-ins use the saved reminder time zone. |
| **Same-origin deployment** | Next.js and FastAPI share one Vercel URL. After a Git-triggered build returned a 404, I added a deployment guard and a smoke script that checks the homepage, API, sample PDF, and signed-out dashboard response. |

**Food assistant.** The assistant matches common meal questions to saved guidance when Gemini is unavailable. Follow-up requests can retain the topic, meal and dietary preference without forwarding the conversation transcript. [WHO healthy diet guidance](https://www.who.int/news-room/fact-sheets/detail/healthy-diet)

## Verification and scope

GitHub Actions runs backend tests, lint, notification routing tests, a production build and TypeScript checks on pull requests and pushes to main. The latest local backend run passed **78 tests**. The suite covers scanned and mixed PDFs, labelled tables, one-time recovery codes, verified email and family sharing, range boundaries, upload acknowledgement, report saves, account export and deletion, family isolation, comparisons, medicine check-ins, push delivery and food assistant privacy. [See the tests](backend/tests)

- **Extraction benchmark.** Eight fictional cases score values, units, ranges and source pages separately. [See the benchmark and known failure cases](docs/report-benchmark.md).
- **PDF support** limits each file to 50 pages and each page to 50,000 characters. Extraction covers selectable text and English OCR for up to five scanned pages per upload. Automatic extraction supports pipe-delimited rows and labelled semicolon, spaced or tab-separated tables containing Test, Result, Unit and Reference Range columns, including recognized heading variants. Recognized headers may reorder columns or include method and flag fields. Sideways scans get automatic retries when no rows are found, with manual rotation available. Other layouts can be reviewed and entered manually.
- **Data scope** is fictional demo data. Uploads require acknowledgement. The app stores source text and reviewed readings. The original PDF is available during review. Clinical interpretation belongs with a qualified professional.
- **Remaining scope** includes arbitrary lab layouts, evaluation against authorized real-world scans, and production privacy and security review. Email verification and recovery require a configured sender. Both accounts must verify their addresses before sharing. [Email and sharing setup](docs/email-and-sharing.md). The Hindi option covers the report guide.

## Run locally

From the repository root, use two terminals. The project has been tested locally with Python 3.15 and Node.js 25.

**Terminal 1 · API**

```sh
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn app.main:app --reload
```

**Terminal 2 · Web**

```sh
cd frontend
npm ci
npm run dev -- --hostname 127.0.0.1
```

[Open the app locally](http://127.0.0.1:3000) · [Open FastAPI docs](http://127.0.0.1:8000/docs)

On Windows, use `.venv\Scripts\python.exe` in place of `.venv/bin/python` and run `.venv\Scripts\python.exe -m pip install tzdata` to provide the time zone database.

Run `.venv/bin/python -m pytest -q` from `backend`. Run `npm run lint` and `npm run build` from `frontend`.

Report explanations and the online wellness assistant use Google Gemini when `GEMINI_API_KEY` is configured. The English OCR model ships with the backend. [Tesseract model source](https://github.com/tesseract-ocr/tessdata_fast/tree/4.1.0) · [Model license](backend/app/tessdata/LICENSE) · [Mobile medicine tracker screenshot](docs/screenshots/medicine-streak.png)

<details>
<summary>Vercel deployment and storage</summary>

PulseQuire was previously called MediBridge. The existing Vercel project is still named `medibridge`. Its earlier domain remains active for existing sessions and older email links. Sessions and Web Push subscriptions are specific to each domain. Sign in again on the new address. If you enabled reminders on the old address, turn them off there before enabling them on the new address.

The hosted demo uses a dedicated Neon PostgreSQL database and the Vercel production secret `MEDIBRIDGE_RECORD_KEY`. Keep the same key across deployments. The hosted PDF size limit is 4 MB. Local SQLite data and its key live in Git-ignored `backend/private`.

Web Push needs a stable P-256 keypair in `VAPID_PRIVATE_KEY` and `VAPID_PUBLIC_KEY` (base64url raw private key and uncompressed public point), a random `CRON_SECRET`, and `MEDIBRIDGE_WEB_ORIGIN` pointing to the production HTTPS origin. Keep private values server-side. Replacing the keypair requires devices to resubscribe.

The deployment script registers a Vercel Queue consumer and a daily repair job. Each distinct daily time produces a delayed, signed job. The worker checks current schedules and logs, claims one notification per device and minute, and schedules the next day. Expired endpoints are removed. The queue contains no user IDs, medicine names or notes.

**Error monitoring.** In the Vercel project’s production Logs, search for `pulsequire.frontend.failure`, `pulsequire.api.failure`, or `pulsequire.notification.failure`. Browser events send only a fixed category and are limited per category in each tab. API events include a route template, status and reference. Notification events identify the failed stage and include a provider status when available. Browser and push-display events need network access. This setup uses Vercel’s runtime log retention.

Git-triggered Vercel deployments are disabled. From the repository root, stage Next.js and FastAPI together and deploy to the existing project.

```sh
stage_dir=$(mktemp -d)
sh scripts/prepare-vercel.sh "$stage_dir"
cd "$stage_dir"
npx --yes vercel link --project medibridge
npx --yes vercel deploy --prod
```

From the repository root, run `sh scripts/check-deployment.sh https://pulsequire.vercel.app` to check the public deployment. Set `REQUIRE_EMAIL=1` before the command to also check that the server detects its mail settings. This check cannot confirm Gmail delivery.

### Live delivery checks

Run `node --test scripts/medicine-worker.test.cjs` to check notification tap routing locally with simulated app windows.

With Google Chrome installed, run this optional check from the repository root. It creates a temporary production account, enables push in an isolated Chrome profile and schedules a fictional reminder in New York time. It also requests a one-time test alert. It closes the site tab, waits until 40 seconds after the scheduled minute, then checks that both notifications have distinct titles and private messages. Allow about three minutes and let it finish so it can delete the test account.

```sh
check_dir=$(mktemp -d)
npm install --prefix "$check_dir" playwright-core@1.66.1
NODE_PATH="$check_dir/node_modules" node scripts/check-theme.cjs
NODE_PATH="$check_dir/node_modules" node scripts/check-reminder.cjs
```

Append `--refill` to the Node command to log one of two doses and cross the stock threshold. The check expects the private refill notification instead of the already logged dose reminder. This checks Chrome’s notification record while the browser is running. Verify the lock screen separately on each phone.

#### Check a phone without changing a medicine schedule

1. Open [PulseQuire](https://pulsequire.vercel.app/) in Chrome on Android. On iPhone with iOS 16.4 or later, use Safari’s Share → Add to Home Screen, then launch the installed app.
2. Sign in, open **Medicines**, turn on **Background reminders** and allow notifications.
3. Tap **Test lock screen**. Once scheduling is confirmed, lock the phone for a minute. Look for **PulseQuire test** on that device only. Tap it and confirm that Medicines opens.
4. If the alert appears only after unlocking, check the [Android lock screen settings](https://support.google.com/android/answer/9079661?hl=en) or iPhone Settings → Notifications → PulseQuire → Lock Screen. If it never appears, check site permissions, connectivity and Focus or Do Not Disturb before retrying.

The test uses the reminder queue and the current device’s subscription. It has a one-minute cooldown and does not create a medicine, repeat daily or affect streaks. A scheduling confirmation alone cannot tell whether the phone displayed the notification.

For email, keep Profile open while you confirm the link in another tab. Return to Profile and check that **Email verified** appears without reloading. Reopen the used verification link while signed in to check the account status message. After a password reset, check that the old password fails, the new password works and the reset link cannot be reused.

For a release test, use two disposable accounts with inboxes you control and fictional reports. Confirm both emails, reset one password and check that the previous session is rejected. Share one family profile, verify that the viewer sees only its reports, then revoke access and check again. Delete both test accounts.

Google issues [seven-day refresh tokens](https://developers.google.com/identity/protocols/oauth2#expiration) for external apps in Testing that request Gmail sending. Reauthorize the sender using `scripts/connect-gmail.py --replace` with the existing Desktop client and linked deployment directory, then redeploy. For long-term sending, review Google's production requirements and authorize the sender again after publishing.

If the domain remains on a rollback, verify the new deployment and promote it in the Vercel dashboard.

</details>
