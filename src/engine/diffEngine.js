/**
 * Lightweight, local-first Myers O(ND) line diff engine + word/character-level diff engine.
 * Preserves original source text, indentation, trailing whitespace, and EOLs verbatim.
 */

export const DEFAULT_IGNORE_RULE_PRESETS = [
  {
    id: 'preset-iso-timestamp',
    label: 'ISO Timestamps',
    pattern: '\\d{4}-\\d{2}-\\d{2}(?:[T ]\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?(?:Z|[+-]\\d{2}:?\\d{2})?)?',
    isRegex: true,
    caseInsensitive: true,
    enabled: false,
    isPreset: true
  },
  {
    id: 'preset-uuid',
    label: 'UUIDs / GUIDs',
    pattern: '\\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\b',
    isRegex: true,
    caseInsensitive: true,
    enabled: false,
    isPreset: true
  },
  {
    id: 'preset-line-comments',
    label: 'Line Comments (--, //, #)',
    pattern: '(?:--|//|#).*$',
    isRegex: true,
    caseInsensitive: false,
    enabled: false,
    isPreset: true
  }
];

export const DEFAULT_DIFF_OPTIONS = {
  ignoreIndentation: false,
  ignoreTrailingWhitespace: false,
  ignoreBlankLines: false,
  ignoreCase: false,
  wordLevelDiff: true,
  precision: 'word', // 'line' | 'word' | 'char'
  customIgnoreRules: []
};

/**
 * Split source text into line descriptors preserving exact original text and line endings.
 * @param {string} text
 * @returns {{ lines: Array<{text: string, eol: string, lineNo: number}>, defaultEol: string, hasTrailingNewline: boolean }}
 */
export function splitLines(text) {
  if (!text || text.length === 0) {
    return { lines: [], defaultEol: '\n', hasTrailingNewline: false };
  }

  const lines = [];
  let crlfCount = 0;
  let lfCount = 0;
  let start = 0;
  let lineNo = 1;
  const len = text.length;

  for (let i = 0; i < len; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 13) {
      // '\r'
      if (i + 1 < len && text.charCodeAt(i + 1) === 10) {
        lines.push({ text: text.slice(start, i), eol: '\r\n', lineNo: lineNo++ });
        crlfCount++;
        i++;
        start = i + 1;
      } else {
        lines.push({ text: text.slice(start, i), eol: '\r', lineNo: lineNo++ });
        start = i + 1;
      }
    } else if (ch === 10) {
      // '\n'
      lines.push({ text: text.slice(start, i), eol: '\n', lineNo: lineNo++ });
      lfCount++;
      start = i + 1;
    }
  }

  let hasTrailingNewline = true;
  if (start < len) {
    lines.push({ text: text.slice(start), eol: '', lineNo: lineNo++ });
    hasTrailingNewline = false;
  }

  const defaultEol = crlfCount > lfCount ? '\r\n' : '\n';
  return { lines, defaultEol, hasTrailingNewline };
}

function compileIgnoreRules(rules) {
  if (!Array.isArray(rules) || rules.length === 0) return [];
  const compiled = [];
  for (const rule of rules) {
    if (!rule || !rule.enabled || !rule.pattern) continue;
    try {
      const flags = rule.caseInsensitive ? 'gi' : 'g';
      if (rule.isRegex) {
        compiled.push(new RegExp(rule.pattern, flags));
      } else {
        const escaped = rule.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        compiled.push(new RegExp(escaped, flags));
      }
    } catch {
      // Ignore invalid regex patterns safely
    }
  }
  return compiled;
}

/**
 * Compute comparison key for a line without modifying the original line text.
 */
export function normalizeForCompare(lineText, options, compiledRules = null) {
  let key = lineText;
  const rules = compiledRules || compileIgnoreRules(options.customIgnoreRules);
  if (rules.length > 0) {
    for (let i = 0; i < rules.length; i++) {
      key = key.replace(rules[i], '');
    }
  }
  if (options.ignoreIndentation) {
    key = key.replace(/^[ \t]+/, '');
  }
  if (options.ignoreTrailingWhitespace) {
    key = key.replace(/[ \t]+$/, '');
  }
  if (options.ignoreCase) {
    key = key.toLowerCase();
  }
  return key;
}

function isBlankLine(lineText) {
  return /^[ \t]*$/.test(lineText);
}

/**
 * Intern string keys into compact integer IDs for fast comparison.
 */
