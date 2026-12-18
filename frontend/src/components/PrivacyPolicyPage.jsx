import React from 'react';
import { ArrowLeft, ShieldCheck, Clock, Trash2, Lock } from 'lucide-react';

export function PrivacyPolicyPage({ onBack }) {
  return (
    <article className="mx-auto max-w-3xl py-6 space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
      </button>

      <header className="space-y-2">
        <h1 className="text-3xl font-extrabold tracking-tight">Privacy &amp; File Handling Policy</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          How PDF Converter processes, protects, and deletes your documents.
        </p>
      </header>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-1.5">
          <div className="flex items-center gap-2 font-semibold text-sm text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="h-4 w-4" /> Browser-Side Processing
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Merge, Split, JPG to PDF, PDF to JPG, PDF Editing, Visual Signing, Watermarks, and Page Numbers run directly inside your browser. Those files never leave your device.
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-1.5">
          <div className="flex items-center gap-2 font-semibold text-sm text-emerald-600 dark:text-emerald-400">
            <Clock className="h-4 w-4" /> 60-Minute Auto-Deletion
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Server-processed files (Word/PPT/ZIP conversion, OCR, server compression, password protect/unlock) are stored privately and automatically deleted within 60 minutes.
          </p>
        </div>
      </div>

      <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-6 space-y-4 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
        <div>
          <h2 className="font-bold text-base mb-1 flex items-center gap-2">
            <Lock className="h-4 w-4 text-emerald-500" /> 1. Private Access &amp; Security
          </h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
            Every server job receives a random 192-bit access token. Only requests carrying your session&apos;s token can inspect job status, download results, or trigger deletion. Files are never publicly listed or indexed.
          </p>
        </div>

        <div>
          <h2 className="font-bold text-base mb-1 flex items-center gap-2">
            <Trash2 className="h-4 w-4 text-emerald-500" /> 2. Immediate &amp; Automatic Cleanup
          </h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
            Uploaded source files are deleted immediately after processing finishes. Output files expire automatically after 60 minutes, or immediately if you click &ldquo;Delete File Now&rdquo; on the result card. We never read, sell, or log the contents of your documents.
          </p>
        </div>

        <div>
          <h2 className="font-bold text-base mb-1">3. Advertising &amp; Cookies</h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
            PDF Converter is free to use without registration and may display clearly labeled advertisements (such as Google AdSense) when configured. Ad providers may use standard browser cookies per your consent settings; they never receive access to the documents you process.
          </p>
        </div>

        <div>
          <h2 className="font-bold text-base mb-1">4. Legal Authorization</h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
            Tools such as Unlock PDF require you to supply the correct password and must only be used on documents you own or are legally authorized to modify. Visual signatures apply an image/handwritten mark to a document and are distinct from cryptographic CA digital signatures.
          </p>
        </div>
      </section>
    </article>
  );
}
export default PrivacyPolicyPage;
