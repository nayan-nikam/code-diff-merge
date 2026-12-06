import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDiff, computeWordDiff } from '../src/engine/diffEngine.js';
import {
  createMergeState,
  setBlockDecision,
  setAllDecisions,
  resetAllDecisions,
  undoDecision,
  redoDecision,
  getMergeStats,
  assembleMergedCode
} from '../src/engine/mergeEngine.js';
import { highlightCode } from '../src/engine/syntaxHighlighter.js';

test('1. Identical Main and Production code', () => {
  const sql = `SELECT * FROM XORDDTL\nWHERE XOBCUSTCD = @CUSTOMER\n`;
  const diff = computeDiff(sql, sql);
  assert.equal(diff.isIdentical, true);
  assert.equal(diff.changeBlocks.length, 0);
  assert.equal(diff.stats.addedLines, 0);
  assert.equal(diff.stats.deletedLines, 0);
  assert.equal(diff.stats.modifiedBlocks, 0);
  assert.equal(diff.stats.unchangedLines, 2);

  const state = createMergeState(diff);
  assert.equal(assembleMergedCode(diff, state.decisions), sql);
});

test('2. One added line in Production', () => {
  const main = `SELECT * FROM XORDDTL\nWHERE XOBCUSTCD = @CUSTOMER\n`;
  const prod = `SELECT * FROM XORDDTL\nWHERE XOBCUSTCD = @CUSTOMER\nAND XOBSTATUS = 'A'\n`;
  const diff = computeDiff(main, prod);

  assert.equal(diff.changeBlocks.length, 1);
  assert.equal(diff.changeBlocks[0].changeType, 'added');
  assert.equal(diff.stats.addedLines, 1);
  assert.equal(diff.stats.deletedLines, 0);

  let state = createMergeState(diff);
  // Default is Main
  assert.equal(assembleMergedCode(diff, state.decisions), main);
  assert.equal(getMergeStats(state).unresolved, 1);

  // Take Production
  state = setBlockDecision(state, diff.changeBlocks[0].id, 'production');
  assert.equal(assembleMergedCode(diff, state.decisions), prod);
  assert.equal(getMergeStats(state).unresolved, 0);
});

test('3. One deleted line in Production', () => {
  const main = `LINE 1\nLINE 2 TO DELETE\nLINE 3\n`;
  const prod = `LINE 1\nLINE 3\n`;
  const diff = computeDiff(main, prod);

  assert.equal(diff.changeBlocks.length, 1);
  assert.equal(diff.changeBlocks[0].changeType, 'deleted');
  assert.equal(diff.stats.deletedLines, 1);
  assert.equal(diff.stats.addedLines, 0);

  let state = createMergeState(diff);
  assert.equal(assembleMergedCode(diff, state.decisions), main);

  state = setBlockDecision(state, diff.changeBlocks[0].id, 'production');
  assert.equal(assembleMergedCode(diff, state.decisions), prod);
});

test('4. One modified line with word-level diff', () => {
  const main = `SET @ERRORCODE = 0\n`;
  const prod = `SET @ERRORCODE = 1\n`;
  const diff = computeDiff(main, prod, { wordLevelDiff: true });

  assert.equal(diff.changeBlocks.length, 1);
  assert.equal(diff.changeBlocks[0].changeType, 'modified');
  assert.equal(diff.changeBlocks[0].isSingleLine, true);
  assert.equal(diff.stats.modifiedBlocks, 1);

  const wd = diff.changeBlocks[0].rows[0].wordDiff;
  assert.ok(wd);
  const changedMain = wd.mainSegments.filter((s) => s.changed).map((s) => s.text);
  const changedProd = wd.prodSegments.filter((s) => s.changed).map((s) => s.text);
  assert.deepEqual(changedMain, ['0']);
  assert.deepEqual(changedProd, ['1']);
});

test('5. Multiple modified blocks', () => {
  const main = `A\nB1\nC\nD1\nE\nF1\nG\n`;
  const prod = `A\nB2\nC\nD2\nE\nF2\nG\n`;
  const diff = computeDiff(main, prod);

  assert.equal(diff.changeBlocks.length, 3);
  assert.equal(diff.stats.modifiedBlocks, 3);
  assert.equal(diff.stats.unchangedLines, 4);
});