export function internLines(keysA, keysB) {
  const map = new Map();
  let nextId = 1;
  const arrA = new Int32Array(keysA.length);
  const arrB = new Int32Array(keysB.length);

  for (let i = 0; i < keysA.length; i++) {
    let id = map.get(keysA[i]);
    if (id === undefined) {
      id = nextId++;
      map.set(keysA[i], id);
    }
    arrA[i] = id;
  }

  for (let i = 0; i < keysB.length; i++) {
    let id = map.get(keysB[i]);
    if (id === undefined) {
      id = nextId++;
      map.set(keysB[i], id);
    }
    arrB[i] = id;
  }

  return { arrA, arrB };
}

/**
 * Core Myers O(ND) diff on integer slices arrA[aStart..aEnd), arrB[bStart..bEnd).
 * Returns list of edit ops: { type: 'equal' | 'delete' | 'insert', aIdx, bIdx }.
 */
export function myersDiffInt(arrA, aStart, aEnd, arrB, bStart, bEnd) {
  const N = aEnd - aStart;
  const M = bEnd - bStart;

  if (N === 0 && M === 0) return [];
  if (N === 0) {
    const ops = new Array(M);
    for (let j = 0; j < M; j++) ops[j] = { type: 'insert', aIdx: -1, bIdx: bStart + j };
    return ops;
  }
  if (M === 0) {
    const ops = new Array(N);
    for (let i = 0; i < N; i++) ops[i] = { type: 'delete', aIdx: aStart + i, bIdx: -1 };
    return ops;
  }

  // Trim common prefix and suffix
  let prefix = 0;
  while (prefix < N && prefix < M && arrA[aStart + prefix] === arrB[bStart + prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < N - prefix &&
    suffix < M - prefix &&
    arrA[aEnd - 1 - suffix] === arrB[bEnd - 1 - suffix]
  ) {
    suffix++;
  }

  const prefixOps = [];
  for (let i = 0; i < prefix; i++) {
    prefixOps.push({ type: 'equal', aIdx: aStart + i, bIdx: bStart + i });
  }

  const midAStart = aStart + prefix;
  const midAEnd = aEnd - suffix;
  const midBStart = bStart + prefix;
  const midBEnd = bEnd - suffix;
  const midN = midAEnd - midAStart;
  const midM = midBEnd - midBStart;

  let midOps = [];
  if (midN === 0 && midM > 0) {
    for (let j = 0; j < midM; j++) midOps.push({ type: 'insert', aIdx: -1, bIdx: midBStart + j });
  } else if (midM === 0 && midN > 0) {
    for (let i = 0; i < midN; i++) midOps.push({ type: 'delete', aIdx: midAStart + i, bIdx: -1 });
  } else if (midN > 0 && midM > 0) {
    const maxD = Math.min(midN + midM, 2500);
    midOps = runMyersCore(arrA, midAStart, midN, arrB, midBStart, midM, maxD);
    if (!midOps) {
      // Fallback for extremely large completely divergent files
      midOps = fallbackAnchorDiff(arrA, midAStart, midN, arrB, midBStart, midM);
    }
  }

  const suffixOps = [];
  for (let i = 0; i < suffix; i++) {
    suffixOps.push({
      type: 'equal',
      aIdx: midAEnd + i,
      bIdx: midBEnd + i
    });
  }

  return prefixOps.concat(midOps, suffixOps);
}

function runMyersCore(arrA, aOff, N, arrB, bOff, M, maxD) {
  const offset = maxD;
  const size = 2 * maxD + 1;
  let v = new Int32Array(size);
  v.fill(-1);
  v[offset + 1] = 0;

  const trace = [];
  let foundD = -1;

  for (let d = 0; d <= maxD; d++) {
    const snap = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k++) {
      snap[k + d] = v[offset + k];
    }
    trace.push(snap);

    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;

      while (x < N && y < M && arrA[aOff + x] === arrB[bOff + y]) {
        x++;
        y++;
      }

      v[offset + k] = x;

      if (x >= N && y >= M) {
        foundD = d;
        break;
      }
    }

    if (foundD !== -1) break;
  }

  if (foundD === -1) return null;

  const ops = [];
  let x = N;
  let y = M;

  for (let d = foundD; d > 0; d--) {
    const snap = trace[d];
    const k = x - y;
    const prevK =
      k === -d || (k !== d && snap[k - 1 + d] < snap[k + 1 + d]) ? k + 1 : k - 1;
    const prevX = snap[prevK + d];
    const prevY = prevX - prevK;

    while (x > prevX && y > prevY) {
      ops.push({ type: 'equal', aIdx: aOff + x - 1, bIdx: bOff + y - 1 });
      x--;
      y--;
    }

    if (x === prevX) {
      ops.push({ type: 'insert', aIdx: -1, bIdx: bOff + y - 1 });
      y--;
    } else {
      ops.push({ type: 'delete', aIdx: aOff + x - 1, bIdx: -1 });
      x--;
    }
  }

  while (x > 0 && y > 0) {
    ops.push({ type: 'equal', aIdx: aOff + x - 1, bIdx: bOff + y - 1 });
    x--;
    y--;
  }

  ops.reverse();
  return ops;
}

