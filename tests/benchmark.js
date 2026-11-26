import { performance } from 'node:perf_hooks';
import { computeDiff } from '../src/engine/diffEngine.js';
import { createMergeState, setBlockDecision, assembleMergedCode } from '../src/engine/mergeEngine.js';

function generateLargeSqlProcedure(lineCount) {
  const mainLines = ['CREATE PROCEDURE dbo.usp_LargeErpOrderSync', 'AS', 'BEGIN', '    SET NOCOUNT ON;'];
  const prodLines = ['CREATE PROCEDURE dbo.usp_LargeErpOrderSync', 'AS', 'BEGIN', '    SET NOCOUNT ON;'];

  for (let i = 1; i <= lineCount; i++) {
    const base = `    INSERT INTO #TMP_ORDERS (LINE_NO, CUST_CD, AMOUNT) VALUES (${i}, 'CUST_${i % 500}', ${(i * 1.25).toFixed(2)});`;
    mainLines.push(base);
    if (i % 500 === 0) {
      // Introduce realistic periodic modifications and additions
      prodLines.push(`    INSERT INTO #TMP_ORDERS (LINE_NO, CUST_CD, AMOUNT, STATUS) VALUES (${i}, 'CUST_${i % 500}', ${(i * 1.35).toFixed(2)}, 'A');`);
      prodLines.push(`    -- Production hotfix block ${i}`);
    } else if (i % 1250 === 0) {
      // Simulate deleted line in Production
      continue;
    } else {
      prodLines.push(base);
    }
  }

  mainLines.push('END');
  prodLines.push('END');
  return { main: mainLines.join('\n') + '\n', prod: prodLines.join('\n') + '\n' };
}

const { main, prod } = generateLargeSqlProcedure(10000);

const t0 = performance.now();
const diff = computeDiff(main, prod, { wordLevelDiff: true });
const tDiff = performance.now() - t0;

const t1 = performance.now();
let state = createMergeState(diff);
for (let i = 0; i < diff.changeBlocks.length; i += 2) {
  state = setBlockDecision(state, diff.changeBlocks[i].id, 'production');
}
const merged = assembleMergedCode(diff, state.decisions);
const tMerge = performance.now() - t1;

console.log(`Benchmark (10,000+ line SQL stored procedure):`);
console.log(`- Main lines: ${main.split('\n').length - 1}`);
console.log(`- Production lines: ${prod.split('\n').length - 1}`);
console.log(`- Change blocks detected: ${diff.changeBlocks.length}`);
console.log(`- Diff time: ${tDiff.toFixed(2)} ms`);
console.log(`- Merge + assemble time (${Math.ceil(diff.changeBlocks.length / 2)} decisions): ${tMerge.toFixed(2)} ms`);
console.log(`- Merged length: ${merged.length} chars`);
