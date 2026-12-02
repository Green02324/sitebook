import type { JobCharts } from "./jobCharts";
import { dayNumber, niceTicks } from "./jobCharts";
import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont, type PDFImage } from "pdf-lib";
import { OVERHEAD_LABEL } from "./labels";

export interface ReportLine {
  categoryName: string;
  subtotalCents: number;
}

export interface ReportTxLine {
  date: string;
  type: "DEBIT" | "CREDIT";
  categoryName: string;
  description: string | null;
  amountCents: number;
}

export interface ReportData {
  // The company logo as a data URL, when one is saved.
  logo?: string | null;
  projectName: string;
  contractorName: string;
  dateFrom: string | null;
  dateTo: string | null;
  // Present only when an itemized report was asked for; the summary-only
  // report is the default and leaves this undefined.
  transactions?: ReportTxLine[];
  generatedAt: string;
  credits: ReportLine[];
  debits: ReportLine[];
  netCents: number;
  profitPct: number | null;
}

// Status arrives as the raw enum ("COMPLETED"); shouting it in a report that
// goes to a client or an accountant reads like a defect.
function titleCase(value: string): string {
  return value.charAt(0) + value.slice(1).toLowerCase();
}

export interface EstimateLine {
  phase: string | null;
  categoryName: string;
  // The line item's own description, sub-tasks included. Never the private
  // notes field — that one stays out of anything printed.
  description: string | null;
  amountCents: number;
}

export interface EstimateData {
  // The company logo as a data URL, when one is saved.
  logo?: string | null;
  projectName: string;
  contractorName: string;
  clientName: string | null;
  address: string | null;
  generatedAt: string;
  debits: EstimateLine[];
  credits: EstimateLine[];
  totalDebitCents: number;
  totalCreditCents: number;
  // Phased jobs only: what's added on top of cost to reach the client price.
  markup?: { profitCents: number; contingencyCents: number; priceCents: number };
}

export interface ComparisonRowData {
  categoryName: string;
  estimateDebitCents: number;
  estimateCreditCents: number;
  actualDebitCents: number;
  actualCreditCents: number;
  varianceDebitCents: number;
  varianceCreditCents: number;
}

export interface ComparisonData {
  // The company logo as a data URL, when one is saved.
  logo?: string | null;
  projectName: string;
  contractorName: string;
  generatedAt: string;
  rows: ComparisonRowData[];
  totalEstimateDebitCents: number;
  totalActualDebitCents: number;
  totalEstimateCreditCents: number;
  totalActualCreditCents: number;
}

export interface OverheadPdfLine {
  date: string;
  categoryName: string;
  description: string | null;
  amountCents: number;
}

export interface OverheadData {
  // The company logo as a data URL, when one is saved.
  logo?: string | null;
  year: number;
  contractorName: string;
  generatedAt: string;
  expenses: OverheadPdfLine[];
  totalCents: number;
}

export interface AnnualSummaryProjectLine {
  name: string;
  status: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  profitPct: number | null;
}

export interface AnnualSummaryData {
  // The company logo as a data URL, when one is saved.
  logo?: string | null;
  year: number;
  contractorName: string;
  generatedAt: string;
  projects: AnnualSummaryProjectLine[];
  overheadCents: number;
  grandNetCents: number;
}

export interface DetailedTxLine {
  date: string;
  type: "DEBIT" | "CREDIT";
  categoryName: string;
  amountCents: number;
  description: string | null;
}

export interface AnnualDetailedData {
  // The company logo as a data URL, when one is saved.
  logo?: string | null;
  year: number;
  contractorName: string;
  generatedAt: string;
  projects: { name: string; transactions: DetailedTxLine[] }[];
  overhead: DetailedTxLine[];
}

export interface LedgerLine {
  date: string;
  source: string;
  categoryName: string;
  amountCents: number;
}

export interface AnnualLedgerData {
  // The company logo as a data URL, when one is saved.
  logo?: string | null;
  year: number;
  contractorName: string;
  generatedAt: string;
  credits: LedgerLine[];
  debits: LedgerLine[];
  totalCredits: number;
  totalDebits: number;
  netCents: number;
}

