import { jsPDF } from 'jspdf';
import type { InsuranceApplication, InsuranceAnimal } from './insurance';

type ProposalData = {
  application: InsuranceApplication;
  animals: InsuranceAnimal[];
  farmName: string;
};

type SignatureData = {
  signatureDataUrl: string;
  signedByName: string;
  signedAt: string;
  applicationReference: string;
  signatureMethod: 'typed_name' | 'handwritten';
  signatureFontId?: string;
};

// ---------------------------------------------------------------------------
// Layout constants
// ---------------------------------------------------------------------------
const MARGIN = 42;
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const CONTENT_W = PAGE_W - MARGIN * 2;
const HEADER_H = 50;
const FOOTER_H = 22;
const CONTENT_TOP = MARGIN + HEADER_H;
const MAX_Y = PAGE_H - MARGIN - FOOTER_H;
const LINE_H = 13;
const GAP = 5;
const FIELD_GAP = 9;
const SECTION_GAP = 16;
const LABEL_COL_W = 185;
const VALUE_COL_X = MARGIN + LABEL_COL_W + 6;
const VALUE_COL_W = CONTENT_W - LABEL_COL_W - 6;

// Colour palette
const C_HEADER_BG: [number, number, number] = [26, 46, 74];
const C_SECTION_BG: [number, number, number] = [238, 243, 248];
const C_TABLE_HEAD: [number, number, number] = [220, 228, 236];
const C_TABLE_ALT: [number, number, number] = [248, 250, 252];
const C_LABEL: [number, number, number] = [90, 95, 105];
const C_VALUE: [number, number, number] = [22, 28, 36];
const C_MUTED: [number, number, number] = [130, 130, 135];
const C_BORDER: [number, number, number] = [200, 205, 210];
const C_ACCENT: [number, number, number] = [26, 46, 74];
const C_TOTAL_BG: [number, number, number] = [230, 236, 244];

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function fmtDate(s: string): string {
  if (!s || !s.trim()) return 'Not provided';
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return d.toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
}

function fmtCurrency(n: number | string | null | undefined): string {
  if (n == null || n === '') return 'Not provided';
  const num = typeof n === 'string' ? Number(n) : n;
  if (isNaN(num)) return 'Not provided';
  return `KES ${num.toLocaleString()}`;
}

function fmtDistance(s: string): string {
  if (!s || !s.trim()) return 'Not provided';
  return `${s} km`;
}

function fmtYesNo(s: string): string {
  if (s === 'yes') return 'Yes';
  if (s === 'no') return 'No';
  return 'Not provided';
}

function hasValue(s: unknown): boolean {
  return s != null && String(s).trim() !== '' && String(s).trim().toLowerCase() !== 'n/a';
}

/** Split a multi-line free-text value (e.g. vaccinations) into bullet items. */
function toBulletItems(s: string): string[] | null {
  if (!s || !s.trim()) return null;
  const lines = s.split(/[\n;]/).map((l) => l.trim()).filter(Boolean);
  if (lines.length <= 1) return null;
  return lines;
}

// ---------------------------------------------------------------------------
// Document flow engine
// ---------------------------------------------------------------------------

class PdfLayout {
  doc: jsPDF;
  y: number;
  genDate: string;
  appRef: string;
  pageNumber: number;

  constructor(doc: jsPDF, appRef: string, genDate: string) {
    this.doc = doc;
    this.y = CONTENT_TOP;
    this.genDate = genDate;
    this.appRef = appRef;
    this.pageNumber = 1;
  }

  /** Move to a new page if the remaining space is insufficient. */
  need(height: number): void {
    if (this.y + height > MAX_Y) {
      this.newPage();
    }
  }

  newPage(): void {
    this.doc.addPage();
    this.pageNumber++;
    this.y = CONTENT_TOP;
  }

  /**
   * Keep a block together: if it doesn't fit on the current page, start a new one.
   * This prevents orphaned headings at the bottom of a page.
   */
  needBlock(blockHeight: number): void {
    if (this.y + blockHeight > MAX_Y) {
      this.newPage();
    }
  }

  /** Draw a horizontal divider line. */
  divider(): void {
    this.need(LINE_H);
    this.doc.setDrawColor(...C_BORDER);
    this.doc.setLineWidth(0.4);
    this.doc.line(MARGIN, this.y, MARGIN + CONTENT_W, this.y);
    this.y += GAP;
  }

