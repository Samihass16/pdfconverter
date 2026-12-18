import fs from 'fs/promises';
import path from 'path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { detectBinary, runSafeBinary } from '../utils/security.js';

export async function processProtectPdf(buffer, options = {}, jobDir) {
  const userPassword = String(options.userPassword || '');
  const ownerPassword = String(options.ownerPassword || userPassword || '');
  if (!userPassword && !ownerPassword) {
    throw new Error('Please provide a password to protect this PDF.');
  }

  const qpdf = await detectBinary(['qpdf']);
  if (qpdf && jobDir) {
    const inPath = path.join(jobDir, 'in.pdf');
    const outPath = path.join(jobDir, 'protected.pdf');
    await fs.writeFile(inPath, buffer);
    const args = ['--encrypt', userPassword, ownerPassword, '256'];
    if (options.allowPrinting === false || options.allowPrinting === 'false') {
      args.push('--print=none');
    }
    if (options.allowCopying !== true && options.allowCopying !== 'true') {
      args.push('--extract=n');
    }
    args.push('--', inPath, outPath);
    await runSafeBinary(qpdf, args);
    return { buffer: await fs.readFile(outPath), engine: 'qpdf' };
  }

  const pdfDoc = await PDFDocument.load(buffer);
  await pdfDoc.encrypt({
    userPassword,
    ownerPassword,
    permissions: {
      printing: options.allowPrinting !== false && options.allowPrinting !== 'false' ? 'highResolution' : false,
      modifying: options.allowModifying === true || options.allowModifying === 'true',
      copying: options.allowCopying === true || options.allowCopying === 'true',
      annotating: options.allowAnnotating === true || options.allowAnnotating === 'true',
      fillingForms: true,
      contentAccessibility: true,
      documentAssembly: false,
    },
  });
  return { buffer: Buffer.from(await pdfDoc.save({ useObjectStreams: false })), engine: 'pdf-lib' };
}

export async function processUnlockPdf(buffer, options = {}, jobDir) {
  const password = String(options.password || '');
  const qpdf = await detectBinary(['qpdf']);
  if (qpdf && jobDir) {
    const inPath = path.join(jobDir, 'in.pdf');
    const outPath = path.join(jobDir, 'unlocked.pdf');
    await fs.writeFile(inPath, buffer);
    const args = password ? [`--password=${password}`, '--decrypt', inPath, outPath] : ['--decrypt', inPath, outPath];
    try {
      await runSafeBinary(qpdf, args);
      return { buffer: await fs.readFile(outPath), engine: 'qpdf' };
    } catch {
      throw new Error('Incorrect password or unable to decrypt PDF.');
    }
  }

  let pdfDoc;
  try {
    pdfDoc = await PDFDocument.load(buffer, {
      password: password || undefined,
      ignoreEncryption: !password,
    });
  } catch {
    throw new Error('Incorrect password or unable to decrypt PDF.');
  }
  const unlockedDoc = await PDFDocument.create();
  const pages = await unlockedDoc.copyPages(pdfDoc, pdfDoc.getPageIndices());
  pages.forEach((p) => unlockedDoc.addPage(p));
  return { buffer: Buffer.from(await unlockedDoc.save()), engine: 'pdf-lib' };
}
