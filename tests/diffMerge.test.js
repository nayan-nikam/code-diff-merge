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
