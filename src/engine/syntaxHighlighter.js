/**
 * Lightweight, XSS-safe regex syntax highlighter supporting all 18 configured languages.
 * Falls back cleanly to escaped plain text for unsupported languages or very large files.
 */

import { getLanguageById } from '../config/languages.js';

export function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'AS', 'ON',
  'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS', 'GROUP', 'BY',
  'ORDER', 'ASC', 'DESC', 'HAVING', 'UNION', 'ALL', 'DISTINCT', 'TOP', 'LIMIT',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'MERGE', 'USING',
  'CREATE', 'ALTER', 'DROP', 'PROC', 'PROCEDURE', 'FUNCTION', 'VIEW', 'TABLE',
  'INDEX', 'TRIGGER', 'BEGIN', 'END', 'IF', 'ELSE', 'WHILE', 'RETURN', 'RETURNS',
  'DECLARE', 'EXEC', 'EXECUTE', 'TRY', 'CATCH', 'THROW', 'RAISERROR', 'PRINT',
  'TRANSACTION', 'TRAN', 'COMMIT', 'ROLLBACK', 'NOCOUNT', 'CASE', 'WHEN', 'THEN',
  'EXISTS', 'BETWEEN', 'LIKE', 'CAST', 'CONVERT', 'COALESCE', 'ISNULL', 'OUTPUT',
  'INT', 'BIGINT', 'SMALLINT', 'TINYINT', 'BIT', 'DECIMAL', 'NUMERIC', 'FLOAT',
  'VARCHAR', 'NVARCHAR', 'CHAR', 'NCHAR', 'DATETIME', 'DATETIME2', 'DATE', 'TEXT',
  'PRIMARY', 'KEY', 'FOREIGN', 'CONSTRAINT', 'DEFAULT', 'IDENTITY', 'WITH', 'NOLOCK',
  'GO', 'USE', 'OFF'
]);

const TS_KEYWORDS = new Set([
  'import', 'export', 'from', 'default', 'class', 'interface', 'type', 'enum',
  'extends', 'implements', 'public', 'private', 'protected', 'readonly', 'static',
  'abstract', 'async', 'await', 'function', 'return', 'const', 'let', 'var',
  'if', 'else', 'for', 'of', 'in', 'while', 'do', 'switch', 'case', 'break',
  'continue', 'try', 'catch', 'finally', 'throw', 'new', 'this', 'super',
  'typeof', 'instanceof', 'void', 'null', 'undefined', 'true', 'false',
  'string', 'number', 'boolean', 'any', 'unknown', 'never', 'as', 'keyof', 'constructor'
]);

const CSHARP_KEYWORDS = new Set([
  'using', 'namespace', 'public', 'private', 'protected', 'internal', 'static',
  'readonly', 'const', 'class', 'struct', 'interface', 'enum', 'record', 'sealed',
  'abstract', 'virtual', 'override', 'async', 'await', 'void', 'return', 'new',
  'this', 'base', 'if', 'else', 'for', 'foreach', 'in', 'while', 'do', 'switch',
  'case', 'default', 'break', 'continue', 'try', 'catch', 'finally', 'throw',
  'var', 'int', 'long', 'short', 'byte', 'bool', 'string', 'decimal', 'double',
  'float', 'char', 'object', 'null', 'true', 'false', 'get', 'set', 'init', 'ref',
  'out', 'params', 'is', 'as', 'typeof', 'nameof', 'Task', 'List', 'IEnumerable'
]);

const PYTHON_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break',
  'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally',
  'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal',
  'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield',
  'match', 'case', 'self', 'cls', 'int', 'str', 'float', 'bool', 'list', 'dict', 'set', 'tuple'
]);

const JAVA_KEYWORDS = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char',
  'class', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum',
  'extends', 'final', 'finally', 'float', 'for', 'goto', 'if', 'implements',
  'import', 'instanceof', 'int', 'interface', 'long', 'native', 'new', 'package',
  'private', 'protected', 'public', 'record', 'return', 'sealed', 'short', 'static',
  'strictfp', 'super', 'switch', 'synchronized', 'this', 'throw', 'throws',
  'transient', 'try', 'var', 'void', 'volatile', 'while', 'true', 'false', 'null',
  'String', 'List', 'Map', 'Set', 'Optional', 'Override'
]);

const GO_KEYWORDS = new Set([
  'break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else',
  'fallthrough', 'for', 'func', 'go', 'goto', 'if', 'import', 'interface',
  'map', 'package', 'range', 'return', 'select', 'struct', 'switch', 'type',
  'var', 'true', 'false', 'nil', 'iota', 'string', 'int', 'int64', 'int32',
  'uint', 'uint64', 'float64', 'float32', 'bool', 'byte', 'rune', 'error', 'any',
  'make', 'len', 'cap', 'append', 'copy', 'delete', 'new', 'panic', 'recover'
]);

