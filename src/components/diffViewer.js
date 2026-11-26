/**
 * Side-by-side aligned Diff Viewer component with:
 * - Synchronized horizontal scrolling across Main & Production panes
 * - Word-level difference highlights inside modified lines
 * - Per-block & single-line merge controls (Take Main / Take Production)
 * - Unchanged block folding & lazy expansion for 10,000+ line procedures
 * - Active change block highlight & scroll-into-view navigation
 */

import { escapeHtml } from '../engine/syntaxHighlighter.js';

const CONTEXT_LINES = 3;
const LARGE_UNCHANGED_THRESHOLD = 250;

export class DiffViewer {
  /**
   * @param {HTMLElement} container
   * @param {{ onDecision: (blockId: string, choice: 'main' | 'production') => void, onSelectBlock: (changeIndex: number) => void }} callbacks
   */
  constructor(container, callbacks) {
    this.container = container;
    this.onDecision = callbacks.onDecision;
    this.onSelectBlock = callbacks.onSelectBlock;
    this._expandedUnchanged = new Set();
    this._syncingHScroll = false;

    this._handleClick = this._handleClick.bind(this);
    this.container.addEventListener('click', this._handleClick);
  }

  resetExpanded() {
    this._expandedUnchanged.clear();
  }

  render(diffResult, mergeState, viewOptions) {
    this.container.innerHTML = '';

    if (!diffResult) {
      this.container.innerHTML = `
        <div class="diff-empty-state">
          <p class="diff-empty-title">No comparison yet</p>
          <p class="diff-empty-sub">Paste code into MAIN and PRODUCTION above, then click <strong>Compare</strong>.</p>
        </div>
      `;
      return;
    }

    if (diffResult.isEmpty) {
      this.container.innerHTML = `
        <div class="diff-empty-state">
          <p class="diff-empty-title">Both editors are empty</p>
          <p class="diff-empty-sub">Paste source code into MAIN and/or PRODUCTION and click <strong>Compare</strong>.</p>
        </div>
      `;
      return;
    }

    if (diffResult.isIdentical) {
      this.container.innerHTML = `
        <div class="diff-empty-state diff-identical-state">
          <p class="diff-empty-title">No differences found</p>
          <p class="diff-empty-sub">MAIN and PRODUCTION match under the current comparison options (${diffResult.stats.unchangedLines} unchanged line${diffResult.stats.unchangedLines === 1 ? '' : 's'}).</p>
        </div>
      `;
      if (!viewOptions.showUnchanged) return;
    }

    const fragment = document.createDocumentFragment();

    // Column header bar
    const colHeader = document.createElement('div');
    colHeader.className = 'diff-column-header';
    colHeader.innerHTML = `
      <div class="diff-col-label diff-col-main">MAIN (Original)</div>
      <div class="diff-col-label diff-col-prod">PRODUCTION (Incoming)</div>
    `;
    fragment.appendChild(colHeader);

    const blocksWrap = document.createElement('div');
    blocksWrap.className = 'diff-blocks';

    for (let bIdx = 0; bIdx < diffResult.blocks.length; bIdx++) {
      const block = diffResult.blocks[bIdx];
      if (block.kind === 'unchanged') {
        blocksWrap.appendChild(
          this._renderUnchangedBlock(block, bIdx, diffResult.blocks.length, viewOptions.showUnchanged)
        );
      } else {
        const decision = mergeState.decisions[block.id] || { choice: 'main', resolved: false };
        const isActive = viewOptions.activeChangeIndex === block.changeIndex;
        blocksWrap.appendChild(
          this._renderChangeBlock(
            block,
            decision,
            diffResult.changeBlocks.length,
            isActive,
            viewOptions.wordLevelDiff
          )
        );
      }
    }

    fragment.appendChild(blocksWrap);
    this.container.appendChild(fragment);
    this._bindHorizontalScrollSync();
  }

  /**
   * Lightweight in-place update for block decision & active state without rebuilding the whole DOM.
   */
  updateBlockStates(mergeState, activeChangeIndex) {
    const changeEls = this.container.querySelectorAll('.diff-change-block');
    changeEls.forEach((el) => {
      const blockId = el.dataset.blockId;
      const changeIdx = Number(el.dataset.changeIndex);
      const decision = mergeState.decisions[blockId] || { choice: 'main', resolved: false };

      el.classList.toggle('is-active', changeIdx === activeChangeIndex);
      el.classList.toggle('choice-main', decision.choice === 'main');
      el.classList.toggle('choice-production', decision.choice === 'production');
      el.classList.toggle('is-resolved', decision.resolved);

      const statusEl = el.querySelector('.diff-block-status');
      if (statusEl) {
        statusEl.textContent = decision.resolved
          ? decision.choice === 'production'
            ? 'Resolved · Production selected'
            : 'Resolved · Main selected'
          : 'Unresolved · Main (default)';
        statusEl.className = `diff-block-status ${
          decision.resolved
            ? decision.choice === 'production'
              ? 'status-prod'
              : 'status-main'
            : 'status-unresolved'
        }`;
      }

      const btnMain = el.querySelector('[data-action="take-main"]');
      const btnProd = el.querySelector('[data-action="take-production"]');
      if (btnMain) btnMain.classList.toggle('is-selected', decision.choice === 'main');
      if (btnProd) btnProd.classList.toggle('is-selected', decision.choice === 'production');
    });
  }