test('6. Taking one Production change while keeping other Main changes without interference', () => {
  const main = `HEADER\nMAIN_1\nMID_1\nMAIN_2\nMID_2\nMAIN_3\nFOOTER\n`;
  const prod = `HEADER\nPROD_1\nMID_1\nPROD_2\nMID_2\nPROD_3\nFOOTER\n`;
  const diff = computeDiff(main, prod);
  assert.equal(diff.changeBlocks.length, 3);

  let state = createMergeState(diff);
  state = setBlockDecision(state, diff.changeBlocks[1].id, 'production');

  const merged = assembleMergedCode(diff, state.decisions);
  assert.equal(merged, `HEADER\nMAIN_1\nMID_1\nPROD_2\nMID_2\nMAIN_3\nFOOTER\n`);
  assert.equal(state.decisions[diff.changeBlocks[0].id].choice, 'main');
  assert.equal(state.decisions[diff.changeBlocks[0].id].resolved, false);
  assert.equal(state.decisions[diff.changeBlocks[1].id].choice, 'production');
  assert.equal(state.decisions[diff.changeBlocks[1].id].resolved, true);
  assert.equal(state.decisions[diff.changeBlocks[2].id].choice, 'main');
  assert.equal(state.decisions[diff.changeBlocks[2].id].resolved, false);
});

test('7. Taking all Production changes', () => {
  const main = `A\nM1\nB\nM2\nC\n`;
  const prod = `A\nP1\nB\nP2\nP3\nC\n`;
  const diff = computeDiff(main, prod);

  let state = createMergeState(diff);
  state = setAllDecisions(state, 'production');

  assert.equal(assembleMergedCode(diff, state.decisions), prod);
  assert.equal(getMergeStats(state).unresolved, 0);
  assert.equal(getMergeStats(state).prodSelected, 2);
});

test('8. Taking all Main changes', () => {
  const main = `A\nM1\nB\nM2\nC\n`;
  const prod = `A\nP1\nB\nP2\nC\n`;
  const diff = computeDiff(main, prod);

  let state = createMergeState(diff);
  state = setAllDecisions(state, 'production');
  state = setAllDecisions(state, 'main');

  assert.equal(assembleMergedCode(diff, state.decisions), main);
  assert.equal(getMergeStats(state).unresolved, 0);
  assert.equal(getMergeStats(state).mainSelected, 2);
});

test('9. Undo and redo history', () => {
  const main = `L1\nM1\nL2\nM2\n`;
  const prod = `L1\nP1\nL2\nP2\n`;
  const diff = computeDiff(main, prod);

  let state = createMergeState(diff);
  assert.equal(getMergeStats(state).canUndo, false);
  assert.equal(getMergeStats(state).canRedo, false);

  state = setBlockDecision(state, diff.changeBlocks[0].id, 'production');
  assert.equal(assembleMergedCode(diff, state.decisions), `L1\nP1\nL2\nM2\n`);

  state = setBlockDecision(state, diff.changeBlocks[1].id, 'production');
  assert.equal(assembleMergedCode(diff, state.decisions), prod);

  // Undo second decision
  state = undoDecision(state);
  assert.equal(assembleMergedCode(diff, state.decisions), `L1\nP1\nL2\nM2\n`);
  assert.equal(getMergeStats(state).canRedo, true);

  // Undo first decision
  state = undoDecision(state);
  assert.equal(assembleMergedCode(diff, state.decisions), main);
  assert.equal(getMergeStats(state).canUndo, false);

  // Redo first decision
  state = redoDecision(state);
  assert.equal(assembleMergedCode(diff, state.decisions), `L1\nP1\nL2\nM2\n`);

  // Reset all decisions should also be undoable
  state = resetAllDecisions(state);
  assert.equal(assembleMergedCode(diff, state.decisions), main);
  assert.equal(getMergeStats(state).unresolved, 2);
  state = undoDecision(state);
  assert.equal(assembleMergedCode(diff, state.decisions), `L1\nP1\nL2\nM2\n`);
});

