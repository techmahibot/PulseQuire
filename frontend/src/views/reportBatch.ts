export const maxBatchFiles = 5;

export function isReportPdf(file: File) {
  return file.type === "application/pdf" || (!file.type && /\.pdf$/i.test(file.name));
}

export function pdfProblem(file: File, maxMB: number) {
  if (!isReportPdf(file)) return "Only PDFs can be included in a batch.";
  if (!file.size) return "This PDF is empty.";
  if (file.size > maxMB * 1024 * 1024) return `This PDF exceeds the ${maxMB} MB per-file limit.`;
  return "";
}

export async function runReportBatch<T, Result>(
  entries: T[],
  extract: (entry: T) => Promise<Result>,
  update: (entry: T, state: {status:"reading"} | {status:"ready"; result:Result} | {status:"failed"; error:string}) => void,
  signal: AbortSignal,
) {
  for (const entry of entries) {
    if (signal.aborted) return;
    update(entry, {status:"reading"});
    try {
      const result = await extract(entry);
      if (!signal.aborted) update(entry, {status:"ready", result});
    } catch (error) {
      if (!signal.aborted) update(entry, {status:"failed", error: error instanceof Error ? error.message : "Could not read this PDF."});
    }
  }
}
