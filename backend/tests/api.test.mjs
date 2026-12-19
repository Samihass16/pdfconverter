import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';

import { startServer } from '../src/server.js';
import { env } from '../src/config/env.js';

let server;
let baseUrl;

async function makeSamplePdf(text = 'DocForge Automated Test PDF', pagesCount = 1) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 0; i < pagesCount; i++) {
    const p = doc.addPage([600, 800]);
    p.drawText(`${text} - Page ${i + 1}`, { x: 50, y: 720, size: 22, font, color: rgb(0.1, 0.1, 0.1) });
  }
  return Buffer.from(await doc.save());
}

async function makeSamplePngWithText(text = 'HELLO OCR 2026') {
  const { withHeadlessPage } = await import('../src/processors/officeProcessor.js');
  return await withHeadlessPage(async (page) => {
    await page.setViewport({ width: 520, height: 160 });
    await page.setContent(
      `<html><body style="margin:0;background:#fff;display:flex;align-items:center;justify-content:center;height:160px;font-family:Arial,sans-serif;font-size:36px;font-weight:700;color:#000;">${text}</body></html>`
    );
    return Buffer.from(await page.screenshot({ type: 'png' }));
  });
}

async function uploadAndRunJob(buffer, filename, tool, options = {}) {
  const createRes = await fetch(`${baseUrl}/api/uploads/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename, contentType: 'application/octet-stream', size: buffer.length, tool }),
  });
  assert.equal(createRes.status, 201, `uploads/create failed for ${tool}`);
  const { uploadId, uploadToken, uploadUrl, presigned } = await createRes.json();

  const targetUploadUrl = presigned ? uploadUrl : `${baseUrl}${uploadUrl}`;
  const uploadHeaders = presigned
    ? { 'Content-Type': 'application/octet-stream' }
    : { 'Content-Type': 'application/octet-stream', 'x-upload-token': uploadToken };

  const putRes = await fetch(targetUploadUrl, {
    method: 'PUT',
    headers: uploadHeaders,
    body: buffer,
  });
  assert.equal(putRes.status, 200, `upload PUT failed for ${tool}`);

  const jobRes = await fetch(`${baseUrl}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uploadId, uploadToken, tool, options }),
  });
  const jobJson = await jobRes.json();
  if (jobRes.status !== 202) {
    return { rejectedStatus: jobRes.status, error: jobJson.error };
  }

  let statusData;
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const sRes = await fetch(`${baseUrl}/api/jobs/${jobJson.id}`, {
      headers: { 'x-job-token': jobJson.downloadToken },
    });
    assert.equal(sRes.status, 200);
    statusData = await sRes.json();
    if (statusData.status === 'completed' || statusData.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 500));
  }
  return { ...jobJson, statusData };
}