test('10. Ignoring indentation', () => {
  const main = `SELECT *\n  FROM XORDDTL\n`;
  const prod = `SELECT *\n      FROM XORDDTL\n`;

  const strictDiff = computeDiff(main, prod, { ignoreIndentation: false });
  assert.equal(strictDiff.changeBlocks.length, 1);

  const relaxedDiff = computeDiff(main, prod, { ignoreIndentation: true });
  assert.equal(relaxedDiff.isIdentical, true);
  assert.equal(relaxedDiff.changeBlocks.length, 0);
});

test('11. Ignoring trailing spaces', () => {
  const main = `SELECT * FROM XORDDTL   \nWHERE 1 = 1\n`;
  const prod = `SELECT * FROM XORDDTL\nWHERE 1 = 1\t\n`;

  const strictDiff = computeDiff(main, prod, { ignoreTrailingWhitespace: false });
  assert.equal(strictDiff.changeBlocks.length, 1);

  const relaxedDiff = computeDiff(main, prod, { ignoreTrailingWhitespace: true });
  assert.equal(relaxedDiff.isIdentical, true);
});

test('12. Ignoring blank lines', () => {
  const main = `BEGIN\n\nSELECT 1\nEND\n`;
  const prod = `BEGIN\nSELECT 1\n\n\nEND\n`;

  const strictDiff = computeDiff(main, prod, { ignoreBlankLines: false });
  assert.ok(strictDiff.changeBlocks.length > 0);

  const relaxedDiff = computeDiff(main, prod, { ignoreBlankLines: true });
  assert.equal(relaxedDiff.isIdentical, true);
  assert.equal(relaxedDiff.changeBlocks.length, 0);
});

test('13. Preserving source whitespace and string literals in merged output', () => {
  const main = `    SET @MSG = 'Order   Pending  '   \n    SET @CODE = 0\n`;
  const prod = `  SET @MSG = 'Order   Pending  '\n    SET @CODE = 1\n`;

  const diff = computeDiff(main, prod, {
    ignoreIndentation: true,
    ignoreTrailingWhitespace: true
  });

  // Only @CODE line should differ; @MSG line is matched despite indentation/trailing spaces
  assert.equal(diff.changeBlocks.length, 1);
  assert.equal(diff.changeBlocks[0].mainLines[0].text, `    SET @CODE = 0`);

  let state = createMergeState(diff);
  state = setBlockDecision(state, diff.changeBlocks[0].id, 'production');
  const merged = assembleMergedCode(diff, state.decisions);

  // Exact original indentation, trailing spaces, and internal string spaces are preserved!
  assert.equal(merged, `    SET @MSG = 'Order   Pending  '   \n    SET @CODE = 1\n`);
});

test('14. SQL stored procedure comparison and selective merge', () => {
  const main = [
    `CREATE PROCEDURE dbo.usp_GetCustomerOrders`,
    `    @CUSTOMER VARCHAR(20),`,
    `    @ERRORCODE INT OUTPUT`,
    `AS`,
    `BEGIN`,
    `    SET NOCOUNT ON;`,
    `    -- Fetch active orders`,
    `    SET @ERRORCODE = 0`,
    `    SELECT o.XOBORDNO, o.XOBDATE`,
    `    FROM XORDDTL o`,
    `    WHERE o.XOBCUSTCD = @CUSTOMER`,
    `    ORDER BY o.XOBDATE DESC;`,
    `END`
  ].join('\n');

  const prod = [
    `CREATE PROCEDURE dbo.usp_GetCustomerOrders`,
    `    @CUSTOMER VARCHAR(20),`,
    `    @ERRORCODE INT OUTPUT`,
    `AS`,
    `BEGIN`,
    `    SET NOCOUNT ON;`,
    `    -- Fetch active orders`,
    `    SET @ERRORCODE = 1`,
    `    SELECT o.XOBORDNO, o.XOBDATE, o.XOBTOTAL`,
    `    FROM XORDDTL o WITH (NOLOCK)`,
    `    WHERE o.XOBCUSTCD = @CUSTOMER`,
    `      AND o.XOBSTATUS = 'A'`,
    `    ORDER BY o.XOBDATE DESC;`,
    `END`
  ].join('\n');

  const diff = computeDiff(main, prod);
  assert.equal(diff.changeBlocks.length, 2);

  // Take only block 1 (status filter), keep block 0 (Main's @ERRORCODE/SELECT)
  let state = createMergeState(diff);
  state = setBlockDecision(state, diff.changeBlocks[1].id, 'production');
  const merged = assembleMergedCode(diff, state.decisions);

  assert.ok(merged.includes(`SET @ERRORCODE = 0`));
  assert.ok(merged.includes(`AND o.XOBSTATUS = 'A'`));
  assert.ok(!merged.includes(`WITH (NOLOCK)`));
});

