/**
 * Standalone printable HTML/PDF Diff Report exporter.
 * Zero external dependencies — produces a self-contained HTML file with print-ready CSS.
 */

import { escapeHtml } from './syntaxHighlighter.js';

export function buildHtmlDiffReport({
  diffResult,
  mergeState,
  notesMap = {},
  mainLabel = 'MAIN',
  prodLabel = 'PRODUCTION',
  languageLabel = 'Plain Text',
  analysis = null
}) {
  const generatedAt = new Date().toLocaleString();
  const stats = diffResult ? diffResult.stats : { addedLines: 0, deletedLines: 0, modifiedBlocks: 0, unchangedLines: 0, totalChanges: 0 };

  const blocksHtml = [];
  if (diffResult && diffResult.blocks) {
    for (const block of diffResult.blocks) {
      if (block.kind === 'unchanged') {
        const preview = block.rows.length > 6
          ? [...block.rows.slice(0, 2), null, ...block.rows.slice(-2)]
          : block.rows;
        const rowsHtml = preview
          .map((row) => {
            if (!row) {
              return `<tr class="fold"><td colspan="4">⋯ ${block.rows.length - 4} unchanged lines omitted ⋯</td></tr>`;
            }
            const lnA = row.mainLine ? row.mainLine.lineNo : '';
            const lnB = row.prodLine ? row.prodLine.lineNo : '';
            const txt = escapeHtml((row.mainLine || row.prodLine || { text: '' }).text);
            return `<tr class="unchanged"><td class="ln">${lnA}</td><td class="code">${txt}</td><td class="ln">${lnB}</td><td class="code">${txt}</td></tr>`;
          })
          .join('');
        blocksHtml.push(`<table class="diff-table">${rowsHtml}</table>`);
      } else {
        const decision = mergeState?.decisions?.[block.id] || { choice: 'main', resolved: false };
        const note = notesMap[block.id] ? String(notesMap[block.id]).trim() : '';
        const badgeText = decision.resolved
          ? decision.choice === 'both'
            ? 'Resolved: Both'
            : decision.choice === 'production'
              ? 'Resolved: Production'
              : 'Resolved: Main'
          : 'Unresolved (Default: Main)';

        const rowsHtml = block.rows
          .map((row) => {
            const lnA = row.mainLine ? row.mainLine.lineNo : '';
            const lnB = row.prodLine ? row.prodLine.lineNo : '';
            const txtA = row.mainLine ? escapeHtml(row.mainLine.text) : '';
            const txtB = row.prodLine ? escapeHtml(row.prodLine.text) : '';
            const clsA = row.type === 'deleted' ? 'del' : row.type === 'modified' ? 'mod-a' : 'empty';
            const clsB = row.type === 'added' ? 'add' : row.type === 'modified' ? 'mod-b' : 'empty';
            return `<tr><td class="ln ${clsA}">${lnA}</td><td class="code ${clsA}">${txtA}</td><td class="ln ${clsB}">${lnB}</td><td class="code ${clsB}">${txtB}</td></tr>`;
          })
          .join('');

        blocksHtml.push(`
          <div class="hunk">
            <div class="hunk-head">
              <span><strong>Change #${block.changeIndex + 1}</strong> · ${escapeHtml(block.changeType.toUpperCase())}</span>
              <span class="pill">${escapeHtml(badgeText)}</span>
            </div>
            ${note ? `<div class="hunk-note"><strong>Review Note:</strong> ${escapeHtml(note)}</div>` : ''}
            <table class="diff-table">${rowsHtml}</table>
          </div>
        `);
      }
    }
  }

  const analysisHtml = analysis
    ? `<section class="analysis">
        <h2>Change Analysis</h2>
        <p>${escapeHtml(analysis.summary)}</p>
        ${analysis.flags.length > 0
          ? `<ul>${analysis.flags.map((f) => `<li><strong>[${escapeHtml(f.severity.toUpperCase())}]</strong> ${escapeHtml(f.message)} (line ${f.lineNo})</li>`).join('')}</ul>`
          : '<p class="muted">No risk or hygiene flags detected.</p>'}
      </section>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Diff Report — ${escapeHtml(mainLabel)} vs ${escapeHtml(prodLabel)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1e293b; margin: 24px; font-size: 12px; }
  header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #cbd5e1; padding-bottom: 12px; margin-bottom: 16px; }
  h1 { margin: 0 0 4px; font-size: 18px; }
  .meta { color: #64748b; font-size: 11.5px; }
  .stats { display: flex; gap: 16px; margin-bottom: 16px; padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; }
  .stat strong { font-size: 14px; margin-left: 4px; }
  .analysis { margin-bottom: 16px; padding: 10px 12px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px; }
  .analysis h2 { margin: 0 0 6px; font-size: 13px; }
  .hunk { border: 1px solid #cbd5e1; border-radius: 6px; margin-bottom: 12px; overflow: hidden; page-break-inside: avoid; }
  .hunk-head { display: flex; justify-content: space-between; padding: 6px 10px; background: #f1f5f9; border-bottom: 1px solid #cbd5e1; }
  .hunk-note { padding: 6px 10px; background: #fef9c3; border-bottom: 1px solid #fde047; font-size: 11.5px; }
  .pill { padding: 1px 7px; border-radius: 4px; background: #e2e8f0; font-size: 11px; font-weight: 600; }
  .diff-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-family: Consolas, "Liberation Mono", monospace; font-size: 11px; }
  .diff-table td { padding: 2px 6px; vertical-align: top; white-space: pre-wrap; word-break: break-word; border-bottom: 1px solid #f1f5f9; }
  .diff-table td.ln { width: 40px; text-align: right; color: #64748b; background: #f8fafc; border-right: 1px solid #e2e8f0; user-select: none; }
  .diff-table td.code { width: calc(50% - 40px); border-right: 1px solid #e2e8f0; }
  .del, .mod-a { background: #fee2e2; color: #7f1d1d; }
  .add, .mod-b { background: #dcfce7; color: #14532d; }
  .empty { background: #f8fafc; }
  tr.fold td { text-align: center; color: #64748b; background: #f1f5f9; font-family: sans-serif; padding: 4px; }
  .print-btn { padding: 6px 12px; background: #2563eb; color: #fff; border: 0; border-radius: 4px; cursor: pointer; font-weight: 600; }
  @media print { .print-btn { display: none; } body { margin: 8mm; } }
</style>
</head>
<body>
  <header>
    <div>
      <h1>Code Diff &amp; Merge Report</h1>
      <div class="meta">${escapeHtml(mainLabel)} vs ${escapeHtml(prodLabel)} · Language: ${escapeHtml(languageLabel)} · Generated: ${escapeHtml(generatedAt)}</div>
    </div>
    <button class="print-btn" onclick="window.print()">Print / Save PDF</button>
  </header>
  <div class="stats">
    <div class="stat">Added: <strong>${stats.addedLines}</strong></div>
    <div class="stat">Deleted: <strong>${stats.deletedLines}</strong></div>
    <div class="stat">Modified blocks: <strong>${stats.modifiedBlocks}</strong></div>
    <div class="stat">Unchanged: <strong>${stats.unchangedLines}</strong></div>
    <div class="stat">Total change blocks: <strong>${stats.totalChanges}</strong></div>
  </div>
  ${analysisHtml}
  ${blocksHtml.join('\n') || '<p>No differences found.</p>'}
</body>
</html>`;
}