function formatCents(cents: number): string {
  // The minus goes in front of the dollar sign: -$1,000.00, not $-1,000.00.
  const text = `$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return cents < 0 ? `-${text}` : text;
}

function formatPct(pct: number | null): string {
  return pct === null ? "—" : `${pct.toFixed(1)}%`;
}

const MARGIN = 50;
const PAGE_SIZE: [number, number] = [612, 792]; // US Letter
// One dark navy for titles and bars, a quiet teal accent, dark-grey text that
// stays readable in black and white, and two light tints for bands and stripes.
const NAVY = rgb(0.106, 0.165, 0.29);
const ACCENT = rgb(0.184, 0.435, 0.42);
const INK = rgb(0.13, 0.15, 0.17);
const MUTED = rgb(0.38, 0.42, 0.47);
const RULE = rgb(0.8, 0.83, 0.86);
const HAIR = rgb(0.9, 0.92, 0.94);
const BAND = rgb(0.91, 0.93, 0.96);
const STRIPE = rgb(0.965, 0.972, 0.98);
const WHITE = rgb(1, 1, 1);
// Money figures: a loss is always red, and an empty $0.00 steps back so the
// figures that matter stand out in a long column.
const NEGATIVE = rgb(0.75, 0.07, 0.17);
const POSITIVE = rgb(0.02, 0.47, 0.27);
const ZERO = rgb(0.64, 0.67, 0.71);
const isNegativeMoney = (text: string) => /^-\$/.test(text);
const isZeroMoney = (text: string) => text === "$0.00";

// Where a document's logo and footer text come from.
export interface PdfBrand {
  // A "data:image/png;base64,..." or jpeg string, or null.
  logo?: string | null;
  // Printed small at the bottom of every page, beside the page number.
  footer?: string | null;
}

interface Column {
  label: string;
  width: number;
  align?: "left" | "right";
}

// Shared low-level PDF drawing helper: owns the current page/y-cursor and
// handles page breaks so each report builder just describes its content.
class PdfBuilder {
  private doc!: PDFDocument;
  private font!: PDFFont;
  private bold!: PDFFont;
  private page!: PDFPage;
  private y = 0;
  private logo: { image: PDFImage; width: number; height: number } | null = null;
  private logoShown = false;
  private footer = "";

  static async create(brand: PdfBrand = {}): Promise<PdfBuilder> {
    const b = new PdfBuilder();
    b.doc = await PDFDocument.create();
    b.font = await b.doc.embedFont(StandardFonts.Helvetica);
    b.bold = await b.doc.embedFont(StandardFonts.HelveticaBold);
    b.footer = brand.footer ?? "";
    // A logo that can't be read is skipped: it must never stop a document printing.
    const match = /^data:image\/(png|jpeg);base64,(.+)$/.exec(brand.logo ?? "");
    if (match) {
      try {
        const bytes = Buffer.from(match[2], "base64");
        const image = match[1] === "png" ? await b.doc.embedPng(bytes) : await b.doc.embedJpg(bytes);
        b.logo = { image, width: image.width, height: image.height };
      } catch {
        b.logo = null;
      }
    }
    b.addPage();
    return b;
  }

  // How tall the logo prints inside a box.
  private logoHeight(maxW: number, maxH: number): number {
    if (!this.logo) return 0;
    return this.logo.height * Math.min(maxW / this.logo.width, maxH / this.logo.height, 1);
  }

  // The logo scaled to fit a box, with its top-left at (x, top).
  private drawLogo(x: number, top: number, maxW: number, maxH: number): number {
    if (!this.logo) return 0;
    const scale = Math.min(maxW / this.logo.width, maxH / this.logo.height, 1);
    const w = this.logo.width * scale;
    const h = this.logo.height * scale;
    this.page.drawImage(this.logo.image, { x, y: top - h, width: w, height: h });
    this.logoShown = true;
    return h;
  }

  private addPage() {
    this.page = this.doc.addPage(PAGE_SIZE);
    this.y = PAGE_SIZE[1] - MARGIN;
  }

  private ensureSpace(minY = MARGIN + 16) {
    if (this.y < minY) this.addPage();
  }

  // pdf-lib's standard fonts are WinAnsi-encoded and throw outright on any
  // character outside it — newlines included, which notes routinely contain
  // now that line items carry sub-tasks. Everything drawn goes through here:
  // line breaks collapse to a separator, and anything unencodable is dropped
  // rather than taking down the whole report.
  private safe(text: string): string {
    return text
      .replace(/\r\n?|\n/g, " · ")
      .replace(/\t/g, " ")
      // Latin-1 plus the handful of typographic characters WinAnsi adds above it.
      .replace(/[^\x20-\xFF‘’‚“”„–—†‡•…‰‹›€ŒœŠšŸŽžƒˆ˜™]/g, "");
  }

  // A document title in navy. On the first page the company logo sits above
  // it, for documents that don't use the full letterhead.
  heading(text: string, size = 20) {
    text = this.safe(text);
    this.ensureSpace();
    if (!this.logoShown && this.logo && size >= 16) {
      // Room for the title's own height as well, since its baseline is where y points.
      this.y -= this.drawLogo(MARGIN, this.y, 170, 48) + 14 + size * 0.75;
    }
    this.page.drawText(text, { x: MARGIN, y: this.y, size, font: this.bold, color: NAVY });
    this.y -= size + 6;
    if (size >= 16) {
      this.page.drawLine({ start: { x: MARGIN, y: this.y + 2 }, end: { x: PAGE_SIZE[0] - MARGIN, y: this.y + 2 }, thickness: 1.5, color: NAVY });
      this.y -= 10;
    }
  }

  // A section title: navy, with a thin rule under it. Kept with what follows.
  subheading(text: string, size = 11.5) {
    text = this.safe(text);
    this.ensureSpace(MARGIN + 70);
    this.y -= 10;
    this.page.drawText(text.toUpperCase(), { x: MARGIN, y: this.y, size: size - 1, font: this.bold, color: NAVY });
    this.y -= 5;
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: PAGE_SIZE[0] - MARGIN, y: this.y }, thickness: 0.8, color: ACCENT });
    this.y -= size + 2;
  }

  // The company letterhead and what the document is: logo and contact details
  // on the left, the document title and its number, dates and so on at right.
  letterhead(o: { name: string; lines: (string | null | undefined)[]; title: string; meta: [string, string | null | undefined][] }) {
    const right = PAGE_SIZE[0] - MARGIN;
    const top = this.y;

    // The title shrinks until it fits beside the company block.
    const title = this.safe(o.title.toUpperCase());
    let titleSize = 22;
    while (titleSize > 11 && this.bold.widthOfTextAtSize(title, titleSize) > 215) titleSize -= 1;
    const meta = o.meta.filter(([, value]) => Boolean(value)) as [string, string][];

    // The company details are shared between the two sides: the first lines sit
    // under the logo and the rest under the date and job number, whichever split
    // leaves the two sides closest in height (so neither has a gap under it).
    const items = o.lines.filter((l): l is string => Boolean(l)).map((l) => this.safe(l));
    const leftWrap = items.map((t) => this.wrap(t, 290, 9));
    const rightWrap = items.map((t) => this.wrap(t, 215, 9));
    const sum = (rows: string[][], from: number, to: number) => rows.slice(from, to).reduce((n, r) => n + r.length, 0) * 12;
    const leftBase = this.logo ? this.logoHeight(190, 52) + 8 : 24;
    const rightBase = titleSize + 10 + meta.length * 14;
    let keep = items.length;
    let best = Infinity;
    for (let k = items.length; k >= 0; k--) {
      const leftH = leftBase + sum(leftWrap, 0, k);
      const rightH = rightBase + (k < items.length ? 8 : 0) + sum(rightWrap, k, items.length);
      if (Math.max(leftH, rightH) < best) {
        best = Math.max(leftH, rightH);
        keep = k;
      }
    }

    let leftY = top;
    if (this.logo) leftY -= this.drawLogo(MARGIN, top, 190, 52) + 8;
    // With no logo the company name is the mark. With one, the logo already says
    // the name, so it is not printed again beneath it.
    if (!this.logo) {
      this.page.drawText(this.safe(o.name), { x: MARGIN, y: leftY - 18, size: 18, font: this.bold, color: NAVY });
      leftY -= 24;
    }
    for (const line of leftWrap.slice(0, keep).flat()) {
      this.page.drawText(line, { x: MARGIN, y: leftY - 9, size: 9, font: this.font, color: MUTED });
      leftY -= 12;
    }

    this.page.drawText(title, { x: right - this.bold.widthOfTextAtSize(title, titleSize), y: top - titleSize, size: titleSize, font: this.bold, color: NAVY });
    let rightY = top - titleSize - 10;
    for (const [label, value] of meta) {
      const v = this.safe(value);
      const vw = this.bold.widthOfTextAtSize(v, 9.5);
      this.page.drawText(v, { x: right - vw, y: rightY - 9, size: 9.5, font: this.bold, color: INK });
      const lw = this.font.widthOfTextAtSize(`${label}  `, 9);
      this.page.drawText(`${label}  `, { x: right - vw - lw, y: rightY - 9, size: 9, font: this.font, color: MUTED });
      rightY -= 14;
    }
    if (keep < items.length) rightY -= 8;
    for (const line of rightWrap.slice(keep).flat()) {
      this.page.drawText(line, { x: right - this.font.widthOfTextAtSize(line, 9), y: rightY - 9, size: 9, font: this.font, color: MUTED });
      rightY -= 12;
    }

    this.y = Math.min(leftY, rightY) - 6;
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: right, y: this.y }, thickness: 2, color: NAVY });
    this.y -= 14;
  }

  // Two or three labelled blocks side by side on a light panel: who the work is
  // for, where it is, and which job it is.
  parties(blocks: { label: string; lines: (string | null | undefined)[] }[]) {
    const shown = blocks.filter((blk) => blk.lines.some(Boolean));
    if (shown.length === 0) return;
    const gutter = 14;
    const panelW = PAGE_SIZE[0] - MARGIN * 2;
    const colW = (panelW - 24 - gutter * (shown.length - 1)) / shown.length;
    // The first line of a block is its headline (bold); a long one wraps in bold too.
    const wrapped = shown.map((blk) =>
      blk.lines
        .filter(Boolean)
        .flatMap((l, i) => this.wrap(this.safe(l as string), colW, i === 0 ? 10.5 : 9.5, i === 0 ? this.bold : this.font).map((text) => ({ text, head: i === 0 }))),
    );
    const rows = Math.max(...wrapped.map((w) => w.length));
    const height = 14 + 12 + rows * 13 + 8;
    this.ensureSpace(MARGIN + height);
    const top = this.y;
    this.page.drawRectangle({ x: MARGIN, y: top - height, width: panelW, height, color: STRIPE, borderColor: HAIR, borderWidth: 0.6 });
    shown.forEach((blk, i) => {
      const x = MARGIN + 12 + i * (colW + gutter);
      this.page.drawText(this.safe(blk.label.toUpperCase()), { x, y: top - 15, size: 7.5, font: this.bold, color: ACCENT });
      wrapped[i].forEach((line, n) =>
        this.page.drawText(line.text, { x, y: top - 29 - n * 13, size: line.head ? 10.5 : 9.5, font: line.head ? this.bold : this.font, color: line.head ? INK : MUTED }),
      );
    });
    this.y -= height + 22;
  }

  // A short written passage (the project summary) on the same light panel as
  // the party blocks, with its label inside. A very long one falls back to
  // plain text so it can run over a page.
  panel(label: string, text: string) {
    const panelW = PAGE_SIZE[0] - MARGIN * 2;
    const lines = this.wrap(this.safe(text), panelW - 24, 10);
    if (lines.length > 40) {
      this.subheading(label);
      this.paragraph(text);
      return;
    }
    const height = 14 + 14 + lines.length * 14 + 6;
    this.ensureSpace(MARGIN + height);
    const top = this.y;
    this.page.drawRectangle({ x: MARGIN, y: top - height, width: panelW, height, color: STRIPE, borderColor: HAIR, borderWidth: 0.6 });
    this.page.drawText(this.safe(label.toUpperCase()), { x: MARGIN + 12, y: top - 15, size: 7.5, font: this.bold, color: ACCENT });
    lines.forEach((line, n) => this.page.drawText(line, { x: MARGIN + 12, y: top - 31 - n * 14, size: 10, font: this.font, color: INK }));
    this.y -= height + 22;
  }

  // A light band across the page, for the name of a phase and its price.
  band(title: string, amount?: string) {
    this.ensureSpace(MARGIN + 60);
    this.y -= 4;
    this.page.drawRectangle({ x: MARGIN, y: this.y - 6, width: PAGE_SIZE[0] - MARGIN * 2, height: 21, color: BAND });
    this.page.drawRectangle({ x: MARGIN, y: this.y - 6, width: 3, height: 21, color: NAVY });
    this.page.drawText(this.safe(title), { x: MARGIN + 11, y: this.y, size: 10.5, font: this.bold, color: NAVY });
    if (amount) {
      const a = this.safe(amount);
      this.page.drawText(a, { x: PAGE_SIZE[0] - MARGIN - 8 - this.bold.widthOfTextAtSize(a, 10.5), y: this.y, size: 10.5, font: this.bold, color: NAVY });
    }
    this.y -= 24;
  }

  // The figure the page is about, on a solid navy bar so it is the first thing seen.
  totalBar(label: string, amount: string) {
    this.ensureSpace(MARGIN + 50);
    this.y -= 10;
    const height = 30;
    this.page.drawRectangle({ x: MARGIN, y: this.y - 10, width: PAGE_SIZE[0] - MARGIN * 2, height, color: NAVY });
    this.page.drawText(this.safe(label), { x: MARGIN + 12, y: this.y, size: 11, font: this.bold, color: WHITE });
    const a = this.safe(amount);
    this.page.drawText(a, { x: PAGE_SIZE[0] - MARGIN - 12 - this.bold.widthOfTextAtSize(a, 15), y: this.y - 1, size: 15, font: this.bold, color: WHITE });
    this.y -= height + 8;
  }

  text(str: string, opts: { size?: number; color?: ReturnType<typeof rgb> } = {}) {
    str = this.safe(str);
    this.ensureSpace();
    const size = opts.size ?? 11;
    this.page.drawText(str, { x: MARGIN, y: this.y, size, font: this.font, color: opts.color ?? MUTED });
    this.y -= size + 5;
  }

  gap(px: number) {
    this.y -= px;
  }

  row(label: string, amount: string, opts: { bold?: boolean } = {}) {
    label = this.safe(label);
    amount = this.safe(amount);
    this.ensureSpace();
    const f = opts.bold ? this.bold : this.font;
    // Long labels wrap short of the amount instead of running into it.
    const aw = f.widthOfTextAtSize(amount, 11);
    const lines = this.wrap(label, PAGE_SIZE[0] - MARGIN * 2 - aw - 16, 11, f);
    lines.forEach((line, i) => this.page.drawText(line, { x: MARGIN, y: this.y - i * 13, size: 11, font: f, color: INK }));
    this.page.drawText(amount, { x: PAGE_SIZE[0] - MARGIN - aw, y: this.y, size: 11, font: f, color: isNegativeMoney(amount) ? NEGATIVE : INK });
    this.y -= 13 * (lines.length - 1) + 6;
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: PAGE_SIZE[0] - MARGIN, y: this.y }, thickness: 0.4, color: HAIR });
    this.y -= 13;
  }

  // `totalRow` makes the last row a bold, shaded total line. `goodColumns`
  // lists columns where a plain (positive) amount is good news, shown green.
  table(columns: Column[], rows: string[][], opts: { totalRow?: boolean; goodColumns?: number[] } = {}) {
    this.ensureSpace(MARGIN + 50);
    const tableWidth = columns.reduce((s, c) => s + c.width, 0);
    // A shaded header row; repeated when the table runs onto another page.
    const drawHeader = () => {
      this.page.drawRectangle({ x: MARGIN, y: this.y - 5, width: tableWidth, height: 17, color: BAND });
      let hx = MARGIN;
      for (const col of columns) {
        this.drawCell(col.label, hx + (col.align === "right" ? -4 : 4), col.width, col.align, true);
        hx += col.width;
      }
      this.y -= 19;
    };
    drawHeader();

    if (rows.length === 0) {
      this.text("None", { size: 10 });
      return;
    }

    rows.forEach((rowCells, n) => {
      if (this.y < MARGIN + 30) {
        this.addPage();
        drawHeader();
      }
      const isTotal = Boolean(opts.totalRow) && n === rows.length - 1;
      // Every other row is tinted so the eye can follow it across.
      if (isTotal) {
        this.page.drawLine({ start: { x: MARGIN, y: this.y + 10.5 }, end: { x: MARGIN + tableWidth, y: this.y + 10.5 }, thickness: 0.8, color: NAVY });
        this.page.drawRectangle({ x: MARGIN, y: this.y - 4.5, width: tableWidth, height: 15, color: BAND });
      } else if (n % 2 === 1) {
        this.page.drawRectangle({ x: MARGIN, y: this.y - 4.5, width: tableWidth, height: 15, color: STRIPE });
      }
      let x = MARGIN;
      for (let i = 0; i < columns.length; i++) {
        const cell = rowCells[i] ?? "";
        const good = opts.goodColumns?.includes(i) && cell.startsWith("$") && !isZeroMoney(cell);
        const color = isNegativeMoney(cell) ? NEGATIVE : good ? POSITIVE : isZeroMoney(cell) && !isTotal ? ZERO : undefined;
        this.drawCell(cell, x + (columns[i].align === "right" ? -4 : 4), columns[i].width, columns[i].align, isTotal, color);
        x += columns[i].width;
      }
      this.y -= 15;
    });
    this.y -= 4;
  }

  private drawCell(text: string, x: number, width: number, align: "left" | "right" = "left", bold = false, color?: ReturnType<typeof rgb>) {
    text = this.safe(text);
    const f = bold ? this.bold : this.font;
    const size = 9.5;
    // Keep each cell inside its column — a long note would otherwise run
    // straight under the next column's text.
    const maxWidth = width - 6;
    if (f.widthOfTextAtSize(text, size) > maxWidth) {
      while (text.length > 1 && f.widthOfTextAtSize(`${text}…`, size) > maxWidth) text = text.slice(0, -1);
      text = `${text}…`;
    }
    const textWidth = f.widthOfTextAtSize(text, size);
    const drawX = align === "right" ? x + width - textWidth : x;
    this.page.drawText(text, { x: drawX, y: this.y, size, font: f, color: color ?? (bold ? NAVY : INK) });
  }

  // One time-log entry: date, hours, rate and amount on the first line, then
  // the work summary wrapped underneath in full. A bill is read by the person
  // paying it, so unlike the table cells nothing here is ever truncated.
  logEntry(cells: { date: string; hours: string; rate: string; amount: string }, summary: string | null) {
    this.ensureSpace(MARGIN + 36);
    const cols = [
      { text: cells.date, x: MARGIN, align: "left" as const },
      { text: cells.hours, x: MARGIN + 100, align: "left" as const },
      { text: cells.rate, x: MARGIN + 200, align: "left" as const },
      { text: cells.amount, x: PAGE_SIZE[0] - MARGIN, align: "right" as const },
    ];
    for (const c of cols) {
      const text = this.safe(c.text);
      const x = c.align === "right" ? c.x - this.bold.widthOfTextAtSize(text, 10) : c.x;
      this.page.drawText(text, { x, y: this.y, size: 10, font: this.bold, color: INK });
    }
    this.y -= 14;

    const body = this.safe(summary ?? "").trim();
    if (body) {
      for (const line of this.wrap(body, PAGE_SIZE[0] - MARGIN * 2 - 12, 9.5)) {
        this.ensureSpace();
        this.page.drawText(line, { x: MARGIN + 12, y: this.y, size: 9.5, font: this.font, color: rgb(0.25, 0.25, 0.25) });
        this.y -= 12.5;
      }
    }
    this.y -= 7;
  }

  private wrap(text: string, maxWidth: number, size: number, font: PDFFont = this.font): string[] {
    const lines: string[] = [];
    let current = "";
    for (const word of text.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      // A single token wider than the line (a long URL) gets hard-split
      // rather than running off the page.
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > maxWidth) {
        let cut = rest.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut--;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      current = rest;
    }
    if (current) lines.push(current);
    return lines;
  }

  // A full-width paragraph, optionally bold, for notices that must stand out.
  statement(text: string, opts: { bold?: boolean; size?: number } = {}) {
    const size = opts.size ?? 10;
    const font = opts.bold ? this.bold : this.font;
    for (const line of this.wrap(this.safe(text), PAGE_SIZE[0] - MARGIN * 2, size, font)) {
      this.ensureSpace();
      this.page.drawText(line, { x: MARGIN, y: this.y, size, font, color: INK });
      this.y -= size + 4;
    }
    this.y -= 4;
  }

  // "1." and its paragraph, hanging so the text lines up.
  numbered(n: number, text: string, size = 9) {
    const x = MARGIN + 20;
    const lines = this.wrap(this.safe(text), PAGE_SIZE[0] - MARGIN - x, size);
    this.ensureSpace(MARGIN + size + 6);
    this.page.drawText(`${n}.`, { x: MARGIN, y: this.y, size, font: this.font, color: INK });
    for (const line of lines) {
      this.ensureSpace();
      this.page.drawText(line, { x, y: this.y, size, font: this.font, color: INK });
      this.y -= size + 3.5;
    }
    this.y -= 3;
  }

  newPage() {
    this.addPage();
  }

  // Word-wrapped body text, indented under the line above it.
  paragraph(str: string) {
    for (const line of this.wrap(this.safe(str), PAGE_SIZE[0] - MARGIN * 2 - 12, 10)) {
      this.ensureSpace();
      this.page.drawText(line, { x: MARGIN + 12, y: this.y, size: 10, font: this.font, color: MUTED });
      this.y -= 14;
    }
  }

  // Reserves `height` of the page and hands a painter the room, in plain PDF
  // coordinates (y counts up). `top` is the y of the block's top edge.
  canvas(height: number, paint: (c: { page: PDFPage; font: PDFFont; bold: PDFFont; left: number; width: number; top: number; safe: (t: string) => string }) => void) {
    this.ensureSpace(MARGIN + height);
    paint({ page: this.page, font: this.font, bold: this.bold, left: MARGIN, width: PAGE_SIZE[0] - MARGIN * 2, top: this.y, safe: (t) => this.safe(t) });
    this.y -= height;
  }

  // Starts a new page unless this much room is left, so a heading is not stranded.
  keep(height: number) {
    this.ensureSpace(MARGIN + height);
  }

  // The headings over a run of estimate lines.
  itemHeads() {
    this.ensureSpace(MARGIN + 40);
    const right = PAGE_SIZE[0] - MARGIN;
    this.page.drawRectangle({ x: MARGIN, y: this.y - 5, width: right - MARGIN, height: 16, color: BAND });
    const draw = (text: string, x: number, alignRight = false) =>
      this.page.drawText(text, { x: alignRight ? right - 6 - this.bold.widthOfTextAtSize(text, 8.5) : x, y: this.y, size: 8.5, font: this.bold, color: NAVY });
    draw("ITEM", MARGIN + 6);
    draw("TYPE", MARGIN + 350);
    draw("QUOTE", MARGIN + 410);
    draw("AMOUNT", 0, true);
    this.y -= 20;
  }

  // One estimate line: an indented, wrapped title with its type, Quote In mark
  // and amount. A long title wraps instead of being cut off.
  itemRow(row: { indent: number; text: string; type?: string; quoted?: boolean; amount: string; bold?: boolean; wide?: boolean }) {
    const size = 10;
    const x = MARGIN + row.indent * 14;
    const lines = this.wrap(this.safe(row.text), (row.wide ? 490 : 335) - row.indent * 14, size);
    this.ensureSpace(MARGIN + 13 * lines.length + 6);
    const font = row.bold ? this.bold : this.font;
    lines.forEach((line, i) => this.page.drawText(line, { x, y: this.y - i * 13, size, font, color: INK }));
    if (row.type) this.page.drawText(this.safe(row.type), { x: MARGIN + 350, y: this.y, size: 9, font: this.font, color: MUTED });
    if (row.quoted) this.page.drawText("Quote In", { x: MARGIN + 410, y: this.y, size: 9, font: this.bold, color: rgb(0.02, 0.47, 0.27) });
    const amount = this.safe(row.amount);
    this.page.drawText(amount, { x: PAGE_SIZE[0] - MARGIN - 6 - font.widthOfTextAtSize(amount, size), y: this.y, size, font, color: INK });
    this.y -= 13 * lines.length;
    // A fine rule between lines, like the ruled lines of a ledger.
    this.page.drawLine({ start: { x: MARGIN, y: this.y + 4 }, end: { x: PAGE_SIZE[0] - MARGIN, y: this.y + 4 }, thickness: 0.4, color: HAIR });
    this.y -= 5;
  }

  // A private note under a line, one paragraph per line break.
  noteUnder(text: string, indent: number) {
    for (const paragraph of text.split(/\r?\n/)) {
      if (!paragraph.trim()) continue;
      for (const line of this.wrap(this.safe(paragraph), 490 - indent * 14, 9)) {
        this.ensureSpace();
        this.page.drawText(line, { x: MARGIN + indent * 14 + 8, y: this.y, size: 9, font: this.font, color: rgb(0.55, 0.33, 0) });
        this.y -= 11.5;
      }
    }
    this.y -= 2;
  }

  // A line to sign on, with a shorter one for the date beside it.
  signature(label: string) {
    this.ensureSpace(MARGIN + 50);
    this.y -= 30;
    const right = PAGE_SIZE[0] - MARGIN;
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: right - 150, y: this.y }, thickness: 0.7, color: INK });
    this.page.drawLine({ start: { x: right - 130, y: this.y }, end: { x: right, y: this.y }, thickness: 0.7, color: INK });
    this.y -= 13;
    this.page.drawText(this.safe(label), { x: MARGIN, y: this.y, size: 10, font: this.font, color: MUTED });
    this.page.drawText("Date", { x: right - 130, y: this.y, size: 10, font: this.font, color: MUTED });
    this.y -= 12;
  }

  // Label plus right-aligned columns; only the last column is coloured.
  compareRow(label: string, values: string[], color: ReturnType<typeof rgb>, bold = false) {
    this.ensureSpace();
    const font = bold ? this.bold : this.font;
    this.page.drawText(this.safe(label), { x: MARGIN, y: this.y, size: 10, font, color: INK });
    const edges = [292, 382, 512].map((x) => MARGIN + x);
    values.forEach((value, i) => {
      const text = this.safe(value);
      this.page.drawText(text, { x: edges[i] - font.widthOfTextAtSize(text, 10), y: this.y, size: 10, font, color: i === 2 ? color : INK });
    });
    this.y -= 15;
  }

  // A wrapped paragraph in a chosen colour.
  remark(text: string, color: ReturnType<typeof rgb>) {
    for (const line of this.wrap(this.safe(text), PAGE_SIZE[0] - MARGIN * 2, 10)) {
      this.ensureSpace();
      this.page.drawText(line, { x: MARGIN, y: this.y, size: 10, font: this.font, color });
      this.y -= 14;
    }
    this.y -= 4;
  }

  rule() {
    this.ensureSpace();
    this.page.drawLine({ start: { x: MARGIN, y: this.y + 4 }, end: { x: PAGE_SIZE[0] - MARGIN, y: this.y + 4 }, thickness: 0.5, color: RULE });
    this.y -= 6;
  }

  // Every page gets a footer rule, the document's footer text and "Page 1 of 3".
  save(): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    const right = PAGE_SIZE[0] - MARGIN;
    pages.forEach((page, i) => {
      page.drawLine({ start: { x: MARGIN, y: 40 }, end: { x: right, y: 40 }, thickness: 0.5, color: RULE });
      const label = `Page ${i + 1} of ${pages.length}`;
      page.drawText(label, { x: right - this.font.widthOfTextAtSize(label, 8), y: 28, size: 8, font: this.font, color: MUTED });
      let footer = this.safe(this.footer);
      while (footer.length > 1 && this.font.widthOfTextAtSize(footer, 8) > right - MARGIN - 90) footer = footer.slice(0, -1);
      if (footer) page.drawText(footer, { x: MARGIN, y: 28, size: 8, font: this.font, color: MUTED });
    });
    return this.doc.save();
  }
}

export async function buildProjectReportPdf(data: ReportData): Promise<Uint8Array> {
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${data.contractorName}  |  Project report  |  ${data.projectName}` });

  const range = data.dateFrom || data.dateTo ? `${data.dateFrom ?? "Start"} – ${data.dateTo ?? "Present"}` : "All time";
  b.letterhead({ name: data.contractorName, lines: [], title: "Project Report", meta: [["Prepared", data.generatedAt]] });
  b.parties([
    { label: "Project", lines: [data.projectName] },
    { label: "Date range", lines: [range] },
  ]);

  b.subheading("Credits by Category");
  let totalCredits = 0;
  for (const line of data.credits) {
    b.row(line.categoryName, formatCents(line.subtotalCents));
    totalCredits += line.subtotalCents;
  }
  b.row("Total Credits", formatCents(totalCredits), { bold: true });
  b.gap(12);

  b.subheading("Debits by Category");
  let totalDebits = 0;
  for (const line of data.debits) {
    b.row(line.categoryName, formatCents(line.subtotalCents));
    totalDebits += line.subtotalCents;
  }
  b.row("Total Debits", formatCents(totalDebits), { bold: true });
  b.gap(16);

  b.row("Net Profit", formatCents(data.netCents), { bold: true });
  b.row("Profit %", formatPct(data.profitPct), { bold: true });

  if (data.transactions && data.transactions.length > 0) {
    b.gap(20);
    b.subheading("All Entries");
    b.table(
      [
        // 512 total: the printable width of US Letter at a 50pt margin.
        { label: "Date", width: 75 },
        { label: "Type", width: 55 },
        { label: "Category", width: 120 },
        { label: "Description", width: 170 },
        { label: "Amount", width: 92, align: "right" },
      ],
      data.transactions.map((t) => [t.date, titleCase(t.type), t.categoryName, t.description ?? "", formatCents(t.amountCents)]),
    );
  }

  return b.save();
}

