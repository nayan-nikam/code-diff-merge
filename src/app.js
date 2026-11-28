/**
 * Main application controller for Code Diff & Merge.
 * All comparison, merge, undo/redo, clipboard, and export operations run 100% locally in memory.
 */

import { LANGUAGES, DEFAULT_LANGUAGE_ID, getLanguageById } from './config/languages.js';
import { SAMPLE_SNIPPETS } from './config/samples.js';
import { computeDiff } from './engine/diffEngine.js';
import {
  createMergeState,
  setBlockDecision,
  setAllDecisions,
  resetAllDecisions,
  undoDecision,
  redoDecision,
  getMergeStats,
  assembleMergedCode
} from './engine/mergeEngine.js';
import { CodeEditor } from './components/codeEditor.js';
import { DiffViewer } from './components/diffViewer.js';

class CodeDiffMergeApp {
  constructor() {
    this.diffResult = null;
    this.mergeState = null;
    this.activeChangeIndex = -1;
    this.isOutdated = false;
    this.hasManualEdits = false;
    this.lastComparedMain = '';
    this.lastComparedProd = '';
    this._syncingEditorScroll = false;

    this._cacheElements();
    this._populateLanguageSelectors();
    this._initEditors();
    this._initDiffViewer();
    this._bindEvents();
    this._renderInitialState();
  }

  _cacheElements() {
    this.el = {
      statusBadge: document.getElementById('status-badge'),
      sampleSelect: document.getElementById('sample-select'),
      btnSwap: document.getElementById('btn-swap'),
      btnResetAll: document.getElementById('btn-reset-all'),
      btnCompare: document.getElementById('btn-compare'),

      noticeBanner: document.getElementById('notice-banner'),
      noticeText: document.getElementById('notice-text'),
      noticeActions: document.getElementById('notice-actions'),

      langMain: document.getElementById('lang-main'),
      langProd: document.getElementById('lang-prod'),
      btnCopyMain: document.getElementById('btn-copy-main'),
      btnClearMain: document.getElementById('btn-clear-main'),
      btnCopyProd: document.getElementById('btn-copy-prod'),
      btnClearProd: document.getElementById('btn-clear-prod'),

      optIgnoreIndent: document.getElementById('opt-ignore-indent'),
      optIgnoreTrailing: document.getElementById('opt-ignore-trailing'),
      optIgnoreBlank: document.getElementById('opt-ignore-blank'),
      optShowUnchanged: document.getElementById('opt-show-unchanged'),
      optWordDiff: document.getElementById('opt-word-diff'),

      btnPrevChange: document.getElementById('btn-prev-change'),
      btnNextChange: document.getElementById('btn-next-change'),
      changeCounter: document.getElementById('change-counter'),
      jumpChangeSelect: document.getElementById('jump-change-select'),

      btnAllMain: document.getElementById('btn-all-main'),
      btnAllProd: document.getElementById('btn-all-prod'),
      btnResetDecisions: document.getElementById('btn-reset-decisions'),

      statAdded: document.getElementById('stat-added'),
      statDeleted: document.getElementById('stat-deleted'),
      statModified: document.getElementById('stat-modified'),
      statUnchanged: document.getElementById('stat-unchanged'),
      statUnresolved: document.getElementById('stat-unresolved'),

      diffViewerMount: document.getElementById('diff-viewer-mount'),

      mergedLangBadge: document.getElementById('merged-lang-badge'),
      manualEditBadge: document.getElementById('manual-edit-badge'),
      btnUndo: document.getElementById('btn-undo'),
      btnRedo: document.getElementById('btn-redo'),
      btnResetMerged: document.getElementById('btn-reset-merged'),
      btnClearMerged: document.getElementById('btn-clear-merged'),
      btnCopyMerged: document.getElementById('btn-copy-merged'),
      btnDownloadMerged: document.getElementById('btn-download-merged'),

      toastContainer: document.getElementById('toast-container')
    };
  }

  _populateLanguageSelectors() {
    const buildOptions = (selectEl) => {
      selectEl.innerHTML = '';
      for (const lang of LANGUAGES) {
        const opt = document.createElement('option');
        opt.value = lang.id;
        opt.textContent = lang.label;
        selectEl.appendChild(opt);
      }
      selectEl.value = DEFAULT_LANGUAGE_ID;
    };
    buildOptions(this.el.langMain);
    buildOptions(this.el.langProd);
    this._updateMergedLanguageBadge();
  }