/**
 * Fallback linear-memory anchor diff when edit distance exceeds Myers budget.
 */
function fallbackAnchorDiff(arrA, aOff, N, arrB, bOff, M) {
  const bPositions = new Map();
  for (let j = 0; j < M; j++) {
    const val = arrB[bOff + j];
    const existing = bPositions.get(val);
    if (existing === undefined) {
      bPositions.set(val, j);
    } else {
      bPositions.set(val, -1);
    }
  }

  const aPositions = new Map();
  for (let i = 0; i < N; i++) {
    const val = arrA[aOff + i];
    const existing = aPositions.get(val);
    if (existing === undefined) {
      aPositions.set(val, i);
    } else {
      aPositions.set(val, -1);
    }
  }

  const anchors = [];
  for (let i = 0; i < N; i++) {
    const val = arrA[aOff + i];
    if (aPositions.get(val) === i) {
      const j = bPositions.get(val);
      if (j !== undefined && j >= 0) {
        anchors.push({ i, j });
      }
    }
  }

  const tails = [];
  const prevIdx = new Int32Array(anchors.length).fill(-1);
  for (let k = 0; k < anchors.length; k++) {
    const target = anchors[k].j;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (anchors[tails[mid]].j < target) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prevIdx[k] = tails[lo - 1];
    tails[lo] = k;
  }

  const lis = [];
  let cur = tails.length > 0 ? tails[tails.length - 1] : -1;
  while (cur !== -1) {
    lis.push(anchors[cur]);
    cur = prevIdx[cur];
  }
  lis.reverse();

  const ops = [];
  let prevA = 0;
  let prevB = 0;
  for (const anchor of lis) {
    for (let i = prevA; i < anchor.i; i++) {
      ops.push({ type: 'delete', aIdx: aOff + i, bIdx: -1 });
    }
    for (let j = prevB; j < anchor.j; j++) {
      ops.push({ type: 'insert', aIdx: -1, bIdx: bOff + j });
    }
    ops.push({ type: 'equal', aIdx: aOff + anchor.i, bIdx: bOff + anchor.j });
    prevA = anchor.i + 1;
    prevB = anchor.j + 1;
  }
  for (let i = prevA; i < N; i++) {
    ops.push({ type: 'delete', aIdx: aOff + i, bIdx: -1 });
  }
  for (let j = prevB; j < M; j++) {
    ops.push({ type: 'insert', aIdx: -1, bIdx: bOff + j });
  }
  return ops;
}

/**
 * Tokenize a single line for word-level diff highlighting.
 */
