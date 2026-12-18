import fs from 'fs/promises';
import path from 'path';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { XMLParser } from 'fast-xml-parser';
import { PDFDocument } from '@cantoo/pdf-lib';
import puppeteer from 'puppeteer-core';
import { detectFileSignature, runSafeBinary, detectBinary } from '../utils/security.js';

const EMU_PER_INCH = 914400;

const BROWSER_CANDIDATES = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].filter(Boolean);

export async function findBrowserExecutable() {
  for (const candidate of BROWSER_CANDIDATES) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // continue
    }
  }
  return null;
}

export async function withHeadlessPage(fn) {
  const executablePath = await findBrowserExecutable();
  if (!executablePath) {
    throw new Error('No Chromium/Edge executable found for HTML-to-PDF rendering.');
  }
  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    return await fn(page);
  } finally {
    await browser.close();
  }
}

export async function detectOfficeBinary() {
  return await detectBinary(['soffice', 'libreoffice', 'C:\\Program Files\\LibreOffice\\program\\soffice.exe']);
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function asArray(val) {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function getMimeFromPath(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.webp') return 'image/webp';
  return 'application/octet-stream';
}

export async function loadZipSafely(buffer, label = 'archive') {
  try {
    return await JSZip.loadAsync(buffer);
  } catch (err) {
    const eocdSig = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
    const idx = buffer.lastIndexOf(eocdSig);
    if (idx > 0 && idx + 22 <= buffer.length) {
      const commentLen = buffer.readUInt16LE(idx + 20);
      const exactEnd = idx + 22 + commentLen;
      if (exactEnd <= buffer.length) {
        try {
          return await JSZip.loadAsync(buffer.subarray(0, exactEnd));
        } catch {
          // continue to clear error
        }
      }
    }
    throw new Error(`Invalid or corrupted ${label} file (${err.message || 'missing ZIP End of Central Directory'}).`);
  }
}

function stripRtfToText(rtf) {
  return rtf
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\line/g, '\n')
    .replace(/\\tab/g, '\t')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\{\\\*?[^{}]*\}/g, '')
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function renderHtmlToPdfBuffer(bodyHtml, pageSize = 'A4') {
  const validSize = ['A4', 'Letter', 'Legal'].includes(pageSize) ? pageSize : 'A4';
  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${validSize}; margin: 20mm 18mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Inter, Arial, sans-serif; color: #18181b; font-size: 11pt; line-height: 1.55; margin: 0; word-wrap: break-word; }
    h1, h2, h3, h4 { color: #09090b; margin: 1.1em 0 0.45em; line-height: 1.25; page-break-after: avoid; }
    h1 { font-size: 20pt; border-bottom: 1.5px solid #e4e4e7; padding-bottom: 4pt; }
    h2 { font-size: 15pt; }
    h3 { font-size: 12.5pt; }
    p { margin: 0 0 0.7em; }
    table { width: 100%; border-collapse: collapse; margin: 1em 0; font-size: 10pt; page-break-inside: avoid; }
    th, td { border: 1px solid #d4d4d8; padding: 6pt 8pt; text-align: left; vertical-align: top; }
    th { background: #f4f4f5; font-weight: 600; }
    img { max-width: 100%; height: auto; display: block; margin: 0.75em 0; }
    pre { padding: 8pt; background: #f4f4f5; border-radius: 4px; font-family: Consolas, monospace; font-size: 9pt; white-space: pre-wrap; }
  </style>
</head>
<body>${bodyHtml || '<p>(Empty document)</p>'}</body>
</html>`;

  const pdfBytes = await withHeadlessPage(async (page) => {
    await page.setContent(html, { waitUntil: 'load' });
    return await page.pdf({
      format: validSize,
      printBackground: true,
      margin: { top: '20mm', right: '18mm', bottom: '20mm', left: '18mm' },
    });
  });

  return Buffer.from(pdfBytes);
}

async function tryLibreOfficeConvert(inputBuffer, ext, jobDir) {
  const soffice = await detectOfficeBinary();
  if (!soffice || !jobDir) return null;
  const inFile = path.join(jobDir, `input${ext}`);
  await fs.writeFile(inFile, inputBuffer);
  await runSafeBinary(soffice, ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', jobDir, inFile]);
  const outFile = path.join(jobDir, 'input.pdf');
  try {
    return await fs.readFile(outFile);
  } catch {
    return null;
  }
}

export async function processWordToPdf(buffer, options = {}, jobDir = null) {
  const pageSize = ['A4', 'Letter', 'Legal'].includes(options.pageSize) ? options.pageSize : 'A4';
  const sig = detectFileSignature(buffer);

  if (sig === 'pdf') return { buffer, warnings: ['File was already a PDF.'] };
  if (sig === 'html') {
    return { buffer: await renderHtmlToPdfBuffer(buffer.toString('utf8'), pageSize), warnings: [] };
  }
  if (sig === 'rtf') {
    const loBuf = await tryLibreOfficeConvert(buffer, '.rtf', jobDir);
    if (loBuf) return { buffer: loBuf, engine: 'libreoffice' };
    const plain = stripRtfToText(buffer.toString('utf8'));
    const html = plain.split(/\r?\n/).map((line) => `<p>${escapeHtml(line) || '&nbsp;'}</p>`).join('');
    return { buffer: await renderHtmlToPdfBuffer(html, pageSize) };
  }
  if (sig === 'text') {
    return { buffer: await renderHtmlToPdfBuffer(`<pre>${escapeHtml(buffer.toString('utf8'))}</pre>`, pageSize) };
  }
  if (sig !== 'zip') {
    throw new Error('Unsupported document format for Word to PDF.');
  }

  const zip = await loadZipSafely(buffer, 'Word (.docx)');
  if (!zip.file('word/document.xml')) {
    return await processZipToPdf(buffer, options, jobDir);
  }

  const loBuf = await tryLibreOfficeConvert(buffer, '.docx', jobDir);
  if (loBuf) return { buffer: loBuf, engine: 'libreoffice' };

  const result = await mammoth.convertToHtml(
    { buffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        const imgBuffer = await image.read();
        return { src: `data:${image.contentType};base64,${imgBuffer.toString('base64')}` };
      }),
    }
  );
  return { buffer: await renderHtmlToPdfBuffer(result.value, pageSize), engine: 'mammoth-chromium' };
}

function extractColor(fillObj) {
  if (!fillObj) return null;
  const solid = fillObj['a:solidFill'];
  if (!solid) return null;
  const srgb = solid['a:srgbClr']?.['@_val'];
  if (srgb) return `#${srgb}`;
  const scheme = solid['a:schemeClr']?.['@_val'];
  const map = { bg1: '#ffffff', lt1: '#ffffff', tx1: '#111827', dk1: '#111827', accent1: '#10b981', accent2: '#3b82f6' };
  return scheme ? map[scheme] || null : null;
}

function renderTextBody(txBody) {
  if (!txBody) return '';
  return asArray(txBody['a:p'])
    .map((p) => {
      const pPr = p['a:pPr'] || {};
      const alignMap = { l: 'left', ctr: 'center', r: 'right', just: 'justify' };
      const textAlign = alignMap[pPr['@_algn']] || 'left';
      const hasBullet = Boolean(pPr['a:buChar'] || pPr['a:buAutoNum']);
      const allRuns = [...asArray(p['a:r']), ...asArray(p['a:fld'])];
      let spans = '';
      for (const r of allRuns) {
        const txt = r['a:t'];
        if (txt === undefined || txt === null) continue;
        const str = typeof txt === 'object' ? txt['#text'] ?? '' : String(txt);
        if (!str) continue;
        const rPr = r['a:rPr'] || {};
        const sz = rPr['@_sz'] ? Number(rPr['@_sz']) / 100 : 16;
        const bold = rPr['@_b'] === '1' || rPr['@_b'] === 'true';
        const color = extractColor(rPr) || '#111827';
        spans += `<span style="font-size:${sz}pt;color:${color};${bold ? 'font-weight:700;' : ''}">${escapeHtml(str)}</span>`;
      }
      return `<div style="text-align:${textAlign};margin-bottom:4px;">${hasBullet ? '• ' : ''}${spans || '&nbsp;'}</div>`;
    })
    .join('');
}

export async function processPptToPdf(buffer, options = {}, jobDir = null) {
  const zip = await loadZipSafely(buffer, 'PowerPoint (.pptx)');
  if (!zip.file('ppt/presentation.xml')) {
    return await processZipToPdf(buffer, options, jobDir);
  }

  const loBuf = await tryLibreOfficeConvert(buffer, '.pptx', jobDir);
  if (loBuf) return { buffer: loBuf, engine: 'libreoffice' };

  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
  const presXmlText = await zip.file('ppt/presentation.xml')?.async('string');
  const presXml = parser.parse(presXmlText)['p:presentation'] || {};
  const sldSz = presXml['p:sldSz'] || {};
  const slideWidthIn = sldSz['@_cx'] ? Number(sldSz['@_cx']) / EMU_PER_INCH : 13.333;
  const slideHeightIn = sldSz['@_cy'] ? Number(sldSz['@_cy']) / EMU_PER_INCH : 7.5;
  const slideWidthPx = Math.round(slideWidthIn * 96);
  const slideHeightPx = Math.round(slideHeightIn * 96);

  const presRelsText = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string');
  const relMap = new Map();
  if (presRelsText) {
    for (const rel of asArray(parser.parse(presRelsText).Relationships?.Relationship)) {
      if (rel['@_Id'] && rel['@_Target']) {
        const target = rel['@_Target'].replace(/^\/?/, '');
        relMap.set(rel['@_Id'], target.startsWith('ppt/') ? target : `ppt/${target}`);
      }
    }
  }

  let slidePaths = asArray(presXml['p:sldIdLst']?.['p:sldId']).map((s) => relMap.get(s['@_r:id'])).filter(Boolean);
  if (slidePaths.length === 0) {
    slidePaths = Object.keys(zip.files).filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p)).sort();
  }

  const slidesHtml = [];
  for (const slidePath of slidePaths) {
    const xmlText = await zip.file(slidePath)?.async('string');
    if (!xmlText) continue;
    const slideName = path.basename(slidePath);
    const relsText = await zip.file(`ppt/slides/_rels/${slideName}.rels`)?.async('string');
    const slideRelMap = new Map();
    if (relsText) {
      for (const rel of asArray(parser.parse(relsText).Relationships?.Relationship)) {
        if (rel['@_Id'] && rel['@_Target']) {
          slideRelMap.set(rel['@_Id'], path.posix.normalize(path.posix.join('ppt/slides', rel['@_Target'])));
        }
      }
    }
    const cSld = parser.parse(xmlText)['p:sld']?.['p:cSld'] || {};
    const bgColor = extractColor(cSld['p:bg']?.['p:bgPr']) || '#ffffff';
    const spTree = cSld['p:spTree'] || {};
    const elements = [];

    for (const sp of asArray(spTree['p:sp'])) {
      const xfrm = sp['p:spPr']?.['a:xfrm'];
      const xPx = xfrm?.['a:off'] ? (Number(xfrm['a:off']['@_x'] || 0) / EMU_PER_INCH) * 96 : 48;
      const yPx = xfrm?.['a:off'] ? (Number(xfrm['a:off']['@_y'] || 0) / EMU_PER_INCH) * 96 : 48;
      const wPx = xfrm?.['a:ext'] ? (Number(xfrm['a:ext']['@_cx'] || 0) / EMU_PER_INCH) * 96 : slideWidthPx - 96;
      const hPx = xfrm?.['a:ext'] ? (Number(xfrm['a:ext']['@_cy'] || 0) / EMU_PER_INCH) * 96 : 120;
      const html = renderTextBody(sp['p:txBody']);
      const fill = extractColor(sp['p:spPr']);
      if (!html && !fill) continue;
      elements.push(
        `<div style="position:absolute;left:${xPx}px;top:${yPx}px;width:${wPx}px;height:${hPx}px;${fill ? `background:${fill};` : ''}padding:6px 10px;overflow:hidden;">${html}</div>`
      );
    }

    for (const pic of asArray(spTree['p:pic'])) {
      const embedId = pic['p:blipFill']?.['a:blip']?.['@_r:embed'];
      const mediaPath = embedId ? slideRelMap.get(embedId) : null;
      const mediaFile = mediaPath ? zip.file(mediaPath) : null;
      if (!mediaFile) continue;
      const imgBuf = await mediaFile.async('nodebuffer');
      const dataUri = `data:${getMimeFromPath(mediaPath)};base64,${imgBuf.toString('base64')}`;
      const xfrm = pic['p:spPr']?.['a:xfrm'];
      const xPx = xfrm?.['a:off'] ? (Number(xfrm['a:off']['@_x'] || 0) / EMU_PER_INCH) * 96 : 0;
      const yPx = xfrm?.['a:off'] ? (Number(xfrm['a:off']['@_y'] || 0) / EMU_PER_INCH) * 96 : 0;
      const wPx = xfrm?.['a:ext'] ? (Number(xfrm['a:ext']['@_cx'] || 0) / EMU_PER_INCH) * 96 : 320;
      const hPx = xfrm?.['a:ext'] ? (Number(xfrm['a:ext']['@_cy'] || 0) / EMU_PER_INCH) * 96 : 240;
      elements.push(`<img src="${dataUri}" style="position:absolute;left:${xPx}px;top:${yPx}px;width:${wPx}px;height:${hPx}px;object-fit:contain;" />`);
    }

    slidesHtml.push(
      `<section style="position:relative;width:${slideWidthPx}px;height:${slideHeightPx}px;background:${bgColor};overflow:hidden;page-break-after:always;">${elements.join('')}</section>`
    );
  }

  if (slidesHtml.length === 0) throw new Error('No readable slides found in this PPTX file.');

  const pdfBytes = await withHeadlessPage(async (page) => {
    await page.setViewport({ width: slideWidthPx, height: slideHeightPx });
    await page.setContent(
      `<!DOCTYPE html><html><head><style>@page{size:${slideWidthIn}in ${slideHeightIn}in;margin:0}body{margin:0;font-family:Inter,Arial,sans-serif;}section:last-child{page-break-after:auto!important;}</style></head><body>${slidesHtml.join('')}</body></html>`,
      { waitUntil: 'load' }
    );
    return await page.pdf({ width: `${slideWidthIn}in`, height: `${slideHeightIn}in`, printBackground: true });
  });

  return { buffer: Buffer.from(pdfBytes), slideCount: slidesHtml.length, engine: 'pptx-chromium' };
}

export async function processZipToPdf(buffer, options = {}, jobDir = null) {
  const pageSize = ['A4', 'Letter', 'Legal'].includes(options.pageSize) ? options.pageSize : 'A4';
  const zip = await loadZipSafely(buffer, 'ZIP');
  const entries = Object.values(zip.files)
    .filter((e) => !e.dir && !e.name.startsWith('__MACOSX/'))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (entries.length === 0) throw new Error('The ZIP archive is empty.');

  const mergedPdf = await PDFDocument.create();
  const convertedFiles = [];

  for (const entry of entries) {
    const ext = path.extname(entry.name).toLowerCase();
    const entryBuf = await entry.async('nodebuffer');
    if (!entryBuf || entryBuf.length === 0) continue;

    try {
      if (ext === '.pdf') {
        const doc = await PDFDocument.load(entryBuf, { ignoreEncryption: true });
        (await mergedPdf.copyPages(doc, doc.getPageIndices())).forEach((p) => mergedPdf.addPage(p));
        convertedFiles.push(entry.name);
      } else if (ext === '.docx') {
        const res = await processWordToPdf(entryBuf, { pageSize }, jobDir);
        const doc = await PDFDocument.load(res.buffer);
        (await mergedPdf.copyPages(doc, doc.getPageIndices())).forEach((p) => mergedPdf.addPage(p));
        convertedFiles.push(entry.name);
      } else if (ext === '.pptx') {
        const res = await processPptToPdf(entryBuf, options, jobDir);
        const doc = await PDFDocument.load(res.buffer);
        (await mergedPdf.copyPages(doc, doc.getPageIndices())).forEach((p) => mergedPdf.addPage(p));
        convertedFiles.push(entry.name);
      } else if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
        const img = ext === '.png' ? await mergedPdf.embedPng(entryBuf) : await mergedPdf.embedJpg(entryBuf);
        const page = mergedPdf.addPage([img.width + 40, img.height + 40]);
        page.drawImage(img, { x: 20, y: 20, width: img.width, height: img.height });
        convertedFiles.push(entry.name);
      } else if (ext === '.html' || ext === '.htm') {
        const pdfBuf = await renderHtmlToPdfBuffer(entryBuf.toString('utf8'), pageSize);
        const doc = await PDFDocument.load(pdfBuf);
        (await mergedPdf.copyPages(doc, doc.getPageIndices())).forEach((p) => mergedPdf.addPage(p));
        convertedFiles.push(entry.name);
      } else if (ext === '.txt' || ext === '.md') {
        const pdfBuf = await renderHtmlToPdfBuffer(`<h2>${escapeHtml(entry.name)}</h2><pre>${escapeHtml(entryBuf.toString('utf8'))}</pre>`, pageSize);
        const doc = await PDFDocument.load(pdfBuf);
        (await mergedPdf.copyPages(doc, doc.getPageIndices())).forEach((p) => mergedPdf.addPage(p));
        convertedFiles.push(entry.name);
      }
    } catch {
      // skip unconvertible entry inside archive
    }
  }

  if (convertedFiles.length === 0) {
    throw new Error('No convertible files found inside this ZIP archive (.pdf, .docx, .pptx, .png, .jpg, .html, .txt).');
  }

  return { buffer: Buffer.from(await mergedPdf.save()), convertedFiles };
}
