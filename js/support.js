// The "Support" links on the website and in the game menu. Put the PayPal.Me address here; while it is empty
// the links stay hidden. The ending (5EUR) is the suggested amount. Nothing is loaded from PayPal: it is a plain link that opens in a new tab.
export const SUPPORT_URL = 'https://paypal.me/sakbulut35/5EUR';

const HOSTS = ['paypal.me', 'www.paypal.me', 'paypal.com', 'www.paypal.com'];

/** The address if it is an https PayPal page with a path, else ''. */
export function supportLink(address) {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && !url.username && HOSTS.includes(url.hostname) && url.pathname.length > 1 ? url.href : '';
  } catch { return ''; }
}

export function setupSupport(address = SUPPORT_URL) {
  const href = supportLink(address);
  for (const a of document.querySelectorAll('[data-support]')) {
    a.hidden = !href;
    if (href) a.href = href;
  }
}
