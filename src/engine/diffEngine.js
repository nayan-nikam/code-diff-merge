/**
 * Lightweight, local-first Myers O(ND) line diff engine + word-level diff engine.
 * Preserves original source text, indentation, trailing whitespace, and EOLs verbatim.
 */

export const DEFAULT_DIFF_OPTIONS = {
  ignoreIndentation: false,
  ignoreTrailingWhitespace: false,
  ignoreBlankLines: false,
  wordLevelDiff: true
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

/**
 * Compute comparison key for a line without modifying the original line text.
 */
export function normalizeForCompare(lineText, options) {
  let key = lineText;
  if (options.ignoreIndentation) {
    key = key.replace(/^[ \t]+/, '');
  }
  if (options.ignoreTrailingWhitespace) {
    key = key.replace(/[ \t]+$/, '');
  }
  return key;
}

function isBlankLine(lineText) {
  return /^[ \t]*$/.test(lineText);
}

/**
 * Intern string keys into compact integer IDs for fast comparison.
 */
function internLines(keysA, keysB) {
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
function myersDiffInt(arrA, aStart, aEnd, arrB, bStart, bEnd) {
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
    // Save snapshot of v across [-d, d] (including d-1 parity diagonals)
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

  // Backtrack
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
      bPositions.set(val, -1); // non-unique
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

  // Collect unique matching pairs in increasing order of B (LIS via patience)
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

  // Longest increasing subsequence on j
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

  // Guard for minified/huge single lines
  if (tokensA.length > 600 || tokensB.length > 600) {
    return {
      mainSegments: mainText ? [{ text: mainText, changed: true }] : [],
      prodSegments: prodText ? [{ text: prodText, changed: true }] : []
    };
  }

  const { arrA, arrB } = internLines(tokensA, tokensB);
  const ops = myersDiffInt(arrA, 0, arrA.length, arrB, 0, arrB.length);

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
 * Compare Main and Production source code and produce structured diff blocks.
 * @param {string} mainSource
 * @param {string} prodSource
 * @param {Partial<typeof DEFAULT_DIFF_OPTIONS>} userOptions
 */
export function computeDiff(mainSource, prodSource, userOptions = {}) {
  const options = { ...DEFAULT_DIFF_OPTIONS, ...userOptions };
  const mainParsed = splitLines(mainSource || '');
  const prodParsed = splitLines(prodSource || '');
  const mainLines = mainParsed.lines;
  const prodLines = prodParsed.lines;
  const defaultEol = mainLines.length > 0 ? mainParsed.defaultEol : prodParsed.defaultEol;

  let rawOps;

  if (options.ignoreBlankLines) {
    // Filter out blank lines for diffing, keeping original indices
    const nonBlankMain = [];
    const nonBlankProd = [];
    for (let i = 0; i < mainLines.length; i++) {
      if (!isBlankLine(mainLines[i].text)) nonBlankMain.push(i);
    }
    for (let j = 0; j < prodLines.length; j++) {
      if (!isBlankLine(prodLines[j].text)) nonBlankProd.push(j);
    }

    const keysA = nonBlankMain.map((idx) => normalizeForCompare(mainLines[idx].text, options));
    const keysB = nonBlankProd.map((idx) => normalizeForCompare(prodLines[idx].text, options));
    const { arrA, arrB } = internLines(keysA, keysB);
    const filteredOps = myersDiffInt(arrA, 0, arrA.length, arrB, 0, arrB.length);

    // Re-interleave ignored blank lines into rawOps
    rawOps = [];
    let nextMain = 0;
    let nextProd = 0;

    const flushBlankGaps = (targetMain, targetProd, insideChange) => {
      while (nextMain < targetMain && nextProd < targetProd) {
        rawOps.push({
          type: insideChange ? 'equal' : 'equal',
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
    const keysA = mainLines.map((l) => normalizeForCompare(l.text, options));
    const keysB = prodLines.map((l) => normalizeForCompare(l.text, options));
    const { arrA, arrB } = internLines(keysA, keysB);
    rawOps = myersDiffInt(arrA, 0, arrA.length, arrB, 0, arrB.length);
  }

  // Group rawOps into unchanged and change blocks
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
        const wordDiff = options.wordLevelDiff
          ? computeWordDiff(mLine.text, pLine.text)
          : null;
        rows.push({
          type: 'modified',
          mainLine: mLine,
          prodLine: pLine,
          wordDiff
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

      // Count line-level additions & deletions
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
