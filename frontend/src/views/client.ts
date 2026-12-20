export type Page = { page: number; text: string; source?: "native" | "ocr" | "unreadable" };
export type RangeStatus = "above" | "below" | "within" | "unknown";
export type Row = { status?: RangeStatus; name: string; value: string; unit: string; reference: string; page: number };
export type FamilyMember = { id: number; name: string };
export type Report = { id: number; family_id?: number | null; title: string; date: string; rows: Row[]; pages: Page[] };
export type Medicine = { id: number; name: string; time: string; note: string; days: string[]; started: string; streak: number; best_streak: number };
export type Account = {
  name: string; id: number; email: string; email_verified: boolean; birthday: string | null; today: string;
  reports: Report[]; medicines: Medicine[]; family: FamilyMember[];
};
export type Save = (path: string, data: object, method?: string) => Promise<boolean | void>;

let accountId: number | undefined;
export function identify(id?: number) {
  accountId = id;
}

export class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function request<T>(path: string, data?: object, method = data ? "POST" : "GET"): Promise<T> {
  const headers = new Headers();
  if (accountId) headers.set("X-Account", String(accountId));
  if (data && !(data instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch("/api/v1/" + path, {
    method, headers, cache: "no-store", signal: AbortSignal.timeout(45000),
    body: data instanceof FormData ? data : JSON.stringify(data),
  }).catch(() => { throw new Error("Check your connection and try again."); });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401 && accountId) window.dispatchEvent(new Event("signed-out"));
  if (!response.ok) throw new RequestError(response.status, typeof result.detail === "string" ? result.detail :
    response.status === 422 ? "Check each field. Use plain numbers for measurements." : "Could not reach the server.");
  return result;
}