async function runTests() {
  server = startServer(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Test server started at ${baseUrl}`);

  try {
    // 1. Health check
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.status, 'ok');
    assert.equal(health.maxFileSizeMb, env.maxFileSizeMb);
    console.log('PASS 1: /api/health', health.processors);

    // 2. Valid PDF compression & output verification
    const validPdf = await makeSamplePdf('Valid Compress Test', 2);
    const compJob = await uploadAndRunJob(validPdf, 'sample.pdf', 'compress-pdf', { preset: 'lossless' });
    assert.equal(compJob.statusData.status, 'completed');
    const dlComp = await fetch(`${baseUrl}/api/jobs/${compJob.id}/download?token=${compJob.downloadToken}`);
    assert.equal(dlComp.status, 200);
    const compBytes = Buffer.from(await dlComp.arrayBuffer());
    const reloadedComp = await PDFDocument.load(compBytes);
    assert.equal(reloadedComp.getPageCount(), 2);
    console.log('PASS 2: Valid PDF compression verified');

    // 3. Invalid & Corrupted PDF rejection
    const invalidRes = await uploadAndRunJob(Buffer.from('NOT A PDF AT ALL'), 'fake.pdf', 'compress-pdf');
    assert.equal(invalidRes.rejectedStatus, 400);
    const corruptPdf = Buffer.from('%PDF-1.7\n%corrupted_body_missing_xref');
    const corruptJob = await uploadAndRunJob(corruptPdf, 'corrupt.pdf', 'compress-pdf');
    assert.equal(corruptJob.statusData.status, 'failed');
    console.log('PASS 3: Invalid & corrupted PDFs properly rejected/failed');

    // 4. Oversized file (>25MB) limit rejection
    const bigRes = await fetch(`${baseUrl}/api/uploads/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'huge.pdf', size: (env.maxFileSizeMb + 2) * 1024 * 1024, tool: 'compress-pdf' }),
    });
    assert.equal(bigRes.status, 413);
    console.log('PASS 4: Oversized file limit enforced (413)');

    // 5. Password Protect + Wrong Password + Right Password Unlock
    const protJob = await uploadAndRunJob(validPdf, '../../evil/../../secret.pdf', 'protect-pdf', {
      userPassword: 'topsecret',
    });
    assert.equal(protJob.statusData.status, 'completed');
    // Verify sanitized filename (no path traversal)
    assert.ok(!protJob.statusData.outputFilename.includes('..'));
    const protBytes = Buffer.from(
      await (await fetch(`${baseUrl}/api/jobs/${protJob.id}/download?token=${protJob.downloadToken}`)).arrayBuffer()
    );
    await assert.rejects(() => PDFDocument.load(protBytes));

    const wrongUnlock = await uploadAndRunJob(protBytes, 'locked.pdf', 'unlock-pdf', { password: 'wrong' });
    assert.equal(wrongUnlock.statusData.status, 'failed');

    const rightUnlock = await uploadAndRunJob(protBytes, 'locked.pdf', 'unlock-pdf', { password: 'topsecret' });
    assert.equal(rightUnlock.statusData.status, 'completed');
    const unlockedBytes = Buffer.from(
      await (await fetch(`${baseUrl}/api/jobs/${rightUnlock.id}/download?token=${rightUnlock.downloadToken}`)).arrayBuffer()
    );
    assert.equal((await PDFDocument.load(unlockedBytes)).getPageCount(), 2);
    console.log('PASS 5: Protect, wrong-password rejection, unlock & path-traversal sanitization verified');

    // 6. Unauthorized download attempt & job deletion
    const noTokenRes = await fetch(`${baseUrl}/api/jobs/${protJob.id}/download`);
    assert.equal(noTokenRes.status, 401);
    const badTokenRes = await fetch(`${baseUrl}/api/jobs/${protJob.id}/download?token=invalidtoken`);
    assert.equal(badTokenRes.status, 403);
    const delRes = await fetch(`${baseUrl}/api/jobs/${protJob.id}`, {
      method: 'DELETE',
      headers: { 'x-job-token': protJob.downloadToken },
    });
    assert.equal(delRes.status, 200);
    const afterDelRes = await fetch(`${baseUrl}/api/jobs/${protJob.id}/download?token=${protJob.downloadToken}`);
    assert.equal(afterDelRes.status, 404);
    console.log('PASS 6: Unauthorized token rejection (401/403) & DELETE cleanup (404) verified');

    // 7. Word (.docx) -> PDF, PPTX -> PDF, PDF -> Word (.docx), ZIP -> PDF
    const doc = new Document({
      sections: [{ children: [new Paragraph({ children: [new TextRun({ text: 'DocForge Word Test', bold: true })] })] }],
    });
    const docxBuf = await Packer.toBuffer(doc);
    const wordJob = await uploadAndRunJob(docxBuf, 'report.docx', 'word-to-pdf', { pageSize: 'A4' });
    assert.equal(wordJob.statusData.status, 'completed');
    const wordPdfBytes = Buffer.from(
      await (await fetch(`${baseUrl}/api/jobs/${wordJob.id}/download?token=${wordJob.downloadToken}`)).arrayBuffer()
    );
    assert.ok((await PDFDocument.load(wordPdfBytes)).getPageCount() >= 1);

    const pptx = new PptxGenJS();
    pptx.addSlide().addText('DocForge Slide Test', { x: 1, y: 1, w: 8, h: 1, fontSize: 24 });
    const pptxBuf = await pptx.write({ outputType: 'nodebuffer' });
    const pptJob = await uploadAndRunJob(pptxBuf, 'slides.pptx', 'ppt-to-pdf');
    assert.equal(pptJob.statusData.status, 'completed');

    const pdfToWordJob = await uploadAndRunJob(validPdf, 'valid.pdf', 'pdf-to-word');
    assert.equal(pdfToWordJob.statusData.status, 'completed');
    const docxOut = Buffer.from(
      await (await fetch(`${baseUrl}/api/jobs/${pdfToWordJob.id}/download?token=${pdfToWordJob.downloadToken}`)).arrayBuffer()
    );
    const docxZip = await JSZip.loadAsync(docxOut);
    assert.ok(docxZip.file('word/document.xml'));

    const zipBundle = new JSZip();
    zipBundle.file('a.pdf', validPdf);
    zipBundle.file('b.docx', docxBuf);
    const zipBuf = await zipBundle.generateAsync({ type: 'nodebuffer' });
    const zipJob = await uploadAndRunJob(zipBuf, 'bundle.zip', 'zip-to-pdf');
    assert.equal(zipJob.statusData.status, 'completed');
    console.log('PASS 7: Word->PDF, PPTX->PDF, PDF->Word, and ZIP->PDF verified');

    // 8. OCR on image & scanned PDF
    const pngBuf = await makeSamplePngWithText('DOCFORGE OCR 2026');
    const ocrImgJob = await uploadAndRunJob(pngBuf, 'scan.png', 'ocr-pdf', { lang: 'eng' });
    assert.equal(ocrImgJob.statusData.status, 'completed');
    assert.ok(ocrImgJob.statusData.meta.ocrText.toUpperCase().includes('DOCFORGE'));
    const ocrPdfBytes = Buffer.from(
      await (await fetch(`${baseUrl}/api/jobs/${ocrImgJob.id}/download?token=${ocrImgJob.downloadToken}`)).arrayBuffer()
    );
    assert.equal((await PDFDocument.load(ocrPdfBytes)).getPageCount(), 1);
    console.log('PASS 8: OCR image -> searchable PDF + text extraction verified');

    // 9. Multiple simultaneous jobs
    const [j1, j2, j3] = await Promise.all([
      uploadAndRunJob(validPdf, 'multi1.pdf', 'compress-pdf', { preset: 'lossless' }),
      uploadAndRunJob(docxBuf, 'multi2.docx', 'word-to-pdf'),
      uploadAndRunJob(pptxBuf, 'multi3.pptx', 'ppt-to-pdf'),
    ]);
    assert.equal(j1.statusData.status, 'completed');
    assert.equal(j2.statusData.status, 'completed');
    assert.equal(j3.statusData.status, 'completed');
    console.log('PASS 9: Simultaneous concurrent jobs verified');

    // 10. Verify SEO assets exist
    assert.ok(fs.existsSync(path.resolve('../frontend/public/robots.txt')));
    assert.ok(fs.existsSync(path.resolve('../frontend/public/sitemap.xml')));
    console.log('PASS 10: SEO robots.txt & sitemap.xml verified');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

runTests()
  .then(() => {
    console.log('\nALL TESTS PASSED!');
    process.exit(0);
  })
  .catch((err) => {
    console.error('\nTEST FAILED:', err);
    process.exit(1);
  });