  _initEditors() {
    this.mainEditor = new CodeEditor(document.getElementById('editor-main-mount'), {
      language: DEFAULT_LANGUAGE_ID,
      placeholder: 'Paste MAIN branch code here…',
      ariaLabel: 'Main branch source code editor',
      onChange: () => this._handleSourceEdited(),
      onScroll: (top, left) => {
        if (this.diffResult && !this._syncingEditorScroll) {
          this._syncingEditorScroll = true;
          this.prodEditor.setScroll(top, left);
          requestAnimationFrame(() => {
            this._syncingEditorScroll = false;
          });
        }
      }
    });

    this.prodEditor = new CodeEditor(document.getElementById('editor-prod-mount'), {
      language: DEFAULT_LANGUAGE_ID,
      placeholder: 'Paste PRODUCTION branch code here…',
      ariaLabel: 'Production branch source code editor',
      onChange: () => this._handleSourceEdited(),
      onScroll: (top, left) => {
        if (this.diffResult && !this._syncingEditorScroll) {
          this._syncingEditorScroll = true;
          this.mainEditor.setScroll(top, left);
          requestAnimationFrame(() => {
            this._syncingEditorScroll = false;
          });
        }
      }
    });

    this.mergedEditor = new CodeEditor(document.getElementById('editor-merged-mount'), {
      language: DEFAULT_LANGUAGE_ID,
      placeholder: 'Merged output will appear here after running Compare…',
      ariaLabel: 'Merged result code editor',
      onChange: () => {
        if (this.diffResult) {
          this.hasManualEdits = true;
          this.el.manualEditBadge.classList.remove('hidden');
        }
      }
    });
  }

  _initDiffViewer() {
    this.diffViewer = new DiffViewer(this.el.diffViewerMount, {
      onDecision: (blockId, choice, changeIndex) => {
        this._applyBlockDecision(blockId, choice, changeIndex);
      },
      onSelectBlock: (changeIndex) => {
        this.activeChangeIndex = changeIndex;
        this._updateNavigationUI();
        if (this.mergeState) {
          this.diffViewer.updateBlockStates(this.mergeState, this.activeChangeIndex);
        }
      }
    });

    this.el.diffViewerMount.addEventListener('diff-rerender-requested', () => {
      this._renderDiffView();
    });
  }

  _bindEvents() {
    // Dark / Light theme toggle
    const btnTheme = document.getElementById('btn-theme-toggle');
    const iconMoon = document.getElementById('icon-moon');
    const iconSun  = document.getElementById('icon-sun');
    const applyTheme = (dark) => {
      document.documentElement.classList.toggle('dark', dark);
      iconMoon.classList.toggle('hidden', dark);
      iconSun.classList.toggle('hidden', !dark);
      localStorage.setItem('cdm-theme', dark ? 'dark' : 'light');
    };
    // Restore saved preference (default: system preference)
    const saved = localStorage.getItem('cdm-theme');
    const prefersDark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark);
    btnTheme.addEventListener('click', () => {
      applyTheme(!document.documentElement.classList.contains('dark'));
    });

    // Header actions
    this.el.btnCompare.addEventListener('click', () => this.requestCompare());
    this.el.btnSwap.addEventListener('click', () => this.swapSources());
    this.el.btnResetAll.addEventListener('click', () => this.resetWorkspace());
    this.el.sampleSelect.addEventListener('change', (e) => {
      const key = e.target.value;
      if (key && SAMPLE_SNIPPETS[key]) {
        this.loadSample(key);
      }
      e.target.value = '';
    });

    // Language selectors
    this.el.langMain.addEventListener('change', (e) => {
      const langId = e.target.value;
      this.mainEditor.setLanguage(langId);
      this.mergedEditor.setLanguage(langId);
      this._updateMergedLanguageBadge();
    });

    this.el.langProd.addEventListener('change', (e) => {
      this.prodEditor.setLanguage(e.target.value);
    });

