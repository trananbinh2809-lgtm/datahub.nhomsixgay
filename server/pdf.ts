import fs from 'node:fs';
import PDFDocument from 'pdfkit';

const UNICODE_FONT_CANDIDATES = [
  process.env.PDF_FONT_PATH || '',
  'C:\\Windows\\Fonts\\arial.ttf',
  'C:\\Windows\\Fonts\\segoeui.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
].filter(Boolean);

const UNICODE_BOLD_CANDIDATES = [
  process.env.PDF_FONT_BOLD_PATH || '',
  'C:\\Windows\\Fonts\\arialbd.ttf',
  'C:\\Windows\\Fonts\\segoeuib.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
].filter(Boolean);

function findExistingFont(candidates: string[]): string | null {
  for (const file of candidates) {
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7e]/g, ' ');
}

export interface PdfSection {
  heading?: string;
  lines: string[];
}

export async function buildVietnamesePdf(params: {
  title: string;
  subtitle?: string;
  sections: PdfSection[];
}): Promise<Buffer> {
  const regularFont = findExistingFont(UNICODE_FONT_CANDIDATES);
  const boldFont = findExistingFont(UNICODE_BOLD_CANDIDATES) || regularFont;
  const unicodeReady = Boolean(regularFont);
  const fmt = (text: string) => (unicodeReady ? text : stripDiacritics(text));

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44, autoFirstPage: true });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    if (regularFont) doc.registerFont('Body', regularFont);
    if (boldFont) doc.registerFont('Bold', boldFont);
    const bodyFont = regularFont ? 'Body' : 'Helvetica';
    const boldFontName = boldFont ? 'Bold' : 'Helvetica-Bold';

    doc.font(boldFontName).fontSize(16).fillColor('#b91c1c').text(fmt(params.title));
    if (params.subtitle) {
      doc.moveDown(0.2);
      doc.font(bodyFont).fontSize(10).fillColor('#475569').text(fmt(params.subtitle));
    }
    doc.moveDown(0.6);
    doc.moveTo(44, doc.y).lineTo(551, doc.y).strokeColor('#e2e8f0').stroke();
    doc.moveDown(0.6);

    for (const section of params.sections) {
      if (section.heading) {
        if (doc.y > 740) doc.addPage();
        doc.font(boldFontName).fontSize(11.5).fillColor('#0f172a').text(fmt(section.heading));
        doc.moveDown(0.3);
      }
      doc.font(bodyFont).fontSize(10).fillColor('#1e293b');
      if (section.lines.length === 0) {
        doc.fillColor('#64748b').text(fmt('Không có dữ liệu.'));
      } else {
        for (const line of section.lines) {
          if (doc.y > 765) doc.addPage();
          doc.fillColor('#1e293b').text(fmt(line), { lineGap: 3 });
        }
      }
      doc.moveDown(0.6);
    }

    doc.end();
  });
}
