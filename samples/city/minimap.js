// Top-left circular city radar minimap: renders real roads from world.getMinimapData(),
// colored circular landmark pins with house/building glyphs clamped to the rim, and a
// heading-up center directional arrow matching the camera view.
import { Minimap, injectStyle, UIDom } from '@vibe/engine/ui';

const CSS = `
.city-radar-wrap{
  position:fixed;
  top:max(16px,env(safe-area-inset-top));
  left:max(16px,env(safe-area-inset-left));
  z-index:20;
  width:154px;
  height:154px;
  border-radius:50%;
  padding:5px;
  box-sizing:border-box;
  background:radial-gradient(circle,rgba(255,255,255,.22) 55%,rgba(255,255,255,.48) 100%);
  box-shadow:0 6px 24px rgba(0,0,0,.38),0 0 0 4px rgba(255,255,255,.18);
  backdrop-filter:blur(6px);
  -webkit-backdrop-filter:blur(6px);
  cursor:pointer;
  user-select:none;
}
.city-radar-inner{
  position:relative;
  width:100%;
  height:100%;
  border-radius:50%;
  overflow:hidden;
  border:2px solid rgba(255,255,255,.85);
  box-sizing:border-box;
  background:#15181e;
}
.city-radar-inner .ui-minimap,
.city-radar-inner .ui-minimap canvas{
  width:100% !important;
  height:100% !important;
  border-radius:50% !important;
  display:block;
}
.city-radar-inner .ui-minimap-foot{display:none}
.city-radar-overlay{
  position:absolute;
  inset:0;
  width:100%;
  height:100%;
  pointer-events:none;
}
@media (max-width:640px){
  .city-radar-wrap{width:124px;height:124px;top:max(10px,env(safe-area-inset-top));left:max(10px,env(safe-area-inset-left))}
}
`;

const ZOOM_STEPS = [520, 1100, 2200];

export class CityRadar {
  constructor({ parent = document.body, minimapData = null, landmarks = [] } = {}) {
    injectStyle('city-radar-css', CSS);
    const { el } = UIDom;
    this.zoomIdx = 0;
    this.viewM = ZOOM_STEPS[0];
    this.landmarks = landmarks;

    this.root = el('div', 'city-radar-wrap', parent);
    this.root.title = 'Click to toggle radar zoom';
    const inner = el('div', 'city-radar-inner', this.root);

    this.size = 144;
    this.minimap = new Minimap({
      parent: inner,
      size: this.size,
      background: '#161a20',
      accent: '#ef4444',
      accentRgb: '239,68,68',
      foot: false,
      strokes: [
        [14, 'rgba(95,105,120,.45)'],
        [8, 'rgba(218,224,232,.88)'],
      ],
    });
    if (minimapData) this.minimap.setData(minimapData);
    this.minimap.zoom = this.size / this.viewM;

    // Hide the built-in Minimap north badge & draw custom crisp rim pins + red/white center chevron
    this.overlay = el('canvas', 'city-radar-overlay', inner);
    this._resizeOverlay();

    this.root.addEventListener('click', (e) => {
      e.stopPropagation();
      this.zoomIdx = (this.zoomIdx + 1) % ZOOM_STEPS.length;
      this.viewM = ZOOM_STEPS[this.zoomIdx];
    });
  }

  _resizeOverlay() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(this.size * dpr);
    this.overlay.width = px;
    this.overlay.height = px;
    this.minimap.setScale(1);
  }

  setData(minimapData, landmarks) {
    if (minimapData) this.minimap.setData(minimapData);
    if (landmarks) this.landmarks = landmarks;
  }

  update(dt, x, z, headingDeg) {
    this.minimap.update(dt, x, z, headingDeg, this.viewM, 'rgba(0,0,0,0)');

    const ctx = this.overlay.getContext('2d');
    const W = this.overlay.width, H = this.overlay.height;
    const k = W / this.size;
    const cx = W / 2, cy = H / 2;
    const R = Math.min(W, H) / 2 - 12 * k;
    const zoom = (this.minimap.zoom || (this.size / this.viewM)) * k;
    const theta = -headingDeg * Math.PI / 180;
    const cos = Math.cos(theta), sin = Math.sin(theta);

    ctx.clearRect(0, 0, W, H);

    // Subtle dark-to-light radial rim sheen matching the circular radar look
    const grad = ctx.createRadialGradient(cx, cy, R * 0.68, cx, cy, R + 12 * k);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(255,255,255,0.12)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(cx, cy, R + 12 * k, 0, Math.PI * 2); ctx.fill();

    // Landmark pins with house/building glyphs, clamped cleanly inside the ring
    for (const lm of this.landmarks) {
      const wx = (lm.x - x) * zoom;
      const wz = (lm.z - z) * zoom;
      let sx = wx * cos - wz * sin;
      let sy = wx * sin + wz * cos;
      const d = Math.hypot(sx, sy);
      if (d > R) { sx *= R / d; sy *= R / d; }
      const px = cx + sx, py = cy + sy;
      const pr = 6.2 * k;

      // White outer border + colored circle
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(px, py, pr + 1.3 * k, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = lm.color;
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();

      // Tiny white house/building glyph inside the badge
      ctx.fillStyle = '#ffffff';
      const s = 2.9 * k;
      ctx.beginPath();
      ctx.moveTo(px, py - s * 1.05);
      ctx.lineTo(px + s, py - s * 0.15);
      ctx.lineTo(px + s * 0.72, py - s * 0.15);
      ctx.lineTo(px + s * 0.72, py + s * 0.85);
      ctx.lineTo(px - s * 0.72, py + s * 0.85);
      ctx.lineTo(px - s * 0.72, py - s * 0.15);
      ctx.lineTo(px - s, py - s * 0.15);
      ctx.closePath();
      ctx.fill();
    }

    // Center heading-up arrow (red core with crisp white outline)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(k, k);
    ctx.beginPath();
    ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(7, 7);
    ctx.lineTo(0, 3.6);
    ctx.lineTo(-7, 7);
    ctx.closePath();
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();
  }
}
