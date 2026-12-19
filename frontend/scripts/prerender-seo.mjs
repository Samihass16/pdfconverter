import fs from 'node:fs/promises';
import path from 'node:path';
import { TOOLS } from '../src/tools/toolsRegistry.js';

const SITE_ORIGIN = 'https://pdfconverter.pro.et';
const distDir = path.resolve(process.cwd(), 'dist');
const templateHtml = await fs.readFile(path.join(distDir, 'index.html'), 'utf8');

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildRouteHtml({ routePath, title, description, schemaGraph, bodySnippet }) {
  const canonicalUrl = `${SITE_ORIGIN}${routePath}`;
  let html = templateHtml;

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtml(description)}" />`
  );
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtml(title)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtml(description)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`
  );

  const ldTag = `<script id="docforge-jsonld" type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': schemaGraph,
  }).replace(/</g, '\\u003c')}</script>`;

  html = html.replace('</head>', `  ${ldTag}\n  </head>`);
  if (bodySnippet) {
    html = html.replace('<div id="root"></div>', `<div id="root"></div>\n    <noscript>${bodySnippet}</noscript>`);
  }
  return html;
}

const HOME_SCHEMA = [
  {
    '@type': 'WebSite',
    name: 'PDF Converter',
    url: `${SITE_ORIGIN}/`,
  },
  {
    '@type': 'SoftwareApplication',
    name: 'PDF Converter',
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Web',
    url: `${SITE_ORIGIN}/`,
    description:
      'Free online PDF tools: edit, merge, split, compress, sign, OCR, and convert PDF to Word, Word to PDF, PowerPoint, and JPG without registration.',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  },
];

// Inject JSON-LD on root dist/index.html too
const rootHtml = buildRouteHtml({
  routePath: '/',
  title: 'PDF Converter – Free Online PDF Tools',
  description:
    'Free online PDF tools: edit, merge, split, compress, sign, OCR, and convert PDF to Word, Word to PDF, PowerPoint, and JPG without registration.',
  schemaGraph: HOME_SCHEMA,
  bodySnippet: `<main><h1>PDF Converter – Free Online PDF Tools</h1><p>Edit, merge, split, compress, sign, OCR, and convert PDF files free without registration.</p></main>`,
});
await fs.writeFile(path.join(distDir, 'index.html'), rootHtml, 'utf8');

// Pre-render each tool route into dist/<slug>/index.html
for (const tool of TOOLS) {
  const slugDir = tool.slug.replace(/^\/+/, '');
  const canonicalUrl = `${SITE_ORIGIN}${tool.slug}`;
  const graph = [
    {
      '@type': 'SoftwareApplication',
      name: `${tool.title} — PDF Converter`,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Web',
      url: canonicalUrl,
      description: tool.seoDescription,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: tool.title, item: canonicalUrl },
      ],
    },
  ];
  if (tool.faqs?.length) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: tool.faqs.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
    });
  }

  const outDir = path.join(distDir, slugDir);
  await fs.mkdir(outDir, { recursive: true });
  const html = buildRouteHtml({
    routePath: tool.slug,
    title: tool.seoTitle,
    description: tool.seoDescription,
    schemaGraph: graph,
    bodySnippet: `<main><h1>${escapeHtml(tool.title)}</h1><p>${escapeHtml(tool.overview)}</p></main>`,
  });
  await fs.writeFile(path.join(outDir, 'index.html'), html, 'utf8');
}

// Pre-render /privacy-policy
const privacyDir = path.join(distDir, 'privacy-policy');
await fs.mkdir(privacyDir, { recursive: true });
await fs.writeFile(
  path.join(privacyDir, 'index.html'),
  buildRouteHtml({
    routePath: '/privacy-policy',
    title: 'Privacy & File Handling Policy | PDF Converter',
    description:
      'Learn how PDF Converter handles temporary PDF processing, browser privacy, and automatic 60-minute file deletion.',
    schemaGraph: [
      {
        '@type': 'WebPage',
        name: 'Privacy & File Handling Policy | PDF Converter',
        url: `${SITE_ORIGIN}/privacy-policy`,
      },
    ],
    bodySnippet: `<main><h1>Privacy &amp; File Handling Policy</h1><p>Browser tools run locally; temporary server uploads delete automatically after 60 minutes.</p></main>`,
  }),
  'utf8'
);

console.log(`Pre-rendered ${TOOLS.length + 2} SEO HTML routes into dist/`);
