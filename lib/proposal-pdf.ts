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

const PAGE_MARGIN = 40;
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const CONTENT_WIDTH = PAGE_WIDTH - PAGE_MARGIN * 2;

function ensureSpace(doc: jsPDF, y: number, needed: number): number {
  if (y + needed > PAGE_HEIGHT - PAGE_MARGIN - 20) {
    doc.addPage();
    return PAGE_MARGIN;
  }
  return y;
}

function addSectionHeader(doc: jsPDF, y: number, number: string, title: string): number {
  y = ensureSpace(doc, y, 30);
  doc.setFillColor(240, 245, 250);
  doc.rect(PAGE_MARGIN, y - 4, CONTENT_WIDTH, 20, 'F');
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(30, 50, 80);
  doc.text(number ? `${number}. ${title}` : title, PAGE_MARGIN + 6, y + 9);
  return y + 22;
}

function addField(doc: jsPDF, y: number, label: string, value: string): number {
  y = ensureSpace(doc, y, 18);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 100, 100);
  doc.text(label, PAGE_MARGIN, y);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(20, 20, 20);
  const lines = doc.splitTextToSize(value || '\u2014', CONTENT_WIDTH - 120);
  doc.text(lines, PAGE_MARGIN + 120, y);
  return y + 6 * lines.length + 6;
}

function addFieldPair(doc: jsPDF, y: number, l1: string, v1: string, l2: string, v2: string): number {
  y = ensureSpace(doc, y, 18);
  const halfW = (CONTENT_WIDTH - 20) / 2;
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 100, 100);
  doc.text(l1, PAGE_MARGIN, y);
  doc.text(l2, PAGE_MARGIN + halfW + 20, y);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(20, 20, 20);
  doc.text(doc.splitTextToSize(v1 || '\u2014', halfW - 80), PAGE_MARGIN + 80, y);
  doc.text(doc.splitTextToSize(v2 || '\u2014', halfW - 80), PAGE_MARGIN + halfW + 100, y);
  return y + 16;
}

function addYesNo(doc: jsPDF, y: number, label: string, value: string): number {
  const display = value === 'yes' ? 'Yes' : value === 'no' ? 'No' : '\u2014';
  return addField(doc, y, label, display);
}

