/* global Cesium */
// What a real aircraft leaves in the air: afterburner flames, navigation lights and strobes,
// contrails in the cold air up high and vapour off the wing tips in a hard turn.
const D2R = Math.PI / 180;
const C3 = Cesium.Cartesian3;

function glowImage() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.12, 'rgba(255,255,255,.85)'); r.addColorStop(0.35, 'rgba(255,255,255,.18)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return c;
}

const FLAME = `
czm_material czm_getMaterial(czm_materialInput m) {
  czm_material o = czm_getDefaultMaterial(m);
  float s = m.st.t, flick = 0.88 + 0.12 * sin(time * 71.0 + s * 9.0);
  float diamonds = 0.55 + 0.45 * pow(abs(sin(s * 15.0 - 0.5)), 2.0);
  float body = pow(1.0 - s, 1.35) * smoothstep(0.0, 0.03, s + 0.02);
  float facing = pow(abs(dot(normalize(m.normalEC), normalize(m.positionToEyeEC))), 1.4);
  o.diffuse = mix(vec3(1.0, 0.80, 0.62), vec3(0.95, 0.38, 0.12), smoothstep(0.05, 0.75, s)) + vec3(0.15, 0.22, 0.6) * (1.0 - smoothstep(0.0, 0.18, s));
  o.emission = o.diffuse;
  o.alpha = clamp(body * diamonds * (0.42 + 0.58 * facing) * flick * power, 0.0, 1.0);
  return o;
}`;

/** Unit cone along -x (st.t runs from the nozzle to the tip). */
function flameGeometry() {
  const S = 24, T = 14, pos = [], nrm = [], st = [], idx = [];
  for (let j = 0; j <= T; j++) for (let i = 0; i <= S; i++) {
    const t = j / T, a = (i / S) * Math.PI * 2, r = 0.5 * (1 + 0.25 * Math.sin(t * 2.6)) * Math.pow(1 - t, 0.55);
    pos.push(-t, Math.cos(a) * r, Math.sin(a) * r); nrm.push(-0.2, Math.cos(a), Math.sin(a)); st.push(i / S, t);
  }
  for (let j = 0; j < T; j++) for (let i = 0; i < S; i++) { const k = j * (S + 1) + i; idx.push(k, k + 1, k + S + 1, k + 1, k + S + 2, k + S + 1); }
  const at = (n, v, type) => new Cesium.GeometryAttribute({ componentDatatype: type, componentsPerAttribute: n, values: type === Cesium.ComponentDatatype.DOUBLE ? new Float64Array(v) : new Float32Array(v) });
  return new Cesium.Geometry({
    attributes: { position: at(3, pos, Cesium.ComponentDatatype.DOUBLE), normal: at(3, nrm, Cesium.ComponentDatatype.FLOAT), st: at(2, st, Cesium.ComponentDatatype.FLOAT) },
    indices: new Uint16Array(idx), primitiveType: Cesium.PrimitiveType.TRIANGLES, boundingSphere: new Cesium.BoundingSphere(new C3(-0.5, 0, 0), 1),
  });
}

export class AircraftEffects {
  constructor(scene) {
    this.scene = scene;
    this.t = 0;
    this.flames = [];
    this.lights = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
    this.trails = scene.primitives.add(new Cesium.PolylineCollection());
    this.glow = glowImage();
    this.trail = [];
    this._tmp = new C3(); this._m = new Cesium.Matrix4();
  }

