// Right-side touch/click camera movement controls: upward angle button moves forward
// (zooms toward what you are facing) and downward angle button moves backward to pull out
// and inspect the surrounding area, leaving the rest of the screen free for left-hand
// touch-drag camera rotation.
import { injectStyle, UIDom } from '@vibe/engine/ui';

const CSS = `
.city-move-pad{
  position:fixed;
  right:max(18px,env(safe-area-inset-right));
  bottom:max(28px,env(safe-area-inset-bottom));
  z-index:22;
  display:flex;
  flex-direction:column;
  gap:14px;
  touch-action:none;
  user-select:none;
  -webkit-user-select:none;
}
.city-move-btn{
  width:58px;
  height:58px;
  border-radius:18px;
  border:1.5px solid rgba(255,255,255,.72);
  background:rgba(15,23,42,.56);
  color:#ffffff;
  display:flex;
  align-items:center;
  justify-content:center;
  padding:0;
  cursor:pointer;
  touch-action:none;
  box-shadow:0 8px 24px rgba(0,0,0,.35);
  backdrop-filter:blur(10px);
  -webkit-backdrop-filter:blur(10px);
  transition:transform .12s ease,border-color .12s ease,background .12s ease,box-shadow .12s ease;
}
.city-move-btn:hover{
  background:rgba(15,23,42,.74);
}
.city-move-btn.is-active{
  transform:scale(.92);
  border-color:#5ce1ff;
  background:rgba(14,116,144,.75);
  box-shadow:0 0 18px rgba(56,189,248,.65),0 6px 18px rgba(0,0,0,.35);
}
.city-move-btn svg{
  width:28px;
  height:28px;
  pointer-events:none;
}
@media (max-width:640px){
  .city-move-pad{right:max(14px,env(safe-area-inset-right));bottom:max(22px,env(safe-area-inset-bottom));gap:12px}
  .city-move-btn{width:54px;height:54px;border-radius:16px}
}
`;

const TAP_GLIDE_MS = 230;

export class CityMoveControls {
  /**
   * @param {{ input: import('@vibe/engine/input').InputMap, virtualName?: string, parent?: HTMLElement }} o
   */
  constructor({ input, virtualName = 'city.z', parent = document.body }) {
    injectStyle('city-move-css', CSS);
    const { el } = UIDom;
    this.input = input;
    this.virtualName = virtualName;

    this._fwdPointers = new Set();
    this._backPointers = new Set();
    this._pulseDir = 0;
    this._pulseUntil = 0;

    this.root = el('div', 'city-move-pad', parent);

    this.fwdBtn = el('button', 'city-move-btn', this.root);
    this.fwdBtn.type = 'button';
    this.fwdBtn.setAttribute('aria-label', 'Move forward');
    this.fwdBtn.title = 'Move forward';
    this.fwdBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5 15 12 8 19 15" /></svg>`;

    this.backBtn = el('button', 'city-move-btn', this.root);
    this.backBtn.type = 'button';
    this.backBtn.setAttribute('aria-label', 'Move backward');
    this.backBtn.title = 'Move backward';
    this.backBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5 9 12 16 19 9" /></svg>`;

    this._bindButton(this.fwdBtn, this._fwdPointers, -1);
    this._bindButton(this.backBtn, this._backPointers, 1);
  }

  _now() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  _bindButton(btn, set, dir) {
    const start = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const pid = e.pointerId ?? 0;
      set.add(pid);
      this._pulseDir = dir;
      this._pulseUntil = this._now() + TAP_GLIDE_MS;
      btn.classList.add('is-active');
      if (btn.setPointerCapture && e.pointerId != null) {
        try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      this.update();
    };
    const end = (e) => {
      e.stopPropagation();
      const pid = e.pointerId ?? 0;
      set.delete(pid);
      if (set.size === 0) btn.classList.remove('is-active');
      this.update();
    };
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
    btn.addEventListener('lostpointercapture', end);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  update() {
    const fwd = this._fwdPointers.size > 0;
    const back = this._backPointers.size > 0;
    let z = 0;
    if (fwd && !back) z = -1;
    else if (back && !fwd) z = 1;
    else if (!fwd && !back && this._pulseDir !== 0 && this._now() < this._pulseUntil) z = this._pulseDir;
    else if (!fwd && !back) this._pulseDir = 0;
    this.input.setVirtual(this.virtualName, z);
    return z;
  }

  dispose() {
    this.input.setVirtual(this.virtualName, 0);
    if (this.root && this.root.parentNode) this.root.parentNode.removeChild(this.root);
  }
}
