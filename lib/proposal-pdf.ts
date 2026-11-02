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
};

// ---------------------------------------------------------------------------
// Layout constants
// ---------------------------------------------------------------------------
const MARGIN = 42;
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const CONTENT_W = PAGE_W - MARGIN * 2;
const MAX_Y = PAGE_H - MARGIN - 24; // leave room for footer
const LINE_H = 13;
const GAP = 5;
const SECTION_GAP = 14;
const FIELD_GAP = 8;
const LABEL_COL_W = 175;
const VALUE_COL_X = MARGIN + LABEL_COL_W + 6;
const VALUE_COL_W = CONTENT_W - LABEL_COL_W - 6;

// Colour palette
const C_HEADER_BG: [number, number, number] = [26, 46, 74];
const C_SECTION_BG: [number, number, number] = [238, 243, 248];
const C_TABLE_HEAD: [number, number, number] = [220, 228, 236];
const C_LABEL: [number, number, number] = [90, 95, 105];
const C_VALUE: [number, number, number] = [22, 28, 36];
const C_MUTED: [number, number, number] = [130, 130, 135];
const C_BORDER: [number, number, number] = [200, 205, 210];
const C_ACCENT: [number, number, number] = [26, 46, 74];

// ---------------------------------------------------------------------------
// Document flow engine — each helper returns the new Y cursor
// ---------------------------------------------------------------------------

class PdfLayout {
  doc: jsPDF;
  y: number;
  genDate: string;
  appRef: string;

  constructor(doc: jsPDF, appRef: string, genDate: string) {
    this.doc = doc;
    this.y = MARGIN;
    this.genDate = genDate;
    this.appRef = appRef;
  }

  /** Move to a new page if the remaining space is insufficient. */
  need(height: number): void {
    if (this.y + height > MAX_Y) {
      this.doc.addPage();
      this.y = MARGIN;
    }
  }