test('15. Angular TypeScript comparison', () => {
  const main = `@Component({ selector: 'app-order' })\nexport class OrderComponent {\n  status = 'DRAFT';\n}\n`;
  const prod = `@Component({ selector: 'app-order', changeDetection: ChangeDetectionStrategy.OnPush })\nexport class OrderComponent {\n  status = 'ACTIVE';\n}\n`;

  const diff = computeDiff(main, prod);
  assert.equal(diff.changeBlocks.length, 2);

  let state = createMergeState(diff);
  state = setBlockDecision(state, diff.changeBlocks[0].id, 'production');
  const merged = assembleMergedCode(diff, state.decisions);
  assert.ok(merged.includes(`ChangeDetectionStrategy.OnPush`));
  assert.ok(merged.includes(`status = 'DRAFT';`));
});

test('16. HTML / Angular HTML template comparison', () => {
  const main = `<div class="order-card">\n  <span>{{ order.id }}</span>\n</div>\n`;
  const prod = `<div class="order-card">\n  <span>{{ order.id }}</span>\n  <button (click)="approve(order)" *ngIf="canApprove">Approve</button>\n</div>\n`;

  const diff = computeDiff(main, prod);
  assert.equal(diff.changeBlocks.length, 1);
  assert.equal(diff.changeBlocks[0].changeType, 'added');

  let state = createMergeState(diff);
  state = setBlockDecision(state, diff.changeBlocks[0].id, 'production');
  assert.equal(assembleMergedCode(diff, state.decisions), prod);
});

test('17. C# comparison', () => {
  const main = `public decimal CalculateTax(decimal amount)\n{\n    return amount * 0.18m;\n}\n`;
  const prod = `public decimal CalculateTax(decimal amount, bool isExempt)\n{\n    if (isExempt) return 0m;\n    return amount * 0.18m;\n}\n`;

  const diff = computeDiff(main, prod);
  assert.equal(diff.changeBlocks.length, 2);

  let state = createMergeState(diff);
  state = setAllDecisions(state, 'production');
  assert.equal(assembleMergedCode(diff, state.decisions), prod);
});

test('18. CRLF and LF line endings', () => {
  const main = `LINE 1\r\nLINE 2\r\nLINE 3\r\n`;
  const prod = `LINE 1\nLINE 2 MOD\nLINE 3\n`;

  const diff = computeDiff(main, prod);
  assert.equal(diff.changeBlocks.length, 1);
  assert.equal(diff.stats.unchangedLines, 2);

  let state = createMergeState(diff);
  // Default Main preserves CRLF
  assert.equal(assembleMergedCode(diff, state.decisions), main);

  // Taking Production keeps Main's unchanged CRLF lines and Production's modified line
  state = setBlockDecision(state, diff.changeBlocks[0].id, 'production');
  assert.equal(assembleMergedCode(diff, state.decisions), `LINE 1\r\nLINE 2 MOD\nLINE 3\r\n`);
});

test('19. Files without a trailing newline (including appending Production line)', () => {
  const main = `SELECT * FROM XORDDTL\nWHERE XOBCUSTCD = @CUSTOMER`;
  const prod = `SELECT * FROM XORDDTL\nWHERE XOBCUSTCD = @CUSTOMER\nAND XOBSTATUS = 'A'`;

  const diff = computeDiff(main, prod);
  assert.equal(diff.changeBlocks.length, 1);

  let state = createMergeState(diff);
  assert.equal(assembleMergedCode(diff, state.decisions), main);

  state = setBlockDecision(state, diff.changeBlocks[0].id, 'production');
  // Must cleanly insert newline between Main's last line and Production's added line!
  assert.equal(assembleMergedCode(diff, state.decisions), prod);
});