  /**
   * Draw a section header bar with a number and title.
   * Keeps the header with at least 2 rows of following content to avoid orphaned headings.
   */
  sectionHeader(number: string, title: string): void {
    const barH = 22;
    // Need space for the header plus at least 2 field rows
    const minFollow = (LINE_H + FIELD_GAP) * 2;
    this.needBlock(barH + 4 + minFollow);
    this.doc.setFillColor(...C_SECTION_BG);
    this.doc.rect(MARGIN, this.y - 2, CONTENT_W, barH, 'F');
    this.doc.setFontSize(10.5);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setTextColor(...C_ACCENT);
    this.doc.text(number ? `${number}. ${title}` : title, MARGIN + 8, this.y + 12);
    this.y += barH + 4;
  }

  /**
   * Draw a label / value row.
   * Short single-line values render side-by-side with the label.
   * Long multi-line values stack below the label with indentation.
   */
  field(label: string, value: string): void {
    const display = value && value.trim() ? value.trim() : 'Not provided';
    const wrapped = this.doc.splitTextToSize(display, VALUE_COL_W) as string[];
    const rowH = wrapped.length * LINE_H;

    if (wrapped.length <= 1 && this.doc.getTextWidth(label) < LABEL_COL_W - 8) {
      // Side-by-side layout
      this.need(rowH + FIELD_GAP);
      this.doc.setFontSize(9);
      this.doc.setFont('helvetica', 'normal');
      this.doc.setTextColor(...C_LABEL);
      this.doc.text(label, MARGIN, this.y + 9);
      this.doc.setFont('helvetica', 'bold');
      this.doc.setTextColor(...C_VALUE);
      this.doc.text(wrapped[0], VALUE_COL_X, this.y + 9);
      this.y += rowH + FIELD_GAP;
    } else {
      // Stacked layout: label above, value below
      this.need(LINE_H + rowH + FIELD_GAP + 2);
      this.doc.setFontSize(9);
      this.doc.setFont('helvetica', 'normal');
      this.doc.setTextColor(...C_LABEL);
      this.doc.text(label, MARGIN, this.y + 9);
      this.y += LINE_H;
      this.doc.setFont('helvetica', 'bold');
      this.doc.setTextColor(...C_VALUE);
      this.doc.text(wrapped, MARGIN + 10, this.y + 9);
      this.y += rowH + FIELD_GAP;
    }
  }

