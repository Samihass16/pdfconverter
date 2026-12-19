import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  FileEdit,
  PenTool,
  FileText,
  FileType,
  Presentation,
  FileOutput,
  FileArchive,
  ScanText,
  Merge,
  Scissors,
  Minimize2,
  Images,
  ImageDown,
  Stamp,
  Hash,
  Lock,
  Unlock,
  Search,
  Sparkles,
  ShieldCheck,
  LayoutGrid,
  Sun,
  Moon,
  Loader2,
  UploadCloud,
  Zap,
  CheckCircle,
} from 'lucide-react';
import { TOOLS, TOOL_CATEGORIES, getToolById, getToolBySlug } from './tools/toolsRegistry';
import { getApiHealth } from './utils/jobClient';
import { Dropzone } from './components/Dropzone';
import { AdSlot } from './components/AdSlot';

const PdfEditorWorkspace = lazy(() => import('./components/PdfEditorWorkspace'));
const SignPdfWorkspace = lazy(() => import('./components/SignPdfWorkspace'));
const ToolRunner = lazy(() => import('./components/ToolRunner'));
const PrivacyPolicyPage = lazy(() => import('./components/PrivacyPolicyPage'));

const ICONS = {
  editor: FileEdit,
  sign: PenTool,
  'pdf-to-word': FileText,
  'word-to-pdf': FileType,
  'pdf-to-ppt': Presentation,
  'ppt-to-pdf': FileOutput,
  'zip-to-pdf': FileArchive,
  'ocr-pdf': ScanText,
  merge: Merge,
  split: Scissors,
  compress: Minimize2,
  'img-to-pdf': Images,
  'pdf-to-img': ImageDown,
  watermark: Stamp,
  'page-numbers': Hash,
  protect: Lock,
  unlock: Unlock,
};

const ACCENT_CLASSES = {
  emerald: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 ring-emerald-500/30',
  teal: 'bg-teal-500/15 text-teal-600 dark:text-teal-400 ring-teal-500/30',
  blue: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 ring-blue-500/30',
  indigo: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 ring-indigo-500/30',
  orange: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 ring-orange-500/30',
  amber: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-amber-500/30',
  cyan: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 ring-cyan-500/30',
  lime: 'bg-lime-500/15 text-lime-600 dark:text-lime-400 ring-lime-500/30',
  violet: 'bg-violet-500/15 text-violet-600 dark:text-violet-400 ring-violet-500/30',
  fuchsia: 'bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400 ring-fuchsia-500/30',
  sky: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 ring-sky-500/30',
  rose: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 ring-rose-500/30',
};

const HOME_FAQS = [
  {
    q: 'Do I need to create an account or sign in?',
    a: 'No. Every PDF tool on PDF Converter works immediately without registration or sign-up.',
  },
  {
    q: 'How are my uploaded files protected?',
    a: 'Browser tools process files directly on your device. Server-side jobs use private temporary storage, unguessable download tokens, and automatic deletion after 60 minutes.',
  },
  {
    q: 'Which tools run in the browser vs on the server?',
    a: 'Merge, Split, JPG to PDF, PDF to JPG, PDF Editing, Signing, Watermarks, and Page Numbers run locally in your browser. Word/PPT/ZIP conversion, OCR, server compression, and encryption run on isolated server workers.',
  },
  {
    q: 'What is the maximum upload file size?',
    a: 'Server-processed jobs allow up to 25 MB per file by default (configurable by deployment). Browser-only tools depend only on your device memory.',
  },
];

