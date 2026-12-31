import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { resolveResponsibleParty, resolveResponsiblePartyName } from './excelExportService';
import { STATUS_LABELS } from '../utils/constants';

const COMPANY_NAME = 'Velan Metrology';
const REPORT_TITLE = 'Velan Quality Hub';
const PAGE_WIDTH = 297;
const PAGE_HEIGHT = 210;
const MARGIN = 10;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2; // 277 mm

// Use ASCII "Rs." because jsPDF's built-in Helvetica (WinAnsi) renders the Unicode Rupee glyph (₹) as "¹"
function formatPdfCurrency(amount) {
  const num = Number(amount) || 0;
  return `Rs. ${Math.round(num).toLocaleString('en-IN')}`;
}

function formatDate(date) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(date) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true
  });
}

function buildFilterSummary(filters) {
  const parts = [];
  if (filters.search) parts.push(`Search: "${filters.search}"`);
  if (filters.month) parts.push(`Month: ${filters.month}`);
  if (filters.responsibleParty) parts.push(`Party: ${filters.responsibleParty}`);
  if (filters.component) parts.push(`Component: ${filters.component}`);
  if (filters.vendor) parts.push(`Vendor: ${filters.vendor}`);
  if (filters.operator) parts.push(`Operator: ${filters.operator}`);
  if (filters.errorType) parts.push(`Error Type: ${filters.errorType}`);
  if (filters.stage) parts.push(`Stage: ${filters.stage}`);
  if (filters.status) parts.push(`Status: ${filters.status}`);
  if (filters.startDate) parts.push(`From: ${formatDate(filters.startDate)}`);
  if (filters.endDate) parts.push(`To: ${formatDate(filters.endDate)}`);
  return parts.length ? parts.join(' | ') : 'None (All Records)';
}

function computeSummary(reports) {
  if (!Array.isArray(reports)) {
    return { total: 0, open: 0, closed: 0, pending: 0, vendorCases: 0, operatorCases: 0, otherCases: 0, totalCost: 0, avgCost: 0 };
  }
  const total = reports.length;
  const open = reports.filter(r => !['CLOSED', 'APPROVED', 'REJECTED'].includes(r?.status)).length;
  const closed = reports.filter(r => r?.status === 'CLOSED').length;
  const pending = reports.filter(r => ['PENDING_INSPECTION', 'PENDING_ACCOUNTS_REVIEW', 'PENDING_SM_REVIEW', 'PENDING_SENIOR_APPROVAL', 'PENDING_GM_APPROVAL'].includes(r?.status)).length;
  const vendorCases = reports.filter(r => r.inspectionDetail?.responsibleParty === 'VENDOR').length;
  const operatorCases = reports.filter(r => r.inspectionDetail?.responsibleParty === 'OPERATOR').length;
  const otherCases = total - vendorCases - operatorCases;
  const totalCost = reports.reduce((sum, r) => sum + (Number(r.inspectionDetail?.costEstimate) || 0), 0);
  const avgCost = total > 0 ? Math.round(totalCost / total) : 0;
  return { total, open, closed, pending, vendorCases, operatorCases, otherCases, totalCost, avgCost };
}

function addHeader(doc) {
  doc.setFontSize(15);
  doc.setTextColor(31, 78, 121);
  doc.setFont('helvetica', 'bold');
  doc.text(COMPANY_NAME, PAGE_WIDTH / 2, MARGIN + 5, { align: 'center' });
  doc.setFontSize(10);
  doc.setTextColor(100, 110, 125);
  doc.setFont('helvetica', 'normal');
  doc.text(REPORT_TITLE, PAGE_WIDTH / 2, MARGIN + 10.5, { align: 'center' });
  doc.setDrawColor(31, 78, 121);
  doc.setLineWidth(0.5);
  doc.line(MARGIN, MARGIN + 13.5, PAGE_WIDTH - MARGIN, MARGIN + 13.5);
}

