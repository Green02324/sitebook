import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from "pdf-lib";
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
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatPct(pct: number | null): string {
  return pct === null ? "—" : `${pct.toFixed(1)}%`;
}

const MARGIN = 50;
const PAGE_SIZE: [number, number] = [612, 792]; // US Letter
const INK = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.45, 0.45, 0.45);
const RULE = rgb(0.82, 0.82, 0.82);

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

  static async create(): Promise<PdfBuilder> {
    const b = new PdfBuilder();
    b.doc = await PDFDocument.create();
    b.font = await b.doc.embedFont(StandardFonts.Helvetica);
    b.bold = await b.doc.embedFont(StandardFonts.HelveticaBold);
    b.addPage();
    return b;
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

  heading(text: string, size = 20) {
    text = this.safe(text);
    this.ensureSpace();
    this.page.drawText(text, { x: MARGIN, y: this.y, size, font: this.bold, color: INK });
    this.y -= size + 8;
  }

  subheading(text: string, size = 13) {
    text = this.safe(text);
    this.ensureSpace();
    this.y -= 6;
    this.page.drawText(text, { x: MARGIN, y: this.y, size, font: this.bold, color: INK });
    this.y -= size + 6;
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
    this.page.drawText(label, { x: MARGIN, y: this.y, size: 11, font: f, color: INK });
    const w = f.widthOfTextAtSize(amount, 11);
    this.page.drawText(amount, { x: PAGE_SIZE[0] - MARGIN - w, y: this.y, size: 11, font: f, color: INK });
    this.y -= 17;
  }

  table(columns: Column[], rows: string[][]) {
    this.ensureSpace(MARGIN + 40);
    let x = MARGIN;
    for (const col of columns) {
      this.drawCell(col.label, x, col.width, col.align, true);
      x += col.width;
    }
    this.y -= 14;
    const tableWidth = columns.reduce((s, c) => s + c.width, 0);
    this.page.drawLine({ start: { x: MARGIN, y: this.y + 5 }, end: { x: MARGIN + tableWidth, y: this.y + 5 }, thickness: 0.5, color: RULE });
    this.y -= 4;

    if (rows.length === 0) {
      this.text("None", { size: 10 });
      return;
    }

    for (const rowCells of rows) {
      this.ensureSpace();
      x = MARGIN;
      for (let i = 0; i < columns.length; i++) {
        this.drawCell(rowCells[i] ?? "", x, columns[i].width, columns[i].align, false);
        x += columns[i].width;
      }
      this.y -= 15;
    }
  }

  private drawCell(text: string, x: number, width: number, align: "left" | "right" = "left", bold = false) {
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
    this.page.drawText(text, { x: drawX, y: this.y, size, font: f, color: bold ? INK : rgb(0.2, 0.2, 0.2) });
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

  // Starts a new page unless this much room is left, so a heading is not stranded.
  keep(height: number) {
    this.ensureSpace(MARGIN + height);
  }

  // The headings over a run of estimate lines.
  itemHeads() {
    this.ensureSpace(MARGIN + 30);
    const right = PAGE_SIZE[0] - MARGIN;
    const draw = (text: string, x: number, alignRight = false) =>
      this.page.drawText(text, { x: alignRight ? right - this.bold.widthOfTextAtSize(text, 8.5) : x, y: this.y, size: 8.5, font: this.bold, color: MUTED });
    draw("ITEM", MARGIN);
    draw("TYPE", MARGIN + 350);
    draw("QUOTE", MARGIN + 410);
    draw("AMOUNT", 0, true);
    this.y -= 5;
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: right, y: this.y }, thickness: 0.5, color: RULE });
    this.y -= 12;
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
    this.page.drawText(amount, { x: PAGE_SIZE[0] - MARGIN - font.widthOfTextAtSize(amount, size), y: this.y, size, font, color: INK });
    this.y -= 13 * lines.length + 3;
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

  save(): Promise<Uint8Array> {
    return this.doc.save();
  }
}