test('20. Empty inputs (both empty, only Main, only Production)', () => {
  // Both empty
  const bothEmpty = computeDiff('', '');
  assert.equal(bothEmpty.isEmpty, true);
  assert.equal(bothEmpty.isIdentical, true);
  assert.equal(assembleMergedCode(bothEmpty, createMergeState(bothEmpty).decisions), '');

  // Only Main
  const onlyMain = computeDiff('SELECT 1\nSELECT 2\n', '');
  assert.equal(onlyMain.changeBlocks.length, 1);
  assert.equal(onlyMain.changeBlocks[0].changeType, 'deleted');
  let s1 = createMergeState(onlyMain);
  assert.equal(assembleMergedCode(onlyMain, s1.decisions), 'SELECT 1\nSELECT 2\n');
  s1 = setBlockDecision(s1, onlyMain.changeBlocks[0].id, 'production');
  assert.equal(assembleMergedCode(onlyMain, s1.decisions), '');

  // Only Production
  const onlyProd = computeDiff('', 'SELECT 1\nSELECT 2\n');
  assert.equal(onlyProd.changeBlocks.length, 1);
  assert.equal(onlyProd.changeBlocks[0].changeType, 'added');
  let s2 = createMergeState(onlyProd);
  assert.equal(assembleMergedCode(onlyProd, s2.decisions), '');
  s2 = setBlockDecision(s2, onlyProd.changeBlocks[0].id, 'production');
  assert.equal(assembleMergedCode(onlyProd, s2.decisions), 'SELECT 1\nSELECT 2\n');
});

test('21. Unicode, special characters, multiple consecutive deletions/additions, and syntax highlighter fallback', () => {
  const main = `-- ₹ Currency check\nDECLARE @N NVARCHAR(50) = N'अहमदाबाद';\nDEL_A\nDEL_B\nDEL_C\nEND\n`;
  const prod = `-- ₹ Currency check\nDECLARE @N NVARCHAR(50) = N'અમદાવાદ';\nADD_X\nADD_Y\nEND\n`;

  const diff = computeDiff(main, prod);
  let state = createMergeState(diff);
  state = setAllDecisions(state, 'production');
  assert.equal(assembleMergedCode(diff, state.decisions), prod);

  // Syntax highlighter escapes HTML safely and falls back cleanly for unknown languages
  const safeHtml = highlightCode('<script>alert("x")</script>', 'unknown-lang');
  assert.equal(safeHtml, '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');

  const wd = computeWordDiff('SET @A = 10', 'SET @A = 20');
  assert.ok(wd.mainSegments.some((s) => s.changed && s.text === '10'));
  assert.ok(wd.prodSegments.some((s) => s.changed && s.text === '20'));
});


import { DEFAULT_IGNORE_RULE_PRESETS, computeCharDiff, generateUnifiedPatch } from '../src/engine/diffEngine.js';
import { detectLanguageFromFilename } from '../src/config/languages.js';
import { applyTextTransform } from '../src/engine/textTransforms.js';
import { buildHtmlDiffReport } from '../src/engine/reportExporter.js';

test('22. Character-level diff and >2000 char fallback to word diff', () => {
  const diff = computeDiff('const value = "abc";\n', 'const value = "axc";\n', {
    precision: 'char'
  });
  const segs = diff.changeBlocks[0].rows[0].wordDiff;
  assert.ok(segs.mainSegments.some((s) => s.changed && s.text === 'b'));
  assert.ok(segs.prodSegments.some((s) => s.changed && s.text === 'x'));

  const longA = 'a'.repeat(2100) + ' ALPHA';
  const longB = 'a'.repeat(2100) + ' BETA';
  const longSegs = computeCharDiff(longA, longB);
  assert.ok(longSegs.mainSegments.some((s) => s.changed && s.text === 'ALPHA'));
  assert.ok(longSegs.prodSegments.some((s) => s.changed && s.text === 'BETA'));
});