const SHELL_KEYWORDS = new Set([
  'if', 'then', 'else', 'elif', 'fi', 'case', 'esac', 'for', 'select', 'while',
  'until', 'do', 'done', 'in', 'function', 'time', 'coproc', 'local', 'export',
  'readonly', 'declare', 'typeset', 'unset', 'return', 'exit', 'break', 'continue',
  'echo', 'printf', 'read', 'cd', 'pwd', 'set', 'shift', 'trap', 'source',
  'true', 'false', 'sudo', 'grep', 'awk', 'sed', 'curl', 'git', 'docker', 'npm'
]);

function highlightSql(code) {
  const regex = /(--[^\n]*|\/\*[\s\S]*?\*\/|N?'(?:''|[^'])*'|@[A-Za-z_][A-Za-z0-9_]*|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = regex.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    const tok = m[0];
    const esc = escapeHtml(tok);
    if (tok.startsWith('--') || tok.startsWith('/*')) {
      out += `<span class="tok-comment">${esc}</span>`;
    } else if (tok.startsWith("'") || tok.startsWith("N'")) {
      out += `<span class="tok-string">${esc}</span>`;
    } else if (tok.startsWith('@')) {
      out += `<span class="tok-variable">${esc}</span>`;
    } else if (/^\d/.test(tok)) {
      out += `<span class="tok-number">${esc}</span>`;
    } else if (SQL_KEYWORDS.has(tok.toUpperCase())) {
      out += `<span class="tok-keyword">${esc}</span>`;
    } else {
      out += esc;
    }
    last = regex.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightCLike(code, keywords, allowDecorators = false) {
  const regex = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|@[A-Za-z_][A-Za-z0-9_]*|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = regex.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    const tok = m[0];
    const esc = escapeHtml(tok);
    if (tok.startsWith('//') || tok.startsWith('/*')) {
      out += `<span class="tok-comment">${esc}</span>`;
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      out += `<span class="tok-string">${esc}</span>`;
    } else if (allowDecorators && tok.startsWith('@')) {
      out += `<span class="tok-decorator">${esc}</span>`;
    } else if (/^\d/.test(tok)) {
      out += `<span class="tok-number">${esc}</span>`;
    } else if (keywords.has(tok)) {
      out += `<span class="tok-keyword">${esc}</span>`;
    } else {
      out += esc;
    }
    last = regex.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightPython(code) {
  const regex = /(#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|[furbFURB]?"(?:\\.|[^"\\])*"|[furbFURB]?'(?:\\.|[^'\\])*'|@[A-Za-z_][A-Za-z0-9_.]*|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = regex.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    const tok = m[0];
    const esc = escapeHtml(tok);
    if (tok.startsWith('#')) {
      out += `<span class="tok-comment">${esc}</span>`;
    } else if (tok.startsWith('@')) {
      out += `<span class="tok-decorator">${esc}</span>`;
    } else if (tok.startsWith('"') || tok.startsWith("'") || /^[furbFURB]["']/.test(tok)) {
      out += `<span class="tok-string">${esc}</span>`;
    } else if (/^\d/.test(tok)) {
      out += `<span class="tok-number">${esc}</span>`;
    } else if (PYTHON_KEYWORDS.has(tok)) {
      out += `<span class="tok-keyword">${esc}</span>`;
    } else {
      out += esc;
    }
    last = regex.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightYaml(code) {
  const regex = /(#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|^[ \t-]*[A-Za-z0-9_.-]+(?=\s*:)|\b(?:true|false|null|yes|no)\b|-?\b\d+(?:\.\d+)?\b)/gm;
  let out = '';
  let last = 0;
  let m;
  while ((m = regex.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    const tok = m[0];
    const esc = escapeHtml(tok);
    if (tok.startsWith('#')) {
      out += `<span class="tok-comment">${esc}</span>`;
    } else if (tok.startsWith('"') || tok.startsWith("'")) {
      out += `<span class="tok-string">${esc}</span>`;
    } else if (tok === 'true' || tok === 'false' || tok === 'null' || tok === 'yes' || tok === 'no') {
      out += `<span class="tok-keyword">${esc}</span>`;
    } else if (/^-?\d/.test(tok)) {
      out += `<span class="tok-number">${esc}</span>`;
    } else {
      out += `<span class="tok-attr">${esc}</span>`;
    }
    last = regex.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightMarkdown(code) {
  const regex = /(```[\s\S]*?```|`[^`\n]+`|^#{1,6}[ \t]+[^\n]*|\[[^\]]+\]\([^)]+\)|\*\*[^*\n]+\*\*|__[^_\n]+__|^[ \t]*[-*+][ \t]|^[ \t]*>\s?[^\n]*)/gm;
  let out = '';
  let last = 0;
  let m;
  while ((m = regex.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    const tok = m[0];
    const esc = escapeHtml(tok);
    if (tok.startsWith('```') || tok.startsWith('`')) {
      out += `<span class="tok-string">${esc}</span>`;
    } else if (tok.startsWith('#')) {
      out += `<span class="tok-keyword">${esc}</span>`;
    } else if (tok.startsWith('[')) {
      out += `<span class="tok-attr">${esc}</span>`;
    } else if (tok.startsWith('**') || tok.startsWith('__')) {
      out += `<span class="tok-decorator">${esc}</span>`;
    } else {
      out += `<span class="tok-comment">${esc}</span>`;
    }
    last = regex.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightShell(code) {
  const regex = /(#[^\n]*|"(?:\\.|[^"\\])*"|'[^']*'|\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|\$[0-9@*#?$!]|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_-]*\b)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = regex.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    const tok = m[0];
    const esc = escapeHtml(tok);
    if (tok.startsWith('#')) {
      out += `<span class="tok-comment">${esc}</span>`;
    } else if (tok.startsWith('"') || tok.startsWith("'")) {
      out += `<span class="tok-string">${esc}</span>`;
    } else if (tok.startsWith('$')) {
      out += `<span class="tok-variable">${esc}</span>`;
    } else if (/^\d/.test(tok)) {
      out += `<span class="tok-number">${esc}</span>`;
    } else if (SHELL_KEYWORDS.has(tok)) {
      out += `<span class="tok-keyword">${esc}</span>`;
    } else {
      out += esc;
    }
    last = regex.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightMarkup(code) {
  const regex = /(<!--[\s\S]*?-->|\{\{[\s\S]*?\}\}|<\/?[A-Za-z0-9:_-]+|\s+[[\]()*#A-Za-z0-9:_-]+(?==)|"(?:[^"]*)"|'(?:[^']*)'|\/?>)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = regex.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    const tok = m[0];
    const esc = escapeHtml(tok);
    if (tok.startsWith('<!--')) {
      out += `<span class="tok-comment">${esc}</span>`;
    } else if (tok.startsWith('{{')) {
      out += `<span class="tok-variable">${esc}</span>`;
    } else if (tok.startsWith('<') || tok === '>' || tok === '/>') {
      out += `<span class="tok-tag">${esc}</span>`;
    } else if (tok.startsWith('"') || tok.startsWith("'")) {
      out += `<span class="tok-string">${esc}</span>`;
    } else {
      out += `<span class="tok-attr">${esc}</span>`;
    }
    last = regex.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightCss(code) {
  const regex = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@[A-Za-z-]+|\$[A-Za-z0-9_-]+|#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|s|ms)?\b|[A-Za-z-]+(?=\s*:))/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = regex.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    const tok = m[0];
    const esc = escapeHtml(tok);
    if (tok.startsWith('/*') || tok.startsWith('//')) {
      out += `<span class="tok-comment">${esc}</span>`;
    } else if (tok.startsWith('"') || tok.startsWith("'")) {
      out += `<span class="tok-string">${esc}</span>`;
    } else if (tok.startsWith('@')) {
      out += `<span class="tok-keyword">${esc}</span>`;
    } else if (tok.startsWith('$')) {
      out += `<span class="tok-variable">${esc}</span>`;
    } else if (tok.startsWith('#') || /^\d/.test(tok)) {
      out += `<span class="tok-number">${esc}</span>`;
    } else {
      out += `<span class="tok-attr">${esc}</span>`;
    }
    last = regex.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

function highlightJson(code) {
  const regex = /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = regex.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    const tok = m[0];
    const esc = escapeHtml(tok);
    const nextChar = code.slice(regex.lastIndex).trimStart()[0];
    if (tok.startsWith('"') && nextChar === ':') {
      out += `<span class="tok-attr">${esc}</span>`;
    } else if (tok.startsWith('"')) {
      out += `<span class="tok-string">${esc}</span>`;
    } else if (tok === 'true' || tok === 'false' || tok === 'null') {
      out += `<span class="tok-keyword">${esc}</span>`;
    } else {
      out += `<span class="tok-number">${esc}</span>`;
    }
    last = regex.lastIndex;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

/**
 * Highlight source code according to the configured language ID.
 * Falls back safely to escaped plain text if unavailable or oversized.
 */
export function highlightCode(code, languageId) {
  if (!code) return '';
  // Guard for very large single-editor payloads (> 250KB) to maintain 60fps typing
  if (code.length > 250000) {
    return escapeHtml(code);
  }

  const lang = getLanguageById(languageId);
  try {
    switch (lang.highlighter) {
      case 'sql':
        return highlightSql(code);
      case 'ts':
        return highlightCLike(code, TS_KEYWORDS, true);
      case 'js':
        return highlightCLike(code, TS_KEYWORDS, false);
      case 'csharp':
        return highlightCLike(code, CSHARP_KEYWORDS, false);
      case 'java':
        return highlightCLike(code, JAVA_KEYWORDS, true);
      case 'go':
        return highlightCLike(code, GO_KEYWORDS, false);
      case 'python':
        return highlightPython(code);
      case 'yaml':
        return highlightYaml(code);
      case 'markdown':
        return highlightMarkdown(code);
      case 'shell':
        return highlightShell(code);
      case 'html':
      case 'xml':
        return highlightMarkup(code);
      case 'css':
        return highlightCss(code);
      case 'json':
        return highlightJson(code);
      default:
        return escapeHtml(code);
    }
  } catch {
    return escapeHtml(code);
  }
}
