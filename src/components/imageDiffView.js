/**
 * Image Diff view component supporting Side-by-Side, Slider, Fade, and Pixel Highlight.
 */

import { detectFileSide, pairUploadedFiles } from '../engine/fileSideDetector.js';

export class ImageDiffView {
  constructor(container, { onToast }) {
    this.container = container;
    this.onToast = onToast || (() => {});
    this.mainImg = null;
    this.prodImg = null;
    this.mainMeta = null;
    this.prodMeta = null;
    this.viewMode = 'side-by-side';
    this.sliderPct = 50;
    this.fadePct = 50;
    this._renderShell();
  }

  _renderShell() {
    this.container.innerHTML = `
      <div class="mode-panel">
        <div class="mode-toolbar">
          <div class="toolbar-group">
            <div class="segmented-control" role="group" aria-label="Image diff view mode">
              <button type="button" class="seg-btn is-active" data-img-mode="side-by-side">Side-by-Side</button>
              <button type="button" class="seg-btn" data-img-mode="slider">Slider</button>
              <button type="button" class="seg-btn" data-img-mode="fade">Fade</button>
              <button type="button" class="seg-btn" data-img-mode="pixel">Pixel Highlight</button>
            </div>
          </div>
          <div class="toolbar-group">
            <label id="img-slider-wrap" class="inline-select-label hidden">
              <span>Split <strong id="img-slider-val">50%</strong></span>
              <input type="range" id="img-slider-range" min="0" max="100" value="50" />
            </label>
            <label id="img-fade-wrap" class="inline-select-label hidden">
              <span>Production Opacity <strong id="img-fade-val">50%</strong></span>
              <input type="range" id="img-fade-range" min="0" max="100" value="50" />
            </label>
            <span id="img-pixel-stats" class="meta-pill hidden"></span>
            <button type="button" id="img-btn-clear" class="btn btn-ghost btn-sm">Clear</button>
          </div>
        </div>

        <div class="editor-grid">
          <article class="editor-panel img-dropzone" data-side="main">
            <div class="panel-header">
              <div class="panel-title-group">
                <span class="branch-badge branch-main">MAIN IMAGE</span>
                <span id="img-meta-main" class="panel-subtitle">No image selected</span>
              </div>
              <div class="panel-controls">
                <input type="file" id="img-file-main" accept="image/*" multiple class="sr-only" />
                <button type="button" id="img-upload-main" class="btn btn-secondary btn-sm">Upload Image</button>
              </div>
            </div>
          </article>
          <article class="editor-panel img-dropzone" data-side="prod">
            <div class="panel-header">
              <div class="panel-title-group">
                <span class="branch-badge branch-prod">PRODUCTION IMAGE</span>
                <span id="img-meta-prod" class="panel-subtitle">No image selected</span>
              </div>
              <div class="panel-controls">
                <input type="file" id="img-file-prod" accept="image/*" multiple class="sr-only" />
                <button type="button" id="img-upload-prod" class="btn btn-secondary btn-sm">Upload Image</button>
              </div>
            </div>
          </article>
        </div>

        <div class="source-compare-bar">
          <button type="button" id="img-btn-compare" class="btn btn-primary btn-lg">Compare</button>
        </div>

        <div id="img-stage" class="img-stage">
          <div class="diff-empty-state"><p class="diff-empty-title">Image Diff</p><p class="diff-empty-sub">Upload or drop two images above to compare using Side-by-Side, Slider, Fade, or Pixel Highlight.</p></div>
        </div>
      </div>
    `;

    this.elStage = this.container.querySelector('#img-stage');
    this.elPixelStats = this.container.querySelector('#img-pixel-stats');
    this.elSliderWrap = this.container.querySelector('#img-slider-wrap');
    this.elFadeWrap = this.container.querySelector('#img-fade-wrap');

    this.container.querySelectorAll('[data-img-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.viewMode = btn.dataset.imgMode;
        this.container.querySelectorAll('[data-img-mode]').forEach((b) => b.classList.toggle('is-active', b === btn));
        this._renderComparison();
      });
    });

    const sliderRange = this.container.querySelector('#img-slider-range');
    sliderRange.addEventListener('input', () => {
      this.sliderPct = Number(sliderRange.value);
      this.container.querySelector('#img-slider-val').textContent = `${this.sliderPct}%`;
      const clip = this.elStage.querySelector('.img-overlay-clip');
      const handle = this.elStage.querySelector('.img-slider-line');
      if (clip) clip.style.clipPath = `inset(0 ${100 - this.sliderPct}% 0 0)`;
      if (handle) handle.style.left = `${this.sliderPct}%`;
    });

    const fadeRange = this.container.querySelector('#img-fade-range');
    fadeRange.addEventListener('input', () => {
      this.fadePct = Number(fadeRange.value);
      this.container.querySelector('#img-fade-val').textContent = `${this.fadePct}%`;
      const top = this.elStage.querySelector('.img-fade-top');
      if (top) top.style.opacity = String(this.fadePct / 100);
    });

    this.container.querySelector('#img-btn-compare').addEventListener('click', () => this.compare());
    this.container.querySelector('#img-btn-clear').addEventListener('click', () => this.clear());

    const wireImageInput = (side, btnSel, inputSel) => {
      const input = this.container.querySelector(inputSel);
      this.container.querySelector(btnSel).addEventListener('click', () => input.click());
      input.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (files.length >= 2) {
          const { main, production } = pairUploadedFiles(files[0], files[1]);
          this._loadImageFile('main', main);
          this._loadImageFile('prod', production);
          return;
        }
        const f = files[0];
        if (!f) return;
        const detected = detectFileSide(f.name);
        const targetSide = detected === 'production' ? 'prod' : detected === 'main' ? 'main' : side;
        this._loadImageFile(targetSide, f);
      });
    };
    wireImageInput('main', '#img-upload-main', '#img-file-main');
    wireImageInput('prod', '#img-upload-prod', '#img-file-prod');

    this.container.querySelectorAll('.img-dropzone').forEach((zone) => {
      zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        zone.classList.add('is-dragover');
      });
      zone.addEventListener('dragleave', () => zone.classList.remove('is-dragover'));
      zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.classList.remove('is-dragover');
        const files = Array.from(e.dataTransfer?.files || []);
        if (files.length >= 2) {
          const { main, production } = pairUploadedFiles(files[0], files[1]);
          this._loadImageFile('main', main);
          this._loadImageFile('prod', production);
          return;
        }
        const f = files[0];
        if (!f) return;
        const detected = detectFileSide(f.name);
        const targetSide = detected === 'production' ? 'prod' : detected === 'main' ? 'main' : zone.dataset.side;
        this._loadImageFile(targetSide, f);
      });
    });
  }

  _loadImageFile(side, file) {
    if (!file.type.startsWith('image/')) {
      this.onToast('Please select a valid image file', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const meta = `${file.name} (${img.naturalWidth}×${img.naturalHeight})`;
        if (side === 'main') {
          this.mainImg = img;
          this.mainMeta = meta;
          this.container.querySelector('#img-meta-main').textContent = meta;
        } else {
          this.prodImg = img;
          this.prodMeta = meta;
          this.container.querySelector('#img-meta-prod').textContent = meta;
        }
        this._renderComparison();
      };
      img.onerror = () => this.onToast('Failed to decode image', 'error');
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  clear() {
    this.mainImg = null;
    this.prodImg = null;
    this.mainMeta = null;
    this.prodMeta = null;
    this.container.querySelector('#img-meta-main').textContent = 'No image selected';
    this.container.querySelector('#img-meta-prod').textContent = 'No image selected';
    this._renderComparison();
  }

  swap() {
    [this.mainImg, this.prodImg] = [this.prodImg, this.mainImg];
    [this.mainMeta, this.prodMeta] = [this.prodMeta, this.mainMeta];
    this.container.querySelector('#img-meta-main').textContent = this.mainMeta || 'No image selected';
    this.container.querySelector('#img-meta-prod').textContent = this.prodMeta || 'No image selected';
    this._renderComparison();
    this.onToast('Swapped Main and Production images');
  }

  compare() {
    if (!this.mainImg && !this.prodImg) {
      this.onToast('Upload or drop images above first', 'error');
      return;
    }
    this._renderComparison();
  }

  _renderComparison() {
    this.elSliderWrap.classList.toggle('hidden', this.viewMode !== 'slider');
    this.elFadeWrap.classList.toggle('hidden', this.viewMode !== 'fade');
    this.elPixelStats.classList.add('hidden');

    if (!this.mainImg && !this.prodImg) {
      this.elStage.innerHTML = `<div class="diff-empty-state"><p class="diff-empty-title">Image Diff</p><p class="diff-empty-sub">Upload or drop two images above to compare using Side-by-Side, Slider, Fade, or Pixel Highlight.</p></div>`;
      return;
    }

    if (this.viewMode === 'side-by-side') {
      this.elStage.innerHTML = `
        <div class="img-side-grid">
          <div class="img-card">${this.mainImg ? `<img src="${this.mainImg.src}" alt="Main image" />` : '<span class="muted-text">Upload MAIN image</span>'}</div>
          <div class="img-card">${this.prodImg ? `<img src="${this.prodImg.src}" alt="Production image" />` : '<span class="muted-text">Upload PRODUCTION image</span>'}</div>
        </div>
      `;
      return;
    }

    if (!this.mainImg || !this.prodImg) {
      this.elStage.innerHTML = `<div class="diff-empty-state"><p class="diff-empty-title">Upload both images</p><p class="diff-empty-sub">Slider, Fade, and Pixel Highlight modes require both MAIN and PRODUCTION images.</p></div>`;
      return;
    }

    if (this.viewMode === 'slider') {
      this.elStage.innerHTML = `
        <div class="img-overlay-wrap">
          <img class="img-base" src="${this.prodImg.src}" alt="Production" />
          <div class="img-overlay-clip" style="clip-path: inset(0 ${100 - this.sliderPct}% 0 0)">
            <img src="${this.mainImg.src}" alt="Main" />
          </div>
          <div class="img-slider-line" style="left: ${this.sliderPct}%"></div>
        </div>
      `;
      return;
    }

    if (this.viewMode === 'fade') {
      this.elStage.innerHTML = `
        <div class="img-overlay-wrap">
          <img class="img-base" src="${this.mainImg.src}" alt="Main" />
          <img class="img-fade-top" src="${this.prodImg.src}" alt="Production" style="opacity: ${this.fadePct / 100}" />
        </div>
      `;
      return;
    }

    // Pixel Highlight mode
    const w = Math.max(this.mainImg.naturalWidth, this.prodImg.naturalWidth);
    const h = Math.max(this.mainImg.naturalHeight, this.prodImg.naturalHeight);
    const c1 = document.createElement('canvas');
    const c2 = document.createElement('canvas');
    const out = document.createElement('canvas');
    c1.width = c2.width = out.width = w;
    c1.height = c2.height = out.height = h;

    const ctx1 = c1.getContext('2d');
    const ctx2 = c2.getContext('2d');
    const ctxOut = out.getContext('2d');

    ctx1.drawImage(this.mainImg, 0, 0);
    ctx2.drawImage(this.prodImg, 0, 0);

    const d1 = ctx1.getImageData(0, 0, w, h).data;
    const d2 = ctx2.getImageData(0, 0, w, h).data;
    const outImg = ctxOut.createImageData(w, h);
    const dst = outImg.data;

    let diffPixels = 0;
    const totalPixels = w * h;
    const threshold = 10;

    for (let i = 0; i < d1.length; i += 4) {
      const dr = Math.abs(d1[i] - d2[i]);
      const dg = Math.abs(d1[i + 1] - d2[i + 1]);
      const db = Math.abs(d1[i + 2] - d2[i + 2]);
      const da = Math.abs(d1[i + 3] - d2[i + 3]);

      if (dr > threshold || dg > threshold || db > threshold || da > threshold) {
        diffPixels++;
        dst[i] = 239;
        dst[i + 1] = 68;
        dst[i + 2] = 68;
        dst[i + 3] = 255;
      } else {
        const lum = Math.round(d1[i] * 0.299 + d1[i + 1] * 0.587 + d1[i + 2] * 0.114);
        dst[i] = lum;
        dst[i + 1] = lum;
        dst[i + 2] = lum;
        dst[i + 3] = 95;
      }
    }

    ctxOut.putImageData(outImg, 0, 0);
    const pct = totalPixels > 0 ? ((diffPixels / totalPixels) * 100).toFixed(2) : '0.00';
    this.elPixelStats.textContent = `${pct}% different (${diffPixels.toLocaleString()} / ${totalPixels.toLocaleString()} px)`;
    this.elPixelStats.classList.remove('hidden');

    this.elStage.innerHTML = '';
    out.className = 'img-diff-canvas';
    this.elStage.appendChild(out);
  }
}
