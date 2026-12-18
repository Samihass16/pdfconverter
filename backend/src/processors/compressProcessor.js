import fs from 'fs/promises';
import path from 'path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { detectBinary, runSafeBinary } from '../utils/security.js';

export async function detectCompressBinaries() {
  const gs = await detectBinary(['gs', 'gswin64c', 'gswin32c']);
  const qpdf = await detectBinary(['qpdf']);
  return { gs, qpdf };
}

export async function processCompressPdf(buffer, options = {}, jobDir) {
  const preset = ['lossless', 'balanced', 'extreme'].includes(options.preset) ? options.preset : 'balanced';
  const { gs, qpdf } = await detectCompressBinaries();

  if (preset !== 'lossless' && gs && jobDir) {
    const inPath = path.join(jobDir, 'in.pdf');
    const outPath = path.join(jobDir, 'gs-out.pdf');
    await fs.writeFile(inPath, buffer);
    const pdfSetting = preset === 'extreme' ? '/screen' : '/ebook';
    await runSafeBinary(gs, [
      '-sDEVICE=pdfwrite',
      '-dCompatibilityLevel=1.4',
      `-dPDFSETTINGS=${pdfSetting}`,
      '-dNOPAUSE',
      '-dQUIET',
      '-dBATCH',
      `-sOutputFile=${outPath}`,
      inPath,
    ]);
    const compressed = await fs.readFile(outPath);
    if (compressed.length < buffer.length) {
      return { buffer: compressed, engine: 'ghostscript' };
    }
  }

  if (qpdf && jobDir) {
    const inPath = path.join(jobDir, 'in.pdf');
    const outPath = path.join(jobDir, 'qpdf-out.pdf');
    await fs.writeFile(inPath, buffer);
    await runSafeBinary(qpdf, ['--object-streams=generate', '--compress-streams=y', '--linearize', inPath, outPath]);
    return { buffer: await fs.readFile(outPath), engine: 'qpdf' };
  }

  const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  if (doc.getPageCount() === 0) {
    throw new Error('Corrupted or unreadable PDF: no pages found.');
  }
  doc.setTitle('');
  doc.setProducer('PDF Converter');
  const outBytes = await doc.save({ useObjectStreams: true, addDefaultPage: false });
  return { buffer: Buffer.from(outBytes), engine: 'pdf-lib' };
}