export async function buildProjectReportPdf(data: ReportData): Promise<Uint8Array> {
  const b = await PdfBuilder.create();

  b.heading(data.projectName);
  b.text(`Contractor: ${data.contractorName}`);
  const range = data.dateFrom || data.dateTo ? `${data.dateFrom ?? "Start"} – ${data.dateTo ?? "Present"}` : "All time";
  b.text(`Date range: ${range}`);
  b.text(`Generated: ${data.generatedAt}`);
  b.gap(12);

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
  const b = await PdfBuilder.create();

  b.heading(data.projectName);
  b.text(`Contractor: ${data.contractorName}`);
  if (data.clientName) b.text(`Client: ${data.clientName}`);
  if (data.address) b.text(data.address);
  b.text(`Generated: ${data.generatedAt}`);
  b.gap(12);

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
  const b = await PdfBuilder.create();

  b.heading(`${data.projectName} — Estimate vs Actual`);
  b.text(`Contractor: ${data.contractorName}`);
  b.text(`Generated: ${data.generatedAt}`);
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
  const b = await PdfBuilder.create();

  b.heading(`${OVERHEAD_LABEL} — ${data.year}`);
  b.text(`Contractor: ${data.contractorName}`);
  b.text(`Generated: ${data.generatedAt}`);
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
  const b = await PdfBuilder.create();

  b.heading(`${data.year} Annual Summary`);
  b.text(`Contractor: ${data.contractorName}`);
  b.text(`Generated: ${data.generatedAt}`);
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
  const b = await PdfBuilder.create();

  b.heading(`${data.year} Detailed Expense Report`);
  b.text(`Contractor: ${data.contractorName}`);
  b.text(`Generated: ${data.generatedAt}`);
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
  const b = await PdfBuilder.create();

  b.heading(`${data.year} Annual Ledger`);
  b.text(`Contractor: ${data.contractorName}`);
  b.text(`Generated: ${data.generatedAt}`);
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
  const b = await PdfBuilder.create();

  b.heading(data.engagementName);
  b.text(data.scopeLabel, { size: 12, color: INK });
  if (data.clientName) b.text(`Client: ${data.clientName}`);
  b.text(`Consultant: ${data.consultantName}`);
  b.text(`Prepared: ${data.generatedAt}`);
  b.gap(10);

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
}

