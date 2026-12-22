// KAAN's panoramic display: a status strip, four large pages and a row of small ones, all live.
import { eicas } from './cockpit.js';

const FONT = '"Barlow Condensed", "Arial Narrow", Arial, sans-serif';
const BACK = '#0d0b0a', LINE = '#d8bf93', LIME = '#cbf24e', MINT = '#8fe6cf', WHITE = '#f2f0ea', RED = '#ff5040', AMBER = '#ffb52e';
const R2D = 180 / Math.PI, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), pad = v => String(Math.round(v) % 360).padStart(3, '0');

const whole = v => String(Math.round(v) || 0);   // no "-0"
function put(g, s, x, y, size, color = LIME, align = 'left') { g.font = `700 ${size}px ${FONT}`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(s, x, y); }
function page(g, x, y, w, h, draw) { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(w, h); g.restore(); }
function strokes(g, color, width, path) { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); path(); g.stroke(); }

/** Attitude with speed, altitude and heading around it. */
function flight(g, w, h, d) {
  const S = h * 0.062, bx = w * 0.27, bw = w * 0.46, by = h * 0.17, bh = h * 0.78, cx = bx + bw / 2, cy = by + bh * 0.46, k = bh / 48;
  put(g, 'FLT', w * 0.04, h * 0.07, S); put(g, pad(d.hdg), cx, h * 0.095, S * 1.25, WHITE, 'center'); put(g, 'CNTL>', w * 0.97, h * 0.07, S * 0.85, LIME, 'right');
  g.save(); g.beginPath(); g.rect(bx, by, bw, bh); g.clip(); g.translate(cx, cy); g.rotate(-d.roll / R2D); g.translate(0, d.pitch * k);
  const far = w + h; g.fillStyle = '#2c8fc4'; g.fillRect(-far, -far * 3, far * 2, far * 3); g.fillStyle = '#8f3f2a'; g.fillRect(-far, 0, far * 2, far * 3);
  strokes(g, WHITE, Math.max(1.4, h * 0.007), () => { g.moveTo(-far, 0); g.lineTo(far, 0); });
  for (let p = -90; p <= 90; p += 5) {
    if (!p || Math.abs(p - d.pitch) > 30) continue;
    const l = bw * 0.16, y = -p * k; g.setLineDash(p < 0 ? [bw * 0.035, bw * 0.02] : []);
    strokes(g, WHITE, Math.max(1.2, h * 0.006), () => { g.moveTo(-l * 1.5, y); g.lineTo(-l * 0.6, y); g.moveTo(l * 0.6, y); g.lineTo(l * 1.5, y); }); g.setLineDash([]);
    put(g, String(Math.abs(p)), -l * 1.95, y, S * 0.72, WHITE, 'center'); put(g, String(Math.abs(p)), l * 1.95, y, S * 0.72, WHITE, 'center');
  }
  g.restore();
  strokes(g, '#ffe14d', Math.max(2, h * 0.011), () => { g.moveTo(cx - bw * 0.2, cy); g.lineTo(cx - bw * 0.07, cy); g.lineTo(cx, cy + bh * 0.04); g.lineTo(cx + bw * 0.07, cy); g.lineTo(cx + bw * 0.2, cy); });
  [['KM/H', d.spd, WHITE], ['MACH', (d.s.speed / 340).toFixed(2), LIME], ['V/S', `${d.vs >= 0 ? '+' : ''}${d.vs.toFixed(0)}`, LIME]].forEach(([n, v, c], i) => { put(g, n, w * 0.04, h * (0.27 + i * 0.25), S * 0.75, MINT); put(g, typeof v === 'number' ? String(Math.round(v)) : v, w * 0.04, h * (0.355 + i * 0.25), S * (i ? 1.1 : 1.5), c); });
  [['ALT M', d.alt, WHITE], ['AGL', d.agl, LIME], ['ROLL', Math.abs(d.roll), LIME]].forEach(([n, v, c], i) => { put(g, n, w * 0.97, h * (0.27 + i * 0.25), S * 0.75, MINT, 'right'); put(g, String(Math.round(v)), w * 0.97, h * (0.355 + i * 0.25), S * (i ? 1.1 : 1.5), c, 'right'); });
}

