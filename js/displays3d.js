// The live pages of the Hürjet's wide display and of the Hürkuş's three tall ones.
import { pfd, nd, eicas, headingDial } from './cockpit.js';

const FONT = '"Barlow Condensed", "Arial Narrow", Arial, sans-serif';
const CYAN = '#5fe3ff', GREEN = '#5dff9b', WHITE = '#eef4f8', AMBER = '#ffbf3a', LINE = '#28475c';

function put(g, s, x, y, size, color = WHITE, align = 'center', weight = 600) {
  g.font = `${weight} ${size}px ${FONT}`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(s, x, y);
}
function area(g, x, y, w, h, draw) { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); draw(); g.restore(); }
const pad = v => String(Math.round(v) % 360).padStart(3, '0');
const fuel = d => Math.round(7200 - d.s.throttle * 30);

/** Row of touch keys along an edge of the glass. */
function keys(g, names, x, y, w, h) {
  const k = w / names.length;
  names.forEach((n, i) => {
    g.strokeStyle = LINE; g.lineWidth = Math.max(1, h * 0.05); g.fillStyle = 'rgba(20,44,60,0.85)';
    g.fillRect(x + i * k + k * 0.04, y + h * 0.1, k * 0.92, h * 0.8); g.strokeRect(x + i * k + k * 0.04, y + h * 0.1, k * 0.92, h * 0.8);
    put(g, n, x + (i + 0.5) * k, y + h * 0.53, Math.min(h * 0.52, k * 0.26), WHITE);
  });
}

/** Attitude over the whole area, with speed and altitude boxes and a compass rose below. */
function widePfd(g, x, y, w, h, d) {
  area(g, x, y, w, h, () => {
    const cx = x + w / 2, cy = y + h * 0.40, ppd = h * 0.021;
    g.save(); g.translate(cx, cy); g.rotate(-d.roll * Math.PI / 180); g.translate(0, d.pitch * ppd);
    const far = w + h, sky = g.createLinearGradient(0, -h, 0, 0), land = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0c4fa8'); sky.addColorStop(1, '#5fa9e6'); land.addColorStop(0, '#a5743a'); land.addColorStop(1, '#5a3a17');
    g.fillStyle = sky; g.fillRect(-far, -far * 2, far * 2, far * 2); g.fillStyle = land; g.fillRect(-far, 0, far * 2, far * 2);
    g.strokeStyle = WHITE; g.lineWidth = Math.max(1.2, h * 0.005); g.beginPath(); g.moveTo(-far, 0); g.lineTo(far, 0);
    for (let p = -80; p <= 80; p += 5) { if (!p || Math.abs(p + d.pitch * -1) > 22) continue; const l = p % 10 ? w * 0.05 : w * 0.10; g.moveTo(-l, -p * ppd); g.lineTo(l, -p * ppd); }
    g.stroke();
    for (let p = -80; p <= 80; p += 10) if (p && Math.abs(p - d.pitch) < 20) { put(g, String(Math.abs(p)), -w * 0.135, -p * ppd, h * 0.045); put(g, String(Math.abs(p)), w * 0.135, -p * ppd, h * 0.045); }
    g.restore();
    g.strokeStyle = '#ffe14d'; g.lineWidth = Math.max(2, h * 0.012); g.beginPath();
    g.moveTo(cx - w * 0.13, cy); g.lineTo(cx - w * 0.05, cy); g.lineTo(cx - w * 0.025, cy + h * 0.035); g.moveTo(cx + w * 0.13, cy); g.lineTo(cx + w * 0.05, cy); g.lineTo(cx + w * 0.025, cy + h * 0.035); g.stroke();
    const box = (bx, s, unit) => { g.fillStyle = 'rgba(4,8,12,0.78)'; g.fillRect(bx - w * 0.095, cy - h * 0.055, w * 0.19, h * 0.11); g.strokeStyle = WHITE; g.lineWidth = Math.max(1, h * 0.004); g.strokeRect(bx - w * 0.095, cy - h * 0.055, w * 0.19, h * 0.11); put(g, s, bx, cy + h * 0.004, h * 0.085, GREEN, 'center', 700); put(g, unit, bx, cy - h * 0.085, h * 0.042); };
    box(x + w * 0.13, String(Math.round(d.spd)), 'KM/H'); box(x + w * 0.87, String(Math.round(d.alt)), 'M');
    const r = h * 0.21, ry = y + h * 0.80;
    g.fillStyle = 'rgba(4,8,12,0.55)'; g.beginPath(); g.arc(cx, ry, r * 1.12, 0, Math.PI * 2); g.fill(); headingDial(g, cx, ry, r, d.hdg);
    put(g, `V/S ${d.vs >= 0 ? '+' : ''}${d.vs.toFixed(0)}`, x + w * 0.13, y + h * 0.80, h * 0.05); put(g, `AGL ${Math.round(d.agl)}`, x + w * 0.87, y + h * 0.80, h * 0.05);
  });
}
/** Navigation page filling a rectangle: the square page centred, on the same black. */
function fillNd(g, x, y, w, h, d, wind) { area(g, x, y, w, h, () => { g.fillStyle = '#04080c'; g.fillRect(x, y, w, h); const s = Math.min(w, h); nd(g, x + (w - s) / 2, y + (h - s) / 2, s, d, d.nav, wind); }); }

