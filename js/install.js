// Installing SkyRoam as an app: registers the service worker and runs the menu's install button.
import { t } from './i18n.js';

const asApp = new URLSearchParams(location.search).has('app');   // read now: the game tidies its address
const installed = () => navigator.standalone === true || ['fullscreen', 'standalone', 'minimal-ui'].some(m => matchMedia(`(display-mode: ${m})`).matches && !document.fullscreenElement);
const isApple = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function setupInstall(toast) {
  const button = document.getElementById('installBtn'), help = document.getElementById('installHelp'), text = document.getElementById('installText');
  let offer = null;
  // work done in development stays uncached, so an edit is seen at the next reload
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || asApp)) {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('Service worker not available', e));
  }
  button.hidden = installed();
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; button.hidden = false; });
  addEventListener('appinstalled', () => { offer = null; button.hidden = true; toast(t('installDone'), 3000); });
  button.addEventListener('click', async () => {
    if (offer) { const o = offer; offer = null; try { await o.prompt(); await o.userChoice; } catch (e) { console.warn('Install prompt failed', e); } return; }
    // iPhones and some browsers have no install prompt: show the steps instead
    text.textContent = t(isApple() ? 'installApple' : 'installOther');
    if (help.showModal) help.showModal(); else toast(text.textContent, 8000);
  });
}