  /** plane: where the aircraft's real model sits in the body frame (noseX, bellyZ, gearH). */
  configure(ac, plane) {
    for (const f of this.flames) this.scene.primitives.remove(f.prim);
    this.flames = []; this.lights.removeAll(); this.clearTrail();
    const s = ac.base.spec || {}, len = s.len || 12, half = ac.span / 2;
    this.jet = ac.phys.engine === 'jet';
    const parts = ac.parts.filter(p => p.tag !== 'gear'), xs = p => (p.s === 'mesh' ? p.pos.filter((_, i) => i % 3 === 0) : [p.p[0] - (Array.isArray(p.d) ? p.d[0] / 2 : 0)]);
    const tail = parts.reduce((m, p) => xs(p).reduce((a, v) => Math.min(a, v), m), Infinity);
    const nose = tail + len, sweep = Math.tan((s.sweep || 0) * D2R) * half * 0.8;
    this.tips = [new C3(nose - len * 0.42 - sweep, half, 0), new C3(nose - len * 0.42 - sweep, -half, 0)];
    const m = ac.model;
    if (m?.tip) this.tips = [1, -1].map(k => new C3(plane.noseX - m.tip[2], k * m.tip[0], m.tip[1] - plane.gearH));   // measured on the real model
    this.engines = this.jet ? (s.engines?.count > 1 ? [1, -1].map(k => new C3(tail + len * 0.12, k * (s.engines.layout === 'underwing' ? half * 0.34 : 0.9), 0)) : [new C3(tail + len * 0.08, 0, 0)]) : [];
    // afterburners: supersonic military jets with their engines in the fuselage
    if (s.cat === 'military' && this.jet && s.vmax > 1150 && s.engines?.layout === 'internal' && !['f-117a', 'b-2'].includes(s.id)) {
      const twin = s.engines.count > 1, own = ac.model?.nozzle;   // measured on the real model, else guessed from the generated one
      const d = own ? own[3] : Math.min(1.25, (s.fus || 1.5) * (twin ? 0.5 : 0.62)), side = own ? own[0] : d * 0.62;
      const x = own ? (ac.model.fit ? plane.noseX : 0) - own[2] : tail + len * 0.035;
      const z = own ? own[1] + (!ac.model.fit ? 0 : ac.model.gear === false ? plane.bellyZ : -plane.gearH) : 0;
      for (const y of twin ? [side, -side] : [0]) {
        const material = new Cesium.Material({ translucent: true, fabric: { uniforms: { time: 0, power: 0 }, source: FLAME } });
        const prim = this.scene.primitives.add(new Cesium.Primitive({
          geometryInstances: new Cesium.GeometryInstance({ geometry: flameGeometry() }), asynchronous: false, show: false,
          appearance: new Cesium.MaterialAppearance({ material, flat: true, translucent: true, closed: false, renderState: { cull: { enabled: false }, depthTest: { enabled: true }, depthMask: false, blending: Cesium.BlendingState.ADDITIVE_BLEND } }),
        }));
        const glow = this.lights.add({ image: this.glow, imageId: 'glow', color: Cesium.Color.fromCssColorString('#ff9a4a'), sizeInMeters: true, width: d * 3.4, height: d * 3.4, show: false });
        this.flames.push({ prim, material, glow, at: new C3(x, y, z), d, len: len * 0.42 });
      }
    }
    const lamp = (p, css, size, blink) => { const b = this.lights.add({ image: this.glow, imageId: 'glow', color: Cesium.Color.fromCssColorString(css), sizeInMeters: true, width: size, height: size }); this.lamps.push({ b, p, blink, css }); };
    this.lamps = [];
    if ((s.year || 2000) > 1938) {
      const k = Math.min(2.4, 0.7 + half * 0.05);
      lamp(this.tips[0], '#ff2a1c', k, 0); lamp(this.tips[1], '#1cff6a', k, 0);
      lamp(new C3(tail, 0, 0.3), '#ffffff', k * 0.8, 0);
      lamp(this.tips[0], '#ffffff', k * 2.6, 1); lamp(this.tips[1], '#ffffff', k * 2.6, 1);
    }
  }

  clearTrail() { this.trail = []; this.trails.removeAll(); this.lines = null; }