// What the client sees: the scope phase by phase, one price, and either the
// estimate's disclaimers or a full home improvement contract. Line prices, the
// labor/material split, profit, contingency and private notes are never passed
// in, so none can leak into it.
export async function buildClientDocumentPdf(data: ClientDocumentData): Promise<Uint8Array> {
  const b = await PdfBuilder.create();
  const c = data.contractor;
  const contract = data.kind === "CONTRACT";

  // Who is offering the work, with the registration numbers up front.
  b.heading(c.company ?? c.name, 18);
  const contact = [c.company ? c.name : null, c.address, c.phone].filter(Boolean).join("   |   ");
  if (contact) b.text(contact);
  const ids = [c.hic ? `HIC Registration #: ${c.hic}` : null, c.csl ? `CS License #: ${c.csl}` : null].filter(Boolean).join("     ");
  if (ids) b.text(ids, { color: INK });

  b.gap(8);
  b.heading(contract ? "Home Improvement Contract" : "Estimate", 16);
  b.text(data.projectName, { size: 13, color: INK });
  if (data.jobNumber) b.text(`Job number: ${data.jobNumber}`);
  if (data.clientNames.length > 0) b.text(`${contract ? "Homeowner" : "Client"}: ${data.clientNames.join(", ")}`);
  if (data.address) b.text(`${contract ? "Property" : "Project address"}: ${data.address}`);
  b.text(`Date: ${data.dateText}`);
  if (data.summary) {
    b.gap(8);
    b.subheading("Project summary");
    b.paragraph(data.summary);
  }

  b.gap(8);
  b.subheading("Scope of work");
  for (const phase of data.phases) {
    b.gap(4);
    b.keep(70);
    const title = `Phase ${phase.number}: ${phase.name}`;
    if (phase.priceCents === null) b.text(title, { size: 11, color: INK });
    else b.row(title, formatCents(phase.priceCents), { bold: true });
    for (const trade of phase.trades) {
      b.itemRow({ indent: 1, text: `${trade.number}  ${trade.name}`, amount: "", bold: true, wide: true });
      for (const line of trade.lines) b.itemRow({ indent: line.level + 1, text: `${line.number}  ${line.title}`, amount: "", wide: true });
    }
  }

  b.gap(10);
  b.rule();
  b.row(contract ? "Total contract price (including all finance charges)" : "Total project price", formatCents(data.totalCents), { bold: true });

  // A contract is the original scope; change orders are separate forms signed after it.
  if (!contract && data.changeOrders.length > 0) {
    b.gap(8);
    b.subheading("Change orders");
    for (const o of data.changeOrders) {
      b.row(o.code, formatCents(o.priceCents), { bold: true });
      b.paragraph(o.description);
    }
    b.rule();
    b.row("Total with change orders", formatCents(data.totalCents + data.changeOrders.reduce((s, o) => s + o.priceCents, 0)), { bold: true });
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
    b.gap(8);
    b.keep(120);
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
}

const KIND_NAMES: Record<string, string> = { LABOR: "Labor", MATERIAL: "Material", OTHER: "Other" };

// The whole estimate for your own use: every phase, category and line with its
// figure, notes, which prices are real quotes, profit, contingency and the
// payment schedule. Not for the client: it shows cost and profit.
export async function buildInternalEstimatePdf(data: InternalEstimateData): Promise<Uint8Array> {
  const b = await PdfBuilder.create();
  const t = data.totals;

  b.heading(data.projectName);
  b.text("Internal estimate (not for the client)", { size: 13, color: INK });
  if (data.jobNumber) b.text(`Job number: ${data.jobNumber}`);
  b.text(`Contractor: ${data.contractorName}`);
  if (data.licenses) b.text(data.licenses);
  if (data.clientNames.length > 0) b.text(`Client: ${data.clientNames.join(", ")}`);
  if (data.address) b.text(data.address);
  b.text(`Prepared: ${data.generatedAt}`);
  if (data.summary) {
    b.gap(6);
    b.subheading("Project summary");
    b.paragraph(data.summary);
  }

  b.gap(8);
  b.subheading("Summary");
  b.row("Estimated cost", formatCents(t.costCents));
  b.row("Profit", formatCents(t.profitCents));
  b.row("Contingency", formatCents(t.contingencyCents));
  b.rule();
  b.row("Client price", formatCents(t.priceCents), { bold: true });
  if (t.changePriceCents > 0) b.text(`Includes ${formatCents(t.changePriceCents)} of change orders.`, { size: 9 });

  for (const phase of data.phases) {
    b.gap(10);
    b.keep(90);
    b.row(`Phase ${phase.number}: ${phase.name}`, formatCents(phase.priceCents), { bold: true });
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
    b.rule();
    b.row("Cost", formatCents(phase.costCents));
    b.row("Profit", formatCents(phase.profitCents));
    b.row("Contingency", formatCents(phase.contingencyCents));
    b.row("Phase price", formatCents(phase.priceCents), { bold: true });
  }

  if (data.changeOrders.length > 0) {
    b.gap(12);
    b.subheading("Change orders");
    for (const o of data.changeOrders) {
      b.row(`${o.code}  (your cost ${formatCents(o.costCents)}, due ${o.dueWhen})`, formatCents(o.priceCents), { bold: true });
      b.paragraph(o.description);
    }
  }

  if (data.schedule.length > 0) {
    b.gap(12);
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
}

// The form the client signs to approve added work.
export async function buildChangeOrderPdf(data: ChangeOrderData): Promise<Uint8Array> {
  const b = await PdfBuilder.create();

  b.heading(`Change Order ${data.code}`);
  b.text(data.projectName, { size: 13, color: INK });
  if (data.jobNumber) b.text(`Job number: ${data.jobNumber}`);
  b.text(`Contractor: ${data.contractorName}`);
  if (data.licenses) b.text(data.licenses);
  if (data.clientNames.length > 0) b.text(`Client: ${data.clientNames.join(", ")}`);
  if (data.address) b.text(data.address);
  b.text(`Date: ${data.date}`);

  b.gap(8);
  b.subheading("Description of change");
  b.text(data.phase, { size: 10 });
  for (const line of data.description.split(/\r?\n/)) if (line.trim()) b.remark(line, INK);

  b.gap(8);
  b.subheading("Price and payment");
  b.row("Price of this change", formatCents(data.priceCents), { bold: true });
  b.row("Payment due", data.dueWhen);

  b.gap(8);
  b.subheading("Contract total");
  b.row("Original contract price", formatCents(data.originalCents));
  b.row("Earlier change orders", formatCents(data.earlierCents));
  b.row("This change order", formatCents(data.priceCents));
  b.rule();
  b.row("New contract total", formatCents(data.originalCents + data.earlierCents + data.priceCents), { bold: true });

  b.gap(14);
  b.remark(
    "By signing below, the client approves the change described above and agrees to pay the price shown on the terms shown. All other terms of the original agreement stay the same.",
    INK,
  );
  for (const name of data.clientNames.length ? data.clientNames : [""]) b.signature(name ? `Client signature: ${name}` : "Client signature");
  b.signature(`Contractor signature: ${data.contractorName}`);
  return b.save();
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
}

// The full internal record of a job. Not for the client: it shows cost,
// profit and private estimating notes.
export async function buildJobReportPdf(data: JobReportData): Promise<Uint8Array> {
  const b = await PdfBuilder.create();
  const { job } = data;
  const t = job.totals;

  b.heading(data.projectName);
  b.text("Job report (internal)", { size: 13, color: INK });
  if (data.jobNumber) b.text(`Job number: ${data.jobNumber}`);
  b.text(`Contractor: ${data.contractorName}`);
  if (data.licenses) b.text(data.licenses);
  if (data.clientName) b.text(`Client: ${data.clientName}`);
  if (data.address) b.text(data.address);
  b.text(`Prepared: ${data.generatedAt}`);

  b.gap(8);
  b.subheading("Summary");
  b.row("Estimated cost", formatCents(t.estimateCostCents));
  b.row("Profit", formatCents(t.profitCents));
  b.row("Contingency", formatCents(t.contingencyCents));
  b.row("Client price", formatCents(t.priceCents), { bold: true });
  b.row("Funds received", formatCents(t.receivedCents));
  b.row("Client still owes", formatCents(t.owedCents));
  if (t.creditCents > 0) b.row("Paid beyond the price", formatCents(t.creditCents));
  b.row("Actual costs", formatCents(t.costCents));
  b.row("Cost over (under) estimate", formatCents(t.costCents - t.estimateCostCents));
  b.row(t.cashCents < 0 ? "Short (billed beyond funds received)" : "Funds still available", formatCents(Math.abs(t.cashCents)), { bold: true });
  b.row("Profit if no more costs (price less costs)", formatCents(t.projectedCents), { bold: true });

  b.gap(8);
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

  b.gap(8);
  b.subheading("By phase and category");
  const columns = [
    { label: "Phase / category", width: 162 },
    { label: "Estimate", width: 70, align: "right" as const },
    { label: "Actual", width: 70, align: "right" as const },
    { label: "Difference", width: 70, align: "right" as const },
    { label: "Price", width: 70, align: "right" as const },
    { label: "Paid", width: 70, align: "right" as const },
  ];
  for (const [index, phase] of job.phases.entries()) {
    const used = phase.trades.filter((x) => x.estimateCents || x.costCents || x.paidCents);
    if (used.length === 0 && !phase.costCents) continue;
    b.gap(4);
    b.text(`Phase ${index + 1}: ${phase.name}`, { size: 11, color: INK });
    const line = (label: string, estimate: number, actual: number, price: number, paid: number) => [
      label,
      formatCents(estimate),
      formatCents(actual),
      formatCents(actual - estimate),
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
            formatCents(l.totalSpentCents - l.totalCents),
            "",
            "",
          ]),
      ]),
      line("Phase total", phase.estimateCents, phase.costCents, phase.priceCents, phase.paidCents),
    ]);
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
