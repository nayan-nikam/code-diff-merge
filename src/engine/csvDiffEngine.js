/**
 * Client-side CSV / TSV / XLSX parser and cell-by-cell table diff engine.
 * Zero external dependencies: uses ZIP Central Directory parsing + browser DecompressionStream for .xlsx.
 */

import { internLines, myersDiffInt } from './diffEngine.js';

export function detectDelimiter(text) {
  const firstLine = (text || '').split(/\r?\n/)[0] || '';
  const counts = {
    '\t': (firstLine.match(/\t/g) || []).length,
    ',': (firstLine.match(/,/g) || []).length,
    ';': (firstLine.match(/;/g) || []).length
  };
  if (counts['\t'] > counts[','] && counts['\t'] >= counts[';']) return '\t';
  if (counts[';'] > counts[','] && counts[';'] > counts['\t']) return ';';
  return ',';
}

export function parseDelimited(text, delimiter = 'auto') {
  if (!text || !text.trim()) return [];
  const delim = delimiter === 'auto' ? detectDelimiter(text) : delimiter;
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function colRefToIndex(ref) {
  const letters = (ref || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function decodeXmlEntities(str) {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

function parseSharedStringsXml(xmlText) {
  const strings = [];
  if (!xmlText) return strings;
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRegex.exec(xmlText)) !== null) {
    const inner = m[1];
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tm;
    let combined = '';
    while ((tm = tRegex.exec(inner)) !== null) {
      combined += decodeXmlEntities(tm[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function parseWorksheetXml(xmlText, sharedStrings) {
  const rows = [];
  if (!xmlText) return rows;

  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  let fallbackRowIdx = 0;

  while ((rm = rowRegex.exec(xmlText)) !== null) {
    const rowTag = rm[0];
    const rMatch = rowTag.match(/\br="(\d+)"/);
    const rowIdx = rMatch ? Math.max(0, Number(rMatch[1]) - 1) : fallbackRowIdx;
    fallbackRowIdx = rowIdx + 1;

    while (rows.length <= rowIdx) rows.push([]);
    const rowArr = rows[rowIdx];

    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let fallbackColIdx = 0;

    while ((cm = cellRegex.exec(rm[1])) !== null) {
      const attrs = cm[1] || '';
      const body = cm[2] || '';
      const refMatch = attrs.match(/\br="([A-Za-z]+\d+)"/);
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const colIdx = refMatch ? colRefToIndex(refMatch[1]) : fallbackColIdx;
      fallbackColIdx = colIdx + 1;

      const cellType = typeMatch ? typeMatch[1] : '';
      let val = '';

      if (cellType === 'inlineStr') {
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRegex.exec(body)) !== null) {
          val += decodeXmlEntities(tm[1]);
        }
      } else {
        const vMatch = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        const raw = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        if (cellType === 's') {
          const idx = Number(raw);
          val = Number.isInteger(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : '';
        } else if (cellType === 'b') {
          val = raw === '1' ? 'TRUE' : 'FALSE';
        } else {
          val = raw;
        }
      }

      while (rowArr.length <= colIdx) rowArr.push('');
      rowArr[colIdx] = val;
    }
  }

  return rows;
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support DecompressionStream for .xlsx decompression.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const res = new Response(ds.readable);
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Pure-JS resilient ZIP extractor using Central Directory headers
 * (immune to ZIP data descriptor zero-sizes in local headers).
 */
async function unzipEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);

  if (bytes.length < 22) {
    throw new Error('File is too small to be a valid .xlsx archive.');
  }

  // Detect legacy binary .xls or encrypted OLE2 compound document
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new Error('Legacy binary .xls or password-protected encrypted files are not supported. Save as unencrypted .xlsx or .csv.');
  }

  // Locate End of Central Directory (0x06054b50) scanning backwards
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid .xlsx file (missing ZIP Central Directory).');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const files = new Map();

  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) {
      break;
    }
    const flags = view.getUint16(ptr + 8, true);
    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));

    ptr += 46 + nameLen + extraLen + commentLen;

    if ((flags & 0x01) !== 0) {
      throw new Error('Encrypted .xlsx archives are not supported.');
    }

    if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }
    const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const compSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    files.set(name, { method, compSlice });
  }

  if (files.has('EncryptedPackage') || files.has('EncryptionInfo')) {
    throw new Error('Password-protected / encrypted .xlsx files cannot be read locally.');
  }

  return {
    async readText(entryName) {
      const entry = files.get(entryName);
      if (!entry) return null;
      let raw;
      if (entry.method === 0) {
        raw = entry.compSlice;
      } else if (entry.method === 8) {
        raw = await inflateRaw(entry.compSlice);
      } else {
        throw new Error(`Unsupported ZIP compression method (${entry.method}) in .xlsx.`);
      }
      return decoder.decode(raw);
    },
    listNames() {
      return Array.from(files.keys());
    }
  };
}

