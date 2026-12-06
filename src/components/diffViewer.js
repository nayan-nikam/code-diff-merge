/**
 * Continuous Diffchecker-style Diff Viewer with Click-to-Focus Elevated Hunk Card:
 * - Uninterrupted continuous code view by default (no per-hunk header clutter)
 * - Diagonal-hatched filler rows for missing counterpart lines
 * - Subtle resolved indicator badge on unselected resolved hunks
 * - Click-to-focus elevated hunk card with top navigation/tools & bottom merge actions
 * - Split and Unified (single-column Git-style) view modes
 * - Word-level & Character-level difference highlights inside modified lines
 */

import { escapeHtml } from '../engine/syntaxHighlighter.js';
import { analyzeChanges } from '../engine/changeAnalyzer.js';

const CONTEXT_LINES = 3;
const LARGE_UNCHANGED_THRESHOLD = 250;

export class DiffViewer {
  /**
   * @param {HTMLElement} container
   * @param {{
   *   onDecision: (blockId: string, choice: 'main' | 'production' | 'both', changeIndex: number) => void,
   *   onSelectBlock: (changeIndex: number) => void,
   *   onCloseCard?: () => void,
   *   onNavigateChange?: (delta: number) => void,
   *   onNoteChange?: (blockId: string, note: string) => void
   * }} callbacks
   */
  constructor(container, callbacks) {
    this.container = container;
    this.container.tabIndex = -1;
    this.onDecision = callbacks.onDecision;
    this.onSelectBlock = callbacks.onSelectBlock;
    this.onCloseCard = callbacks.onCloseCard || null;
    this.onNavigateChange = callbacks.onNavigateChange || null;
    this.onNoteChange = callbacks.onNoteChange || null;
    this.onCopySide = callbacks.onCopySide || null;
    this.onGetSideText = callbacks.onGetSideText || null;
    this.onPasteSide = callbacks.onPasteSide || null;
    this._expandedUnchanged = new Set();
    this._openNotes = new Set();
    this._openExplain = new Set();
    this._syncingHScroll = false;
    this._activeSide = 'main';
    this._allSelectedSide = null;

    this._handleClick = this._handleClick.bind(this);
    this._handleInput = this._handleInput.bind(this);
    this._handleMouseDown = this._handleMouseDown.bind(this);
    this._handleKeyDown = this._handleKeyDown.bind(this);
    this._handleCopy = this._handleCopy.bind(this);
    this._handlePaste = this._handlePaste.bind(this);
    this.container.addEventListener('click', this._handleClick);
    this.container.addEventListener('input', this._handleInput);
    this.container.addEventListener('mousedown', this._handleMouseDown);
    this.container.addEventListener('keydown', this._handleKeyDown);
    this.container.addEventListener('copy', this._handleCopy);
    this.container.addEventListener('paste', this._handlePaste);
  }

  resetExpanded() {
    this._expandedUnchanged.clear();
    this._openExplain.clear();
  }

  render(diffResult, mergeState, viewOptions) {
    const prevScrollTop = this.container.scrollTop;
    this.container.innerHTML = '';
    this.container.classList.toggle('is-wrapped', Boolean(viewOptions?.lineWrap));
    const viewMode = viewOptions?.viewMode === 'unified' ? 'unified' : 'split';
    const notesMap = viewOptions?.notesMap || {};
    const threeWayMode = Boolean(diffResult?.isThreeWay);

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

    const colHeader = document.createElement('div');
    if (viewMode === 'unified') {
      colHeader.className = 'diff-column-header diff-column-header-unified';
      colHeader.innerHTML = `
        <div class="diff-col-label diff-col-unified-bar">
          <span class="diff-col-title">UNIFIED DIFF (MAIN − / PRODUCTION +)</span>
          <div class="diff-col-actions">
            <button type="button" class="btn-diff-copy" data-action="copy-diff-main" title="Copy MAIN code">Copy Main</button>
            <button type="button" class="btn-diff-copy" data-action="copy-diff-prod" title="Copy PRODUCTION code">Copy Prod</button>
          </div>
        </div>
      `;
    } else {
      colHeader.className = 'diff-column-header';
      colHeader.innerHTML = `
        <div class="diff-col-label diff-col-main">
          <span class="diff-col-title">MAIN (Original)</span>
          <button type="button" class="btn-diff-copy" data-action="copy-diff-main" title="Copy MAIN code">Copy</button>
        </div>
        <div class="diff-col-label diff-col-prod">
          <span class="diff-col-title">PRODUCTION (Incoming)</span>
          <button type="button" class="btn-diff-copy" data-action="copy-diff-prod" title="Copy PRODUCTION code">Copy</button>
        </div>
      `;
    }
    fragment.appendChild(colHeader);

    const blocksWrap = document.createElement('div');
    blocksWrap.className = 'diff-blocks';

    for (let bIdx = 0; bIdx < diffResult.blocks.length; bIdx++) {
      const block = diffResult.blocks[bIdx];
      if (block.kind === 'unchanged') {
        blocksWrap.appendChild(
          this._renderUnchangedBlock(
            block,
            bIdx,
            diffResult.blocks.length,
            viewOptions.showUnchanged,
            viewMode
          )
        );
      } else {
        const decision = mergeState.decisions[block.id] || { choice: 'main', resolved: false };
        const isFocused = viewOptions.activeChangeIndex === block.changeIndex;
        blocksWrap.appendChild(
          this._renderChangeBlock(
            block,
            decision,
            diffResult.changeBlocks.length,
            isFocused,
            viewOptions.wordLevelDiff,
            viewMode,
            notesMap[block.id] || '',
            threeWayMode
          )
        );
      }
    }

    fragment.appendChild(blocksWrap);
    this.container.appendChild(fragment);
    this.container.scrollTop = prevScrollTop;
    this._applySideVisualState();
    if (viewMode === 'split') {
      this._bindHorizontalScrollSync();
    }
  }