function updateDocumentSeo(pathname, activeTool) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const canonicalUrl = `${origin}${cleanPath}`;

  let title = 'PDF Converter – Free Online PDF Tools';
  let description =
    'Free online PDF tools: edit, merge, split, compress, sign, OCR, and convert PDF to Word, Word to PDF, PowerPoint, and JPG without registration.';

  if (cleanPath === '/privacy-policy') {
    title = 'Privacy & File Handling Policy | PDF Converter';
    description = 'Learn how PDF Converter handles temporary PDF processing, browser privacy, and automatic 60-minute file deletion.';
  } else if (activeTool) {
    title = activeTool.seoTitle;
    description = activeTool.seoDescription;
  }

  document.title = title;

  const setMeta = (selector, attr, val) => {
    let el = document.querySelector(selector);
    if (!el) {
      el = document.createElement('meta');
      if (attr === 'name') el.setAttribute('name', selector.match(/name="([^"]+)"/)?.[1] || '');
      if (attr === 'property') el.setAttribute('property', selector.match(/property="([^"]+)"/)?.[1] || '');
      document.head.appendChild(el);
    }
    el.setAttribute('content', val);
  };

  setMeta('meta[name="description"]', 'name', description);
  setMeta('meta[property="og:title"]', 'property', title);
  setMeta('meta[property="og:description"]', 'property', description);
  setMeta('meta[property="og:url"]', 'property', canonicalUrl);
  setMeta('meta[name="twitter:title"]', 'name', title);
  setMeta('meta[name="twitter:description"]', 'name', description);

  let canonical = document.querySelector('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', canonicalUrl);

  // Structured data JSON-LD (@graph with SoftwareApplication, FAQPage & BreadcrumbList)
  let ld = document.getElementById('docforge-jsonld');
  if (!ld) {
    ld = document.createElement('script');
    ld.id = 'docforge-jsonld';
    ld.type = 'application/ld+json';
    document.head.appendChild(ld);
  }
  const graph = [
    {
      '@type': 'SoftwareApplication',
      name: activeTool ? `${activeTool.title} — PDF Converter` : 'PDF Converter',
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Web',
      url: canonicalUrl,
      description,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    },
  ];
  const faqs = activeTool?.faqs || (cleanPath !== '/privacy-policy' ? HOME_FAQS : null);
  if (faqs && faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: faqs.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
    });
  }
  if (activeTool) {
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${origin}/` },
        { '@type': 'ListItem', position: 2, name: activeTool.title, item: canonicalUrl },
      ],
    });
  } else if (cleanPath === '/') {
    graph.push({
      '@type': 'WebSite',
      name: 'PDF Converter',
      url: `${origin}/`,
    });
  }
  ld.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
}

export function App() {
  const [pathname, setPathname] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname || '/' : '/'
  );
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [apiHealth, setApiHealth] = useState(null);
  const [isWideDesktop, setIsWideDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1640 : false
  );
  const [stagedFiles, setStagedFiles] = useState([]);
  const [quickFiles, setQuickFiles] = useState([]);

  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('docforge_theme') || 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('docforge_theme', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname || '/');
    const onResize = () => setIsWideDesktop(window.innerWidth >= 1640);
    window.addEventListener('popstate', onPop);
    window.addEventListener('resize', onResize);
    getApiHealth().then(setApiHealth);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const navigate = (targetPath, initialFiles = []) => {
    const clean = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
    setStagedFiles(initialFiles);
    if (window.location.pathname !== clean) {
      window.history.pushState({}, '', clean);
    }
    setPathname(clean);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const selectTool = (toolId, initialFiles = []) => {
    const found = getToolById(toolId);
    if (found) navigate(found.slug, initialFiles);
  };

  const cleanPathname = pathname.replace(/\/+$/, '') || '/';
  const isPrivacyPage = cleanPathname === '/privacy-policy';
  const activeTool = isPrivacyPage ? null : getToolBySlug(pathname);

  useEffect(() => {
    updateDocumentSeo(pathname, activeTool);
  }, [pathname, activeTool]);

  const handleQuickDrop = (dropped) => {
    if (!dropped || dropped.length === 0) return;
    const first = dropped[0];
    const name = first.name.toLowerCase();
    if (name.endsWith('.docx') || name.endsWith('.rtf') || name.endsWith('.txt')) {
      selectTool('word-to-pdf', [first]);
    } else if (name.endsWith('.pptx')) {
      selectTool('ppt-to-pdf', [first]);
    } else if (name.endsWith('.zip')) {
      selectTool('zip-to-pdf', [first]);
    } else if (/\.(png|jpe?g|webp)$/i.test(name)) {
      selectTool('img-to-pdf', dropped);
    } else if (dropped.length > 1 && dropped.every((f) => f.name.toLowerCase().endsWith('.pdf'))) {
      selectTool('merge', dropped);
    } else {
      setQuickFiles(dropped);
    }
  };

  const filteredTools = TOOLS.filter((t) => {
    const matchesCat = category === 'all' || t.category === category;
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.shortDesc.toLowerCase().includes(q) ||
      t.formatsLabel.toLowerCase().includes(q);
    return matchesCat && matchesQuery;
  });

  const popularTools = TOOLS.filter((t) => t.popular);

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-[#090d0c] text-zinc-900 dark:text-zinc-100 flex flex-col transition-colors">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-zinc-200 dark:border-zinc-800/80 bg-white/85 dark:bg-[#090d0c]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 py-3.5">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
            className="flex items-center gap-2.5 text-left group"
          >
            <img
              src="/favicon.svg"
              alt="PDF Converter logo"
              width="36"
              height="36"
              className="h-9 w-9 rounded-xl shadow-lg shadow-emerald-500/20 group-hover:scale-105 transition-transform"
            />
            <div>
              <div className="text-base font-extrabold tracking-tight flex items-center gap-1">
                PDF <span className="text-emerald-600 dark:text-emerald-400">Converter</span>
              </div>
              <div className="text-[11px] text-zinc-500">Free Online PDF Tools</div>
            </div>
          </a>

          <nav className="hidden lg:flex items-center gap-5 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
            {[
              { id: 'merge', label: 'Merge PDF' },
              { id: 'split', label: 'Split PDF' },
              { id: 'compress', label: 'Compress' },
              { id: 'editor', label: 'Edit PDF' },
              { id: 'pdf-to-word', label: 'PDF to Word' },
              { id: 'ocr-pdf', label: 'OCR PDF' },
            ].map((item) => {
              const t = getToolById(item.id);
              const isCurrent = activeTool?.id === item.id;
              return (
                <a
                  key={item.id}
                  href={t.slug}
                  onClick={(e) => {
                    e.preventDefault();
                    selectTool(item.id);
                  }}
                  className={`transition hover:text-emerald-600 dark:hover:text-emerald-400 ${
                    isCurrent ? 'text-emerald-600 dark:text-emerald-400' : ''
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {(activeTool || isPrivacyPage) && (
              <button
                onClick={() => navigate('/')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium hover:bg-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-emerald-500" />
                All Tools
              </button>
            )}

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label="Toggle color theme"
              className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 p-2 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900/70 px-3 py-1 text-[11px] text-zinc-600 dark:text-zinc-400">
              <span
                className={`h-2 w-2 rounded-full ${
                  apiHealth?.status === 'ok' ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
              />
              {apiHealth?.status === 'ok' ? 'Worker API Ready' : 'Browser Mode'}
            </div>
          </div>
        </div>
      </header>

      {/* Main Layout with Optional Wide-Desktop Ad Rails */}
      <div className="flex-1 mx-auto w-full max-w-[1680px] flex items-start justify-center gap-5 px-4 sm:px-6 py-6">
        {isWideDesktop && (
          <aside className="sticky top-20 shrink-0 w-[184px]">
            <AdSlot placement="sidebar-tall" />
          </aside>
        )}

        <main className="min-w-0 flex-1 max-w-7xl">
          <Suspense
            fallback={
              <div className="flex items-center justify-center py-24 gap-2 text-sm text-emerald-500">
                <Loader2 className="h-5 w-5 animate-spin" /> Loading workspace...
              </div>
            }
          >
            {isPrivacyPage ? (
              <PrivacyPolicyPage onBack={() => navigate('/')} />
            ) : activeTool ? (
              activeTool.id === 'editor' ? (
                <div className="space-y-6">
                  <PdfEditorWorkspace
                    initialFiles={stagedFiles}
                    onBack={() => navigate('/')}
                  />
                  <AdSlot placement="below-result" />
                </div>
              ) : activeTool.id === 'sign' ? (
                <div className="space-y-6">
                  <SignPdfWorkspace
                    initialFiles={stagedFiles}
                    onBack={() => navigate('/')}
                  />
                  <AdSlot placement="below-result" />
                </div>
              ) : (
              <ToolRunner
                tool={activeTool}
                initialFiles={stagedFiles}
                onClearInitialFiles={() => setStagedFiles([])}
                onSelectTool={(id) => selectTool(id)}
                onBack={() => navigate('/')}
              />
            )
          ) : (
            <div className="space-y-10">
              {/* Hero + Quick Upload */}
              <section className="relative overflow-hidden rounded-3xl border border-emerald-500/25 bg-gradient-to-br from-emerald-50 via-white to-zinc-100 dark:from-emerald-950/40 dark:via-zinc-900/80 dark:to-zinc-950 p-6 sm:p-10">
                <div className="grid lg:grid-cols-[1.15fr_0.85fr] gap-8 items-center">
                  <div className="space-y-4">
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      <ShieldCheck className="h-3.5 w-3.5" /> Free • No Sign-Up Required • Auto-Deleted in 60 Min
                    </div>
                    <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
                      Every PDF Tool You Need in One Fast Workspace.
                    </h1>
                    <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400">
                      Edit, merge, split, compress, sign, OCR, and convert PDFs, Word (.docx), PowerPoint (.pptx), and images with hybrid browser &amp; background-worker processing.
                    </p>
                    <div className="flex flex-wrap gap-2.5 pt-1">
                      <button
                        onClick={() => selectTool('editor')}
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 cursor-pointer shadow-lg shadow-emerald-500/20"
                      >
                        <Sparkles className="h-4 w-4" /> Open PDF Editor
                      </button>
                      <button
                        onClick={() => selectTool('merge')}
                        className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900/90 px-4 py-2.5 text-sm font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        Merge PDF
                      </button>
                      <button
                        onClick={() => selectTool('ocr-pdf')}
                        className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900/90 px-4 py-2.5 text-sm font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        OCR PDF
                      </button>
                    </div>
                  </div>

                  {/* Homepage Drag-and-Drop Area */}
                  <div className="space-y-3">
                    <Dropzone
                      accept=".pdf,.docx,.pptx,.zip,.png,.jpg,.jpeg,.webp"
                      multiple
                      files={quickFiles}
                      onFilesChange={handleQuickDrop}
                      title="Quick Drop Any Document"
                      subtitle="Drop PDF, Word (.docx), PPTX, ZIP, or Images to jump right in"
                    />
                    {quickFiles.length > 0 && (
                      <div className="rounded-xl border border-emerald-500/30 bg-white dark:bg-zinc-900 p-3 space-y-2">
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                          Choose an action for {quickFiles[0].name}:
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {['editor', 'compress', 'split', 'pdf-to-word', 'ocr-pdf', 'sign', 'protect'].map((tid) => {
                            const t = getToolById(tid);
                            return (
                              <button
                                key={tid}
                                onClick={() => {
                                  const f = quickFiles;
                                  setQuickFiles([]);
                                  selectTool(tid, f);
                                }}
                                className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                              >
                                {t.title}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Popular Tools */}
              <section className="space-y-3">
                <h2 className="text-lg font-bold tracking-tight">Popular Tools</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
                  {popularTools.map((tool) => {
                    const Icon = ICONS[tool.id] || FileText;
                    return (
                      <a
                        key={tool.id}
                        href={tool.slug}
                        onClick={(e) => {
                          e.preventDefault();
                          selectTool(tool.id);
                        }}
                        className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-3 hover:border-emerald-500 transition flex items-center gap-2.5"
                      >
                        <Icon className="h-4 w-4 text-emerald-500 shrink-0" />
                        <span className="text-xs font-semibold truncate">{tool.title}</span>
                      </a>
                    );
                  })}
                </div>
              </section>

              {/* Homepage Ad Placement */}
              <AdSlot placement="homepage" />

              {/* Searchable Tool Directory */}
              <section className="space-y-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-1.5">
                    {TOOL_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        onClick={() => setCategory(cat.id)}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                          category === cat.id
                            ? 'bg-emerald-500 text-zinc-950'
                            : 'border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full md:w-72">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search tools (e.g. OCR, Word, merge)..."
                      className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 pl-9 pr-3 py-2 text-xs placeholder-zinc-400 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredTools.map((tool) => {
                    const Icon = ICONS[tool.id] || FileText;
                    const accent = ACCENT_CLASSES[tool.accent] || ACCENT_CLASSES.emerald;
                    return (
                      <a
                        key={tool.id}
                        href={tool.slug}
                        onClick={(e) => {
                          e.preventDefault();
                          selectTool(tool.id);
                        }}
                        className="group relative rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-zinc-900/60 p-5 text-left transition-all hover:-translate-y-0.5 hover:border-emerald-500/60 hover:shadow-lg flex flex-col justify-between gap-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className={`flex h-11 w-11 items-center justify-center rounded-xl ring-1 ${accent}`}>
                            <Icon className="h-5 w-5" />
                          </div>
                          {tool.badge && (
                            <span className="rounded-full border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-950 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                              {tool.badge}
                            </span>
                          )}
                        </div>
                        <div>
                          <h3 className="text-base font-bold group-hover:text-emerald-600 dark:group-hover:text-emerald-300 transition-colors">
                            {tool.title}
                          </h3>
                          <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                            {tool.shortDesc}
                          </p>
                        </div>
                      </a>
                    );
                  })}
                </div>
              </section>

              {/* How It Works */}
              <section className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-6 sm:p-8 space-y-5">
                <h2 className="text-xl font-extrabold tracking-tight">How PDF Converter Works</h2>
                <div className="grid sm:grid-cols-3 gap-5">
                  <div className="space-y-1.5">
                    <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <UploadCloud className="h-5 w-5" />
                    </div>
                    <h3 className="font-bold text-sm">1. Upload or Open Locally</h3>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      Select any PDF, Word, PowerPoint, image, or ZIP file. No account or registration needed.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <Zap className="h-5 w-5" />
                    </div>
                    <h3 className="font-bold text-sm">2. Hybrid Fast Processing</h3>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      Lightweight tasks run instantaneously in your browser; heavy conversions &amp; OCR run on isolated background workers.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle className="h-5 w-5" />
                    </div>
                    <h3 className="font-bold text-sm">3. Download &amp; Auto-Delete</h3>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      Download your converted file immediately. Server temporary files expire automatically within 60 minutes.
                    </p>
                  </div>
                </div>
              </section>

              <AdSlot placement="between-sections" />

              {/* FAQ Section */}
              <section className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-6 sm:p-8 space-y-5">
                <h2 className="text-xl font-extrabold tracking-tight">Frequently Asked Questions</h2>
                <div className="grid sm:grid-cols-2 gap-5">
                  {HOME_FAQS.map((faq, idx) => (
                    <div key={idx} className="space-y-1">
                      <h3 className="text-sm font-bold">{faq.q}</h3>
                      <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">{faq.a}</p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </Suspense>
      </main>

        {isWideDesktop && (
          <aside className="sticky top-20 shrink-0 w-[184px]">
            <AdSlot placement="sidebar-compact" />
          </aside>
        )}
      </div>

      {/* SEO-Friendly Footer */}
      <footer className="border-t border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-zinc-950/60 mt-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 grid sm:grid-cols-3 gap-6 text-xs text-zinc-600 dark:text-zinc-400">
          <div className="space-y-2">
            <div className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
              PDF <span className="text-emerald-600 dark:text-emerald-400">Converter</span>
            </div>
            <p className="leading-relaxed">
              Fast, privacy-first online PDF tools without mandatory registration.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="font-bold text-zinc-900 dark:text-zinc-200 mb-2">Popular Tools</div>
            <div className="grid grid-cols-2 gap-1.5">
              {['merge', 'split', 'compress', 'editor', 'word-to-pdf', 'pdf-to-word', 'ocr-pdf', 'sign'].map((id) => {
                const t = getToolById(id);
                return (
                  <a
                    key={id}
                    href={t.slug}
                    onClick={(e) => {
                      e.preventDefault();
                      selectTool(id);
                    }}
                    className="hover:text-emerald-600 dark:hover:text-emerald-400"
                  >
                    {t.title}
                  </a>
                );
              })}
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="font-bold text-zinc-900 dark:text-zinc-200 mb-2">Privacy &amp; Security</div>
            <div>
              <a
                href="/privacy-policy"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/privacy-policy');
                }}
                className="hover:text-emerald-600 dark:hover:text-emerald-400 font-medium"
              >
                Privacy &amp; File Retention Policy
              </a>
            </div>
            <p className="text-[11px] text-zinc-500">
              Temporary server files are purged automatically within 60 minutes.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