// Deliberately cost-only: no margin, markup, or suggested price. This is the
// sheet that gets handed to a client, so the profit calculator's figures must
// never reach it.
export async function buildEstimatePdf(data: EstimateData): Promise<Uint8Array> {
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${data.contractorName}  |  Estimate  |  ${data.projectName}` });

  b.letterhead({ name: data.contractorName, lines: [], title: "Estimate", meta: [["Prepared", data.generatedAt]] });
  b.parties([
    { label: "Client", lines: [data.clientName] },
    { label: "Project address", lines: [data.address] },
    { label: "Project", lines: [data.projectName] },
  ]);

  b.subheading("Estimated Cost");
  b.table(
    [
      { label: "Phase", width: 135 },
      { label: "Category", width: 105 },
      { label: "Description", width: 180 },
      { label: "Amount", width: 90, align: "right" },
    ],
    data.debits.map((l) => [l.phase ?? "—", l.categoryName, l.description ?? "", formatCents(l.amountCents)]),
  );
  b.gap(10);
  b.row("Total Estimated Cost", formatCents(data.totalDebitCents), { bold: true });
  if (data.markup) {
    b.row("Profit", formatCents(data.markup.profitCents));
    b.row("Contingency", formatCents(data.markup.contingencyCents));
    b.row("Client Price", formatCents(data.markup.priceCents), { bold: true });
  }

  // Only shown when the estimate actually has quoted revenue on it; an
  // estimate with no credit lines stays a pure cost sheet.
  if (data.credits.length > 0) {
    b.gap(16);
    b.subheading("Quoted");
    b.table(
      [
        { label: "Phase", width: 110 },
        { label: "Category", width: 120 },
        { label: "Description", width: 175 },
        { label: "Amount", width: 90, align: "right" },
      ],
      data.credits.map((l) => [l.phase ?? "—", l.categoryName, l.description ?? "", formatCents(l.amountCents)]),
    );
    b.gap(10);
    b.row("Total Quoted", formatCents(data.totalCreditCents), { bold: true });
  }

  return b.save();
}

export async function buildComparisonPdf(data: ComparisonData): Promise<Uint8Array> {
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${data.contractorName}  |  Estimate vs actual  |  ${data.projectName}` });

  b.letterhead({ name: data.contractorName, lines: [], title: "Estimate vs Actual", meta: [["Prepared", data.generatedAt]] });
  b.parties([{ label: "Project", lines: [data.projectName] }]);
  b.gap(12);

  b.subheading("Costs by Category");
  b.table(
    [
      { label: "Category", width: 150 },
      { label: "Estimated", width: 115, align: "right" },
      { label: "Actual", width: 115, align: "right" },
      { label: "Variance", width: 115, align: "right" },
    ],
    data.rows.map((r) => [
      r.categoryName,
      formatCents(r.estimateDebitCents),
      formatCents(r.actualDebitCents),
      formatCents(r.varianceDebitCents),
    ]),
  );
  b.gap(10);
  b.row("Total Estimated Cost", formatCents(data.totalEstimateDebitCents), { bold: true });
  b.row("Total Actual Cost", formatCents(data.totalActualDebitCents), { bold: true });
  b.row("Cost Variance", formatCents(data.totalActualDebitCents - data.totalEstimateDebitCents), { bold: true });

  b.gap(16);
  b.subheading("Income by Category");
  b.table(
    [
      { label: "Category", width: 150 },
      { label: "Estimated", width: 115, align: "right" },
      { label: "Actual", width: 115, align: "right" },
      { label: "Variance", width: 115, align: "right" },
    ],
    data.rows.map((r) => [
      r.categoryName,
      formatCents(r.estimateCreditCents),
      formatCents(r.actualCreditCents),
      formatCents(r.varianceCreditCents),
    ]),
  );
  b.gap(10);
  b.row("Total Estimated Income", formatCents(data.totalEstimateCreditCents), { bold: true });
  b.row("Total Actual Income", formatCents(data.totalActualCreditCents), { bold: true });

  return b.save();
}