function tokenizeLine(lineText) {
  if (!lineText) return [];
  const matches = lineText.match(/[A-Za-z0-9_@$#]+|[ \t]+|[^A-Za-z0-9_@$# \t]/g);
  return matches || [];
}

function buildSegmentsFromTokenOps(tokensA, tokensB, ops) {
  const mainSegments = [];
  const prodSegments = [];

  const pushSeg = (list, text, changed) => {
    if (!text) return;
    if (list.length > 0 && list[list.length - 1].changed === changed) {
      list[list.length - 1].text += text;
    } else {
      list.push({ text, changed });
    }
  };

  for (const op of ops) {
    if (op.type === 'equal') {
      pushSeg(mainSegments, tokensA[op.aIdx], false);
      pushSeg(prodSegments, tokensB[op.bIdx], false);
    } else if (op.type === 'delete') {
      pushSeg(mainSegments, tokensA[op.aIdx], true);
    } else {
      pushSeg(prodSegments, tokensB[op.bIdx], true);
    }
  }

  return { mainSegments, prodSegments };
}

/**
 * Compute word-level diff segments for a modified line pair.
 * @param {string} mainText
 * @param {string} prodText
 * @returns {{ mainSegments: Array<{text: string, changed: boolean}>, prodSegments: Array<{text: string, changed: boolean}> }}
 */
export function computeWordDiff(mainText, prodText) {
  if (mainText === prodText) {
    return {
      mainSegments: mainText ? [{ text: mainText, changed: false }] : [],
      prodSegments: prodText ? [{ text: prodText, changed: false }] : []
    };
  }

  const tokensA = tokenizeLine(mainText);
  const tokensB = tokenizeLine(prodText);

  if (tokensA.length > 600 || tokensB.length > 600) {
    return {
      mainSegments: mainText ? [{ text: mainText, changed: true }] : [],
      prodSegments: prodText ? [{ text: prodText, changed: true }] : []
    };
  }

  const { arrA, arrB } = internLines(tokensA, tokensB);
  const ops = myersDiffInt(arrA, 0, arrA.length, arrB, 0, arrB.length);
  return buildSegmentsFromTokenOps(tokensA, tokensB, ops);
}

/**
 * Compute character-level diff segments for a modified line pair.
 * Caps very long lines (>2,000 chars) by falling back to word diff for performance.
 * @param {string} mainText
 * @param {string} prodText
 */
export function computeCharDiff(mainText, prodText) {
  if (mainText === prodText) {
    return {
      mainSegments: mainText ? [{ text: mainText, changed: false }] : [],
      prodSegments: prodText ? [{ text: prodText, changed: false }] : []
    };
  }

  if (mainText.length > 2000 || prodText.length > 2000) {
    return computeWordDiff(mainText, prodText);
  }

  const charsA = Array.from(mainText);
  const charsB = Array.from(prodText);
  const { arrA, arrB } = internLines(charsA, charsB);
  const ops = myersDiffInt(arrA, 0, arrA.length, arrB, 0, arrB.length);
  return buildSegmentsFromTokenOps(charsA, charsB, ops);
}

function resolvePrecision(userOptions, mergedOptions) {
  if (userOptions.precision) {
    if (userOptions.precision === 'line') return 'line';
    if (userOptions.precision === 'char') return 'char';
    return 'word';
  }
  return mergedOptions.wordLevelDiff === false ? 'line' : 'word';
}

/**
 * Compare Main and Production source code and produce structured diff blocks.
 * @param {string} mainSource
 * @param {string} prodSource
 * @param {Partial<typeof DEFAULT_DIFF_OPTIONS>} userOptions
 */
export function computeDiff(mainSource, prodSource, userOptions = {}) {
  const options = { ...DEFAULT_DIFF_OPTIONS, ...userOptions };
  const precision = resolvePrecision(userOptions, options);
  options.precision = precision;
  options.wordLevelDiff = precision !== 'line';

  const compiledRules = compileIgnoreRules(options.customIgnoreRules);

  const mainParsed = splitLines(mainSource || '');
  const prodParsed = splitLines(prodSource || '');
  const mainLines = mainParsed.lines;
  const prodLines = prodParsed.lines;
  const defaultEol = mainLines.length > 0 ? mainParsed.defaultEol : prodParsed.defaultEol;

  let rawOps;

  if (options.ignoreBlankLines) {
    const nonBlankMain = [];
    const nonBlankProd = [];
    for (let i = 0; i < mainLines.length; i++) {
      if (!isBlankLine(mainLines[i].text)) nonBlankMain.push(i);
    }
    for (let j = 0; j < prodLines.length; j++) {
      if (!isBlankLine(prodLines[j].text)) nonBlankProd.push(j);
    }

    const keysA = nonBlankMain.map((idx) =>
      normalizeForCompare(mainLines[idx].text, options, compiledRules)
    );
    const keysB = nonBlankProd.map((idx) =>
      normalizeForCompare(prodLines[idx].text, options, compiledRules)
    );
    const { arrA, arrB } = internLines(keysA, keysB);
    const filteredOps = myersDiffInt(arrA, 0, arrA.length, arrB, 0, arrB.length);

    rawOps = [];
    let nextMain = 0;
    let nextProd = 0;

    const flushBlankGaps = (targetMain, targetProd, insideChange) => {
      while (nextMain < targetMain && nextProd < targetProd) {
        rawOps.push({
          type: 'equal',
          aIdx: nextMain++,
          bIdx: nextProd++,
          ignoredBlank: true
        });
      }
      while (nextMain < targetMain) {
        rawOps.push({
          type: insideChange ? 'delete' : 'equal-blank-main',
          aIdx: nextMain++,
          bIdx: -1,
          ignoredBlank: true
        });
      }
      while (nextProd < targetProd) {
        rawOps.push({
          type: insideChange ? 'insert' : 'equal-blank-prod',
          aIdx: -1,
          bIdx: nextProd++,
          ignoredBlank: true
        });
      }
    };

    for (let k = 0; k < filteredOps.length; k++) {
      const op = filteredOps[k];
      if (op.type === 'equal') {
        const origA = nonBlankMain[op.aIdx];
        const origB = nonBlankProd[op.bIdx];
        flushBlankGaps(origA, origB, false);
        rawOps.push({ type: 'equal', aIdx: origA, bIdx: origB });
        nextMain = origA + 1;
        nextProd = origB + 1;
      } else if (op.type === 'delete') {
        const origA = nonBlankMain[op.aIdx];
        flushBlankGaps(origA, nextProd, true);
        rawOps.push({ type: 'delete', aIdx: origA, bIdx: -1 });
        nextMain = origA + 1;
      } else {
        const origB = nonBlankProd[op.bIdx];
        flushBlankGaps(nextMain, origB, true);
        rawOps.push({ type: 'insert', aIdx: -1, bIdx: origB });
        nextProd = origB + 1;
      }
    }
    flushBlankGaps(mainLines.length, prodLines.length, false);
  } else {
    const keysA = mainLines.map((l) => normalizeForCompare(l.text, options, compiledRules));
    const keysB = prodLines.map((l) => normalizeForCompare(l.text, options, compiledRules));
    const { arrA, arrB } = internLines(keysA, keysB);
    rawOps = myersDiffInt(arrA, 0, arrA.length, arrB, 0, arrB.length);
  }

  const blocks = [];
  let changeIndex = 0;
  let addedLines = 0;
  let deletedLines = 0;
  let modifiedBlocks = 0;
  let unchangedLines = 0;

  let i = 0;
  while (i < rawOps.length) {
    const isEq =
      rawOps[i].type === 'equal' ||
      rawOps[i].type === 'equal-blank-main' ||
      rawOps[i].type === 'equal-blank-prod';

    if (isEq) {
      const rows = [];
      const blockMainLines = [];
      const blockProdLines = [];
      while (
        i < rawOps.length &&
        (rawOps[i].type === 'equal' ||
          rawOps[i].type === 'equal-blank-main' ||
          rawOps[i].type === 'equal-blank-prod')
      ) {
        const op = rawOps[i];
        const mLine = op.aIdx >= 0 ? mainLines[op.aIdx] : null;
        const pLine = op.bIdx >= 0 ? prodLines[op.bIdx] : null;
        if (mLine) blockMainLines.push(mLine);
        if (pLine) blockProdLines.push(pLine);
        rows.push({
          type: 'unchanged',
          mainLine: mLine,
          prodLine: pLine,
          ignoredBlank: Boolean(op.ignoredBlank)
        });
        unchangedLines++;
        i++;
      }
      blocks.push({
        id: `unchanged-${blocks.length}`,
        kind: 'unchanged',
        rows,
        mainLines: blockMainLines,
        prodLines: blockProdLines
      });
    } else {
      const delLines = [];
      const insLines = [];
      while (i < rawOps.length && (rawOps[i].type === 'delete' || rawOps[i].type === 'insert')) {
        if (rawOps[i].type === 'delete') {
          delLines.push(mainLines[rawOps[i].aIdx]);
        } else {
          insLines.push(prodLines[rawOps[i].bIdx]);
        }
        i++;
      }

      const rows = [];
      const pairCount = Math.min(delLines.length, insLines.length);

      for (let p = 0; p < pairCount; p++) {
        const mLine = delLines[p];
        const pLine = insLines[p];
        let inlineDiff = null;
        if (precision === 'char') {
          inlineDiff = computeCharDiff(mLine.text, pLine.text);
        } else if (precision === 'word') {
          inlineDiff = computeWordDiff(mLine.text, pLine.text);
        }
        rows.push({
          type: 'modified',
          mainLine: mLine,
          prodLine: pLine,
          wordDiff: inlineDiff
        });
      }

      for (let d = pairCount; d < delLines.length; d++) {
        rows.push({
          type: 'deleted',
          mainLine: delLines[d],
          prodLine: null,
          wordDiff: null
        });
      }

      for (let ins = pairCount; ins < insLines.length; ins++) {
        rows.push({
          type: 'added',
          mainLine: null,
          prodLine: insLines[ins],
          wordDiff: null
        });
      }

      let changeType;
      if (delLines.length > 0 && insLines.length > 0) {
        changeType = 'modified';
        modifiedBlocks++;
      } else if (insLines.length > 0) {
        changeType = 'added';
      } else {
        changeType = 'deleted';
      }

      addedLines += insLines.length;
      deletedLines += delLines.length;

      const id = `change-${changeIndex}`;
      blocks.push({
        id,
        kind: 'change',
        changeIndex,
        changeType,
        isSingleLine: delLines.length <= 1 && insLines.length <= 1,
        rows,
        mainLines: delLines,
        prodLines: insLines
      });
      changeIndex++;
    }
  }

  const changeBlocks = blocks.filter((b) => b.kind === 'change');

  return {
    blocks,
    changeBlocks,
    defaultEol,
    options,
    stats: {
      addedLines,
      deletedLines,
      modifiedBlocks,
      unchangedLines,
      totalChanges: changeBlocks.length
    },
    isIdentical: changeBlocks.length === 0,
    isEmpty: mainLines.length === 0 && prodLines.length === 0
  };
}

/**
 * Generate a standard unified diff (.patch) string from a computeDiff result.
 */
export function generateUnifiedPatch(
  diffResult,
  mainLabel = 'a/main',
  prodLabel = 'b/production',
  contextLines = 3
) {
  if (!diffResult || diffResult.isIdentical) {
    return `--- ${mainLabel}\n+++ ${prodLabel}\n`;
  }

  // Flatten blocks into line-level operations with 1-based line numbers
  const ops = [];
  let lineA = 1;
  let lineB = 1;

  for (const block of diffResult.blocks) {
    if (block.kind === 'unchanged') {
      for (const row of block.rows) {
        if (row.mainLine && row.prodLine) {
          ops.push({ type: 'context', text: row.mainLine.text, aNo: lineA++, bNo: lineB++ });
        } else if (row.mainLine) {
          ops.push({ type: 'context', text: row.mainLine.text, aNo: lineA++, bNo: lineB });
        } else if (row.prodLine) {
          ops.push({ type: 'context', text: row.prodLine.text, aNo: lineA, bNo: lineB++ });
        }
      }
    } else {
      for (const mLine of block.mainLines) {
        ops.push({ type: 'del', text: mLine.text, aNo: lineA++, bNo: lineB });
      }
      for (const pLine of block.prodLines) {
        ops.push({ type: 'add', text: pLine.text, aNo: lineA, bNo: lineB++ });
      }
    }
  }

  // Group changed indices into hunks with surrounding context
  const changeIndices = [];
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].type !== 'context') changeIndices.push(i);
  }

  if (changeIndices.length === 0) {
    return `--- ${mainLabel}\n+++ ${prodLabel}\n`;
  }

  const hunks = [];
  let hStart = Math.max(0, changeIndices[0] - contextLines);
  let hEnd = Math.min(ops.length - 1, changeIndices[0] + contextLines);

  for (let k = 1; k < changeIndices.length; k++) {
    const idx = changeIndices[k];
    if (idx - contextLines <= hEnd + 1) {
      hEnd = Math.min(ops.length - 1, idx + contextLines);
    } else {
      hunks.push([hStart, hEnd]);
      hStart = Math.max(0, idx - contextLines);
      hEnd = Math.min(ops.length - 1, idx + contextLines);
    }
  }
  hunks.push([hStart, hEnd]);

  const out = [`--- ${mainLabel}`, `+++ ${prodLabel}`];

  for (const [start, end] of hunks) {
    const slice = ops.slice(start, end + 1);
    let countA = 0;
    let countB = 0;
    let firstA = null;
    let firstB = null;

    for (const op of slice) {
      if (op.type === 'context' || op.type === 'del') {
        if (firstA === null) firstA = op.aNo;
        countA++;
      }
      if (op.type === 'context' || op.type === 'add') {
        if (firstB === null) firstB = op.bNo;
        countB++;
      }
    }

    const startA = countA === 0 ? (slice[0]?.aNo ?? 1) - 1 : firstA;
    const startB = countB === 0 ? (slice[0]?.bNo ?? 1) - 1 : firstB;

    out.push(`@@ -${startA},${countA} +${startB},${countB} @@`);
    for (const op of slice) {
      if (op.type === 'context') out.push(` ${op.text}`);
      else if (op.type === 'del') out.push(`-${op.text}`);
      else out.push(`+${op.text}`);
    }
  }

  return out.join('\n') + '\n';
}


