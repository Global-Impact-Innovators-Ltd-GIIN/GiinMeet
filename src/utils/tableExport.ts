// Professional table downloads: PDF, Word (.docx) and Excel (.xlsx).
// PDF uses jsPDF (already a dependency). Word and Excel files are
// real Office Open XML packages generated here with a minimal
// stored-entry ZIP writer, so no heavy dependency is added and the
// files open natively in Microsoft Word and Excel.

export type TableExportFormat = 'pdf' | 'docx' | 'xlsx';

export interface TableExportData {
  title: string;
  subtitle: string;
  headers: string[];
  rows: (string | number)[][];
  filenameBase: string;
}

const escXml = (v: string | number): string =>
  String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// --- Minimal ZIP writer (stored entries, no compression) ---
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (data: Uint8Array): number => {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

const zipStore = (files: { name: string; content: string }[]): Blob => {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const data = enc.encode(f.content);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 filenames
    local.setUint16(8, 0, true); // stored
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[], {
    type: 'application/octet-stream',
  });
};

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// --- Excel (.xlsx) ---
const buildXlsx = (d: TableExportData): Blob => {
  const colName = (i: number) => {
    let s = '';
    let n = i + 1;
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  };
  const cell = (r: number, c: number, v: string | number, style: number) =>
    typeof v === 'number'
      ? `<c r="${colName(c)}${r}" s="${style}"><v>${v}</v></c>`
      : `<c r="${colName(c)}${r}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escXml(v)}</t></is></c>`;
  const allRows: (string | number)[][] = [[d.title], [d.subtitle], [], d.headers, ...d.rows];
  const sheetRows = allRows.map((row, ri) => {
    const style = ri === 0 ? 1 : ri === 3 ? 2 : 0;
    return `<row r="${ri + 1}">${row.map((v, ci) => cell(ri + 1, ci, v, style)).join('')}</row>`;
  }).join('');
  const widths = d.headers.map((h, i) => {
    const longest = Math.max(h.length, ...d.rows.map(r => String(r[i] ?? '').length), 10);
    return `<col min="${i + 1}" max="${i + 1}" width="${Math.min(48, longest + 3)}" customWidth="1"/>`;
  }).join('');
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${widths}</cols><sheetData>${sheetRows}</sheetData></worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="15"/><color rgb="FF00205B"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF00205B"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`;
  return zipStore([
    { name: '[Content_Types].xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Attendance" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/worksheets/sheet1.xml', content: sheet },
    { name: 'xl/styles.xml', content: styles },
  ]);
};

// --- Word (.docx) ---
const buildDocx = (d: TableExportData): Blob => {
  const run = (text: string, opts: { bold?: boolean; size?: number; color?: string } = {}) =>
    `<w:r><w:rPr>${opts.bold ? '<w:b/>' : ''}<w:sz w:val="${(opts.size || 11) * 2}"/>${opts.color ? `<w:color w:val="${opts.color}"/>` : ''}<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/></w:rPr><w:t xml:space="preserve">${escXml(text)}</w:t></w:r>`;
  const para = (text: string, opts: Parameters<typeof run>[1] = {}) => `<w:p>${run(text, opts)}</w:p>`;
  const tableCell = (v: string | number, header: boolean) =>
    `<w:tc><w:tcPr>${header ? '<w:shd w:fill="00205B"/>' : ''}<w:tcBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/></w:tcBorders></w:tcPr>${para(String(v), { bold: header, color: header ? 'FFFFFF' : '1E293B', size: 10.5 })}</w:tc>`;
  const table = `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tr>${d.headers.map(h => tableCell(h, true)).join('')}</w:tr>${d.rows.map(r => `<w:tr>${r.map(v => tableCell(v, false)).join('')}</w:tr>`).join('')}</w:tbl>`;
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${para('GiinMeet', { bold: true, size: 13, color: 'B8860B' })}${para(d.title, { bold: true, size: 18, color: '00205B' })}${para(d.subtitle, { size: 11, color: '475569' })}<w:p/>${table}<w:p/>${para('Generated by GiinMeet, Global Impact Innovators Ltd.', { size: 9, color: '64748B' })}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`;
  return zipStore([
    { name: '[Content_Types].xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>` },
    { name: '_rels/.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: 'word/document.xml', content: document },
  ]);
};

