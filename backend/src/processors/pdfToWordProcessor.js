import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, PageBreak } from 'docx';

export async function processPdfToWord(buffer) {
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
  const children = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = (content.items || []).filter((it) => typeof it.str === 'string' && it.str.trim().length > 0);

    const mapped = items.map((it) => {
      const tx = it.transform || [1, 0, 0, 1, 0, 0];
      const fontSize = Math.max(8, Math.round(Math.hypot(tx[0], tx[1]) || it.height || 11));
      const fontName = (it.fontName || '').toLowerCase();
      return {
        str: it.str,
        x: tx[4],
        y: viewport.height - tx[5],
        width: it.width || it.str.length * fontSize * 0.5,
        fontSize,
        bold: fontName.includes('bold') || fontName.includes('black'),
        italic: fontName.includes('italic') || fontName.includes('oblique'),
      };
    });

    mapped.sort((a, b) => (Math.abs(a.y - b.y) < 4 ? a.x - b.x : a.y - b.y));

    const lines = [];
    for (const item of mapped) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.y - item.y) <= Math.max(5, item.fontSize * 0.45)) {
        last.items.push(item);
        last.maxFontSize = Math.max(last.maxFontSize, item.fontSize);
      } else {
        lines.push({ y: item.y, maxFontSize: item.fontSize, items: [item] });
      }
    }

    for (const line of lines) {
      line.items.sort((a, b) => a.x - b.x);
      let text = '';
      let prevEnd = null;
      for (const it of line.items) {
        if (prevEnd !== null && it.x - prevEnd > it.fontSize * 0.25 && !text.endsWith(' ')) text += ' ';
        text += it.str;
        prevEnd = it.x + it.width;
      }
      const trimmed = text.trim();
      if (!trimmed) continue;

      let heading;
      if (line.maxFontSize >= 20) heading = HeadingLevel.HEADING_1;
      else if (line.maxFontSize >= 15.5) heading = HeadingLevel.HEADING_2;

      const bold = line.items.filter((i) => i.bold).length > line.items.length / 2;
      const italics = line.items.filter((i) => i.italic).length > line.items.length / 2;

      children.push(
        new Paragraph({
          heading,
          spacing: { after: 120 },
          children: [
            new TextRun({
              text: trimmed,
              bold,
              italics,
              size: heading ? undefined : Math.min(48, Math.max(18, Math.round(line.maxFontSize * 1.8))),
            }),
          ],
        })
      );
    }

    if (p < doc.numPages) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
  }

  const outDoc = new Document({ sections: [{ properties: {}, children }] });
  const outBuf = await Packer.toBuffer(outDoc);
  return { buffer: Buffer.from(outBuf), pageCount: doc.numPages, engine: 'pdfjs-docx' };
}
