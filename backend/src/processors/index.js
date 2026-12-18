import path from 'path';
import { processWordToPdf, processPptToPdf, processZipToPdf } from './officeProcessor.js';
import { processCompressPdf } from './compressProcessor.js';
import { processProtectPdf, processUnlockPdf } from './securityProcessor.js';
import { processPdfToWord } from './pdfToWordProcessor.js';
import { processOcrPdf } from './ocrProcessor.js';

export const SUPPORTED_BACKEND_TOOLS = new Set([
  'word-to-pdf',
  'ppt-to-pdf',
  'zip-to-pdf',
  'pdf-to-word',
  'compress-pdf',
  'protect-pdf',
  'unlock-pdf',
  'ocr-pdf',
]);

export async function runToolProcessor(tool, inputBuffer, originalName, options = {}, jobDir, onProgress) {
  const stem = path.basename(originalName || 'document', path.extname(originalName || '')) || 'document';

  switch (tool) {
    case 'word-to-pdf': {
      const res = await processWordToPdf(inputBuffer, options, jobDir);
      return {
        outputBuffer: res.buffer,
        outputFilename: `${stem}.pdf`,
        outputMime: 'application/pdf',
        meta: { engine: res.engine || 'word-pdf' },
      };
    }
    case 'ppt-to-pdf': {
      const res = await processPptToPdf(inputBuffer, options, jobDir);
      return {
        outputBuffer: res.buffer,
        outputFilename: `${stem}.pdf`,
        outputMime: 'application/pdf',
        meta: { slideCount: res.slideCount, engine: res.engine || 'ppt-pdf' },
      };
    }
    case 'zip-to-pdf': {
      const res = await processZipToPdf(inputBuffer, options, jobDir);
      return {
        outputBuffer: res.buffer,
        outputFilename: `${stem}.pdf`,
        outputMime: 'application/pdf',
        meta: { convertedCount: res.convertedFiles.length, convertedFiles: res.convertedFiles },
      };
    }
    case 'pdf-to-word': {
      const res = await processPdfToWord(inputBuffer, options);
      return {
        outputBuffer: res.buffer,
        outputFilename: `${stem}.docx`,
        outputMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        meta: { pageCount: res.pageCount, engine: res.engine },
      };
    }
    case 'compress-pdf': {
      const res = await processCompressPdf(inputBuffer, options, jobDir);
      return {
        outputBuffer: res.buffer,
        outputFilename: `${stem}-compressed.pdf`,
        outputMime: 'application/pdf',
        meta: { engine: res.engine },
      };
    }
    case 'protect-pdf': {
      const res = await processProtectPdf(inputBuffer, options, jobDir);
      return {
        outputBuffer: res.buffer,
        outputFilename: `${stem}-protected.pdf`,
        outputMime: 'application/pdf',
        meta: { engine: res.engine },
      };
    }
    case 'unlock-pdf': {
      const res = await processUnlockPdf(inputBuffer, options, jobDir);
      return {
        outputBuffer: res.buffer,
        outputFilename: `${stem}-unlocked.pdf`,
        outputMime: 'application/pdf',
        meta: { engine: res.engine },
      };
    }
    case 'ocr-pdf': {
      const res = await processOcrPdf(inputBuffer, options, jobDir, onProgress);
      return {
        outputBuffer: res.buffer,
        outputFilename: `${stem}-searchable.pdf`,
        outputMime: 'application/pdf',
        meta: {
          pageCount: res.pageCount,
          ocrText: res.text,
          engine: res.engine,
        },
      };
    }
    default:
      throw new Error(`Unsupported backend tool: ${tool}`);
  }
}