test('23. Ignore case and Custom Ignore Rules (ISO timestamps, UUIDs, comments)', () => {
  const main = 'SELECT * FROM Orders -- main note\n';
  const prod = 'select * from orders -- prod note\n';

  const caseDiff = computeDiff(main, prod, {
    ignoreCase: true,
    customIgnoreRules: [
      { ...DEFAULT_IGNORE_RULE_PRESETS[2], enabled: true }
    ]
  });
  assert.equal(caseDiff.isIdentical, true);

  const tsA = 'id=123e4567-e89b-12d3-a456-426614174000 ts=2026-01-01T10:00:00Z\n';
  const tsB = 'id=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee ts=2026-12-06T23:59:59Z\n';
  const rulesDiff = computeDiff(tsA, tsB, {
    customIgnoreRules: [
      { ...DEFAULT_IGNORE_RULE_PRESETS[0], enabled: true },
      { ...DEFAULT_IGNORE_RULE_PRESETS[1], enabled: true }
    ]
  });
  assert.equal(rulesDiff.isIdentical, true);
});

test('24. Language detection, expanded highlighters, text transforms, patch & HTML report exports', () => {
  assert.equal(detectLanguageFromFilename('app.py'), 'python');
  assert.equal(detectLanguageFromFilename('Service.java'), 'java');
  assert.equal(detectLanguageFromFilename('main.go'), 'go');
  assert.equal(detectLanguageFromFilename('config.yaml'), 'yaml');
  assert.equal(detectLanguageFromFilename('README.md'), 'markdown');
  assert.equal(detectLanguageFromFilename('deploy.sh'), 'shell');
  assert.equal(detectLanguageFromFilename('order.component.html'), 'angular-html');

  assert.ok(highlightCode('def foo():\n  return 1', 'python').includes('tok-keyword'));
  assert.ok(highlightCode('func main() {\n  return\n}', 'go').includes('tok-keyword'));

  assert.equal(applyTextTransform('  b  \n  a  \n  b  ', 'dedupe-lines'), '  b  \n  a  ');
  assert.equal(applyTextTransform('b\na', 'sort-asc'), 'a\nb');
  assert.equal(applyTextTransform('{"b":2,"a":1}', 'prettify', 'json'), '{\n  "b": 2,\n  "a": 1\n}\n');

  const diff = computeDiff('line1\nold\nline3\n', 'line1\nnew\nline3\n');
  const patch = generateUnifiedPatch(diff, 'a/test.txt', 'b/test.txt');
  assert.ok(patch.includes('--- a/test.txt'));
  assert.ok(patch.includes('+++ b/test.txt'));
  assert.ok(patch.includes('-old'));
  assert.ok(patch.includes('+new'));

  const html = buildHtmlDiffReport({ diffResult: diff, mergeState: createMergeState(diff), notesMap: { 'change-0': 'Verify change' } });
  assert.ok(html.includes('Verify change'));
  assert.ok(html.includes('Code Diff &amp; Merge Report'));
});


import zlib from 'node:zlib';
import { computeJsonDiff, prettifyJsonText } from '../src/engine/jsonDiffEngine.js';
import { parseDelimited, parseXlsxBuffer, computeTableDiff } from '../src/engine/csvDiffEngine.js';

function buildTestZip(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const { name, content, dataDescriptor = false } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.from(content, 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf);
    const flags = dataDescriptor ? 0x08 : 0x00;

    // Local File Header (with 0 sizes when dataDescriptor=true to test CD resilience!)
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(8, 8); // deflate
    lh.writeUInt32LE(dataDescriptor ? 0 : compBuf.length, 18);
    lh.writeUInt32LE(dataDescriptor ? 0 : rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);

    localChunks.push(lh, nameBuf, compBuf);

    // Central Directory Header (always holds real sizes)
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(flags, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(compBuf.length, 20);
    ch.writeUInt32LE(rawBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);

    centralChunks.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  const full = Buffer.concat([...localChunks, cdBuf, eocd]);
  return full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength);
}

test('25. JSON Structural Diff ignores key order and reports path deltas', () => {
  const a = JSON.stringify({ b: 2, a: 1, nested: { x: true, keep: 'ok' } });
  const b = JSON.stringify({ nested: { keep: 'ok', x: false, extra: 9 }, a: 1 });
  const res = computeJsonDiff(a, b);

  assert.equal(res.error, null);
  assert.equal(res.stats.added, 1);
  assert.equal(res.stats.removed, 1);
  assert.equal(res.stats.changed, 1);
  assert.equal(res.stats.unchanged, 2);
  assert.ok(prettifyJsonText('{"b":1,"a":2}').indexOf('"a"') < prettifyJsonText('{"b":1,"a":2}').indexOf('"b"'));
});

