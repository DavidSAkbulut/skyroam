// Sharp key panels and display frames for the 3D cockpits, drawn over the parts of the models whose photo
// textures are too coarse to read: the F-16's integrated control panel, the F/A-18's up-front control and the
// push-button frames around the displays. lit: 0 (night) … 1 (full daylight).
/** Adds a rounded rectangle to the path; older browsers lack roundRect. */
function rr(g, x, y, w, h, r) {
  if (g.roundRect) { g.roundRect(x, y, w, h, r); return; }
  const k = Math.min(r, w / 2, h / 2);
  g.moveTo(x + k, y); g.arcTo(x + w, y, x + w, y + h, k); g.arcTo(x + w, y + h, x, y + h, k);
  g.arcTo(x, y + h, x, y, k); g.arcTo(x, y, x + w, y, k); g.closePath();
}
const FONT = '"Barlow Condensed", "Arial Narrow", Arial, sans-serif';
const shade = (v, lit, blue = 0) => { const k = 0.10 + 0.90 * lit; return `rgb(${Math.round(v * k)},${Math.round(v * k)},${Math.round((v + blue) * k)})`; };
// lettering is white paint by day and lit from behind, greenish, at night
const ink = lit => (lit > 0.35 ? `rgba(226,230,226,${0.55 + 0.4 * lit})` : 'rgba(150,245,185,0.92)');

function label(g, s, x, y, size, color, align = 'center') {
  g.font = `700 ${size}px ${FONT}`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(s, x, y);
}
function box(g, x, y, w, h, r, fill, stroke) {
  g.beginPath(); rr(g, x, y, w, h, r); g.fillStyle = fill; g.fill();
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = Math.max(1, w * 0.03); g.stroke(); }
}
/** A raised key: shadow below, light on the top edge. */
function key(g, x, y, w, h, lit, tone = 58) {
  box(g, x + w * 0.03, y + h * 0.07, w, h, w * 0.12, 'rgba(0,0,0,0.65)');
  const f = g.createLinearGradient(0, y, 0, y + h); f.addColorStop(0, shade(tone + 34, lit, 4)); f.addColorStop(0.14, shade(tone, lit, 4)); f.addColorStop(1, shade(tone * 0.72, lit, 4));
  box(g, x, y, w, h, w * 0.12, f, shade(22, lit));
}
function screw(g, x, y, r, lit) {
  const f = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r); f.addColorStop(0, shade(125, lit)); f.addColorStop(1, shade(48, lit));
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = f; g.fill();
  g.strokeStyle = shade(15, lit); g.lineWidth = r * 0.3; g.beginPath(); g.moveTo(x - r * 0.6, y - r * 0.35); g.lineTo(x + r * 0.6, y + r * 0.35); g.stroke();
}
function knob(g, x, y, r, lit) {
  g.beginPath(); g.arc(x + r * 0.08, y + r * 0.14, r * 1.05, 0, Math.PI * 2); g.fillStyle = 'rgba(0,0,0,0.6)'; g.fill();
  const f = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r); f.addColorStop(0, shade(118, lit)); f.addColorStop(0.55, shade(62, lit)); f.addColorStop(1, shade(28, lit));
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = f; g.fill();
  g.strokeStyle = shade(20, lit); g.lineWidth = r * 0.07;
  for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke(); }
}
function plate(g, w, h, lit, tone, r) {
  const f = g.createLinearGradient(0, 0, w * 0.3, h); f.addColorStop(0, shade(tone + 10, lit, 3)); f.addColorStop(1, shade(tone - 6, lit, 3));
  box(g, 0, 0, w, h, r, f, shade(tone + 34, lit));
}

