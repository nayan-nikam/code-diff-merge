/**
 * Folder / Batch Diff view component using <input type="file" webkitdirectory>.
 */

import { escapeHtml } from '../engine/syntaxHighlighter.js';

function isProbablyBinary(buffer) {
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 2048));
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

export class FolderDiffView {
  constructor(container, { onOpenInTextDiff, onToast }) {
    this.container = container;
    this.onOpenInTextDiff = onOpenInTextDiff;
    this.onToast = onToast || (() => {});
    this.mainFiles = new Map();
    this.prodFiles = new Map();
    this.entries = [];
    this.filterStatus = 'all';
    this.searchQuery = '';
    this._renderShell();
  }

  _renderShell() {
    this.container.innerHTML = `
      <div class="mode-panel">
        <div class="mode-toolbar">
          <div class="toolbar-group">
            <input type="file" id="folder-input-main" webkitdirectory directory multiple class="sr-only" />
            <input type="file" id="folder-input-prod" webkitdirectory directory multiple class="sr-only" />
            <button type="button" id="folder-btn-main" class="btn btn-secondary btn-sm">Select MAIN Folder…</button>
            <span id="folder-label-main" class="panel-subtitle">0 files</span>
            <button type="button" id="folder-btn-prod" class="btn btn-secondary btn-sm">Select PRODUCTION Folder…</button>
            <span id="folder-label-prod" class="panel-subtitle">0 files</span>
          </div>
          <div class="toolbar-group">
            <div class="segmented-control" role="group" aria-label="Folder status filter">
              <button type="button" class="seg-btn is-active" data-folder-filter="all">All</button>
              <button type="button" class="seg-btn" data-folder-filter="modified">Modified</button>
              <button type="button" class="seg-btn" data-folder-filter="added">Added</button>
              <button type="button" class="seg-btn" data-folder-filter="deleted">Deleted</button>
              <button type="button" class="seg-btn" data-folder-filter="identical">Identical</button>
            </div>
            <input type="text" id="folder-search" class="input-control input-sm" placeholder="Filter paths…" />
          </div>
        </div>
        <div class="source-compare-bar">
          <button type="button" id="folder-btn-compare" class="btn btn-primary btn-lg">Compare</button>
        </div>
        <div class="summary-bar">
          <div class="summary-item stat-modified"><span class="stat-label">Modified</span><strong id="folder-stat-mod" class="stat-value">0</strong></div>
          <div class="summary-item stat-added"><span class="stat-label">Added</span><strong id="folder-stat-add" class="stat-value">0</strong></div>
          <div class="summary-item stat-deleted"><span class="stat-label">Deleted</span><strong id="folder-stat-del" class="stat-value">0</strong></div>
          <div class="summary-item stat-unchanged"><span class="stat-label">Identical</span><strong id="folder-stat-eq" class="stat-value">0</strong></div>
        </div>
        <div id="folder-results" class="mode-results">
          <div class="diff-empty-state"><p class="diff-empty-title">Folder / Batch Diff</p><p class="diff-empty-sub">Select two local folders to compare files recursively. Click any text file to open it in the Text / Code diff &amp; merge view.</p></div>
        </div>
      </div>
    `;

    this.elResults = this.container.querySelector('#folder-results');
    const inputMain = this.container.querySelector('#folder-input-main');
    const inputProd = this.container.querySelector('#folder-input-prod');

    this.container.querySelector('#folder-btn-main').addEventListener('click', () => inputMain.click());
    this.container.querySelector('#folder-btn-prod').addEventListener('click', () => inputProd.click());
    this.container.querySelector('#folder-btn-compare').addEventListener('click', () => this.compareFolders());

    inputMain.addEventListener('change', (e) => {
      this.mainFiles = this._indexFiles(e.target.files);
      this.container.querySelector('#folder-label-main').textContent = `${this.mainFiles.size} files`;
      if (this.prodFiles.size > 0) this.compareFolders();
    });

    inputProd.addEventListener('change', (e) => {
      this.prodFiles = this._indexFiles(e.target.files);
      this.container.querySelector('#folder-label-prod').textContent = `${this.prodFiles.size} files`;
      if (this.mainFiles.size > 0) this.compareFolders();
    });

    this.container.querySelectorAll('[data-folder-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.filterStatus = btn.dataset.folderFilter;
        this.container.querySelectorAll('[data-folder-filter]').forEach((b) => b.classList.toggle('is-active', b === btn));
        this._renderTable();
      });
    });

    const searchEl = this.container.querySelector('#folder-search');
    searchEl.addEventListener('input', () => {
      this.searchQuery = searchEl.value.trim().toLowerCase();
      this._renderTable();
    });
  }

  _indexFiles(fileList) {
    const map = new Map();
    for (const file of fileList || []) {
      const rel = file.webkitRelativePath || file.name;
      const slash = rel.indexOf('/');
      const normalized = slash !== -1 ? rel.slice(slash + 1) : rel;
      map.set(normalized, file);
    }
    return map;
  }

  clear() {
    this.mainFiles = new Map();
    this.prodFiles = new Map();
    this.entries = [];
    this.container.querySelector('#folder-label-main').textContent = '0 files';
    this.container.querySelector('#folder-label-prod').textContent = '0 files';
    this._renderTable();
  }

  swap() {
    const tmp = this.mainFiles;
    this.mainFiles = this.prodFiles;
    this.prodFiles = tmp;
    this.container.querySelector('#folder-label-main').textContent = `${this.mainFiles.size} files`;
    this.container.querySelector('#folder-label-prod').textContent = `${this.prodFiles.size} files`;
    if (this.mainFiles.size > 0 || this.prodFiles.size > 0) {
      this.compareFolders();
    }
    this.onToast('Swapped Main and Production folders');
  }

  async compareFolders() {
    if (this.mainFiles.size === 0 && this.prodFiles.size === 0) {
      this.onToast('Select at least one folder first', 'error');
      return;
    }

    const allPaths = Array.from(new Set([...this.mainFiles.keys(), ...this.prodFiles.keys()])).sort((a, b) =>
      a.localeCompare(b)
    );
    const entries = [];

    for (const relPath of allPaths) {
      const fMain = this.mainFiles.get(relPath);
      const fProd = this.prodFiles.get(relPath);

      if (fMain && !fProd) {
        entries.push({ path: relPath, status: 'deleted', mainFile: fMain, prodFile: null, binary: false });
      } else if (!fMain && fProd) {
        entries.push({ path: relPath, status: 'added', mainFile: null, prodFile: fProd, binary: false });
      } else {
        const bufA = await fMain.arrayBuffer();
        const bufB = await fProd.arrayBuffer();
        const binary = isProbablyBinary(bufA) || isProbablyBinary(bufB);

        let same = bufA.byteLength === bufB.byteLength;
        if (same) {
          const uA = new Uint8Array(bufA);
          const uB = new Uint8Array(bufB);
          for (let i = 0; i < uA.length; i++) {
            if (uA[i] !== uB[i]) {
              same = false;
              break;
            }
          }
        }

        entries.push({
          path: relPath,
          status: same ? 'identical' : 'modified',
          mainFile: fMain,
          prodFile: fProd,
          binary
        });
      }
    }

    this.entries = entries;
    this._renderTable();
  }

  _renderTable() {
    const counts = { modified: 0, added: 0, deleted: 0, identical: 0 };
    for (const e of this.entries) counts[e.status]++;

    this.container.querySelector('#folder-stat-mod').textContent = String(counts.modified);
    this.container.querySelector('#folder-stat-add').textContent = String(counts.added);
    this.container.querySelector('#folder-stat-del').textContent = String(counts.deleted);
    this.container.querySelector('#folder-stat-eq').textContent = String(counts.identical);

    const filtered = this.entries.filter((e) => {
      if (this.filterStatus !== 'all' && e.status !== this.filterStatus) return false;
      if (this.searchQuery && !e.path.toLowerCase().includes(this.searchQuery)) return false;
      return true;
    });

    if (this.entries.length === 0) {
      this.elResults.innerHTML = `<div class="diff-empty-state"><p class="diff-empty-title">Folder / Batch Diff</p><p class="diff-empty-sub">Select two local folders to compare files recursively.</p></div>`;
      return;
    }

    if (filtered.length === 0) {
      this.elResults.innerHTML = `<div class="diff-empty-state"><p class="diff-empty-title">No matching files</p><p class="diff-empty-sub">Try clearing the filter or search query.</p></div>`;
      return;
    }

    const rowsHtml = filtered
      .map((e, idx) => {
        const badgeCls =
          e.status === 'added' ? 'added' : e.status === 'deleted' ? 'deleted' : e.status === 'modified' ? 'modified' : 'unchanged';
        const sizeMain = e.mainFile ? `${e.mainFile.size.toLocaleString()} B` : '—';
        const sizeProd = e.prodFile ? `${e.prodFile.size.toLocaleString()} B` : '—';
        return `<tr class="folder-row" data-entry-idx="${idx}">
          <td><span class="diff-type-badge badge-${badgeCls}">${e.status}</span></td>
          <td class="struct-path"><code>${escapeHtml(e.path)}</code> ${e.binary ? '<span class="meta-pill">binary</span>' : ''}</td>
          <td>${sizeMain}</td>
          <td>${sizeProd}</td>
          <td><button type="button" class="btn btn-secondary btn-sm" data-open-path="${escapeHtml(e.path)}" ${e.binary ? 'disabled' : ''}>Open Diff</button></td>
        </tr>`;
      })
      .join('');

    this.elResults.innerHTML = `
      <div class="table-scroll">
        <table class="struct-table">
          <thead>
            <tr><th style="width:100px">Status</th><th>Relative Path</th><th style="width:95px">MAIN</th><th style="width:95px">PROD</th><th style="width:105px">Action</th></tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;

    this.elResults.querySelectorAll('[data-open-path]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const entry = this.entries.find((x) => x.path === btn.dataset.openPath);
        if (!entry || entry.binary) return;
        const mainText = entry.mainFile ? await entry.mainFile.text() : '';
        const prodText = entry.prodFile ? await entry.prodFile.text() : '';
        this.onOpenInTextDiff({ path: entry.path, mainText, prodText });
      });
    });
  }
}