  /** Draw a Yes/No field with a coloured badge, keeping badge and label together. */
  yesNoField(label: string, value: string): void {
    const display = fmtYesNo(value);
    this.needBlock(LINE_H + FIELD_GAP);
    this.doc.setFontSize(9);
    this.doc.setFont('helvetica', 'normal');
    this.doc.setTextColor(...C_LABEL);
    this.doc.text(label, MARGIN, this.y + 9);

    const badgeX = VALUE_COL_X;
    const badgeW = 42;
    const badgeH = 14;
    const badgeY = this.y + 1;
    if (display === 'Yes') {
      this.doc.setFillColor(220, 240, 224);
      this.doc.setTextColor(22, 110, 60);
    } else if (display === 'No') {
      this.doc.setFillColor(245, 228, 228);
      this.doc.setTextColor(160, 40, 40);
    } else {
      this.doc.setFillColor(235, 235, 238);
      this.doc.setTextColor(100, 100, 105);
    }
    this.doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 2, 2, 'F');
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(8.5);
    this.doc.text(display, badgeX + badgeW / 2, this.y + 11, { align: 'center' });
    this.y += LINE_H + FIELD_GAP;
  }

  /** Draw a Yes/No field followed by a details sub-field. Keeps the whole group together. */
  yesNoWithDetails(ynLabel: string, ynValue: string, detailsLabel: string, detailsValue: string): void {
    // Estimate total height for the yes/no badge + optional details
    const ynH = LINE_H + FIELD_GAP;
    let detailsH = 0;
    if (detailsValue && detailsValue.trim()) {
      const lines = this.doc.splitTextToSize(detailsValue.trim(), VALUE_COL_W) as string[];
      detailsH = LINE_H + lines.length * LINE_H + FIELD_GAP;
    }
    this.needBlock(ynH + detailsH);
    this.yesNoField(ynLabel, ynValue);
    if (detailsValue && detailsValue.trim()) {
      this.field(detailsLabel, detailsValue);
    }
  }

  /** Two-column field pair — two short label/value pairs side by side. */
  fieldPair(l1: string, v1: string, l2: string, v2: string): void {
    const colW = (CONTENT_W - 16) / 2;
    const leftLabelW = 72;
    const leftValW = colW - leftLabelW;
    const rightLabelX = MARGIN + colW + 16;
    const rightLabelW = 72;
    const rightValX = rightLabelX + rightLabelW;
    const rightValW = colW - rightLabelW;

    const w1 = this.doc.splitTextToSize(v1 && v1.trim() ? v1.trim() : 'Not provided', leftValW) as string[];
    const w2 = this.doc.splitTextToSize(v2 && v2.trim() ? v2.trim() : 'Not provided', rightValW) as string[];
    const rows = Math.max(w1.length, w2.length);
    const rowH = rows * LINE_H;

    this.needBlock(rowH + FIELD_GAP);
    this.doc.setFontSize(9);

    // Left column
    this.doc.setFont('helvetica', 'normal');
    this.doc.setTextColor(...C_LABEL);
    this.doc.text(this.doc.splitTextToSize(l1, leftLabelW - 4) as string[], MARGIN, this.y + 9);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setTextColor(...C_VALUE);
    this.doc.text(w1, MARGIN + leftLabelW, this.y + 9);

    // Right column
    this.doc.setFont('helvetica', 'normal');
    this.doc.setTextColor(...C_LABEL);
    this.doc.text(this.doc.splitTextToSize(l2, rightLabelW - 4) as string[], rightLabelX, this.y + 9);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setTextColor(...C_VALUE);
    this.doc.text(w2, rightValX, this.y + 9);

    this.y += rowH + FIELD_GAP;
  }

  /** Draw a paragraph of wrapped text at full content width. */
  paragraph(text: string, fontSize = 9, italic = false): void {
    this.doc.setFontSize(fontSize);
    this.doc.setFont('helvetica', italic ? 'italic' : 'normal');
    this.doc.setTextColor(...C_VALUE);
    const lines = this.doc.splitTextToSize(text, CONTENT_W) as string[];
    this.need(lines.length * LINE_H + GAP);
    this.doc.text(lines, MARGIN, this.y + 9);
    this.y += lines.length * LINE_H + GAP;
  }

  /** Draw a bullet list. Each item wraps independently. */
  bulletList(items: string[]): void {
    for (const item of items) {
      this.doc.setFontSize(9);
      this.doc.setFont('helvetica', 'normal');
      this.doc.setTextColor(...C_VALUE);
      const lines = this.doc.splitTextToSize(item, CONTENT_W - 18) as string[];
      this.need(lines.length * LINE_H + 3);
      // Draw a proper bullet character
      this.doc.text('\u2022', MARGIN + 2, this.y + 9);
      this.doc.text(lines, MARGIN + 16, this.y + 9);
      this.y += lines.length * LINE_H + 3;
    }
  }

  /** Draw a multi-line free-text value as a wrapped block with a label above. */
  textareaField(label: string, value: string): void {
    const display = value && value.trim() ? value.trim() : 'Not provided';
    this.doc.setFontSize(9);

    // Calculate total height first so we can keep the block together
    const lines = this.doc.splitTextToSize(display, CONTENT_W - 10) as string[];
    const totalH = LINE_H + 2 + lines.length * LINE_H + FIELD_GAP;
    this.needBlock(totalH);

    this.doc.setFont('helvetica', 'normal');
    this.doc.setTextColor(...C_LABEL);
    this.doc.text(label, MARGIN, this.y + 9);
    this.y += LINE_H + 2;
    this.doc.setFont('helvetica', 'bold');
    this.doc.setTextColor(...C_VALUE);
    this.doc.text(lines, MARGIN + 10, this.y + 9);
    this.y += lines.length * LINE_H + FIELD_GAP;
  }

  /**
   * Render a livestock table that can span pages.
   * Returns the total sum insured.
   */
  livestockTable(animals: InsuranceAnimal[]): number {
    // Column layout — proportional widths that sum to CONTENT_W
    const cols = [
      { header: 'Animal Reference', w: 130 },
      { header: 'Identification', w: 100 },
      { header: 'Breed', w: 100 },
      { header: 'Age (mo)', w: 50 },
      { header: 'Value (KES)', w: CONTENT_W - 130 - 100 - 100 - 50 },
    ];
    const headH = 18;
    const cellPad = 6;

    // Keep header with at least 1 row
    this.needBlock(headH + 20);

    let totalSum = 0;
    let rowIndex = 0;

    const drawHeader = () => {
      this.doc.setFillColor(...C_TABLE_HEAD);
      this.doc.rect(MARGIN, this.y, CONTENT_W, headH, 'F');
      this.doc.setFontSize(8);
      this.doc.setFont('helvetica', 'bold');
      this.doc.setTextColor(40, 45, 50);
      let cx = MARGIN;
      for (const col of cols) {
        this.doc.text(col.header, cx + 4, this.y + 12);
        cx += col.w;
      }
      this.y += headH;
    };

    drawHeader();

    for (const animal of animals) {
      const refText = String(animal.reference || 'Not provided');
      const tagText = String(animal.tag || 'Not provided');
      const breedText = String(animal.breed || 'Not provided');
      const ageText = animal.age_months != null ? String(animal.age_months) : '—';
      const valText = animal.declared_value ? `KES ${Number(animal.declared_value).toLocaleString()}` : '—';

      // Wrap text within each column
      const refLines = this.doc.splitTextToSize(refText, cols[0].w - 8) as string[];
      const tagLines = this.doc.splitTextToSize(tagText, cols[1].w - 8) as string[];
      const breedLines = this.doc.splitTextToSize(breedText, cols[2].w - 8) as string[];
      const maxLines = Math.max(refLines.length, tagLines.length, breedLines.length, 1);
      const actualRowH = maxLines * 11 + cellPad;

      // Check for page break — need room for this row
      if (this.y + actualRowH > MAX_Y) {
        this.newPage();
        drawHeader();
        rowIndex = 0;
      }

      // Alternating row background
      if (rowIndex % 2 === 1) {
        this.doc.setFillColor(...C_TABLE_ALT);
        this.doc.rect(MARGIN, this.y, CONTENT_W, actualRowH, 'F');
      }

      // Row separator line
      this.doc.setDrawColor(230, 232, 235);
      this.doc.setLineWidth(0.3);
      this.doc.line(MARGIN, this.y, MARGIN + CONTENT_W, this.y);

      this.doc.setFont('helvetica', 'normal');
      this.doc.setFontSize(8);
      this.doc.setTextColor(...C_VALUE);

      let cx = MARGIN;
      this.doc.text(refLines, cx + 4, this.y + 10); cx += cols[0].w;
      this.doc.text(tagLines, cx + 4, this.y + 10); cx += cols[1].w;
      this.doc.text(breedLines, cx + 4, this.y + 10); cx += cols[2].w;
      this.doc.text(ageText, cx + 4, this.y + 10); cx += cols[3].w;
      // Value right-aligned for readability
      this.doc.text(valText, cx + cols[4].w - 4, this.y + 10, { align: 'right' });

      if (animal.declared_value) totalSum += Number(animal.declared_value);
      this.y += actualRowH;
      rowIndex++;
    }

    // Total row — rendered as a clear summary row, fully separated from the table data
    const totalH = 22;
    this.needBlock(totalH + 4);

    // Top border (thicker, accent colour)
    this.doc.setDrawColor(...C_ACCENT);
    this.doc.setLineWidth(0.8);
    this.doc.line(MARGIN, this.y, MARGIN + CONTENT_W, this.y);

    this.y += 3;

    // Total row background — spans the full width for a clean summary
    this.doc.setFillColor(...C_TOTAL_BG);
    this.doc.rect(MARGIN, this.y, CONTENT_W, totalH, 'F');

    // Label in the left portion, value right-aligned
    this.doc.setFontSize(9.5);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setTextColor(...C_ACCENT);
    this.doc.text('Total Sum Insured', MARGIN + 8, this.y + 14);
    this.doc.text(`KES ${totalSum.toLocaleString()}`, MARGIN + CONTENT_W - 8, this.y + 14, { align: 'right' });

    this.y += totalH + SECTION_GAP;

    return totalSum;
  }

  /**
   * Reserve space for a signature area.
   * Returns the Y position where the signature image should be placed,
   * and the X position for the date.
   */
  signatureArea(isSigned: boolean): { sigY: number; dateX: number } {
    const blockH = isSigned ? 110 : 80;
    this.needBlock(blockH);
    this.y += 10;

    const sigY = this.y;
    const sigBoxW = 220;
    const dateBoxX = MARGIN + sigBoxW + 30;
    const dateBoxW = 180;

    // Signature line
    this.doc.setDrawColor(...C_BORDER);
    this.doc.setLineWidth(0.5);
    this.doc.line(MARGIN, sigY + 42, MARGIN + sigBoxW, sigY + 42);
    this.doc.line(dateBoxX, sigY + 42, dateBoxX + dateBoxW, sigY + 42);

    this.doc.setFontSize(8);
    this.doc.setFont('helvetica', 'normal');
    this.doc.setTextColor(...C_MUTED);
    this.doc.text('Signature', MARGIN, sigY + 53);
    this.doc.text('Date', dateBoxX, sigY + 53);

    if (!isSigned) {
      this.doc.setFont('helvetica', 'italic');
      this.doc.setTextColor(160, 60, 60);
      this.doc.setFontSize(8);
      this.doc.text('Unsigned draft — not yet signed', MARGIN, sigY + 36);
    }

    this.y = sigY + 64;
    return { sigY, dateX: dateBoxX };
  }

  /** Draw a warning callout for contradictory or missing data. */
  warning(text: string): void {
    this.need(26);
    this.doc.setFillColor(255, 248, 230);
    this.doc.setDrawColor(220, 180, 80);
    this.doc.setLineWidth(0.4);
    this.doc.roundedRect(MARGIN, this.y, CONTENT_W, 20, 2, 2, 'F');
    this.doc.setFontSize(8);
    this.doc.setFont('helvetica', 'italic');
    this.doc.setTextColor(140, 100, 20);
    this.doc.text(`! ${text}`, MARGIN + 6, this.y + 13);
    this.y += 26;
  }

  /** Draw a checkbox symbol followed by text, as a single keep-together line. */
  checkboxLine(text: string): void {
    this.doc.setFontSize(9);
    this.doc.setFont('helvetica', 'normal');
    this.doc.setTextColor(...C_VALUE);
    const lines = this.doc.splitTextToSize(text, CONTENT_W - 18) as string[];
    this.needBlock(lines.length * LINE_H + 4);
    // Draw a checkbox square
    this.doc.setDrawColor(...C_ACCENT);
    this.doc.setLineWidth(0.5);
    this.doc.rect(MARGIN + 1, this.y + 2, 9, 9);
    // Checkmark inside
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(8);
    this.doc.setTextColor(...C_ACCENT);
    this.doc.text('\u2713', MARGIN + 5.5, this.y + 9, { align: 'center' });
    // Text
    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(9);
    this.doc.setTextColor(...C_VALUE);
    this.doc.text(lines, MARGIN + 16, this.y + 9);
    this.y += lines.length * LINE_H + 4;
  }
}