/** Tactical picture: range arcs, track line, traffic and the next ring. */
function tactical(g, w, h, d) {
  const S = h * 0.062, cx = w / 2, cy = h * 0.86, R = Math.min(w * 0.60, h * 0.74), range = d.nav ? 5000 : 20000, up = d.hdg / R2D;
  for (let i = 1; i <= 4; i++) strokes(g, LINE, Math.max(1.2, h * (i === 4 ? 0.008 : 0.005)), () => g.arc(cx, cy, (R * i) / 4, Math.PI * 1.04, Math.PI * 1.96));
  for (let a = 0; a < 360; a += 10) {
    const t = a / R2D - up; if (Math.cos(t) < 0.12) continue;
    const s = Math.sin(t), c = -Math.cos(t), l = a % 30 ? 0.97 : 0.93; strokes(g, LINE, Math.max(1, h * 0.005), () => { g.moveTo(cx + s * R, cy + c * R); g.lineTo(cx + s * R * l, cy + c * R * l); });
    if (a % 30 === 0) put(g, String(a / 10), cx + s * R * 0.86, cy + c * R * 0.86, S * 0.8, LINE, 'center');
  }
  strokes(g, WHITE, Math.max(1.4, h * 0.007), () => { g.moveTo(cx, cy - h * 0.05); g.lineTo(cx, cy - R); }); g.fillStyle = WHITE; g.fillRect(cx - S * 0.25, cy - R - S * 0.25, S * 0.5, S * 0.5);
  g.fillStyle = MINT; g.beginPath(); for (const [a, b] of [[0, -1], [0.75, 0.7], [0, 0.35], [-0.75, 0.7]]) g.lineTo(cx + a * S * 0.55, cy + b * S * 0.6); g.fill();
  for (const a of d.traffic || []) {
    if (a.dist > range) continue;
    const t = Math.atan2(a.de, a.dn) - up, r = (a.dist / range) * R, x = cx + Math.sin(t) * r, y = cy - Math.cos(t) * r, near = !a.ground && a.dist < 3000 && Math.abs(a.dAlt) < 300;
    strokes(g, near ? AMBER : MINT, Math.max(1.4, h * 0.007), () => { g.arc(x, y, S * 0.34, 0, Math.PI * 2); g.moveTo(x, y - S * 0.34); g.lineTo(x, y - S * 0.7); });
  }
  if (d.nav) { const r = Math.min(1, d.nav.dist / range) * R, x = cx + Math.sin(d.nav.rel) * r, y = cy - Math.cos(d.nav.rel) * r; strokes(g, LIME, Math.max(2, h * 0.01), () => g.arc(x, y, S * 0.42, 0, Math.PI * 2)); put(g, `${(d.nav.dist / 1000).toFixed(1)} KM`, w * 0.97, h * 0.93, S, LIME, 'right'); }
  put(g, 'TSD', w * 0.03, h * 0.07, S); put(g, `HDG ${pad(d.hdg)}`, w * 0.03, h * 0.93, S * 0.9, MINT); put(g, `${range / 1000} KM`, w * 0.97, h * 0.07, S, LIME, 'right');
}