test('26. CSV/TSV parser and cell-by-cell table diff', () => {
  const mainRows = parseDelimited('ID,Name,Price\n1,"Widget, A",10.00\n2,Gadget,20.00\n');
  const prodRows = parseDelimited('ID,Name,Price\n1,"Widget, A",12.00\n2,Gadget,20.00\n3,Tool,30.00\n');

  const diff = computeTableDiff(mainRows, prodRows);
  assert.equal(diff.stats.modifiedRows, 1);
  assert.equal(diff.stats.unchangedRows, 2);
  assert.equal(diff.stats.addedRows, 1);
  assert.equal(diff.stats.changedCells, 1);
});

test('27. Pure-JS XLSX parser handles data descriptors, sharedStrings, inlineStr, multiple sheets, and rejects OLE2', async () => {
  const xlsxBuf = buildTestZip([
    {
      name: 'xl/workbook.xml',
      dataDescriptor: true,
      content: '<workbook><sheets><sheet name="Orders" r:id="rId1"/><sheet name="Taxes" r:id="rId2"/></sheets></workbook>'
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'
    },
    {
      name: 'xl/sharedStrings.xml',
      dataDescriptor: true,
      content: '<sst><si><t>Customer</t></si><si><t>ACME</t></si></sst>'
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      dataDescriptor: true,
      content: '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>420</v></c></row></sheetData></worksheet>'
    },
    {
      name: 'xl/worksheets/sheet2.xml',
      content: '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>GST</t></is></c></row></sheetData></worksheet>'
    }
  ]);

  const parsed = await parseXlsxBuffer(xlsxBuf);
  assert.equal(parsed.sheets.length, 2);
  assert.equal(parsed.sheets[0].name, 'Orders');
  assert.deepEqual(parsed.sheets[0].rows, [
    ['Customer', 'Amount'],
    ['ACME', '420']
  ]);
  assert.equal(parsed.sheets[1].name, 'Taxes');
  assert.deepEqual(parsed.sheets[1].rows, [['GST']]);

  // Encrypted / legacy OLE2 magic bytes rejected gracefully
  const ole2 = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer;
  await assert.rejects(() => parseXlsxBuffer(ole2), /not supported/);
});


import { computeThreeWayDiff } from '../src/engine/diffEngine.js';
import { analyzeChanges } from '../src/engine/changeAnalyzer.js';

test('28. 3-Way Diff auto-resolves non-conflicting hunks, detects true conflicts, and preserves EOLs on Take Both', () => {
  const base = 'LINE 1\r\nLINE 2\r\nLINE 3\r\nMID\r\nLINE 4';
  const main = 'LINE 1 MAIN\r\nLINE 2\r\nLINE 3\r\nMID\r\nLINE 4 MAIN';
  const prod = 'LINE 1\r\nLINE 2\r\nLINE 3 PROD\r\nMID\r\nLINE 4 PROD';

  const diff = computeThreeWayDiff(base, main, prod);
  assert.equal(diff.isThreeWay, true);
  assert.equal(diff.changeBlocks.length, 3);
  assert.equal(diff.changeBlocks[0].threeWayStatus, 'main-only');
  assert.equal(diff.changeBlocks[1].threeWayStatus, 'prod-only');
  assert.equal(diff.changeBlocks[2].threeWayStatus, 'conflict');
  assert.equal(diff.conflictCount, 1);

  let state = createMergeState(diff);
  assert.equal(state.decisions[diff.changeBlocks[0].id].choice, 'main');
  assert.equal(state.decisions[diff.changeBlocks[0].id].resolved, true);
  assert.equal(state.decisions[diff.changeBlocks[1].id].choice, 'production');
  assert.equal(state.decisions[diff.changeBlocks[1].id].resolved, true);
  assert.equal(state.decisions[diff.changeBlocks[2].id].resolved, false);

  // Take Both on conflict block where LINE 4 MAIN had no trailing newline
  state = setBlockDecision(state, diff.changeBlocks[2].id, 'both');
  const merged = assembleMergedCode(diff, state.decisions);
  assert.equal(
    merged,
    'LINE 1 MAIN\r\nLINE 2\r\nLINE 3 PROD\r\nMID\r\nLINE 4 MAIN\r\nLINE 4 PROD'
  );
});

