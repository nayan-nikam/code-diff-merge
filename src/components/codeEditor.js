/**
 * Lightweight, zero-dependency code editor component with:
 * - Synchronized line-number gutter
 * - Syntax-highlighted overlay backdrop
 * - Tab indentation support
 * - Scroll synchronization hooks
 * - Proper listener cleanup
 */

import { highlightCode } from '../engine/syntaxHighlighter.js';

export class CodeEditor {
  /**
   * @param {HTMLElement} container
   * @param {{ language?: string, placeholder?: string, ariaLabel?: string, onChange?: (val: string) => void, onScroll?: (top: number, left: number) => void }} options
   */
  constructor(container, options = {}) {
    this.container = container;
    this.language = options.language || 'sql';
    this.onChange = options.onChange || null;
    this.onScroll = options.onScroll || null;
    this._syncingScroll = false;
    this._highlightTimer = null;
    this._lastLineCount = 0;

    this.root = document.createElement('div');
    this.root.className = 'code-editor';

    this.gutter = document.createElement('div');
    this.gutter.className = 'code-editor-gutter';
    this.gutter.setAttribute('aria-hidden', 'true');

    this.stage = document.createElement('div');
    this.stage.className = 'code-editor-stage';

    this.backdrop = document.createElement('pre');
    this.backdrop.className = 'code-editor-backdrop';
    this.backdrop.setAttribute('aria-hidden', 'true');

    this.codeEl = document.createElement('code');
    this.backdrop.appendChild(this.codeEl);

    this.textarea = document.createElement('textarea');
    this.textarea.className = 'code-editor-textarea';
    this.textarea.spellcheck = false;
    this.textarea.autocomplete = 'off';
    this.textarea.autocapitalize = 'off';
    this.textarea.setAttribute('wrap', 'off');
    if (options.placeholder) this.textarea.placeholder = options.placeholder;
    if (options.ariaLabel) this.textarea.setAttribute('aria-label', options.ariaLabel);

    this.stage.appendChild(this.backdrop);
    this.stage.appendChild(this.textarea);
    this.root.appendChild(this.gutter);
    this.root.appendChild(this.stage);
    this.container.appendChild(this.root);

    this._handleInput = this._handleInput.bind(this);
    this._handleScroll = this._handleScroll.bind(this);
    this._handleKeyDown = this._handleKeyDown.bind(this);

    this.textarea.addEventListener('input', this._handleInput);
    this.textarea.addEventListener('scroll', this._handleScroll, { passive: true });
    this.textarea.addEventListener('keydown', this._handleKeyDown);

    this._renderGutter(1);
    this._renderHighlight();
  }

  getValue() {
    return this.textarea.value;
  }

  setValue(value, silent = false) {
    const next = value == null ? '' : String(value);
    if (this.textarea.value === next) return;
    this.textarea.value = next;
    this._updateVisuals(true);
    if (!silent && this.onChange) {
      this.onChange(next);
    }
  }

  setLanguage(languageId) {
    if (this.language === languageId) return;
    this.language = languageId;
    this._renderHighlight();
  }

  setScroll(scrollTop, scrollLeft) {
    this._syncingScroll = true;
    this.textarea.scrollTop = scrollTop;
    this.textarea.scrollLeft = scrollLeft;
    this.gutter.scrollTop = scrollTop;
    this.backdrop.scrollTop = scrollTop;
    this.backdrop.scrollLeft = scrollLeft;
    requestAnimationFrame(() => {
      this._syncingScroll = false;
    });
  }

  focus() {
    this.textarea.focus();
  }

  _handleInput() {
    this._updateVisuals(false);
    if (this.onChange) {
      this.onChange(this.textarea.value);
    }
  }

  _handleScroll() {
    const top = this.textarea.scrollTop;
    const left = this.textarea.scrollLeft;
    this.gutter.scrollTop = top;
    this.backdrop.scrollTop = top;
    this.backdrop.scrollLeft = left;
    if (!this._syncingScroll && this.onScroll) {
      this.onScroll(top, left);
    }
  }

  _handleKeyDown(e) {
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = this.textarea.selectionStart;
      const end = this.textarea.selectionEnd;
      const val = this.textarea.value;
      const insert = '    ';
      this.textarea.value = val.slice(0, start) + insert + val.slice(end);
      this.textarea.selectionStart = this.textarea.selectionEnd = start + insert.length;
      this._handleInput();
    }
  }

  _updateVisuals(immediate) {
    const text = this.textarea.value;
    let lines = 1;
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) lines++;
    }
    this._renderGutter(lines);

    if (immediate || text.length < 25000) {
      if (this._highlightTimer) {
        clearTimeout(this._highlightTimer);
        this._highlightTimer = null;
      }
      this._renderHighlight();
    } else {
      if (this._highlightTimer) clearTimeout(this._highlightTimer);
      this._highlightTimer = setTimeout(() => {
        this._highlightTimer = null;
        this._renderHighlight();
      }, 120);
    }
  }

  _renderGutter(lineCount) {
    if (lineCount === this._lastLineCount) return;
    this._lastLineCount = lineCount;
    const nums = new Array(lineCount);
    for (let i = 0; i < lineCount; i++) {
      nums[i] = i + 1;
    }
    this.gutter.textContent = nums.join('\n');
  }

  _renderHighlight() {
    const text = this.textarea.value;
    // Append trailing space when ending in newline so pre height matches textarea scrollHeight
    const display = text.endsWith('\n') ? text + ' ' : text;
    this.codeEl.innerHTML = highlightCode(display, this.language);
    this.backdrop.scrollTop = this.textarea.scrollTop;
    this.backdrop.scrollLeft = this.textarea.scrollLeft;
  }

  destroy() {
    if (this._highlightTimer) clearTimeout(this._highlightTimer);
    this.textarea.removeEventListener('input', this._handleInput);
    this.textarea.removeEventListener('scroll', this._handleScroll);
    this.textarea.removeEventListener('keydown', this._handleKeyDown);
    this.root.remove();
  }
}