// ---------------------------------------------------------------------------
// Header and footer
// ---------------------------------------------------------------------------

function drawHeaderBand(doc: jsPDF, appRef: string, genDate: string): void {
  doc.setFillColor(...C_HEADER_BG);
  doc.rect(0, 0, PAGE_W, 44, 'F');
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('DairiQ – Geminia Livestock Insurance Proposal', MARGIN, 18);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(200, 210, 220);
  doc.text(`Ref: ${appRef}`, MARGIN, 32);
  doc.text(`Generated: ${genDate}`, MARGIN + CONTENT_W, 32, { align: 'right' });
  doc.setFontSize(7);
  doc.setTextColor(180, 190, 200);
  doc.text('Insurer: Geminia Insurance Company Limited  |  Platform: DairiQ', MARGIN + CONTENT_W, 40, { align: 'right' });
}

function drawFooter(doc: jsPDF, pageNum: number, totalPages: number, appRef: string, genDate: string): void {
  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...C_MUTED);
  doc.text(
    `DairiQ – Geminia Livestock Insurance Proposal  |  Ref: ${appRef}  |  Generated ${genDate}`,
    MARGIN, PAGE_H - 14,
  );
  doc.text(`Page ${pageNum} of ${totalPages}`, MARGIN + CONTENT_W, PAGE_H - 14, { align: 'right' });
}

