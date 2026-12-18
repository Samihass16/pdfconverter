import fs from 'fs/promises';
import path from 'path';
import { createRequire } from 'module';
import { createWorker } from 'tesseract.js';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { detectFileSignature, detectBinary, runSafeBinary } from '../utils/security.js';
import { env } from '../config/env.js';
import { withHeadlessPage } from './officeProcessor.js';

const require = createRequire(import.meta.url);

export async function detectOcrBinaries() {
  const tesseract = await detectBinary(['tesseract']);
  const pdftoppm = await detectBinary(['pdftoppm']);
  return { tesseract, pdftoppm };
}

function sanitizeOcrLang(lang) {
  const clean = String(lang || 'eng').toLowerCase().replace(/[^a-z+_]/g, '');
  return clean || 'eng';
}

/**
 * Render all pages of a PDF buffer into PNG buffers via headless Chromium/Edge + local pdfjs-dist.
 */
async function renderPdfPagesToPngsViaBrowser(pdfBuffer, maxPages = 30) {
  const pdfJsPath = require.resolve('pdfjs-dist/build/pdf.min.mjs');
  const pdfWorkerPath = require.resolve('pdfjs-dist/build/pdf.worker.min.mjs');
  const pdfJsCode = await fs.readFile(pdfJsPath, 'utf8');
  const pdfWorkerCode = await fs.readFile(pdfWorkerPath, 'utf8');
  const pdfBase64 = pdfBuffer.toString('base64');

  return await withHeadlessPage(async (page) => {
    await page.setContent('<!DOCTYPE html><html><body><canvas id="c"></canvas></body></html>');
    const pages = await page.evaluate(
      async ({ pdfJsCode, pdfWorkerCode, pdfBase64, maxPages }) => {
        const workerBlob = new Blob([pdfWorkerCode], { type: 'application/javascript' });
        const workerUrl = URL.createObjectURL(workerBlob);
        const modBlob = new Blob([pdfJsCode], { type: 'application/javascript' });
        const modUrl = URL.createObjectURL(modBlob);
        try {
          const pdfjsLib = await import(modUrl);
          pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

          const bin = atob(pdfBase64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

          const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
          const total = Math.min(doc.numPages, maxPages);
          const results = [];
          const canvas = document.getElementById('c');
          const ctx = canvas.getContext('2d');

          for (let p = 1; p <= total; p++) {
            const pg = await doc.getPage(p);
            const vp = pg.getViewport({ scale: 2.0 });
            canvas.width = Math.max(1, Math.floor(vp.width));
            canvas.height = Math.max(1, Math.floor(vp.height));
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await pg.render({ canvasContext: ctx, viewport: vp }).promise;
            results.push({
              pageNumber: p,
              imgWidth: canvas.width,
              imgHeight: canvas.height,
              dataUrl: canvas.toDataURL('image/png'),
            });
          }
          return results;
        } finally {
          URL.revokeObjectURL(workerUrl);
          URL.revokeObjectURL(modUrl);
        }
      },
      { pdfJsCode, pdfWorkerCode, pdfBase64, maxPages }
    );

    return pages.map((p) => ({
      ...p,
      pngBuffer: Buffer.from(p.dataUrl.split(',')[1], 'base64'),
    }));
  });
}

async function normalizeImageToPngIfNeeded(buffer, sig) {
  if (sig === 'png' || sig === 'jpeg') return { buffer, sig };
  const base64 = buffer.toString('base64');
  const dataUri = `data:image/${sig};base64,${base64}`;
  const pngDataUrl = await withHeadlessPage(async (page) => {
    await page.setContent(`<html><body style="margin:0"><img id="img" src="${dataUri}"/></body></html>`, { waitUntil: 'load' });
    return await page.evaluate(() => {
      const img = document.getElementById('img');
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || 800;
      c.height = img.naturalHeight || 600;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/png');
    });
  });
  return { buffer: Buffer.from(pngDataUrl.split(',')[1], 'base64'), sig: 'png' };
}

export async function processOcrPdf(buffer, options = {}, jobDir, onProgress) {
  const lang = sanitizeOcrLang(options.lang);
  const sig = detectFileSignature(buffer);
  const { tesseract, pdftoppm } = await detectOcrBinaries();

  // Fast native path in Linux/Docker container when tesseract + pdftoppm are installed
  if (tesseract && jobDir && (sig !== 'pdf' || pdftoppm)) {
    const pageImages = [];
    if (sig === 'pdf') {
      const inPdf = path.join(jobDir, 'in.pdf');
      await fs.writeFile(inPdf, buffer);
      await runSafeBinary(pdftoppm, ['-png', '-r', '200', inPdf, path.join(jobDir, 'page')]);
      const files = (await fs.readdir(jobDir)).filter((f) => /^page-\d+\.png$/i.test(f)).sort();
      for (const f of files) pageImages.push(path.join(jobDir, f));
    } else {
      const inImg = path.join(jobDir, `input.${sig === 'jpeg' ? 'jpg' : sig}`);
      await fs.writeFile(inImg, buffer);
      pageImages.push(inImg);
    }

    if (pageImages.length > 0) {
      const listFile = path.join(jobDir, 'pages.txt');
      await fs.writeFile(listFile, pageImages.join('\n'));
      const outBase = path.join(jobDir, 'ocr-searchable');
      await runSafeBinary(tesseract, [listFile, outBase, '-l', lang, 'pdf', 'txt']);
      const pdfOut = await fs.readFile(`${outBase}.pdf`);
      const txtOut = await fs.readFile(`${outBase}.txt`, 'utf8').catch(() => '');
      return {
        buffer: pdfOut,
        text: txtOut.trim(),
        pageCount: pageImages.length,
        engine: 'tesseract-cli',
      };
    }
  }

  // Pure Node / Windows-compatible path using tesseract.js + pdf-lib
  const cachePath = path.join(env.tempDir, 'tessdata');
  await fs.mkdir(cachePath, { recursive: true });
  let workerError = null;
  const worker = await createWorker(lang, 1, {
    cachePath,
    errorHandler: (err) => {
      workerError = err;
    },
  });
  if (workerError) throw new Error(workerError.message || 'Tesseract worker initialization failed.');
  try {
    const extractedPages = [];

    if (sig === 'pdf') {
      onProgress?.(15);
      const renderedPages = await renderPdfPagesToPngsViaBrowser(buffer, 30);
      const outDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
      const font = await outDoc.embedFont(StandardFonts.Helvetica);
      const pdfPages = outDoc.getPages();

      for (let i = 0; i < renderedPages.length; i++) {
        const rp = renderedPages[i];
        onProgress?.(20 + Math.round(((i + 1) / renderedPages.length) * 75));
        const { data } = await worker.recognize(rp.pngBuffer, {}, { text: true, blocks: true });
        extractedPages.push(data.text?.trim() || '');

        const pdfPage = pdfPages[i];
        if (pdfPage && Array.isArray(data.words)) {
          const { width, height } = pdfPage.getSize();
          const scaleX = width / Math.max(1, rp.imgWidth);
          const scaleY = height / Math.max(1, rp.imgHeight);
          for (const w of data.words) {
            const wordText = (w.text || '').replace(/[^\x20-\x7E]/g, ' ').trim();
            if (!wordText || !w.bbox) continue;
            const x = w.bbox.x0 * scaleX;
            const boxH = Math.max(6, (w.bbox.y1 - w.bbox.y0) * scaleY);
            const y = height - w.bbox.y1 * scaleY;
            pdfPage.drawText(wordText, {
              x,
              y,
              size: Math.min(48, boxH * 0.85),
              font,
              color: rgb(0, 0, 0),
              opacity: 0,
            });
          }
        }
      }

      const outBytes = await outDoc.save();
      return {
        buffer: Buffer.from(outBytes),
        text: extractedPages.map((t, idx) => `--- Page ${idx + 1} ---\n${t}`).join('\n\n').trim(),
        pageCount: renderedPages.length,
        engine: 'tesseract-js',
      };
    }

    // Single image -> searchable PDF
    const norm = await normalizeImageToPngIfNeeded(buffer, sig);
    onProgress?.(40);
    const { data } = await worker.recognize(norm.buffer, {}, { text: true, blocks: true });
    onProgress?.(85);

    const outDoc = await PDFDocument.create();
    const img = norm.sig === 'png' ? await outDoc.embedPng(norm.buffer) : await outDoc.embedJpg(norm.buffer);
    const page = outDoc.addPage([img.width, img.height]);
    page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
    const font = await outDoc.embedFont(StandardFonts.Helvetica);

    if (Array.isArray(data.words)) {
      for (const w of data.words) {
        const wordText = (w.text || '').replace(/[^\x20-\x7E]/g, ' ').trim();
        if (!wordText || !w.bbox) continue;
        const boxH = Math.max(6, w.bbox.y1 - w.bbox.y0);
        page.drawText(wordText, {
          x: w.bbox.x0,
          y: img.height - w.bbox.y1,
          size: Math.min(48, boxH * 0.85),
          font,
          color: rgb(0, 0, 0),
          opacity: 0,
        });
      }
    }

    const outBytes = await outDoc.save();
    return {
      buffer: Buffer.from(outBytes),
      text: (data.text || '').trim(),
      pageCount: 1,
      engine: 'tesseract-js',
    };
  } finally {
    await worker.terminate().catch(() => {});
  }
}