/** F-16 integrated control panel. Sizes are fractions of the panel. */
export function icp(g, w, h, lit) {
  plate(g, w, h, lit, 32, w * 0.03);
  const c = ink(lit), X = v => v * w, Y = v => v * h, S = w * 0.028;
  ['COM1', 'COM2', 'IFF', 'LIST', 'A-A', 'A-G'].forEach((s, i) => {
    const x = X(0.145 + i * 0.139), y = Y(0.125), r = w * 0.042;
    g.beginPath(); g.arc(x, y + r * 0.1, r * 1.12, 0, Math.PI * 2); g.fillStyle = 'rgba(0,0,0,0.6)'; g.fill();
    const f = g.createLinearGradient(0, y - r, 0, y + r); f.addColorStop(0, shade(96, lit)); f.addColorStop(1, shade(46, lit)); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = f; g.fill();
    label(g, s, x, y + r * 0.05, S * 0.98, c);
  });
  const K = [['1', 'T-ILS'], ['2', 'ALOW'], ['3', ''], ['RCL', ''], ['4', 'STPT'], ['5', 'CRUS'], ['6', 'TIME'], ['ENTR', ''], ['7', 'MARK'], ['8', 'FIX'], ['9', 'A-CAL'], ['0', 'M-SEL']];
  K.forEach(([n, s], i) => {
    const kw = w * 0.098, kh = h * 0.128, x = X([0.185, 0.320, 0.455, 0.612][i % 4]) - kw / 2, y = Y([0.31, 0.485, 0.66][Math.floor(i / 4)]) - kh / 2;
    key(g, x, y, kw, kh, lit);
    if (n.length > 1) label(g, n, x + kw / 2, y + kh / 2, S * 1.05, c);
    else { label(g, n, x + kw / 2, y + kh * (s ? 0.36 : 0.5), S * 1.45, c); if (s) label(g, s, x + kw / 2, y + kh * 0.76, S * 0.74, c); }
  });
  // thumbwheels: reticle depression, brightness, raster, contrast
  [[0.035, 0.31, 'SYM'], [0.035, 0.73, 'BRT'], [0.965, 0.31, 'DEPR'], [0.965, 0.73, 'CONT']].forEach(([x, y, s]) => {
    const ww = w * 0.034, hh = h * 0.23; box(g, X(x) - ww / 2, Y(y) - hh / 2, ww, hh, ww * 0.2, shade(70, lit), shade(12, lit));
    g.strokeStyle = shade(18, lit); g.lineWidth = Math.max(1, hh * 0.018); for (let i = 1; i < 12; i++) { const yy = Y(y) - hh / 2 + (hh * i) / 12; g.beginPath(); g.moveTo(X(x) - ww * 0.42, yy); g.lineTo(X(x) + ww * 0.42, yy); g.stroke(); }
    label(g, s, X(x < 0.5 ? x + 0.045 : x - 0.05), Y(y) - hh * 0.60, S * 0.72, c);
  });
  // data command switch
  const dx = X(0.385), dy = Y(0.855), dr = w * 0.036; g.fillStyle = shade(150, lit);
  g.beginPath(); rr(g, dx - dr, dy - dr * 0.3, dr * 2, dr * 0.6, dr * 0.2); rr(g, dx - dr * 0.3, dy - dr, dr * 0.6, dr * 2, dr * 0.2); g.fill(); knob(g, dx, dy, dr * 0.42, lit);
  label(g, 'RTN', dx - dr * 1.75, dy, S * 0.8, c); label(g, 'SEQ', dx + dr * 1.75, dy, S * 0.8, c);
  // rocker, warning reset and drift cut-out
  knob(g, X(0.595), Y(0.855), w * 0.03, lit); label(g, 'WX', X(0.595), Y(0.945), S * 0.72, c);
  const toggle = (x, y, a, b) => { knob(g, X(x), Y(y), w * 0.018, lit); box(g, X(x) - w * 0.008, Y(y) - h * 0.045, w * 0.016, h * 0.05, w * 0.008, shade(200, lit)); label(g, a, X(x), Y(y) - h * 0.078, S * 0.68, c); label(g, b, X(x), Y(y) + h * 0.05, S * 0.68, c); };
  toggle(0.185, 0.87, 'DRIFT C/O', 'NORM'); toggle(0.815, 0.36, 'GAIN', 'LVL'); toggle(0.815, 0.61, 'FLIR', 'UP/DN'); toggle(0.815, 0.87, 'WARN', 'RESET');
  for (const [x, y] of [[0.022, 0.035], [0.978, 0.035], [0.022, 0.965], [0.978, 0.965]]) screw(g, X(x), Y(y), w * 0.011, lit);
}

/** F/A-18 up-front control: scratchpad, five option windows, keypad and mode keys. d: live flight values. */
export function ufcHornet(g, w, h, lit, d) {
  plate(g, w, h, lit, 40, w * 0.02);
  const c = ink(lit), X = v => v * w, Y = v => v * h, S = w * 0.032, green = '#8dffb0';
  const glass = (x, y, ww, hh, s, size, align = 'right') => {
    box(g, X(x), Y(y), X(ww), Y(hh), w * 0.006, '#040a06', shade(16, lit));
    g.save(); g.shadowColor = green; g.shadowBlur = size * 0.2; label(g, s, align === 'right' ? X(x + ww) - size * 0.4 : X(x) + size * 0.4, Y(y + hh / 2) + size * 0.05, size, green, align); g.restore();
  };
  glass(0.14, 0.06, 0.40, 0.13, `${String(Math.round(d.hdg) % 360).padStart(3, '0')}   ${Math.round(d.spd)}`, h * 0.10);
  [`ATTH`, `HSEL`, `BALT`, `RALT`, `CPL`].forEach((s, i) => {
    const y = 0.06 + i * 0.137, on = i === (d.gear > 0.5 ? 3 : 2);
    key(g, X(0.60), Y(y + 0.012), w * 0.055, h * 0.10, lit, 70);
    glass(0.67, y, 0.20, 0.118, (on ? ':' : ' ') + s, h * 0.085, 'left');
  });
  ['1', '2 N', '3', '4 W', '5', '6 E', '7', '8 S', '9', 'CLR', '0', 'ENT'].forEach((s, i) => {
    const kw = w * 0.105, kh = h * 0.115, x = X(0.165 + (i % 3) * 0.125), y = Y(0.235 + Math.floor(i / 3) * 0.133);
    key(g, x, y, kw, kh, lit, 64); label(g, s, x + kw / 2, y + kh / 2, s.length > 2 && !s.includes(' ') ? S : S * 1.2, c);
  });
  ['A/P', 'IFF', 'TCN', 'ILS', 'D/L', 'BCN', 'ON/OFF'].forEach((s, i) => {
    const kw = w * 0.088, kh = h * 0.10, x = X(0.155 + i * 0.1), y = Y(0.86); key(g, x, y, kw, kh, lit, 64); label(g, s, x + kw / 2, y + kh / 2, s.length > 4 ? S * 0.72 : S * 0.92, c);
  });
  glass(0.03, 0.62, 0.075, 0.17, '7', h * 0.13); glass(0.895, 0.62, 0.075, 0.17, '14', h * 0.13);
  for (const [x, y, s] of [[0.067, 0.40, 'VOL 1'], [0.933, 0.40, 'VOL 2'], [0.067, 0.90, 'COMM 1'], [0.933, 0.90, 'COMM 2']]) { knob(g, X(x), Y(y), w * 0.032, lit); label(g, s, X(x), Y(y) - h * 0.115, S * 0.72, c); }
  for (const [x, y] of [[0.03, 0.06], [0.97, 0.06]]) screw(g, X(x), Y(y), w * 0.010, lit);
}

