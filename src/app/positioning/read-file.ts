"use client";

/**
 * Pulls the text out of a truck list sent as a photo, screenshot or PDF, right in the browser
 * (free, nothing uploaded). PDFs with real text are read directly; scanned PDFs and pictures go
 * through Tesseract, a free text reader.
 *
 * The PDF helper lives at /pdf.worker.min.mjs (copied from pdfjs-dist/build). If pdfjs-dist is
 * upgraded, copy the new pdf.worker.min.mjs into public/ too.
 */

const MAX_PDF_PAGES = 10;

type Progress = (message: string) => void;

async function ocr(images: (File | HTMLCanvasElement)[], progress: Progress): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  progress("Loading the text reader…");
  const worker = await createWorker("eng", 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === "recognizing text") progress(`Reading text… ${Math.round(m.progress * 100)}%`);
    },
  });
  try {
    const parts: string[] = [];
    for (let i = 0; i < images.length; i++) {
      if (images.length > 1) progress(`Reading page ${i + 1} of ${images.length}…`);
      const { data } = await worker.recognize(images[i]);
      parts.push(data.text);
    }
    return parts.join("\n");
  } finally {
    await worker.terminate();
  }
}

async function readPdf(file: File, progress: Progress): Promise<string> {
  progress("Opening the PDF…");
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = Math.min(doc.numPages, MAX_PDF_PAGES);

  // 1) PDFs made on a computer carry their text: read it line by line.
  const lines: string[] = [];
  for (let n = 1; n <= pages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const rows = new Map<number, { x: number; s: string }[]>();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5]);
      const key = [...rows.keys()].find((k) => Math.abs(k - y) <= 3) ?? y;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key)!.push({ x: item.transform[4], s: item.str });
    }
    [...rows.entries()]
      .sort((a, b) => b[0] - a[0]) // top of the page first
      .forEach(([, row]) => lines.push(row.sort((a, b) => a.x - b.x).map((r) => r.s).join(" ")));
  }
  const text = lines.join("\n");
  if (text.replace(/\s/g, "").length >= 20) return text;

  // 2) Scanned PDFs are pictures: draw each page and read it.
  const canvases: HTMLCanvasElement[] = [];
  for (let n = 1; n <= pages; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    canvases.push(canvas);
  }
  return ocr(canvases, progress);
}

/** Returns the raw text found in the file (clean it up afterwards). */
export async function readTextFromFile(file: File, progress: Progress): Promise<string> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (isPdf) return readPdf(file, progress);
  if (!file.type.startsWith("image/")) throw new Error("Use a photo, screenshot or PDF.");
  return ocr([file], progress);
}
