import { PDFDocument, StandardFonts, rgb, degrees } from '@cantoo/pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, PageBreak, ImageRun } from 'docx';
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 2)} ${sizes[i]}`;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function hexToRgb(hex) {
  const clean = String(hex || '#10b981').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return rgb(r, g, b);
}

export function parsePageRanges(rangeStr, totalPages) {
  const trimmed = String(rangeStr || '').trim();
  if (!trimmed) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = new Set();
  for (const part of trimmed.split(',')) {
    const token = part.trim();
    if (!token) continue;
    if (token.includes('-')) {
      const [startRaw, endRaw] = token.split('-').map((s) => parseInt(s.trim(), 10));
      if (!Number.isNaN(startRaw) && !Number.isNaN(endRaw)) {
        const start = Math.max(1, Math.min(startRaw, endRaw));
        const end = Math.min(totalPages, Math.max(startRaw, endRaw));
        for (let p = start; p <= end; p++) pages.add(p);
      }
    } else {
      const p = parseInt(token, 10);
      if (!Number.isNaN(p) && p >= 1 && p <= totalPages) pages.add(p);
    }
  }
  return Array.from(pages).sort((a, b) => a - b);
}

export async function loadPdfDocument(arrayBuffer) {
  const copy = new Uint8Array(arrayBuffer).slice();
  return await pdfjsLib.getDocument({ data: copy }).promise;
}

export async function renderPdfPage(pdfDoc, pageNumber, scale = 1.5, mime = 'image/png', quality = 0.92) {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (mime === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  await page.render({ canvasContext: ctx, viewport }).promise;
  const dataUrl = canvas.toDataURL(mime, quality);
  return {
    pageNumber,
    width: canvas.width,
    height: canvas.height,
    pdfWidth: page.view[2] - page.view[0],
    pdfHeight: page.view[3] - page.view[1],
    dataUrl,
  };
}

export async function renderAllPdfThumbnails(arrayBuffer, scale = 0.6) {
  const pdfDoc = await loadPdfDocument(arrayBuffer);
  const pages = [];
  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const rendered = await renderPdfPage(pdfDoc, i, scale, 'image/png');
    pages.push({
      id: `page-${i}-${Math.random().toString(36).slice(2, 7)}`,
      sourcePageIndex: i - 1,
      rotation: 0,
      ...rendered,
    });
  }
  return { pdfDoc, pages };
}

async function dataUrlToUint8Array(dataUrl) {
  const res = await fetch(dataUrl);
  return new Uint8Array(await res.arrayBuffer());
}

async function fileToImageBytes(file) {
  const buffer = await file.arrayBuffer();
  const type = (file.type || '').toLowerCase();
  if (type === 'image/png' || type === 'image/jpeg' || type === 'image/jpg') {
    return { bytes: new Uint8Array(buffer), isPng: type === 'image/png' };
  }
  // Convert WebP or other browser-supported formats to PNG via canvas
  const blobUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = blobUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const pngUrl = canvas.toDataURL('image/png');
    return { bytes: await dataUrlToUint8Array(pngUrl), isPng: true };
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/**
 * Extract structured text lines per page from a pdfjs document.
 */
export async function extractStructuredPdfPages(pdfDoc) {
  const pagesText = [];

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = (content.items || []).filter((it) => typeof it.str === 'string' && it.str.trim().length > 0);

    // Sort top-to-bottom, left-to-right
    const mapped = items.map((it) => {
      const tx = it.transform || [1, 0, 0, 1, 0, 0];
      const fontSize = Math.max(8, Math.round(Math.hypot(tx[0], tx[1]) || it.height || 11));
      const x = tx[4];
      const yFromTop = viewport.height - tx[5];
      const fontName = (it.fontName || '').toLowerCase();
      const bold = fontName.includes('bold') || fontName.includes('black') || fontName.includes('heavy');
      const italic = fontName.includes('italic') || fontName.includes('oblique');
      return {
        str: it.str,
        x,
        y: yFromTop,
        width: it.width || it.str.length * (fontSize * 0.5),
        fontSize,
        bold,
        italic,
      };
    });

    mapped.sort((a, b) => (Math.abs(a.y - b.y) < 4 ? a.x - b.x : a.y - b.y));

    const lines = [];
    for (const item of mapped) {
      const lastLine = lines[lines.length - 1];
      if (lastLine && Math.abs(lastLine.y - item.y) <= Math.max(5, item.fontSize * 0.45)) {
        lastLine.items.push(item);
        lastLine.maxFontSize = Math.max(lastLine.maxFontSize, item.fontSize);
      } else {
        lines.push({
          y: item.y,
          x: item.x,
          maxFontSize: item.fontSize,
          items: [item],
        });
      }
    }

    const formattedLines = lines.map((line) => {
      line.items.sort((a, b) => a.x - b.x);
      let text = '';
      let prevEnd = null;
      for (const it of line.items) {
        if (prevEnd !== null && it.x - prevEnd > it.fontSize * 0.25 && !text.endsWith(' ')) {
          text += ' ';
        }
        text += it.str;
        prevEnd = it.x + it.width;
      }
      const avgBold = line.items.filter((i) => i.bold).length > line.items.length / 2;
      const avgItalic = line.items.filter((i) => i.italic).length > line.items.length / 2;
      return {
        text: text.trim(),
        x: line.items[0]?.x || 0,
        y: line.y,
        fontSize: line.maxFontSize,
        bold: avgBold,
        italic: avgItalic,
      };
    }).filter((l) => l.text.length > 0);

    pagesText.push({
      pageNumber: p,
      width: viewport.width,
      height: viewport.height,
      lines: formattedLines,
    });
  }

  return pagesText;
}

/**
 * Convert PDF -> Word (.docx)
 */
export async function convertPdfToDocx(file, { mode = 'text' } = {}, onProgress) {
  const buf = await file.arrayBuffer();
  const pdfDoc = await loadPdfDocument(buf);
  const children = [];

  if (mode === 'layout') {
    for (let p = 1; p <= pdfDoc.numPages; p++) {
      onProgress?.(Math.round((p / pdfDoc.numPages) * 90));
      const rendered = await renderPdfPage(pdfDoc, p, 1.8, 'image/png');
      const imgBytes = await dataUrlToUint8Array(rendered.dataUrl);
      const maxDocWidth = 580;
      const ratio = rendered.height / rendered.width;
      const width = maxDocWidth;
      const height = Math.round(maxDocWidth * ratio);

      children.push(
        new Paragraph({
          children: [
            new ImageRun({
              data: imgBytes,
              transformation: { width, height },
              type: 'png',
            }),
          ],
        })
      );
      if (p < pdfDoc.numPages) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
    }
  } else {
    const pages = await extractStructuredPdfPages(pdfDoc);
    pages.forEach((page, idx) => {
      onProgress?.(Math.round(((idx + 1) / pages.length) * 90));
      if (page.lines.length === 0) {
        children.push(new Paragraph({ children: [new TextRun({ text: '' })] }));
      } else {
        for (const line of page.lines) {
          let heading;
          if (line.fontSize >= 20) heading = HeadingLevel.HEADING_1;
          else if (line.fontSize >= 15.5) heading = HeadingLevel.HEADING_2;
          else if (line.fontSize >= 13.5 && line.bold) heading = HeadingLevel.HEADING_3;

          children.push(
            new Paragraph({
              heading,
              spacing: { after: 120 },
              children: [
                new TextRun({
                  text: line.text,
                  bold: line.bold,
                  italics: line.italic,
                  size: heading ? undefined : Math.min(48, Math.max(18, Math.round(line.fontSize * 1.8))),
                }),
              ],
            })
          );
        }
      }
      if (idx < pages.length - 1) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
    });
  }

  const doc = new Document({
    sections: [{ properties: {}, children }],
  });

  onProgress?.(98);
  const blob = await Packer.toBlob(doc);
  onProgress?.(100);
  return { blob, pageCount: pdfDoc.numPages };
}

/**
 * Convert PDF -> PowerPoint (.pptx)
 */
export async function convertPdfToPptx(file, { mode = 'visual' } = {}, onProgress) {
  const buf = await file.arrayBuffer();
  const pdfDoc = await loadPdfDocument(buf);
  const pagesText = await extractStructuredPdfPages(pdfDoc);

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
  const slideW = 13.333;
  const slideH = 7.5;

  for (let i = 1; i <= pdfDoc.numPages; i++) {
    onProgress?.(Math.round((i / pdfDoc.numPages) * 90));
    const slide = pptx.addSlide();
    const pageMeta = pagesText[i - 1];
    const notesText = pageMeta?.lines?.map((l) => l.text).join('\n') || '';
    if (notesText) {
      slide.addNotes(notesText);
    }

    if (mode === 'editable' && pageMeta) {
      slide.background = { color: 'FFFFFF' };
      const pw = pageMeta.width || 612;
      const ph = pageMeta.height || 792;
      // Fit PDF page inside 13.333 x 7.5 preserving aspect ratio
      const scale = Math.min(slideW / pw, slideH / ph);
      const offsetX = (slideW - pw * scale) / 2;
      const offsetY = (slideH - ph * scale) / 2;

      for (const line of pageMeta.lines) {
        const x = Math.max(0.2, offsetX + line.x * scale);
        const y = Math.max(0.15, Math.min(slideH - 0.4, offsetY + (line.y - line.fontSize) * scale));
        const w = Math.max(2, slideW - x - 0.3);
        const h = Math.max(0.32, line.fontSize * scale * 1.6);
        slide.addText(line.text, {
          x,
          y,
          w,
          h,
          fontSize: Math.max(8, Math.min(36, Math.round(line.fontSize * 0.85))),
          bold: line.bold,
          italic: line.italic,
          color: '18181B',
          fontFace: 'Arial',
        });
      }
    } else {
      slide.background = { color: '0F172A' };
      const rendered = await renderPdfPage(pdfDoc, i, 2.0, 'image/png');
      const imgAspect = rendered.width / rendered.height;
      const slideAspect = slideW / slideH;
      let w = slideW;
      let h = slideH;
      let x = 0;
      let y = 0;
      if (imgAspect > slideAspect) {
        h = slideW / imgAspect;
        y = (slideH - h) / 2;
      } else {
        w = slideH * imgAspect;
        x = (slideW - w) / 2;
      }
      slide.addImage({
        data: rendered.dataUrl,
        x,
        y,
        w,
        h,
      });
    }
  }

  onProgress?.(98);
  const arrayBuffer = await pptx.write({ outputType: 'arraybuffer' });
  onProgress?.(100);
  return {
    blob: new Blob([arrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    }),
    slideCount: pdfDoc.numPages,
  };
}

/**
 * Merge multiple PDFs into one.
 */
export async function mergePdfFiles(files, onProgress) {
  const merged = await PDFDocument.create();
  let totalPages = 0;
  for (let i = 0; i < files.length; i++) {
    onProgress?.(Math.round((i / files.length) * 90));
    const buf = await files[i].arrayBuffer();
    const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
    const pages = await merged.copyPages(doc, doc.getPageIndices());
    pages.forEach((p) => merged.addPage(p));
    totalPages += pages.length;
  }
  const bytes = await merged.save();
  onProgress?.(100);
  return { blob: new Blob([bytes], { type: 'application/pdf' }), totalPages };
}

/**
 * Split or extract pages from a PDF.
 */
export async function splitOrExtractPdf(file, { mode = 'extract', rangesText = '', selectedPages = [] }, onProgress) {
  const buf = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();

  if (mode === 'split-each') {
    const zip = new JSZip();
    for (let i = 0; i < totalPages; i++) {
      onProgress?.(Math.round(((i + 1) / totalPages) * 90));
      const single = await PDFDocument.create();
      const [copied] = await single.copyPages(srcDoc, [i]);
      single.addPage(copied);
      const bytes = await single.save();
      zip.file(`page-${String(i + 1).padStart(3, '0')}.pdf`, bytes);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    onProgress?.(100);
    return { blob: zipBlob, isZip: true, count: totalPages };
  }

  let targetPages = selectedPages.length > 0
    ? [...selectedPages].sort((a, b) => a - b)
    : parsePageRanges(rangesText, totalPages);

  targetPages = targetPages.filter((p) => p >= 1 && p <= totalPages);
  if (targetPages.length === 0) {
    throw new Error('Select at least one valid page to extract.');
  }

  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(
    srcDoc,
    targetPages.map((p) => p - 1)
  );
  copied.forEach((p) => outDoc.addPage(p));
  const bytes = await outDoc.save();
  onProgress?.(100);
  return { blob: new Blob([bytes], { type: 'application/pdf' }), isZip: false, count: targetPages.length };
}

/**
 * Compress a PDF using lossless object streams or quality-tuned JPEG re-encoding.
 */
export async function compressPdfFile(file, preset = 'balanced', onProgress) {
  const buf = await file.arrayBuffer();

  if (preset === 'lossless') {
    onProgress?.(50);
    const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
    doc.setTitle('');
    doc.setProducer('PDF Converter');
    const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false });
    onProgress?.(100);
    return { blob: new Blob([bytes], { type: 'application/pdf' }) };
  }

  const scale = preset === 'extreme' ? 1.05 : 1.45;
  const quality = preset === 'extreme' ? 0.52 : 0.75;
  const pdfJsDoc = await loadPdfDocument(buf);
  const outDoc = await PDFDocument.create();

  for (let p = 1; p <= pdfJsDoc.numPages; p++) {
    onProgress?.(Math.round((p / pdfJsDoc.numPages) * 90));
    const rendered = await renderPdfPage(pdfJsDoc, p, scale, 'image/jpeg', quality);
    const jpgBytes = await dataUrlToUint8Array(rendered.dataUrl);
    const jpgImage = await outDoc.embedJpg(jpgBytes);
    const page = outDoc.addPage([rendered.pdfWidth, rendered.pdfHeight]);
    page.drawImage(jpgImage, {
      x: 0,
      y: 0,
      width: rendered.pdfWidth,
      height: rendered.pdfHeight,
    });
  }

  const bytes = await outDoc.save({ useObjectStreams: true });
  onProgress?.(100);
  return { blob: new Blob([bytes], { type: 'application/pdf' }) };
}

/**
 * Images -> PDF
 */
export async function imagesToPdf(files, { pageSize = 'fit', orientation = 'auto', margin = 20 } = {}, onProgress) {
  const pdfDoc = await PDFDocument.create();

  const PAGE_SIZES = {
    a4: [595.28, 841.89],
    letter: [612, 792],
  };

  for (let i = 0; i < files.length; i++) {
    onProgress?.(Math.round(((i + 1) / files.length) * 90));
    const { bytes, isPng } = await fileToImageBytes(files[i]);
    const image = isPng ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
    const imgW = image.width;
    const imgH = image.height;

    if (pageSize === 'fit') {
      const page = pdfDoc.addPage([imgW + margin * 2, imgH + margin * 2]);
      page.drawImage(image, { x: margin, y: margin, width: imgW, height: imgH });
    } else {
      let [pw, ph] = PAGE_SIZES[pageSize] || PAGE_SIZES.a4;
      const isLandscape =
        orientation === 'landscape' || (orientation === 'auto' && imgW > imgH);
      if (isLandscape && pw < ph) [pw, ph] = [ph, pw];
      if (!isLandscape && pw > ph) [pw, ph] = [ph, pw];

      const page = pdfDoc.addPage([pw, ph]);
      const availW = Math.max(20, pw - margin * 2);
      const availH = Math.max(20, ph - margin * 2);
      const ratio = Math.min(availW / imgW, availH / imgH);
      const drawW = imgW * ratio;
      const drawH = imgH * ratio;
      page.drawImage(image, {
        x: (pw - drawW) / 2,
        y: (ph - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
  }

  const bytes = await pdfDoc.save();
  onProgress?.(100);
  return { blob: new Blob([bytes], { type: 'application/pdf' }), pageCount: files.length };
}

/**
 * PDF -> Images + ZIP
 */
export async function pdfToImagesZip(file, { format = 'png', scale = 2, rangesText = '' } = {}, onProgress) {
  const buf = await file.arrayBuffer();
  const pdfDoc = await loadPdfDocument(buf);
  const pages = parsePageRanges(rangesText, pdfDoc.numPages);
  const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const ext = format === 'jpg' ? 'jpg' : 'png';

  const zip = new JSZip();
  const images = [];

  for (let i = 0; i < pages.length; i++) {
    const pageNum = pages[i];
    onProgress?.(Math.round(((i + 1) / pages.length) * 90));
    const rendered = await renderPdfPage(pdfDoc, pageNum, scale, mime, 0.92);
    const bytes = await dataUrlToUint8Array(rendered.dataUrl);
    const blob = new Blob([bytes], { type: mime });
    const filename = `page-${String(pageNum).padStart(3, '0')}.${ext}`;
    zip.file(filename, bytes);
    images.push({ pageNumber: pageNum, dataUrl: rendered.dataUrl, blob, filename });
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  onProgress?.(100);
  return { images, zipBlob };
}

/**
 * Add Watermark to PDF
 */
export async function addWatermarkToPdf(
  file,
  { text = 'CONFIDENTIAL', opacity = 0.25, fontSize = 52, color = '#10b981', rotation = -35, position = 'center', rangesText = '' } = {}
) {
  const buf = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();
  const targetSet = new Set(parsePageRanges(rangesText, pages.length));
  const rgbColor = hexToRgb(color);

  pages.forEach((page, idx) => {
    if (!targetSet.has(idx + 1)) return;
    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(text, fontSize);

    if (position === 'tile') {
      for (let x = -width * 0.2; x < width * 1.1; x += Math.max(180, textWidth + 70)) {
        for (let y = 40; y < height; y += 160) {
          page.drawText(text, {
            x,
            y,
            size: fontSize * 0.65,
            font,
            color: rgbColor,
            opacity,
            rotate: degrees(rotation),
          });
        }
      }
    } else {
      const rad = (rotation * Math.PI) / 180;
      const cx = width / 2;
      const cy = position === 'top' ? height * 0.82 : position === 'bottom' ? height * 0.18 : height / 2;
      const dx = (textWidth / 2) * Math.cos(rad);
      const dy = (textWidth / 2) * Math.sin(rad);
      page.drawText(text, {
        x: cx - dx,
        y: cy - dy,
        size: fontSize,
        font,
        color: rgbColor,
        opacity,
        rotate: degrees(rotation),
      });
    }
  });

  const bytes = await pdfDoc.save();
  return new Blob([bytes], { type: 'application/pdf' });
}

/**
 * Add Page Numbers to PDF
 */
export async function addPageNumbersToPdf(
  file,
  { format = 'Page {n} of {total}', position = 'bottom-center', startAt = 1, fontSize = 11, color = '#18181b', margin = 24 } = {}
) {
  const buf = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();
  const total = pages.length;
  const rgbColor = hexToRgb(color);

  pages.forEach((page, idx) => {
    const { width, height } = page.getSize();
    const num = startAt + idx;
    const label = format
      .replace(/\{n\}/g, String(num))
      .replace(/\{total\}/g, String(total + startAt - 1));
    const textW = font.widthOfTextAtSize(label, fontSize);

    const isTop = position.startsWith('top');
    const y = isTop ? height - margin - fontSize : margin;
    let x = (width - textW) / 2;
    if (position.endsWith('left')) x = margin;
    if (position.endsWith('right')) x = width - margin - textW;

    page.drawText(label, { x, y, size: fontSize, font, color: rgbColor });
  });

  const bytes = await pdfDoc.save();
  return new Blob([bytes], { type: 'application/pdf' });
}

/**
 * Apply interactive Editor / Sign operations (page order, rotation, annotations, signatures, images, redactions).
 */
export async function exportEditedPdf(fileBuffer, pageConfigs, annotationsByPageId) {
  const srcDoc = await PDFDocument.load(fileBuffer, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const fontRegular = await outDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await outDoc.embedFont(StandardFonts.HelveticaBold);

  const imageCache = new Map();
  async function embedDataUrlImage(dataUrl) {
    if (imageCache.has(dataUrl)) return imageCache.get(dataUrl);
    const bytes = await dataUrlToUint8Array(dataUrl);
    const isPng = dataUrl.startsWith('data:image/png');
    const embedded = isPng ? await outDoc.embedPng(bytes) : await outDoc.embedJpg(bytes);
    imageCache.set(dataUrl, embedded);
    return embedded;
  }

  for (const pageCfg of pageConfigs) {
    const [copiedPage] = await outDoc.copyPages(srcDoc, [pageCfg.sourcePageIndex]);
    const origRot = copiedPage.getRotation()?.angle || 0;
    const targetRot = (origRot + (pageCfg.rotation || 0)) % 360;
    if (pageCfg.rotation) {
      copiedPage.setRotation(degrees(targetRot));
    }
    outDoc.addPage(copiedPage);

    const { width, height } = copiedPage.getSize();
    const annotations = annotationsByPageId[pageCfg.id] || [];

    for (const ann of annotations) {
      if (ann.type === 'text') {
        const x = ann.x * width;
        const size = Math.max(8, (ann.fontSize || 16) * (width / 700));
        const y = height - ann.y * height - size;
        const lines = String(ann.text || '').split('\n');
        lines.forEach((line, lIdx) => {
          copiedPage.drawText(line, {
            x,
            y: y - lIdx * (size * 1.25),
            size,
            font: ann.bold ? fontBold : fontRegular,
            color: hexToRgb(ann.color || '#111827'),
          });
        });
      } else if (ann.type === 'highlight') {
        const x = ann.x * width;
        const w = ann.w * width;
        const h = ann.h * height;
        const y = height - ann.y * height - h;
        copiedPage.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          color: hexToRgb(ann.color || '#facc15'),
          opacity: 0.35,
        });
      } else if (ann.type === 'redact') {
        const x = ann.x * width;
        const w = ann.w * width;
        const h = ann.h * height;
        const y = height - ann.y * height - h;
        copiedPage.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          color: rgb(0, 0, 0),
          opacity: 1,
        });
      } else if (ann.type === 'rect') {
        const x = ann.x * width;
        const w = ann.w * width;
        const h = ann.h * height;
        const y = height - ann.y * height - h;
        copiedPage.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          borderColor: hexToRgb(ann.color || '#10b981'),
          borderWidth: Math.max(1, (ann.strokeWidth || 2.5) * (width / 700)),
          color: ann.fill ? hexToRgb(ann.fill) : undefined,
          opacity: ann.fill ? 0.2 : undefined,
        });
      } else if (ann.type === 'circle') {
        const w = ann.w * width;
        const h = ann.h * height;
        const cx = ann.x * width + w / 2;
        const cy = height - ann.y * height - h / 2;
        copiedPage.drawEllipse({
          x: cx,
          y: cy,
          xScale: Math.max(2, w / 2),
          yScale: Math.max(2, h / 2),
          borderColor: hexToRgb(ann.color || '#10b981'),
          borderWidth: Math.max(1, (ann.strokeWidth || 2.5) * (width / 700)),
          color: ann.fill ? hexToRgb(ann.fill) : undefined,
          opacity: ann.fill ? 0.2 : undefined,
        });
      } else if (ann.type === 'line') {
        const startX = ann.x * width;
        const startY = height - ann.y * height;
        const endX = (ann.x2 ?? ann.x + 0.1) * width;
        const endY = height - (ann.y2 ?? ann.y) * height;
        copiedPage.drawLine({
          start: { x: startX, y: startY },
          end: { x: endX, y: endY },
          thickness: Math.max(1.5, (ann.strokeWidth || 3) * (width / 700)),
          color: hexToRgb(ann.color || '#10b981'),
        });
      } else if (ann.type === 'draw' && Array.isArray(ann.points) && ann.points.length > 1) {
        const strokeCol = hexToRgb(ann.color || '#10b981');
        const thickness = Math.max(1.5, (ann.strokeWidth || 3) * (width / 700));
        for (let i = 1; i < ann.points.length; i++) {
          const p0 = ann.points[i - 1];
          const p1 = ann.points[i];
          copiedPage.drawLine({
            start: { x: p0.x * width, y: height - p0.y * height },
            end: { x: p1.x * width, y: height - p1.y * height },
            thickness,
            color: strokeCol,
          });
        }
      } else if ((ann.type === 'image' || ann.type === 'signature') && ann.dataUrl) {
        const img = await embedDataUrlImage(ann.dataUrl);
        const x = ann.x * width;
        const w = ann.w * width;
        const h = ann.h * height;
        const y = height - ann.y * height - h;
        copiedPage.drawImage(img, { x, y, width: w, height: h });
      }
    }
  }

  const bytes = await outDoc.save();
  return new Blob([bytes], { type: 'application/pdf' });
}