function buildProposal(doc: jsPDF, data: ProposalData): { signatureY: number } {
  const { application, animals } = data;
  const p = application.proposer as Record<string, unknown>;
  const f = application.farm_details as Record<string, unknown>;
  const v = application.veterinary as Record<string, unknown>;
  const r = application.risk_history as Record<string, unknown>;
  const c = application.cover as Record<string, unknown>;
  const d = application.declarations as Record<string, unknown>;

  const genDate = new Date().toLocaleDateString('en-GB', {
    year: 'numeric', month: 'long', day: 'numeric',
  });

  // Title block
  doc.setFillColor(30, 50, 80);
  doc.rect(0, 0, PAGE_WIDTH, 60, 'F');
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('DairiQ \u2013 Geminia Livestock Insurance Proposal', PAGE_MARGIN, 28);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Application Ref: ${application.application_reference}`, PAGE_MARGIN, 44);
  doc.text(`Date Generated: ${genDate}`, PAGE_WIDTH - PAGE_MARGIN - 100, 44);
  doc.setFontSize(8);
  doc.setTextColor(200, 200, 200);
  doc.text('Insurer: Geminia Insurance Company Limited  |  Distribution Platform: DairiQ', PAGE_MARGIN, 54);

  let y = 80;

  // Section 1: Proposer
  y = addSectionHeader(doc, y, '1', "Proposer's Details");
  y = addField(doc, y, 'Full name of the proposer:', String(p.name || ''));
  y = addFieldPair(doc, y, 'Group Name:', String(p.group_name || ''), 'KRA Pin No:', String(p.kra_pin || ''));
  y = addField(doc, y, 'Postal Address:', String(p.postal_address || ''));
  y = addFieldPair(doc, y, 'Email Address:', String(p.email || ''), 'Mobile Number:', String(p.phone || ''));
  y = addField(doc, y, 'Location of the premises:', String(f.location || ''));
  y = addField(doc, y, 'Years conducting the business:', String(f.years_operating || ''));
  y = addFieldPair(doc, y, 'Period of Insurance From:', String(c.start || ''), 'To:', String(c.end || ''));
  y = addField(doc, y, 'Name of Intermediary:', 'DairiQ');
  y = addFieldPair(doc, y, 'Farm Manager Name:', String(f.manager_name || ''), 'Mobile Number:', String(f.manager_phone || ''));

  // Section 2: Livestock schedule
  y = addSectionHeader(doc, y, '2', 'Full Description of Livestock to be Insured');
  y = ensureSpace(doc, y, 30);
  doc.setFillColor(220, 228, 235);
  doc.rect(PAGE_MARGIN, y - 2, CONTENT_WIDTH, 16, 'F');
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(40, 40, 40);
  const colX = [PAGE_MARGIN, PAGE_MARGIN + 140, PAGE_MARGIN + 250, PAGE_MARGIN + 350, PAGE_MARGIN + 430];
  doc.text('Animal Reference', colX[0] + 4, y + 9);
  doc.text('Identification', colX[1] + 4, y + 9);
  doc.text('Breed', colX[2] + 4, y + 9);
  doc.text('Age (Months)', colX[3] + 4, y + 9);
  doc.text('Value Kshs', colX[4] + 4, y + 9);
  y += 18;

  doc.setFont('helvetica', 'normal');
  let totalSum = 0;
  for (const animal of animals) {
    y = ensureSpace(doc, y, 16);
    doc.setTextColor(30, 30, 30);
    doc.text(String(animal.reference || '\u2014'), colX[0] + 4, y + 9);
    doc.text(String(animal.tag || '\u2014'), colX[1] + 4, y + 9);
    doc.text(String(animal.breed || '\u2014'), colX[2] + 4, y + 9);
    doc.text(String(animal.age_months ?? '\u2014'), colX[3] + 4, y + 9);
    const valStr = animal.declared_value ? animal.declared_value.toLocaleString() : '\u2014';
    doc.text(valStr, colX[4] + 4, y + 9);
    if (animal.declared_value) totalSum += animal.declared_value;
    y += 14;
  }

  y = ensureSpace(doc, y, 20);
  doc.setDrawColor(180, 180, 180);
  doc.line(PAGE_MARGIN, y, PAGE_MARGIN + CONTENT_WIDTH, y);
  y += 12;
  doc.setFont('helvetica', 'bold');
  doc.text('Total Sum Insured:', colX[3] + 4, y);
  doc.text(`Kshs ${totalSum.toLocaleString()}`, colX[4] + 4, y);
  y += 14;

  // Page 2
  doc.addPage();
  y = PAGE_MARGIN + 20;

  y = addSectionHeader(doc, y, '3', 'Details of Your Veterinary Surgeon');
  y = addField(doc, y, 'a) Name and address of your veterinary:', `${v.name || ''}${v.address ? ', ' + v.address : ''}`);
  y = addField(doc, y, 'b) Cellphone number:', String(v.phone || ''));
  y = addField(doc, y, 'c) Latest consultation for your animals:', String(v.last_visit || ''));
  y = addField(doc, y, 'd) How many kilometers from your farm?', String(v.distance_km || ''));

  y = addSectionHeader(doc, y, '4', 'Are the animals proposed sound and healthy?');
  y = addYesNo(doc, y, 'Answer:', String(r.animals_healthy || ''));

  y = addSectionHeader(doc, y, '5', 'Yard Handling Facilities');
  y = addField(doc, y, 'Full details of yard handling facilities:', String(f.handling_facilities || ''));

  y = addSectionHeader(doc, y, '6', 'Disease/Ailments in Last Twelve Months');
  y = addField(doc, y, 'Full particulars of defects, ailments or diseases:', String(r.health_details || ''));

  y = addSectionHeader(doc, y, '7', 'Contagious or Infectious Disease on Premises');
  y = addYesNo(doc, y, 'During the last twelve months?', String(r.disease_on_farm || ''));
  y = addField(doc, y, 'Details:', String(r.disease_details || ''));

  y = addSectionHeader(doc, y, '8', 'Animal Husbandry Record');
  y = addYesNo(doc, y, 'Do you keep a record for treatment or vaccination?', String(r.treatment_records_kept || ''));

  y = addSectionHeader(doc, y, '9', 'Losses in Last Two Years');
  y = addField(doc, y, 'a) How many animals lost?', String(r.losses_last_24_months || ''));
  y = addField(doc, y, 'b) State cause and date of death:', String(r.losses_last_24_months || ''));

  y = addSectionHeader(doc, y, '10', 'Previous Claims');
  y = addYesNo(doc, y, 'Have you been paid claims on livestock?', String(r.previous_claims ? 'yes' : ''));
  y = addField(doc, y, 'Amount(s) and name of insurer:', String(r.previous_claims || ''));

  y = addSectionHeader(doc, y, '11', 'Vaccinations');
  y = addField(doc, y, 'Details of vaccinations carried out:', String(r.vaccinations || ''));

  y = addSectionHeader(doc, y, '12', 'Purchase Distance');
  y = addField(doc, y, 'How far from your farm?', String(r.purchase_distance_km || ''));

  y = addSectionHeader(doc, y, '13', 'Other Uninsured Animals');
  y = addYesNo(doc, y, 'Other categories not proposed for insurance?', String(r.other_uninsured_animals ? 'yes' : ''));
  y = addField(doc, y, 'Type, breed, identification, number:', String(r.other_uninsured_animals || ''));

  y = addSectionHeader(doc, y, '14', 'Reason Animals Not Proposed');
  y = addField(doc, y, 'Why not proposed for insurance?', String(r.reason_uninsured || ''));

  y = addSectionHeader(doc, y, '15', 'Additional Information');
  y = addYesNo(doc, y, 'Any information that may affect the insurance?', String(r.additional_disclosures ? 'yes' : ''));
  y = addField(doc, y, 'Details:', String(r.additional_disclosures || ''));

  // Cover extensions
  y = addSectionHeader(doc, y, '', 'Cover Extensions Requested');
  const extensions = [
    (c.extension_theft as boolean) && 'Theft',
    (c.extension_transit as boolean) && 'Transit',
    (c.extension_calving as boolean) && 'Calving',
  ].filter(Boolean).join(', ');
  y = addField(doc, y, 'Requested extensions:', extensions || 'None');

  // Page 3: Declaration
  doc.addPage();
  y = PAGE_MARGIN + 20;

  y = addSectionHeader(doc, y, '16', 'Declaration');
  y = ensureSpace(doc, y, 60);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(40, 40, 40);
  const declText = "I/We do hereby declare that to the best of my knowledge and belief that the statements set forth herein are true and complete. Further, no material facts have been missed or misrepresented. I/we agree that the proposal together with any other information supplied shall form the basis of any contract of insurance effected thereon.";
  const declLines = doc.splitTextToSize(declText, CONTENT_WIDTH);
  doc.text(declLines, PAGE_MARGIN, y);
  y += declLines.length * 12 + 16;

  if (d.confirmed) {
    y = ensureSpace(doc, y, 20);
    doc.text('\u2022 The farmer has confirmed that all information provided is accurate.', PAGE_MARGIN, y);
    y += 14;
  }
  if (d.consent) {
    y = ensureSpace(doc, y, 20);
    doc.text('\u2022 The farmer has authorised sharing of this information with Geminia Insurance.', PAGE_MARGIN, y);
    y += 14;
  }

  y += 10;

  // Signature area
  const signatureY = y;
  y = ensureSpace(doc, y, 80);
  doc.setDrawColor(150, 150, 150);
  doc.setLineWidth(0.5);
  doc.line(PAGE_MARGIN, y + 50, PAGE_MARGIN + 200, y + 50);
  doc.line(PAGE_MARGIN + 260, y + 50, PAGE_MARGIN + 460, y + 50);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(120, 120, 120);
  doc.text('Signature', PAGE_MARGIN, y + 62);
  doc.text('Date', PAGE_MARGIN + 260, y + 62);

  y += 80;
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(30, 30, 30);
  y = ensureSpace(doc, y, 40);
  doc.text(`Name: ${d.accepted_by || ''}`, PAGE_MARGIN, y);
  y += 14;
  doc.text(`Designation: ${d.capacity || ''}`, PAGE_MARGIN, y);

  y = ensureSpace(doc, y, 40);
  y += 20;
  doc.setFontSize(8);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(100, 100, 100);
  const note1 = "NOTE: 1. The Insured shall accept a policy subject to excesses, restrictions, terms & conditions Geminia Insurance Company Limited may deem necessary.";
  const note2 = "2. The Insured undertakes to inform the insurer of any material alteration whereby the risk has increased and the insurer reserve the right to modify the terms of the policy.";
  doc.text(doc.splitTextToSize(note1, CONTENT_WIDTH), PAGE_MARGIN, y);
  y += 20;
  doc.text(doc.splitTextToSize(note2, CONTENT_WIDTH), PAGE_MARGIN, y);

  // Footer on all pages
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(140, 140, 140);
    doc.text(
      `DairiQ \u2013 Geminia Livestock Insurance Proposal | Ref: ${application.application_reference} | Generated ${genDate}`,
      PAGE_MARGIN, PAGE_HEIGHT - 15,
    );
  }

  return { signatureY };
}

export function generateProposalPdf(data: ProposalData): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  buildProposal(doc, data);
  return doc.output('blob');
}

export function generateSignedProposalPdf(data: ProposalData, signature: SignatureData): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const { signatureY } = buildProposal(doc, data);

  // Go to last page and embed signature
  const pageCount = doc.getNumberOfPages();
  doc.setPage(pageCount);

  try {
    doc.addImage(
      signature.signatureDataUrl,
      'PNG',
      PAGE_MARGIN,
      signatureY - 5,
      180,
      50,
      undefined,
      'FAST',
    );
  } catch {
    doc.setFontSize(10);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(30, 50, 80);
    doc.text(`[Signed electronically by ${signature.signedByName}]`, PAGE_MARGIN, signatureY + 30);
  }

  // Signing date
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(40, 40, 40);
  doc.text(signature.signedAt, PAGE_MARGIN + 260, signatureY + 48);

  // Audit trail
  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 100, 100);
  const auditText = `Electronically signed by ${signature.signedByName} on ${signature.signedAt} | Application Ref: ${signature.applicationReference}`;
  doc.text(doc.splitTextToSize(auditText, CONTENT_WIDTH), PAGE_MARGIN, signatureY + 70);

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