export async function buildOverheadPdf(data: OverheadData): Promise<Uint8Array> {
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${data.contractorName}  |  ${OVERHEAD_LABEL}  |  ${data.year}` });

  b.letterhead({ name: data.contractorName, lines: [], title: OVERHEAD_LABEL, meta: [["Year", String(data.year)], ["Prepared", data.generatedAt]] });
  b.gap(12);

  b.table(
    [
      // 512 total: the printable width of US Letter at a 50pt margin.
      { label: "Date", width: 75 },
      { label: "Category", width: 135 },
      { label: "Description", width: 210 },
      { label: "Amount", width: 92, align: "right" },
    ],
    data.expenses.map((e) => [e.date, e.categoryName, e.description ?? "", formatCents(e.amountCents)]),
  );

  b.gap(12);
  b.row(`Total ${OVERHEAD_LABEL} (${data.year})`, formatCents(data.totalCents), { bold: true });

  return b.save();
}

export async function buildAnnualSummaryPdf(data: AnnualSummaryData): Promise<Uint8Array> {
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${data.contractorName}  |  ${data.year} Annual Summary` });

  b.letterhead({ name: data.contractorName, lines: [], title: "Annual Summary", meta: [["Year", String(data.year)], ["Prepared", data.generatedAt]] });
  b.gap(12);

  b.table(
    [
      // Sums to exactly 512 — the printable width of US Letter at a 50pt
      // margin. These previously totalled 572 and ran off the right edge.
      { label: "Project", width: 145 },
      { label: "Status", width: 67 },
      { label: "Income", width: 75, align: "right" },
      { label: "Expense", width: 75, align: "right" },
      { label: "Net", width: 75, align: "right" },
      { label: "Profit %", width: 75, align: "right" },
    ],
    data.projects.map((p) => [
      p.name,
      titleCase(p.status),
      formatCents(p.incomeCents),
      formatCents(p.expenseCents),
      formatCents(p.netCents),
      formatPct(p.profitPct),
    ]),
  );

  b.gap(16);
  b.row("Total Project Net", formatCents(data.projects.reduce((s, p) => s + p.netCents, 0)), { bold: true });
  b.row(OVERHEAD_LABEL, `(${formatCents(data.overheadCents)})`);
  b.row("Annual Net Profit", formatCents(data.grandNetCents), { bold: true });

  return b.save();
}

export async function buildAnnualDetailedPdf(data: AnnualDetailedData): Promise<Uint8Array> {
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${data.contractorName}  |  ${data.year} Detailed Expense Report` });

  b.letterhead({ name: data.contractorName, lines: [], title: "Detailed Expense Report", meta: [["Year", String(data.year)], ["Prepared", data.generatedAt]] });
  b.gap(12);

  const columns: Column[] = [
    { label: "Date", width: 70 },
    { label: "Type", width: 55 },
    { label: "Category", width: 120 },
    { label: "Description", width: 175 },
    { label: "Amount", width: 92, align: "right" },
  ];

  for (const project of data.projects) {
    b.subheading(project.name);
    b.table(
      columns,
      project.transactions.map((t) => [t.date, t.type === "CREDIT" ? "Credit" : "Debit", t.categoryName, t.description ?? "", formatCents(t.amountCents)]),
    );
    b.gap(10);
  }

  if (data.overhead.length > 0) {
    b.subheading(OVERHEAD_LABEL);
    b.table(
      columns,
      data.overhead.map((t) => [t.date, "Debit", t.categoryName, t.description ?? "", formatCents(t.amountCents)]),
    );
  }

  return b.save();
}

export async function buildAnnualLedgerPdf(data: AnnualLedgerData): Promise<Uint8Array> {
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${data.contractorName}  |  ${data.year} Annual Ledger` });

  b.letterhead({ name: data.contractorName, lines: [], title: "Annual Ledger", meta: [["Year", String(data.year)], ["Prepared", data.generatedAt]] });
  b.gap(12);

  const columns: Column[] = [
    { label: "Date", width: 70 },
    { label: "Source", width: 170 },
    { label: "Category", width: 150 },
    { label: "Amount", width: 122, align: "right" },
  ];

  b.subheading("Credits by Date");
  b.table(
    columns,
    data.credits.map((l) => [l.date, l.source, l.categoryName, formatCents(l.amountCents)]),
  );
  b.gap(10);

  b.subheading("Debits by Date");
  b.table(
    columns,
    data.debits.map((l) => [l.date, l.source, l.categoryName, formatCents(l.amountCents)]),
  );
  b.gap(16);

  b.row("Total Credits", formatCents(data.totalCredits), { bold: true });
  b.row("Total Debits", formatCents(data.totalDebits), { bold: true });
  b.row("Net Profit", formatCents(data.netCents), { bold: true });

  return b.save();
}

export interface ConsultingPdfEntry {
  date: string;
  minutes: number;
  rateCents: number | null;
  amountCents: number;
  summary: string | null;
}

