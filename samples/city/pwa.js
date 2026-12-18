// Progressive Web App integration: service worker registration, in-app Home Screen install
// button (Chromium beforeinstallprompt + iOS Safari Add to Home Screen guide), automatic
// hiding when running in standalone mode, and offline connectivity toast.
import { injectStyle, UIDom } from '@vibe/engine/ui';
import { registerSW } from 'virtual:pwa-register';

const CSS = `
.city-pwa-btn{
  position:fixed;
  top:max(16px,env(safe-area-inset-top));
  right:max(16px,env(safe-area-inset-right));
  z-index:25;
  display:inline-flex;
  align-items:center;
  gap:7px;
  padding:8px 13px;
  border-radius:999px;
  border:1.5px solid rgba(255,255,255,.72);
  background:rgba(15,23,42,.58);
  color:#ffffff;
  font:600 13px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
  letter-spacing:.01em;
  box-shadow:0 6px 20px rgba(0,0,0,.28);
  backdrop-filter:blur(10px);
  -webkit-backdrop-filter:blur(10px);
  cursor:pointer;
  user-select:none;
  transition:transform .15s ease,background .15s ease;
}
.city-pwa-btn:hover{background:rgba(15,23,42,.78)}
.city-pwa-btn:active{transform:scale(.96)}
.city-pwa-btn svg{width:15px;height:15px;flex:none}
.city-pwa-modal-backdrop{
  position:fixed;
  inset:0;
  z-index:60;
  display:flex;
  align-items:center;
  justify-content:center;
  padding:20px;
  background:rgba(15,23,42,.55);
  backdrop-filter:blur(6px);
  -webkit-backdrop-filter:blur(6px);
}
.city-pwa-modal{
  width:100%;
  max-width:340px;
  border-radius:18px;
  padding:22px 20px 18px;
  background:#ffffff;
  color:#0f172a;
  font:400 14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
  box-shadow:0 20px 45px rgba(0,0,0,.35);
}
.city-pwa-modal h3{
  margin:0 0 10px;
  font:700 17px/1.25 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
}
.city-pwa-modal ol{
  margin:0 0 16px;
  padding-left:18px;
  color:#334155;
}
.city-pwa-modal li+li{margin-top:6px}
.city-pwa-modal-close{
  width:100%;
  border:0;
  border-radius:10px;
  padding:10px 14px;
  background:#1d4ed8;
  color:#ffffff;
  font:600 14px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
  cursor:pointer;
}
.city-offline-toast{
  position:fixed;
  bottom:max(16px,env(safe-area-inset-bottom));
  left:max(16px,env(safe-area-inset-left));
  z-index:40;
  display:inline-flex;
  align-items:center;
  gap:8px;
  padding:7px 12px;
  border-radius:10px;
  background:rgba(217,119,6,.92);
  color:#ffffff;
  font:600 12px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
  box-shadow:0 6px 18px rgba(0,0,0,.28);
  backdrop-filter:blur(8px);
}
.city-offline-dot{
  width:8px;
  height:8px;
  border-radius:50%;
  background:#ffffff;
}
@media (max-width:640px){
  .city-pwa-btn{top:max(12px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));padding:7px 11px;font-size:12px}
}
`;

export function initCityPWA() {
  injectStyle('city-pwa-css', CSS);
  const { el } = UIDom;

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      registerSW({ immediate: true });
    } catch (e) {
      console.warn('[pwa] service worker registration skipped', e);
    }
  }

  const isStandalone = () =>
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator?.standalone === true;

  const isIOS = /iphone|ipad|ipod/i.test(window.navigator?.userAgent || '');

  let deferredPrompt = null;
  let installBtn = null;
  let iosModal = null;

  const removeInstallUI = () => {
    if (installBtn && installBtn.parentNode) installBtn.parentNode.removeChild(installBtn);
    installBtn = null;
    if (iosModal && iosModal.parentNode) iosModal.parentNode.removeChild(iosModal);
    iosModal = null;
  };

  const openIOSGuide = () => {
    if (iosModal) return;
    iosModal = el('div', 'city-pwa-modal-backdrop', document.body);
    const card = el('div', 'city-pwa-modal', iosModal);
    card.innerHTML = `
      <h3>Add City Map to Home Screen</h3>
      <ol>
        <li>Tap the <strong>Share</strong> button in Safari&apos;s toolbar.</li>
        <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
        <li>Tap <strong>Add</strong> to launch full-screen like an app.</li>
      </ol>
    `;
    const closeBtn = el('button', 'city-pwa-modal-close', card);
    closeBtn.type = 'button';
    closeBtn.textContent = 'Got it';
    closeBtn.addEventListener('click', () => {
      if (iosModal && iosModal.parentNode) iosModal.parentNode.removeChild(iosModal);
      iosModal = null;
    });
    iosModal.addEventListener('click', (e) => {
      if (e.target === iosModal) closeBtn.click();
    });
  };

  const ensureInstallButton = (mode) => {
    if (isStandalone() || installBtn) return;
    installBtn = el('button', 'city-pwa-btn', document.body);
    installBtn.type = 'button';
    installBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 3v12" />
        <path d="m7 11 5 5 5-5" />
        <path d="M5 21h14" />
      </svg>
      <span>${mode === 'ios' ? 'Add to Home' : 'Install App'}</span>
    `;
    installBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (mode === 'ios' && !deferredPrompt) {
        openIOSGuide();
        return;
      }
      if (!deferredPrompt) return;
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        deferredPrompt = null;
        removeInstallUI();
      }
    });
  };

  if (!isStandalone()) {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      if (installBtn) {
        const label = installBtn.querySelector('span');
        if (label) label.textContent = 'Install App';
      } else {
        ensureInstallButton('prompt');
      }
    });

    if (isIOS) ensureInstallButton('ios');
  }

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    removeInstallUI();
  });

  // Non-intrusive offline connectivity toast
  let offlineToast = null;
  const syncOnline = () => {
    const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    if (online) {
      if (offlineToast && offlineToast.parentNode) offlineToast.parentNode.removeChild(offlineToast);
      offlineToast = null;
    } else if (!offlineToast) {
      offlineToast = el('div', 'city-offline-toast', document.body);
      const dot = el('span', 'city-offline-dot', offlineToast);
      dot.setAttribute('aria-hidden', 'true');
      const txt = el('span', '', offlineToast);
      txt.textContent = 'Offline Mode — Cached map data active';
    }
  };
  syncOnline();
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
}
