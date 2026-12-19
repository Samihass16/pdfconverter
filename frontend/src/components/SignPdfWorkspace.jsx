import React, { useEffect, useRef, useState } from 'react';
import { PenTool, Type, Upload, Download, Trash2, Loader2, ChevronLeft, ChevronRight, Eraser, BookmarkPlus } from 'lucide-react';
import { Dropzone } from './Dropzone';
import { loadPdfDocument, renderPdfPage, exportEditedPdf, downloadBlob } from '../utils/pdfEngine';

const LOCAL_SIG_KEY = 'pdf_converter_saved_signatures';

export function SignPdfWorkspace({ onBack, initialFiles = [] }) {
  const [file, setFile] = useState(null);
  const [fileBuffer, setFileBuffer] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [preview, setPreview] = useState(null);
  const [sigMode, setSigMode] = useState('draw'); // 'draw' | 'type' | 'upload'
  const [typedName, setTypedName] = useState('Sami Hassen');
  const [sigColor, setSigColor] = useState('#111827');
  const [signatureDataUrl, setSignatureDataUrl] = useState(null);

  const [placements, setPlacements] = useState({}); // pageNumber -> [{ id, x, y, w, h, dataUrl }]
  const [selectedId, setSelectedId] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [savedSigs, setSavedSigs] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_SIG_KEY) || '[]');
    } catch {
      return [];
    }
  });

  const drawCanvasRef = useRef(null);
  const drawingRef = useRef(false);
  const overlayRef = useRef(null);
  const dragRef = useRef(null);

  const loadFile = async (f) => {
    const buf = await f.arrayBuffer();
    const doc = await loadPdfDocument(buf);
    setFile(f);
    setFileBuffer(buf);
    setPdfDoc(doc);
    setPageNumber(1);
    setPlacements({});
    setSelectedId(null);
  };

  useEffect(() => {
    if (initialFiles?.length > 0 && !file) {
      loadFile(initialFiles[0]);
    }
  }, []);

  useEffect(() => {
    let cancel = false;
    async function render() {
      if (!pdfDoc) return;
      const p = await renderPdfPage(pdfDoc, pageNumber, 1.5, 'image/png');
      if (!cancel) setPreview(p);
    }
    render();
    return () => {
      cancel = true;
    };
  }, [pdfDoc, pageNumber]);

  const clearPad = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    setSignatureDataUrl(null);
  };

  const handlePadDown = (e) => {
    const canvas = drawCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = sigColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(
      ((e.clientX - rect.left) / rect.width) * canvas.width,
      ((e.clientY - rect.top) / rect.height) * canvas.height
    );
    drawingRef.current = true;
  };

  const handlePadMove = (e) => {
    if (!drawingRef.current) return;
    const canvas = drawCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    ctx.lineTo(
      ((e.clientX - rect.left) / rect.width) * canvas.width,
      ((e.clientY - rect.top) / rect.height) * canvas.height
    );
    ctx.stroke();
  };

  const handlePadUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    setSignatureDataUrl(drawCanvasRef.current.toDataURL('image/png'));
  };

  const createTypedSignature = () => {
    if (!typedName.trim()) return;
    const canvas = document.createElement('canvas');
    canvas.width = 520;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = sigColor;
    ctx.font = '72px Caveat, cursive, serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(typedName.trim(), 20, 82);
    setSignatureDataUrl(canvas.toDataURL('image/png'));
  };

  const handleUploadSig = (e) => {
    const imgFile = e.target.files?.[0];
    if (!imgFile) return;
    const reader = new FileReader();
    reader.onload = () => setSignatureDataUrl(reader.result);
    reader.readAsDataURL(imgFile);
  };

  const placeSignatureOnPage = () => {
    if (!signatureDataUrl) return;
    const id = `sig-${Date.now()}`;
    const list = placements[pageNumber] || [];
    setPlacements({
      ...placements,
      [pageNumber]: [
        ...list,
        { id, type: 'signature', x: 0.35, y: 0.72, w: 0.28, h: 0.09, dataUrl: signatureDataUrl },
      ],
    });
    setSelectedId(id);
  };

  const handleExport = async () => {
    if (!fileBuffer || !pdfDoc) return;
    setExporting(true);
    try {
      const pageConfigs = [];
      const annsById = {};
      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const id = `p-${i}`;
        pageConfigs.push({ id, sourcePageIndex: i - 1, rotation: 0 });
        annsById[id] = placements[i] || [];
      }
      const blob = await exportEditedPdf(fileBuffer, pageConfigs, annsById);
      downloadBlob(blob, `${file.name.replace(/\.pdf$/i, '')}-signed.pdf`);
    } finally {
      setExporting(false);
    }
  };

  if (!file) {
    return (
      <div className="mx-auto max-w-3xl py-8">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-zinc-100">Sign PDF</h2>
            <p className="text-sm text-zinc-400">Draw, type, or upload your signature and stamp it on any page.</p>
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
          onFilesChange={(l) => l[0] && loadFile(l[0])}
          title="Drop the PDF you want to sign"
        />
      </div>
    );
  }

  const pagePlacements = placements[pageNumber] || [];
  const selectedPlacement = pagePlacements.find((s) => s.id === selectedId);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-5">
      {/* Left Signature Studio */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-4 h-fit">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-zinc-100">Create Signature</h3>
          <button
            onClick={() => setFile(null)}
            className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            Change PDF
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-zinc-950 p-1">
          {[
            { id: 'draw', label: 'Draw', icon: PenTool },
            { id: 'type', label: 'Type', icon: Type },
            { id: 'upload', label: 'Upload', icon: Upload },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setSigMode(tab.id)}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium cursor-pointer ${
                  sigMode === tab.id ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span>Ink Color</span>
          <div className="flex items-center gap-2">
            {['#111827', '#1d4ed8', '#059669', '#dc2626'].map((c) => (
              <button
                key={c}
                onClick={() => setSigColor(c)}
                style={{ backgroundColor: c }}
                className={`h-5 w-5 rounded-full border cursor-pointer ${
                  sigColor === c ? 'ring-2 ring-emerald-400 border-white' : 'border-zinc-700'
                }`}
              />
            ))}
          </div>
        </div>

        {sigMode === 'draw' && (
          <div className="space-y-2">
            <canvas
              ref={drawCanvasRef}
              width={440}
              height={160}
              onMouseDown={handlePadDown}
              onMouseMove={handlePadMove}
              onMouseUp={handlePadUp}
              onMouseLeave={handlePadUp}
              className="w-full h-36 rounded-xl border border-zinc-700 bg-white cursor-crosshair"
            />
            <button
              onClick={clearPad}
              className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              <Eraser className="h-3.5 w-3.5" /> Clear pad
            </button>
          </div>
        )}

        {sigMode === 'type' && (
          <div className="space-y-2">
            <input
              type="text"
              value={typedName}
              onChange={(e) => setTypedName(e.target.value)}
              placeholder="Type your name"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            />
            <div className="rounded-xl bg-white p-3 text-center">
              <span className="font-signature text-3xl" style={{ color: sigColor }}>
                {typedName || 'Signature'}
              </span>
            </div>
            <button
              onClick={createTypedSignature}
              className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
            >
              Use Typed Signature
            </button>
          </div>
        )}

        {sigMode === 'upload' && (
          <label className="block rounded-xl border border-dashed border-zinc-700 bg-zinc-950 p-4 text-center text-xs text-zinc-400 hover:border-emerald-500 cursor-pointer">
            Click to upload PNG/JPG signature
            <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={handleUploadSig} />
          </label>
        )}

        {signatureDataUrl && (
          <div className="space-y-2 pt-2 border-t border-zinc-800">
            <div className="rounded-xl bg-checkerboard p-2 flex justify-center">
              <img src={signatureDataUrl} alt="Signature preview" className="max-h-16 object-contain" />
            </div>
            <button
              onClick={placeSignatureOnPage}
              className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 cursor-pointer"
            >
              Place Signature on Page {pageNumber}
            </button>
            <button
              type="button"
              onClick={() => {
                const next = [
                  { id: `loc-${Date.now()}`, label: typedName || 'Saved Signature', data_url: signatureDataUrl },
                  ...savedSigs,
                ].slice(0, 6);
                setSavedSigs(next);
                try {
                  localStorage.setItem(LOCAL_SIG_KEY, JSON.stringify(next));
                } catch {
                  // ignore quota errors
                }
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-emerald-400" /> Save Locally for Reuse
            </button>
          </div>
        )}

        {savedSigs.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-zinc-800">
            <div className="text-[11px] font-semibold text-zinc-400">Saved Signatures (Browser)</div>
            <div className="grid grid-cols-2 gap-2">
              {savedSigs.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSignatureDataUrl(s.data_url)}
                  className="rounded-lg border border-zinc-700 bg-checkerboard p-1.5 hover:border-emerald-500 cursor-pointer"
                  title={`Use ${s.label}`}
                >
                  <img src={s.data_url} alt={s.label} className="h-8 mx-auto object-contain" />
                </button>
              ))}
            </div>
          </div>
        )}

        {selectedPlacement && (
          <div className="space-y-2 pt-2 border-t border-zinc-800 text-xs">
            <label className="flex items-center justify-between text-zinc-300">
              <span>Signature Width</span>
              <input
                type="range"
                min={0.1}
                max={0.65}
                step={0.02}
                value={selectedPlacement.w}
                onChange={(e) => {
                  const nw = Number(e.target.value);
                  const nh = (nw * 0.32);
                  setPlacements((prev) => ({
                    ...prev,
                    [pageNumber]: (prev[pageNumber] || []).map((s) =>
                      s.id === selectedId ? { ...s, w: nw, h: nh } : s
                    ),
                  }));
                }}
                className="accent-emerald-500"
              />
            </label>
            <button
              onClick={() => {
                setPlacements((prev) => ({
                  ...prev,
                  [pageNumber]: (prev[pageNumber] || []).filter((s) => s.id !== selectedId),
                }));
                setSelectedId(null);
              }}
              className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" /> Remove Selected
            </button>
          </div>
        )}

        <button
          onClick={handleExport}
          disabled={exporting}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-100 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white cursor-pointer disabled:opacity-50"
        >
          {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          Download Signed PDF
        </button>
      </div>

      {/* Right Page Preview */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-4 flex flex-col items-center gap-3">
        {pdfDoc && (
          <div className="flex items-center gap-3 text-xs text-zinc-300">
            <button
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              disabled={pageNumber <= 1}
              className="rounded-lg border border-zinc-800 p-1.5 disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span>
              Page <strong>{pageNumber}</strong> of {pdfDoc.numPages}
            </span>
            <button
              onClick={() => setPageNumber((p) => Math.min(pdfDoc.numPages, p + 1))}
              disabled={pageNumber >= pdfDoc.numPages}
              className="rounded-lg border border-zinc-800 p-1.5 disabled:opacity-30 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {preview && (
          <div
            ref={overlayRef}
            onMouseMove={(e) => {
              if (!dragRef.current || !overlayRef.current) return;
              const rect = overlayRef.current.getBoundingClientRect();
              const x = Math.max(0, Math.min(0.85, (e.clientX - rect.left) / rect.width - dragRef.current.ox));
              const y = Math.max(0, Math.min(0.92, (e.clientY - rect.top) / rect.height - dragRef.current.oy));
              setPlacements((prev) => ({
                ...prev,
                [pageNumber]: (prev[pageNumber] || []).map((s) =>
                  s.id === dragRef.current.id ? { ...s, x, y } : s
                ),
              }));
            }}
            onMouseUp={() => (dragRef.current = null)}
            onMouseLeave={() => (dragRef.current = null)}
            className="relative max-w-[680px] w-full shadow-2xl ring-1 ring-zinc-800 select-none"
          >
            <img src={preview.dataUrl} alt="PDF Page" draggable={false} className="w-full h-auto block" />
            {pagePlacements.map((sig) => (
              <img
                key={sig.id}
                src={sig.dataUrl}
                alt="Signature"
                draggable={false}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setSelectedId(sig.id);
                  const rect = overlayRef.current.getBoundingClientRect();
                  dragRef.current = {
                    id: sig.id,
                    ox: (e.clientX - rect.left) / rect.width - sig.x,
                    oy: (e.clientY - rect.top) / rect.height - sig.y,
                  };
                }}
                style={{
                  left: `${sig.x * 100}%`,
                  top: `${sig.y * 100}%`,
                  width: `${sig.w * 100}%`,
                  height: `${sig.h * 100}%`,
                }}
                className={`absolute object-contain cursor-move ${
                  selectedId === sig.id ? 'ring-2 ring-emerald-400 bg-emerald-500/10 rounded' : ''
                }`}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
export default SignPdfWorkspace;
