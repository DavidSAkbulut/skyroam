// The pilot's head in cockpit view: it sinks into the seat under load, leans with the turn, is pushed back by
// the engines and looks a little into the turn. Small on purpose, and off with "Reduce camera motion".
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TURN = Math.PI * 2;

export class Head {
  constructor() { this.reset(); }

  reset() { this.x = this.y = this.z = this.look = 0; this._heading = null; this._pitch = 0; this._speed = 0; }

  /** s: { heading, pitch, roll, speed } in radians and m/s. Offsets are metres: x forward, y left, z up. */
  update(dt, s, enabled) {
    if (dt <= 0) return this;
    if (this._heading === null) { this._heading = s.heading; this._pitch = s.pitch; this._speed = s.speed; }
    const turn = ((s.heading - this._heading + Math.PI * 3) % TURN) - Math.PI;
    const load = clamp((Math.abs(turn) * Math.abs(Math.sin(s.roll)) + (s.pitch - this._pitch)) / dt * s.speed / 9.81, -2, 7);
    const push = clamp((s.speed - this._speed) / dt / 9.81, -1.2, 1.2);
    this._heading = s.heading; this._pitch = s.pitch; this._speed = s.speed;
    const on = enabled ? 1 : 0, ease = rate => 1 - Math.exp(-rate * dt), bank = clamp(s.roll, -1.2, 1.2);
    this.z += (clamp(-0.007 * load, -0.04, 0.015) * on - this.z) * ease(4);
    this.x += (clamp(-0.03 * push, -0.03, 0.03) * on - this.x) * ease(3);
    this.y += (-0.022 * Math.sin(bank) * on - this.y) * ease(3);
    this.look += (0.13 * bank * on - this.look) * ease(2.2);
    return this;
  }
}
