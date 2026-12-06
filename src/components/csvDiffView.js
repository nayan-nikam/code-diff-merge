/**
 * Spreadsheet / CSV / TSV / XLSX Diff view component.
 */

import { parseDelimited, parseXlsxBuffer, computeTableDiff } from '../engine/csvDiffEngine.js';
import { escapeHtml } from '../engine/syntaxHighlighter.js';
import { detectFileSide, pairUploadedFiles } from '../engine/fileSideDetector.js';

export class CsvDiffView {
  constructor(container, { onToast }) {
    this.container = container;
    this.onToast = onToast || (() => {});
    this.mainWorkbook = null;
    this.prodWorkbook = null;
    this.lastResult = null;
    this._renderShell();
  }

  _renderShell() {
    this.container.innerHTML = `
      <div class="mode-panel">
        <div class="mode-toolbar">
          <div class="toolbar-group">
            <button type="button" id="csv-btn-sample" class="btn btn-secondary btn-sm">Load Sample</button>
            <button type="button" id="csv-btn-clear" class="btn btn-ghost btn-sm">Clear</button>
          </div>
          <div class="toolbar-group">
            <label class="check-option"><input type="checkbox" id="csv-opt-ws" /><span>Ignore whitespace</span></label>
            <label class="check-option"><input type="checkbox" id="csv-opt-case" /><span>Ignore case</span></label>
            <label class="check-option"><input type="checkbox" id="csv-opt-hide-unchanged" /><span>Hide unchanged rows</span></label>
          </div>
        </div>
        <div class="editor-grid">
          <article class="editor-panel">
            <div class="panel-header">
              <div class="panel-title-group">
                <span class="branch-badge branch-main">MAIN SHEET / CSV</span>
                <select id="csv-sheet-main" class="select-control select-sm hidden" aria-label="Main XLSX sheet"></select>
              </div>
              <div class="panel-controls">
                <input type="file" id="csv-file-main" accept=".csv,.tsv,.txt,.xlsx" multiple class="sr-only" />
                <button type="button" id="csv-upload-main" class="btn btn-ghost btn-sm">Upload CSV/XLSX</button>
              </div>
            </div>
            <textarea id="csv-input-main" class="plain-textarea" spellcheck="false" placeholder="Paste CSV/TSV here or upload .csv / .tsv / .xlsx…"></textarea>
          </article>
          <article class="editor-panel">
            <div class="panel-header">
              <div class="panel-title-group">
                <span class="branch-badge branch-prod">PRODUCTION SHEET / CSV</span>
                <select id="csv-sheet-prod" class="select-control select-sm hidden" aria-label="Production XLSX sheet"></select>
              </div>
              <div class="panel-controls">
                <input type="file" id="csv-file-prod" accept=".csv,.tsv,.txt,.xlsx" multiple class="sr-only" />
                <button type="button" id="csv-upload-prod" class="btn btn-ghost btn-sm">Upload CSV/XLSX</button>
              </div>
            </div>
            <textarea id="csv-input-prod" class="plain-textarea" spellcheck="false" placeholder="Paste CSV/TSV here or upload .csv / .tsv / .xlsx…"></textarea>
          </article>
        </div>
        <div class="source-compare-bar">
          <button type="button" id="csv-btn-compare" class="btn btn-primary btn-lg">Compare</button>
        </div>
        <div class="summary-bar">
          <div class="summary-item stat-added"><span class="stat-label">Added rows</span><strong id="csv-stat-added" class="stat-value">0</strong></div>
          <div class="summary-item stat-deleted"><span class="stat-label">Deleted rows</span><strong id="csv-stat-deleted" class="stat-value">0</strong></div>
          <div class="summary-item stat-modified"><span class="stat-label">Modified rows</span><strong id="csv-stat-modified" class="stat-value">0</strong></div>
          <div class="summary-item stat-unchanged"><span class="stat-label">Unchanged rows</span><strong id="csv-stat-unchanged" class="stat-value">0</strong></div>
          <div class="summary-item stat-unresolved"><span class="stat-label">Changed cells</span><strong id="csv-stat-cells" class="stat-value">0</strong></div>
        </div>
        <div id="csv-results" class="mode-results">
          <div class="diff-empty-state"><p class="diff-empty-title">Spreadsheet / CSV Diff</p><p class="diff-empty-sub">Paste CSV/TSV or upload .csv / .tsv / .xlsx files and click <strong>Compare Tables</strong>.</p></div>
        </div>
      </div>
    `;

    this.elMain = this.container.querySelector('#csv-input-main');
    this.elProd = this.container.querySelector('#csv-input-prod');
    this.elSheetMain = this.container.querySelector('#csv-sheet-main');
    this.elSheetProd = this.container.querySelector('#csv-sheet-prod');
    this.elWs = this.container.querySelector('#csv-opt-ws');
    this.elCase = this.container.querySelector('#csv-opt-case');
    this.elHideUnchanged = this.container.querySelector('#csv-opt-hide-unchanged');
    this.elResults = this.container.querySelector('#csv-results');

    this.container.querySelector('#csv-btn-compare').addEventListener('click', () => this.compare());
    this.container.querySelector('#csv-btn-sample').addEventListener('click', () => this.loadSample());
    this.container.querySelector('#csv-btn-clear').addEventListener('click', () => this.clear());

    this.elWs.addEventListener('change', () => this.compare());
    this.elCase.addEventListener('change', () => this.compare());
    this.elHideUnchanged.addEventListener('change', () => this._renderResults());

    this.elSheetMain.addEventListener('change', () => {
      this._loadSheetIntoTextarea('main');
      this.compare();
    });
    this.elSheetProd.addEventListener('change', () => {
      this._loadSheetIntoTextarea('prod');
      this.compare();
    });

    this._wireUpload('main', '#csv-upload-main', '#csv-file-main');
    this._wireUpload('prod', '#csv-upload-prod', '#csv-file-prod');
  }