function addFooter(doc, pageNum, totalPages) {
  const str = `Page ${pageNum} of ${totalPages}  |  ${COMPANY_NAME}  |  Velan Quality Hub - Version 1.0  |  Confidential`;
  doc.setFontSize(7);
  doc.setTextColor(135, 145, 155);
  doc.setFont('helvetica', 'normal');
  doc.text(str, PAGE_WIDTH / 2, PAGE_HEIGHT - 5.5, { align: 'center' });
}

function addWatermark(doc) {
  doc.saveGraphicsState();
  doc.setFontSize(58);
  doc.setTextColor(220, 224, 230);
  doc.setGState(doc.GState({ opacity: 0.14 }));
  doc.text('CONFIDENTIAL', PAGE_WIDTH / 2, PAGE_HEIGHT / 2 + 12, {
    align: 'center',
    angle: 35,
  });
  doc.restoreGraphicsState();
}

export function exportToPDF(reports, filters = {}, user = {}, { vendors = [], operators = [] } = {}) {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const safeReports = Array.isArray(reports) ? reports : [];
  const summary = computeSummary(safeReports);
  const now = new Date();

  const tableHeaders = [[
    'Report No',
    'SC / PO No',
    'Component',
    'Error Type',
    'Responsible\nParty',
    'Responsible\nParty Name',
    'Stage of Failure',
    'Flow',
    'Status',
    'Total Cost\n(INR)',
    'Date',
  ]];

  const tableData = safeReports.map(r => [
    r.reportNumber || '—',
    `${r.scNo || '—'} / ${r.poNo || '—'}`,
    r.componentName || '—',
    r.errorTypeName || r.inspectionDetail?.errorType || '—',
    resolveResponsibleParty(r.inspectionDetail?.responsibleParty),
    resolveResponsiblePartyName(r, vendors, operators),
    r.rejectionFailedStage || r.inspectionDetail?.rejectionFailedStage || r.stageOfFailure || '—',
    r.flowType || 'TYPE_1',
    STATUS_LABELS[r.status] || r.status || '—',
    formatPdfCurrency(r.inspectionDetail?.costEstimate || 0),
    r.createdAt ? formatDate(r.createdAt) : '—',
  ]);

  const onEachPage = function (data) {
    addHeader(doc);

    if (data.pageNumber === 1) {
      let yPos = MARGIN + 18.5;

      doc.setFontSize(7.5);
      doc.setTextColor(75, 85, 99);
      doc.setFont('helvetica', 'normal');
      doc.text(
        `Generated: ${formatDateTime(now)}   |   Generated By: ${user?.name || user?.username || 'N/A'}   |   Total Records: ${summary.total}`,
        MARGIN,
        yPos
      );
      yPos += 4.2;

      const filterText = doc.splitTextToSize(`Applied Filters: ${buildFilterSummary(filters)}`, CONTENT_WIDTH);
      doc.text(filterText, MARGIN, yPos);
      yPos += filterText.length * 3.8 + 1;

      doc.setDrawColor(210, 218, 226);
      doc.setLineWidth(0.3);
      doc.line(MARGIN, yPos, PAGE_WIDTH - MARGIN, yPos);
      yPos += 4.8;

      doc.setFontSize(8.5);
      doc.setTextColor(31, 78, 121);
      doc.setFont('helvetica', 'bold');
      doc.text('REPORT SUMMARY', MARGIN, yPos);
      yPos += 2.8;
      doc.setFont('helvetica', 'normal');

      const summaryItems = [
        { label: 'Total Records', value: summary.total },
        { label: 'Open Reports', value: summary.open },
        { label: 'Closed Reports', value: summary.closed },
        { label: 'Pending Review', value: summary.pending },
        { label: 'Vendor Cases', value: summary.vendorCases },
        { label: 'Operator / Others', value: `${summary.operatorCases} / ${summary.otherCases}` },
        { label: 'Total Cost', value: formatPdfCurrency(summary.totalCost) },
        { label: 'Average Cost', value: formatPdfCurrency(summary.avgCost) },
      ];

      const colGap = 4;
      const rowGap = 2.5;
      const boxW = (CONTENT_WIDTH - colGap * 3) / 4;
      const boxH = 11;

      summaryItems.forEach((item, idx) => {
        const col = idx % 4;
        const row = Math.floor(idx / 4);
        const x = MARGIN + col * (boxW + colGap);
        const y = yPos + row * (boxH + rowGap);

        doc.setFillColor(246, 249, 252);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.25);
        doc.roundedRect(x, y, boxW, boxH, 1.2, 1.2, 'FD');

        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        doc.setFont('helvetica', 'normal');
        doc.text(item.label.toUpperCase(), x + 3, y + 3.8);

        doc.setFontSize(9.5);
        doc.setTextColor(31, 78, 121);
        doc.setFont('helvetica', 'bold');
        doc.text(String(item.value), x + 3, y + 8.8);
      });

      const sectionLineY = yPos + 2 * boxH + rowGap + 3.2;
      doc.setDrawColor(210, 218, 226);
      doc.setLineWidth(0.3);
      doc.line(MARGIN, sectionLineY, PAGE_WIDTH - MARGIN, sectionLineY);

      doc.setFontSize(8.5);
      doc.setTextColor(31, 78, 121);
      doc.setFont('helvetica', 'bold');
      doc.text('DEFECT HISTORY DETAILS', MARGIN, sectionLineY + 5);
      doc.setFont('helvetica', 'normal');
    } else {
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'normal');
      doc.text(`${COMPANY_NAME} — ${REPORT_TITLE}  |  Defect History Details (continued)`, MARGIN, MARGIN + 18);
    }
  };

  addWatermark(doc);

  // Column widths sum to exactly CONTENT_WIDTH (277 mm)
  const tableStartY = MARGIN + 76;

  autoTable(doc, {
    startY: tableStartY,
    head: tableHeaders,
    body: tableData,
    theme: 'grid',
    styles: {
      fontSize: 6.5,
      cellPadding: { top: 1.8, right: 2, bottom: 1.8, left: 2 },
      lineColor: [215, 222, 230],
      lineWidth: 0.2,
      textColor: [45, 55, 72],
      font: 'helvetica',
      overflow: 'linebreak',
      minCellHeight: 6,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [31, 78, 121],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 6.6,
      halign: 'center',
      valign: 'middle',
      cellPadding: { top: 2.2, right: 1.5, bottom: 2.2, left: 1.5 },
    },
    alternateRowStyles: {
      fillColor: [244, 248, 252],
    },
    columnStyles: {
      0: { cellWidth: 33, halign: 'left', fontStyle: 'bold' },
      1: { cellWidth: 26, halign: 'left' },
      2: { cellWidth: 29, halign: 'left' },
      3: { cellWidth: 28, halign: 'left' },
      4: { cellWidth: 20, halign: 'center' },
      5: { cellWidth: 29, halign: 'left' },
      6: { cellWidth: 30, halign: 'left' },
      7: { cellWidth: 14, halign: 'center' },
      8: { cellWidth: 26, halign: 'center' },
      9: { cellWidth: 21, halign: 'right', cellPadding: { top: 1.8, right: 2.5, bottom: 1.8, left: 1.5 } },
      10: { cellWidth: 21, halign: 'center' },
    },
    margin: { top: MARGIN + 21, bottom: 11, left: MARGIN, right: MARGIN },
    tableWidth: CONTENT_WIDTH,
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    tableLineColor: [203, 213, 225],
    tableLineWidth: 0.25,
    didDrawPage: function (data) {
      onEachPage(data);
    },
  });

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    addFooter(doc, i, totalPages);
  }

  const fileName = `Defect_History_Report_${now.getFullYear()}_${String(now.getMonth() + 1).padStart(2, '0')}_${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}_${String(now.getMinutes()).padStart(2, '0')}.pdf`;

  doc.save(fileName);
}