/** The nose camera as a warm grey picture that follows the real horizon. */
function sensor(g, w, h, d, run) {
  const S = h * 0.062, k = h / 30, far = w + h;
  g.save(); g.translate(w / 2, h / 2); g.rotate(-d.roll / R2D); g.translate(0, d.pitch * k);
  const sky = g.createLinearGradient(0, -h, 0, 0), land = g.createLinearGradient(0, 0, 0, h * 0.8);
  sky.addColorStop(0, '#5d4a30'); sky.addColorStop(1, '#efe2c4'); land.addColorStop(0, '#b79c6b'); land.addColorStop(1, '#4a3820');
  g.fillStyle = sky; g.fillRect(-far, -far * 3, far * 2, far * 3); g.fillStyle = land; g.fillRect(-far, 0, far * 2, far * 3);
  // relief lines run towards the viewer with the ground speed
  const low = clamp(1500 / Math.max(60, d.agl), 0.12, 2.2);
  for (let i = 0; i < 9; i++) { const z = i + 1 - run, y = (h * 0.42 * low) / z; if (y < h * 1.2) strokes(g, `rgba(60,42,20,${(0.5 / Math.sqrt(z)).toFixed(2)})`, Math.max(1, (h * 0.012) / Math.sqrt(z)), () => { g.moveTo(-far, y); g.lineTo(far, y); }); }
  for (let i = -8; i <= 8; i++) strokes(g, 'rgba(60,42,20,0.20)', Math.max(1, h * 0.004), () => { g.moveTo(i * w * 0.02, 0); g.lineTo(i * w * 0.45, h * 1.2); });
  g.restore();
  strokes(g, 'rgba(255,250,235,0.9)', Math.max(1.3, h * 0.006), () => { const a = h * 0.05, b = h * 0.17; g.moveTo(w / 2 - b, h / 2); g.lineTo(w / 2 - a, h / 2); g.moveTo(w / 2 + a, h / 2); g.lineTo(w / 2 + b, h / 2); g.moveTo(w / 2, h / 2 - b); g.lineTo(w / 2, h / 2 - a); g.moveTo(w / 2, h / 2 + a); g.lineTo(w / 2, h / 2 + b); g.moveTo(w / 2 + h * 0.27, h / 2); g.arc(w / 2, h / 2, h * 0.27, 0, Math.PI * 2); });
  put(g, 'EO  WIDE', w * 0.03, h * 0.07, S, '#1b2a10'); put(g, `${d.pitch >= 0 ? '+' : ''}${d.pitch.toFixed(1)}°`, w * 0.97, h * 0.93, S, WHITE, 'right');
}
function engine(g, w, h, d, o) {
  const S = h * 0.062; g.save(); g.translate(0, h * 0.09); eicas(g, 0, 0, w, h * 0.78, d, o.n1, o.engine); g.restore();
  g.fillStyle = BACK; g.fillRect(0, h * 0.72, w, h * 0.28); put(g, 'ENG', w * 0.04, h * 0.07, S); put(g, `THR ${Math.round(d.s.throttle * 100)}%`, w * 0.04, h * 0.80, S * 1.1, WHITE);
  g.fillStyle = '#2a2720'; g.fillRect(w * 0.04, h * 0.88, w * 0.92, h * 0.05); g.fillStyle = LIME; g.fillRect(w * 0.04, h * 0.88, w * 0.92 * d.s.throttle, h * 0.05);
}