  _wireUpload(side, btnSel, inputSel) {
    const input = this.container.querySelector(inputSel);
    this.container.querySelector(btnSel).addEventListener('click', () => input.click());
    input.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (files.length === 0) return;

      if (files.length >= 2) {
        const { main, production } = pairUploadedFiles(files[0], files[1]);
        await this._loadFileToSide('main', main, true);
        await this._loadFileToSide('prod', production, true);
        this.onToast(`Loaded ${main.name} → MAIN & ${production.name} → PRODUCTION`, 'success');
        this.compare();
        return;
      }

      const file = files[0];
      const detected = detectFileSide(file.name);
      const targetSide = detected === 'production' ? 'prod' : detected === 'main' ? 'main' : side;
      await this._loadFileToSide(targetSide, file, false);
      this.compare();
    });
  }

  async _loadFileToSide(side, file, silent) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
      try {
        const buf = await file.arrayBuffer();
        const wb = await parseXlsxBuffer(buf);
        if (side === 'main') {
          this.mainWorkbook = wb;
          this._populateSheetSelect(this.elSheetMain, wb.sheets);
          this._loadSheetIntoTextarea('main');
        } else {
          this.prodWorkbook = wb;
          this._populateSheetSelect(this.elSheetProd, wb.sheets);
          this._loadSheetIntoTextarea('prod');
        }
        if (!silent) {
          this.onToast(`Loaded ${file.name} (${wb.sheets.length} sheet${wb.sheets.length === 1 ? '' : 's'})`, 'success');
        }
      } catch (err) {
        this.onToast(err.message || 'Unable to parse spreadsheet file', 'error');
      }
    } else {
      const text = await file.text();
      if (side === 'main') {
        this.mainWorkbook = null;
        this.elSheetMain.classList.add('hidden');
        this.elMain.value = text;
      } else {
        this.prodWorkbook = null;
        this.elSheetProd.classList.add('hidden');
        this.elProd.value = text;
      }
    }
  }

  _populateSheetSelect(sel, sheets) {
    sel.innerHTML = '';
    sheets.forEach((s, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = s.name;
      sel.appendChild(opt);
    });
    sel.classList.toggle('hidden', sheets.length <= 1);
  }

  _rowsToCsv(rows) {
    return rows
      .map((r) =>
        r
          .map((cell) => {
            const s = cell == null ? '' : String(cell);
            return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(',')
      )
      .join('\n');
  }

  _loadSheetIntoTextarea(side) {
    const wb = side === 'main' ? this.mainWorkbook : this.prodWorkbook;
    const sel = side === 'main' ? this.elSheetMain : this.elSheetProd;
    const ta = side === 'main' ? this.elMain : this.elProd;
    if (!wb) return;
    const idx = Number(sel.value) || 0;
    const sheet = wb.sheets[idx] || wb.sheets[0];
    if (sheet) {
      ta.value = this._rowsToCsv(sheet.rows);
    }
  }

  loadSample() {
    this.mainWorkbook = null;
    this.prodWorkbook = null;
    this.elSheetMain.classList.add('hidden');
    this.elSheetProd.classList.add('hidden');
    this.elMain.value = [
      'SKU,Product,Rate,TaxPct,Active',
      '1001,ERP Base License,499.00,18,TRUE',
      '1002,Payroll Addon,149.00,18,TRUE',
      '1003,Legacy Connector,99.00,12,FALSE'
    ].join('\n');
    this.elProd.value = [
      'SKU,Product,Rate,TaxPct,Active',
      '1001,ERP Base License,549.00,18,TRUE',
      '1002,Payroll Addon,149.00,18,TRUE',
      '1004,GST E-Invoice Pack,199.00,18,TRUE'
    ].join('\n');
    this.compare();
  }

  clear() {
    this.elMain.value = '';
    this.elProd.value = '';
    this.mainWorkbook = null;
    this.prodWorkbook = null;
    this.elSheetMain.classList.add('hidden');
    this.elSheetProd.classList.add('hidden');
    this.lastResult = null;
    this._renderResults();
  }

  swap() {
    const tmpVal = this.elMain.value;
    this.elMain.value = this.elProd.value;
    this.elProd.value = tmpVal;
    const tmpWb = this.mainWorkbook;
    this.mainWorkbook = this.prodWorkbook;
    this.prodWorkbook = tmpWb;
    if (this.lastResult) this.compare();
    this.onToast('Swapped Main and Production sheets');
  }

  compare() {
    if (!this.elMain.value.trim() && !this.elProd.value.trim()) {
      this.onToast('Paste CSV/TSV or upload files first', 'error');
      return;
    }
    const mainRows = parseDelimited(this.elMain.value);
    const prodRows = parseDelimited(this.elProd.value);
    this.lastResult = computeTableDiff(mainRows, prodRows, {
      ignoreWhitespace: this.elWs.checked,
      ignoreCase: this.elCase.checked
    });
    this._renderResults();
  }

  _renderResults() {
    if (!this.lastResult) {
      this.container.querySelector('#csv-stat-added').textContent = '0';
      this.container.querySelector('#csv-stat-deleted').textContent = '0';
      this.container.querySelector('#csv-stat-modified').textContent = '0';
      this.container.querySelector('#csv-stat-unchanged').textContent = '0';
      this.container.querySelector('#csv-stat-cells').textContent = '0';
      this.elResults.innerHTML = `<div class="diff-empty-state"><p class="diff-empty-title">Spreadsheet / CSV Diff</p><p class="diff-empty-sub">Paste CSV/TSV or upload .csv / .tsv / .xlsx files and click <strong>Compare Tables</strong>.</p></div>`;
      return;
    }

    const { stats, maxCols, rows } = this.lastResult;
    this.container.querySelector('#csv-stat-added').textContent = String(stats.addedRows);
    this.container.querySelector('#csv-stat-deleted').textContent = String(stats.deletedRows);
    this.container.querySelector('#csv-stat-modified').textContent = String(stats.modifiedRows);
    this.container.querySelector('#csv-stat-unchanged').textContent = String(stats.unchangedRows);
    this.container.querySelector('#csv-stat-cells').textContent = String(stats.changedCells);

    const hideUnchanged = this.elHideUnchanged.checked;
    const visibleRows = hideUnchanged ? rows.filter((r) => r.type !== 'unchanged') : rows;

    if (visibleRows.length === 0) {
      this.elResults.innerHTML = `<div class="diff-empty-state diff-identical-state"><p class="diff-empty-title">No row differences</p><p class="diff-empty-sub">Both tables match under the current options.</p></div>`;
      return;
    }

    const colHeaders = Array.from({ length: maxCols }, (_, i) => `<th>Col ${i + 1}</th>`).join('');
    const bodyHtml = visibleRows
      .map((r) => {
        const rowBadge = `<span class="diff-type-badge badge-${r.type === 'added' ? 'added' : r.type === 'deleted' ? 'deleted' : r.type === 'modified' ? 'modified' : 'unchanged'}">${r.type}</span>`;
        const cellsHtml = r.cells
          .map((c) => {
            if (r.type === 'modified' && c.changed) {
              return `<td class="csv-cell-changed"><div class="csv-old">− ${escapeHtml(c.main)}</div><div class="csv-new">+ ${escapeHtml(c.prod)}</div></td>`;
            }
            const val = r.type === 'deleted' ? c.main : c.prod || c.main;
            return `<td>${escapeHtml(val)}</td>`;
          })
          .join('');
        return `<tr class="csv-row-${r.type}">
          <td class="ln">${r.mainRowNo ?? ''}</td>
          <td class="ln">${r.prodRowNo ?? ''}</td>
          <td>${rowBadge}</td>
          ${cellsHtml}
        </tr>`;
      })
      .join('');

    this.elResults.innerHTML = `
      <div class="table-scroll">
        <table class="struct-table csv-diff-table">
          <thead>
            <tr><th style="width:46px">M#</th><th style="width:46px">P#</th><th style="width:90px">Status</th>${colHeaders}</tr>
          </thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      </div>
    `;
  }
}