export interface ConsultingPdfExpense {
  date: string;
  category: string;
  description: string | null;
  amountCents: number;
}

export interface ConsultingPdfSection {
  title: string;
  entries: ConsultingPdfEntry[];
  expenses: ConsultingPdfExpense[];
  minutes: number;
  amountCents: number;
}

export interface ConsultingPdfData {
  // The company logo as a data URL, when one is saved.
  logo?: string | null;
  consultantName: string;
  engagementName: string;
  clientName: string | null;
  // "Bill 2", or "Complete time log" when every bill is printed together.
  scopeLabel: string;
  generatedAt: string;
  sections: ConsultingPdfSection[];
  totalMinutes: number;
  totalCents: number;
  expenseCents: number;
  // How much of the printed charges payments have already covered.
  paidCents: number;
  balanceCents: number;
  // Listed only on the complete log, where the whole payment history is shown.
  payments?: { date: string; amountCents: number; note: string | null }[];
  // True when any hours lack a rate, so the totals are understood as partial.
  hasUnrated: boolean;
}

function formatHours(minutes: number): string {
  return `${(minutes / 60).toFixed(2)} hrs`;
}

export async function buildConsultingPdf(data: ConsultingPdfData): Promise<Uint8Array> {
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${data.consultantName}  |  ${data.engagementName}` });

  b.letterhead({ name: data.consultantName, lines: [], title: "Time Log", meta: [["Prepared", data.generatedAt]] });
  b.parties([
    { label: "Client", lines: [data.clientName] },
    { label: "Engagement", lines: [data.engagementName, data.scopeLabel] },
  ]);

  for (const section of data.sections) {
    b.subheading(section.title);
    if (section.entries.length === 0 && section.expenses.length === 0) {
      b.text("Nothing logged.", { size: 10 });
    }
    for (const e of section.entries) {
      b.logEntry(
        {
          date: e.date,
          hours: formatHours(e.minutes),
          rate: e.rateCents === null ? "—" : `${formatCents(e.rateCents)}/hr`,
          amount: e.rateCents === null ? "—" : formatCents(e.amountCents),
        },
        e.summary,
      );
    }
    for (const x of section.expenses) {
      b.logEntry({ date: x.date, hours: x.category, rate: "Expense", amount: formatCents(x.amountCents) }, x.description);
    }
    b.rule();
    b.row(`${section.title} total — ${formatHours(section.minutes)}`, formatCents(section.amountCents), { bold: true });
    b.gap(8);
  }

  b.gap(6);
  b.row("Total hours", formatHours(data.totalMinutes), { bold: true });
  if (data.expenseCents > 0) {
    b.row("Time", formatCents(data.totalCents - data.expenseCents));
    b.row("Expenses", formatCents(data.expenseCents));
  }
  b.row("Total amount", formatCents(data.totalCents), { bold: true });
  if (data.paidCents > 0) b.row("Payments received", `(${formatCents(data.paidCents)})`);
  b.row("Balance due", formatCents(data.balanceCents), { bold: true });
  if (data.hasUnrated) {
    b.gap(4);
    b.text("Some hours have no hourly rate set and are not included in the amounts above.", { size: 9 });
  }

  if (data.payments && data.payments.length > 0) {
    b.gap(14);
    b.subheading("Payments");
    b.table(
      [
        { label: "Date", width: 90 },
        { label: "Note", width: 322 },
        { label: "Amount", width: 100, align: "right" },
      ],
      data.payments.map((p) => [p.date, p.note ?? "", formatCents(p.amountCents)]),
    );
  }

  return b.save();
}

export interface ClientDocumentData {
  kind: "ESTIMATE" | "CONTRACT";
  projectName: string;
  jobNumber: string | null;
  // Already written out, e.g. "December 2, 2026".
  dateText: string;
  summary: string | null;
  contractor: { company: string | null; name: string; address: string | null; phone: string | null; hic: string | null; csl: string | null };
  clientNames: string[];
  address: string | null;
  startDateText: string | null;
  completionDateText: string | null;
  // Names only, plus a price per phase when the contractor chose to show it.
  // There is never any per-line money here.
  phases: {
    number: number;
    name: string;
    priceCents: number | null;
    trades: { number: number; name: string; lines: { number: string; level: number; title: string }[] }[];
  }[];
  // The original scope's price; change orders are added under it.
  totalCents: number;
  changeOrders: { code: string; description: string; priceCents: number }[];
  payments: { label: string; dueWhen: string; amountCents: number }[];
  terms: string[];
  // The company logo as a data URL, when one is saved.
  logo?: string | null;
}

// What the client sees: the scope phase by phase, one price, and either the
// estimate's disclaimers or a full home improvement contract. Line prices, the
// labor/material split, profit, contingency and private notes are never passed
// in, so none can leak into it.
export async function buildClientDocumentPdf(data: ClientDocumentData): Promise<Uint8Array> {
  const company = data.contractor.company ?? data.contractor.name;
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${company}  |  ${data.kind === "CONTRACT" ? "Home Improvement Contract" : "Estimate"}  |  ${data.projectName}` });
  const c = data.contractor;
  const contract = data.kind === "CONTRACT";

  // Who is offering the work, with the registration numbers up front.
  b.letterhead({
    name: company,
    lines: [c.company ? c.name : null, c.address, c.phone, c.hic ? `HIC Registration #: ${c.hic}` : null, c.csl ? `CS License #: ${c.csl}` : null],
    title: contract ? "Home Improvement Contract" : "Estimate",
    meta: [
      ["Date", data.dateText],
      ["Job #", data.jobNumber],
    ],
  });
  b.parties([
    { label: contract ? "Homeowner" : "Prepared for", lines: data.clientNames },
    { label: contract ? "Property" : "Project address", lines: [data.address] },
    { label: "Project", lines: [data.projectName, data.jobNumber ? `Job ${data.jobNumber}` : null] },
  ]);
  if (data.summary) {
    b.panel("Project summary", data.summary);
  }

  b.subheading("Scope of work");
  for (const phase of data.phases) {
    b.keep(80);
    b.band(`Phase ${phase.number}: ${phase.name}`, phase.priceCents === null ? undefined : formatCents(phase.priceCents));
    for (const trade of phase.trades) {
      b.itemRow({ indent: 1, text: `${trade.number}  ${trade.name}`, amount: "", bold: true, wide: true });
      for (const line of trade.lines) b.itemRow({ indent: line.level + 1, text: `${line.number}  ${line.title}`, amount: "", wide: true });
    }
  }

  b.gap(8);
  b.totalBar(contract ? "Total contract price (including all finance charges)" : "Total project price", formatCents(data.totalCents));

  // A contract is the original scope; change orders are separate forms signed after it.
  if (!contract && data.changeOrders.length > 0) {
    b.subheading("Change orders");
    for (const o of data.changeOrders) {
      b.row(o.code, formatCents(o.priceCents), { bold: true });
      b.paragraph(o.description);
    }
    b.totalBar("Total with change orders", formatCents(data.totalCents + data.changeOrders.reduce((s, o) => s + o.priceCents, 0)));
  }

  if (contract) {
    // The notices and terms Massachusetts requires in a home improvement
    // contract (M.G.L. c. 142A; https://www.mass.gov/info-details/home-improvement-contract-sample-language).
    b.gap(10);
    b.subheading("Required permits");
    b.statement(
      "All building permits required for this work will be secured by the contractor as the homeowner's agent. Owners who secure their own building permits, or who deal with unregistered contractors, are not eligible for the Guaranty Fund provisions of M.G.L. chapter 142A.",
    );

    b.subheading("Proposed start and completion schedule");
    b.row("Work begins", data.startDateText ?? "");
    b.row("Work substantially complete", data.completionDateText ?? "");
    b.statement("This schedule will be followed unless circumstances beyond the contractor's control arise.");

    b.subheading("Payment schedule");
    for (const p of data.payments) b.row(`${p.label}  (${p.dueWhen})`, formatCents(p.amountCents));
    b.rule();
    b.row("Total contract price", formatCents(data.totalCents), { bold: true });
    b.statement(
      "By law, any deposit or down payment required before work begins cannot be more than one-third of the total contract price, or the actual cost of any material or equipment of a special-order or custom-made nature that must be ordered in advance so the project can stay on schedule. The law forbids demanding final payment until the contract is completed to the satisfaction of all parties.",
      { size: 9 },
    );

    b.subheading("Express warranty");
    b.statement("Is an express warranty being provided by the contractor?     Yes [      ]     No [      ]     All terms of the warranty must be attached to this contract.", { size: 9 });
    b.statement(
      "Subcontractors: the contractor agrees to be solely responsible for completion of the work described, regardless of the actions of any third party or subcontractor the contractor uses, and for all payments to subcontractors for materials and labor under this agreement.",
      { size: 9 },
    );
  }

  if (data.terms.length > 0) {
    b.gap(10);
    b.keep(70);
    b.subheading(contract ? "Terms and conditions" : "Terms and disclaimers");
    data.terms.forEach((text, i) => b.numbered(i + 1, text));
  }

  if (contract) {
    // The signing paragraph and the signatures stay on one page: a signature
    // alone on a page, away from what it signs, is a classic contract flaw.
    b.keep(430);
    b.subheading("Contract acceptance");
    b.statement(
      "Upon signing, this document becomes a binding contract under law. Unless otherwise noted in this document, this contract does not place any lien or other security interest on the residence. No work can begin before this contract is signed and the owner has received a copy of it. Any change to this contract must be in writing and agreed to by both parties. Two identical copies must be signed: one for the homeowner and one for the contractor.",
      { size: 9 },
    );
    b.statement(
      "All home improvement contractors and subcontractors must be registered. Questions about a contractor's or subcontractor's registration may be directed to the Office of Consumer Affairs and Business Regulation, Home Improvement Contractor Program, 1 Federal Street, Suite 0720, Boston, MA 02110, 617-973-8787.",
      { size: 9 },
    );
    b.statement(
      "The homeowner's rights under the Home Improvement Contractor Law (M.G.L. chapter 142A) and other consumer protection laws, including chapter 93A, cannot be waived, even by agreement. Goods sold in Massachusetts also carry an implied warranty of merchantability and fitness for a particular purpose.",
      { size: 9 },
    );
    b.statement(
      "You may cancel this agreement if it was signed at a place other than the contractor's normal place of business, provided you notify the contractor in writing at the contractor's main office or branch office, by ordinary mail posted, by telegram sent or by delivery, not later than midnight of the third business day following the signing of this agreement. A notice of cancellation is attached.",
      { bold: true, size: 10 },
    );
    b.keep(190);
    b.gap(8);
    b.statement("DO NOT SIGN THIS CONTRACT IF THERE ARE ANY BLANK SPACES", { bold: true, size: 11 });
    for (const name of data.clientNames.length ? data.clientNames : [""]) b.signature(name ? `Homeowner signature: ${name}` : "Homeowner signature");
    b.signature(`Contractor signature: ${c.company ?? c.name}${c.company ? `, by ${c.name}` : ""}`);

    // The notice the homeowner can send back, on a page of its own.
    b.newPage();
    b.heading("Notice of Cancellation", 16);
    b.text(`${data.projectName}  -  ${c.company ?? c.name}`, { size: 11, color: INK });
    b.gap(8);
    b.text("Date of transaction: ______________________", { size: 11, color: INK });
    b.gap(6);
    b.statement("You may cancel this transaction, without penalty or obligation, within three business days from the above date.");
    b.statement(
      "If you cancel, any property traded in, any payments made by you under this contract or sale, and any negotiable instruments executed by you will be returned within ten business days following the receipt by the seller of your cancellation notice, and any security interest arising out of the transaction will be cancelled.",
    );
    b.statement(
      "If you cancel, you must make available to the seller at your residence, in substantially as good condition as when received, any goods delivered to you under this contract or sale; or you may, if you wish, comply with the instructions of the seller regarding the return shipment of the goods at the seller's expense and risk. If you make the goods available and the seller does not pick them up within twenty days of the date of cancellation, you may retain or dispose of the goods without any further obligation. If you fail to make the goods available to the seller, or if you agree to return the goods to the seller and fail to do so, then you remain liable for performance of all obligations under the contract.",
    );
    b.statement(
      `To cancel this transaction, mail or deliver a signed and dated copy of this cancellation notice, or any other written notice, to ${c.company ?? c.name}${c.address ? `, ${c.address}` : ""}, not later than midnight of ______________________ (date).`,
    );
    b.gap(6);
    b.statement("I hereby cancel this transaction.", { bold: true });
    b.signature("Buyer's signature");
  }
  return b.save();
}