  scrollToChange(changeIndex) {
    const target = this.container.querySelector(
      `.diff-change-block[data-change-index="${changeIndex}"]`
    );
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  _renderUnchangedBlock(block, blockIdx, totalBlocks, showUnchanged) {
    const wrapper = document.createElement('div');
    wrapper.className = 'diff-unchanged-block';
    const rows = block.rows;
    const isExpanded = this._expandedUnchanged.has(block.id);

    const shouldCollapse =
      !isExpanded &&
      ((!showUnchanged && rows.length > CONTEXT_LINES * 2) ||
        (showUnchanged && rows.length > LARGE_UNCHANGED_THRESHOLD));

    if (!shouldCollapse) {
      wrapper.appendChild(this._buildSplitPane(rows, false));
      return wrapper;
    }

    const showTop = blockIdx > 0 ? CONTEXT_LINES : 0;
    const showBottom = blockIdx < totalBlocks - 1 ? CONTEXT_LINES : 0;
    const hiddenCount = rows.length - showTop - showBottom;

    if (showTop > 0) {
      wrapper.appendChild(this._buildSplitPane(rows.slice(0, showTop), false));
    }

    const foldBar = document.createElement('button');
    foldBar.type = 'button';
    foldBar.className = 'diff-fold-bar';
    foldBar.dataset.action = 'expand-unchanged';
    foldBar.dataset.blockId = block.id;
    foldBar.textContent = `⋯ ${hiddenCount} unchanged line${hiddenCount === 1 ? '' : 's'} hidden — click to expand`;
    wrapper.appendChild(foldBar);

    if (showBottom > 0) {
      wrapper.appendChild(this._buildSplitPane(rows.slice(rows.length - showBottom), false));
    }

    return wrapper;
  }

  _renderChangeBlock(block, decision, totalChanges, isActive, wordLevelDiff) {
    const section = document.createElement('section');
    section.className = [
      'diff-change-block',
      `type-${block.changeType}`,
      block.isSingleLine ? 'is-single-line' : 'is-multi-line',
      decision.choice === 'production' ? 'choice-production' : 'choice-main',
      decision.resolved ? 'is-resolved' : '',
      isActive ? 'is-active' : ''
    ]
      .filter(Boolean)
      .join(' ');
    section.dataset.blockId = block.id;
    section.dataset.changeIndex = String(block.changeIndex);

    const typeLabel =
      block.changeType === 'added'
        ? 'Added in Production'
        : block.changeType === 'deleted'
          ? 'Deleted in Production'
          : block.isSingleLine
            ? 'Modified line'
            : 'Modified block';

    const statusText = decision.resolved
      ? decision.choice === 'production'
        ? 'Resolved · Production selected'
        : 'Resolved · Main selected'
      : 'Unresolved · Main (default)';

    const statusClass = decision.resolved
      ? decision.choice === 'production'
        ? 'status-prod'
        : 'status-main'
      : 'status-unresolved';

    const bar = document.createElement('div');
    bar.className = 'diff-block-bar';
    bar.innerHTML = `
      <div class="diff-block-meta">
        <span class="diff-block-index">Change ${block.changeIndex + 1} of ${totalChanges}</span>
        <span class="diff-type-badge badge-${block.changeType}">${typeLabel}</span>
        <span class="diff-block-status ${statusClass}">${statusText}</span>
      </div>
      <div class="diff-block-actions">
        <button type="button" class="btn-merge btn-merge-main ${decision.choice === 'main' ? 'is-selected' : ''}" data-action="take-main" data-block-id="${block.id}" data-change-index="${block.changeIndex}">
          Take Main
        </button>
        <button type="button" class="btn-merge btn-merge-prod ${decision.choice === 'production' ? 'is-selected' : ''}" data-action="take-production" data-block-id="${block.id}" data-change-index="${block.changeIndex}">
          Take Production
        </button>
      </div>
    `;

    section.appendChild(bar);
    section.appendChild(this._buildSplitPane(block.rows, wordLevelDiff));
    return section;
  }

  _buildSplitPane(rows, wordLevelDiff) {
    const split = document.createElement('div');
    split.className = 'diff-split';

    const leftPane = document.createElement('div');
    leftPane.className = 'diff-pane diff-pane-main';

    const rightPane = document.createElement('div');
    rightPane.className = 'diff-pane diff-pane-prod';

    const leftHtml = [];
    const rightHtml = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];

      // Left (Main) row
      if (row.mainLine) {
        const cls =
          row.type === 'deleted'
            ? 'diff-row row-deleted'
            : row.type === 'modified'
              ? 'diff-row row-modified-main'
              : 'diff-row row-unchanged';
        const marker = row.type === 'deleted' ? '−' : row.type === 'modified' ? '~' : ' ';
        const codeHtml =
          row.type === 'modified' && wordLevelDiff && row.wordDiff
            ? this._renderWordSegments(row.wordDiff.mainSegments, 'word-del')
            : escapeHtml(row.mainLine.text);
        leftHtml.push(
          `<div class="${cls}"><span class="diff-ln">${row.mainLine.lineNo}</span><span class="diff-marker">${marker}</span><span class="diff-code">${codeHtml || '&nbsp;'}</span></div>`
        );
      } else {
        leftHtml.push(
          `<div class="diff-row row-empty"><span class="diff-ln"></span><span class="diff-marker"></span><span class="diff-code">&nbsp;</span></div>`
        );
      }

      // Right (Production) row
      if (row.prodLine) {
        const cls =
          row.type === 'added'
            ? 'diff-row row-added'
            : row.type === 'modified'
              ? 'diff-row row-modified-prod'
              : 'diff-row row-unchanged';
        const marker = row.type === 'added' ? '+' : row.type === 'modified' ? '~' : ' ';
        const codeHtml =
          row.type === 'modified' && wordLevelDiff && row.wordDiff
            ? this._renderWordSegments(row.wordDiff.prodSegments, 'word-add')
            : escapeHtml(row.prodLine.text);
        rightHtml.push(
          `<div class="${cls}"><span class="diff-ln">${row.prodLine.lineNo}</span><span class="diff-marker">${marker}</span><span class="diff-code">${codeHtml || '&nbsp;'}</span></div>`
        );
      } else {
        rightHtml.push(
          `<div class="diff-row row-empty"><span class="diff-ln"></span><span class="diff-marker"></span><span class="diff-code">&nbsp;</span></div>`
        );
      }
    }