  /**
   * Lightweight in-place update for decision button checkmarks & resolved pills
   * when the focused hunk index has not changed.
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
      el.classList.toggle('choice-both', decision.choice === 'both');
      el.classList.toggle('is-resolved', decision.resolved);

      const pill = el.querySelector('.diff-resolved-pill');
      if (pill) {
        if (decision.resolved) {
          pill.className = `diff-resolved-pill pill-${decision.choice}`;
          pill.textContent = this._resolvedBadgeLabel(decision.choice);
          pill.classList.remove('hidden');
        } else {
          pill.classList.add('hidden');
        }
      }

      const btnMain = el.querySelector('[data-action="take-main"]');
      const btnProd = el.querySelector('[data-action="take-production"]');
      const btnBoth = el.querySelector('[data-action="take-both"]');

      if (btnMain) {
        const sel = decision.resolved && decision.choice === 'main';
        btnMain.classList.toggle('is-selected', sel);
        btnMain.textContent = sel ? '✓ Take Main ›' : 'Take Main ›';
      }
      if (btnProd) {
        const sel = decision.resolved && decision.choice === 'production';
        btnProd.classList.toggle('is-selected', sel);
        btnProd.textContent = sel ? '‹ Take Production ✓' : '‹ Take Production';
      }
      if (btnBoth) {
        const sel = decision.resolved && decision.choice === 'both';
        btnBoth.classList.toggle('is-selected', sel);
        btnBoth.textContent = sel ? '✓ Take Both' : 'Take Both';
      }
    });
  }

  _resolvedBadgeLabel(choice) {
    if (choice === 'production') return '● Prod';
    if (choice === 'both') return '● Both';
    return '● Main';
  }

  scrollToChange(changeIndex) {
    const target = this.container.querySelector(
      `.diff-change-block[data-change-index="${changeIndex}"]`
    );
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  _renderUnchangedBlock(block, blockIdx, totalBlocks, showUnchanged, viewMode) {
    const wrapper = document.createElement('div');
    wrapper.className = 'diff-unchanged-block';
    const rows = block.rows;
    const isExpanded = this._expandedUnchanged.has(block.id);

    const shouldCollapse =
      !isExpanded &&
      ((!showUnchanged && rows.length > CONTEXT_LINES * 2) ||
        (showUnchanged && rows.length > LARGE_UNCHANGED_THRESHOLD));

    const buildRows = (slice) =>
      viewMode === 'unified'
        ? this._buildUnifiedPane(slice, false)
        : this._buildSplitPane(slice, false);

    if (!shouldCollapse) {
      wrapper.appendChild(buildRows(rows));
      return wrapper;
    }

    const showTop = blockIdx > 0 ? CONTEXT_LINES : 0;
    const showBottom = blockIdx < totalBlocks - 1 ? CONTEXT_LINES : 0;
    const hiddenCount = rows.length - showTop - showBottom;

    if (showTop > 0) {
      wrapper.appendChild(buildRows(rows.slice(0, showTop)));
    }

    const foldBar = document.createElement('button');
    foldBar.type = 'button';
    foldBar.className = 'diff-fold-bar';
    foldBar.dataset.action = 'expand-unchanged';
    foldBar.dataset.blockId = block.id;
    foldBar.textContent = `⋯ ${hiddenCount} unchanged line${hiddenCount === 1 ? '' : 's'} hidden — click to expand`;
    wrapper.appendChild(foldBar);

    if (showBottom > 0) {
      wrapper.appendChild(buildRows(rows.slice(rows.length - showBottom)));
    }

    return wrapper;
  }

  _renderChangeBlock(
    block,
    decision,
    totalChanges,
    isFocused,
    wordLevelDiff,
    viewMode,
    noteText,
    threeWayMode
  ) {
    const section = document.createElement('section');
    section.className = [
      'diff-change-block',
      `type-${block.changeType}`,
      block.isSingleLine ? 'is-single-line' : 'is-multi-line',
      decision.choice === 'production'
        ? 'choice-production'
        : decision.choice === 'both'
          ? 'choice-both'
          : 'choice-main',
      decision.resolved ? 'is-resolved' : '',
      block.threeWayStatus === 'conflict' ? 'is-conflict' : '',
      isFocused ? 'is-focused is-active' : ''
    ]
      .filter(Boolean)
      .join(' ');
    section.dataset.blockId = block.id;
    section.dataset.changeIndex = String(block.changeIndex);

    // Unselected continuous diff mode: no bulky header bar, just optional subtle resolved pill
    if (!isFocused) {
      const pill = document.createElement('span');
      pill.className = `diff-resolved-pill pill-${decision.choice} ${decision.resolved ? '' : 'hidden'}`;
      pill.textContent = this._resolvedBadgeLabel(decision.choice);
      pill.title = `Resolved: ${decision.choice} (click to edit)`;
      section.appendChild(pill);

      if (noteText && noteText.trim()) {
        const noteDot = document.createElement('span');
        noteDot.className = 'diff-note-pill-mini';
        noteDot.textContent = 'Note';
        noteDot.title = noteText;
        section.appendChild(noteDot);
      }

      section.appendChild(
        viewMode === 'unified'
          ? this._buildUnifiedPane(block.rows, wordLevelDiff)
          : this._buildSplitPane(block.rows, wordLevelDiff)
      );
      return section;
    }

    // Focused Elevated Hunk Merge Card
    const hasNote = Boolean(noteText && noteText.trim());
    const isNoteOpen = this._openNotes.has(block.id) || hasNote;
    const isExplainOpen = this._openExplain.has(block.id);

    const threeWayBadge =
      threeWayMode && block.threeWayStatus
        ? `<span class="diff-threeway-badge badge-3way-${block.threeWayStatus}">${
            block.threeWayStatus === 'conflict'
              ? 'Conflict'
              : block.threeWayStatus === 'prod-only'
                ? 'Auto: Prod changed'
                : block.threeWayStatus === 'main-only'
                  ? 'Auto: Main changed'
                  : 'Auto: Both same'
          }</span>`
        : '';

    const topStrip = document.createElement('div');
    topStrip.className = 'diff-card-header';
    topStrip.innerHTML = `
      <div class="diff-card-header-left">
        <span class="diff-card-index">Change ${block.changeIndex + 1} of ${totalChanges}</span>
        <button type="button" class="btn-card-nav" data-action="prev-change" title="Previous change (Alt+↑)">↑ Previous change</button>
        <button type="button" class="btn-card-nav" data-action="next-change" title="Next change (Alt+↓)">↓ Next change</button>
        ${threeWayBadge}
      </div>
      <div class="diff-card-header-right">
        <button type="button" class="btn-card-tool ${hasNote ? 'has-note' : ''}" data-action="toggle-note" data-block-id="${block.id}" title="Add or edit review note">${hasNote ? 'Note ✓' : '+ Note'}</button>
        <button type="button" class="btn-card-tool ${isExplainOpen ? 'is-open' : ''}" data-action="explain-block" data-block-id="${block.id}" title="Local heuristic explanation for this change">✨ Explain</button>
      </div>
    `;
    section.appendChild(topStrip);

    if (isNoteOpen) {
      const noteBar = document.createElement('div');
      noteBar.className = 'diff-note-bar';
      noteBar.innerHTML = `
        <label class="diff-note-label" for="note-${block.id}">Review Note:</label>
        <input id="note-${block.id}" type="text" class="diff-note-input" data-note-block-id="${block.id}" value="${escapeHtml(noteText)}" placeholder="Add an inline review comment for this change (included in HTML/PDF report)…" />
      `;
      section.appendChild(noteBar);
    }

    if (isExplainOpen) {
      const miniAnalysis = analyzeChanges({
        isEmpty: false,
        isIdentical: false,
        isThreeWay: threeWayMode,
        conflictCount: block.threeWayStatus === 'conflict' ? 1 : 0,
        changeBlocks: [block],
        stats: {
          addedLines: block.prodLines.length,
          deletedLines: block.mainLines.length,
          modifiedBlocks: block.changeType === 'modified' ? 1 : 0,
          totalChanges: 1
        }
      });
      const explainStrip = document.createElement('div');
      explainStrip.className = 'diff-block-explain';
      const flagsText =
        miniAnalysis.flags.length > 0
          ? `<div class="diff-explain-flags">${miniAnalysis.flags
              .map((f) => `<span class="meta-pill pill-warn">[${escapeHtml(f.severity.toUpperCase())}] ${escapeHtml(f.message)}</span>`)
              .join(' ')}</div>`
          : '';
      explainStrip.innerHTML = `<div>${escapeHtml(miniAnalysis.summary)}</div>${flagsText}`;
      section.appendChild(explainStrip);
    }

    section.appendChild(
      viewMode === 'unified'
        ? this._buildUnifiedPane(block.rows, wordLevelDiff)
        : this._buildSplitPane(block.rows, wordLevelDiff)
    );

    const mainSel = decision.resolved && decision.choice === 'main';
    const prodSel = decision.resolved && decision.choice === 'production';
    const bothSel = decision.resolved && decision.choice === 'both';

    const bottomStrip = document.createElement('div');
    bottomStrip.className = 'diff-card-footer';
    bottomStrip.innerHTML = `
      <button type="button" class="btn-card-action btn-card-main ${mainSel ? 'is-selected' : ''}" data-action="take-main" data-block-id="${block.id}" data-change-index="${block.changeIndex}" title="Take Main (Alt+1)">
        ${mainSel ? '✓ Take Main ›' : 'Take Main ›'}
      </button>
      <button type="button" class="btn-card-close" data-action="close-card" title="Close focus card (Esc)" aria-label="Close change card">×</button>
      <button type="button" class="btn-card-action btn-card-prod ${prodSel ? 'is-selected' : ''}" data-action="take-production" data-block-id="${block.id}" data-change-index="${block.changeIndex}" title="Take Production (Alt+2)">
        ${prodSel ? '‹ Take Production ✓' : '‹ Take Production'}
      </button>
      <button type="button" class="btn-card-action btn-card-both ${bothSel ? 'is-selected' : ''}" data-action="take-both" data-block-id="${block.id}" data-change-index="${block.changeIndex}" title="Keep Main followed by Production (Alt+3)">
        ${bothSel ? '✓ Take Both' : 'Take Both'}
      </button>
    `;
    section.appendChild(bottomStrip);

    return section;
  }

  _buildSplitPane(rows, wordLevelDiff) {
    const split = document.createElement('div');
    split.className = 'diff-split';

    const leftPane = document.createElement('div');
    leftPane.className = 'diff-pane diff-pane-main';
    leftPane.dataset.diffSide = 'main';
    leftPane.tabIndex = -1;

    const rightPane = document.createElement('div');
    rightPane.className = 'diff-pane diff-pane-prod';
    rightPane.dataset.diffSide = 'production';
    rightPane.tabIndex = -1;

    const leftHtml = [];
    const rightHtml = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];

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
          `<div class="diff-row row-empty" aria-hidden="true"><span class="diff-ln"></span><span class="diff-marker"></span><span class="diff-code">&nbsp;</span></div>`
        );
      }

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
          `<div class="diff-row row-empty" aria-hidden="true"><span class="diff-ln"></span><span class="diff-marker"></span><span class="diff-code">&nbsp;</span></div>`
        );
      }
    }

    leftPane.innerHTML = leftHtml.join('');
    rightPane.innerHTML = rightHtml.join('');
    split.appendChild(leftPane);
    split.appendChild(rightPane);
    return split;
  }

  _buildUnifiedPane(rows, wordLevelDiff) {
    const pane = document.createElement('div');
    pane.className = 'diff-pane diff-pane-unified';
    pane.dataset.diffSide = 'unified';
    pane.tabIndex = -1;
    const html = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.type === 'unchanged') {
        const lnA = row.mainLine ? row.mainLine.lineNo : '';
        const lnB = row.prodLine ? row.prodLine.lineNo : '';
        const txt = escapeHtml((row.mainLine || row.prodLine || { text: '' }).text);
        html.push(
          `<div class="diff-row row-unchanged"><span class="diff-ln">${lnA}</span><span class="diff-ln">${lnB}</span><span class="diff-marker"> </span><span class="diff-code">${txt || '&nbsp;'}</span></div>`
        );
      } else if (row.type === 'deleted') {
        html.push(
          `<div class="diff-row row-deleted"><span class="diff-ln">${row.mainLine.lineNo}</span><span class="diff-ln"></span><span class="diff-marker">−</span><span class="diff-code">${escapeHtml(row.mainLine.text) || '&nbsp;'}</span></div>`
        );
      } else if (row.type === 'added') {
        html.push(
          `<div class="diff-row row-added"><span class="diff-ln"></span><span class="diff-ln">${row.prodLine.lineNo}</span><span class="diff-marker">+</span><span class="diff-code">${escapeHtml(row.prodLine.text) || '&nbsp;'}</span></div>`
        );
      } else if (row.type === 'modified') {
        if (row.mainLine) {
          const codeA =
            wordLevelDiff && row.wordDiff
              ? this._renderWordSegments(row.wordDiff.mainSegments, 'word-del')
              : escapeHtml(row.mainLine.text);
          html.push(
            `<div class="diff-row row-deleted"><span class="diff-ln">${row.mainLine.lineNo}</span><span class="diff-ln"></span><span class="diff-marker">−</span><span class="diff-code">${codeA || '&nbsp;'}</span></div>`
          );
        }
        if (row.prodLine) {
          const codeB =
            wordLevelDiff && row.wordDiff
              ? this._renderWordSegments(row.wordDiff.prodSegments, 'word-add')
              : escapeHtml(row.prodLine.text);
          html.push(
            `<div class="diff-row row-added"><span class="diff-ln"></span><span class="diff-ln">${row.prodLine.lineNo}</span><span class="diff-marker">+</span><span class="diff-code">${codeB || '&nbsp;'}</span></div>`
          );
        }
      }
    }

    pane.innerHTML = html.join('');
    return pane;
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

  _isEditableTarget(target) {
    return Boolean(target && target.closest('input, textarea, select, [contenteditable="true"]'));
  }

  _setActiveSide(side) {
    this._activeSide = side === 'production' ? 'production' : 'main';
    this._applySideVisualState();
  }

  _setAllSelectedSide(side) {
    this._allSelectedSide = side;
    if (side) {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) sel.removeAllRanges();
    }
    this._applySideVisualState();
  }

  _applySideVisualState() {
    this.container.querySelectorAll('.diff-pane').forEach((pane) => {
      const side = pane.dataset.diffSide;
      const matches = side === this._activeSide || (side === 'unified' && this._allSelectedSide);
      pane.classList.toggle('is-pane-active', side === this._activeSide);
      pane.classList.toggle(
        'is-pane-all-selected',
        Boolean(this._allSelectedSide && (side === this._allSelectedSide || side === 'unified'))
      );
      if (!matches && side === 'unified') {
        pane.classList.remove('is-pane-all-selected');
      }
    });
  }

  _handleMouseDown(e) {
    if (this._allSelectedSide) {
      this._setAllSelectedSide(null);
    }
    if (e.target.closest('button, input, textarea, select')) return;

    const colLabel = e.target.closest('.diff-col-label');
    if (colLabel) {
      if (colLabel.classList.contains('diff-col-prod')) this._setActiveSide('production');
      else if (colLabel.classList.contains('diff-col-main')) this._setActiveSide('main');
      return;
    }

    const pane = e.target.closest('.diff-pane[data-diff-side]');
    if (pane) {
      const side = pane.dataset.diffSide;
      if (side === 'main' || side === 'production') {
        this._setActiveSide(side);
      }
      if (document.activeElement !== pane) {
        pane.focus({ preventScroll: true });
      }
    }
  }

  _handleKeyDown(e) {
    if (this._isEditableTarget(e.target)) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      this._setAllSelectedSide(this._activeSide || 'main');
      return;
    }
    if (e.key === 'Escape' && this._allSelectedSide) {
      this._setAllSelectedSide(null);
    }
  }

  _handleCopy(e) {
    if (this._isEditableTarget(e.target)) return;
    if (this._allSelectedSide && this.onGetSideText) {
      const fullText = this.onGetSideText(this._allSelectedSide);
      if (typeof fullText === 'string' && e.clipboardData) {
        e.preventDefault();
        e.clipboardData.setData('text/plain', fullText);
        return;
      }
    }

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;

    const range = sel.getRangeAt(0);
    if (!this.container.contains(range.commonAncestorContainer)) return;

    const selectedLines = [];
    const targetPaneSelector =
      this._activeSide === 'production' ? '.diff-pane-prod' : '.diff-pane-main';
    const panes = this.container.querySelectorAll(`${targetPaneSelector}, .diff-pane-unified`);

    panes.forEach((pane) => {
      if (!sel.containsNode(pane, true)) return;
      pane.querySelectorAll('.diff-row:not(.row-empty)').forEach((row) => {
        if (!sel.containsNode(row, true)) return;
        const codeEl = row.querySelector('.diff-code');
        if (!codeEl) return;
        const text = codeEl.textContent === '\u00a0' ? '' : codeEl.textContent;
        selectedLines.push(text);
      });
    });

    if (selectedLines.length > 0 && e.clipboardData) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', selectedLines.join('\n'));
    }
  }

  _handlePaste(e) {
    if (this._isEditableTarget(e.target) || !this.onPasteSide) return;
    const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
    if (!text) return;
    e.preventDefault();
    this._setAllSelectedSide(null);
    this.onPasteSide(this._activeSide || 'main', text);
  }

  _handleInput(e) {
    const noteInput = e.target.closest('.diff-note-input');
    if (noteInput && this.onNoteChange) {
      this.onNoteChange(noteInput.dataset.noteBlockId, noteInput.value);
    }
  }

  _handleClick(e) {
    const btn = e.target.closest('button[data-action]');
    if (btn) {
      const action = btn.dataset.action;
      const blockId = btn.dataset.blockId;
      if (action === 'copy-diff-main') {
        if (this.onCopySide) this.onCopySide('main');
      } else if (action === 'copy-diff-prod') {
        if (this.onCopySide) this.onCopySide('production');
      } else if (action === 'take-main') {
        this.onDecision(blockId, 'main', Number(btn.dataset.changeIndex));
      } else if (action === 'take-production') {
        this.onDecision(blockId, 'production', Number(btn.dataset.changeIndex));
      } else if (action === 'take-both') {
        this.onDecision(blockId, 'both', Number(btn.dataset.changeIndex));
      } else if (action === 'close-card') {
        if (this.onCloseCard) this.onCloseCard();
      } else if (action === 'prev-change') {
        if (this.onNavigateChange) this.onNavigateChange(-1);
      } else if (action === 'next-change') {
        if (this.onNavigateChange) this.onNavigateChange(1);
      } else if (action === 'toggle-note') {
        if (this._openNotes.has(blockId)) {
          this._openNotes.delete(blockId);
        } else {
          this._openNotes.add(blockId);
        }
        this.container.dispatchEvent(new CustomEvent('diff-rerender-requested'));
      } else if (action === 'explain-block') {
        if (this._openExplain.has(blockId)) {
          this._openExplain.delete(blockId);
        } else {
          this._openExplain.add(blockId);
        }
        this.container.dispatchEvent(new CustomEvent('diff-rerender-requested'));
      } else if (action === 'expand-unchanged') {
        this._expandedUnchanged.add(blockId);
        this.container.dispatchEvent(new CustomEvent('diff-rerender-requested'));
      }
      return;
    }

    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().length > 0) return;

    if (e.target.closest('.diff-note-bar') || e.target.closest('.diff-block-explain')) return;

    const changeBlock = e.target.closest('.diff-change-block');
    if (changeBlock && this.onSelectBlock) {
      if (!changeBlock.classList.contains('is-focused')) {
        this.onSelectBlock(Number(changeBlock.dataset.changeIndex));
      }
      return;
    }

    // Clicking on unchanged code or empty area inside viewer unfocuses the active card
    if (this.onCloseCard && this.container.querySelector('.diff-change-block.is-focused')) {
      this.onCloseCard();
    }
  }

  destroy() {
    this.container.removeEventListener('click', this._handleClick);
    this.container.removeEventListener('input', this._handleInput);
    this.container.removeEventListener('mousedown', this._handleMouseDown);
    this.container.removeEventListener('keydown', this._handleKeyDown);
    this.container.removeEventListener('copy', this._handleCopy);
    this.container.removeEventListener('paste', this._handlePaste);
    this.container.innerHTML = '';
  }
}