  /** Keep a block together: if it doesn't fit on the current page, start a new one. */
  needBlock(blockHeight: number): void {
    if (this.y + blockHeight > MAX_Y) {
      this.doc.addPage();
      this.y = MARGIN;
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

  /** Draw a section header bar with a number and title. Keeps with next content. */
  sectionHeader(number: string, title: string): void {
    const barH = 22;
    // Estimate content that follows will be at least one field row
    this.needBlock(barH + LINE_H + FIELD_GAP);
    this.doc.setFillColor(...C_SECTION_BG);
    this.doc.rect(MARGIN, this.y - 2, CONTENT_W, barH, 'F');
    this.doc.setFontSize(10.5);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setTextColor(...C_ACCENT);
    this.doc.text(number ? `${number}. ${title}` : title, MARGIN + 8, this.y + 12);
    this.y += barH + 4;
  }

  /** Draw a label / value row. The value wraps naturally; the label is
   *  rendered above the value for long content, or side-by-side for short
   *  content. */
  field(label: string, value: string): void {
    const display = value && value.trim() ? value.trim() : 'Not provided';
    const wrapped = this.doc.splitTextToSize(display, VALUE_COL_W) as string[];
    const rowH = wrapped.length * LINE_H;

    // If only one line and label fits, render side-by-side; otherwise stack
    if (wrapped.length <= 1 && this.doc.getTextWidth(label) < LABEL_COL_W - 8) {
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
      // Stacked: label on one line, value below with indentation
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

  /** Draw a Yes/No field with a coloured badge. */
  yesNoField(label: string, value: string): void {
    const display = value === 'yes' ? 'Yes' : value === 'no' ? 'No' : 'Not provided';
    this.need(LINE_H + FIELD_GAP);
    this.doc.setFontSize(9);
    this.doc.setFont('helvetica', 'normal');
    this.doc.setTextColor(...C_LABEL);
    this.doc.text(label, MARGIN, this.y + 9);

    // Badge
    const badgeX = VALUE_COL_X;
    const badgeW = 36;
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

  /** Draw a Yes/No field followed by a details sub-field on a new line. */
  yesNoWithDetails(ynLabel: string, ynValue: string, detailsLabel: string, detailsValue: string): void {
    this.yesNoField(ynLabel, ynValue);
    // Only show details sub-field if there is content or if the answer was yes
    if (detailsValue && detailsValue.trim()) {
      this.field(detailsLabel, detailsValue);
    }
  }

  /** Two-column field pair — two short label/value pairs side by side. */
  fieldPair(l1: string, v1: string, l2: string, v2: string): void {
    const colW = (CONTENT_W - 16) / 2;
    const leftValW = colW - 72;
    const rightLabelX = MARGIN + colW + 16;
    const rightValX = rightLabelX + 72;

    const w1 = this.doc.splitTextToSize(v1 && v1.trim() ? v1.trim() : 'Not provided', leftValW) as string[];
    const w2 = this.doc.splitTextToSize(v2 && v2.trim() ? v2.trim() : 'Not provided', colW - 72) as string[];
    const rows = Math.max(w1.length, w2.length);
    const rowH = rows * LINE_H;

    this.need(rowH + FIELD_GAP);
    this.doc.setFontSize(9);

    // Left column
    this.doc.setFont('helvetica', 'normal');
    this.doc.setTextColor(...C_LABEL);
    this.doc.text(this.doc.splitTextToSize(l1, 68) as string[], MARGIN, this.y + 9);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setTextColor(...C_VALUE);
    this.doc.text(w1, MARGIN + 72, this.y + 9);

    // Right column
    this.doc.setFont('helvetica', 'normal');
    this.doc.setTextColor(...C_LABEL);
    this.doc.text(this.doc.splitTextToSize(l2, 68) as string[], rightLabelX, this.y + 9);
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
      const lines = this.doc.splitTextToSize(item, CONTENT_W - 16) as string[];
      this.need(lines.length * LINE_H + 3);
      this.doc.text('\u2022', MARGIN + 2, this.y + 9);
      this.doc.text(lines, MARGIN + 14, this.y + 9);
      this.y += lines.length * LINE_H + 3;
    }
  }

  /** Draw a multi-line free-text value as a wrapped block with a label above. */
  textareaField(label: string, value: string): void {
    const display = value && value.trim() ? value.trim() : 'Not provided';
    this.need(LINE_H + GAP);
    this.doc.setFontSize(9);
    this.doc.setFont('helvetica', 'normal');
    this.doc.setTextColor(...C_LABEL);
    this.doc.text(label, MARGIN, this.y + 9);
    this.y += LINE_H + 2;
    this.doc.setFont('helvetica', 'bold');
    this.doc.setTextColor(...C_VALUE);
    const lines = this.doc.splitTextToSize(display, CONTENT_W - 10) as string[];
    this.need(lines.length * LINE_H + FIELD_GAP);
    this.doc.text(lines, MARGIN + 10, this.y + 9);
    this.y += lines.length * LINE_H + FIELD_GAP;
  }

  /** Render a livestock table that can span pages. */
  livestockTable(animals: InsuranceAnimal[]): { totalSum: number } {
    // Column layout — proportional widths that sum to CONTENT_W
    const cols = [
      { header: 'Animal Reference', w: 130 },
      { header: 'Identification', w: 110 },
      { header: 'Breed', w: 110 },
      { header: 'Age (Months)', w: 60 },
      { header: 'Value (KES)', w: CONTENT_W - 130 - 110 - 110 - 60 },
    ];
    const headH = 18;
    const rowH = 16;

    // Keep header with at least 1 row
    this.needBlock(headH + rowH);

    // Header row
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

    // Data rows
    let totalSum = 0;
    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(8);

    for (const animal of animals) {
      // Check if we need a new page, and re-draw the header on the new page
      if (this.y + rowH > MAX_Y) {
        this.doc.addPage();
        this.y = MARGIN;
        this.doc.setFillColor(...C_TABLE_HEAD);
        this.doc.rect(MARGIN, this.y, CONTENT_W, headH, 'F');
        this.doc.setFontSize(8);
        this.doc.setFont('helvetica', 'bold');
        this.doc.setTextColor(40, 45, 50);
        cx = MARGIN;
        for (const col of cols) {
          this.doc.text(col.header, cx + 4, this.y + 12);
          cx += col.w;
        }
        this.y += headH;
        this.doc.setFont('helvetica', 'normal');
        this.doc.setFontSize(8);
      }

      this.doc.setTextColor(...C_VALUE);
      this.doc.setDrawColor(230, 232, 235);
      this.doc.setLineWidth(0.3);
      this.doc.line(MARGIN, this.y, MARGIN + CONTENT_W, this.y);

      const refText = String(animal.reference || 'Not provided');
      const tagText = String(animal.tag || 'Not provided');
      const breedText = String(animal.breed || 'Not provided');
      const ageText = animal.age_months != null ? String(animal.age_months) : 'Not provided';
      const valText = animal.declared_value ? `KES ${Number(animal.declared_value).toLocaleString()}` : 'Not provided';

      // Wrap text within each column
      const refLines = this.doc.splitTextToSize(refText, cols[0].w - 8) as string[];
      const tagLines = this.doc.splitTextToSize(tagText, cols[1].w - 8) as string[];
      const breedLines = this.doc.splitTextToSize(breedText, cols[2].w - 8) as string[];
      const maxLines = Math.max(refLines.length, tagLines.length, breedLines.length, 1);
      const actualRowH = maxLines * 12 + 4;

      cx = MARGIN;
      this.doc.text(refLines, cx + 4, this.y + 10); cx += cols[0].w;
      this.doc.text(tagLines, cx + 4, this.y + 10); cx += cols[1].w;
      this.doc.text(breedLines, cx + 4, this.y + 10); cx += cols[2].w;
      this.doc.text(ageText, cx + 4, this.y + 10); cx += cols[3].w;
      this.doc.text(valText, cx + 4, this.y + 10);

      if (animal.declared_value) totalSum += Number(animal.declared_value);
      this.y += actualRowH;
    }

    // Total row
    this.need(24);
    this.doc.setDrawColor(...C_ACCENT);
    this.doc.setLineWidth(0.8);
    this.doc.line(MARGIN, this.y, MARGIN + CONTENT_W, this.y);
    this.y += 4;
    this.doc.setFillColor(...C_SECTION_BG);
    const totalColX = MARGIN + cols[0].w + cols[1].w + cols[2].w + cols[3].w;
    const totalValX = MARGIN + cols[0].w + cols[1].w + cols[2].w + cols[3].w + cols[4].w;
    this.doc.rect(totalColX, this.y, cols[4].w, 18, 'F');
    this.doc.setFontSize(9);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setTextColor(...C_ACCENT);
    this.doc.text('Total Sum Insured:', totalColX + 4, this.y + 12);
    this.doc.text(`KES ${totalSum.toLocaleString()}`, totalValX - 4, this.y + 12, { align: 'right' });
    this.y += 22;

    return { totalSum };
  }

  /** Reserve space for a signature area and return the Y where the signature image goes. */
  signatureArea(isSigned: boolean): { sigY: number; dateX: number } {
    // Keep the whole signature block together
    const blockH = 90;
    this.needBlock(blockH);
    this.y += 8;

    const sigY = this.y;
    const sigBoxW = 200;
    const dateBoxX = MARGIN + 250;
    const dateBoxW = 200;

    // Signature line / box
    this.doc.setDrawColor(...C_BORDER);
    this.doc.setLineWidth(0.5);
    this.doc.line(MARGIN, sigY + 45, MARGIN + sigBoxW, sigY + 45);
    this.doc.line(dateBoxX, sigY + 45, dateBoxX + dateBoxW, sigY + 45);

    this.doc.setFontSize(8);
    this.doc.setFont('helvetica', 'normal');
    this.doc.setTextColor(...C_MUTED);
    this.doc.text('Signature', MARGIN, sigY + 56);
    this.doc.text('Date', dateBoxX, sigY + 56);

    if (!isSigned) {
      this.doc.setFont('helvetica', 'italic');
      this.doc.setTextColor(160, 60, 60);
      this.doc.setFontSize(8);
      this.doc.text('Unsigned draft \u2014 not yet signed', MARGIN, sigY + 38);
    }

    this.y = sigY + 66;
    return { sigY, dateX: dateBoxX };
  }

  /** Draw a warning callout for contradictory or missing data. */
  warning(text: string): void {
    this.need(24);
    this.doc.setFillColor(255, 248, 230);
    this.doc.setDrawColor(220, 180, 80);
    this.doc.setLineWidth(0.4);
    this.doc.roundedRect(MARGIN, this.y, CONTENT_W, 18, 2, 2, 'F');
    this.doc.setFontSize(8);
    this.doc.setFont('helvetica', 'italic');
    this.doc.setTextColor(140, 100, 20);
    this.doc.text(`! ${text}`, MARGIN + 6, this.y + 12);
    this.y += 24;
  }
}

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
// Main proposal builder
// ---------------------------------------------------------------------------
function buildProposal(doc: jsPDF, data: ProposalData, isSigned: boolean): { sigY: number; dateX: number } {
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

  const layout = new PdfLayout(doc, application.application_reference, genDate);

  // ---- Header band on every page (drawn via a page-start hook) ----
  // We'll draw the header manually on each page as we go.
  // For now, draw the first-page header band.
  drawHeaderBand(doc, application.application_reference, genDate);
  layout.y = MARGIN + 56;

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
  layout.field('a) Name and address:', `${v.name || ''}${hasValue(v.address) ? ', ' + v.address : ''}`);
  layout.fieldPair('b) Cellphone number:', String(v.phone || ''), 'c) Latest consultation:', fmtDate(String(v.last_visit || '')));
  layout.field('d) Distance from your farm:', fmtDistance(String(v.distance_km || '')));

  // ============ SECTION 4: Are animals sound and healthy? ============
  layout.sectionHeader('4', 'Are the animals proposed sound and healthy?');
  layout.yesNoField('Answer:', fmtYesNo(String(r.animals_healthy || '')));

  // ============ SECTION 5: Yard Handling Facilities ============
  layout.sectionHeader('5', 'Yard Handling Facilities');
  layout.textareaField('Full details of yard handling facilities:', String(f.handling_facilities || ''));

  // ============ SECTION 6: Diseases / Ailments ============
  layout.sectionHeader('6', 'Defects, Ailments or Diseases (Last 12 Months)');
  layout.textareaField('Full particulars:', String(r.health_details || ''));

  // ============ SECTION 7: Contagious or Infectious Disease ============
  layout.sectionHeader('7', 'Contagious or Infectious Disease on Premises');
  layout.yesNoWithDetails(
    'During the last twelve months?', fmtYesNo(String(r.disease_on_farm || '')),
    'Details:', String(r.disease_details || ''),
  );

  // ============ SECTION 8: Animal Husbandry Records ============
  layout.sectionHeader('8', 'Animal Husbandry Records');
  layout.yesNoField('Do you keep a record for treatment or vaccination?', fmtYesNo(String(r.treatment_records_kept || '')));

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
  } else {
    layout.field('Have you been paid claims on livestock?', 'No claims');
  }

  // ============ SECTION 11: Vaccinations ============
  layout.sectionHeader('11', 'Vaccinations Carried Out');
  const vaccVal = String(r.vaccinations || '');
  const vaccItems = toBulletItems(vaccVal);
  if (vaccItems) {
    layout.field('Vaccinations:', '');
    layout.bulletList(vaccItems);
  } else if (hasValue(vaccVal)) {
    layout.field('Vaccinations:', vaccVal);
  } else {
    layout.field('Vaccinations:', 'Not provided');
  }

  // ============ SECTION 12: Purchase Distance ============
  layout.sectionHeader('12', 'Purchase Distance');
  layout.field('How far from your farm are you purchasing the proposed animal?', fmtDistance(String(r.purchase_distance_km || '')));

  // ============ SECTION 13: Other Uninsured Animals ============
  layout.sectionHeader('13', 'Other Uninsured Animals');
  const otherAnimalsVal = String(r.other_uninsured_animals || '');
  if (hasValue(otherAnimalsVal) && otherAnimalsVal.toLowerCase() !== 'no') {
    layout.textareaField('Type, breed, identification, number, value:', otherAnimalsVal);
  } else {
    layout.yesNoField('Do you have other categories not proposed for insurance?', 'no');
  }

  // ============ SECTION 14: Reason Not Insured ============
  layout.sectionHeader('14', 'Reason Animals Not Proposed for Insurance');
  layout.textareaField('Why are the animals not proposed for insurance?', String(r.reason_uninsured || ''));

  // ============ SECTION 15: Additional Information ============
  layout.sectionHeader('15', 'Additional Information');
  const addlVal = String(r.additional_disclosures || '');
  if (hasValue(addlVal) && addlVal.toLowerCase() !== 'none') {
    layout.textareaField('Any information that may affect the insurance?', addlVal);
  } else {
    layout.field('Any information that may affect the insurance?', 'None');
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
  layout.paragraph(
    "I/We do hereby declare that to the best of my knowledge and belief that the statements set forth herein are true and complete. Further, no material facts have been missed or misrepresented. I/we agree that the proposal together with any other information supplied shall form the basis of any contract of insurance effected thereon.",
  );
  layout.y += 4;

  // Declaration confirmations
  if (d.confirmed) {
    layout.need(LINE_H + 4);
    layout.doc.setFontSize(9);
    layout.doc.setFont('helvetica', 'normal');
    layout.doc.setTextColor(...C_VALUE);
    layout.doc.text('\u2713  The farmer has confirmed that all information provided is accurate.', MARGIN, layout.y + 9);
    layout.y += LINE_H + 4;
  }
  if (d.consent) {
    layout.need(LINE_H + 4);
    layout.doc.setFontSize(9);
    layout.doc.setFont('helvetica', 'normal');
    layout.doc.setTextColor(...C_VALUE);
    layout.doc.text('\u2713  The farmer has authorised sharing of this information with Geminia Insurance.', MARGIN, layout.y + 9);
    layout.y += LINE_H + 4;
  }

  // Applicant details
  layout.y += 6;
  layout.fieldPair('Name of person completing the form:', String(d.accepted_by || ''), 'Designation:', String(d.capacity || ''));

  // Signature area
  const { sigY, dateX } = layout.signatureArea(isSigned);

  // Notes
  layout.y += 4;
  layout.need(36);
  layout.doc.setFontSize(7.5);
  layout.doc.setFont('helvetica', 'italic');
  layout.doc.setTextColor(...C_MUTED);
  layout.paragraph("NOTE: 1. The Insured shall accept a policy subject to excesses, restrictions, terms & conditions Geminia Insurance Company Limited may deem necessary.", 7.5, true);
  layout.paragraph("2. The Insured undertakes to inform the insurer of any material alteration whereby the risk has increased and the insurer reserve the right to modify the terms of the policy.", 7.5, true);

  // ---- Footers on all pages ----
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    // Header band on pages > 1
    if (i > 1) {
      drawHeaderBand(doc, application.application_reference, genDate);
    }
    // Footer
    doc.setFontSize(7);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...C_MUTED);
    doc.text(
      `DairiQ \u2013 Geminia Livestock Insurance Proposal  |  Ref: ${application.application_reference}  |  Generated ${genDate}`,
      MARGIN, PAGE_H - 14,
    );
    doc.text(`Page ${i} of ${pageCount}`, MARGIN + CONTENT_W, PAGE_H - 14, { align: 'right' });
  }

  return { sigY, dateX };
}

/** Draw the branded header band at the top of a page. */
function drawHeaderBand(doc: jsPDF, appRef: string, genDate: string): void {
  doc.setFillColor(...C_HEADER_BG);
  doc.rect(0, 0, PAGE_W, 44, 'F');
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('DairiQ \u2013 Geminia Livestock Insurance Proposal', MARGIN, 18);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(200, 210, 220);
  doc.text(`Ref: ${appRef}`, MARGIN, 32);
  doc.text(`Generated: ${genDate}`, MARGIN + CONTENT_W, 32, { align: 'right' });
  doc.setFontSize(7);
  doc.setTextColor(180, 190, 200);
  doc.text('Insurer: Geminia Insurance Company Limited  |  Platform: DairiQ', MARGIN + CONTENT_W, 40, { align: 'right' });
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
      42,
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
  doc.text(signature.signedAt, dateX, sigY + 42);

  // Audit trail
  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...C_MUTED);
  const auditText = `Electronically signed by ${signature.signedByName} on ${signature.signedAt} | Application Ref: ${signature.applicationReference}`;
  doc.text(doc.splitTextToSize(auditText, CONTENT_W), MARGIN, sigY + 62);

  return doc.output('blob');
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