test('29. Offline Change Analyzer detects SQL/code risk flags and symbol changes', () => {
  const main = 'CREATE PROCEDURE dbo.usp_Old AS\nSELECT 1;\n';
  const prod = [
    'CREATE PROCEDURE dbo.usp_New AS',
    'SELECT * FROM Orders WITH (NOLOCK);',
    'DROP TABLE dbo.LegacyAudit;',
    'console.log("debug");',
    'const api_key = "supersecretvalue123";'
  ].join('\n') + '\n';

  const diff = computeDiff(main, prod);
  const analysis = analyzeChanges(diff);

  assert.ok(analysis.addedSymbols.some((s) => s.name === 'dbo.usp_New'));
  assert.ok(analysis.removedSymbols.some((s) => s.name === 'dbo.usp_Old'));
  assert.ok(analysis.flags.some((f) => f.id === 'sql-nolock'));
  assert.ok(analysis.flags.some((f) => f.id === 'sql-destructive-ddl'));
  assert.ok(analysis.flags.some((f) => f.id === 'debug-console'));
  assert.ok(analysis.flags.some((f) => f.id === 'hardcoded-secret'));
});

import { detectFileSide, pairUploadedFiles } from '../src/engine/fileSideDetector.js';

test('30. Smart Upload file side detection and 2-file pairing (before/after, name + me, camelCase)', () => {
  assert.equal(detectFileSide('csp_insert(before).sql'), 'main');
  assert.equal(detectFileSide('csp_insert(After).sql'), 'production');
  assert.equal(detectFileSide('Before_csp_insert.sql'), 'main');
  assert.equal(detectFileSide('AFTER_csp_insert.sql'), 'production');
  assert.equal(detectFileSide('cspInsertBefore.sql'), 'main');
  assert.equal(detectFileSide('cspInsertAfter.sql'), 'production');
  assert.equal(detectFileSide('csp_insert(me).sql'), 'production');
  assert.equal(detectFileSide('csp_insert_me.sql'), 'production');
  assert.equal(detectFileSide('csp_insert_ME.sql'), 'production');
  assert.equal(detectFileSide('cspInsertMe.sql'), 'production');

  // Neutral / common filenames must not false-match
  assert.equal(detectFileSide('csp_insert.sql'), null);
  assert.equal(detectFileSide('readme.sql'), null);
  assert.equal(detectFileSide('schema.sql'), null);
  assert.equal(detectFileSide('theme.css'), null);
  assert.equal(detectFileSide('method.ts'), null);

  // Pairing regardless of selection order
  const p1 = pairUploadedFiles({ name: 'csp_insert(After).sql' }, { name: 'csp_insert(before).sql' });
  assert.equal(p1.main.name, 'csp_insert(before).sql');
  assert.equal(p1.production.name, 'csp_insert(After).sql');

  const p2 = pairUploadedFiles({ name: 'csp_insert(me).sql' }, { name: 'csp_insert.sql' });
  assert.equal(p2.main.name, 'csp_insert.sql');
  assert.equal(p2.production.name, 'csp_insert(me).sql');

  const p3 = pairUploadedFiles({ name: 'csp_insert.sql' }, { name: 'csp_insert_me.sql' });
  assert.equal(p3.main.name, 'csp_insert.sql');
  assert.equal(p3.production.name, 'csp_insert_me.sql');

  const p4 = pairUploadedFiles({ name: 'csp_insertme.sql' }, { name: 'csp_insert.sql' });
  assert.equal(p4.main.name, 'csp_insert.sql');
  assert.equal(p4.production.name, 'csp_insertme.sql');

  // Two arbitrary neutral files: first -> main, second -> production
  const p5 = pairUploadedFiles({ name: 'proc_v1.sql' }, { name: 'proc_v2.sql' });
  assert.equal(p5.main.name, 'proc_v1.sql');
  assert.equal(p5.production.name, 'proc_v2.sql');
});
