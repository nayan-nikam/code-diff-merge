/**
 * JSON Structural Diff view component.
 */

import { computeJsonDiff, prettifyJsonText } from '../engine/jsonDiffEngine.js';
import { escapeHtml } from '../engine/syntaxHighlighter.js';
import { detectFileSide, pairUploadedFiles } from '../engine/fileSideDetector.js';

export class JsonDiffView {
  constructor(container, { onToast }) {
    this.container = container;
    this.onToast = onToast || (() => {});
    this.lastResult = null;
    this._renderShell();
  }

  _renderShell() {
    this.container.innerHTML = `
      <div class="mode-panel">
        <div class="mode-toolbar">
          <div class="toolbar-group">
            <button type="button" id="json-btn-sample" class="btn btn-secondary btn-sm">Load Sample</button>
            <button type="button" id="json-btn-prettify" class="btn btn-secondary btn-sm">Prettify Both</button>
            <button type="button" id="json-btn-clear" class="btn btn-ghost btn-sm">Clear</button>
          </div>
          <div class="toolbar-group">
            <label class="check-option">
              <input type="checkbox" id="json-opt-changed-only" />
              <span>Changed paths only</span>
            </label>
          </div>
        </div>
        <div class="editor-grid">
          <article class="editor-panel">
            <div class="panel-header">
              <div class="panel-title-group">
                <span class="branch-badge branch-main">MAIN JSON</span>
              </div>
              <div class="panel-controls">
                <input type="file" id="json-file-main" accept=".json,.jsonc,.txt" multiple class="sr-only" />
                <button type="button" id="json-upload-main" class="btn btn-ghost btn-sm">Upload</button>
              </div>
            </div>
            <textarea id="json-input-main" class="plain-textarea" spellcheck="false" placeholder="Paste MAIN JSON here…"></textarea>
          </article>
          <article class="editor-panel">
            <div class="panel-header">
              <div class="panel-title-group">
                <span class="branch-badge branch-prod">PRODUCTION JSON</span>
              </div>
              <div class="panel-controls">
                <input type="file" id="json-file-prod" accept=".json,.jsonc,.txt" multiple class="sr-only" />
                <button type="button" id="json-upload-prod" class="btn btn-ghost btn-sm">Upload</button>
              </div>
            </div>
            <textarea id="json-input-prod" class="plain-textarea" spellcheck="false" placeholder="Paste PRODUCTION JSON here…"></textarea>
          </article>
        </div>
        <div class="source-compare-bar">
          <button type="button" id="json-btn-compare" class="btn btn-primary btn-lg">Compare</button>
        </div>
        <div id="json-stats-bar" class="summary-bar">
          <div class="summary-item stat-added"><span class="stat-label">Added keys</span><strong id="json-stat-added" class="stat-value">0</strong></div>
          <div class="summary-item stat-deleted"><span class="stat-label">Removed keys</span><strong id="json-stat-removed" class="stat-value">0</strong></div>
          <div class="summary-item stat-modified"><span class="stat-label">Changed values</span><strong id="json-stat-changed" class="stat-value">0</strong></div>
          <div class="summary-item stat-unchanged"><span class="stat-label">Unchanged keys</span><strong id="json-stat-unchanged" class="stat-value">0</strong></div>
        </div>
        <div id="json-results" class="mode-results">
          <div class="diff-empty-state"><p class="diff-empty-title">JSON Structural Diff</p><p class="diff-empty-sub">Paste or upload two JSON payloads and click <strong>Compare JSON</strong>.</p></div>
        </div>
      </div>
    `;

    this.elMain = this.container.querySelector('#json-input-main');
    this.elProd = this.container.querySelector('#json-input-prod');
    this.elChangedOnly = this.container.querySelector('#json-opt-changed-only');
    this.elResults = this.container.querySelector('#json-results');

    this.container.querySelector('#json-btn-compare').addEventListener('click', () => this.compare());
    this.container.querySelector('#json-btn-prettify').addEventListener('click', () => this.prettifyBoth());
    this.container.querySelector('#json-btn-sample').addEventListener('click', () => this.loadSample());
    this.container.querySelector('#json-btn-clear').addEventListener('click', () => this.clear());
    this.elChangedOnly.addEventListener('change', () => this._renderResults());

    const wireUpload = (btnSel, inputSel, defaultSide) => {
      const input = this.container.querySelector(inputSel);
      this.container.querySelector(btnSel).addEventListener('click', () => input.click());
      input.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (files.length === 0) return;
        if (files.length >= 2) {
          const { main, production } = pairUploadedFiles(files[0], files[1]);
          const [tMain, tProd] = await Promise.all([main.text(), production.text()]);
          this.elMain.value = tMain;
          this.elProd.value = tProd;
          this.onToast(`Loaded ${main.name} → MAIN & ${production.name} → PRODUCTION`, 'success');
          this.compare();
          return;
        }
        const f = files[0];
        const targetSide = detectFileSide(f.name) || defaultSide;
        const text = await f.text();
        if (targetSide === 'production') this.elProd.value = text;
        else this.elMain.value = text;
        this.compare();
      });
    };
    wireUpload('#json-upload-main', '#json-file-main', 'main');
    wireUpload('#json-upload-prod', '#json-file-prod', 'production');
  }

  loadSample() {
    this.elMain.value = JSON.stringify({
      service: 'erp-tax-engine',
      version: '2.1.0',
      features: { gstRounding: true, multiCurrency: false },
      thresholds: [100, 500, 1000],
      owner: 'core-team'
    }, null, 2);
    this.elProd.value = JSON.stringify({
      version: '2.2.0',
      service: 'erp-tax-engine',
      thresholds: [100, 750, 1000, 5000],
      features: { multiCurrency: true, gstRounding: true, auditTrail: 'strict' }
    }, null, 2);
    this.compare();
  }

  prettifyBoth() {
    try {
      if (this.elMain.value.trim()) this.elMain.value = prettifyJsonText(this.elMain.value);
      if (this.elProd.value.trim()) this.elProd.value = prettifyJsonText(this.elProd.value);
      this.onToast('JSON payloads formatted and key-sorted', 'success');
    } catch (err) {
      this.onToast(`Invalid JSON: ${err.message}`, 'error');
    }
  }

  clear() {
    this.elMain.value = '';
    this.elProd.value = '';
    this.lastResult = null;
    this._renderResults();
  }

  swap() {
    const tmp = this.elMain.value;
    this.elMain.value = this.elProd.value;
    this.elProd.value = tmp;
    if (this.lastResult) this.compare();
    this.onToast('Swapped JSON inputs');
  }

  compare() {
    if (!this.elMain.value.trim() && !this.elProd.value.trim()) {
      this.onToast('Paste or upload JSON payloads first', 'error');
      return;
    }
    this.lastResult = computeJsonDiff(this.elMain.value, this.elProd.value);
    this._renderResults();
  }

  _renderResults() {
    if (!this.lastResult) {
      this.container.querySelector('#json-stat-added').textContent = '0';
      this.container.querySelector('#json-stat-removed').textContent = '0';
      this.container.querySelector('#json-stat-changed').textContent = '0';
      this.container.querySelector('#json-stat-unchanged').textContent = '0';
      this.elResults.innerHTML = `<div class="diff-empty-state"><p class="diff-empty-title">JSON Structural Diff</p><p class="diff-empty-sub">Paste or upload two JSON payloads and click <strong>Compare JSON</strong>.</p></div>`;
      return;
    }

    if (this.lastResult.error) {
      this.elResults.innerHTML = `<div class="diff-empty-state"><p class="diff-empty-title">Parse Error</p><p class="diff-empty-sub">${escapeHtml(this.lastResult.error)}</p></div>`;
      return;
    }

    const { stats, entries } = this.lastResult;
    this.container.querySelector('#json-stat-added').textContent = String(stats.added);
    this.container.querySelector('#json-stat-removed').textContent = String(stats.removed);
    this.container.querySelector('#json-stat-changed').textContent = String(stats.changed);
    this.container.querySelector('#json-stat-unchanged').textContent = String(stats.unchanged);

    const changedOnly = this.elChangedOnly.checked;
    const filtered = changedOnly ? entries.filter((e) => e.status !== 'unchanged') : entries;

    if (filtered.length === 0) {
      this.elResults.innerHTML = `<div class="diff-empty-state diff-identical-state"><p class="diff-empty-title">No structural differences</p><p class="diff-empty-sub">Both JSON structures match semantically (ignoring key order).</p></div>`;
      return;
    }

    const rowsHtml = filtered
      .map(
        (e) => `
      <tr class="struct-row struct-${e.status}">
        <td class="struct-status"><span class="diff-type-badge badge-${e.status === 'added' ? 'added' : e.status === 'removed' ? 'deleted' : e.status === 'changed' ? 'modified' : 'unchanged'}">${e.status}</span></td>
        <td class="struct-path"><code>${escapeHtml(e.path)}</code></td>
        <td class="struct-val"><code>${escapeHtml(e.mainValue)}</code></td>
        <td class="struct-val"><code>${escapeHtml(e.prodValue)}</code></td>
      </tr>
    `
      )
      .join('');

    this.elResults.innerHTML = `
      <div class="table-scroll">
        <table class="struct-table">
          <thead>
            <tr>
              <th style="width:100px">Status</th>
              <th style="width:30%">Key Path</th>
              <th>MAIN Value</th>
              <th>PRODUCTION Value</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }
}
