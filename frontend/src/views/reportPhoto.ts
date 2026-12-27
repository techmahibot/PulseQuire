const maxPhotoBytes = 30 * 1024 * 1024;
const maxEdge = 2600;

export function isReportPhoto(file: File) {
  return /^image\/(?:jpeg|png|heic|heif|webp|avif)$/.test(file.type)
    || (!file.type && /\.(?:jpe?g|png|heic|heif|webp|avif)$/i.test(file.name));
}

export async function prepareReportPhoto(file: File) {
  if (file.size > maxPhotoBytes) throw new Error("Choose a photo under 30 MB.");
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    try {
      await image.decode();
    } catch {
      throw new Error("This photo could not be opened. Try taking it again or choose a JPEG or PNG.");
    }
    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Could not prepare the photo. Try a JPEG or PNG.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Re-encoding keeps the displayed orientation and drops camera metadata.
    const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!jpeg || jpeg.type !== "image/jpeg") throw new Error("Could not prepare the photo. Try taking it again.");
    return new File([jpeg], "Report photo.jpg", { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(source);
  }
}

export async function photoPdf(photo: File) {
  const { PDFDocument } = await import("pdf-lib");
  const document = await PDFDocument.create({ updateMetadata: false });
  const image = await document.embedJpg(await photo.arrayBuffer());
  const page = document.addPage([image.width, image.height]);
  page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
  const bytes = await document.save();
  return new File([new Uint8Array(bytes)], "Report photo.pdf", { type: "application/pdf" });
}