/** Engine gauges in a narrow column, with the throttle below them. */
function engines(g, x, y, w, h, d, o) {
  area(g, x, y, w, h, () => {
    eicas(g, x, y, w, h, d, o.n1, o.engine);
    g.fillStyle = '#04080c'; g.fillRect(x, y + h * 0.82, w, h * 0.18);
    g.fillStyle = '#17303c'; g.fillRect(x + w * 0.12, y + h * 0.90, w * 0.76, h * 0.035); g.fillStyle = GREEN; g.fillRect(x + w * 0.12, y + h * 0.90, w * 0.76 * d.s.throttle, h * 0.035);
    put(g, `THR ${Math.round(d.s.throttle * 100)}%`, x + w / 2, y + h * 0.86, h * 0.05);
  });
}
/** Hürjet: attitude over the left half, engine in the middle, map on the right. */
export function ladHurjet(g, w, h, d, o) {
  const top = h * 0.07, bot = h * 0.09, ph = h - top - bot;
  g.fillStyle = '#04080c'; g.fillRect(0, 0, w, h);
  widePfd(g, 0, top, w * 0.48, ph, d);
  engines(g, w * 0.482, top, w * 0.216, ph, d, o);
  fillNd(g, w * 0.70, top, w * 0.30, ph, d, o.wind);
  g.fillStyle = '#0b2230'; g.fillRect(0, 0, w, top);
  [['HDG', pad(d.hdg)], ['FUEL', `${fuel(d)} KG`], ['THR', `${Math.round(d.s.throttle * 100)}%`], ['GEAR', d.gear > 0.96 ? 'DOWN' : d.gear < 0.04 ? 'UP' : '---']]
    .forEach(([n, v], i) => { put(g, n, w * (0.03 + i * 0.25), top * 0.54, top * 0.56, CYAN, 'left'); put(g, v, w * (0.085 + i * 0.25), top * 0.54, top * 0.68, WHITE, 'left', 700); });
  g.fillStyle = LINE; g.fillRect(w * 0.48, top, w * 0.002, ph); g.fillRect(w * 0.698, top, w * 0.002, ph);
  keys(g, ['PFD', 'HSI', 'ENG', 'FUEL', 'FCS', 'NAV', 'MAP', 'COMM', 'CHKL', 'MENU'], 0, h - bot, w, bot);
}

/** Hürkuş, centre: flight display above, flight data below. */
export function tallFlight(g, w, h, d, o) {
  g.fillStyle = '#04080c'; g.fillRect(0, 0, w, h); pfd(g, 0, 0, w, d, o.vmax, o.vstall);
  table(g, 0, w, w, h - w, [['MACH', (d.s.speed / 340).toFixed(2)]]);
}
/** Hürkuş, left: map above, flight data below. */
export function tallNav(g, w, h, d, o) {
  fillNd(g, 0, 0, w, w, d, o.wind); table(g, 0, w, w, h - w, [['AGL', `${Math.round(d.agl)} M`]]);
}
/** Hürkuş, right: engine above, systems below. */
export function tallEngine(g, w, h, d, o) {
  const top = h * 0.68; g.fillStyle = '#04080c'; g.fillRect(0, 0, w, h); engines(g, 0, 0, w, top, d, o);
  table(g, 0, top, w, h - top, [['FUEL', `${Math.round(fuel(d) / 12)} KG`], ['GEAR', d.gear > 0.96 ? 'DOWN' : d.gear < 0.04 ? 'UP' : '---']]);
}
function table(g, x, y, w, h, rows) {
  g.fillStyle = '#04080c'; g.fillRect(x, y, w, h); const k = h / rows.length;
  rows.forEach(([n, v], i) => { g.strokeStyle = LINE; g.lineWidth = 1; g.strokeRect(x + w * 0.05, y + i * k + k * 0.06, w * 0.90, k * 0.88); put(g, n, x + w * 0.10, y + (i + 0.53) * k, k * 0.55, CYAN, 'left'); put(g, v, x + w * 0.90, y + (i + 0.53) * k, k * 0.60, GREEN, 'right', 700); });
}
/** The small window of the up-front panel. */
export function upFront(g, w, h, d) {
  g.fillStyle = '#030a06'; g.fillRect(0, 0, w, h);
  const size = Math.min(h * 0.22, w * 0.135);
  [[`H ${pad(d.hdg)}`, 'C 118.70'], [`S ${Math.round(d.spd)}`, 'N 110.50'], [`A ${Math.round(d.alt)}`, 'X 7000']].forEach(([a, b], i) => { const y = h * (0.20 + i * 0.30); put(g, a, w * 0.05, y, size, GREEN, 'left', 700); put(g, b, w * 0.95, y, size, GREEN, 'right', 700); });
}