// --- PDF (jsPDF, branded header, paginated table) ---
const buildPdf = async (d: TableExportData): Promise<void> => {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 42;
  const usable = pageW - margin * 2;
  const colW = d.headers.map((h, i) => {
    const longest = Math.max(h.length, ...d.rows.map(r => String(r[i] ?? '').length));
    return Math.max(64, Math.min(190, longest * 5.6 + 14));
  });
  const scale = usable / colW.reduce((a, b) => a + b, 0);
  const widths = colW.map(w => w * scale);

  const header = () => {
    doc.setFillColor(0, 32, 91);
    doc.rect(0, 0, pageW, 64, 'F');
    doc.setFillColor(250, 189, 2);
    doc.rect(0, 64, pageW, 4, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.text('Giin', margin, 40);
    const giinW = doc.getTextWidth('Giin');
    doc.setTextColor(250, 189, 2);
    doc.text('Meet', margin + giinW, 40);
    doc.setTextColor(226, 232, 240);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('Global Impact Innovators Ltd', margin, 55);
  };
  const tableHead = (y: number) => {
    doc.setFillColor(0, 32, 91);
    doc.rect(margin, y, usable, 24, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    let x = margin;
    d.headers.forEach((h, i) => { doc.text(h, x + 7, y + 16); x += widths[i]; });
    return y + 24;
  };

  header();
  doc.setTextColor(0, 32, 91);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(d.title, margin, 98);
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(d.subtitle, margin, 116);

  let y = tableHead(132);
  doc.setFontSize(9.5);
  d.rows.forEach((row, ri) => {
    const wrapped = row.map((v, i) => doc.splitTextToSize(String(v), widths[i] - 14) as string[]);
    const rowH = Math.max(20, Math.max(...wrapped.map(w => w.length)) * 12 + 8);
    if (y + rowH > pageH - 48) {
      doc.addPage();
      header();
      y = tableHead(88);
      doc.setFontSize(9.5);
    }
    if (ri % 2 === 1) { doc.setFillColor(241, 245, 249); doc.rect(margin, y, usable, rowH, 'F'); }
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y + rowH, margin + usable, y + rowH);
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'normal');
    let x = margin;
    wrapped.forEach((lines, i) => { doc.text(lines, x + 7, y + 14); x += widths[i]; });
    y += rowH;
  });
  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8.5);
  doc.text('Generated by GiinMeet, Global Impact Innovators Ltd.', margin, pageH - 28);
  doc.save(`${d.filenameBase}.pdf`);
};

export const exportTable = async (format: TableExportFormat, data: TableExportData): Promise<void> => {
  if (format === 'pdf') { await buildPdf(data); return; }
  if (format === 'docx') {
    downloadBlob(new Blob([buildDocx(data)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `${data.filenameBase}.docx`);
    return;
  }
  downloadBlob(new Blob([buildXlsx(data)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${data.filenameBase}.xlsx`);
};

export interface AttendanceRow { name: string; joinedAt: number; leftAt: number | null }

export const attendanceExportData = (meetingTitle: string, filenameBase: string, rows: AttendanceRow[]): TableExportData => ({
  title: `Attendance, ${meetingTitle}`,
  subtitle: `${new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} · ${rows.length} ${rows.length === 1 ? 'person' : 'people'} attended`,
  headers: ['Name', 'Joined', 'Left', 'Minutes present'],
  rows: [...rows]
    .sort((a, b) => a.joinedAt - b.joinedAt)
    .map(r => [
      r.name,
      new Date(r.joinedAt).toLocaleString(),
      r.leftAt ? new Date(r.leftAt).toLocaleString() : 'Still in meeting',
      Math.max(0, Math.round(((r.leftAt || Date.now()) - r.joinedAt) / 60000)),
    ]),
  filenameBase,
});
