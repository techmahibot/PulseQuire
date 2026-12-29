export type Page = { page: number; text: string; source?: "native" | "ocr" | "unreadable" };
export type RangeStatus = "above" | "below" | "within" | "unknown";
export type Row = { status?: RangeStatus; name: string; value: string; unit: string; reference: string; page: number };
export type FamilyMember = { id: number; name: string };
export type Report = { id: number; family_id?: number | null; title: string; date: string; rows: Row[]; pages: Page[] };
export type Inventory = { stock:number; units:number; threshold:number; refill_time:string };
export type Medicine = {
  inventory?:Inventory | null;
  times:string[];
  logged:string[];
  checks:Record<string, {times:string[]; logged:string[]}>;
  id: number; name: string; time: string; note: string; days: string[]; started: string; streak: number; best_streak: number };
export type Account = {
  name: string; id: number; email: string; reminder_timezone: string; email_verified: boolean; birthday: string | null; today: string;
  reports: Report[]; medicines: Medicine[]; family: FamilyMember[];
};
export type Save = (path: string, data: object, method?: string, options?: { stayOnUpload?: boolean }) => Promise<boolean | void>;

let accountId: number | undefined;
export function identify(id?: number) {
  accountId = id;
}

export class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function send(path: string, data?: object, method = data ? "POST" : "GET", signal?: AbortSignal) {
  const headers = new Headers();
  if (accountId) headers.set("X-Account", String(accountId));
  if (data && !(data instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch("/api/v1/" + path, {
    method, headers, cache: "no-store", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000),
    body: data instanceof FormData ? data : JSON.stringify(data),
  }).catch(() => { throw new Error("Check your connection and try again."); });
  if (response.ok) return response;
  const result = await response.json().catch(() => ({}));
  if (response.status === 401 && accountId) window.dispatchEvent(new Event("signed-out"));
  throw new RequestError(response.status, typeof result.detail === "string" ? result.detail :
    response.status === 422 ? "Check each field. Use plain numbers for measurements." : "Could not reach the server.");
}

export async function request<T>(path: string, data?: object, method?: string, signal?: AbortSignal): Promise<T> {
  const response = await send(path, data, method, signal);
  return response.json().catch(() => ({}));
}

export async function downloadVisit(report: Report, notes: object) {
  const response = await send("reports/" + report.id + "/visit.pdf", notes);
  if (!response.headers.get("content-type")?.startsWith("application/pdf")) {
    throw new Error("PDF unavailable. Try printing this summary.");
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = "pulsequire-visit-" + report.date + ".pdf";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

export async function downloadMedicineCalendar(id: number) {
  const response = await send("medicines/" + id + "/calendar");
  if (!response.headers.get("content-type")?.startsWith("text/calendar")) {
    throw new Error("Calendar download unavailable. Try again.");
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = "pulsequire-daily.ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
