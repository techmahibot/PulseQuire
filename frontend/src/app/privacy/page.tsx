import { ThemePicker } from "../../views/Theme";
import Link from "next/link";

export const metadata = { title: "Privacy policy | PulseQuire" };

export default function Privacy() {
  return (
    <article className="panel stack" style={{ maxWidth: 720, margin: "5vh auto", padding: "clamp(20px, 5vw, 52px)", lineHeight: 1.65 }}>
      <Link href="/">← Back to PulseQuire</Link>
      <div className="authHeading"><h1>Privacy policy</h1><ThemePicker/></div>
      <p>PulseQuire helps you review lab reports and track medicines. Only upload information you have permission to use.</p>
      <h2>Accounts and reports</h2>
      <p>We use your name, email, password hash and a session cookie to manage access. Our server processes uploaded reports to extract text and readings. Report photos are prepared on your device and sent as a single-page PDF when you agree to upload. The file is processed for extraction, and the report you save contains the extracted text and reviewed readings. Saved reports can include identifying details in the extracted text. We store account records, saved reports, family profiles and medicine logs in Neon PostgreSQL. Vercel hosts the app and processes requests.</p>
      <h2>Google and email delivery</h2>
      <p>Only the operator connects a Google account to MediBridge Mail. We check the sender’s email address and store the authorization credentials in Vercel to send verification and password reset links through Gmail. Google processes the recipient address and message. These messages contain no report readings. PulseQuire does not request inbox access.</p>
      <p>The operator can disconnect the sender in <a href="https://myaccount.google.com/connections">Google Account connections</a>. This stops future delivery until the sender reconnects.</p>
      <h2>Optional notifications</h2>
      <p>When you enable background reminders, we store an encrypted browser subscription for this account. Vercel queues scheduled times. Your browser’s push service delivers a generic check-in alert without medicine names or notes. Reminders continue after sign-out. Turn them off under Medicines on each device before sharing it. Calendar imports must be removed separately.</p>
      <h2>Optional report explanations</h2>
      <p>When you choose Explain with Gemini, Google receives recognized test names, result counts and categories relative to the printed ranges. Unrecognized names become “other test”. We exclude exact results, source text, profile details, dates and files. Explanations are not saved in your account.</p>
      <h2>Food assistant</h2>
      <p>Our server matches your question to a topic. For supported topics it can send a preset prompt to Google Gemini. Your original question, report and account details are excluded from that prompt.</p>
      <h2>Sharing and deletion</h2>
      <p>Sharing gives another verified account read access to the selected family profile’s reports. You can revoke access. Copies someone already made may remain with them.</p>
      <p>Use Profile to export your data or delete your account. Deletion removes your account and linked records from the active database. It cannot recall delivered emails or downloaded files.</p>
      <p>For privacy questions, contact the sender of your PulseQuire verification email. Please leave out medical details and login links.</p>
    </article>
  );
}