function arraysEqual(arrA, startA, endA, arrB, startB, endB) {
  const lenA = endA - startA;
  const lenB = endB - startB;
  if (lenA !== lenB) return false;
  for (let i = 0; i < lenA; i++) {
    if (arrA[startA + i] !== arrB[startB + i]) return false;
  }
  return true;
}

function buildChangeBlockFromSlices(delLines, insLines, changeIndex, precision, threeWayStatus = null) {
  const rows = [];
  const pairCount = Math.min(delLines.length, insLines.length);

  for (let p = 0; p < pairCount; p++) {
    const mLine = delLines[p];
    const pLine = insLines[p];
    let inlineDiff = null;
    if (precision === 'char') {
      inlineDiff = computeCharDiff(mLine.text, pLine.text);
    } else if (precision === 'word') {
      inlineDiff = computeWordDiff(mLine.text, pLine.text);
    }
    rows.push({
      type: 'modified',
      mainLine: mLine,
      prodLine: pLine,
      wordDiff: inlineDiff
    });
  }

  for (let d = pairCount; d < delLines.length; d++) {
    rows.push({
      type: 'deleted',
      mainLine: delLines[d],
      prodLine: null,
      wordDiff: null
    });
  }

  for (let ins = pairCount; ins < insLines.length; ins++) {
    rows.push({
      type: 'added',
      mainLine: null,
      prodLine: insLines[ins],
      wordDiff: null
    });
  }

  let changeType;
  if (delLines.length > 0 && insLines.length > 0) {
    changeType = 'modified';
  } else if (insLines.length > 0) {
    changeType = 'added';
  } else {
    changeType = 'deleted';
  }

  const block = {
    id: `change-${changeIndex}`,
    kind: 'change',
    changeIndex,
    changeType,
    isSingleLine: delLines.length <= 1 && insLines.length <= 1,
    rows,
    mainLines: delLines,
    prodLines: insLines
  };
  if (threeWayStatus) {
    block.threeWayStatus = threeWayStatus;
  }
  return block;
}