export interface InternalEstimateData {
  projectName: string;
  jobNumber: string | null;
  contractorName: string;
  licenses?: string | null;
  clientNames: string[];
  address: string | null;
  summary: string | null;
  generatedAt: string;
  totals: { costCents: number; profitCents: number; contingencyCents: number; priceCents: number; changePriceCents: number };
  phases: {
    number: number;
    name: string;
    costCents: number;
    profitCents: number;
    contingencyCents: number;
    priceCents: number;
    trades: {
      number: number;
      name: string;
      sqft: number | null;
      notes: string | null;
      totalCents: number;
      // The category's own line is its row, so its type, Quote In and notes ride on that row.
      own: { kind: string; quoted: boolean; notes: string | null } | null;
      lines: { number: string; level: number; title: string; kind: string; quoted: boolean; totalCents: number; notes: string | null; changeOrder: boolean }[];
    }[];
  }[];
  changeOrders: { code: string; description: string; costCents: number; priceCents: number; dueWhen: string }[];
  schedule: { label: string; dueWhen: string; amountCents: number }[];
  logo?: string | null;
}

const KIND_NAMES: Record<string, string> = { LABOR: "Labor", MATERIAL: "Material", OTHER: "Other" };

// The whole estimate for your own use: every phase, category and line with its
// figure, notes, which prices are real quotes, profit, contingency and the
// payment schedule. Not for the client: it shows cost and profit.
export async function buildInternalEstimatePdf(data: InternalEstimateData): Promise<Uint8Array> {
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${data.contractorName}  |  Internal estimate, not for the client  |  ${data.projectName}` });
  const t = data.totals;

  b.letterhead({
    name: data.contractorName,
    lines: [data.licenses, "Not for the client: shows cost and profit"],
    title: "Internal Estimate",
    meta: [
      ["Prepared", data.generatedAt],
      ["Job #", data.jobNumber],
    ],
  });
  b.parties([
    { label: "Client", lines: data.clientNames },
    { label: "Project address", lines: [data.address] },
    { label: "Project", lines: [data.projectName, data.jobNumber ? `Job ${data.jobNumber}` : null] },
  ]);
  if (data.summary) {
    b.panel("Project summary", data.summary);
  }

  b.subheading("Summary");
  b.row("Estimated cost", formatCents(t.costCents));
  b.row("Profit", formatCents(t.profitCents));
  b.row("Contingency", formatCents(t.contingencyCents));
  b.totalBar("Client price", formatCents(t.priceCents));
  if (t.changePriceCents > 0) b.text(`Includes ${formatCents(t.changePriceCents)} of change orders.`, { size: 9 });

  for (const phase of data.phases) {
    b.gap(6);
    b.keep(110);
    b.band(`Phase ${phase.number}: ${phase.name}`, formatCents(phase.priceCents));
    if (phase.trades.length === 0) {
      b.text("Nothing in this phase yet.", { size: 10 });
      continue;
    }
    b.itemHeads();
    for (const trade of phase.trades) {
      b.itemRow({
        indent: 0,
        text: `${trade.number}  ${trade.name}${trade.sqft ? `  (${trade.sqft.toLocaleString("en-US")} sq ft)` : ""}`,
        type: trade.own ? KIND_NAMES[trade.own.kind] : undefined,
        quoted: trade.own?.quoted,
        amount: formatCents(trade.totalCents),
        bold: true,
      });
      if (trade.notes) b.noteUnder(trade.notes, 0);
      if (trade.own?.notes) b.noteUnder(trade.own.notes, 0);
      for (const line of trade.lines) {
        b.itemRow({
          indent: line.level,
          text: `${line.number}  ${line.title}`,
          type: line.changeOrder ? "Change order" : KIND_NAMES[line.kind],
          quoted: line.quoted,
          amount: formatCents(line.totalCents),
        });
        if (line.notes) b.noteUnder(line.notes, line.level);
      }
    }
    b.gap(4);
    b.keep(90);
    b.row("Cost", formatCents(phase.costCents));
    b.row("Profit", formatCents(phase.profitCents));
    b.row("Contingency", formatCents(phase.contingencyCents));
    b.row("Phase price", formatCents(phase.priceCents), { bold: true });
  }

  if (data.changeOrders.length > 0) {
    b.subheading("Change orders");
    for (const o of data.changeOrders) {
      b.row(`${o.code}  (your cost ${formatCents(o.costCents)}, due ${o.dueWhen})`, formatCents(o.priceCents), { bold: true });
      b.paragraph(o.description);
    }
  }

  if (data.schedule.length > 0) {
    b.subheading("Payment schedule");
    for (const s of data.schedule) b.row(`${s.label}  (${s.dueWhen})`, formatCents(s.amountCents));
  }
  return b.save();
}

export interface ChangeOrderData {
  code: string;
  projectName: string;
  jobNumber: string | null;
  contractorName: string;
  licenses?: string | null;
  clientNames: string[];
  address: string | null;
  date: string;
  phase: string;
  description: string;
  dueWhen: string;
  // Client prices only: cost and profit never appear on this form.
  originalCents: number;
  earlierCents: number;
  priceCents: number;
  logo?: string | null;
}

// The form the client signs to approve added work.
export async function buildChangeOrderPdf(data: ChangeOrderData): Promise<Uint8Array> {
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${data.contractorName}  |  Change Order ${data.code}  |  ${data.projectName}` });

  b.letterhead({
    name: data.contractorName,
    lines: [data.licenses],
    title: "Change Order",
    meta: [
      ["No.", data.code],
      ["Date", data.date],
    ],
  });
  b.parties([
    { label: "Client", lines: data.clientNames },
    { label: "Project address", lines: [data.address] },
    { label: "Project", lines: [data.projectName, data.jobNumber ? `Job ${data.jobNumber}` : null] },
  ]);

  b.subheading("Description of change");
  b.text(data.phase, { size: 10 });
  for (const line of data.description.split(/\r?\n/)) if (line.trim()) b.remark(line, INK);

  b.subheading("Price and payment");
  b.row("Price of this change", formatCents(data.priceCents), { bold: true });
  b.row("Payment due", data.dueWhen);

  b.subheading("Contract total");
  b.row("Original contract price", formatCents(data.originalCents));
  b.row("Earlier change orders", formatCents(data.earlierCents));
  b.row("This change order", formatCents(data.priceCents));
  b.totalBar("New contract total", formatCents(data.originalCents + data.earlierCents + data.priceCents));

  b.gap(8);
  b.remark(
    "By signing below, the client approves the change described above and agrees to pay the price shown on the terms shown. All other terms of the original agreement stay the same.",
    INK,
  );
  for (const name of data.clientNames.length ? data.clientNames : [""]) b.signature(name ? `Client signature: ${name}` : "Client signature");
  b.signature(`Contractor signature: ${data.contractorName}`);
  return b.save();
}

// ---- Charts in the job report ----------------------------------------------

const hex = (value: string) => rgb(parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255);
// The same validated order as on screen, in its light-mode steps.
const CHART = {
  phases: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#6250d6"].map(hex),
  other: hex("#898781"),
  profit: hex("#008300"),
  bad: hex("#d03b3b"),
  estimate: hex("#b4b2a9"),
  blue: hex("#2a78d6"),
  orange: hex("#eb6834"),
};
const whole = (cents: number) => `${cents < 0 ? "-" : ""}$${Math.round(Math.abs(cents) / 100).toLocaleString("en-US")}`;
const chartDay = (iso: string, withYear: boolean) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "2-digit" } : {}), timeZone: "UTC" });

// A ring segment as an SVG path around (0, 0); angles run clockwise from the top.
function ringPath(inner: number, outer: number, a0: number, a1: number): string {
  const at = (r: number, a: number) => `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
  if (a1 - a0 >= Math.PI * 2 - 0.001) {
    const ring = (r: number, sweep: number) => `M0 ${-r} A${r} ${r} 0 1 ${sweep} 0 ${r} A${r} ${r} 0 1 ${sweep} 0 ${-r}Z`;
    return `${ring(outer, 1)} ${ring(inner, 0)}`;
  }
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${at(outer, a0)} A${outer} ${outer} 0 ${large} 1 ${at(outer, a1)} L${at(inner, a1)} A${inner} ${inner} 0 ${large} 0 ${at(inner, a0)}Z`;
}