    // Source copy/clear
    this.el.btnCopyMain.addEventListener('click', () =>
      this._copyToClipboard(this.mainEditor.getValue(), 'Main code copied to clipboard')
    );
    this.el.btnClearMain.addEventListener('click', () => {
      this.mainEditor.setValue('');
      this._showToast('Main editor cleared');
    });
    this.el.btnCopyProd.addEventListener('click', () =>
      this._copyToClipboard(this.prodEditor.getValue(), 'Production code copied to clipboard')
    );
    this.el.btnClearProd.addEventListener('click', () => {
      this.prodEditor.setValue('');
      this._showToast('Production editor cleared');
    });

    // Diff options
    const recomputeIfActive = () => {
      if (this.diffResult) {
        this._runCompareNow(true);
      }
    };
    this.el.optIgnoreIndent.addEventListener('change', recomputeIfActive);
    this.el.optIgnoreTrailing.addEventListener('change', recomputeIfActive);
    this.el.optIgnoreBlank.addEventListener('change', recomputeIfActive);

    // View-only toggles must NEVER overwrite manual edits in Merged Result
    this.el.optShowUnchanged.addEventListener('change', () => {
      this.diffViewer.resetExpanded();
      this._renderDiffView();
    });
    this.el.optWordDiff.addEventListener('change', () => {
      if (this.diffResult) {
        // Recompute word diffs lazily if toggled on after initial compare
        const mainText = this.lastComparedMain;
        const prodText = this.lastComparedProd;
        const prevDecisions = this.mergeState;
        this.diffResult = computeDiff(mainText, prodText, this._getDiffOptions());
        this.mergeState = prevDecisions;
        this._renderDiffView();
      }
    });

    // Change navigation
    this.el.btnPrevChange.addEventListener('click', () => this.navigateChange(-1));
    this.el.btnNextChange.addEventListener('click', () => this.navigateChange(1));
    this.el.jumpChangeSelect.addEventListener('change', (e) => {
      const idx = Number(e.target.value);
      if (!Number.isNaN(idx)) {
        this.jumpToChange(idx);
      }
    });

    // Bulk merge decisions
    this.el.btnAllMain.addEventListener('click', () => this._applyBulkDecision('main'));
    this.el.btnAllProd.addEventListener('click', () => this._applyBulkDecision('production'));
    this.el.btnResetDecisions.addEventListener('click', () => this._resetMergeDecisions());