// ---------------------------------------------------------------------------
// Mandatory field validation
// ---------------------------------------------------------------------------

type ValidationIssue = { section: string; field: string; message: string };

function validateMandatoryFields(data: ProposalData): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { application, animals } = data;
  const p = application.proposer as Record<string, unknown>;
  const f = application.farm_details as Record<string, unknown>;
  const v = application.veterinary as Record<string, unknown>;
  const r = application.risk_history as Record<string, unknown>;
  const c = application.cover as Record<string, unknown>;
  const d = application.declarations as Record<string, unknown>;

  if (!hasValue(p.name)) issues.push({ section: '1', field: 'name', message: 'Proposer name is required' });
  if (!hasValue(p.phone)) issues.push({ section: '1', field: 'phone', message: 'Proposer phone number is required' });
  if (!hasValue(p.kra_pin)) issues.push({ section: '1', field: 'kra_pin', message: 'KRA PIN is required' });
  if (!hasValue(f.location)) issues.push({ section: '1', field: 'location', message: 'Farm location is required' });
  if (!hasValue(c.start)) issues.push({ section: '1', field: 'cover_start', message: 'Insurance start date is required' });
  if (!hasValue(c.end)) issues.push({ section: '1', field: 'cover_end', message: 'Insurance end date is required' });

  if (animals.length === 0) {
    issues.push({ section: '2', field: 'animals', message: 'At least one animal must be listed' });
  } else {
    for (let i = 0; i < animals.length; i++) {
      const a = animals[i];
      if (!hasValue(a.reference)) issues.push({ section: '2', field: `animal[${i}].reference`, message: `Animal ${i + 1}: reference is required` });
      if (!hasValue(a.breed)) issues.push({ section: '2', field: `animal[${i}].breed`, message: `Animal ${i + 1}: breed is required` });
      if (!a.declared_value) issues.push({ section: '2', field: `animal[${i}].value`, message: `Animal ${i + 1}: declared value is required` });
    }
  }

  if (!hasValue(v.name)) issues.push({ section: '3', field: 'vet_name', message: 'Veterinary surgeon name is required' });

  if (!hasValue(r.animals_healthy)) issues.push({ section: '4', field: 'animals_healthy', message: 'Must confirm whether animals are sound and healthy' });
  if (!hasValue(r.disease_on_farm)) issues.push({ section: '7', field: 'disease_on_farm', message: 'Must answer whether contagious disease has been on premises' });
  if (!hasValue(r.treatment_records_kept)) issues.push({ section: '8', field: 'treatment_records_kept', message: 'Must confirm whether treatment records are kept' });

  if (!d.confirmed) issues.push({ section: '16', field: 'confirmed', message: 'Declaration confirmation is required' });
  if (!d.consent) issues.push({ section: '16', field: 'consent', message: 'Consent to share information is required' });

  return issues;
}

