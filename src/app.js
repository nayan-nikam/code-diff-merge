/**
 * Main application controller for Code Diff & Merge.
 * All comparison, merge, undo/redo, clipboard, and export operations run 100% locally in memory.
 */

import {
  LANGUAGES,
  DEFAULT_LANGUAGE_ID,
  getLanguageById,
  detectLanguageFromFilename
} from './config/languages.js';
import { SAMPLE_SNIPPETS } from './config/samples.js';
import {
  DEFAULT_IGNORE_RULE_PRESETS,
  computeDiff,
  computeThreeWayDiff,
  generateUnifiedPatch
} from './engine/diffEngine.js';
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
import { applyTextTransform } from './engine/textTransforms.js';
import { buildHtmlDiffReport } from './engine/reportExporter.js';
import { analyzeChanges } from './engine/changeAnalyzer.js';
import { escapeHtml } from './engine/syntaxHighlighter.js';
import { detectFileSide, pairUploadedFiles } from './engine/fileSideDetector.js';
import { CodeEditor } from './components/codeEditor.js';
import { DiffViewer } from './components/diffViewer.js';
import { JsonDiffView } from './components/jsonDiffView.js';
import { CsvDiffView } from './components/csvDiffView.js';
import { ImageDiffView } from './components/imageDiffView.js';
import { FolderDiffView } from './components/folderDiffView.js';

class CodeDiffMergeApp {
  constructor() {
    this.diffResult = null;
    this.mergeState = null;
    this.activeChangeIndex = -1;
    this.isOutdated = false;
    this.hasManualEdits = false;
    this.lastComparedMain = '';
    this.lastComparedProd = '';
    this.lastComparedBase = '';
    this._syncingEditorScroll = false;

    this.viewMode = 'split';
    this.precision = 'word';
    this.realtimeEnabled = false;
    this.threeWayEnabled = false;
    this._realtimeTimer = null;
    this.customIgnoreRules = DEFAULT_IGNORE_RULE_PRESETS.map((r) => ({ ...r }));
    this.baseFileName = '';
    this.mainFileName = '';
    this.prodFileName = '';
    this.activeMode = 'text';
    this.notesMap = {};
    this.sessionHistory = [];

    this._cacheElements();
    this._populateLanguageSelectors();
    this._initEditors();
    this._initDiffViewer();
    this._initPhase2Modes();
    this._renderIgnoreRulesModal();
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
      btnHistory: document.getElementById('btn-history'),
      historyCount: document.getElementById('history-count'),
      btnShortcuts: document.getElementById('btn-shortcuts'),

      noticeBanner: document.getElementById('notice-banner'),
      noticeText: document.getElementById('notice-text'),
      noticeActions: document.getElementById('notice-actions'),

      sourceSection: document.getElementById('source-section'),
      workbenchMain: document.getElementById('workbench-main'),
      editorGrid: document.getElementById('editor-grid'),
      panelBase: document.getElementById('panel-base'),
      langBase: document.getElementById('lang-base'),
      fileInputBase: document.getElementById('file-input-base'),
      btnUploadBase: document.getElementById('btn-upload-base'),
      fileLabelBase: document.getElementById('file-label-base'),
      btnCopyBase: document.getElementById('btn-copy-base'),
      btnClearBase: document.getElementById('btn-clear-base'),
      langMain: document.getElementById('lang-main'),
      langProd: document.getElementById('lang-prod'),
      transformMain: document.getElementById('transform-main'),
      transformProd: document.getElementById('transform-prod'),
      fileInputMain: document.getElementById('file-input-main'),
      fileInputProd: document.getElementById('file-input-prod'),
      btnUploadMain: document.getElementById('btn-upload-main'),
      btnUploadProd: document.getElementById('btn-upload-prod'),
      fileLabelMain: document.getElementById('file-label-main'),
      fileLabelProd: document.getElementById('file-label-prod'),
      btnCopyMain: document.getElementById('btn-copy-main'),
      btnClearMain: document.getElementById('btn-clear-main'),
      btnCopyProd: document.getElementById('btn-copy-prod'),
      btnClearProd: document.getElementById('btn-clear-prod'),

      btnViewSplit: document.getElementById('btn-view-split'),
      btnViewUnified: document.getElementById('btn-view-unified'),
      optPrecision: document.getElementById('opt-precision'),
      optRealtime: document.getElementById('opt-realtime'),
      optThreeWay: document.getElementById('opt-three-way'),

      optIgnoreIndent: document.getElementById('opt-ignore-indent'),
      optIgnoreTrailing: document.getElementById('opt-ignore-trailing'),
      optIgnoreBlank: document.getElementById('opt-ignore-blank'),
      optIgnoreCase: document.getElementById('opt-ignore-case'),
      optShowUnchanged: document.getElementById('opt-show-unchanged'),
      optWordDiff: document.getElementById('opt-word-diff'),
      optLineWrap: document.getElementById('opt-line-wrap'),
      optCollapseInputs: document.getElementById('opt-collapse-inputs'),
      btnIgnoreRules: document.getElementById('btn-ignore-rules'),
      ignoreRulesCount: document.getElementById('ignore-rules-count'),

      btnPrevChange: document.getElementById('btn-prev-change'),
      btnNextChange: document.getElementById('btn-next-change'),
      changeCounter: document.getElementById('change-counter'),

      textWorkbench: document.querySelector('.text-workbench'),
      diffSidebar: document.getElementById('diff-sidebar'),
      btnToggleSidebar: document.getElementById('btn-toggle-sidebar'),
      btnExpandSidebar: document.getElementById('btn-expand-sidebar'),
      btnSidebarTools: document.getElementById('btn-sidebar-tools'),
      btnSidebarHistory: document.getElementById('btn-sidebar-history'),
      sidebarHistoryCount: document.getElementById('sidebar-history-count'),
      sidebarTabTools: document.getElementById('sidebar-tab-tools'),
      sidebarTabHistory: document.getElementById('sidebar-tab-history'),
      sidebarHistoryList: document.getElementById('sidebar-history-list'),
      btnSidebarClearHistory: document.getElementById('btn-sidebar-clear-history'),
      optHideWhitespace: document.getElementById('opt-hide-whitespace'),
      btnToggleWsDetails: document.getElementById('btn-toggle-ws-details'),
      wsDetailsBox: document.getElementById('ws-details-box'),
      optHideUnchanged: document.getElementById('opt-hide-unchanged'),
      optSidebarSyntax: document.getElementById('opt-sidebar-syntax'),
      btnSidebarTransforms: document.getElementById('btn-sidebar-transforms'),
      sidebarTransformsBox: document.getElementById('sidebar-transforms-box'),
      sidebarTransformTarget: document.getElementById('sidebar-transform-target'),
      btnSidebarSwap: document.getElementById('btn-sidebar-swap'),
      btnSidebarReset: document.getElementById('btn-sidebar-reset'),
      btnGotoFirstChange: document.getElementById('btn-goto-first-change'),
      btnEditInput: document.getElementById('btn-edit-input'),
      btnCompareInline: document.getElementById('btn-compare-inline'),
      btnExportMenu: document.getElementById('btn-export-menu'),
      exportDropdownMenu: document.getElementById('export-dropdown-menu'),

      btnResetDecisions: document.getElementById('btn-reset-decisions'),
      btnExplainChanges: document.getElementById('btn-explain-changes'),
      btnExportPatch: document.getElementById('btn-export-patch'),
      btnExportReport: document.getElementById('btn-export-report'),

      statAdded: document.getElementById('stat-added'),
      statDeleted: document.getElementById('stat-deleted'),
      statModified: document.getElementById('stat-modified'),
      statUnchanged: document.getElementById('stat-unchanged'),
      statUnresolved: document.getElementById('stat-unresolved'),

      diffViewerMount: document.getElementById('diff-viewer-mount'),
      diffMinimap: document.getElementById('diff-minimap'),

      mergedSection: document.getElementById('merged-section'),
      mergedHeaderBar: document.getElementById('merged-header-bar'),
      mergedChevron: document.getElementById('merged-chevron'),
      btnToggleMerged: document.getElementById('btn-toggle-merged'),
      mergedLangBadge: document.getElementById('merged-lang-badge'),
      manualEditBadge: document.getElementById('manual-edit-badge'),
      btnUndo: document.getElementById('btn-undo'),
      btnRedo: document.getElementById('btn-redo'),
      btnResetMerged: document.getElementById('btn-reset-merged'),
      btnClearMerged: document.getElementById('btn-clear-merged'),
      btnCopyMerged: document.getElementById('btn-copy-merged'),
      btnDownloadMerged: document.getElementById('btn-download-merged'),

      modalIgnoreRules: document.getElementById('modal-ignore-rules'),
      ignorePresetsList: document.getElementById('ignore-presets-list'),
      ignoreCustomList: document.getElementById('ignore-custom-list'),
      newRuleLabel: document.getElementById('new-rule-label'),
      newRulePattern: document.getElementById('new-rule-pattern'),
      newRuleRegex: document.getElementById('new-rule-regex'),
      newRuleCase: document.getElementById('new-rule-case'),
      btnAddIgnoreRule: document.getElementById('btn-add-ignore-rule'),
      newRuleError: document.getElementById('new-rule-error'),
      btnApplyIgnoreRules: document.getElementById('btn-apply-ignore-rules'),

      modalExplainChanges: document.getElementById('modal-explain-changes'),
      explainChangesBody: document.getElementById('explain-changes-body'),
      modalHistory: document.getElementById('modal-history'),
      historyList: document.getElementById('history-list'),
      btnClearHistory: document.getElementById('btn-clear-history'),
      modalShortcuts: document.getElementById('modal-shortcuts'),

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
    buildOptions(this.el.langBase);
    buildOptions(this.el.langMain);
    buildOptions(this.el.langProd);
    buildOptions(this.el.optSidebarSyntax);
    this._updateMergedLanguageBadge();
  }