/**
 * 3-Way Diff comparing BASE (Common Ancestor), MAIN, and PRODUCTION.
 * Distinguishes auto-resolvable changes ('main-only', 'prod-only') from true 'conflict' blocks,
 * while preserving exact original lines and per-line EOLs.
 */
export function computeThreeWayDiff(baseSource, mainSource, prodSource, userOptions = {}) {
  const options = { ...DEFAULT_DIFF_OPTIONS, ...userOptions };
  const precision = resolvePrecision(userOptions, options);
  options.precision = precision;
  options.wordLevelDiff = precision !== 'line';

  const compiledRules = compileIgnoreRules(options.customIgnoreRules);

  const baseParsed = splitLines(baseSource || '');
  const mainParsed = splitLines(mainSource || '');
  const prodParsed = splitLines(prodSource || '');

  const baseLines = baseParsed.lines;
  const mainLines = mainParsed.lines;
  const prodLines = prodParsed.lines;
  const defaultEol =
    mainLines.length > 0
      ? mainParsed.defaultEol
      : prodLines.length > 0
        ? prodParsed.defaultEol
        : baseParsed.defaultEol;

  const keysBase = baseLines.map((l) => normalizeForCompare(l.text, options, compiledRules));
  const keysMain = mainLines.map((l) => normalizeForCompare(l.text, options, compiledRules));
  const keysProd = prodLines.map((l) => normalizeForCompare(l.text, options, compiledRules));

  // Align Base -> Main and Base -> Prod
  const bm = internLines(keysBase, keysMain);
  const opsBM = myersDiffInt(bm.arrA, 0, bm.arrA.length, bm.arrB, 0, bm.arrB.length);
  const baseToMain = new Map();
  for (const op of opsBM) {
    if (op.type === 'equal') baseToMain.set(op.aIdx, op.bIdx);
  }

  const bp = internLines(keysBase, keysProd);
  const opsBP = myersDiffInt(bp.arrA, 0, bp.arrA.length, bp.arrB, 0, bp.arrB.length);
  const baseToProd = new Map();
  for (const op of opsBP) {
    if (op.type === 'equal') baseToProd.set(op.aIdx, op.bIdx);
  }

  const anchors = [];
  for (let b = 0; b < baseLines.length; b++) {
    if (baseToMain.has(b) && baseToProd.has(b)) {
      anchors.push({ bIdx: b, mIdx: baseToMain.get(b), pIdx: baseToProd.get(b) });
    }
  }
  anchors.push({ bIdx: baseLines.length, mIdx: mainLines.length, pIdx: prodLines.length });

  const segments = [];
  let curB = 0;
  let curM = 0;
  let curP = 0;

  for (const anc of anchors) {
    const hasGap = curB < anc.bIdx || curM < anc.mIdx || curP < anc.pIdx;
    if (hasGap) {
      const mainEqProd = arraysEqual(keysMain, curM, anc.mIdx, keysProd, curP, anc.pIdx);
      if (mainEqProd) {
        for (let k = 0; k < anc.mIdx - curM; k++) {
          segments.push({ kind: 'equal', mainLine: mainLines[curM + k], prodLine: prodLines[curP + k] });
        }
      } else {
        const mainEqBase = arraysEqual(keysMain, curM, anc.mIdx, keysBase, curB, anc.bIdx);
        const prodEqBase = arraysEqual(keysProd, curP, anc.pIdx, keysBase, curB, anc.bIdx);
        const status = mainEqBase ? 'prod-only' : prodEqBase ? 'main-only' : 'conflict';

        const subMainKeys = keysMain.slice(curM, anc.mIdx);
        const subProdKeys = keysProd.slice(curP, anc.pIdx);
        const subInt = internLines(subMainKeys, subProdKeys);
        const subOps = myersDiffInt(subInt.arrA, 0, subInt.arrA.length, subInt.arrB, 0, subInt.arrB.length);

        let sIdx = 0;
        while (sIdx < subOps.length) {
          if (subOps[sIdx].type === 'equal') {
            segments.push({
              kind: 'equal',
              mainLine: mainLines[curM + subOps[sIdx].aIdx],
              prodLine: prodLines[curP + subOps[sIdx].bIdx]
            });
            sIdx++;
          } else {
            const delLines = [];
            const insLines = [];
            while (sIdx < subOps.length && subOps[sIdx].type !== 'equal') {
              if (subOps[sIdx].type === 'delete') delLines.push(mainLines[curM + subOps[sIdx].aIdx]);
              else insLines.push(prodLines[curP + subOps[sIdx].bIdx]);
              sIdx++;
            }
            segments.push({ kind: 'change', delLines, insLines, threeWayStatus: status });
          }
        }
      }
    }

    if (anc.bIdx < baseLines.length) {
      segments.push({ kind: 'equal', mainLine: mainLines[anc.mIdx], prodLine: prodLines[anc.pIdx] });
    }
    curB = anc.bIdx + 1;
    curM = anc.mIdx + 1;
    curP = anc.pIdx + 1;
  }

  // Group segments into blocks
  const blocks = [];
  let changeIndex = 0;
  let addedLines = 0;
  let deletedLines = 0;
  let modifiedBlocks = 0;
  let unchangedLines = 0;
  let conflictCount = 0;

  let i = 0;
  while (i < segments.length) {
    if (segments[i].kind === 'equal') {
      const rows = [];
      const blockMainLines = [];
      const blockProdLines = [];
      while (i < segments.length && segments[i].kind === 'equal') {
        const seg = segments[i];
        blockMainLines.push(seg.mainLine);
        blockProdLines.push(seg.prodLine);
        rows.push({
          type: 'unchanged',
          mainLine: seg.mainLine,
          prodLine: seg.prodLine,
          ignoredBlank: false
        });
        unchangedLines++;
        i++;
      }
      blocks.push({
        id: `unchanged-${blocks.length}`,
        kind: 'unchanged',
        rows,
        mainLines: blockMainLines,
        prodLines: blockProdLines
      });
    } else {
      const seg = segments[i];
      const block = buildChangeBlockFromSlices(
        seg.delLines,
        seg.insLines,
        changeIndex,
        precision,
        seg.threeWayStatus
      );
      if (block.changeType === 'modified') modifiedBlocks++;
      if (seg.threeWayStatus === 'conflict') conflictCount++;
      addedLines += seg.insLines.length;
      deletedLines += seg.delLines.length;
      blocks.push(block);
      changeIndex++;
      i++;
    }
  }

  const changeBlocks = blocks.filter((b) => b.kind === 'change');

  return {
    blocks,
    changeBlocks,
    defaultEol,
    options,
    isThreeWay: true,
    conflictCount,
    stats: {
      addedLines,
      deletedLines,
      modifiedBlocks,
      unchangedLines,
      totalChanges: changeBlocks.length
    },
    isIdentical: changeBlocks.length === 0,
    isEmpty: baseLines.length === 0 && mainLines.length === 0 && prodLines.length === 0
  };
}
