import React, { useEffect, useRef, useState } from 'react';
import {
  MousePointer,
  Type,
  Highlighter,
  PenTool,
  Square,
  Circle,
  Minus,
  ImagePlus,
  EyeOff,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  RotateCw,
  RotateCcw,
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  Download,
  Loader2,
  FolderOpen,
} from 'lucide-react';
import { Dropzone } from './Dropzone';
import {
  loadPdfDocument,
  renderPdfPage,
  exportEditedPdf,
  downloadBlob,
} from '../utils/pdfEngine';

const TOOL_BUTTONS = [
  { id: 'select', label: 'Select', icon: MousePointer },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'highlight', label: 'Highlight', icon: Highlighter },
  { id: 'draw', label: 'Draw', icon: PenTool },
  { id: 'rect', label: 'Rect', icon: Square },
  { id: 'circle', label: 'Circle', icon: Circle },
  { id: 'line', label: 'Line', icon: Minus },
  { id: 'redact', label: 'Redact', icon: EyeOff },
];

export function PdfEditorWorkspace({ onBack, initialFiles = [] }) {
  const [file, setFile] = useState(null);
  const [fileBuffer, setFileBuffer] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pages, setPages] = useState([]);
  const [activePageId, setActivePageId] = useState(null);
  const [mainPreview, setMainPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  // Editor state
  const [activeTool, setActiveTool] = useState('select');
  const [color, setColor] = useState('#10b981');
  const [fontSize, setFontSize] = useState(18);
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [bold, setBold] = useState(false);
  const [zoom, setZoom] = useState(1.1);

  // Annotations & undo/redo
  const [annotationsByPage, setAnnotationsByPage] = useState({});
  const [history, setHistory] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const [selectedAnnId, setSelectedAnnId] = useState(null);

  // Interactive drawing / dragging refs
  const overlayRef = useRef(null);
  const imageInputRef = useRef(null);
  const [draftAnn, setDraftAnn] = useState(null);
  const dragStateRef = useRef(null);

  const activePage = pages.find((p) => p.id === activePageId) || pages[0] || null;
  const activeAnnotations = activePage ? annotationsByPage[activePage.id] || [] : [];
  const selectedAnn = activeAnnotations.find((a) => a.id === selectedAnnId) || null;

  const loadFile = async (selectedFile) => {
    setError('');
    setLoading(true);
    try {
      const buf = await selectedFile.arrayBuffer();
      const doc = await loadPdfDocument(buf);
      const thumbs = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const rendered = await renderPdfPage(doc, i, 0.38, 'image/png');
        thumbs.push({
          id: `pg-${i}-${Date.now()}`,
          sourcePageIndex: i - 1,
          rotation: 0,
          ...rendered,
        });
      }
      setFile(selectedFile);
      setFileBuffer(buf);
      setPdfDoc(doc);
      setPages(thumbs);
      setActivePageId(thumbs[0]?.id || null);
      setAnnotationsByPage({});
      setHistory([]);
      setRedoStack([]);
      setSelectedAnnId(null);
    } catch (err) {
      setError(err.message || 'Could not load PDF file.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialFiles?.length > 0 && !file) {
      loadFile(initialFiles[0]);
    }
  }, []);

  // Render high-res preview whenever activePage or zoom changes
  useEffect(() => {
    let cancelled = false;
    async function renderActive() {
      if (!pdfDoc || !activePage) return;
      const rendered = await renderPdfPage(pdfDoc, activePage.sourcePageIndex + 1, 1.5 * zoom, 'image/png');
      if (!cancelled) {
        setMainPreview(rendered);
      }
    }
    renderActive();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, activePage?.sourcePageIndex, zoom]);

  const commitAnnotations = (pageId, nextList) => {
    setHistory((prev) => [...prev.slice(-29), annotationsByPage]);
    setRedoStack([]);
    setAnnotationsByPage((prev) => ({ ...prev, [pageId]: nextList }));
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prevSnapshot = history[history.length - 1];
    setRedoStack((r) => [...r, annotationsByPage]);
    setAnnotationsByPage(prevSnapshot);
    setHistory((h) => h.slice(0, -1));
    setSelectedAnnId(null);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextSnapshot = redoStack[redoStack.length - 1];
    setHistory((h) => [...h, annotationsByPage]);
    setAnnotationsByPage(nextSnapshot);
    setRedoStack((r) => r.slice(0, -1));
    setSelectedAnnId(null);
  };

  const getRelativeCoords = (e) => {
    const rect = overlayRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePointerDown = (e) => {
    if (!activePage || !overlayRef.current) return;
    const pt = getRelativeCoords(e);

    if (activeTool === 'select') {
      setSelectedAnnId(null);
      return;
    }

    if (activeTool === 'text') {
      const id = `ann-${Date.now()}`;
      const newAnn = {
        id,
        type: 'text',
        x: pt.x,
        y: pt.y,
        text: 'Double-click or edit text',
        color,
        fontSize,
        bold,
      };
      commitAnnotations(activePage.id, [...activeAnnotations, newAnn]);
      setSelectedAnnId(id);
      setActiveTool('select');
      return;
    }

    if (activeTool === 'draw') {
      setDraftAnn({
        id: `ann-${Date.now()}`,
        type: 'draw',
        color,
        strokeWidth,
        points: [pt],
      });
      return;
    }

    if (['highlight', 'rect', 'circle', 'redact'].includes(activeTool)) {
      setDraftAnn({
        id: `ann-${Date.now()}`,
        type: activeTool,
        startX: pt.x,
        startY: pt.y,
        x: pt.x,
        y: pt.y,
        w: 0,
        h: 0,
        color: activeTool === 'highlight' && color === '#10b981' ? '#facc15' : color,
        strokeWidth,
      });
      return;
    }

    if (activeTool === 'line') {
      setDraftAnn({
        id: `ann-${Date.now()}`,
        type: 'line',
        x: pt.x,
        y: pt.y,
        x2: pt.x,
        y2: pt.y,
        color,
        strokeWidth,
      });
    }
  };

  const handlePointerMove = (e) => {
    if (!overlayRef.current) return;
    const pt = getRelativeCoords(e);

    if (dragStateRef.current && activePage) {
      const { annId, offsetX, offsetY } = dragStateRef.current;
      setAnnotationsByPage((prev) => ({
        ...prev,
        [activePage.id]: (prev[activePage.id] || []).map((a) => {
          if (a.id !== annId) return a;
          if (a.type === 'line') {
            const dx = a.x2 - a.x;
            const dy = a.y2 - a.y;
            const nx = Math.max(0, Math.min(1, pt.x - offsetX));
            const ny = Math.max(0, Math.min(1, pt.y - offsetY));
            return { ...a, x: nx, y: ny, x2: nx + dx, y2: ny + dy };
          }
          return {
            ...a,
            x: Math.max(0, Math.min(0.95, pt.x - offsetX)),
            y: Math.max(0, Math.min(0.95, pt.y - offsetY)),
          };
        }),
      }));
      return;
    }

    if (!draftAnn) return;
    if (draftAnn.type === 'draw') {
      setDraftAnn((prev) => ({ ...prev, points: [...prev.points, pt] }));
    } else if (draftAnn.type === 'line') {
      setDraftAnn((prev) => ({ ...prev, x2: pt.x, y2: pt.y }));
    } else {
      const x = Math.min(draftAnn.startX, pt.x);
      const y = Math.min(draftAnn.startY, pt.y);
      const w = Math.abs(pt.x - draftAnn.startX);
      const h = Math.abs(pt.y - draftAnn.startY);
      setDraftAnn((prev) => ({ ...prev, x, y, w, h }));
    }
  };

  const handlePointerUp = () => {
    if (dragStateRef.current) {
      dragStateRef.current = null;
      return;
    }
    if (!draftAnn || !activePage) return;

    const valid =
      (draftAnn.type === 'draw' && draftAnn.points.length > 1) ||
      (draftAnn.type === 'line' && (Math.abs(draftAnn.x2 - draftAnn.x) > 0.01 || Math.abs(draftAnn.y2 - draftAnn.y) > 0.01)) ||
      (draftAnn.w > 0.01 && draftAnn.h > 0.01);

    if (valid) {
      const { startX, startY, ...clean } = draftAnn;
      commitAnnotations(activePage.id, [...activeAnnotations, clean]);
      setSelectedAnnId(clean.id);
    }
    setDraftAnn(null);
  };

  const handleInsertImage = async (e) => {
    const imgFile = e.target.files?.[0];
    e.target.value = '';
    if (!imgFile || !activePage) return;

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        const aspect = img.naturalHeight / Math.max(1, img.naturalWidth);
        const w = 0.28;
        const h = Math.min(0.45, w * aspect * ((mainPreview?.width || 1) / Math.max(1, mainPreview?.height || 1)));
        const id = `ann-${Date.now()}`;
        commitAnnotations(activePage.id, [
          ...activeAnnotations,
          { id, type: 'image', x: 0.35, y: 0.35, w, h: h || 0.2, dataUrl },
        ]);
        setSelectedAnnId(id);
        setActiveTool('select');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(imgFile);
  };

  const updateSelectedAnn = (patch) => {
    if (!activePage || !selectedAnnId) return;
    setAnnotationsByPage((prev) => ({
      ...prev,
      [activePage.id]: (prev[activePage.id] || []).map((a) =>
        a.id === selectedAnnId ? { ...a, ...patch } : a
      ),
    }));
  };

  const deleteSelectedAnn = () => {
    if (!activePage || !selectedAnnId) return;
    commitAnnotations(
      activePage.id,
      activeAnnotations.filter((a) => a.id !== selectedAnnId)
    );
    setSelectedAnnId(null);
  };

  // Page organizer actions
  const rotatePage = (pageId, delta) => {
    setPages((prev) =>
      prev.map((p) => (p.id === pageId ? { ...p, rotation: (p.rotation + delta + 360) % 360 } : p))
    );
  };

  const movePage = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= pages.length) return;
    const next = [...pages];
    [next[idx], next[target]] = [next[target], next[idx]];
    setPages(next);
  };

  const duplicatePage = (idx) => {
    const orig = pages[idx];
    const copyId = `pg-copy-${Date.now()}`;
    const copy = { ...orig, id: copyId };
    const next = [...pages];
    next.splice(idx + 1, 0, copy);
    setPages(next);
    if (annotationsByPage[orig.id]) {
      setAnnotationsByPage((prev) => ({
        ...prev,
        [copyId]: prev[orig.id].map((a) => ({ ...a, id: `${a.id}-c` })),
      }));
    }
    setActivePageId(copyId);
  };

  const deletePage = (idx) => {
    if (pages.length <= 1) return;
    const removed = pages[idx];
    const next = pages.filter((_, i) => i !== idx);
    setPages(next);
    if (activePageId === removed.id) {
      setActivePageId(next[Math.max(0, idx - 1)].id);
    }
  };

  const handleExport = async () => {
    if (!fileBuffer || pages.length === 0) return;
    setExporting(true);
    setError('');
    try {
      const blob = await exportEditedPdf(fileBuffer, pages, annotationsByPage);
      const base = file?.name?.replace(/\.pdf$/i, '') || 'document';
      downloadBlob(blob, `${base}-edited.pdf`);
    } catch (err) {
      setError(err.message || 'Failed to export edited PDF.');
    } finally {
      setExporting(false);
    }
  };

  if (!file) {
    return (
      <div className="mx-auto max-w-3xl py-8">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-zinc-100">PDF Editor Studio</h2>
            <p className="text-sm text-zinc-400">
              Annotate, add text, highlight, draw, place images, redact sensitive content, and reorganize pages.
            </p>
          </div>
          <button
            onClick={onBack}
            className="rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            All Tools
          </button>
        </div>

        <Dropzone
          accept=".pdf,application/pdf"
          files={[]}
          onFilesChange={(list) => list[0] && loadFile(list[0])}
          title="Drop a PDF to start editing"
          subtitle="Runs locally in your browser — fast visual editing & page organization"
        />
        {loading && (
          <div className="mt-4 flex items-center justify-center gap-2 text-sm text-emerald-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading PDF pages...
          </div>
        )}
        {error && <p className="mt-3 text-sm text-rose-400">{error}</p>}
      </div>
    );
  }

  const allOverlayAnns = draftAnn ? [...activeAnnotations, draftAnn] : activeAnnotations;

  return (
    <div className="flex flex-col gap-3">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/90 p-2.5 backdrop-blur">
        <div className="flex flex-wrap items-center gap-1">
          {TOOL_BUTTONS.map((t) => {
            const Icon = t.icon;
            const isActive = activeTool === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTool(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500 text-zinc-950 shadow-sm shadow-emerald-500/30'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
                title={t.label}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            );
          })}

          <button
            onClick={() => imageInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            title="Insert Image"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Image</span>
          </button>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg"
            className="hidden"
            onChange={handleInsertImage}
          />
        </div>

        {/* Style & History Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-zinc-400">
            Color
            <input
              type="color"
              value={color}
              onChange={(e) => {
                setColor(e.target.value);
                if (selectedAnn) updateSelectedAnn({ color: e.target.value });
              }}
              className="h-6 w-7 cursor-pointer rounded border border-zinc-700 bg-transparent"
            />
          </label>

          <label className="flex items-center gap-1 text-xs text-zinc-400">
            Size
            <input
              type="number"
              min={8}
              max={72}
              value={activeTool === 'text' || selectedAnn?.type === 'text' ? (selectedAnn?.fontSize || fontSize) : (selectedAnn?.strokeWidth || strokeWidth)}
              onChange={(e) => {
                const val = Number(e.target.value) || 12;
                if (activeTool === 'text' || selectedAnn?.type === 'text') {
                  setFontSize(val);
                  if (selectedAnn) updateSelectedAnn({ fontSize: val });
                } else {
                  setStrokeWidth(Math.min(20, Math.max(1, val)));
                  if (selectedAnn) updateSelectedAnn({ strokeWidth: Math.min(20, Math.max(1, val)) });
                }
              }}
              className="w-14 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"
            />
          </label>

          <div className="h-5 w-px bg-zinc-800" />

          <button
            onClick={handleUndo}
            disabled={history.length === 0}
            className="rounded-lg p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
            title="Undo"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            className="rounded-lg p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
            title="Redo"
          >
            <Redo2 className="h-4 w-4" />
          </button>

          <div className="h-5 w-px bg-zinc-800" />

          <button
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            className="rounded-lg p-1.5 text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="text-xs font-mono text-zinc-400 w-11 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={() => setZoom((z) => Math.min(2.0, +(z + 0.15).toFixed(2)))}
            className="rounded-lg p-1.5 text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="h-4 w-4" />
          </button>

          <button
            onClick={() => setFile(null)}
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            title="Open another PDF"
          >
            <FolderOpen className="h-3.5 w-3.5" /> New
          </button>

          <button
            onClick={handleExport}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60 cursor-pointer shadow-lg shadow-emerald-500/20"
          >
            {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Export PDF
          </button>
        </div>
      </div>

      {/* Selected Annotation Quick Inspector */}
      {selectedAnn && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3.5 py-2 text-xs">
          <span className="font-semibold text-emerald-400 uppercase tracking-wider">
            Selected: {selectedAnn.type}
          </span>
          {selectedAnn.type === 'text' && (
            <>
              <input
                type="text"
                value={selectedAnn.text}
                onChange={(e) => updateSelectedAnn({ text: e.target.value })}
                className="min-w-60 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100"
                placeholder="Enter annotation text..."
              />
              <button
                onClick={() => updateSelectedAnn({ bold: !selectedAnn.bold })}
                className={`rounded-lg px-2.5 py-1 font-bold border cursor-pointer ${
                  selectedAnn.bold
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                    : 'border-zinc-700 text-zinc-300'
                }`}
              >
                B
              </button>
            </>
          )}
          {(selectedAnn.type === 'image' || selectedAnn.type === 'rect' || selectedAnn.type === 'circle' || selectedAnn.type === 'highlight' || selectedAnn.type === 'redact') && (
            <label className="flex items-center gap-2 text-zinc-300">
              Width
              <input
                type="range"
                min={0.04}
                max={0.9}
                step={0.02}
                value={selectedAnn.w || 0.2}
                onChange={(e) => {
                  const newW = Number(e.target.value);
                  const ratio = selectedAnn.h / Math.max(0.01, selectedAnn.w);
                  updateSelectedAnn(
                    selectedAnn.type === 'image'
                      ? { w: newW, h: newW * ratio }
                      : { w: newW }
                  );
                }}
                className="accent-emerald-500"
              />
            </label>
          )}
          <button
            onClick={deleteSelectedAnn}
            className="ml-auto inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1 font-medium text-rose-300 hover:bg-rose-500/25 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      )}

      {error && <p className="text-xs text-rose-400">{error}</p>}

      {/* Main Split View: Page Thumbnails + Interactive Canvas */}
      <div className="grid grid-cols-1 lg:grid-cols-[230px_1fr] gap-4">
        {/* Pages Sidebar */}
        <aside className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3 max-h-[75vh] overflow-y-auto space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Pages ({pages.length})
            </span>
          </div>
          {pages.map((pg, idx) => {
            const isActive = pg.id === activePage?.id;
            const annCount = (annotationsByPage[pg.id] || []).length;
            return (
              <div
                key={pg.id}
                onClick={() => {
                  setActivePageId(pg.id);
                  setSelectedAnnId(null);
                }}
                className={`group rounded-xl border p-2 transition cursor-pointer ${
                  isActive
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
                }`}
              >
                <div className="relative flex items-center justify-center overflow-hidden rounded-lg bg-zinc-900 p-1">
                  <img
                    src={pg.dataUrl}
                    alt={`Page ${idx + 1}`}
                    style={{ transform: `rotate(${pg.rotation}deg)` }}
                    className="max-h-36 object-contain transition-transform"
                  />
                  {annCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-zinc-950">
                      {annCount}
                    </span>
                  )}
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
                  <span className="font-medium text-zinc-300">Page {idx + 1}</span>
                  <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => rotatePage(pg.id, -90)}
                      className="rounded p-1 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
                      title="Rotate Left"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                    <button
                      onClick={() => rotatePage(pg.id, 90)}
                      className="rounded p-1 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
                      title="Rotate Right"
                    >
                      <RotateCw className="h-3 w-3" />
                    </button>
                    <button
                      onClick={() => movePage(idx, -1)}
                      disabled={idx === 0}
                      className="rounded p-1 hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
                      title="Move Up"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      onClick={() => movePage(idx, 1)}
                      disabled={idx === pages.length - 1}
                      className="rounded p-1 hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
                      title="Move Down"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      onClick={() => duplicatePage(idx)}
                      className="rounded p-1 hover:bg-zinc-800 hover:text-emerald-400 cursor-pointer"
                      title="Duplicate"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      onClick={() => deletePage(idx)}
                      disabled={pages.length <= 1}
                      className="rounded p-1 hover:bg-zinc-800 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                      title="Delete Page"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </aside>

        {/* Canvas Workspace */}
        <div className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-4 md:p-6 overflow-auto max-h-[75vh] flex justify-center items-start">
          {mainPreview && activePage && (
            <div
              className="relative shadow-2xl ring-1 ring-zinc-800 select-none"
              style={{
                width: `${Math.round(mainPreview.width * 0.65)}px`,
                transform: `rotate(${activePage.rotation}deg)`,
              }}
            >
              <img
                src={mainPreview.dataUrl}
                alt="PDF Page"
                draggable={false}
                className="block w-full h-auto"
              />

              {/* Interactive Annotation Layer */}
              <div
                ref={overlayRef}
                onMouseDown={handlePointerDown}
                onMouseMove={handlePointerMove}
                onMouseUp={handlePointerUp}
                onMouseLeave={handlePointerUp}
                className={`absolute inset-0 ${
                  activeTool === 'select' ? 'cursor-default' : 'cursor-crosshair'
                }`}
              >
                <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 1000 1000" preserveAspectRatio="none">
                  {allOverlayAnns.map((ann) => {
                    if (ann.type === 'draw' && ann.points?.length > 1) {
                      const d = ann.points
                        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x * 1000).toFixed(1)} ${(p.y * 1000).toFixed(1)}`)
                        .join(' ');
                      return (
                        <path
                          key={ann.id}
                          d={d}
                          fill="none"
                          stroke={ann.color || '#10b981'}
                          strokeWidth={(ann.strokeWidth || 3) * 1.4}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      );
                    }
                    if (ann.type === 'line') {
                      return (
                        <line
                          key={ann.id}
                          x1={ann.x * 1000}
                          y1={ann.y * 1000}
                          x2={(ann.x2 ?? ann.x) * 1000}
                          y2={(ann.y2 ?? ann.y) * 1000}
                          stroke={ann.color || '#10b981'}
                          strokeWidth={(ann.strokeWidth || 3) * 1.4}
                          strokeLinecap="round"
                        />
                      );
                    }
                    return null;
                  })}
                </svg>

                {allOverlayAnns.map((ann) => {
                  const isSel = ann.id === selectedAnnId;
                  const startDrag = (e) => {
                    if (activeTool !== 'select') return;
                    e.stopPropagation();
                    setSelectedAnnId(ann.id);
                    const pt = getRelativeCoords(e);
                    dragStateRef.current = {
                      annId: ann.id,
                      offsetX: pt.x - ann.x,
                      offsetY: pt.y - ann.y,
                    };
                  };

                  if (ann.type === 'text') {
                    return (
                      <div
                        key={ann.id}
                        onMouseDown={startDrag}
                        style={{
                          left: `${ann.x * 100}%`,
                          top: `${ann.y * 100}%`,
                          color: ann.color || '#111827',
                          fontSize: `${Math.max(10, (ann.fontSize || 18) * 0.72 * zoom)}px`,
                          fontWeight: ann.bold ? 700 : 500,
                        }}
                        className={`absolute whitespace-pre-wrap px-1 rounded cursor-move ${
                          isSel ? 'ring-2 ring-emerald-400 bg-emerald-500/10' : ''
                        }`}
                      >
                        {ann.text}
                      </div>
                    );
                  }

                  if (ann.type === 'highlight' || ann.type === 'redact' || ann.type === 'rect' || ann.type === 'circle') {
                    return (
                      <div
                        key={ann.id}
                        onMouseDown={startDrag}
                        style={{
                          left: `${ann.x * 100}%`,
                          top: `${ann.y * 100}%`,
                          width: `${ann.w * 100}%`,
                          height: `${ann.h * 100}%`,
                          backgroundColor:
                            ann.type === 'redact'
                              ? '#000000'
                              : ann.type === 'highlight'
                              ? ann.color || '#facc15'
                              : 'transparent',
                          opacity: ann.type === 'highlight' ? 0.38 : 1,
                          border:
                            ann.type === 'rect' || ann.type === 'circle'
                              ? `${ann.strokeWidth || 2.5}px solid ${ann.color || '#10b981'}`
                              : undefined,
                          borderRadius: ann.type === 'circle' ? '9999px' : '2px',
                        }}
                        className={`absolute cursor-move ${isSel ? 'ring-2 ring-emerald-400 ring-offset-1' : ''}`}
                      />
                    );
                  }

                  if (ann.type === 'image') {
                    return (
                      <img
                        key={ann.id}
                        src={ann.dataUrl}
                        alt="Placed"
                        draggable={false}
                        onMouseDown={startDrag}
                        style={{
                          left: `${ann.x * 100}%`,
                          top: `${ann.y * 100}%`,
                          width: `${ann.w * 100}%`,
                          height: `${ann.h * 100}%`,
                        }}
                        className={`absolute object-contain cursor-move ${
                          isSel ? 'ring-2 ring-emerald-400' : ''
                        }`}
                      />
                    );
                  }

                  return null;
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
export default PdfEditorWorkspace;