/** The aircraft from above with its wheels. */
function planform(g, w, h, d) {
  const cx = w / 2, cy = h * 0.46, k = Math.min(w * 0.36, h * 0.36), half = [[0, -1.1], [0.12, -0.7], [0.24, -0.3], [0.95, 0.35], [0.95, 0.5], [0.34, 0.48], [0.62, 0.86], [0.58, 0.98], [0.16, 0.84]];
  strokes(g, LIME, Math.max(1.4, h * 0.016), () => { half.forEach(([a, b], i) => g[i ? 'lineTo' : 'moveTo'](cx + a * k, cy + b * k)); [...half].reverse().forEach(([a, b]) => g.lineTo(cx - a * k, cy + b * k)); });
  const down = d.gear > 0.96, moving = !down && d.gear > 0.04;
  for (const [a, b] of [[0, -0.5], [-0.27, 0.3], [0.27, 0.3]]) { g.fillStyle = down ? '#4dff7c' : moving ? AMBER : '#3a382c'; g.beginPath(); g.arc(cx + a * k, cy + b * k, k * 0.09, 0, Math.PI * 2); g.fill(); }
  put(g, down ? 'GEAR DN' : moving ? 'GEAR ...' : 'GEAR UP', cx, h * 0.92, h * 0.125, down ? '#4dff7c' : moving ? AMBER : LIME, 'center');
}
function rose(g, w, h, d) {
  const r = Math.min(w, h) * 0.36, cx = w / 2, cy = h * 0.46, up = d.hdg / R2D;
  strokes(g, LINE, Math.max(1.2, h * 0.012), () => { g.arc(cx, cy, r, 0, Math.PI * 2); g.moveTo(cx + r * 0.5, cy); g.arc(cx, cy, r * 0.5, 0, Math.PI * 2); for (let i = 0; i < 12; i++) { const t = i * Math.PI / 6 - up; g.moveTo(cx + Math.sin(t) * r, cy - Math.cos(t) * r); g.lineTo(cx + Math.sin(t) * r * 0.86, cy - Math.cos(t) * r * 0.86); } });
  ['N', 'E', 'S', 'W'].forEach((s, i) => { const t = i * Math.PI / 2 - up; put(g, s, cx + Math.sin(t) * r * 0.70, cy - Math.cos(t) * r * 0.70, h * 0.12, i ? WHITE : RED, 'center'); });
  put(g, `HSI ${pad(d.hdg)}`, cx, h * 0.92, h * 0.125, LIME, 'center');
}
function rows(g, w, h, list) { const k = h / (list.length + 0.3); list.forEach(([a, b, c], i) => { put(g, a, w * 0.05, k * (i + 0.7), Math.min(k * 0.8, w * 0.13), MINT); put(g, b, w * 0.95, k * (i + 0.7), Math.min(k * 0.8, w * 0.14), c || WHITE, 'right'); }); }
function radar(g, w, h) {
  const r = Math.min(w * 0.46, h * 0.70), cx = w / 2, cy = h * 0.80, t = Math.sin(performance.now() * 0.0016) * 1.0;
  strokes(g, LINE, Math.max(1.2, h * 0.012), () => { for (const q of [1, 0.6]) { g.moveTo(cx + Math.sin(-1.05) * r * q, cy - Math.cos(1.05) * r * q); g.arc(cx, cy, r * q, -Math.PI / 2 - 1.05, -Math.PI / 2 + 1.05); } g.moveTo(cx + Math.sin(-1.05) * r, cy - Math.cos(1.05) * r); g.lineTo(cx, cy); g.lineTo(cx + Math.sin(1.05) * r, cy - Math.cos(1.05) * r); });
  strokes(g, LIME, Math.max(1.6, h * 0.018), () => { g.moveTo(cx, cy); g.lineTo(cx + Math.sin(t) * r, cy - Math.cos(t) * r); }); put(g, 'WX', cx, h * 0.92, h * 0.125, LIME, 'center');
}

/** What the caution field says: [text, colour] or null. */
export function caution(d, vstall) {
  if (d.ground) return null;
  if (d.spd < vstall * 1.08) return ['STALL', RED];
  if (d.gear < 0.5 && d.agl < 150 && d.vs < -8) return ['PULL UP', RED];
  return d.gear > 0.04 && d.gear < 0.96 ? ['GEAR MOVING', AMBER] : null;
}

