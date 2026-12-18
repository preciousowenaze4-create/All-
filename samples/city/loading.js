// Real-time loading screen controller: drives the full-screen loading overlay rendered in
// samples/index.html with smooth rAF progress interpolation from real download/world-build
// milestones (0% -> 100%) and fades out cleanly after WebGL shaders are warmed.

export const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

export class CityLoader {
  constructor() {
    this.root = document.getElementById('city-loader');
    this.pctEl = document.getElementById('city-loader-pct');
    this.fillEl = document.getElementById('city-loader-fill');
    this.progress = 0;
    this.display = 0;
    this._closed = false;
    this._raf = 0;
  }

  _paint(v) {
    const clamped = Math.max(0, Math.min(1, v));
    this.display = clamped;
    const pct = Math.round(clamped * 100);
    if (this.pctEl) this.pctEl.textContent = `${pct}%`;
    if (this.fillEl) this.fillEl.style.width = `${(clamped * 100).toFixed(1)}%`;
    if (this.root) this.root.setAttribute('aria-valuenow', String(pct));
  }

  _tick = () => {
    this._raf = 0;
    if (this._closed || !this.root) return;
    const diff = this.progress - this.display;
    if (diff <= 0.002) {
      this._paint(this.progress);
      return;
    }
    this._paint(this.display + Math.max(0.004, diff * 0.25));
    this._raf = requestAnimationFrame(this._tick);
  };

  /** Set monotonic loading progress in [0, 1]. */
  set(fraction) {
    if (this._closed || !this.root) return;
    const clamped = Math.max(this.progress, Math.min(1, Number(fraction) || 0));
    this.progress = clamped;
    if (!this._raf) this._raf = requestAnimationFrame(this._tick);
  }

  /** Complete to 100%, let the bar reach 100% and paint, then fade out to reveal the city. */
  async complete() {
    if (this._closed || !this.root) return;
    this.progress = 1;
    this._paint(1);
    await nextFrame();
    await nextFrame();
    this.dismiss();
  }

  dismiss() {
    if (this._closed || !this.root) return;
    this._closed = true;
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
    }
    const el = this.root;
    el.classList.add('is-done');
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 320);
  }
}
