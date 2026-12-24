// The one Google ad on the website. The game itself (play.html) never loads this file.
// Fill both from the AdSense account; while either is empty nothing is loaded from Google and the ad's place stays hidden.
// Consent in Europe is asked by Google's own certified message (AdSense > Privacy & messaging); keep Auto ads off.
export const ADSENSE = { client: '', slot: '' };

/** True when both values look like AdSense's own: ca-pub- and 16 digits, and a 10 digit slot. */
export const adsReady = ({ client, slot }) => /^ca-pub-\d{16}$/.test(client) && /^\d{10}$/.test(slot);

function load(box, { client, slot }) {
  const unit = document.createElement('ins');
  unit.className = 'adsbygoogle';
  Object.assign(unit.dataset, { adClient: client, adSlot: slot, adFormat: 'horizontal', fullWidthResponsive: 'false' });
  box.append(unit);
  const script = document.createElement('script');
  script.async = true; script.crossOrigin = 'anonymous';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`;
  script.onerror = () => { box.closest('[data-ad]').hidden = true; };   // blocked: no empty frame
  document.head.append(script);
  (window.adsbygoogle = window.adsbygoogle || []).push({});
}

export function setupAds(settings = ADSENSE) {
  const on = adsReady(settings);
  document.querySelectorAll('[data-ads-only]').forEach(el => { el.hidden = !on; });
  const place = document.querySelector('[data-ad]');
  if (!on || !place) return;
  place.hidden = false;
  // only when the visitor comes near it: the flight above stays fast and Google is not contacted before that
  const near = new IntersectionObserver(seen => {
    if (!seen.some(s => s.isIntersecting)) return;
    near.disconnect(); load(place.querySelector('.ad__box'), settings);
  }, { rootMargin: '50% 0px' });
  near.observe(place);
  document.querySelectorAll('[data-consent]').forEach(b => b.addEventListener('click', () => {
    const fc = window.googlefc = window.googlefc || {};
    (fc.callbackQueue = fc.callbackQueue || []).push(() => window.googlefc.showRevocationMessage?.());
  }));
}