// ---------------------------------------------------------------------------
// Main proposal builder
// ---------------------------------------------------------------------------

function buildProposal(doc: jsPDF, data: ProposalData, isSigned: boolean): { sigY: number; dateX: number; issues: ValidationIssue[] } {
  const { application, animals, farmName } = data;
  const p = application.proposer as Record<string, unknown>;
  const f = application.farm_details as Record<string, unknown>;
  const v = application.veterinary as Record<string, unknown>;
  const r = application.risk_history as Record<string, unknown>;
  const c = application.cover as Record<string, unknown>;
  const d = application.declarations as Record<string, unknown>;

  const genDate = new Date().toLocaleDateString('en-GB', {
    year: 'numeric', month: 'long', day: 'numeric',
  });

  // Validate mandatory fields
  const issues = validateMandatoryFields(data);

  const layout = new PdfLayout(doc, application.application_reference, genDate);

  // Draw the first-page header band
  drawHeaderBand(doc, application.application_reference, genDate);

  // If there are missing mandatory fields and this is a signed/submission-ready proposal, show warnings
  if (issues.length > 0) {
    layout.warning(`This proposal has ${issues.length} incomplete mandatory field(s). Review before submitting to the insurer.`);
  }

  // ============ SECTION 1: Proposer's Details ============
  layout.sectionHeader('1', "Proposer's Details");
  layout.field('Full name of the proposer:', String(p.name || ''));
  layout.fieldPair('Group Name:', String(p.group_name || ''), 'KRA Pin No:', String(p.kra_pin || ''));
  layout.field('Postal Address:', String(p.postal_address || ''));
  layout.fieldPair('Email Address:', String(p.email || ''), 'Mobile Number:', String(p.phone || ''));
  layout.y += 4;
  layout.field('Location of the premises:', String(f.location || ''));
  layout.fieldPair('Years operating:', String(f.years_operating || ''), 'Farm name:', farmName || 'Not provided');
  layout.fieldPair('Period of Insurance From:', fmtDate(String(c.start || '')), 'To:', fmtDate(String(c.end || '')));
  layout.field('Name of Intermediary:', 'DairiQ');
  layout.fieldPair('Farm Manager Name:', String(f.manager_name || ''), 'Mobile Number:', String(f.manager_phone || ''));

  // ============ SECTION 2: Livestock Schedule ============
  layout.sectionHeader('2', 'Full Description of Livestock to be Insured');
  if (animals.length === 0) {
    layout.field('Animals:', 'No animals recorded');
  } else {
    layout.livestockTable(animals);
  }

  // ============ SECTION 3: Veterinary Surgeon ============
  layout.sectionHeader('3', 'Details of Your Veterinary Surgeon');
  const vetName = String(v.name || '');
  const vetAddr = hasValue(v.address) ? String(v.address) : '';
  const vetCombined = vetAddr ? `${vetName}\n${vetAddr}` : vetName;
  layout.field('a) Name and address:', vetCombined);
  layout.fieldPair('b) Cellphone number:', String(v.phone || ''), 'c) Latest consultation:', fmtDate(String(v.last_visit || '')));
  layout.field('d) Distance from your farm:', fmtDistance(String(v.distance_km || '')));

  // ============ SECTION 4: Are animals sound and healthy? ============
  layout.sectionHeader('4', 'Are the animals proposed sound and healthy?');
  layout.yesNoField('Answer:', String(r.animals_healthy || ''));

  // ============ SECTION 5: Yard Handling Facilities ============
  layout.sectionHeader('5', 'Yard Handling Facilities');
  layout.textareaField('Full details of yard handling facilities:', String(f.handling_facilities || ''));

  // ============ SECTION 6: Diseases / Ailments ============
  layout.sectionHeader('6', 'Defects, Ailments or Diseases (Last 12 Months)');
  const healthDetails = String(r.health_details || '');
  if (hasValue(healthDetails)) {
    layout.textareaField('Full particulars:', healthDetails);
  } else {
    layout.field('Full particulars:', 'Not provided');
  }

  // ============ SECTION 7: Contagious or Infectious Disease ============
  // Keep the entire section together — heading, yes/no, and details
  layout.sectionHeader('7', 'Contagious or Infectious Disease on Premises');
  layout.yesNoWithDetails(
    'During the last twelve months?', String(r.disease_on_farm || ''),
    'Details:', String(r.disease_details || ''),
  );

  // ============ SECTION 8: Animal Husbandry Records ============
  layout.sectionHeader('8', 'Animal Husbandry Records');
  layout.yesNoField('Do you keep a record for treatment or vaccination?', String(r.treatment_records_kept || ''));

  // ============ SECTION 9: Losses ============
  layout.sectionHeader('9', 'Losses in Last Two Years');
  const lossesVal = String(r.losses_last_24_months || '');
  if (hasValue(lossesVal) && lossesVal !== '0') {
    layout.textareaField('State cause and date of death in each case:', lossesVal);
  } else if (lossesVal === '0') {
    layout.field('Animals lost in last two years:', '0 (no losses)');
  } else {
    layout.field('Animals lost in last two years:', 'Not provided');
  }

  // ============ SECTION 10: Previous Claims ============
  layout.sectionHeader('10', 'Previous Claims');
  const claimsVal = String(r.previous_claims || '');
  if (hasValue(claimsVal) && claimsVal.toLowerCase() !== 'none') {
    layout.textareaField('Amount(s) and name of insurer:', claimsVal);
  } else if (hasValue(claimsVal) && claimsVal.toLowerCase() === 'none') {
    layout.field('Have you been paid claims on livestock?', 'No claims');
  } else {
    layout.field('Have you been paid claims on livestock?', 'Not provided');
  }

  // ============ SECTION 11: Vaccinations ============
  layout.sectionHeader('11', 'Vaccinations Carried Out');
  const vaccVal = String(r.vaccinations || '');
  const vaccItems = toBulletItems(vaccVal);
  if (vaccItems) {
    // Keep section content together: label + bullets
    const bulletsH = vaccItems.reduce((sum, item) => {
      const lines = layout.doc.splitTextToSize(item, CONTENT_W - 18) as string[];
      return sum + lines.length * LINE_H + 3;
    }, 0);
    layout.needBlock(LINE_H + FIELD_GAP + bulletsH);
    layout.field('Vaccinations administered:', '');
    layout.bulletList(vaccItems);
  } else if (hasValue(vaccVal)) {
    layout.field('Vaccinations administered:', vaccVal);
  } else {
    layout.field('Vaccinations administered:', 'Not provided');
  }

  // ============ SECTION 12: Purchase Distance ============
  layout.sectionHeader('12', 'Purchase Distance');
  layout.field('How far from your farm are you purchasing the proposed animal?', fmtDistance(String(r.purchase_distance_km || '')));

  // ============ SECTION 13: Other Uninsured Animals ============
  layout.sectionHeader('13', 'Other Uninsured Animals');
  const otherAnimalsVal = String(r.other_uninsured_animals || '');
  if (hasValue(otherAnimalsVal) && otherAnimalsVal.toLowerCase() !== 'no') {
    layout.textareaField('Type, breed, identification, number, value:', otherAnimalsVal);
  } else if (hasValue(otherAnimalsVal) && otherAnimalsVal.toLowerCase() === 'no') {
    layout.yesNoField('Do you have other categories not proposed for insurance?', 'no');
  } else {
    layout.field('Do you have other categories not proposed for insurance?', 'Not provided');
  }

  // ============ SECTION 14: Reason Not Insured ============
  layout.sectionHeader('14', 'Reason Animals Not Proposed for Insurance');
  const reasonVal = String(r.reason_uninsured || '');
  if (hasValue(reasonVal)) {
    layout.textareaField('Why are the animals not proposed for insurance?', reasonVal);
  } else {
    layout.field('Why are the animals not proposed for insurance?', 'Not provided');
  }

  // ============ SECTION 15: Additional Information ============
  layout.sectionHeader('15', 'Additional Information');
  const addlVal = String(r.additional_disclosures || '');
  if (hasValue(addlVal) && addlVal.toLowerCase() !== 'none') {
    layout.textareaField('Any information that may affect the insurance?', addlVal);
  } else if (hasValue(addlVal) && addlVal.toLowerCase() === 'none') {
    layout.field('Any information that may affect the insurance?', 'None');
  } else {
    layout.field('Any information that may affect the insurance?', 'Not provided');
  }

  // ============ Cover Extensions ============
  layout.sectionHeader('', 'Requested Cover Extensions');
  const extensions = [
    (c.extension_theft as boolean) && 'Theft',
    (c.extension_transit as boolean) && 'Transit',
    (c.extension_calving as boolean) && 'Calving',
  ].filter(Boolean) as string[];
  if (extensions.length > 0) {
    layout.field('Requested extensions:', extensions.join(', '));
  } else {
    layout.field('Requested extensions:', 'None');
  }

  // ============ SECTION 16: Declaration ============
  layout.sectionHeader('16', 'Declaration');
  // Keep the declaration paragraph and checkboxes together
  const declText = "I/We do hereby declare that to the best of my knowledge and belief that the statements set forth herein are true and complete. Further, no material facts have been missed or misrepresented. I/we agree that the proposal together with any other information supplied shall form the basis of any contract of insurance effected thereon.";
  layout.paragraph(declText);
  layout.y += 4;

  // Declaration confirmations — use proper checkbox symbols
  if (d.confirmed) {
    layout.checkboxLine('The farmer has confirmed that all information provided is accurate.');
  }
  if (d.consent) {
    layout.checkboxLine('The farmer has authorised sharing of this information with Geminia Insurance.');
  }

  // Applicant details
  layout.y += 6;
  layout.fieldPair('Name of person completing the form:', String(d.accepted_by || ''), 'Designation:', String(d.capacity || ''));

  // Signature area + notes — try to keep on same page, only break if truly needed
  const { sigY, dateX } = layout.signatureArea(isSigned);

  // Notes — keep with signature area when possible
  layout.y += 4;
  const notesText1 = "NOTE: 1. The Insured shall accept a policy subject to excesses, restrictions, terms & conditions Geminia Insurance Company Limited may deem necessary.";
  const notesText2 = "2. The Insured undertakes to inform the insurer of any material alteration whereby the risk has increased and the insurer reserve the right to modify the terms of the policy.";
  layout.paragraph(notesText1, 7.5, true);
  layout.paragraph(notesText2, 7.5, true);

  // ---- Draw header and footer on all pages ----
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    if (i > 1) {
      drawHeaderBand(doc, application.application_reference, genDate);
    }
    drawFooter(doc, i, pageCount, application.application_reference, genDate);
  }

  return { sigY, dateX, issues };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function generateProposalPdf(data: ProposalData): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  buildProposal(doc, data, false);
  return doc.output('blob');
}