/** Up-front panel of the Hürjet and the Hürkuş: a live window between mode keys, over a row of radio keys and knobs. */
export function ufcp(g, w, h, lit, d, drawWindow) {
  plate(g, w, h, lit, 34, w * 0.025);
  const c = ink(lit), X = v => v * w, Y = v => v * h, S = w * 0.036;
  const put = (s, x, y, kw = 0.125, kh = 0.135) => { key(g, X(x) - X(kw) / 2, Y(y) - Y(kh) / 2, X(kw), Y(kh), lit, 60); label(g, s, X(x), Y(y), s.length > 3 ? S * 0.92 : S * 1.08, c); };
  ['A/A', 'A/G', 'NAV'].forEach((s, i) => put(s, 0.105, 0.135 + i * 0.175));
  ['ENT', 'CLR', 'MENU'].forEach((s, i) => put(s, 0.895, 0.135 + i * 0.175));
  box(g, X(0.195), Y(0.05), X(0.61), Y(0.52), w * 0.012, shade(14, lit), shade(74, lit));
  g.save(); g.translate(X(0.212), Y(0.075)); g.beginPath(); g.rect(0, 0, X(0.576), Y(0.47)); g.clip(); drawWindow(g, X(0.576), Y(0.47), d); g.restore();
  ['COM1', 'COM2', 'IFF', 'TCN', 'ILS', 'DL'].forEach((s, i) => put(s, 0.105 + i * 0.158, 0.675, 0.132, 0.13));
  [['BRT', 0.13], ['CONT', 0.36], ['VOL', 0.64], ['SYM', 0.87]].forEach(([s, x]) => { knob(g, X(x), Y(0.86), w * 0.036, lit); label(g, s, X(x) + w * 0.078, Y(0.86), S * 0.72, c); });
  knob(g, X(0.5), Y(0.86), w * 0.018, lit); box(g, X(0.492), Y(0.80), w * 0.016, h * 0.06, w * 0.008, shade(200, lit));
  for (const [x, y] of [[0.02, 0.035], [0.98, 0.035], [0.02, 0.965], [0.98, 0.965]]) screw(g, X(x), Y(y), w * 0.011, lit);
}

/** The frame around a display with five push buttons on each side. The glass is 0,0 – w,h; edge: how far the
 *  frame reaches past it, as [left, top, right, bottom] fractions. */
export function bezel(g, w, h, lit, [l, t, r, b]) {
  const L = l * w, T = t * h, R = r * w, B = b * h, x0 = -L, y0 = -T, W = w + L + R, H = h + T + B;
  g.save();
  g.beginPath(); rr(g, x0, y0, W, H, w * 0.05); rr(g, 0, 0, w, h, w * 0.03); g.clip('evenodd');
  g.save(); g.translate(x0, y0); plate(g, W, H, lit, 38, w * 0.05); g.restore();
  g.strokeStyle = shade(8, lit); g.lineWidth = w * 0.02; g.beginPath(); rr(g, 0, 0, w, h, w * 0.03); g.stroke();
  const k = Math.min(L, T, R, B, w * 0.12) * 0.62, mark = ink(lit), put = (x, y) => {
    key(g, x - k / 2, y - k / 2, k, k, lit, 72); g.strokeStyle = mark; g.lineWidth = Math.max(1, k * 0.09); g.strokeRect(x - k * 0.17, y - k * 0.17, k * 0.34, k * 0.34);
  };
  for (let i = 0; i < 5; i++) { const f = 0.14 + i * 0.18; put(f * w, -T * 0.52); put(f * w, h + B * 0.46); put(-L * 0.52, f * h); put(w + R * 0.52, f * h); }
  for (const [x, y] of [[x0 + L * 0.4, y0 + T * 0.4], [w + R * 0.6, y0 + T * 0.4], [x0 + L * 0.4, h + B * 0.62], [w + R * 0.6, h + B * 0.62]]) screw(g, x, y, k * 0.2, lit);
  g.restore();
}