    leftPane.innerHTML = leftHtml.join('');
    rightPane.innerHTML = rightHtml.join('');
    split.appendChild(leftPane);
    split.appendChild(rightPane);
    return split;
  }

  _renderWordSegments(segments, highlightClass) {
    let html = '';
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const esc = escapeHtml(seg.text);
      if (seg.changed) {
        html += `<mark class="${highlightClass}">${esc}</mark>`;
      } else {
        html += esc;
      }
    }
    return html;
  }

  _bindHorizontalScrollSync() {
    const splits = this.container.querySelectorAll('.diff-split');
    splits.forEach((split) => {
      const left = split.querySelector('.diff-pane-main');
      const right = split.querySelector('.diff-pane-prod');
      if (!left || !right) return;

      left.addEventListener(
        'scroll',
        () => {
          if (this._syncingHScroll) return;
          this._syncingHScroll = true;
          right.scrollLeft = left.scrollLeft;
          requestAnimationFrame(() => {
            this._syncingHScroll = false;
          });
        },
        { passive: true }
      );

      right.addEventListener(
        'scroll',
        () => {
          if (this._syncingHScroll) return;
          this._syncingHScroll = true;
          left.scrollLeft = right.scrollLeft;
          requestAnimationFrame(() => {
            this._syncingHScroll = false;
          });
        },
        { passive: true }
      );
    });
  }

  _handleClick(e) {
    const btn = e.target.closest('button[data-action]');
    if (btn) {
      const action = btn.dataset.action;
      const blockId = btn.dataset.blockId;
      if (action === 'take-main') {
        this.onDecision(blockId, 'main', Number(btn.dataset.changeIndex));
      } else if (action === 'take-production') {
        this.onDecision(blockId, 'production', Number(btn.dataset.changeIndex));
      } else if (action === 'expand-unchanged') {
        this._expandedUnchanged.add(blockId);
        this.container.dispatchEvent(new CustomEvent('diff-rerender-requested'));
      }
      return;
    }

    const changeBlock = e.target.closest('.diff-change-block');
    if (changeBlock && this.onSelectBlock) {
      this.onSelectBlock(Number(changeBlock.dataset.changeIndex));
    }
  }

  destroy() {
    this.container.removeEventListener('click', this._handleClick);
    this.container.innerHTML = '';
  }
}