export function generateSignedProposalPdf(data: ProposalData, signature: SignatureData): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const { sigY, dateX } = buildProposal(doc, data, true);

  // Go to last page and embed signature
  const pageCount = doc.getNumberOfPages();
  doc.setPage(pageCount);

  // Embed the captured signature image
  try {
    doc.addImage(
      signature.signatureDataUrl,
      'PNG',
      MARGIN,
      sigY - 2,
      180,
      40,
      undefined,
      'FAST',
    );
  } catch {
    doc.setFontSize(10);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(...C_ACCENT);
    doc.text(`[Signed electronically by ${signature.signedByName}]`, MARGIN, sigY + 28);
  }

  // Signing date next to the date line
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...C_VALUE);
  doc.text(signature.signedAt, dateX, sigY + 40);

  // Audit trail
  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...C_MUTED);
  const methodLabel = signature.signatureMethod === 'typed_name' ? 'Typed name signature' : 'Handwritten signature';
  const auditText = `Electronically signed by ${signature.signedByName} on ${signature.signedAt} | Method: ${methodLabel} | Application Ref: ${signature.applicationReference}`;
  doc.text(doc.splitTextToSize(auditText, CONTENT_W), MARGIN, sigY + 60);

  return doc.output('blob');
}

export function validateProposal(data: ProposalData): ValidationIssue[] {
  return validateMandatoryFields(data);
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function blobToFile(blob: Blob, fileName: string): Promise<File> {
  return new File([blob], fileName, { type: 'application/pdf' });
}