  _initEditors() {
    this.baseEditor = new CodeEditor(document.getElementById('editor-base-mount'), {
      language: DEFAULT_LANGUAGE_ID,
      placeholder: 'Paste or drop BASE (Common Ancestor) code here…',
      ariaLabel: 'Base common ancestor source code editor',
      onChange: () => this._handleSourceEdited(),
      onFileDrop: (text, filename) => this._loadFileIntoSide('base', text, filename)
    });

    this.mainEditor = new CodeEditor(document.getElementById('editor-main-mount'), {
      language: DEFAULT_LANGUAGE_ID,
      placeholder: 'Paste or drop MAIN branch code here…',
      ariaLabel: 'Main branch source code editor',
      onChange: () => this._handleSourceEdited(),
      onFilesDrop: (files) => this._handleSmartFiles('main', files),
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
      placeholder: 'Paste or drop PRODUCTION branch code here…',
      ariaLabel: 'Production branch source code editor',
      onChange: () => this._handleSourceEdited(),
      onFilesDrop: (files) => this._handleSmartFiles('production', files),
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
        this._focusChangeBlock(changeIndex, false);
      },
      onCloseCard: () => {
        this._unfocusChangeBlock();
      },
      onNavigateChange: (delta) => {
        this.navigateChange(delta);
      },
      onNoteChange: (blockId, note) => {
        if (note && note.trim()) {
          this.notesMap[blockId] = note;
        } else {
          delete this.notesMap[blockId];
        }
        const btn = this.el.diffViewerMount.querySelector(
          `[data-action="toggle-note"][data-block-id="${blockId}"]`
        );
        if (btn) {
          const hasNote = Boolean(this.notesMap[blockId]);
          btn.classList.toggle('has-note', hasNote);
          btn.textContent = hasNote ? 'Note ✓' : '+ Note';
        }
      },
      onGetSideText: (side) => {
        return side === 'production'
          ? this.lastComparedProd ?? this.prodEditor.getValue()
          : this.lastComparedMain ?? this.mainEditor.getValue();
      },
      onCopySide: (side) => {
        const isProd = side === 'production';
        const text = isProd
          ? this.lastComparedProd ?? this.prodEditor.getValue()
          : this.lastComparedMain ?? this.mainEditor.getValue();
        this._copyToClipboard(
          text,
          isProd ? 'Copied PRODUCTION code' : 'Copied MAIN code'
        );
      },
      onPasteSide: (side, text) => {
        const isProd = side === 'production';
        if (isProd) {
          this.prodEditor.setValue(text, true);
        } else {
          this.mainEditor.setValue(text, true);
        }
        this._runCompareNow(false);
        this._showToast(
          isProd ? 'Pasted into PRODUCTION and updated diff' : 'Pasted into MAIN and updated diff'
        );
      }
    });

