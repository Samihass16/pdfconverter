import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Download,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Trash2,
  RotateCcw,
  Copy,
  Check,
  ChevronRight,
} from 'lucide-react';
import { Dropzone } from './Dropzone';
import { AdSlot } from './AdSlot';
import { TOOLS } from '../tools/toolsRegistry';
import { runBackendJob } from '../utils/jobClient';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 2)} ${sizes[i]}`;
}

export function ToolRunner({ tool, initialFiles = [], onClearInitialFiles, onSelectTool, onBack }) {
  const [files, setFiles] = useState(initialFiles);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null); // number 0..100 or null for honest indeterminate
  const [stageText, setStageText] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [copiedOcr, setCopiedOcr] = useState(false);

  // Split thumbnails
  const [splitThumbs, setSplitThumbs] = useState([]);
  const [selectedPages, setSelectedPages] = useState([]);

  // Tool options
  const [docxMode, setDocxMode] = useState('text');
  const [wordPageSize, setWordPageSize] = useState('A4');
  const [pptMode, setPptMode] = useState('visual');
  const [splitMode, setSplitMode] = useState('extract');
  const [rangesText, setRangesText] = useState('');
  const [compressPreset, setCompressPreset] = useState('balanced');
  const [compressEngine, setCompressEngine] = useState('browser'); // 'browser' | 'server'
  const [imgPageSize, setImgPageSize] = useState('a4');
  const [imgOrientation, setImgOrientation] = useState('auto');
  const [imgMargin, setImgMargin] = useState(20);
  const [outImgFormat, setOutImgFormat] = useState('png');
  const [outImgScale, setOutImgScale] = useState(2);
  const [ocrLang, setOcrLang] = useState('eng');

  // Watermark options
  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [wmColor, setWmColor] = useState('#10b981');
  const [wmOpacity, setWmOpacity] = useState(0.25);
  const [wmSize, setWmSize] = useState(52);
  const [wmRotation, setWmRotation] = useState(-35);
  const [wmPosition, setWmPosition] = useState('center');

  // Page number options
  const [pnFormat, setPnFormat] = useState('Page {n} of {total}');
  const [pnPosition, setPnPosition] = useState('bottom-center');
  const [pnStartAt, setPnStartAt] = useState(1);
  const [pnSize, setPnSize] = useState(11);
  const [pnColor, setPnColor] = useState('#18181b');

  // Security options
  const [userPassword, setUserPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [allowPrinting, setAllowPrinting] = useState(true);
  const [allowCopying, setAllowCopying] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');

  useEffect(() => {
    setFiles(initialFiles.length > 0 ? initialFiles : []);
    if (initialFiles.length > 0) onClearInitialFiles?.();
    setResult(null);
    setError('');
    setProgress(null);
    setStageText('');
    setSplitThumbs([]);
    setSelectedPages([]);
  }, [tool.id]);

  // Load page thumbnails lazily only when Split tool has a PDF
  useEffect(() => {
    let cancel = false;
    async function loadThumbs() {
      if (tool.id !== 'split' || !files[0]) {
        setSplitThumbs([]);
        return;
      }
      try {
        const { loadPdfDocument, renderPdfPage } = await import('../utils/pdfEngine');
        const buf = await files[0].arrayBuffer();
        const doc = await loadPdfDocument(buf);
        const list = [];
        for (let i = 1; i <= Math.min(doc.numPages, 40); i++) {
          const r = await renderPdfPage(doc, i, 0.35, 'image/png');
          list.push(r);
        }
        if (!cancel) setSplitThumbs(list);
      } catch {
        // Ignore preview error; range input still works
      }
    }
    loadThumbs();
    return () => {
      cancel = true;
    };
  }, [tool.id, files]);

  const moveFile = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= files.length) return;
    const next = [...files];
    [next[idx], next[target]] = [next[target], next[idx]];
    setFiles(next);
  };

  const toggleSplitPage = (num) => {
    setSelectedPages((prev) =>
      prev.includes(num) ? prev.filter((p) => p !== num) : [...prev, num].sort((a, b) => a - b)
    );
  };

  const baseName = (f) => (f?.name ? f.name.replace(/\.[^.]+$/, '') : 'document');

  const resetForAnother = () => {
    setFiles([]);
    setResult(null);
    setError('');
    setProgress(null);
    setStageText('');
  };

  const runTool = async () => {
    if (files.length === 0) {
      setError('Please select at least one file first.');
      return;
    }
    if (tool.id === 'merge' && files.length < 2) {
      setError('Please select at least 2 PDF files to merge.');
      return;
    }

    setBusy(true);
    setError('');
    setResult(null);
    setProgress(null);
    setStageText('Preparing...');

    try {
      const f = files[0];

      // Backend queue-powered tools
      if (
        ['word-to-pdf', 'ppt-to-pdf', 'zip-to-pdf', 'ocr-pdf', 'protect', 'unlock'].includes(tool.id) ||
        (tool.id === 'compress' && compressEngine === 'server')
      ) {
        const toolApiId =
          tool.id === 'protect'
            ? 'protect-pdf'
            : tool.id === 'unlock'
            ? 'unlock-pdf'
            : tool.id === 'compress'
            ? 'compress-pdf'
            : tool.id;

        const options =
          tool.id === 'word-to-pdf' || tool.id === 'zip-to-pdf'
            ? { pageSize: wordPageSize }
            : tool.id === 'compress'
            ? { preset: compressPreset }
            : tool.id === 'ocr-pdf'
            ? { lang: ocrLang }
            : tool.id === 'protect'
            ? { userPassword, ownerPassword: ownerPassword || userPassword, allowPrinting, allowCopying }
            : tool.id === 'unlock'
            ? { password: unlockPassword }
            : {};

        if (tool.id === 'protect' && !userPassword.trim()) {
          throw new Error('Enter an open password to encrypt the PDF.');
        }

        const jobRes = await runBackendJob({
          file: f,
          tool: toolApiId,
          options,
          onStage: (msg) => setStageText(msg),
        });

        let summary = `Completed in ${((jobRes.durationMs || 0) / 1000).toFixed(2)}s — ${formatBytes(jobRes.resultSize)}.`;
        if (tool.id === 'compress') {
          const savedPct = Math.round(((f.size - jobRes.resultSize) / Math.max(1, f.size)) * 100);
          summary = `Original: ${formatBytes(f.size)} → Compressed: ${formatBytes(jobRes.resultSize)} (${
            savedPct >= 0 ? `${savedPct}% smaller` : 'already optimized'
          }).`;
        } else if (tool.id === 'ocr-pdf') {
          summary = `OCR complete (${jobRes.meta?.pageCount || 1} page(s), engine: ${jobRes.meta?.engine || 'tesseract'}).`;
        }

        setResult({
          blob: jobRes.blob,
          filename: jobRes.outputFilename,
          summary,
          ocrText: jobRes.meta?.ocrText || '',
          deleteJob: jobRes.deleteJob,
        });
        return;
      }

      // Lazy-load browser PDF engine only when executing a browser-side tool
      setStageText('Loading browser PDF engine...');
      const pdfEngine = await import('../utils/pdfEngine');
      const { downloadBlob } = pdfEngine;
      let outResult = null;

      if (tool.id === 'pdf-to-word') {
        setStageText('Extracting layout and building Word document...');
        const { blob, pageCount } = await pdfEngine.convertPdfToDocx(f, { mode: docxMode }, setProgress);
        outResult = {
          blob,
          filename: `${baseName(f)}.docx`,
          summary: `Converted ${pageCount} page(s) to Word (.docx) — ${formatBytes(blob.size)}.`,
          downloadBlob,
        };
      } else if (tool.id === 'pdf-to-ppt') {
        setStageText('Building PowerPoint slides...');
        const { blob, slideCount } = await pdfEngine.convertPdfToPptx(f, { mode: pptMode }, setProgress);
        outResult = {
          blob,
          filename: `${baseName(f)}.pptx`,
          summary: `Created PowerPoint presentation with ${slideCount} slide(s) — ${formatBytes(blob.size)}.`,
          downloadBlob,
        };
      } else if (tool.id === 'merge') {
        setStageText('Merging PDF documents...');
        const { blob, totalPages } = await pdfEngine.mergePdfFiles(files, setProgress);
        outResult = {
          blob,
          filename: `merged-${files.length}-files.pdf`,
          summary: `Merged ${files.length} PDFs (${totalPages} total pages) — ${formatBytes(blob.size)}.`,
          downloadBlob,
        };
      } else if (tool.id === 'split') {
        setStageText('Splitting PDF pages...');
        const { blob, isZip, count } = await pdfEngine.splitOrExtractPdf(
          f,
          { mode: splitMode, rangesText, selectedPages },
          setProgress
        );
        outResult = {
          blob,
          filename: isZip ? `${baseName(f)}-pages.zip` : `${baseName(f)}-extracted.pdf`,
          summary: isZip
            ? `Split into ${count} separate PDF files (ZIP) — ${formatBytes(blob.size)}.`
            : `Extracted ${count} page(s) into a new PDF — ${formatBytes(blob.size)}.`,
          downloadBlob,
        };
      } else if (tool.id === 'compress') {
        setStageText('Compressing PDF in browser...');
        const { blob } = await pdfEngine.compressPdfFile(f, compressPreset, setProgress);
        const savedPct = Math.round(((f.size - blob.size) / Math.max(1, f.size)) * 100);
        outResult = {
          blob,
          filename: `${baseName(f)}-compressed.pdf`,
          summary: `Original: ${formatBytes(f.size)} → Compressed: ${formatBytes(blob.size)} (${
            savedPct >= 0 ? `${savedPct}% smaller` : 'already optimized'
          }).`,
          downloadBlob,
        };
      } else if (tool.id === 'img-to-pdf') {
        setStageText('Embedding images into PDF...');
        const { blob, pageCount } = await pdfEngine.imagesToPdf(
          files,
          { pageSize: imgPageSize, orientation: imgOrientation, margin: Number(imgMargin) || 0 },
          setProgress
        );
        outResult = {
          blob,
          filename: `images-bundle.pdf`,
          summary: `Created ${pageCount}-page PDF from images — ${formatBytes(blob.size)}.`,
          downloadBlob,
        };
      } else if (tool.id === 'pdf-to-img') {
        setStageText('Rendering PDF pages to images...');
        const { images, zipBlob } = await pdfEngine.pdfToImagesZip(
          f,
          { format: outImgFormat, scale: Number(outImgScale), rangesText },
          setProgress
        );
        outResult = {
          blob: zipBlob,
          filename: `${baseName(f)}-images.zip`,
          images,
          summary: `Rendered ${images.length} page(s) as ${outImgFormat.toUpperCase()}.`,
          downloadBlob,
        };
      } else if (tool.id === 'watermark') {
        if (!wmText.trim()) throw new Error('Enter watermark text.');
        setStageText('Stamping watermark...');
        const blob = await pdfEngine.addWatermarkToPdf(f, {
          text: wmText,
          color: wmColor,
          opacity: Number(wmOpacity),
          fontSize: Number(wmSize),
          rotation: Number(wmRotation),
          position: wmPosition,
          rangesText,
        });
        outResult = {
          blob,
          filename: `${baseName(f)}-watermarked.pdf`,
          summary: `Applied "${wmText}" watermark — ${formatBytes(blob.size)}.`,
          downloadBlob,
        };
      } else if (tool.id === 'page-numbers') {
        setStageText('Inserting page numbers...');
        const blob = await pdfEngine.addPageNumbersToPdf(f, {
          format: pnFormat,
          position: pnPosition,
          startAt: Number(pnStartAt) || 1,
          fontSize: Number(pnSize) || 11,
          color: pnColor,
        });
        outResult = {
          blob,
          filename: `${baseName(f)}-numbered.pdf`,
          summary: `Added page numbers (${pnPosition}) — ${formatBytes(blob.size)}.`,
          downloadBlob,
        };
      }

      if (outResult) {
        setResult(outResult);
      }
    } catch (err) {
      setError(err.message || 'Operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const triggerDownload = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const relatedTools = (tool.related || [])
    .map((id) => TOOLS.find((t) => t.id === id))
    .filter(Boolean);

  return (
    <div className="mx-auto max-w-4xl py-4 space-y-6">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-zinc-500">
        <button onClick={onBack} className="hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer">
          Home
        </button>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="font-medium text-zinc-800 dark:text-zinc-200">{tool.title}</span>
      </nav>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
            {tool.title}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{tool.shortDesc}</p>
          <p className="mt-1 text-xs text-zinc-500">
            Supported: <span className="font-medium">{tool.formatsLabel}</span> •{' '}
            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
              {tool.processingMode === 'browser'
                ? 'Processed privately in your browser'
                : tool.processingMode === 'hybrid'
                ? 'Supports browser or server worker processing'
                : 'Processed via isolated background worker (auto-deleted in 60 min)'}
            </span>
          </p>
        </div>
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> All Tools
        </button>
      </div>

      {/* Top Tool Ad Placement */}
      <AdSlot placement="tool-top" />

      {/* Upload Dropzone */}
      <Dropzone
        accept={tool.accept}
        multiple={tool.multiple}
        files={files}
        onFilesChange={(next) => {
          setFiles(next);
          setResult(null);
          setError('');
        }}
        title={`Drop ${tool.multiple ? 'files' : 'file'} for ${tool.title}`}
        subtitle={`Supported formats: ${tool.formatsLabel}`}
      />

      {/* Reorderable list for Merge & JPG-to-PDF */}
      {(tool.id === 'merge' || tool.id === 'img-to-pdf') && files.length > 1 && (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Order (top to bottom)</p>
          {files.map((f, idx) => (
            <div
              key={`${f.name}-${idx}`}
              className="flex items-center justify-between rounded-xl bg-zinc-100 dark:bg-zinc-950/70 px-3 py-2 text-xs"
            >
              <span className="truncate text-zinc-800 dark:text-zinc-200">
                {idx + 1}. {f.name}
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => moveFile(idx, -1)}
                  disabled={idx === 0}
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => moveFile(idx, 1)}
                  disabled={idx === files.length - 1}
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Configuration Panel */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-5 space-y-4">
        {tool.id === 'pdf-to-word' && (
          <div className="grid sm:grid-cols-2 gap-3">
            {[
              { id: 'text', label: 'Editable Text (.docx)', desc: 'Extracts headings, paragraphs & formatting for full editing.' },
              { id: 'layout', label: 'Exact Visual Layout', desc: 'Embeds high-res page snapshots to preserve complex designs.' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDocxMode(opt.id)}
                className={`rounded-xl border p-3.5 text-left transition cursor-pointer ${
                  docxMode === opt.id
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60'
                }`}
              >
                <div className="text-sm font-semibold">{opt.label}</div>
                <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{opt.desc}</div>
              </button>
            ))}
          </div>
        )}

        {(tool.id === 'word-to-pdf' || tool.id === 'zip-to-pdf') && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="font-medium text-zinc-700 dark:text-zinc-300">Page Size:</label>
            {['A4', 'Letter', 'Legal'].map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setWordPageSize(sz)}
                className={`rounded-xl px-4 py-1.5 text-xs font-semibold border cursor-pointer ${
                  wordPageSize === sz
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-zinc-300 dark:border-zinc-800 text-zinc-500'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>
        )}

        {tool.id === 'pdf-to-ppt' && (
          <div className="grid sm:grid-cols-2 gap-3">
            {[
              { id: 'visual', label: 'High-Fidelity Slides + Notes', desc: 'Keeps exact visual slide layout and adds PDF text to speaker notes.' },
              { id: 'editable', label: 'Editable Text Boxes', desc: 'Places extracted PDF text as editable PowerPoint text boxes.' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPptMode(opt.id)}
                className={`rounded-xl border p-3.5 text-left transition cursor-pointer ${
                  pptMode === opt.id
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60'
                }`}
              >
                <div className="text-sm font-semibold">{opt.label}</div>
                <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{opt.desc}</div>
              </button>
            ))}
          </div>
        )}

        {tool.id === 'ocr-pdf' && (
          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Document Language (Tesseract OCR)
              <select
                value={ocrLang}
                onChange={(e) => setOcrLang(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              >
                <option value="eng">English (eng)</option>
                <option value="spa">Spanish (spa)</option>
                <option value="fra">French (fra)</option>
                <option value="deu">German (deu)</option>
                <option value="ara">Arabic (ara)</option>
              </select>
            </label>
            <div className="flex items-end text-zinc-500 dark:text-zinc-400">
              Generates both extracted copyable text and a searchable PDF with an invisible text layer.
            </div>
          </div>
        )}

        {tool.id === 'split' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSplitMode('extract')}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold border cursor-pointer ${
                  splitMode === 'extract'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-zinc-300 dark:border-zinc-800 text-zinc-500'
                }`}
              >
                Extract Selected Pages (1 PDF)
              </button>
              <button
                type="button"
                onClick={() => setSplitMode('split-each')}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold border cursor-pointer ${
                  splitMode === 'split-each'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-zinc-300 dark:border-zinc-800 text-zinc-500'
                }`}
              >
                Split Every Page (ZIP)
              </button>
            </div>
            {splitMode === 'extract' && (
              <>
                <input
                  type="text"
                  value={rangesText}
                  onChange={(e) => setRangesText(e.target.value)}
                  placeholder="Page ranges e.g. 1-3, 5, 8 (leave blank for all, or click pages below)"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm"
                />
                {splitThumbs.length > 0 && (
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 max-h-72 overflow-y-auto p-1">
                    {splitThumbs.map((pg) => {
                      const active = selectedPages.includes(pg.pageNumber);
                      return (
                        <button
                          key={pg.pageNumber}
                          type="button"
                          onClick={() => toggleSplitPage(pg.pageNumber)}
                          className={`rounded-xl border p-1.5 text-center transition cursor-pointer ${
                            active
                              ? 'border-emerald-500 bg-emerald-500/15 ring-1 ring-emerald-500'
                              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60'
                          }`}
                        >
                          <img src={pg.dataUrl} alt={`Page ${pg.pageNumber}`} className="w-full rounded object-contain" />
                          <span className="mt-1 block text-[11px] font-medium">Page {pg.pageNumber}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tool.id === 'compress' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={() => setCompressEngine('browser')}
                className={`rounded-xl px-3 py-1.5 font-semibold border cursor-pointer ${
                  compressEngine === 'browser'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-zinc-300 dark:border-zinc-800 text-zinc-500'
                }`}
              >
                Fast Browser Compression
              </button>
              <button
                type="button"
                onClick={() => setCompressEngine('server')}
                className={`rounded-xl px-3 py-1.5 font-semibold border cursor-pointer ${
                  compressEngine === 'server'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-zinc-300 dark:border-zinc-800 text-zinc-500'
                }`}
              >
                Server Engine (Ghostscript / qpdf)
              </button>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              {[
                { id: 'lossless', label: 'Lossless Clean', desc: 'Preserves vector text; optimizes PDF streams.' },
                { id: 'balanced', label: 'Balanced (Recommended)', desc: 'Great visual quality with strong size reduction.' },
                { id: 'extreme', label: 'Maximum Shrink', desc: 'Smallest file size for quick email/upload.' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setCompressPreset(p.id)}
                  className={`rounded-xl border p-3 text-left cursor-pointer ${
                    compressPreset === p.id
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60'
                  }`}
                >
                  <div className="text-sm font-semibold">{p.label}</div>
                  <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{p.desc}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {tool.id === 'img-to-pdf' && (
          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Page Size
              <select
                value={imgPageSize}
                onChange={(e) => setImgPageSize(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              >
                <option value="fit">Fit to Image</option>
                <option value="a4">A4</option>
                <option value="letter">US Letter</option>
              </select>
            </label>
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Orientation
              <select
                value={imgOrientation}
                onChange={(e) => setImgOrientation(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              >
                <option value="auto">Auto</option>
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </label>
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Margin (pt)
              <input
                type="number"
                min={0}
                max={72}
                value={imgMargin}
                onChange={(e) => setImgMargin(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              />
            </label>
          </div>
        )}

        {tool.id === 'pdf-to-img' && (
          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Format
              <select
                value={outImgFormat}
                onChange={(e) => setOutImgFormat(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              >
                <option value="jpg">JPG</option>
                <option value="png">PNG (Lossless)</option>
              </select>
            </label>
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Quality / Scale
              <select
                value={outImgScale}
                onChange={(e) => setOutImgScale(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              >
                <option value={1}>1x (Standard)</option>
                <option value={2}>2x (HD)</option>
                <option value={3}>3x (Ultra Crisp)</option>
              </select>
            </label>
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Pages (optional)
              <input
                type="text"
                value={rangesText}
                onChange={(e) => setRangesText(e.target.value)}
                placeholder="e.g. 1-4 (blank = all)"
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              />
            </label>
          </div>
        )}

        {tool.id === 'watermark' && (
          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300 sm:col-span-2">
              Watermark Text
              <input
                type="text"
                value={wmText}
                onChange={(e) => setWmText(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              />
            </label>
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Placement
              <select
                value={wmPosition}
                onChange={(e) => setWmPosition(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              >
                <option value="center">Center</option>
                <option value="tile">Tiled Grid</option>
                <option value="top">Top</option>
                <option value="bottom">Bottom</option>
              </select>
            </label>
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Color
              <input
                type="color"
                value={wmColor}
                onChange={(e) => setWmColor(e.target.value)}
                className="h-9 w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-1 cursor-pointer"
              />
            </label>
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Opacity ({Math.round(wmOpacity * 100)}%)
              <input
                type="range"
                min={0.05}
                max={0.9}
                step={0.05}
                value={wmOpacity}
                onChange={(e) => setWmOpacity(e.target.value)}
                className="w-full accent-emerald-500 mt-2"
              />
            </label>
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Rotation ({wmRotation}°)
              <input
                type="range"
                min={-90}
                max={90}
                step={5}
                value={wmRotation}
                onChange={(e) => setWmRotation(e.target.value)}
                className="w-full accent-emerald-500 mt-2"
              />
            </label>
          </div>
        )}

        {tool.id === 'page-numbers' && (
          <div className="grid sm:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300 sm:col-span-2">
              Format ({'{n}'}, {'{total}'})
              <input
                type="text"
                value={pnFormat}
                onChange={(e) => setPnFormat(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              />
            </label>
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Position
              <select
                value={pnPosition}
                onChange={(e) => setPnPosition(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              >
                <option value="bottom-center">Bottom Center</option>
                <option value="bottom-right">Bottom Right</option>
                <option value="bottom-left">Bottom Left</option>
                <option value="top-center">Top Center</option>
                <option value="top-right">Top Right</option>
                <option value="top-left">Top Left</option>
              </select>
            </label>
            <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
              Start At
              <input
                type="number"
                min={1}
                value={pnStartAt}
                onChange={(e) => setPnStartAt(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              />
            </label>
          </div>
        )}

        {tool.id === 'protect' && (
          <div className="space-y-3 text-xs">
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
                Open Password (Required)
                <input
                  type="password"
                  value={userPassword}
                  onChange={(e) => setUserPassword(e.target.value)}
                  placeholder="Enter open password"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
                />
              </label>
              <label className="space-y-1 text-zinc-600 dark:text-zinc-300">
                Owner Password (Optional)
                <input
                  type="password"
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  placeholder="Defaults to open password"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-4 text-zinc-600 dark:text-zinc-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowPrinting}
                  onChange={(e) => setAllowPrinting(e.target.checked)}
                  className="accent-emerald-500"
                />
                Allow Printing
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowCopying}
                  onChange={(e) => setAllowCopying(e.target.checked)}
                  className="accent-emerald-500"
                />
                Allow Copying Text
              </label>
            </div>
          </div>
        )}

        {tool.id === 'unlock' && (
          <div className="space-y-2 text-xs">
            <label className="block space-y-1 text-zinc-600 dark:text-zinc-300">
              Current PDF Password
              <input
                type="password"
                value={unlockPassword}
                onChange={(e) => setUnlockPassword(e.target.value)}
                placeholder="Supply your authorized PDF password"
                className="w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
              />
            </label>
            <p className="text-[11px] text-zinc-500">
              Only remove password protection from PDFs you own or are legally authorized to modify.
            </p>
          </div>
        )}

        {/* Action Button */}
        <div className="pt-2 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={runTool}
            disabled={busy || files.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40 cursor-pointer shadow-lg shadow-emerald-500/20"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {busy ? stageText || 'Processing...' : `Run ${tool.title}`}
          </button>
        </div>

        {/* Honest Progress: real percentage if known, otherwise honest indeterminate bar */}
        {busy && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-500">
              <span>{stageText}</span>
              {typeof progress === 'number' && <span>{progress}%</span>}
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              {typeof progress === 'number' ? (
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              ) : (
                <div className="h-full w-1/3 rounded-full bg-emerald-500 animate-indeterminate" />
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Result Card */}
      {result && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div>
                <div className="text-sm font-semibold">Ready to Download</div>
                <div className="text-xs text-zinc-600 dark:text-zinc-300">{result.summary}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => triggerDownload(result.blob, result.filename)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 cursor-pointer"
              >
                <Download className="h-4 w-4" /> Download {result.filename}
              </button>
              <button
                type="button"
                onClick={resetForAnother}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Process Another File
              </button>
              {result.deleteJob && (
                <button
                  type="button"
                  onClick={async () => {
                    await result.deleteJob();
                    resetForAnother();
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete File Now
                </button>
              )}
            </div>
          </div>

          {result.ocrText && (
            <div className="space-y-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>Extracted OCR Text</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(result.ocrText);
                    setCopiedOcr(true);
                    setTimeout(() => setCopiedOcr(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 cursor-pointer"
                >
                  {copiedOcr ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedOcr ? 'Copied' : 'Copy Text'}
                </button>
              </div>
              <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap text-xs font-mono text-zinc-700 dark:text-zinc-300">
                {result.ocrText}
              </pre>
            </div>
          )}

          {result.images && result.images.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              {result.images.map((img) => (
                <div key={img.pageNumber} className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/70 p-2 space-y-2">
                  <img src={img.dataUrl} alt={img.filename} className="w-full rounded object-contain" />
                  <button
                    type="button"
                    onClick={() => triggerDownload(img.blob, img.filename)}
                    className="w-full rounded-lg bg-zinc-100 dark:bg-zinc-800 py-1 text-[11px] font-medium hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
                  >
                    Download Page {img.pageNumber}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Ad Placement below processing results */}
      <AdSlot placement="below-result" />

      {/* Tool Overview & SEO Content */}
      <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-6 space-y-5">
        <div>
          <h2 className="text-lg font-bold">About {tool.title}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{tool.overview}</p>
        </div>

        {tool.faqs?.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <h3 className="text-sm font-bold uppercase tracking-wider text-zinc-500">Frequently Asked Questions</h3>
            <div className="grid sm:grid-cols-2 gap-4">
              {tool.faqs.map((faq, idx) => (
                <div key={idx} className="space-y-1">
                  <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{faq.q}</h4>
                  <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">{faq.a}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {relatedTools.length > 0 && (
          <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
            <h3 className="text-sm font-bold uppercase tracking-wider text-zinc-500">Related PDF Tools</h3>
            <div className="flex flex-wrap gap-2">
              {relatedTools.map((rel) => (
                <a
                  key={rel.id}
                  href={rel.slug}
                  onClick={(e) => {
                    e.preventDefault();
                    onSelectTool(rel.id);
                  }}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3.5 py-2 text-xs font-semibold hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition"
                >
                  {rel.title}
                </a>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
export default ToolRunner;