function drawJobCharts(b: PdfBuilder, charts: JobCharts) {
  const sliceColor = (s: JobCharts["split"][number]) => (s.kind === "profit" ? CHART.profit : s.kind === "other" ? CHART.other : CHART.phases[s.slot ?? 0]);
  const profitRow = charts.compare[charts.compare.length - 1];

  b.gap(8);
  b.subheading("Charts");

  // Where the price goes: a donut for the estimate and one for what has been
  // spent, each with a line from every slice to its name and figure.
  const views = [
    { name: "Estimate", cents: (s: JobCharts["split"][number]) => s.estimateCents, profit: profitRow.estimateCents, caption: "Planned profit" },
    { name: charts.done ? "Actual" : "Actual so far", cents: (s: JobCharts["split"][number]) => s.actualCents, profit: profitRow.actualCents, caption: charts.done ? "Profit" : "Profit if no more costs" },
  ];
  for (const v of views) {
    const HEIGHT = 214;
    b.canvas(HEIGHT, ({ page, font, bold, left, width, top, safe }) => {
      const cx = left + width / 2;
      const cyDown = 112; // measured down from the block's top
      const R = 80;
      const slices = charts.split.filter((s) => v.cents(s) > 0);
      const total = slices.reduce((sum, s) => sum + v.cents(s), 0);
      page.drawText(safe(v.name), { x: left, y: top - 10, size: 10, font: bold, color: INK });
      if (total === 0) {
        page.drawText("Nothing to show yet.", { x: left, y: top - 28, size: 9, font, color: MUTED });
        return;
      }

      let angle = 0;
      const gap = slices.length > 1 ? 0.014 : 0;
      const callouts = slices.map((s) => {
        const span = (v.cents(s) / total) * Math.PI * 2;
        const a0 = angle + gap / 2;
        const mid = angle + span / 2;
        page.drawSvgPath(ringPath(50, R, a0, Math.max(a0 + 0.001, angle + span - gap / 2)), { x: cx, y: top - cyDown, color: sliceColor(s), borderWidth: 0 });
        angle += span;
        return {
          name: safe(s.label),
          figure: `${whole(v.cents(s))}   ${Math.round((v.cents(s) / total) * 100)}%`,
          side: Math.sin(mid) >= 0 ? 1 : -1,
          ax: cx + (R + 1) * Math.sin(mid),
          ayDown: cyDown - (R + 1) * Math.cos(mid),
          topDown: 0,
        };
      });
      // Each label sits on the side its slice faces, kept clear of its neighbours.
      const LABEL = 21;
      for (const side of [1, -1]) {
        const group = callouts.filter((c) => c.side === side).sort((a, b) => a.ayDown - b.ayDown);
        let floor = 4;
        for (const c of group) {
          c.topDown = Math.max(c.ayDown - LABEL / 2, floor);
          floor = c.topDown + LABEL + 5;
        }
        let ceiling = HEIGHT - 4;
        for (let i = group.length - 1; i >= 0; i--) {
          group[i].topDown = Math.min(group[i].topDown, ceiling - LABEL);
          ceiling = group[i].topDown - 5;
        }
      }
      for (const c of callouts) {
        const eyDown = c.topDown + LABEL / 2;
        const ey = top - eyDown;
        const elbow = cx + c.side * (R + 14);
        page.drawLine({ start: { x: c.ax, y: top - c.ayDown }, end: { x: elbow, y: ey }, thickness: 0.6, color: MUTED });
        page.drawLine({ start: { x: elbow, y: ey }, end: { x: cx + c.side * (R + 20), y: ey }, thickness: 0.6, color: MUTED });
        const x = c.side === 1 ? cx + c.side * (R + 24) : cx + c.side * (R + 24) - Math.max(bold.widthOfTextAtSize(c.name, 8.5), font.widthOfTextAtSize(c.figure, 8.5));
        const place = (text: string, f: PDFFont, y: number, color: ReturnType<typeof rgb>) =>
          page.drawText(text, { x: c.side === 1 ? x : cx + c.side * (R + 24) - f.widthOfTextAtSize(text, 8.5), y, size: 8.5, font: f, color });
        place(c.name, bold, top - c.topDown - 8, INK);
        place(c.figure, font, top - c.topDown - 8 - 10.5, MUTED);
      }

      const caption = safe(v.profit < 0 ? "Loss" : v.caption);
      page.drawText(caption, { x: cx - font.widthOfTextAtSize(caption, 7) / 2, y: top - cyDown + 4, size: 7, font, color: MUTED });
      const amount = whole(v.profit);
      page.drawText(amount, { x: cx - bold.widthOfTextAtSize(amount, 14) / 2, y: top - cyDown - 12, size: 14, font: bold, color: v.profit < 0 ? CHART.bad : INK });
    });
  }

  // Each phase against its estimate, then profit.
  b.gap(8);
  b.keep(280);
  b.subheading("Estimate against actual", 11);
  b.canvas(18, ({ page, font, left, top }) => {
    let x = left;
    for (const [name, color] of [["Estimate", CHART.estimate], ["Actual", CHART.blue], ["Over the estimate", CHART.bad]] as const) {
      page.drawRectangle({ x, y: top - 10, width: 8, height: 8, color });
      page.drawText(name, { x: x + 12, y: top - 9, size: 8.5, font, color: MUTED });
      x += 22 + font.widthOfTextAtSize(name, 8.5);
    }
  });
  const rows = charts.compare;
  // "$4.8K", "$39.7K", "$103K": short enough to stand over a column.
  const compact = (cents: number) => {
    const a = Math.abs(cents) / 100;
    const sign = cents < 0 ? "-" : "";
    if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(1)}M`;
    if (a >= 100_000) return `${sign}$${Math.round(a / 1000)}K`;
    if (a >= 1000) return `${sign}$${(a / 1000).toFixed(1).replace(/\.0$/, "")}K`;
    return `${sign}$${Math.round(a)}`;
  };
  const tag = (r: (typeof rows)[number]) => (r.kind === "profit" ? "Profit" : /^Phase (\d+):/.exec(r.label)?.[1] ?? "Other");
  const HEIGHT = 190;
  b.canvas(HEIGHT, ({ page, font, bold, left, width, top }) => {
    const plotLeft = left + 34;
    const plotRight = left + width - 4;
    const baseline = top - HEIGHT + 16;
    const ceiling = top - 14; // room above the tallest column for its value
    const max = Math.max(1, ...rows.flatMap((r) => [Math.abs(r.estimateCents), Math.abs(r.actualCents)]));
    const ticks = niceTicks(max);
    const yMax = ticks[ticks.length - 1] || max;
    const rise = (cents: number) => (Math.abs(cents) / yMax) * (ceiling - 10 - baseline);
    const slot = (plotRight - plotLeft) / rows.length;
    const bar = Math.min(22, slot * 0.38);

    for (const t of ticks) {
      const y = baseline + rise(t);
      page.drawLine({ start: { x: plotLeft, y }, end: { x: plotRight, y }, thickness: 0.5, color: RULE });
      const label = compact(t);
      page.drawText(label, { x: plotLeft - 4 - font.widthOfTextAtSize(label, 7.5), y: y - 2.5, size: 7.5, font, color: MUTED });
    }
    rows.forEach((r, i) => {
      const cx = plotLeft + slot * (i + 0.5);
      const actualColor = r.kind === "profit" ? (r.actualCents < 0 ? CHART.bad : CHART.profit) : r.actualCents > r.estimateCents ? CHART.bad : CHART.blue;
      for (const [cents, x, color, strong] of [[r.estimateCents, cx - bar - 1, CHART.estimate, false], [r.actualCents, cx + 1, actualColor, true]] as const) {
        const h = rise(cents);
        if (h > 0) page.drawRectangle({ x, y: baseline, width: bar, height: Math.max(1, h), color });
        if (cents !== 0) {
          const text = compact(cents);
          const f = strong ? bold : font;
          page.drawText(text, { x: x + bar / 2 - f.widthOfTextAtSize(text, 6.5) / 2, y: baseline + Math.max(1, h) + 3, size: 6.5, font: f, color: strong ? INK : MUTED });
        }
      }
      const label = tag(r);
      const f = r.kind === "profit" ? bold : font;
      page.drawText(label, { x: cx - f.widthOfTextAtSize(label, 8) / 2, y: baseline - 11, size: 8, font: f, color: INK });
    });
    page.drawLine({ start: { x: plotLeft, y: baseline }, end: { x: plotRight, y: baseline }, thickness: 0.8, color: RULE });
  });
  // The phases under the numbers.
  const names = rows.flatMap((r) => {
    const m = /^Phase (\d+): (.*)$/.exec(r.label);
    return m ? [{ n: m[1], name: m[2] }] : [];
  });
  if (names.length > 0) {
    const perRow = 3;
    b.canvas(Math.ceil(names.length / perRow) * 11 + 4, ({ page, font, bold, left, width, top, safe }) => {
      names.forEach((p, i) => {
        const x = left + (i % perRow) * (width / perRow);
        const y = top - 8 - Math.floor(i / perRow) * 11;
        page.drawText(p.n, { x, y, size: 8, font: bold, color: INK });
        page.drawText(safe(p.name), { x: x + 11, y, size: 8, font, color: MUTED });
      });
    });
  }

  // Running totals over the life of the job.
  const h = charts.history;
  if (!h) return;
  const series = [
    { name: "Money received", color: CHART.blue, points: h.received },
    { name: "Costs", color: CHART.orange, points: h.costs },
  ].map((s) => ({ ...s, last: s.points.at(-1)?.cents ?? 0 }));
  b.gap(8);
  b.keep(210);
  b.subheading("Money in and out", 11);
  b.canvas(166, ({ page, font, bold, left, width, top }) => {
    // Legend with the figures, so no label has to ride the lines.
    let lx = left;
    for (const s of series) {
      page.drawLine({ start: { x: lx, y: top - 6 }, end: { x: lx + 14, y: top - 6 }, thickness: 2, color: s.color });
      const text = `${s.name}  `;
      page.drawText(text, { x: lx + 19, y: top - 9, size: 8.5, font, color: MUTED });
      const figure = whole(s.last);
      page.drawText(figure, { x: lx + 19 + font.widthOfTextAtSize(text, 8.5), y: top - 9, size: 8.5, font: bold, color: INK });
      lx += 36 + font.widthOfTextAtSize(text, 8.5) + bold.widthOfTextAtSize(figure, 8.5);
    }

    const px0 = left + 42;
    const px1 = left + width - 6;
    const py0 = top - 140;
    const py1 = top - 22;
    const topValue = Math.max(h.priceCents, ...h.costs.map((p) => p.cents), ...h.received.map((p) => p.cents), 1);
    const ticks = niceTicks(topValue);
    const yMax = ticks[ticks.length - 1] || topValue;
    const x0 = dayNumber(h.start);
    const x1 = Math.max(dayNumber(h.end), x0 + 1);
    const xAt = (iso: string) => px0 + ((dayNumber(iso) - x0) / (x1 - x0)) * (px1 - px0);
    const yAt = (cents: number) => py0 + (cents / yMax) * (py1 - py0);

    for (const t of ticks) {
      page.drawLine({ start: { x: px0, y: yAt(t) }, end: { x: px1, y: yAt(t) }, thickness: 0.5, color: RULE });
      const label = t >= 10_000_00 ? `$${Math.round(t / 100_000)}K` : whole(t);
      page.drawText(label, { x: px0 - 5 - font.widthOfTextAtSize(label, 7.5), y: yAt(t) - 2.5, size: 7.5, font, color: MUTED });
    }
    // What the job is worth, the line the money in climbs toward.
    page.drawLine({ start: { x: px0, y: yAt(h.priceCents) }, end: { x: px1, y: yAt(h.priceCents) }, thickness: 0.8, color: MUTED });
    page.drawText(`Client price ${whole(h.priceCents)}`, { x: px0 + 3, y: yAt(h.priceCents) - 9, size: 7.5, font, color: MUTED });

    const withYear = x1 - x0 > 330;
    const days = [h.start, ...(x1 - x0 > 20 ? [new Date(((x0 + x1) / 2) * 86_400_000).toISOString().slice(0, 10)] : []), h.end].filter((d, i, all) => all.indexOf(d) === i);
    days.forEach((d, i) => {
      const label = chartDay(d, withYear);
      const w = font.widthOfTextAtSize(label, 7.5);
      const x = i === 0 ? px0 : i === days.length - 1 ? px1 - w : xAt(d) - w / 2;
      page.drawText(label, { x, y: py0 - 12, size: 7.5, font, color: MUTED });
    });

    for (const s of series) {
      // A running total holds its value until the next entry.
      let lastX = px0;
      let lastY = yAt(0);
      const seg = (x: number, y: number) => page.drawLine({ start: { x: lastX, y: lastY }, end: { x, y }, thickness: 1.8, color: s.color });
      for (const p of s.points) {
        seg(xAt(p.date), lastY);
        lastX = xAt(p.date);
        seg(lastX, yAt(p.cents));
        lastY = yAt(p.cents);
      }
      seg(px1, lastY);
      page.drawCircle({ x: px1, y: lastY, size: 3.4, color: s.color, borderColor: rgb(1, 1, 1), borderWidth: 1.2 });
    }
  });
}

export interface JobReportData {
  projectName: string;
  jobNumber: string | null;
  contractorName: string;
  licenses?: string | null;
  clientName: string | null;
  address: string | null;
  generatedAt: string;
  job: Awaited<ReturnType<typeof import("./job").loadJob>>;
  logo?: string | null;
}

// The full internal record of a job. Not for the client: it shows cost,
// profit and private estimating notes.
export async function buildJobReportPdf(data: JobReportData): Promise<Uint8Array> {
  const b = await PdfBuilder.create({ logo: data.logo, footer: `${data.contractorName}  |  Job report, internal  |  ${data.projectName}` });
  const { job } = data;
  const t = job.totals;

  b.letterhead({
    name: data.contractorName,
    lines: [data.licenses, "Internal: shows cost and profit"],
    title: "Job Report",
    meta: [
      ["Prepared", data.generatedAt],
      ["Job #", data.jobNumber],
    ],
  });
  b.parties([
    { label: "Client", lines: [data.clientName] },
    { label: "Project address", lines: [data.address] },
    { label: "Project", lines: [data.projectName, data.jobNumber ? `Job ${data.jobNumber}` : null] },
  ]);

  b.subheading("Summary");
  b.row("Estimated cost", formatCents(t.estimateCostCents));
  b.row("Profit", formatCents(t.profitCents));
  b.row("Contingency", formatCents(t.contingencyCents));
  b.row("Client price", formatCents(t.priceCents), { bold: true });
  b.row("Funds received", formatCents(t.receivedCents));
  b.row("Client still owes", formatCents(t.owedCents));
  if (t.creditCents > 0) b.row("Paid beyond the price", formatCents(t.creditCents));
  b.row("Actual costs", formatCents(t.costCents));
  b.row("Under (over) estimate", formatCents(t.estimateCostCents - t.costCents));
  b.row(t.cashCents < 0 ? "Short (billed beyond funds received)" : "Funds still available", formatCents(Math.abs(t.cashCents)), { bold: true });
  b.row("Profit if no more costs (price less costs)", formatCents(t.projectedCents), { bold: true });

  drawJobCharts(b, job.charts);

  b.subheading("Projected against actual cost");
  const GOOD = rgb(0.02, 0.47, 0.27);
  const BAD = rgb(0.75, 0.07, 0.17);
  const done = job.review.done;
  // Money not yet spent on an open job isn't a win, so it stays black.
  const verdict = (estimate: number, actual: number): [string, ReturnType<typeof rgb>] => {
    const diff = estimate - actual;
    if (diff < 0) return [`${formatCents(-diff)} over`, BAD];
    if (!done) return [`${formatCents(diff)} left`, INK];
    return diff === 0 ? ["On budget", INK] : [`${formatCents(diff)} under`, GOOD];
  };
  b.compareRow("Phase", ["Projected", "Actual", "Difference"], INK, true);
  for (const [index, phase] of job.phases.entries()) {
    if (!phase.estimateCents && !phase.costCents) continue;
    const [text, color] = verdict(phase.estimateCents, phase.costCents);
    b.compareRow(`Phase ${index + 1}: ${phase.name}`, [formatCents(phase.estimateCents), formatCents(phase.costCents), text], color);
  }
  b.rule();
  const [totalText, totalColor] = verdict(t.estimateCostCents, t.costCents);
  b.compareRow("Total", [formatCents(t.estimateCostCents), formatCents(t.costCents), totalText], totalColor, true);
  const profit = job.review.actualProfitCents;
  b.compareRow(
    profit < 0 ? "Total loss" : done ? "Total profit" : "Profit if no more costs",
    [formatCents(job.review.plannedProfitCents), formatCents(profit), profit < 0 ? "LOSS" : done ? "PROFIT" : ""],
    profit < 0 ? BAD : GOOD,
    true,
  );

  b.subheading("By phase and category");
  const columns = [
    { label: "Phase / category", width: 162 },
    { label: "Estimate", width: 70, align: "right" as const },
    { label: "Actual", width: 70, align: "right" as const },
    // Estimate less actual: money kept is plain, money overspent is negative (red).
    { label: "Under / Over", width: 70, align: "right" as const },
    { label: "Price", width: 70, align: "right" as const },
    { label: "Paid", width: 70, align: "right" as const },
  ];
  for (const [index, phase] of job.phases.entries()) {
    const used = phase.trades.filter((x) => x.estimateCents || x.costCents || x.paidCents);
    if (used.length === 0 && !phase.costCents) continue;
    b.keep(110);
    b.band(`Phase ${index + 1}: ${phase.name}`);
    const line = (label: string, estimate: number, actual: number, price: number, paid: number) => [
      label,
      formatCents(estimate),
      formatCents(actual),
      formatCents(estimate - actual),
      formatCents(price),
      formatCents(paid),
    ];
    b.table(columns, [
      ...used.flatMap((x) => [
        line(x.name, x.estimateCents, x.costCents, x.priceCents, x.paidCents),
        // Each estimate line under its trade, with what has been billed on it.
        ...x.lines
          // The trade's own line (named like the trade) is already the row above.
          .filter((l) => (l.totalCents || l.totalSpentCents) && !(l.depth === 0 && l.title.toLowerCase() === x.name.toLowerCase() && x.lines.filter((y) => y.depth === 0).length === 1))
          .map((l) => [
            `${"   ".repeat(l.depth + 1)}${l.title}`,
            formatCents(l.totalCents),
            formatCents(l.totalSpentCents),
            formatCents(l.totalCents - l.totalSpentCents),
            "",
            "",
          ]),
      ]),
      line("Phase total", phase.estimateCents, phase.costCents, phase.priceCents, phase.paidCents),
    // Green only once the job is finished: before that, unspent money isn't savings yet.
    ], { totalRow: true, goodColumns: done ? [3] : [] });
    b.row(`${phase.name}: profit if no more costs`, formatCents(phase.projectedCents));
  }
  if (t.unassignedCostCents > 0) b.row("Costs not assigned to a phase", formatCents(t.unassignedCostCents), { bold: true });

  if (job.changeOrders.length > 0) {
    b.gap(10);
    b.subheading("Change orders");
    for (const o of job.changeOrders) {
      b.row(`${o.code}  (cost ${formatCents(o.costCents)})`, formatCents(o.priceCents), { bold: true });
      b.paragraph(o.description);
    }
  }

  b.gap(10);
  b.subheading("Payments received");
  if (job.payments.length === 0) b.text("None recorded.", { size: 10 });
  for (const p of [...job.payments].reverse()) {
    b.row(`${p.date}  ${p.note ?? "Payment"}`, formatCents(p.amountCents), { bold: true });
    if (p.split.length > 0) b.paragraph(`Applied to ${p.split.map((s) => `${s.name} ${formatCents(s.cents)}`).join(", ")}`);
  }

  b.gap(10);
  b.subheading("Costs paid");
  if (job.costs.length === 0) b.text("None recorded.", { size: 10 });
  for (const c of [...job.costs].reverse()) {
    b.row(`${c.date}  ${c.vendor ?? c.appliedTo}`, formatCents(c.amountCents));
    const detail = [c.vendor ? c.appliedTo : null, c.item, c.note].filter(Boolean).join(" - ");
    if (detail) b.paragraph(detail);
  }

  // What each measured trade actually cost per square foot.
  const measured = job.phases.flatMap((p) => p.trades.filter((x) => x.sqft));
  if (measured.length > 0) {
    b.gap(10);
    b.subheading("Cost per square foot (actual)");
    b.table(
      [
        { label: "Category", width: 152 },
        { label: "Sq ft", width: 60, align: "right" },
        { label: "Labor/sq ft", width: 100, align: "right" },
        { label: "Material/sq ft", width: 100, align: "right" },
        { label: "Total/sq ft", width: 100, align: "right" },
      ],
      measured.map((x) => [
        x.name,
        x.sqft!.toLocaleString("en-US"),
        formatCents(Math.round(x.laborCostCents / x.sqft!)),
        formatCents(Math.round(x.materialCostCents / x.sqft!)),
        formatCents(Math.round(x.costCents / x.sqft!)),
      ]),
    );
  }

  // Trade notes, then line notes and which figures are real quotes.
  const noted = job.phases.flatMap((p, n) =>
    p.trades.flatMap((x) => [
      ...(x.notes ? [{ title: `Phase ${n + 1}: ${p.name} / ${x.name}`, notes: x.notes }] : []),
      ...x.lines
        .filter((l) => l.notes || l.quoted)
        .map((l) => ({
          title: `Phase ${n + 1}: ${p.name} / ${x.name} / ${l.title} - ${formatCents(l.amountCents)}`,
          notes: [l.quoted ? "Quote In" : null, l.notes].filter(Boolean).join(" - "),
        })),
    ]),
  );
  if (noted.length > 0) {
    b.gap(10);
    b.subheading("Estimating notes");
    for (const n of noted) {
      b.text(n.title, { size: 10, color: INK });
      b.paragraph(n.notes);
    }
  }

  b.gap(12);
  b.subheading("What this job tells you");
  const tone = { good: GOOD, bad: BAD, note: INK };
  b.remark(job.review.headline.text, tone[job.review.headline.tone]);
  for (const point of job.review.points) b.remark(`- ${point.text}`, tone[point.tone]);
  return b.save();
}