    this.el.diffViewerMount.addEventListener('diff-rerender-requested', () => {
      this._renderDiffView();
    });
  }

  _initPhase2Modes() {
    const toast = (msg, variant) => this._showToast(msg, variant);
    this.jsonView = new JsonDiffView(document.getElementById('mode-json'), { onToast: toast });
    this.csvView = new CsvDiffView(document.getElementById('mode-csv'), { onToast: toast });
    this.imageView = new ImageDiffView(document.getElementById('mode-image'), { onToast: toast });
    this.folderView = new FolderDiffView(document.getElementById('mode-folder'), {
      onToast: toast,
      onOpenInTextDiff: ({ path, mainText, prodText }) => {
        this._switchMode('text');
        const detected = detectLanguageFromFilename(path) || 'plaintext';
        this.mainFileName = path;
        this.prodFileName = path;
        this._updateFileBadges();
        this.el.langMain.value = detected;
        this.el.langProd.value = detected;
        this.el.optSidebarSyntax.value = detected;
        this.mainEditor.setLanguage(detected);
        this.prodEditor.setLanguage(detected);
        this.mergedEditor.setLanguage(detected);
        this._updateMergedLanguageBadge();
        this.mainEditor.setValue(mainText, true);
        this.prodEditor.setValue(prodText, true);
        this._hideNotice();
        this._runCompareNow(false);
        this._showToast(`Opened ${path} in Text / Code diff`, 'success');
      }
    });
  }

  _requestCompareActiveMode() {
    if (this.activeMode === 'json') {
      this.jsonDiffView.compare();
    } else if (this.activeMode === 'csv') {
      this.csvDiffView.compare();
    } else if (this.activeMode === 'image') {
      this.imageDiffView.compare();
    } else if (this.activeMode === 'folder') {
      this.folderDiffView.compareFolders();
    } else {
      this.requestCompare();
    }
  }

  _swapActiveMode() {
    if (this.activeMode === 'json') {
      this.jsonDiffView.swap();
    } else if (this.activeMode === 'csv') {
      this.csvDiffView.swap();
    } else if (this.activeMode === 'image') {
      this.imageDiffView.swap();
    } else if (this.activeMode === 'folder') {
      this.folderDiffView.swap();
    } else {
      this.swapSources();
    }
  }

  _resetActiveMode() {
    if (this.activeMode === 'json') {
      this.jsonDiffView.clear();
      this._showToast('JSON workspace cleared');
    } else if (this.activeMode === 'csv') {
      this.csvDiffView.clear();
      this._showToast('Document workspace cleared');
    } else if (this.activeMode === 'image') {
      this.imageDiffView.clear();
      this._showToast('Image workspace cleared');
    } else if (this.activeMode === 'folder') {
      this.folderDiffView.clear();
      this._showToast('Folder workspace cleared');
    } else {
      this.resetWorkspace();
    }
  }

  _switchMode(mode) {
    this.activeMode = mode;
    document.querySelectorAll('.mode-tab').forEach((tab) => {
      const isActive = tab.dataset.mode === mode;
      tab.classList.toggle('is-active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
    });
    document.querySelectorAll('.mode-view').forEach((view) => {
      view.classList.toggle('hidden', view.id !== `mode-${mode}`);
    });
  }

  _bindEvents() {
    // Dark / Light theme toggle (theme preference only, never user source code)
    const btnTheme = document.getElementById('btn-theme-toggle');
    const iconMoon = document.getElementById('icon-moon');
    const iconSun = document.getElementById('icon-sun');
    const applyTheme = (dark) => {
      document.documentElement.classList.toggle('dark', dark);
      iconMoon.classList.toggle('hidden', dark);
      iconSun.classList.toggle('hidden', !dark);
      localStorage.setItem('cdm-theme', dark ? 'dark' : 'light');
    };
    const saved = localStorage.getItem('cdm-theme');
    const prefersDark = saved
      ? saved === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark);
    btnTheme.addEventListener('click', () => {
      applyTheme(!document.documentElement.classList.contains('dark'));
    });

    // Top mode tabs
    document.querySelectorAll('.mode-tab').forEach((tab) => {
      tab.addEventListener('click', () => this._switchMode(tab.dataset.mode));
    });

    // Header & Inline Compare actions
    this.el.btnCompare.addEventListener('click', () => this._requestCompareActiveMode());
    if (this.el.btnCompareInline) {
      this.el.btnCompareInline.addEventListener('click', () => this.requestCompare());
    }
    this.el.btnSwap.addEventListener('click', () => this._swapActiveMode());
    this.el.btnResetAll.addEventListener('click', () => this._resetActiveMode());
    this.el.sampleSelect.addEventListener('change', (e) => {
      const key = e.target.value;
      if (key && SAMPLE_SNIPPETS[key]) {
        if (this.activeMode !== 'text') this._switchMode('text');
        this.loadSample(key);
      }
      e.target.value = '';
    });

    // Language selectors
    this.el.langBase.addEventListener('change', (e) => {
      this.baseEditor.setLanguage(e.target.value);
    });

    this.el.langMain.addEventListener('change', (e) => {
      const langId = e.target.value;
      this.el.optSidebarSyntax.value = langId;
      this.mainEditor.setLanguage(langId);
      this.mergedEditor.setLanguage(langId);
      this._updateMergedLanguageBadge();
    });

    this.el.langProd.addEventListener('change', (e) => {
      this.prodEditor.setLanguage(e.target.value);
    });

    this.el.optSidebarSyntax.addEventListener('change', (e) => {
      const langId = e.target.value;
      this.el.langBase.value = langId;
      this.el.langMain.value = langId;
      this.el.langProd.value = langId;
      this.baseEditor.setLanguage(langId);
      this.mainEditor.setLanguage(langId);
      this.prodEditor.setLanguage(langId);
      this.mergedEditor.setLanguage(langId);
      this._updateMergedLanguageBadge();
    });

    // Transforms
    this.el.transformMain.addEventListener('change', (e) => {
      const id = e.target.value;
      e.target.value = '';
      if (id) this._applyTransformToSide('main', id);
    });
    this.el.transformProd.addEventListener('change', (e) => {
      const id = e.target.value;
      e.target.value = '';
      if (id) this._applyTransformToSide('production', id);
    });

    // File upload buttons (support multi-select 1 or 2 files)
    this.el.fileInputMain.multiple = true;
    this.el.fileInputProd.multiple = true;
    this.el.btnUploadBase.addEventListener('click', () => this.el.fileInputBase.click());
    this.el.btnUploadMain.addEventListener('click', () => this.el.fileInputMain.click());
    this.el.btnUploadProd.addEventListener('click', () => this.el.fileInputProd.click());
    this.el.fileInputBase.addEventListener('change', (e) => this._handleFileInputChange('base', e));
    this.el.fileInputMain.addEventListener('change', (e) => this._handleFileInputChange('main', e));
    this.el.fileInputProd.addEventListener('change', (e) => this._handleFileInputChange('production', e));

    // Source copy/clear
    this.el.btnCopyBase.addEventListener('click', () =>
      this._copyToClipboard(this.baseEditor.getValue(), 'Base code copied to clipboard')
    );
    this.el.btnClearBase.addEventListener('click', () => {
      this.baseFileName = '';
      this._updateFileBadges();
      this.baseEditor.setValue('');
      this._showToast('Base editor cleared');
    });
    this.el.btnCopyMain.addEventListener('click', () =>
      this._copyToClipboard(this.mainEditor.getValue(), 'Main code copied to clipboard')
    );
    this.el.btnClearMain.addEventListener('click', () => {
      this.mainFileName = '';
      this._updateFileBadges();
      this.mainEditor.setValue('');
      this._showToast('Main editor cleared');
    });
    this.el.btnCopyProd.addEventListener('click', () =>
      this._copyToClipboard(this.prodEditor.getValue(), 'Production code copied to clipboard')
    );
    this.el.btnClearProd.addEventListener('click', () => {
      this.prodFileName = '';
      this._updateFileBadges();
      this.prodEditor.setValue('');
      this._showToast('Production editor cleared');
    });

    // View mode (Split / Unified)
    this.el.btnViewSplit.addEventListener('click', () => this._setViewMode('split'));
    this.el.btnViewUnified.addEventListener('click', () => this._setViewMode('unified'));

    // Precision & Word-level diff sync
    this.el.optPrecision.addEventListener('change', (e) => {
      this.precision = e.target.value;
      this.el.optWordDiff.checked = this.precision !== 'line';
      this._recomputeInlinePrecision();
    });

    this.el.optWordDiff.addEventListener('change', () => {
      if (this.el.optWordDiff.checked) {
        if (this.precision === 'line') {
          this.precision = 'word';
          this.el.optPrecision.value = 'word';
        }
      } else {
        this.precision = 'line';
        this.el.optPrecision.value = 'line';
      }
      this._recomputeInlinePrecision();
    });

    this.el.optRealtime.addEventListener('change', (e) => {
      this.realtimeEnabled = e.target.checked;
      if (this.el.workbenchMain) {
        this.el.workbenchMain.classList.toggle('is-realtime', this.realtimeEnabled);
      }
      if (this.realtimeEnabled) {
        this._scheduleRealtimeDiff();
      } else if (this._realtimeTimer) {
        clearTimeout(this._realtimeTimer);
        this._realtimeTimer = null;
      }
    });

    this.el.optThreeWay.addEventListener('change', (e) => {
      this._setThreeWayMode(e.target.checked);
      if (this.diffResult) {
        this._runCompareNow(true);
      }
    });

    // Diff options
    const syncHideWhitespaceSwitch = () => {
      this.el.optHideWhitespace.checked =
        this.el.optIgnoreIndent.checked && this.el.optIgnoreTrailing.checked;
    };
    const recomputeIfActive = () => {
      syncHideWhitespaceSwitch();
      if (this.diffResult) {
        this._runCompareNow(true);
      }
    };
    this.el.optHideWhitespace.addEventListener('change', () => {
      const hideWs = this.el.optHideWhitespace.checked;
      this.el.optIgnoreIndent.checked = hideWs;
      this.el.optIgnoreTrailing.checked = hideWs;
      if (this.diffResult) {
        this._runCompareNow(true);
      }
    });
    this.el.btnToggleWsDetails.addEventListener('click', () => {
      const isOpen = !this.el.wsDetailsBox.classList.contains('hidden');
      this.el.wsDetailsBox.classList.toggle('hidden', isOpen);
      this.el.btnToggleWsDetails.setAttribute('aria-expanded', String(!isOpen));
      this.el.btnToggleWsDetails.textContent = isOpen ? '▾' : '▴';
    });

    this.el.optIgnoreIndent.addEventListener('change', recomputeIfActive);
    this.el.optIgnoreTrailing.addEventListener('change', recomputeIfActive);
    this.el.optIgnoreBlank.addEventListener('change', recomputeIfActive);
    this.el.optIgnoreCase.addEventListener('change', recomputeIfActive);

    // View-only toggles must NEVER overwrite manual edits in Merged Result
    this.el.optShowUnchanged.addEventListener('change', () => {
      this.el.optHideUnchanged.checked = !this.el.optShowUnchanged.checked;
      this.diffViewer.resetExpanded();
      this._renderDiffView();
    });
    this.el.optHideUnchanged.addEventListener('change', () => {
      this.el.optShowUnchanged.checked = !this.el.optHideUnchanged.checked;
      this.diffViewer.resetExpanded();
      this._renderDiffView();
    });
    this.el.optLineWrap.addEventListener('change', () => {
      const wrap = this.el.optLineWrap.checked;
      this.baseEditor.setLineWrap(wrap);
      this.mainEditor.setLineWrap(wrap);
      this.prodEditor.setLineWrap(wrap);
      this.mergedEditor.setLineWrap(wrap);
      this._renderDiffView();
    });

    this.el.optCollapseInputs.addEventListener('change', () => {
      this._setInputsCollapsed(this.el.optCollapseInputs.checked);
    });
    this.el.btnEditInput.addEventListener('click', () => {
      this._setInputsCollapsed(false);
      if (this.el.workbenchMain && this.el.workbenchMain.classList.contains('has-diff')) {
        const isEditing = this.el.workbenchMain.classList.toggle('is-editing-inputs');
        this.el.btnEditInput.textContent = isEditing ? 'Back to diff' : 'Edit input';
        if (isEditing) {
          this.el.sourceSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
          this.mainEditor.focus();
        }
      } else {
        this.el.sourceSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        this.mainEditor.focus();
      }
    });

    // Left Sidebar controls & Tabs
    this.el.btnToggleSidebar.addEventListener('click', () => {
      this._setSidebarCollapsed(true);
    });
    if (this.el.btnExpandSidebar) {
      this.el.btnExpandSidebar.addEventListener('click', () => {
        this._setSidebarCollapsed(false);
      });
    }
    this.el.btnSidebarTools.addEventListener('click', () => this._switchSidebarTab('tools'));
    this.el.btnSidebarHistory.addEventListener('click', () => this._switchSidebarTab('history'));
    this.el.btnSidebarClearHistory.addEventListener('click', () => {
      this.sessionHistory = [];
      this._updateHistoryBadge();
      this._renderHistoryList();
      this._showToast('Session history cleared');
    });
    this.el.btnSidebarTransforms.addEventListener('click', () => {
      const isOpen = !this.el.sidebarTransformsBox.classList.contains('hidden');
      this.el.sidebarTransformsBox.classList.toggle('hidden', isOpen);
      this.el.btnSidebarTransforms.setAttribute('aria-expanded', String(!isOpen));
    });
    document.querySelectorAll('[data-sidebar-transform]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const transformId = btn.dataset.sidebarTransform;
        const target = this.el.sidebarTransformTarget.value;
        if (target === 'both') {
          this._applyTransformToSide('main', transformId);
          this._applyTransformToSide('production', transformId);
        } else {
          this._applyTransformToSide(target, transformId);
        }
      });
    });
    this.el.btnSidebarSwap.addEventListener('click', () => this.swapSources());
    this.el.btnSidebarReset.addEventListener('click', () => this.resetWorkspace());
    this.el.btnGotoFirstChange.addEventListener('click', () => this.jumpToChange(0));

    // Export dropdown menu
    this.el.btnExportMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = !this.el.exportDropdownMenu.classList.contains('hidden');
      this.el.exportDropdownMenu.classList.toggle('hidden', isOpen);
      this.el.btnExportMenu.setAttribute('aria-expanded', String(!isOpen));
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.dropdown-wrap')) {
        this.el.exportDropdownMenu.classList.add('hidden');
        this.el.btnExportMenu.setAttribute('aria-expanded', 'false');
      }
      if (
        this.activeMode === 'text' &&
        this.activeChangeIndex !== -1 &&
        !e.target.closest('.diff-change-block') &&
        !e.target.closest('.diff-minimap') &&
        !e.target.closest('.nav-group') &&
        !e.target.closest('#btn-goto-first-change') &&
        !e.target.closest('.modal-backdrop') &&
        !e.target.closest('#diff-sidebar')
      ) {
        this._unfocusChangeBlock();
      }
    });

    // Custom Ignore Rules modal
    this.el.btnIgnoreRules.addEventListener('click', () => {
      this._renderIgnoreRulesModal();
      this._openModal(this.el.modalIgnoreRules);
    });
    this.el.btnAddIgnoreRule.addEventListener('click', () => this._addCustomIgnoreRule());
    this.el.btnApplyIgnoreRules.addEventListener('click', () => {
      this._closeModal(this.el.modalIgnoreRules);
      this._updateIgnoreRulesBadge();
      if (this.diffResult) this._runCompareNow(true);
    });

    // Modal close handlers
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const modal = document.getElementById(btn.dataset.closeModal);
        if (modal) this._closeModal(modal);
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) this._closeModal(backdrop);
      });
    });

    // Change navigation
    this.el.btnPrevChange.addEventListener('click', () => this.navigateChange(-1));
    this.el.btnNextChange.addEventListener('click', () => this.navigateChange(1));

    // Bulk merge decisions & exports
    this.el.btnResetDecisions.addEventListener('click', () => this._resetMergeDecisions());
    this.el.btnExplainChanges.addEventListener('click', () => this._openExplainChangesModal());
    this.el.btnExportPatch.addEventListener('click', () => this._exportPatchFile());
    this.el.btnExportReport.addEventListener('click', () => this._exportHtmlReport());

    // Session History & Keyboard Shortcuts modals
    if (this.el.btnHistory) {
      this.el.btnHistory.addEventListener('click', () => this._openHistoryModal());
    }
    this.el.btnClearHistory.addEventListener('click', () => {
      this.sessionHistory = [];
      this._updateHistoryBadge();
      this._renderHistoryList();
      this._showToast('Session history cleared');
    });
    this.el.btnShortcuts.addEventListener('click', () => this._openModal(this.el.modalShortcuts));
    this._bindKeyboardShortcuts();

    // Merged Result Minimize / Expand Drawer
    if (this.el.mergedHeaderBar) {
      this.el.mergedHeaderBar.addEventListener('click', (e) => {
        if (e.target.closest('button') && !e.target.closest('#btn-toggle-merged')) return;
        this._toggleMergedExpanded();
      });
      this.el.mergedHeaderBar.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target === this.el.mergedHeaderBar) {
          e.preventDefault();
          this._toggleMergedExpanded();
        }
      });
    }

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
    this._updateIgnoreRulesBadge();
    this._updateHistoryBadge();
    this._switchSidebarTab('history');
    this.diffViewer.render(null, null, this._getViewOptions());
    this._renderMinimap();
    this._updateSummaryAndControls();
  }

  _setSidebarCollapsed(collapsed) {
    this.el.diffSidebar.classList.toggle('is-collapsed', collapsed);
    if (this.el.btnExpandSidebar) {
      this.el.btnExpandSidebar.classList.toggle('hidden', !collapsed);
    }
  }

  _setThreeWayMode(enabled) {
    this.threeWayEnabled = Boolean(enabled);
    this.el.panelBase.classList.toggle('hidden', !this.threeWayEnabled);
    this.el.editorGrid.classList.toggle('is-three-way', this.threeWayEnabled);
    if (this.threeWayEnabled && !this.baseEditor.getValue()) {
      this.baseEditor.setLanguage(this.el.langMain.value);
      this.el.langBase.value = this.el.langMain.value;
    }
  }

  _setViewMode(mode) {
    this.viewMode = mode === 'unified' ? 'unified' : 'split';
    this.el.btnViewSplit.classList.toggle('is-active', this.viewMode === 'split');
    this.el.btnViewSplit.setAttribute('aria-pressed', String(this.viewMode === 'split'));
    this.el.btnViewUnified.classList.toggle('is-active', this.viewMode === 'unified');
    this.el.btnViewUnified.setAttribute('aria-pressed', String(this.viewMode === 'unified'));
    this._renderDiffView();
  }

  _recomputeInlinePrecision() {
    if (!this.diffResult) return;
    const prevDecisions = this.mergeState;
    this.diffResult = this.threeWayEnabled
      ? computeThreeWayDiff(
          this.lastComparedBase,
          this.lastComparedMain,
          this.lastComparedProd,
          this._getDiffOptions()
        )
      : computeDiff(this.lastComparedMain, this.lastComparedProd, this._getDiffOptions());
    this.mergeState = prevDecisions;
    this._renderDiffView();
  }

  _getDiffOptions() {
    return {
      ignoreIndentation: this.el.optIgnoreIndent.checked,
      ignoreTrailingWhitespace: this.el.optIgnoreTrailing.checked,
      ignoreBlankLines: this.el.optIgnoreBlank.checked,
      ignoreCase: this.el.optIgnoreCase.checked,
      wordLevelDiff: this.precision !== 'line',
      precision: this.precision,
      customIgnoreRules: this.customIgnoreRules
    };
  }

  _getViewOptions() {
    return {
      viewMode: this.viewMode,
      showUnchanged: this.el.optShowUnchanged.checked,
      wordLevelDiff: this.precision !== 'line',
      lineWrap: this.el.optLineWrap.checked,
      activeChangeIndex: this.activeChangeIndex,
      notesMap: this.notesMap
    };
  }

  async _handleFileInputChange(side, event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;
    await this._handleSmartFiles(side, files);
  }

  async _handleSmartFiles(side, files) {
    if (!files || files.length === 0) return;

    if (files.length >= 2 && side !== 'base') {
      const { main, production, reason } = pairUploadedFiles(files[0], files[1]);
      const [mainText, prodText] = await Promise.all([main.text(), production.text()]);
      this._loadFileIntoSide('main', mainText, main.name, true);
      this._loadFileIntoSide('production', prodText, production.name, true);
      const extraNote = files.length > 2 ? ` (used first 2 of ${files.length})` : '';
      this._showToast(
        `Loaded ${main.name} → MAIN & ${production.name} → PRODUCTION (${reason})${extraNote}`,
        'success'
      );
      return;
    }

    const file = files[0];
    const text = await file.text();
    if (side === 'base') {
      this._loadFileIntoSide('base', text, file.name);
      return;
    }

    const detectedSide = detectFileSide(file.name);
    const targetSide = detectedSide || side;
    const autoRouted = Boolean(detectedSide && detectedSide !== side);
    this._loadFileIntoSide(targetSide, text, file.name, autoRouted);
    if (autoRouted) {
      this._showToast(
        `Auto-routed ${file.name} → ${targetSide === 'main' ? 'MAIN' : 'PRODUCTION'}`,
        'success'
      );
    }
  }

  _loadFileIntoSide(side, text, filename, silent = false) {
    const detected = detectLanguageFromFilename(filename);
    if (side === 'base') {
      this.baseFileName = filename;
      if (detected) {
        this.el.langBase.value = detected;
        this.baseEditor.setLanguage(detected);
      }
      this.baseEditor.setValue(text);
    } else if (side === 'main') {
      this.mainFileName = filename;
      if (detected) {
        this.el.langMain.value = detected;
        this.el.optSidebarSyntax.value = detected;
        this.mainEditor.setLanguage(detected);
        this.mergedEditor.setLanguage(detected);
        this._updateMergedLanguageBadge();
      }
      this.mainEditor.setValue(text);
    } else {
      this.prodFileName = filename;
      if (detected) {
        this.el.langProd.value = detected;
        this.prodEditor.setLanguage(detected);
      }
      this.prodEditor.setValue(text);
    }
    this._updateFileBadges();
    if (!silent) {
      this._showToast(
        `Loaded ${filename}${detected ? ` (${getLanguageById(detected).label})` : ''}`,
        'success'
      );
    }
  }

  _updateFileBadges() {
    if (this.baseFileName) {
      this.el.fileLabelBase.textContent = this.baseFileName;
      this.el.fileLabelBase.classList.remove('hidden');
    } else {
      this.el.fileLabelBase.classList.add('hidden');
    }
    if (this.mainFileName) {
      this.el.fileLabelMain.textContent = this.mainFileName;
      this.el.fileLabelMain.classList.remove('hidden');
    } else {
      this.el.fileLabelMain.classList.add('hidden');
    }
    if (this.prodFileName) {
      this.el.fileLabelProd.textContent = this.prodFileName;
      this.el.fileLabelProd.classList.remove('hidden');
    } else {
      this.el.fileLabelProd.classList.add('hidden');
    }
  }

  _applyTransformToSide(side, transformId) {
    const editor = side === 'main' ? this.mainEditor : this.prodEditor;
    const langId = side === 'main' ? this.el.langMain.value : this.el.langProd.value;
    const current = editor.getValue();
    try {
      const transformed = applyTextTransform(current, transformId, langId);
      if (transformed === current) {
        this._showToast('No changes from transform');
        return;
      }
      editor.setValue(transformed, true);
      this._handleSourceEdited();
      this._showToast(`Applied transform to ${side === 'main' ? 'Main' : 'Production'}`, 'success');
    } catch (err) {
      this._showToast(err.message || 'Unable to apply transform', 'error');
    }
  }

  _countLines(text) {
    if (!text) return 0;
    let count = 1;
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) count++;
    }
    return count;
  }

  _scheduleRealtimeDiff() {
    if (!this.realtimeEnabled) return;
    if (this._realtimeTimer) {
      clearTimeout(this._realtimeTimer);
      this._realtimeTimer = null;
    }

    const totalLines = Math.max(
      this._countLines(this.mainEditor.getValue()),
      this._countLines(this.prodEditor.getValue())
    );

    if (totalLines > 5000) {
      this._showNotice(
        'Real-time diff auto-paused for large files (>5,000 lines) to keep typing responsive. Click Compare when ready.',
        [{ label: 'Compare Now', primary: true, onClick: () => this.requestCompare() }]
      );
      return;
    }

    const delay = totalLines >= 1000 ? 700 : 250;
    this._realtimeTimer = setTimeout(() => {
      this._realtimeTimer = null;
      const preserveManual = this.hasManualEdits;
      this._hideNotice();
      this._runCompareNow(preserveManual);
    }, delay);
  }

  _handleSourceEdited() {
    if (this.realtimeEnabled) {
      this._scheduleRealtimeDiff();
      return;
    }
    if (!this.diffResult) return;
    const currentMain = this.mainEditor.getValue();
    const currentProd = this.prodEditor.getValue();
    const currentBase = this.baseEditor.getValue();
    const changed =
      currentMain !== this.lastComparedMain ||
      currentProd !== this.lastComparedProd ||
      (this.threeWayEnabled && currentBase !== this.lastComparedBase);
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

  _runCompareNow(preserveManualIfUnchanged, skipHistory = false) {
    const baseText = this.baseEditor.getValue();
    const mainText = this.mainEditor.getValue();
    const prodText = this.prodEditor.getValue();

    this.lastComparedBase = baseText;
    this.lastComparedMain = mainText;
    this.lastComparedProd = prodText;
    this.isOutdated = false;
    this.diffViewer.resetExpanded();
    if (!preserveManualIfUnchanged) {
      this.notesMap = {};
    }

    this.diffResult = this.threeWayEnabled
      ? computeThreeWayDiff(baseText, mainText, prodText, this._getDiffOptions())
      : computeDiff(mainText, prodText, this._getDiffOptions());
    this.mergeState = createMergeState(this.diffResult);
    this.activeChangeIndex = -1;
    if (this.el.workbenchMain) {
      this.el.workbenchMain.classList.add('has-diff');
      if (!this.realtimeEnabled) {
        this.el.workbenchMain.classList.remove('is-editing-inputs');
        if (this.el.btnEditInput) this.el.btnEditInput.textContent = 'Edit input';
      }
    }
    if (this.el.textWorkbench) {
      this.el.textWorkbench.classList.add('has-diff');
    }
    if (!this.realtimeEnabled) {
      this._switchSidebarTab('tools');
    }

    if (!preserveManualIfUnchanged || !this.hasManualEdits) {
      this.hasManualEdits = false;
      this.el.manualEditBadge.classList.add('hidden');
      this._syncMergedOutputFromState();
    }

    this._renderDiffView();
    this._updateSummaryAndControls();
    this._refreshStatusFromDiff();

    if (!skipHistory && (mainText || prodText)) {
      this._recordHistorySnapshot();
    }
  }

  _renderDiffView() {
    this.diffViewer.render(this.diffResult, this.mergeState, this._getViewOptions());
    this._renderMinimap();
  }

  _renderMinimap() {
    const mapEl = this.el.diffMinimap;
    if (!mapEl) return;
    mapEl.innerHTML = '';

    if (!this.diffResult || this.diffResult.isEmpty || this.diffResult.changeBlocks.length === 0) {
      mapEl.classList.add('hidden');
      return;
    }

    mapEl.classList.remove('hidden');
    let totalRows = 0;
    const blockOffsets = [];
    for (const b of this.diffResult.blocks) {
      const count = Math.max(1, b.rows.length);
      blockOffsets.push({ block: b, start: totalRows, count });
      totalRows += count;
    }

    for (const item of blockOffsets) {
      const { block, start, count } = item;
      if (block.kind !== 'change') continue;
      const topPct = (start / totalRows) * 100;
      const heightPct = Math.max(1.2, (count / totalRows) * 100);
      const marker = document.createElement('button');
      marker.type = 'button';
      const statusCls =
        block.threeWayStatus === 'conflict'
          ? 'mm-conflict'
          : `mm-${block.changeType}`;
      const isActive = block.changeIndex === this.activeChangeIndex ? 'is-active' : '';
      marker.className = `mm-band ${statusCls} ${isActive}`;
      marker.style.top = `${topPct}%`;
      marker.style.height = `${Math.min(100 - topPct, heightPct)}%`;
      marker.title = `Change #${block.changeIndex + 1} (${block.changeType})`;
      marker.addEventListener('click', () => this.jumpToChange(block.changeIndex));
      mapEl.appendChild(marker);
    }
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

  _setInputsCollapsed(collapsed) {
    this.el.optCollapseInputs.checked = collapsed;
    this.el.sourceSection.classList.toggle('is-collapsed', collapsed);
  }

  _toggleMergedExpanded(forceExpand = null) {
    if (!this.el.mergedSection) return;
    const isCurrentlyMin = this.el.mergedSection.classList.contains('is-minimized');
    const shouldExpand = forceExpand !== null ? forceExpand : isCurrentlyMin;
    this.el.mergedSection.classList.toggle('is-minimized', !shouldExpand);
    if (this.el.mergedHeaderBar) {
      this.el.mergedHeaderBar.setAttribute('aria-expanded', String(shouldExpand));
    }
    if (this.el.mergedChevron) {
      this.el.mergedChevron.textContent = shouldExpand ? '▾' : '▸';
    }
    if (this.el.btnToggleMerged) {
      this.el.btnToggleMerged.textContent = shouldExpand ? 'Minimize' : 'Expand';
    }
  }

  _switchSidebarTab(tab) {
    const isTools = tab === 'tools';
    this.el.btnSidebarTools.classList.toggle('is-active', isTools);
    this.el.btnSidebarTools.setAttribute('aria-selected', String(isTools));
    this.el.btnSidebarHistory.classList.toggle('is-active', !isTools);
    this.el.btnSidebarHistory.setAttribute('aria-selected', String(!isTools));
    this.el.sidebarTabTools.classList.toggle('hidden', !isTools);
    this.el.sidebarTabHistory.classList.toggle('hidden', isTools);
    if (!isTools) {
      this._renderHistoryList();
    }
  }

  _focusChangeBlock(index, shouldScroll = false) {
    if (!this.diffResult || index < 0 || index >= this.diffResult.changeBlocks.length) return;
    if (this.activeChangeIndex === index) {
      if (shouldScroll) this.diffViewer.scrollToChange(index);
      return;
    }
    this.activeChangeIndex = index;
    this._renderDiffView();
    this._updateNavigationUI();
    if (shouldScroll) {
      this.diffViewer.scrollToChange(index);
    }
  }

  _unfocusChangeBlock() {
    if (this.activeChangeIndex === -1) return;
    this.activeChangeIndex = -1;
    this._renderDiffView();
    this._updateNavigationUI();
  }

  navigateChange(delta) {
    if (!this.diffResult || this.diffResult.changeBlocks.length === 0) return;
    const total = this.diffResult.changeBlocks.length;
    let next;
    if (this.activeChangeIndex === -1) {
      next = delta >= 0 ? 0 : total - 1;
    } else {
      next = (this.activeChangeIndex + delta + total) % total;
    }
    this.jumpToChange(next);
  }

  jumpToChange(index) {
    this._focusChangeBlock(index, true);
  }

  _updateNavigationUI() {
    const total = this.diffResult ? this.diffResult.changeBlocks.length : 0;
    const hasChanges = total > 0;
    this.el.btnPrevChange.disabled = !hasChanges;
    this.el.btnNextChange.disabled = !hasChanges;
    if (this.el.btnGotoFirstChange) {
      this.el.btnGotoFirstChange.disabled = !hasChanges;
    }
    this.el.changeCounter.textContent = hasChanges
      ? this.activeChangeIndex >= 0
        ? `${this.activeChangeIndex + 1} of ${total}`
        : `0 of ${total}`
      : '0 of 0';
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

    this.el.btnResetDecisions.disabled = totalChanges === 0;
    this.el.btnExplainChanges.disabled = !hasDiff;
    this.el.btnExportMenu.disabled = !hasDiff;
    this.el.btnExportPatch.disabled = !hasDiff;
    this.el.btnExportReport.disabled = !hasDiff;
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
    if (!this.el.statusBadge) return;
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

  _openModal(modal) {
    modal.classList.remove('hidden');
  }

  _closeModal(modal) {
    modal.classList.add('hidden');
  }

  _renderIgnoreRulesModal() {
    this.el.ignorePresetsList.innerHTML = '';
    this.el.ignoreCustomList.innerHTML = '';

    const presets = this.customIgnoreRules.filter((r) => r.isPreset);
    const customs = this.customIgnoreRules.filter((r) => !r.isPreset);

    for (const rule of presets) {
      this.el.ignorePresetsList.appendChild(this._createIgnoreRuleRow(rule, false));
    }

    if (customs.length === 0) {
      this.el.ignoreCustomList.innerHTML = '<p class="muted-text">No custom rules added yet.</p>';
    } else {
      for (const rule of customs) {
        this.el.ignoreCustomList.appendChild(this._createIgnoreRuleRow(rule, true));
      }
    }
  }

  _createIgnoreRuleRow(rule, removable) {
    const row = document.createElement('div');
    row.className = 'rule-item';

    const label = document.createElement('label');
    label.className = 'check-option rule-item-main';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(rule.enabled);
    cb.addEventListener('change', () => {
      rule.enabled = cb.checked;
      this._updateIgnoreRulesBadge();
    });

    const textWrap = document.createElement('span');
    textWrap.className = 'rule-item-text';
    const title = document.createElement('strong');
    title.textContent = rule.label || rule.pattern;
    const code = document.createElement('code');
    code.className = 'rule-pattern-code';
    code.textContent = rule.pattern;
    textWrap.appendChild(title);
    textWrap.appendChild(code);

    label.appendChild(cb);
    label.appendChild(textWrap);
    row.appendChild(label);

    if (removable) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-ghost btn-sm';
      del.textContent = 'Remove';
      del.addEventListener('click', () => {
        this.customIgnoreRules = this.customIgnoreRules.filter((r) => r.id !== rule.id);
        this._renderIgnoreRulesModal();
        this._updateIgnoreRulesBadge();
      });
      row.appendChild(del);
    }

    return row;
  }

  _addCustomIgnoreRule() {
    const pattern = this.el.newRulePattern.value.trim();
    const label = this.el.newRuleLabel.value.trim() || pattern;
    const isRegex = this.el.newRuleRegex.checked;
    const caseInsensitive = this.el.newRuleCase.checked;
    this.el.newRuleError.classList.add('hidden');

    if (!pattern) {
      this.el.newRuleError.textContent = 'Please enter a pattern.';
      this.el.newRuleError.classList.remove('hidden');
      return;
    }

    if (isRegex) {
      try {
        new RegExp(pattern, caseInsensitive ? 'gi' : 'g');
      } catch (err) {
        this.el.newRuleError.textContent = `Invalid regex: ${err.message}`;
        this.el.newRuleError.classList.remove('hidden');
        return;
      }
    }

    this.customIgnoreRules.push({
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      pattern,
      isRegex,
      caseInsensitive,
      enabled: true,
      isPreset: false
    });

    this.el.newRuleLabel.value = '';
    this.el.newRulePattern.value = '';
    this._renderIgnoreRulesModal();
    this._updateIgnoreRulesBadge();
  }

  _updateIgnoreRulesBadge() {
    const active = this.customIgnoreRules.filter((r) => r.enabled).length;
    this.el.ignoreRulesCount.textContent = String(active);
    this.el.ignoreRulesCount.classList.toggle('hidden', active === 0);
  }

  _exportPatchFile() {
    if (!this.diffResult) return;
    this.el.exportDropdownMenu.classList.add('hidden');
    this.el.btnExportMenu.setAttribute('aria-expanded', 'false');
    const mainName = this.mainFileName || 'main';
    const prodName = this.prodFileName || 'production';
    const patch = generateUnifiedPatch(this.diffResult, `a/${mainName}`, `b/${prodName}`);
    this._triggerDownload(patch, 'diff-changes.patch', 'text/x-diff;charset=utf-8');
    this._showToast('Exported diff-changes.patch', 'success');
  }

  _exportHtmlReport() {
    if (!this.diffResult) return;
    this.el.exportDropdownMenu.classList.add('hidden');
    this.el.btnExportMenu.setAttribute('aria-expanded', 'false');
    const lang = getLanguageById(this.el.langMain.value);
    const analysis = analyzeChanges(this.diffResult);
    const html = buildHtmlDiffReport({
      diffResult: this.diffResult,
      mergeState: this.mergeState,
      notesMap: this.notesMap,
      mainLabel: this.mainFileName || 'MAIN',
      prodLabel: this.prodFileName || 'PRODUCTION',
      languageLabel: lang.label,
      analysis
    });
    this._triggerDownload(html, 'diff-report.html', 'text/html;charset=utf-8');
    this._showToast('Exported diff-report.html (open in browser to Print / Save PDF)', 'success');
  }

  _openExplainChangesModal() {
    if (!this.diffResult) return;
    const analysis = analyzeChanges(this.diffResult);
    const deltaText = analysis.netDelta > 0 ? `+${analysis.netDelta}` : String(analysis.netDelta);

    const addedSymsHtml =
      analysis.addedSymbols.length > 0
        ? analysis.addedSymbols
            .map((s) => `<span class="meta-pill badge-added">+ ${escapeHtml(s.kind)}: ${escapeHtml(s.name)} (L${s.lineNo})</span>`)
            .join(' ')
        : '<span class="muted-text">None detected</span>';

    const removedSymsHtml =
      analysis.removedSymbols.length > 0
        ? analysis.removedSymbols
            .map((s) => `<span class="meta-pill badge-deleted">− ${escapeHtml(s.kind)}: ${escapeHtml(s.name)} (L${s.lineNo})</span>`)
            .join(' ')
        : '<span class="muted-text">None detected</span>';

    const flagsHtml =
      analysis.flags.length > 0
        ? analysis.flags
            .map(
              (f) => `
          <div class="rule-item flag-item flag-${f.severity}">
            <div class="rule-item-text">
              <strong>[${escapeHtml(f.severity.toUpperCase())}] ${escapeHtml(f.message)}</strong>
              <span class="muted-text">Production line ${f.lineNo} · Change #${f.changeIndex + 1}</span>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-jump-flag="${f.changeIndex}">Jump</button>
          </div>
        `
            )
            .join('')
        : '<p class="muted-text">No SQL/code risk or hygiene flags detected.</p>';

    this.el.explainChangesBody.innerHTML = `
      <div class="explain-summary-box">${escapeHtml(analysis.summary)}</div>
      <div class="summary-bar" style="border:1px solid var(--border);border-radius:4px;">
        <div class="summary-item stat-added"><span class="stat-label">Added</span><strong class="stat-value">+${analysis.addedLines}</strong></div>
        <div class="summary-item stat-deleted"><span class="stat-label">Deleted</span><strong class="stat-value">-${analysis.deletedLines}</strong></div>
        <div class="summary-item stat-modified"><span class="stat-label">Net delta</span><strong class="stat-value">${deltaText}</strong></div>
        <div class="summary-item stat-unresolved"><span class="stat-label">Risk flags</span><strong class="stat-value">${analysis.flags.length}</strong></div>
      </div>
      <div class="modal-section">
        <h4 class="modal-subtitle">Added Symbols</h4>
        <div class="symbols-wrap">${addedSymsHtml}</div>
      </div>
      <div class="modal-section">
        <h4 class="modal-subtitle">Removed Symbols</h4>
        <div class="symbols-wrap">${removedSymsHtml}</div>
      </div>
      <div class="modal-section">
        <h4 class="modal-subtitle">Risk &amp; Hygiene Flags</h4>
        <div class="rules-list">${flagsHtml}</div>
      </div>
    `;

    this.el.explainChangesBody.querySelectorAll('[data-jump-flag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.jumpFlag);
        this._closeModal(this.el.modalExplainChanges);
        this.jumpToChange(idx);
      });
    });

    this._openModal(this.el.modalExplainChanges);
  }

  _recordHistorySnapshot() {
    const mainText = this.lastComparedMain;
    const prodText = this.lastComparedProd;
    const baseText = this.lastComparedBase;
    const latest = this.sessionHistory[0];
    if (
      latest &&
      latest.mainText === mainText &&
      latest.prodText === prodText &&
      latest.baseText === baseText &&
      latest.threeWayEnabled === this.threeWayEnabled
    ) {
      return;
    }

    const snapshot = {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toLocaleTimeString(),
      mainFileName: this.mainFileName || 'MAIN',
      prodFileName: this.prodFileName || 'PRODUCTION',
      mainLang: this.el.langMain.value,
      prodLang: this.el.langProd.value,
      baseLang: this.el.langBase.value,
      mainText,
      prodText,
      baseText,
      threeWayEnabled: this.threeWayEnabled,
      stats: { ...this.diffResult.stats },
      decisions: JSON.parse(JSON.stringify(this.mergeState.decisions)),
      notesMap: { ...this.notesMap }
    };

    this.sessionHistory.unshift(snapshot);
    if (this.sessionHistory.length > 25) {
      this.sessionHistory.length = 25;
    }
    this._updateHistoryBadge();
  }

  _updateHistoryBadge() {
    const count = this.sessionHistory.length;
    if (this.el.historyCount) {
      this.el.historyCount.textContent = String(count);
      this.el.historyCount.classList.toggle('hidden', count === 0);
    }
    if (this.el.sidebarHistoryCount) {
      this.el.sidebarHistoryCount.textContent = String(count);
      this.el.sidebarHistoryCount.classList.toggle('hidden', count === 0);
    }
    this._renderHistoryList();
  }

  _openHistoryModal() {
    this._renderHistoryList();
    this._openModal(this.el.modalHistory);
  }

  _renderHistoryList() {
    const list = this.el.historyList;
    const sideList = this.el.sidebarHistoryList;
    list.innerHTML = '';
    if (sideList) sideList.innerHTML = '';

    if (this.sessionHistory.length === 0) {
      list.innerHTML = '<p class="muted-text">No comparisons recorded in this session yet.</p>';
      if (sideList) sideList.innerHTML = '<p class="muted-text">No comparisons recorded yet.</p>';
      return;
    }

    for (const snap of this.sessionHistory) {
      const row = document.createElement('div');
      row.className = 'rule-item';
      row.innerHTML = `
        <div class="rule-item-text">
          <strong>${escapeHtml(snap.mainFileName)} vs ${escapeHtml(snap.prodFileName)} ${snap.threeWayEnabled ? '<span class="meta-pill">3-Way</span>' : ''}</strong>
          <span class="muted-text">${escapeHtml(snap.timestamp)} · ${snap.stats.totalChanges} change(s) (+${snap.stats.addedLines} / -${snap.stats.deletedLines})</span>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-restore-id="${snap.id}">Restore</button>
      `;
      row.querySelector('[data-restore-id]').addEventListener('click', () => {
        this._restoreHistorySnapshot(snap.id);
      });
      list.appendChild(row);

      if (sideList) {
        const sRow = document.createElement('div');
        sRow.className = 'sidebar-history-item';
        sRow.innerHTML = `
          <div class="sidebar-history-title">${escapeHtml(snap.mainFileName)} vs ${escapeHtml(snap.prodFileName)}</div>
          <div class="sidebar-history-meta">${escapeHtml(snap.timestamp)} · ${snap.stats.totalChanges} chg (+${snap.stats.addedLines}/-${snap.stats.deletedLines})</div>
          <button type="button" class="btn btn-secondary btn-sm" data-restore-id="${snap.id}">Restore</button>
        `;
        sRow.querySelector('[data-restore-id]').addEventListener('click', () => {
          this._restoreHistorySnapshot(snap.id);
        });
        sideList.appendChild(sRow);
      }
    }
  }

  _restoreHistorySnapshot(id) {
    const snap = this.sessionHistory.find((s) => s.id === id);
    if (!snap) return;

    this._switchMode('text');
    this._setThreeWayMode(snap.threeWayEnabled);
    this.el.optThreeWay.checked = snap.threeWayEnabled;

    this.mainFileName = snap.mainFileName === 'MAIN' ? '' : snap.mainFileName;
    this.prodFileName = snap.prodFileName === 'PRODUCTION' ? '' : snap.prodFileName;
    this._updateFileBadges();

    this.el.langBase.value = snap.baseLang;
    this.el.langMain.value = snap.mainLang;
    this.el.langProd.value = snap.prodLang;
    this.el.optSidebarSyntax.value = snap.mainLang;
    this.baseEditor.setLanguage(snap.baseLang);
    this.mainEditor.setLanguage(snap.mainLang);
    this.prodEditor.setLanguage(snap.prodLang);
    this.mergedEditor.setLanguage(snap.mainLang);
    this._updateMergedLanguageBadge();

    this.baseEditor.setValue(snap.baseText, true);
    this.mainEditor.setValue(snap.mainText, true);
    this.prodEditor.setValue(snap.prodText, true);
    this.notesMap = { ...snap.notesMap };

    this._runCompareNow(false, true);
    if (this.mergeState && snap.decisions) {
      this.mergeState = {
        ...this.mergeState,
        decisions: JSON.parse(JSON.stringify(snap.decisions))
      };
      this._syncMergedOutputFromState();
      this.diffViewer.updateBlockStates(this.mergeState, this.activeChangeIndex);
      this._updateSummaryAndControls();
    }
    this._closeModal(this.el.modalHistory);
    this._showToast(`Restored snapshot from ${snap.timestamp}`, 'success');
  }

  _bindKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      const target = e.target;
      const isEditable =
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        const openModals = document.querySelectorAll('.modal-backdrop:not(.hidden)');
        if (openModals.length > 0) {
          openModals.forEach((m) => this._closeModal(m));
        } else if (!this.el.exportDropdownMenu.classList.contains('hidden')) {
          this.el.exportDropdownMenu.classList.add('hidden');
          this.el.btnExportMenu.setAttribute('aria-expanded', 'false');
        } else if (this.activeChangeIndex !== -1) {
          this._unfocusChangeBlock();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        this._requestCompareActiveMode();
        return;
      }

      if (e.altKey && e.key === 'ArrowDown') {
        if (this.activeMode === 'text') {
          e.preventDefault();
          this.navigateChange(1);
        }
        return;
      }

      if (e.altKey && e.key === 'ArrowUp') {
        if (this.activeMode === 'text') {
          e.preventDefault();
          this.navigateChange(-1);
        }
        return;
      }

      if (e.altKey && (e.key === '1' || e.key === '2' || e.key === '3')) {
        if (this.activeMode === 'text' && this.diffResult && this.activeChangeIndex >= 0) {
          const activeBlock = this.diffResult.changeBlocks[this.activeChangeIndex];
          if (!activeBlock) return;
          e.preventDefault();
          const choice = e.key === '1' ? 'main' : e.key === '2' ? 'production' : 'both';
          this._applyBlockDecision(activeBlock.id, choice, this.activeChangeIndex);
        }
        return;
      }

      if (e.key === '?' && !isEditable) {
        e.preventDefault();
        const isOpen = !this.el.modalShortcuts.classList.contains('hidden');
        if (isOpen) this._closeModal(this.el.modalShortcuts);
        else this._openModal(this.el.modalShortcuts);
      }
    });
  }

  swapSources() {
    const mainVal = this.mainEditor.getValue();
    const prodVal = this.prodEditor.getValue();
    const mainLang = this.el.langMain.value;
    const prodLang = this.el.langProd.value;
    const tmpName = this.mainFileName;
    this.mainFileName = this.prodFileName;
    this.prodFileName = tmpName;
    this._updateFileBadges();

    this.mainEditor.setValue(prodVal, true);
    this.prodEditor.setValue(mainVal, true);

    this.el.langMain.value = prodLang;
    this.el.langProd.value = mainLang;
    this.el.optSidebarSyntax.value = prodLang;
    this.mainEditor.setLanguage(prodLang);
    this.prodEditor.setLanguage(mainLang);
    this.mergedEditor.setLanguage(prodLang);
    this._updateMergedLanguageBadge();

    if (this.diffResult || this.realtimeEnabled) {
      this._handleSourceEdited();
    }
    this._showToast('Swapped Main and Production inputs');
  }

  resetWorkspace() {
    this.baseFileName = '';
    this.mainFileName = '';
    this.prodFileName = '';
    this._updateFileBadges();
    this.baseEditor.setValue('', true);
    this.mainEditor.setValue('', true);
    this.prodEditor.setValue('', true);
    this.mergedEditor.setValue('', true);
    this.diffResult = null;
    this.mergeState = null;
    this.notesMap = {};
    this.activeChangeIndex = -1;
    this.isOutdated = false;
    this.hasManualEdits = false;
    this.lastComparedBase = '';
    this.lastComparedMain = '';
    this.lastComparedProd = '';
    this.el.manualEditBadge.classList.add('hidden');
    if (this.el.workbenchMain) {
      this.el.workbenchMain.classList.remove('has-diff', 'is-editing-inputs');
    }
    if (this.el.textWorkbench) {
      this.el.textWorkbench.classList.remove('has-diff');
    }
    this._switchSidebarTab('history');
    if (this.el.btnEditInput) {
      this.el.btnEditInput.textContent = 'Edit input';
    }
    this._toggleMergedExpanded(false);
    this._setInputsCollapsed(false);
    this._hideNotice();
    this.diffViewer.resetExpanded();
    this.diffViewer.render(null, null, this._getViewOptions());
    this._renderMinimap();
    this._updateSummaryAndControls();
    this._setStatus('Ready', 'idle');
    this._showToast('Workspace reset');
  }

  loadSample(key) {
    const sample = SAMPLE_SNIPPETS[key];
    if (!sample) return;

    this.baseFileName = '';
    this.mainFileName = '';
    this.prodFileName = '';
    this._updateFileBadges();
    this.el.langBase.value = sample.language;
    this.el.langMain.value = sample.language;
    this.el.langProd.value = sample.language;
    this.el.optSidebarSyntax.value = sample.language;
    this.baseEditor.setLanguage(sample.language);
    this.mainEditor.setLanguage(sample.language);
    this.prodEditor.setLanguage(sample.language);
    this.mergedEditor.setLanguage(sample.language);
    this._updateMergedLanguageBadge();

    this.baseEditor.setValue(sample.main, true);
    this.mainEditor.setValue(sample.main, true);
    this.prodEditor.setValue(sample.production, true);
    this.diffResult = null;
    this.mergeState = null;
    this.notesMap = {};
    this.activeChangeIndex = -1;
    this.isOutdated = false;
    this.hasManualEdits = false;
    this.el.manualEditBadge.classList.add('hidden');
    if (this.el.workbenchMain) {
      this.el.workbenchMain.classList.remove('has-diff', 'is-editing-inputs');
    }
    if (this.el.textWorkbench) {
      this.el.textWorkbench.classList.remove('has-diff');
    }
    this._switchSidebarTab('history');
    this._setInputsCollapsed(false);
    this._toggleMergedExpanded(false);
    this._hideNotice();
    this.diffViewer.resetExpanded();
    this.diffViewer.render(null, null, this._getViewOptions());
    this._renderMinimap();
    this._updateSummaryAndControls();
    this._setStatus('Ready', 'idle');
    this._showToast(`Loaded sample: ${sample.label} — click Compare to view diff`);
    if (this.realtimeEnabled) {
      this._scheduleRealtimeDiff();
    }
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

  _triggerDownload(content, filename, mimeType = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  _downloadMergedCode() {
    const content = this.mergedEditor.getValue();
    if (!content) {
      this._showToast('Merged result is empty — nothing to download', 'error');
      return;
    }
    const lang = getLanguageById(this.el.langMain.value);
    const filename = `merged-result${lang.extension}`;
    this._triggerDownload(content, filename);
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