export async function parseXlsxBuffer(arrayBuffer) {
  const archive = await unzipEntries(arrayBuffer);
  const sharedXml = await archive.readText('xl/sharedStrings.xml');
  const sharedStrings = parseSharedStringsXml(sharedXml);

  const workbookXml = await archive.readText('xl/workbook.xml');
  const relsXml = await archive.readText('xl/_rels/workbook.xml.rels');

  const relMap = new Map();
  if (relsXml) {
    const relRegex = /<Relationship\b([^>]+)\/>/g;
    let m;
    while ((m = relRegex.exec(relsXml)) !== null) {
      const id = m[1].match(/\bId="([^"]+)"/)?.[1];
      const target = m[1].match(/\bTarget="([^"]+)"/)?.[1];
      if (id && target) {
        const normalized = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
        relMap.set(id, normalized);
      }
    }
  }

  const sheetSpecs = [];
  if (workbookXml) {
    const sheetRegex = /<sheet\b([^>]+?)(?:\/>|>)/g;
    let m;
    while ((m = sheetRegex.exec(workbookXml)) !== null) {
      const name = decodeXmlEntities(m[1].match(/\bname="([^"]+)"/)?.[1] || `Sheet${sheetSpecs.length + 1}`);
      const rId = m[1].match(/\br:id="([^"]+)"/)?.[1];
      const target = rId ? relMap.get(rId) : null;
      if (target) {
        sheetSpecs.push({ name, path: target });
      }
    }
  }

  if (sheetSpecs.length === 0) {
    const fallbackSheets = archive
      .listNames()
      .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n))
      .sort();
    fallbackSheets.forEach((p, idx) => sheetSpecs.push({ name: `Sheet${idx + 1}`, path: p }));
  }

  if (sheetSpecs.length === 0) {
    throw new Error('No worksheets found inside .xlsx archive.');
  }

  const sheets = [];
  for (const spec of sheetSpecs) {
    const xml = await archive.readText(spec.path);
    if (xml) {
      sheets.push({
        name: spec.name,
        rows: parseWorksheetXml(xml, sharedStrings)
      });
    }
  }

  return { sheets };
}

function normalizeCell(val, options) {
  let out = val == null ? '' : String(val);
  if (options.ignoreWhitespace) out = out.trim().replace(/\s+/g, ' ');
  if (options.ignoreCase) out = out.toLowerCase();
  return out;
}

export function computeTableDiff(mainRows = [], prodRows = [], userOptions = {}) {
  const options = {
    ignoreWhitespace: Boolean(userOptions.ignoreWhitespace),
    ignoreCase: Boolean(userOptions.ignoreCase)
  };

  let maxCols = 0;
  for (const r of mainRows) if (r.length > maxCols) maxCols = r.length;
  for (const r of prodRows) if (r.length > maxCols) maxCols = r.length;

  const rowKey = (row) => {
    const cells = new Array(maxCols);
    for (let c = 0; c < maxCols; c++) {
      cells[c] = normalizeCell(row[c] ?? '', options);
    }
    return cells.join('\u0001');
  };

  const keysA = mainRows.map(rowKey);
  const keysB = prodRows.map(rowKey);
  const { arrA, arrB } = internLines(keysA, keysB);
  const ops = myersDiffInt(arrA, 0, arrA.length, arrB, 0, arrB.length);

  const alignedRows = [];
  let addedRows = 0;
  let deletedRows = 0;
  let modifiedRows = 0;
  let unchangedRows = 0;
  let changedCells = 0;

  let i = 0;
  while (i < ops.length) {
    if (ops[i].type === 'equal') {
      const mIdx = ops[i].aIdx;
      const pIdx = ops[i].bIdx;
      alignedRows.push({
        type: 'unchanged',
        mainRowNo: mIdx + 1,
        prodRowNo: pIdx + 1,
        cells: Array.from({ length: maxCols }, (_, c) => ({
          main: mainRows[mIdx]?.[c] ?? '',
          prod: prodRows[pIdx]?.[c] ?? '',
          changed: false
        }))
      });
      unchangedRows++;
      i++;
    } else {
      const dels = [];
      const ins = [];
      while (i < ops.length && ops[i].type !== 'equal') {
        if (ops[i].type === 'delete') dels.push(ops[i].aIdx);
        else ins.push(ops[i].bIdx);
        i++;
      }

      const pairs = Math.min(dels.length, ins.length);
      for (let p = 0; p < pairs; p++) {
        const mIdx = dels[p];
        const pIdx = ins[p];
        const cells = [];
        for (let c = 0; c < maxCols; c++) {
          const mv = mainRows[mIdx]?.[c] ?? '';
          const pv = prodRows[pIdx]?.[c] ?? '';
          const isDiff = normalizeCell(mv, options) !== normalizeCell(pv, options);
          if (isDiff) changedCells++;
          cells.push({ main: mv, prod: pv, changed: isDiff });
        }
        alignedRows.push({
          type: 'modified',
          mainRowNo: mIdx + 1,
          prodRowNo: pIdx + 1,
          cells
        });
        modifiedRows++;
      }

      for (let d = pairs; d < dels.length; d++) {
        const mIdx = dels[d];
        alignedRows.push({
          type: 'deleted',
          mainRowNo: mIdx + 1,
          prodRowNo: null,
          cells: Array.from({ length: maxCols }, (_, c) => ({
            main: mainRows[mIdx]?.[c] ?? '',
            prod: '',
            changed: true
          }))
        });
        deletedRows++;
      }

      for (let k = pairs; k < ins.length; k++) {
        const pIdx = ins[k];
        alignedRows.push({
          type: 'added',
          mainRowNo: null,
          prodRowNo: pIdx + 1,
          cells: Array.from({ length: maxCols }, (_, c) => ({
            main: '',
            prod: prodRows[pIdx]?.[c] ?? '',
            changed: true
          }))
        });
        addedRows++;
      }
    }
  }

  return {
    maxCols,
    rows: alignedRows,
    stats: {
      addedRows,
      deletedRows,
      modifiedRows,
      unchangedRows,
      changedCells
    }
  };
}