export function ladKaan(g, w, h, d, o) {
  const top = h * 0.105, foot = h * 0.235, mid = h - top - foot, fuel = Math.round(7200 - d.s.throttle * 30), warn = caution(d, o.vstall), S = top * 0.40, lw = Math.max(1.4, h * 0.006);
  g.fillStyle = BACK; g.fillRect(0, 0, w, h);
  [['FUEL', `${(fuel / 1000).toFixed(1)}`, 0.015], ['THR', `${Math.round(d.s.throttle * 100)}`, 0.115], ['G', (1 + Math.abs(d.inp.pitch) * 3 * Math.min(1, d.s.speed / 150)).toFixed(1), 0.205]].forEach(([a, b, x]) => { put(g, a, w * x, top * 0.30, S * 0.82, MINT); put(g, b, w * x, top * 0.70, S * 1.15); });
  put(g, 'CAUTION', w * 0.30, top * 0.30, S * 0.82, MINT); put(g, warn ? warn[0] : 'NONE', w * 0.30, top * 0.70, S * 1.1, warn ? warn[1] : LIME);
  put(g, 'AP', w * 0.44, top * 0.30, S * 0.9); put(g, 'AT', w * 0.44, top * 0.70, S * 0.9);
  strokes(g, LINE, lw, () => { for (const s of [-1, 1]) { g.moveTo(w * 0.5 + s * w * 0.006, top * 0.2); g.lineTo(w * 0.5 + s * w * 0.024, top * 0.5); g.lineTo(w * 0.5 + s * w * 0.006, top * 0.8); g.closePath(); } });
  [['COM 1', '118.70', 0.55], ['COM 2', '121.50', 0.65], ['NAV', '110.50', 0.75], ['XPDR', '7000', 0.85]].forEach(([a, b, x]) => { put(g, a, w * x, top * 0.30, S * 0.82, MINT); put(g, b, w * x, top * 0.70, S * 1.05); });
  const t = new Date(); put(g, `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`, w * 0.985, top * 0.5, S * 1.25, WHITE, 'right');
  const q = w / 4; [flight, tactical, (a, b, c, e) => sensor(a, b, c, e, o.run || 0), (a, b, c, e) => engine(a, b, c, e, o)].forEach((draw, i) => page(g, i * q, top, q, mid, (pw, ph) => draw(g, pw, ph, d)));
  const y = top + mid, e = w / 8;
  [(pw, ph) => rose(g, pw, ph, d), (pw, ph) => rows(g, pw, ph, [['GS', String(Math.round(d.spd))], ['ALT', String(Math.round(d.alt))], ['AGL', String(Math.round(d.agl))], ['V/S', whole(d.vs)]]),
    (pw, ph) => planform(g, pw, ph, d), (pw, ph) => rows(g, pw, ph, [['PITCH', `${whole(d.pitch)}°`], ['ROLL', `${whole(d.roll)}°`], ['STICK', `${Math.round(d.inp.pitch * 100)}`], ['RUD', `${Math.round(d.inp.yaw * 100)}`]]),
    (pw, ph) => radar(g, pw, ph), (pw, ph) => rows(g, pw, ph, [['TFC', String((d.traffic || []).length)], ['WPT', d.nav ? (d.nav.dist / 1000).toFixed(1) : '--'], ['WIND', o.wind ? 'ON' : '--'], ['TERR', d.agl < 150 && !d.ground ? 'LOW' : 'OK', d.agl < 150 && !d.ground ? AMBER : LIME]]),
    (pw, ph) => rows(g, pw, ph, [['HYD', 'OK', LIME], ['ELEC', 'OK', LIME], ['FCS', 'OK', LIME], ['OXY', 'OK', LIME]]), (pw, ph) => rows(g, pw, ph, [['FUEL', String(fuel)], ['L', String(fuel >> 1)], ['R', String(fuel - (fuel >> 1))], ['BINGO', '1500', LINE]]),
  ].forEach((draw, i) => page(g, i * e, y, e, foot, draw));
  strokes(g, LINE, lw, () => { g.moveTo(0, top); g.lineTo(w, top); g.moveTo(0, y); g.lineTo(w, y); for (let i = 1; i < 4; i++) { g.moveTo(i * q, top); g.lineTo(i * q, y); } for (let i = 1; i < 8; i++) { g.moveTo(i * e, y); g.lineTo(i * e, h); } });
}