    // Merged editor actions
    this.el.btnUndo.addEventListener('click', () => this._handleUndo());
    this.el.btnRedo.addEventListener('click', () => this._handleRedo());
    this.el.btnResetMerged.addEventListener('click', () => {
      if (!this.diffResult || !this.mergeState) return;
      this.hasManualEdits = false;
      this.el.manualEditBadge.classList.add('hidden');
      this._syncMergedOutputFromState();
      this._showToast('Merged result rebuilt from current decisions');
    });
    this.el.btnClearMerged.addEventListener('click', () => {
      this.mergedEditor.setValue('', true);
      if (this.diffResult) {
        this.hasManualEdits = true;
        this.el.manualEditBadge.classList.remove('hidden');
      }
      this._showToast('Merged result cleared');
    });
    this.el.btnCopyMerged.addEventListener('click', () =>
      this._copyToClipboard(this.mergedEditor.getValue(), 'Merged code copied to clipboard')
    );
    this.el.btnDownloadMerged.addEventListener('click', () => this._downloadMergedCode());
  }

  _renderInitialState() {
    this.diffViewer.render(null, null, this._getViewOptions());
    this._updateSummaryAndControls();
  }

  _getDiffOptions() {
    return {
      ignoreIndentation: this.el.optIgnoreIndent.checked,
      ignoreTrailingWhitespace: this.el.optIgnoreTrailing.checked,
      ignoreBlankLines: this.el.optIgnoreBlank.checked,
      wordLevelDiff: this.el.optWordDiff.checked
    };
  }

  _getViewOptions() {
    return {
      showUnchanged: this.el.optShowUnchanged.checked,
      wordLevelDiff: this.el.optWordDiff.checked,
      activeChangeIndex: this.activeChangeIndex
    };
  }

  _handleSourceEdited() {
    if (!this.diffResult) return;
    const currentMain = this.mainEditor.getValue();
    const currentProd = this.prodEditor.getValue();
    const changed = currentMain !== this.lastComparedMain || currentProd !== this.lastComparedProd;
    this.isOutdated = changed;

    if (changed) {
      this._setStatus('Outdated — Re-compare', 'outdated');
      this._showNotice(
        'Source inputs have changed since the last comparison. Existing merged output has been preserved. Click Compare to refresh.',
        [
          {
            label: 'Compare Now',
            primary: true,
            onClick: () => this.requestCompare()
          }
        ]
      );
    } else {
      this._hideNotice();
      this._refreshStatusFromDiff();
    }
  }

  requestCompare() {
    const hasExistingWork =
      this.diffResult &&
      this.mergeState &&
      (getMergeStats(this.mergeState).resolved > 0 || this.hasManualEdits);

    if (hasExistingWork) {
      this._showNotice(
        'Running a fresh comparison will reset your current merge decisions and rebuild the merged output from MAIN. Continue?',
        [
          {
            label: 'Confirm Fresh Compare',
            primary: true,
            onClick: () => {
              this._hideNotice();
              this._runCompareNow(false);
            }
          },
          {
            label: 'Cancel',
            primary: false,
            onClick: () => this._hideNotice()
          }
        ]
      );
      return;
    }

    this._hideNotice();
    this._runCompareNow(false);
  }

  _runCompareNow(preserveManualIfUnchanged) {
    const mainText = this.mainEditor.getValue();
    const prodText = this.prodEditor.getValue();

    this.lastComparedMain = mainText;
    this.lastComparedProd = prodText;
    this.isOutdated = false;
    this.diffViewer.resetExpanded();

    this.diffResult = computeDiff(mainText, prodText, this._getDiffOptions());
    this.mergeState = createMergeState(this.diffResult);
    this.activeChangeIndex = this.diffResult.changeBlocks.length > 0 ? 0 : -1;

    if (!preserveManualIfUnchanged || !this.hasManualEdits) {
      this.hasManualEdits = false;
      this.el.manualEditBadge.classList.add('hidden');
      this._syncMergedOutputFromState();
    }

    this._renderDiffView();
    this._populateJumpSelector();
    this._updateSummaryAndControls();
    this._refreshStatusFromDiff();
  }

  _renderDiffView() {
    this.diffViewer.render(this.diffResult, this.mergeState, this._getViewOptions());
  }

  _applyBlockDecision(blockId, choice, changeIndex) {
    if (!this.diffResult || !this.mergeState) return;
    const nextState = setBlockDecision(this.mergeState, blockId, choice);
    this.activeChangeIndex = changeIndex;

    if (nextState !== this.mergeState) {
      this.mergeState = nextState;
      this.hasManualEdits = false;
      this.el.manualEditBadge.classList.add('hidden');
      this._syncMergedOutputFromState();
    }

    this.diffViewer.updateBlockStates(this.mergeState, this.activeChangeIndex);
    this._updateSummaryAndControls();
  }

  _applyBulkDecision(choice) {
    if (!this.diffResult || !this.mergeState) return;
    const nextState = setAllDecisions(this.mergeState, choice);
    if (nextState !== this.mergeState) {
      this.mergeState = nextState;
      this.hasManualEdits = false;
      this.el.manualEditBadge.classList.add('hidden');
      this._syncMergedOutputFromState();
      this.diffViewer.updateBlockStates(this.mergeState, this.activeChangeIndex);
      this._updateSummaryAndControls();
      this._showToast(
        choice === 'production'
          ? 'Selected Production for all change blocks'
          : 'Selected Main for all change blocks'
      );
    }
  }

  _resetMergeDecisions() {
    if (!this.diffResult || !this.mergeState) return;
    const nextState = resetAllDecisions(this.mergeState);
    if (nextState !== this.mergeState) {
      this.mergeState = nextState;
      this.hasManualEdits = false;
      this.el.manualEditBadge.classList.add('hidden');
      this._syncMergedOutputFromState();
      this.diffViewer.updateBlockStates(this.mergeState, this.activeChangeIndex);
      this._updateSummaryAndControls();
      this._showToast('Merge decisions reset to Main (unresolved)');
    }
  }

  _handleUndo() {
    if (!this.diffResult || !this.mergeState) return;
    const nextState = undoDecision(this.mergeState);
    if (nextState !== this.mergeState) {
      this.mergeState = nextState;
      this.hasManualEdits = false;
      this.el.manualEditBadge.classList.add('hidden');
      this._syncMergedOutputFromState();
      this.diffViewer.updateBlockStates(this.mergeState, this.activeChangeIndex);
      this._updateSummaryAndControls();
    }
  }

  _handleRedo() {
    if (!this.diffResult || !this.mergeState) return;
    const nextState = redoDecision(this.mergeState);
    if (nextState !== this.mergeState) {
      this.mergeState = nextState;
      this.hasManualEdits = false;
      this.el.manualEditBadge.classList.add('hidden');
      this._syncMergedOutputFromState();
      this.diffViewer.updateBlockStates(this.mergeState, this.activeChangeIndex);
      this._updateSummaryAndControls();
    }
  }

  _syncMergedOutputFromState() {
    if (!this.diffResult || !this.mergeState) return;
    const assembled = assembleMergedCode(this.diffResult, this.mergeState.decisions);
    this.mergedEditor.setValue(assembled, true);
  }

  navigateChange(delta) {
    if (!this.diffResult || this.diffResult.changeBlocks.length === 0) return;
    const total = this.diffResult.changeBlocks.length;
    const next = (this.activeChangeIndex + delta + total) % total;
    this.jumpToChange(next);
  }

  jumpToChange(index) {
    if (!this.diffResult || index < 0 || index >= this.diffResult.changeBlocks.length) return;
    this.activeChangeIndex = index;
    this._updateNavigationUI();
    this.diffViewer.updateBlockStates(this.mergeState, this.activeChangeIndex);
    this.diffViewer.scrollToChange(index);
  }

  _populateJumpSelector() {
    const sel = this.el.jumpChangeSelect;
    sel.innerHTML = '';
    if (!this.diffResult || this.diffResult.changeBlocks.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No changes';
      sel.appendChild(opt);
      sel.disabled = true;
      return;
    }

    this.diffResult.changeBlocks.forEach((b, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      const lineRef =
        b.mainLines[0]?.lineNo ?? b.prodLines[0]?.lineNo ?? idx + 1;
      opt.textContent = `#${idx + 1} · ${b.changeType} (line ${lineRef})`;
      sel.appendChild(opt);
    });
    sel.disabled = false;
    sel.value = String(Math.max(0, this.activeChangeIndex));
  }

  _updateNavigationUI() {
    const total = this.diffResult ? this.diffResult.changeBlocks.length : 0;
    const hasChanges = total > 0;
    this.el.btnPrevChange.disabled = !hasChanges;
    this.el.btnNextChange.disabled = !hasChanges;
    this.el.changeCounter.textContent = hasChanges
      ? `${this.activeChangeIndex + 1} of ${total}`
      : '0 of 0';
    if (hasChanges && this.activeChangeIndex >= 0) {
      this.el.jumpChangeSelect.value = String(this.activeChangeIndex);
    }
  }

  _updateSummaryAndControls() {
    const hasDiff = Boolean(this.diffResult);
    const totalChanges = hasDiff ? this.diffResult.changeBlocks.length : 0;
    const mergeStats = this.mergeState
      ? getMergeStats(this.mergeState)
      : { unresolved: 0, canUndo: false, canRedo: false };

    this.el.statAdded.textContent = hasDiff ? String(this.diffResult.stats.addedLines) : '0';
    this.el.statDeleted.textContent = hasDiff ? String(this.diffResult.stats.deletedLines) : '0';
    this.el.statModified.textContent = hasDiff ? String(this.diffResult.stats.modifiedBlocks) : '0';
    this.el.statUnchanged.textContent = hasDiff ? String(this.diffResult.stats.unchangedLines) : '0';
    this.el.statUnresolved.textContent = String(mergeStats.unresolved);

    this.el.btnAllMain.disabled = totalChanges === 0;
    this.el.btnAllProd.disabled = totalChanges === 0;
    this.el.btnResetDecisions.disabled = totalChanges === 0;
    this.el.btnUndo.disabled = !mergeStats.canUndo;
    this.el.btnRedo.disabled = !mergeStats.canRedo;
    this.el.btnResetMerged.disabled = !hasDiff;

    this._updateNavigationUI();
  }

  _refreshStatusFromDiff() {
    if (!this.diffResult) {
      this._setStatus('Ready', 'idle');
      return;
    }
    if (this.diffResult.isEmpty) {
      this._setStatus('Empty inputs', 'idle');
      return;
    }
    if (this.diffResult.isIdentical) {
      this._setStatus('Identical', 'identical');
      return;
    }
    const n = this.diffResult.changeBlocks.length;
    this._setStatus(`Compared · ${n} change${n === 1 ? '' : 's'}`, 'compared');
  }

  _setStatus(label, variant) {
    this.el.statusBadge.textContent = label;
    this.el.statusBadge.className = `status-badge status-${variant}`;
  }

  _showNotice(message, actions = []) {
    this.el.noticeText.textContent = message;
    this.el.noticeActions.innerHTML = '';
    for (const act of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn btn-sm ${act.primary ? 'btn-primary' : 'btn-secondary'}`;
      btn.textContent = act.label;
      btn.addEventListener('click', act.onClick);
      this.el.noticeActions.appendChild(btn);
    }
    this.el.noticeBanner.classList.remove('hidden');
  }

  _hideNotice() {
    this.el.noticeBanner.classList.add('hidden');
  }

  swapSources() {
    const mainVal = this.mainEditor.getValue();
    const prodVal = this.prodEditor.getValue();
    const mainLang = this.el.langMain.value;
    const prodLang = this.el.langProd.value;

    this.mainEditor.setValue(prodVal, true);
    this.prodEditor.setValue(mainVal, true);

    this.el.langMain.value = prodLang;
    this.el.langProd.value = mainLang;
    this.mainEditor.setLanguage(prodLang);
    this.prodEditor.setLanguage(mainLang);
    this.mergedEditor.setLanguage(prodLang);
    this._updateMergedLanguageBadge();

    if (this.diffResult) {
      this._handleSourceEdited();
    }
    this._showToast('Swapped Main and Production inputs');
  }

  resetWorkspace() {
    this.mainEditor.setValue('', true);
    this.prodEditor.setValue('', true);
    this.mergedEditor.setValue('', true);
    this.diffResult = null;
    this.mergeState = null;
    this.activeChangeIndex = -1;
    this.isOutdated = false;
    this.hasManualEdits = false;
    this.lastComparedMain = '';
    this.lastComparedProd = '';
    this.el.manualEditBadge.classList.add('hidden');
    this._hideNotice();
    this.diffViewer.resetExpanded();
    this.diffViewer.render(null, null, this._getViewOptions());
    this._populateJumpSelector();
    this._updateSummaryAndControls();
    this._setStatus('Ready', 'idle');
    this._showToast('Workspace reset');
  }

  loadSample(key) {
    const sample = SAMPLE_SNIPPETS[key];
    if (!sample) return;

    this.el.langMain.value = sample.language;
    this.el.langProd.value = sample.language;
    this.mainEditor.setLanguage(sample.language);
    this.prodEditor.setLanguage(sample.language);
    this.mergedEditor.setLanguage(sample.language);
    this._updateMergedLanguageBadge();

    this.mainEditor.setValue(sample.main, true);
    this.prodEditor.setValue(sample.production, true);
    this._hideNotice();
    this._runCompareNow(false);
    this._showToast(`Loaded sample: ${sample.label}`);
  }

  _updateMergedLanguageBadge() {
    const lang = getLanguageById(this.el.langMain.value);
    this.el.mergedLangBadge.textContent = `${lang.label} (${lang.extension})`;
  }

  async _copyToClipboard(text, successMsg) {
    if (!text) {
      this._showToast('Nothing to copy', 'error');
      return;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const tmp = document.createElement('textarea');
        tmp.value = text;
        tmp.style.position = 'fixed';
        tmp.style.opacity = '0';
        document.body.appendChild(tmp);
        tmp.select();
        const ok = document.execCommand('copy');
        tmp.remove();
        if (!ok) throw new Error('Clipboard command failed');
      }
      this._showToast(successMsg, 'success');
    } catch {
      this._showToast('Unable to copy to clipboard. Check browser permissions.', 'error');
    }
  }

  _downloadMergedCode() {
    const content = this.mergedEditor.getValue();
    if (!content) {
      this._showToast('Merged result is empty — nothing to download', 'error');
      return;
    }
    const lang = getLanguageById(this.el.langMain.value);
    const filename = `merged-result${lang.extension}`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this._showToast(`Downloaded ${filename}`, 'success');
  }

  _showToast(message, variant = 'default') {
    const toast = document.createElement('div');
    toast.className = `toast ${variant === 'success' ? 'toast-success' : variant === 'error' ? 'toast-error' : ''}`;
    toast.textContent = message;
    this.el.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 2600);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__codeDiffMergeApp = new CodeDiffMergeApp();
});
