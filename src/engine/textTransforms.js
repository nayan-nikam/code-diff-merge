/**
 * Pure client-side text transforms & code prettifiers.
 */

export function applyTextTransform(text, transformId, languageId = 'plaintext') {
  const src = text == null ? '' : String(text);
  if (!src && transformId !== 'prettify') return src;

  switch (transformId) {
    case 'trim-lines':
      return src
        .split(/\r?\n/)
        .map((line) => line.trim())
        .join('\n');

    case 'sort-asc':
      return src
        .split(/\r?\n/)
        .sort((a, b) => a.localeCompare(b))
        .join('\n');

    case 'dedupe-lines': {
      const seen = new Set();
      const out = [];
      for (const line of src.split(/\r?\n/)) {
        if (!seen.has(line)) {
          seen.add(line);
          out.push(line);
        }
      }
      return out.join('\n');
    }

    case 'remove-blank-lines':
      return src
        .split(/\r?\n/)
        .filter((line) => !/^[ \t]*$/.test(line))
        .join('\n');

    case 'lowercase':
      return src.toLowerCase();

    case 'prettify':
      return prettifyCode(src, languageId);

    default:
      return src;
  }
}

export function prettifyCode(text, languageId) {
  const trimmed = text.trim();
  if (!trimmed) return text;

  if (languageId === 'json' || (trimmed.startsWith('{') || trimmed.startsWith('['))) {
    try {
      const parsed = JSON.parse(trimmed);
      return JSON.stringify(parsed, null, 2) + '\n';
    } catch {
      if (languageId === 'json') {
        throw new Error('Invalid JSON — unable to prettify');
      }
    }
  }

  if (languageId === 'xml' || languageId === 'html' || languageId === 'angular-html' || trimmed.startsWith('<')) {
    return prettifyXml(trimmed);
  }

  if (languageId === 'sql') {
    return prettifySql(trimmed);
  }

  // Generic whitespace normalization fallback for other languages
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n');
}

function prettifyXml(xml) {
  const normalized = xml.replace(/>\s+</g, '><').trim();
  const tokens = normalized.replace(/(>)(<)(\/*)/g, '$1\n$2$3').split('\n');
  let indent = 0;
  const out = [];
  const voidTags = /^<(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)\b/i;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i].trim();
    if (!token) continue;

    const isClosing = /^<\/[^>]+>$/.test(token);
    const isSelfClosing = /\/>$/.test(token) || /^<\?/.test(token) || /^<!/.test(token) || voidTags.test(token);
    const isOpeningWithInlineClose = /^<[^/][^>]*>.*<\/[^>]+>$/.test(token);

    if (isClosing) {
      indent = Math.max(0, indent - 1);
    }

    out.push('  '.repeat(indent) + token);

    if (!isClosing && !isSelfClosing && !isOpeningWithInlineClose && /^<[^/!]/.test(token)) {
      indent++;
    }
  }

  return out.join('\n') + '\n';
}

function prettifySql(sql) {
  // Preserve string literals and comments while formatting major SQL clauses
  const placeholders = [];
  const masked = sql.replace(/(--[^\n]*|\/\*[\s\S]*?\*\/|N?'(?:''|[^'])*')/g, (m) => {
    const idx = placeholders.length;
    placeholders.push(m);
    return `__SQL_PH_${idx}__`;
  });

  const clauses = [
    'CREATE PROCEDURE',
    'CREATE OR ALTER PROCEDURE',
    'ALTER PROCEDURE',
    'SELECT',
    'FROM',
    'INNER JOIN',
    'LEFT JOIN',
    'RIGHT JOIN',
    'FULL OUTER JOIN',
    'CROSS JOIN',
    'WHERE',
    'GROUP BY',
    'HAVING',
    'ORDER BY',
    'UNION ALL',
    'UNION',
    'INSERT INTO',
    'VALUES',
    'UPDATE',
    'SET',
    'DELETE FROM',
    'BEGIN',
    'END'
  ];

  let formatted = masked.replace(/\s+/g, ' ').trim();
  for (const kw of clauses) {
    const re = new RegExp(`\\b${kw.replace(/ /g, '\\s+')}\\b`, 'gi');
    formatted = formatted.replace(re, (m) => `\n${m.toUpperCase()}`);
  }
  formatted = formatted
    .replace(/\b(AND|OR)\b/gi, (m) => `\n  ${m.toUpperCase()}`)
    .replace(/,\s*/g, ',\n  ')
    .replace(/;\s*/g, ';\n')
    .replace(/^\n+/, '')
    .replace(/\n{3,}/g, '\n\n');

  formatted = formatted.replace(/__SQL_PH_(\d+)__/g, (_, idx) => placeholders[Number(idx)]);
  return formatted.trim() + '\n';
}