  /** M: body → world. visible: the aircraft can be seen from outside. */
  update(dt, M, s, ac, dark, visible) {
    this.t += dt;
    const burn = Math.max(0, (s.throttle - 0.86) / 0.14);
    for (const f of this.flames) {
      f.power = (f.power || 0) + (burn - (f.power || 0)) * Math.min(1, dt * 6);
      f.prim.show = visible && f.power > 0.03;
      f.glow.show = f.prim.show;
      if (!f.prim.show) continue;
      f.glow.position = Cesium.Matrix4.multiplyByPoint(M, f.at, this._tmp);
      f.glow.color = Cesium.Color.fromCssColorString('#ff9a4a').withAlpha(f.power * (0.55 + 0.45 * dark) * (0.92 + Math.random() * 0.08));
      f.material.uniforms.time = this.t % 100; f.material.uniforms.power = f.power * (0.75 + dark * 0.6);
      const L = f.len * (0.55 + 0.45 * f.power) * (0.97 + Math.random() * 0.06);
      Cesium.Matrix4.multiplyByTranslation(M, f.at, this._m);
      Cesium.Matrix4.multiplyByScale(this._m, C3.fromElements(L, f.d, f.d, this._tmp), f.prim.modelMatrix);
    }
    const strobe = this.t % 1.25 < 0.05 || (this.t % 1.25 > 0.12 && this.t % 1.25 < 0.17);
    for (const l of this.lamps || []) {
      l.b.show = visible && (!l.blink || strobe);
      if (l.b.show) { l.b.position = Cesium.Matrix4.multiplyByPoint(M, l.p, this._tmp); l.b.color = Cesium.Color.fromCssColorString(l.css).withAlpha(0.45 + 0.55 * dark); }
    }
    this._trail(dt, M, s, visible);
  }

  _trail(dt, M, s, visible) {
    const turnRate = this._hdg === undefined || dt <= 0 ? 0 : Math.abs(Math.atan2(Math.sin(s.heading - this._hdg), Math.cos(s.heading - this._hdg))) / dt;
    this._hdg = s.heading;
    this._g = (this._g || 0) + ((s.speed * turnRate) / 9.81 - (this._g || 0)) * Math.min(1, dt * 4);
    const high = this.jet && s.h > 7600, pull = !high && s.speed > 110 && this._g > 2.6;
    const kind = high ? 'con' : pull ? 'vap' : null;
    this._since = (this._since || 0) + dt;
    const gap = high ? 0.12 : 0.035, life = high ? 14 : 0.9;
    if (kind && this._since > gap) {
      this._since = 0;
      this.trail.push({ t: this.t, kind, p: (high ? this.engines : this.tips).map(e => Cesium.Matrix4.multiplyByPoint(M, e, new C3())) });
    }
    while (this.trail.length && (this.t - this.trail[0].t > life || this.trail[0].kind !== (kind || this.trail[0].kind) || this.trail.length > 130)) this.trail.shift();
    const n = this.trail.length ? this.trail[0].p.length : 0;
    if (!n || this.trail.length < 2 || !visible) { if (this.lines) for (const l of this.lines) l.show = false; return; }
    if (!this.lines || this.lines.length !== n) {
      this.trails.removeAll();
      this.lines = Array.from({ length: n }, () => this.trails.add({ positions: [], width: 6, material: Cesium.Material.fromType('PolylineGlow', { glowPower: 0.55, taperPower: 1, color: Cesium.Color.WHITE.withAlpha(0.55) }) }));
    }
    const src = high ? this.engines : this.tips;
    this.lines.forEach((l, i) => {
      const pts = this.trail.map(q => q.p[i]);
      if (kind && src[i]) pts.push(Cesium.Matrix4.multiplyByPoint(M, src[i], new C3()));
      l.positions = pts; l.show = pts.length > 1; l.width = high ? 16 : 5;
      l.material.uniforms.color = Cesium.Color.WHITE.withAlpha(high ? 0.7 : Math.min(0.5, 0.15 + (this._g - 2.6) * 0.12));
    });
  }
}
