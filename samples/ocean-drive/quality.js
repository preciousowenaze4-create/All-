// Safe, probe-free quality configuration for the Ocean Drive district inside the unified city explorer.
const hasWindow = typeof window !== 'undefined';
const hasNav = typeof navigator !== 'undefined';

export const IS_TOUCH = hasWindow && typeof window.matchMedia === 'function'
  ? (window.matchMedia('(pointer: coarse)').matches || ((hasNav ? navigator.maxTouchPoints : 0) > 0 && !window.matchMedia('(pointer: fine)').matches))
  : false;

const TIERS = {
  medium: {
    cloudOctaves: 2,
    oceanGrid: { rings: 96, segs: 84 },
    sandRows: 110,
    sandDetail: 256,
    printFade: [20, 32],
    wrack: 2200,
    farFoliage: 0.65,
    signAtlas: 0.65,
    hotelFar: Infinity,
    shadowTaps: 2,
    shadowFilter: 'lite',
    shadowMap: [1024, 1024],
    shadowStep: 1.8,
  },
  low: {
    cloudOctaves: 2,
    oceanGrid: { rings: 64, segs: 56 },
    sandRows: 80,
    sandDetail: 128,
    printFade: [14, 22],
    wrack: 1200,
    farFoliage: 0.5,
    signAtlas: 0.5,
    hotelFar: Infinity, // keep all real Ocean Drive buildings/hotels rendered across every device
    shadowTaps: 2,
    shadowFilter: 'lite',
    shadowMap: [512, 512],
    shadowStep: 2.5,
  },
};

function detectTier() {
  if (!hasNav) return 'medium';
  const ua = navigator.userAgent || '';
  const minSide = hasWindow && window.screen ? Math.min(window.screen.width, window.screen.height) : 800;
  const iPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1);
  const phone = !iPad && (/iPhone|iPod|Android.*Mobile|Mobile.*Firefox|IEMobile|Opera Mini/i.test(ua) || (IS_TOUCH && minSide < 600));
  return phone ? 'low' : 'medium';
}

const tier = detectTier();
export const QUALITY = { tier, detected: tier, ...TIERS[tier] };
