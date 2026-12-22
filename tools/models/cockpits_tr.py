"""Builds the KAAN, Hürjet and Hürkuş cockpits in Blender, after public photos of the real ones.

  blender -b --factory-startup -P tools/models/cockpits_tr.py -- models/cockpits [kaan|hurjet|hurkus ...]

Everything is geometry, the lettering too, so it stays sharp at any distance and needs no textures.
Positions are metres from the pilot's eye: f forward, l left, u up. The exported glTF has x left, y up, z forward.
The corners of the live displays are printed for js/models3d.js.
"""
import json
import math
import sys
import bmesh
import bpy
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT, ONLY = ARGS[0], ARGS[1:]

# name: (base colour, metallic, roughness, emission)
MATS = {
    'black': ((.010, .010, .011), 0, .66, 0), 'panel': ((.017, .0175, .019), 0, .58, 0), 'key': ((.036, .037, .039), 0, .48, 0),
    'grey': ((.066, .070, .076), 0, .62, 0), 'grey2': ((.034, .036, .040), 0, .64, 0), 'slate': ((.026, .028, .033), 0, .62, 0),
    'metal': ((.40, .40, .42), 1, .38, 0), 'dark metal': ((.09, .09, .10), 1, .46, 0), 'white': ((.72, .72, .69), 0, .5, 0),
    'skin': ((.20, .215, .23), 0, .5, 0), 'dark skin': ((.030, .031, .034), 0, .75, 0), 'radome': ((.13, .14, .15), 0, .5, 0),
    'steel': ((.20, .205, .21), .35, .36, 0), 'seal': ((.15, .006, .006), 0, .6, 0),
    'red': ((.42, .014, .010), 0, .45, 0), 'yellow': ((.55, .31, .012), 0, .5, 0), 'orange': ((.62, .14, .015), 0, .45, .18),
    'green': ((.02, .34, .11), 0, .45, .18), 'screen': ((.004, .005, .006), 0, .16, 0), 'rubber': ((.0095, .0095, .010), 0, .9, 0),
    'cloth': ((.022, .023, .021), 0, .95, 0), 'mirror': ((.13, .17, .21), 0, .25, 0), 'glass': ((.10, .16, .13), 0, .08, 0),
}
PLAIN = {'skin', 'dark skin', 'radome', 'white', 'screen', 'mirror', 'glass'}   # no wear or baked shade on these
WORN = .62       # how bright a surface is next to its rubbed edges


def P(f, l, u):
    """Eye frame -> Blender (its glTF exporter turns z-up into y-up)."""
    return Vector((l, -f, u))


class Builder:
    """Collects faces per material, then makes one object of each: few draw calls."""

    def __init__(self):
        self.flat, self.smooth = {}, {}

    def add(self, mat, verts, faces, smooth=False):
        v, fc = (self.smooth if smooth else self.flat).setdefault(mat, ([], []))
        n = len(v)
        v.extend(verts)
        fc.extend([tuple(i + n for i in f) for f in faces])

    def finish(self):
        """Cut big faces up, then paint soft shade (rays against everything built), grime and rubbed edges per corner."""
        verts, faces = [], []
        for store in (self.flat, self.smooth):
            for mat, (v, fc) in store.items():
                if mat not in ('white', 'glass'):
                    n = len(verts)
                    verts += v
                    faces += [tuple(i + n for i in f) for f in fc]
        tree = BVHTree.FromPolygons(verts, faces)
        for smooth, store in ((False, self.flat), (True, self.smooth)):
            for mat, (v, fc) in store.items():
                me = bpy.data.meshes.new(mat)
                me.from_pydata(v, [], fc)
                bm = bmesh.new()
                bm.from_mesh(me)
                if mat not in PLAIN:
                    bmesh.ops.triangulate(bm, faces=bm.faces)
                    for limit in (.24, .12, .06, .032):
                        long = [e for e in bm.edges if e.calc_length() > limit]
                        if long:
                            bmesh.ops.subdivide_edges(bm, edges=long, cuts=1)
                            bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
                bm.normal_update()
                paint = bm.loops.layers.float_color.new('Color')
                seen = {}
                for f in bm.faces:
                    f.smooth = smooth
                    size = f.calc_area()
                    for lp in f.loops:
                        if mat in PLAIN:
                            lp[paint] = (1, 1, 1, 1)
                            continue
                        p, n = lp.vert.co, (lp.vert.normal if smooth else f.normal)
                        key = (round(p.x, 4), round(p.y, 4), round(p.z, 4), round(n.x, 1), round(n.y, 1), round(n.z, 1))
                        if key not in seen:
                            shade = occlusion(tree, p, n if n.dot(-p) >= 0 else -n)
                            grime = .80 + .34 * noise.fractal(p * 9, 1.0, 2.0, 4) + .16 * noise.noise(p * 70)
                            seen[key] = shade * max(.45, min(1.12, grime))
                        # narrow faces are chamfers: paint rubbed off in patches
                        rub = 1.0 if size < 3e-5 and noise.noise(p * 45) > -.12 else WORN
                        c = min(1, seen[key] * rub)
                        lp[paint] = (c, c, c * (1.0 if rub < 1 else .97), 1)
                bm.to_mesh(me)
                bm.free()
                me.color_attributes.active_color = me.color_attributes['Color']
                me.color_attributes.render_color_index = 0
                me.materials.append(material(mat))
                bpy.context.collection.objects.link(bpy.data.objects.new(mat + (' s' if smooth else ''), me))


RAYS = [Vector((math.sqrt(1 - (z := (i + .5) / 36)) * math.cos(i * 2.39996) * math.sqrt(1 + z), math.sqrt(1 - z) * math.sin(i * 2.39996) * math.sqrt(1 + z), z)) for i in range(36)]


def occlusion(tree, p, n, reach=.42):
    """1 in the open, towards 0 in corners and under edges."""
    side = n.orthogonal().normalized()
    up = n.cross(side)
    o, light, total = p + n * .0012, 0.0, 0.0
    for r in RAYS:
        hit = tree.ray_cast(o, side * r.x + up * r.y + n * r.z, reach)[3]
        total += r.z
        light += r.z * (1 if hit is None else min(1, hit / reach) ** .8)
    return .10 + .90 * (light / total) ** 1.55


def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    (r, g, b), metal, rough, glow = MATS[name]
    k = 1 if name in PLAIN else 1 / WORN
    r, g, b = min(1, r * k), min(1, g * k), min(1, b * k)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    s = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    s.inputs['Base Color'].default_value = (r, g, b, 1)
    s.inputs['Metallic'].default_value = metal
    s.inputs['Roughness'].default_value = rough
    if glow:
        s.inputs['Emission Color'].default_value = (r, g, b, 1)
        s.inputs['Emission Strength'].default_value = glow
    m.use_backface_culling = False
    return m


class Face:
    """A panel seen by the pilot: x to the right, y up along it, z out of it towards the pilot."""

    def __init__(self, B, f, l, u, tilt=0.0, yaw=0.0):
        # tilt: degrees the top leans away from the pilot (90 = lying flat); yaw: degrees it turns, + faces right
        t, y = math.radians(tilt), math.radians(yaw)
        self.B, self.o = B, P(f, l, u)
        right = P(-math.sin(y), -math.cos(y), 0)
        ahead = P(math.cos(y), -math.sin(y), 0)
        self.x, self.y = right, ahead * math.sin(t) + P(0, 0, 1) * math.cos(t)
        self.z = self.x.cross(self.y)

    def at(self, x, y, z=0):
        return self.o + self.x * x + self.y * y + self.z * z

    def corner(self, x, y, z=0):
        p = self.at(x, y, z)
        return [round(p.x, 4), round(p.z, 4), round(-p.y, 4)]

    def box(self, mat, x, y, w, h, z0, z1, ch=0.0):
        """Centred on x, y; from z0 to z1 with a chamfered front."""
        ch = min(ch, w * .45, h * .45, abs(z1 - z0))
        ring = lambda k, z: [self.at(x + sx * (w / 2 - k), y + sy * (h / 2 - k), z) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        v = ring(0, z0) + ring(0, z1 - ch) + ring(ch, z1)
        fc = [(8, 9, 10, 11)]
        for r in (0, 4):
            fc += [(r + i, r + (i + 1) % 4, r + 4 + (i + 1) % 4, r + 4 + i) for i in range(4)]
        self.B.add(mat, v, fc)

    def disc(self, mat, x, y, r0, r1, z0, z1, n=20, cap=True, smooth=True):
        a = [2 * math.pi * i / n for i in range(n)]
        v = [self.at(x + r0 * math.cos(t), y + r0 * math.sin(t), z0) for t in a] + [self.at(x + r1 * math.cos(t), y + r1 * math.sin(t), z1) for t in a]
        self.B.add(mat, v, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], smooth)
        if cap:
            self.B.add(mat, v[n:], [tuple(range(n))])

    def text(self, s, x, y, size, mat='white', z=.0014, align='CENTER'):
        size, z = max(size, .0046), z + .0008   # smaller letters break up on screen
        c = bpy.data.curves.new('t', 'FONT')
        c.body, c.size, c.align_x, c.align_y, c.resolution_u = s, size * 1.35, align, 'CENTER', 2
        o = bpy.data.objects.new('t', c)
        bpy.context.collection.objects.link(o)
        me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        self.B.add(mat, [self.at(x + v.co.x, y + v.co.y, z) for v in me.vertices], [tuple(p.vertices) for p in me.polygons])
        bpy.data.objects.remove(o)
        bpy.data.curves.remove(c)

    # ---- fittings
    def screw(self, x, y, r=.0032, z=0):
        self.disc('dark metal', x, y, r, r * .8, z, z + .0012, 10)
        self.box('black', x, y, r * 1.2, r * .28, z + .0010, z + .0014)

    def plate(self, x, y, w, h, title=None, mat='panel', z=.004, screws=True):
        self.box(mat, x, y, w, h, 0, z, .0015)
        if screws:
            for sx in (-1, 1):
                for sy in (-1, 1):
                    self.screw(x + sx * (w / 2 - .006), y + sy * (h / 2 - .006), z=z)
        if title:
            self.text(title, x, y + h / 2 - .007, .0042, z=z + .0005)

    def button(self, x, y, w, h, s=None, z=.004, mat='key', ink='white', size=None):
        self.box(mat, x, y, w, h, z, z + .005, .0016)
        if s:
            self.text(s, x, y, size or min(h * .56, w * 1.12 / max(len(s), 2)), ink, z + .0056)

    def knob(self, x, y, r, s=None, z=.004, turn=30):
        self.disc('black', x, y, r * 1.25, r * 1.2, z, z + .002, 24)
        self.disc('key', x, y, r, r * .86, z, z + .012, 14, smooth=False)
        a = math.radians(90 - turn)
        c, d = math.cos(a), math.sin(a)
        q = [(r * .1, -r * .07), (r * .8, -r * .07), (r * .8, r * .07), (r * .1, r * .07)]
        self.B.add('white', [self.at(x + p * c - k * d, y + p * d + k * c, z + .0124) for p, k in q], [(0, 1, 2, 3)])
        if s:
            self.text(s, x, y + r * 1.25 + .0052, .0038, z=z + .0005)

    def toggle(self, x, y, s=None, below=None, z=.004, up=True, guard=None):
        self.disc('metal', x, y, .0048, .0042, z, z + .003, 6, smooth=False)
        k = 1 if up else -1
        n, r0, r1 = 10, .0016, .0026
        a = [2 * math.pi * i / n for i in range(n)]
        v = [self.at(x + r0 * math.cos(t), y + r0 * math.sin(t), z + .003) for t in a] + [self.at(x + r1 * math.cos(t), y + k * .009 + r1 * math.sin(t), z + .017) for t in a]
        self.B.add('metal', v, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], True)
        self.B.add('metal', v[n:], [tuple(range(n))])
        if guard:
            self.box(guard, x, y, .013, .024, z + .001, z + .020, .003)
        if s:
            self.text(s, x, y + .0165, .0036, z=z + .0005)
        if below:
            self.text(below, x, y - .0145, .0036, z=z + .0005)

    def lamp(self, x, y, w, h, s, mat, z=.004):
        self.box('black', x, y, w + .003, h + .003, z, z + .002, .0006)
        self.box(mat, x, y, w, h, z, z + .004, .001)
        self.text(s, x, y, min(h * .55, w * 1.15 / len(s)), 'black' if mat != 'red' else 'white', z + .0046)

    def screen(self, x, y, w, h, z=.004, rim=.010, mat='black', name=None, edge=False):
        """A display: frame and sunk glass; edge: the game draws push buttons on the frame. Returns its corners for the live picture."""
        W, H = w + 2 * rim, h + 2 * rim
        for (cx, cy, cw, chh) in ((0, H / 2 - rim / 2, W, rim), (0, -H / 2 + rim / 2, W, rim), (-W / 2 + rim / 2, 0, rim, h), (W / 2 - rim / 2, 0, rim, h)):
            self.box(mat, x + cx, y + cy, cw, chh, 0, z + .006, .002)
        self.B.add('screen', [self.at(x + sx * w / 2, y + sy * h / 2, z) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)])
        if name and rim > .008:
            self.text(name, x, y - H / 2 + rim / 2, .0045, z=z + .0066)
        e = z + .0004
        return {**({'edge': [round(v, 4) for v in (rim / w, rim / h, rim / w, rim / h)]} if edge else {}), 'tl': self.corner(x - w / 2, y + h / 2, e), 'tr': self.corner(x + w / 2, y + h / 2, e), 'bl': self.corner(x - w / 2, y - h / 2, e)}


def tube(B, mat, pts, r, n=10, flat=1.0):
    """A tube through points given as (f, l, u)."""
    ps = [P(*p) for p in pts]
    rings = []
    for i, p in enumerate(ps):
        d = (ps[min(i + 1, len(ps) - 1)] - ps[max(i - 1, 0)]).normalized()
        ref = P(1, 0, 0) if abs(d.dot(P(1, 0, 0))) < .9 else P(0, 0, 1)
        a = d.cross(ref).normalized()
        b = d.cross(a)
        rr = r[i] if isinstance(r, (list, tuple)) else r
        rings.append([p + a * rr * math.cos(t) + b * rr * flat * math.sin(t) for t in (2 * math.pi * k / n for k in range(n))])
    v = [q for ring in rings for q in ring]
    fc = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(ps) - 1) for k in range(n)]
    B.add(mat, v, fc, True)
    B.add(mat, rings[0] + rings[-1], [tuple(range(n)), tuple(range(n, 2 * n))])


def loft(B, mat, sections, closed=False, smooth=False):
    """Skin through sections with the same number of (f, l, u) points."""
    n = len(sections[0])
    v = [P(*p) for s in sections for p in s]
    m = n if closed else n - 1
    B.add(mat, v, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(sections) - 1) for k in range(m)], smooth)


def mirror(half):
    """Half outline from the top centre down the left side -> whole outline, right to left."""
    return [(-l, u) for l, u in reversed(half)] + half[1 if half[0][0] < 1e-6 else 0:]


def hood(B, half, lip, aft, panel_f, tilt, front, out, inner, edge, smooth=False):
    """Glareshield: a shell from its aft lip over the instrument panel, forward to the windscreen."""
    o = mirror(half)
    top = max(u for _, u in o)
    cu = sum(u for _, u in o) / len(o)
    i_ = [(l * (1 - lip / .33), u - lip * max(0, min(1, (u - cu) / (top - cu) * 1.6))) for l, u in o]
    lean = lambda u: math.tan(math.radians(tilt)) * (u + .33)
    nose = lambda k: [(aft + (front - aft) * k, l * (1 - .42 * k * k), u - (.115 * k * k if u > cu else 0)) for l, u in o]
    loft(B, out, [[(aft + max(0, (cu - u)) * .12, l, u) for l, u in o]] + [nose(k / 6) for k in range(1, 7)], smooth=smooth)
    loft(B, edge, [[(aft + max(0, (cu - u)) * .12, l, u) for l, u in o], [(aft + .004 + max(0, (cu - u)) * .12, l, u) for l, u in i_]])
    loft(B, inner, [[(aft + .004 + max(0, (cu - u)) * .12, l, u) for l, u in i_], [(panel_f + lean(u) + .01, l, u) for l, u in i_]])
    B.add(inner, [P(panel_f + lean(u), l, u) for l, u in i_], [tuple(range(len(i_)))])
    B.add(out, [P(*p) for p in nose(1)], [tuple(range(len(o)))])


def tubwork(B, wall, sill_mat, sill, half, console, console_u, front=1.75):
    """Side walls, canopy rails, consoles, floor and the pilot's seat edge."""
    for s in (-1, 1):
        rail = [(-.7, half), (0, half), (.45, half * .985), (.8, half * .90), (1.2, half * .72), (front, half * .42)]
        loft(B, sill_mat, [[(f, s * (w - .035), sill - .012), (f, s * (w - .03), sill + .004), (f, s * (w + .035), sill + .004), (f, s * (w + .05), sill - .05)] for f, w in rail])
        loft(B, wall, [[(f, s * (w - .035), sill - .012), (f, s * (w - .02), sill - .10), (f, s * (w - .03), -1.0)] for f, w in rail])
        for i in range(9):   # canopy rail fittings
            f = -.35 + i * .10
            Face(B, f, s * (half - .036), sill - .030, 0, 90 * s).box('dark metal', 0, 0, .030, .014, 0, .004, .002)
        in_ = half - console
        loft(B, sill_mat, [[(f, s * (half - .02), console_u + .008), (f, s * in_, console_u), (f, s * (in_ - .012), console_u - .012), (f, s * (in_ - .012), -1.0)] for f in (-.6, .1, .56)])
        B.add(sill_mat, [P(.56, s * (half - .02), console_u + .008), P(.56, s * in_, console_u), P(.56, s * (in_ - .012), -1.0), P(.56, s * (half - .02), -1.0)], [(0, 1, 2, 3)])
    B.add('black', [P(-.7, half, -1.0), P(front, half, -1.0), P(front, -half, -1.0), P(-.7, -half, -1.0)], [(0, 1, 2, 3)])
    B.add('black', [P(1.05, half, -1.0), P(1.05, -half, -1.0), P(1.05, -half, -.42), P(1.05, half, -.42)], [(0, 1, 2, 3)])
    for s in (-1, 1):   # rudder pedals and shins of the seat cushion
        Face(B, .92, s * .13, -.80, 25).box('dark metal', 0, 0, .10, .13, 0, .02, .006)
        loft(B, 'cloth', [[(f, s * (.10 + a), -.62 - abs(a) * .6 - (.03 if f < 0 else 0)) for a in (-.075, -.04, 0, .04, .075)] for f in (-.4, 0, .22, .27)], smooth=True)


def trim(B, half, aft, lean, r, bow_f, bow_half, sill, height):
    """Things that break up the big surfaces: a padded lip, bolted cover plates, defog slots, grab handles, latches."""
    o = mirror(half)
    cu = sum(u for _, u in o) / len(o)
    lip = [(aft - .002 + max(0, cu - u) * .12, l, u) for l, u in o]
    tube(B, 'rubber', lip, r, 8)
    for a, b in zip(lip, lip[1:]):      # screws along the lip
        n = max(1, int((P(*a) - P(*b)).length / .055))
        for i in range(n):
            k = (i + .5) / n
            q = [a[c] + (b[c] - a[c]) * k for c in range(3)]
            Face(B, q[0] - r - .0005, q[1], q[2]).disc('metal', 0, 0, .0032, .0024, 0, .002, 8)
    top = max(u for _, u in half)
    for s in (-1, 1):
        # defog slot and a bolted cover on the shoulder of the coaming
        f = Face(B, aft + .12, s * .085, top - .012, 82)
        f.box('panel', 0, 0, .075, .10, -.02, .004, .002)
        for i in range(7):
            f.box('black', 0, -.036 + i * .012, .060, .005, .004, .0062, .001)
        for sx in (-1, 1):
            for sy in (-1, 1):
                f.disc('metal', sx * .033, sy * .045, .0032, .0024, .004, .0056, 8)
        # grab handle on the canopy arch
        at = lambda deg, out: (bow_f - .030 - out, s * (bow_half - .012) * math.cos(math.radians(deg)), sill + (height - sill) * math.sin(math.radians(deg)) ** .82)
        tube(B, 'dark metal', [at(24, 0), at(25, .028), at(30, .034), at(35, .028), at(36, 0)], .0065, 10)
        # latches and stencilled plates on the canopy rail
        for i, ff in enumerate((.30, .47, .64)):
            h = Face(B, ff, s * (bow_half * (.985 if ff < .5 else .93)), sill + .004, 90)
            h.box('dark metal', 0, 0, .030, .052, 0, .012, .004)
            h.box('metal', 0, .004, .010, .036, .012, .022, .003)
            h.disc('black', 0, -.012, .006, .005, .022, .026, 12)
        p = Face(B, .395, s * (bow_half * .97), sill + .005, 90)
        p.box('yellow', 0, 0, .040, .050, 0, .0016, .0005)
        for i in range(4):
            p.box('black', 0, -.0185 + i * .0125, .040, .0055, .0016, .0022, .0002)


def wall_details(B, half, sill):
    """What the side walls carry: riveted covers, a hose, a cable run, a map light."""
    for s in (-1, 1):
        for i, (f, w, h) in enumerate(((.62, .15, .10), (.44, .13, .13), (.28, .12, .10))):
            p = Face(B, f, s * (half * (.945 if f > .5 else .985) - .034), sill - .115 - .006 * i, 0, 90 * s + (-s * 9 if f > .5 else 0))
            p.box('panel', 0, 0, w, h, -.02, .007, .003)
            for sx in (-1, 0, 1):
                for sy in (-1, 1):
                    p.disc('dark metal', sx * (w / 2 - .009), sy * (h / 2 - .009), .0034, .0026, .007, .0088, 8)
            if i == 1:
                p.knob(-.02, .012, .013, 'FLOOD', z=.007)
                p.toggle(.030, .012, 'MAP', None, z=.007)
        tube(B, 'rubber', [(f, s * (half * .955 - .040 - .004 * math.sin(f * 21)), sill - .052 + .006 * math.sin(f * 13)) for f in [x * .05 for x in range(2, 17)]], .0075, 8)
        tube(B, 'dark metal', [(f, s * (half * .96 - .037), sill - .070) for f in (.10, .35, .60, .80)], .004, 8)
        for f in (.18, .36, .54, .72):
            Face(B, f, s * (half * .955 - .032), sill - .058, 0, 90 * s).box('dark metal', 0, 0, .012, .042, 0, .016, .003)


def bolts(B, f, half, sill, height, r, lean=0.0):
    for i in range(1, 24):
        a = math.pi * i / 24
        k = 1 - r * .1 / half
        Face(B, f + lean * math.sin(a) - r - .001, half * k * math.cos(a), sill + (height - sill) * k * math.sin(a) ** .82).disc('dark metal', 0, 0, .0042, .0034, 0, .0022, 8)


def grip(B, f, l, u, lean=0.0, scale=1.0, base=True):
    """Stick grip with its switches, on a rubber boot; f, l, u: where it leaves the console."""
    k = scale
    if base:
        Face(B, f, l, u, 90).disc('dark metal', 0, 0, .052 * k, .050 * k, 0, .012, 28)
        for i in range(4):
            Face(B, f, l, u + .012 + i * .010, 90).disc('rubber', 0, 0, (.044 - i * .006) * k, (.040 - i * .006) * k, 0, .010, 24)
    top = lambda h, df=0: (f + df * k, l + lean * h, u + .04 + h * k)
    tube(B, 'black', [top(0), top(.03, .004), top(.06, .010), top(.095, .012), top(.125, .006), top(.145, 0)], [.014 * k, .017 * k, .0205 * k, .019 * k, .023 * k, .017 * k], 14, 1.25)
    head = Face(B, *top(.135, -.012), 38)
    rows = [[head.at(.0265 * k * math.cos(a) * math.cos(b), .004 + .028 * k * math.sin(a) * math.cos(b), -.006 + .0165 * math.sin(b)) for a in (2 * math.pi * i / 20 for i in range(20))] for b in (math.radians(v) for v in (-88, -60, -30, 0, 25, 45, 60, 75, 88))]
    B.add('black', [v for row in rows for v in row], [(r * 20 + i, r * 20 + (i + 1) % 20, (r + 1) * 20 + (i + 1) % 20, (r + 1) * 20 + i) for r in range(8) for i in range(20)], True)
    head.disc('red', -.013 * k, .013 * k, .0055 * k, .005 * k, .008, .013, 14)
    head.disc('key', .012 * k, .012 * k, .0075 * k, .006 * k, .008, .018, 8, smooth=False)
    head.disc('metal', -.002 * k, -.007 * k, .0062 * k, .005 * k, .008, .017, 8, smooth=False)
    Face(B, *top(.10, .034), 0).box('red', 0, 0, .009, .022, -.012, .006, .003)


def throttle(B, f, l, u, twin=False):
    Face(B, f, l, u, 90).box('black', 0, 0, .062, .24, 0, .006, .002)
    fc = Face(B, f, l, u, 90)
    for i, s in enumerate(('MAX', 'MIL', 'IDLE', 'OFF')):
        fc.text(s, .041, .09 - i * .06, .0042, z=.007)
        fc.box('white', .030, .09 - i * .06, .006, .0012, .006, .0066)
    for s in ((-1, 1) if twin else (0,)):
        w = .030 if twin else .05
        x = l - s * .0165
        tube(B, 'dark metal', [(f + .01, x, u), (f + .015, x, u + .07)], .008, 10)
        g = Face(B, f + .012, x, u + .088, 78)
        g.box('black', 0, 0, w, .085, -.018, .018, .009)
        g.disc('key', 0, .022, .006, .005, .018, .026, 10)
        g.box('grey', 0, -.004, w * .5, .012, .018, .022, .002)


def side_panels(B, half, console, u, left, right):
    """Rows of switch panels lying on the consoles. Each entry: title, kind."""
    for s, rows in ((1, left), (-1, right)):
        x = s * (half - .02 - console / 2 + .004)
        f = .47
        for title, kind in rows:
            deep = .085 if kind != 'keys' else .115
            p = Face(B, f - deep / 2, x, u + .006, 88)
            w = console - .035
            p.plate(0, 0, w, deep, title)
            if kind == 'keys':
                for r in range(4):
                    for c in range(4):
                        p.button((c - 1.5) * w * .21, .026 - r * .0215, w * .17, .016, '123A456B789C*0#E'[r * 4 + c])
            elif kind == 'knobs':
                for c, n in enumerate(('VOL', 'CH', 'SQL')):
                    p.knob((c - 1) * w * .3, -.008, .0105, n, turn=c * 50 - 40)
            elif kind == 'switches':
                for c, n in enumerate(('BATT', 'GEN', 'FUEL', 'AVI')):
                    p.toggle((c - 1.5) * w * .23, -.004, n, 'OFF', up=c != 2)
            elif kind == 'guards':
                for c, (n, m) in enumerate((('CANOPY', 'yellow'), ('MASTER', 'red'))):
                    p.toggle((c - .5) * w * .42, -.004, n, 'SAFE', guard=m)
            f -= deep + .006


def up_front(face, x, y, w, h, z=.03):
    """Up-front control panel: a raised box; its keys and window are drawn live (ufcp in js/panels3d.js)."""
    face.box('panel', x, y, w, h, 0, z, .004)
    face.box('dark metal', x, y + h / 2 + .003, w * .96, .006, 0, z * .8, .002)
    m = .003
    q = lambda sx, sy: face.corner(x + sx * (w / 2 - m), y + sy * (h / 2 - m), z + .0006)
    return {'tl': q(-1, 1), 'tr': q(1, 1), 'bl': q(-1, -1)}


def head_up(B, f, u, w, h, post='dark metal'):
    """HUD: projector on the coaming, two posts and the edges of the combiner glass. Returns the picture's corners."""
    base = Face(B, f, 0, u, 78)
    base.box('black', 0, .02, w * .86, .13, -.03, .012, .006)
    base.disc('screen', 0, .03, .042, .042, .012, .018, 28)
    for s in (-1, 1):   # cast posts, a rail on the inside, clamps and bolts
        x = s * (w / 2 + .005)
        for wide, a0, a1, top, mat in ((.0085, -.040, .012, .62, 'black'), (.004, -.046, -.030, .50, 'dark metal'), (.006, .004, .030, .80, 'panel')):
            loft(B, mat, [[(f + a + k * .030, x + e * wide, u - .03 + k * (h * top + .03)) for a, e in ((a0 * (1 - .45 * k), -1), (a0 * (1 - .45 * k), 1), (a1, 1), (a1, -1))] for k in (0, .35, .36, 1)], closed=True)
        for k in (.18, .55, .92):
            c = Face(B, f - .040 + k * .045, x, u - .03 + k * (h * .60 + .03), 0)
            c.box('dark metal', 0, 0, .019, .010, -.02, .004, .002)
            c.disc('metal', 0, 0, .0030, .0024, .004, .0056, 8)
    cam = Face(B, f - .01, 0, u + .004, 0)
    cam.box('black', 0, .004, .034, .026, -.05, .012, .004)
    cam.disc('screen', 0, .004, .008, .008, .012, .015, 16)
    glass = Face(B, f + .012, 0, u + .015 + h / 2, 32)
    for y_ in (-1, 1):
        glass.box('glass', 0, y_ * h / 2, w, .0022, 0, .003, .0005)
    for s in (-1, 1):
        glass.box('glass', s * w / 2, 0, .0022, h, 0, .003, .0005)
    view = Face(B, f + .06, 0, 0.0)
    return {'tl': view.corner(-.125, .125), 'tr': view.corner(.125, .125), 'bl': view.corner(-.125, -.125)}


def bow(B, f, half, sill, r, mat, height, lean=0.0, flat=1.0):
    """Canopy arch over the pilot's view."""
    n = 22
    tube(B, mat, [(f + lean * math.sin(math.pi * i / n), half * math.cos(math.pi * i / n), sill + (height - sill) * math.sin(math.pi * i / n) ** .82) for i in range(n + 1)], r, 10, flat)


def mirror_glass(B, f, l, u, yaw):
    m = Face(B, f, l, u, 0, yaw)
    m.box('black', 0, 0, .115, .045, -.012, .002, .006)
    m.box('mirror', 0, 0, .103, .034, .002, .007, .001)


def gear_lever(face, x, y, z=.004):
    face.plate(x, y, .050, .092, 'LDG GEAR')
    face.box('black', x, y - .004, .010, .058, z, z + .002)
    face.box('metal', x, y + .012, .006, .012, z, z + .030, .001)
    face.disc('white', x, y + .012, .0125, .0125, z + .024, z + .036, 20)
    face.text('UP', x + .016, y + .020, .0036, z=z + .0005)
    face.text('DN', x + .016, y - .028, .0036, z=z + .0005)
    for i, (dx, dy) in enumerate(((0, -.034), (-.012, -.041), (.012, -.041))):
        face.disc('green', x + dx, y + dy, .0032, .0032, z, z + .002, 12)


# ------------------------------------------------------------------ the three cockpits
def side_plate(B, l, u, w, h):
    """A narrow equipment plate beside the display, bolted at the edge."""
    f = Face(B, .578, l, u, 12)
    f.box('panel', 0, 0, w, h, -.02, .004, .0015)
    for sx in (-1, 1):
        for k in (-1, 0, 1):
            f.disc('black', sx * (w / 2 - .005), k * (h / 2 - .008), .0036, .0030, .004, .0062, 8)
    return f


def hazard(f, x, y, w, h, z=.004):
    f.box('yellow', x, y, w, h, z, z + .001, .0002)
    for i in range(4):
        c = x - w / 2 + (i + .5) * w / 4
        f.B.add('black', [f.at(c + a * w * .055 + b * w * .07, y + b * h / 2, z + .0016) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)])


def nose(B, stations, edge, glare):
    """The aircraft ahead of the windscreen. stations: (forward, half width, height of the ridge); edge: 1 = sharp
    side edges as on a stealth aircraft, 0 = round; glare: (from, to) of the dark anti-glare paint on top."""
    def ring(f, w, u):
        out = []
        for i in range(25):
            a = math.pi * i / 24
            c, s = math.cos(a), math.sin(a)
            y = (1 - edge) * s + edge * (1 - abs(c)) ** .8      # round top, or two flanks that meet at a ridge
            out.append((f, w * c, u - w * (.95 - .33 * edge) * (1 - y)))
        return out
    fine = []
    for a, b in zip(stations, stations[1:]):
        fine += [tuple(a[i] + (b[i] - a[i]) * k / 4 for i in range(3)) for k in range(4)]
    fine.append(stations[-1])
    rings = [ring(*s) for s in fine]
    n = len(rings) - 1
    for mat, lo, hi in (('dark skin', 7, 18), ('skin', 0, 8), ('skin', 17, 25)):    # crown, then the flanks
        for r in range(n):
            f = rings[r][0][0]
            m = 'radome' if r >= n * .62 else mat if mat == 'skin' or glare[0] <= f < glare[1] else 'skin'
            loft(B, m, [rings[r][lo:hi], rings[r + 1][lo:hi]], smooth=True)
    for f, w, u in (stations[1], stations[2]):      # panel joints
        tube(B, 'dark skin', [(p[0], p[1], p[2] + .001) for p in ring(f, w, u)], .0022, 5)


def arch(B, f, half, sill, height):
    """Windscreen frame: a dark inner lip, a broad bare-metal band and the red seal outside it."""
    n = 30
    ring = [(math.cos(math.pi * i / n), math.sin(math.pi * i / n) ** .86) for i in range(n + 1)]
    at = lambda c, s, df, out: (f + df, (half + out) * c, sill + (height - sill + out) * s)
    for mat, a, b in (('black', (.075, -.004), (.030, -.001)), ('steel', (.030, 0), (-.012, .030)), ('black', (-.012, .030), (-.010, .040))):
        loft(B, mat, [[at(c, s, *a), at(c, s, *b)] for c, s in ring], smooth=True)
    tube(B, 'seal', [at(c, s, -.012, .044) for c, s in ring], .0048, 8)
    for i in range(2, n - 1, 2):
        c, s = ring[i]
        Face(B, *at(c, s, .026, .0035)).disc('dark metal', 0, 0, .0030, .0024, 0, .002, 8)
    for s in (-1, 1):   # grab handles
        g = lambda k, back: at(s * math.cos(math.radians(k)), math.sin(math.radians(k)) ** .86, -.004 - back, .018)
        tube(B, 'metal', [g(19, 0), g(20, .030), g(23, .038), g(31, .038), g(34, .030), g(35, 0)], .0062, 12)
        for k in (19, 35):
            Face(B, *g(k, 0)).box('dark metal', 0, 0, .026, .020, -.004, .004, .002)


def kaan():
    """Laid out like other fifth-generation fighters: one panoramic display right under a black coaming, no HUD
    (the helmet shows it), slim pedestal, upright plates at the knees, side stick, broad metal windscreen frame."""
    B, D = Builder(), []
    half = [(.262, -.118), (.288, -.136), (.300, -.250), (.385, -.320), (.392, -.60)]
    hood(B, half, .012, .555, .645, 12, 1.20, 'rubber', 'black', 'black')
    main = Face(B, .612, 0, -.262, 12)
    D.append({'k': 'ladk', **main.screen(0, 0, .510, .216, z=.010, rim=.013)})
    for i in range(8):
        for y in (-.1145, .1145):
            main.disc('dark metal', -.238 + i * .068, y, .0038, .0030, .016, .0185, 8)
    for s in (-1, 1):       # reading lamps under the lip
        lamp = Face(B, .575, s * .236, -.146, -30)
        lamp.disc('black', 0, 0, .017, .014, -.03, .010, 18)
        lamp.disc('white', 0, 0, .008, .008, .010, .0104, 14)
    top = Face(B, .72, 0, -.112, 86)
    top.box('black', 0, 0, .11, .016, -.01, .006, .002)
    # pedestal
    ped = Face(B, .585, 0, -.475, 12)
    ped.box('grey2', 0, -.09, .118, .36, -.08, 0, .003)
    k = Face(B, .580, 0, -.402, 12)
    k.box('panel', 0, 0, .128, .038, -.03, .006, .002)
    for x, n in ((-.030, 'BRT'), (.030, 'CONT')):
        k.knob(x, -.003, .0095, n, z=.006, turn=x * 900)
    for x in (-.054, -.010, .010, .054):
        k.box('key', x, -.002, .009, .024, .006, .010, .002)
    ped.plate(0, .010, .114, .086)
    D.append({'k': 'pfd', **ped.screen(.026, .012, .050, .062, z=.005, rim=.004)})
    for y in (.034, .010, -.014):
        ped.knob(-.038, y, .0085, None)
    ped.toggle(-.014, .010, None, None)
    ped.plate(.006, -.082, .100, .082)
    ped.plate(0, -.170, .114, .080, 'VENT')
    ped.disc('black', 0, -.172, .024, .018, .004, .016, 24)
    ped.box('metal', -.052, -.080, .010, .070, .002, .012, .004)
    # knee plates: gear on the left, canopy release on the right
    a, b = side_plate(B, .348, -.470, .046, .150), side_plate(B, .318, -.430, .050, .200)
    a.text('PARK BRK', 0, .058, .005, z=.0045)
    hazard(a, 0, .010, .034, .022)
    a.knob(0, .024, .013, None, z=.005, turn=40)
    a.box('green', 0, -.020, .026, .010, .004, .0055, .0005)
    a.toggle(0, -.046, 'LDG LT', None)
    b.text('GEAR', 0, .088, .005, z=.0045)
    b.box('key', 0, .062, .014, .014, .004, .007, .002)
    b.box('black', .004, .010, .009, .066, .004, .0055, .0005)
    b.box('metal', .004, .022, .006, .010, .004, .038, .001)
    b.box('rubber', .004, .022, .026, .016, .034, .052, .005)
    b.text('UP', -.014, .036, .0046, z=.0045)
    b.text('DN', -.014, -.018, .0046, z=.0045)
    b.box('red', 0, -.050, .017, .017, .004, .010, .002)
    b.toggle(0, -.080, None, None)
    a, b = side_plate(B, -.348, -.470, .046, .150), side_plate(B, -.318, -.430, .050, .200)
    b.text('CANOPY', 0, .088, .005, z=.0045)
    hazard(b, 0, -.004, .040, .062)
    b.box('red', .004, .006, .016, .060, .006, .030, .005)
    b.box('red', .004, .036, .022, .012, .006, .036, .004)
    b.knob(0, -.066, .010, None)
    a.text('OXY', 0, .058, .005, z=.0045)
    a.knob(0, .020, .014, None, turn=-50)
    a.toggle(0, -.036, 'FLOW', 'OFF')
    tubwork(B, 'black', 'grey2', -.245, .43, .150, -.475)
    for s in (-1, 1):       # bare metal strip and latch plates along the sill
        rail = [(-.4, .455), (0, .455), (.45, .448), (.72, .420)]
        loft(B, 'steel', [[(f, s * (w - .012), -.2385), (f, s * (w + .012), -.2375)] for f, w in rail])
        for f, w in ((.16, .430), (.36, .425), (.56, .408)):
            h = Face(B, f, s * w, -.240, 90)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    h.disc('metal', sx * .013, sy * .013, .0065, .0055, 0, .006, 10)
            h.box('dark metal', 0, 0, .026, .026, 0, .005, .002)
            h.box('black', 0, .045, .016, .040, 0, .0012, .0004)
    throttle(B, .50, .318, -.455, twin=True)
    grip(B, .50, -.338, -.462, lean=.04, scale=1.05)
    side_panels(B, .43, .150, -.475, [('ENGINE START', 'guards'), ('ELEC', 'switches')], [('SENSOR', 'switches')])
    # ejection handle between the knees
    loop = [(.27 + .01 * math.sin(t), .045 * math.cos(t), -.60 + .075 * math.sin(t)) for t in [math.pi * i / 16 for i in range(17)]]
    for i in range(16):
        tube(B, 'yellow' if i % 2 else 'black', loop[i:i + 2], .009, 10)
    arch(B, .74, .425, -.25, .285)
    nose(B, [(1.0, .60, -.175), (1.6, .56, -.178), (2.5, .46, -.220), (3.5, .32, -.300), (4.4, .17, -.400), (5.1, .012, -.495)], 1, (0, 1.9))
    v = Face(B, .72, 0, 0)
    D.append({'k': 'hud', 'tl': v.corner(-.125, .125), 'tr': v.corner(.125, .125), 'bl': v.corner(-.125, -.125)})
    B.finish()
    return D


def hurjet():
    """All black: wide display, up-front panel under the HUD, small standby display, side stick on the right."""
    B, D = Builder(), []
    half = [(.120, -.085), (.225, -.118), (.315, -.215), (.352, -.345), (.345, -.485)]
    hood(B, half, .014, .57, .665, 14, 1.22, 'rubber', 'black', 'panel')
    main = Face(B, .650, 0, -.330, 14)
    D.append({'k': 'lad', **main.screen(0, -.020, .515, .208, z=.006, rim=.017)})
    D.append({'k': 'ufcp', **up_front(main, 0, .149, .172, .122, z=.030)})
    main.lamp(-.130, .178, .030, .020, 'MASTER', 'orange')
    main.lamp(-.168, .172, .030, .020, 'FIRE', 'red')
    main.plate(.128, .142, .072, .070, None)
    D.append({'k': 'ai', **main.screen(.128, .144, .050, .050, z=.005, rim=.006)})
    main.disc('dark metal', -.135, .124, .023, .021, 0, .008, 26)      # clock and air outlet on the left
    D.append({'k': 'hdg', 'tl': main.corner(-.153, .142, .009), 'tr': main.corner(-.117, .142, .009), 'bl': main.corner(-.153, .106, .009)})
    main.plate(-.205, .118, .046, .052, 'CABIN', screws=False)
    for i in range(6):
        main.disc('orange' if i % 3 == 0 else 'key', -.216 + (i % 3) * .011, .122 - (i // 3) * .013, .0036, .0036, .004, .006, 10)
    main.plate(.205, .118, .046, .052, 'EPU', screws=False)
    main.toggle(.205, .112, None, 'NORM', guard='yellow')
    ped = Face(B, .595, 0, -.560, 22)
    ped.box('panel', 0, 0, .16, .19, -.10, 0, .005)
    ped.plate(0, .042, .150, .085, 'AIR COND / FUEL')
    ped.knob(-.038, .036, .017, 'MODE', turn=-30)
    for i, n in enumerate(('RAM', 'DEFOG')):
        ped.toggle(.014 + i * .032, .036, n, 'OFF', up=bool(i))
    ped.plate(0, -.045, .150, .070, None)
    ped.box('yellow', 0, -.030, .045, .012, .004, .022, .004)
    ped.text('PULL', 0, -.047, .006, 'yellow', .0046)
    tubwork(B, 'black', 'panel', -.245, .425, .150, -.485)
    left = Face(B, .59, .335, -.435, 30, 0)
    gear_lever(left, 0, 0)
    right = Face(B, .59, -.335, -.435, 30, 0)
    right.plate(0, 0, .055, .092, 'CANOPY')
    right.box('yellow', 0, .008, .020, .046, .004, .024, .005)
    right.box('red', 0, .034, .026, .010, .004, .026, .003)
    side_panels(B, .425, .150, -.485, [('RADIO', 'knobs'), ('ELEC', 'switches')], [('SEAT', 'guards')])
    throttle(B, .20, .318, -.480)
    grip(B, .43, -.325, -.480, lean=.05)
    keys = Face(B, .22, -.325, -.478, 88)
    keys.plate(0, 0, .115, .16, 'MISSION DATA')
    for r in range(6):
        for c in range(5):
            keys.button((c - 2) * .021, .050 - r * .021, .017, .015, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1234'[r * 5 + c])
    D.append({'k': 'hud', **head_up(B, .66, -.085, .165, .16)})
    nose(B, [(1.0, .50, -.185), (1.6, .45, -.190), (2.3, .36, -.225), (3.1, .24, -.290), (3.8, .12, -.365), (4.3, .010, -.435)], .35, (0, 2.6))
    bow(B, .60, .445, -.25, .020, 'black', .50, lean=-.03, flat=1.35)
    bolts(B, .60, .445, -.25, .50, .026, lean=-.03)
    trim(B, half, .57, 14, .0085, .60, .445, -.25, .50)
    wall_details(B, .425, -.245)
    B.finish()
    return D


def hurkus():
    """Three tall displays side by side under a rounded coaming, up-front panel, HUD, centre stick, two mirrors."""
    B, D = Builder(), []
    half = [(0, -.082)] + [(.352 * math.sin(a) ** .80, -.215 + .133 * math.cos(a) ** .9) for a in (math.radians(d) for d in (18, 34, 50, 64, 76, 86))] + [(.358, -.33), (.348, -.485)]
    hood(B, half, .013, .57, .665, 13, 1.25, 'rubber', 'black', 'panel', smooth=False)
    main = Face(B, .650, 0, -.335, 13)
    main.plate(0, .006, .640, .230, None, z=.003, screws=False)
    for x, k in ((-.206, 'tnav'), (0, 'tall'), (.206, 'eng')):
        D.append({'k': k, **main.screen(x, .006, .148, .178, z=.006, rim=.0165, edge=True)})
    D.append({'k': 'ufcp', **up_front(main, 0, .172, .176, .112, z=.026)})
    main.lamp(-.118, .200, .036, .015, 'MASTER', 'orange')
    main.lamp(-.118, .179, .036, .015, 'WARN', 'red')
    main.lamp(.118, .200, .036, .015, 'FIRE', 'red')
    main.lamp(.118, .179, .036, .015, 'GEAR', 'green')
    for x, k in ((-.185, 'asi'), (.185, 'alt')):
        main.disc('dark metal', x, .160, .0285, .027, 0, .008, 28)
        D.append({'k': k, 'tl': main.corner(x - .028, .188, .009), 'tr': main.corner(x + .028, .188, .009), 'bl': main.corner(x - .028, .132, .009)})
    main.disc('black', -.262, .128, .022, .020, 0, .010, 24)
    main.disc('black', .262, .128, .022, .020, 0, .010, 24)
    ped = Face(B, .600, 0, -.565, 20)
    ped.box('panel', 0, 0, .15, .20, -.10, 0, .005)
    ped.plate(0, .050, .140, .072, 'AUDIO')
    for i, n in enumerate(('COM', 'NAV', 'ICS', 'ADF')):
        ped.knob(-.048 + i * .032, .054, .0085, n, turn=i * 30 - 50)
    ped.plate(0, -.030, .140, .070, 'TRIM')
    for i, n in enumerate(('ELEV', 'AIL', 'RUD')):
        ped.toggle(-.040 + i * .040, -.032, n, None)
    tubwork(B, 'grey2', 'grey2', -.235, .42, .140, -.50)
    left = Face(B, .59, .325, -.440, 30)
    gear_lever(left, 0, 0)
    right = Face(B, .59, -.325, -.440, 30)
    right.plate(0, 0, .055, .092, 'OXYGEN')
    right.knob(0, .010, .014, 'FLOW')
    right.toggle(0, -.028, None, None)
    side_panels(B, .42, .140, -.50, [('RADIO', 'knobs'), ('ELEC', 'switches')], [('LIGHTS', 'knobs'), ('ENGINE', 'switches'), ('CDU', 'keys')])
    throttle(B, .20, .315, -.495)
    tube(B, 'dark metal', [(.40, 0, -.95), (.40, 0, -.80), (.385, 0, -.665)], .013, 12)
    grip(B, .385, 0, -.705, scale=1.05, base=False)
    D.append({'k': 'hud', **head_up(B, .66, -.085, .165, .16)})
    mirror_glass(B, .60, .300, -.020, 14)
    mirror_glass(B, .60, -.300, -.020, -14)
    nose(B, [(1.0, .50, -.190), (1.5, .46, -.185), (2.1, .40, -.195), (2.6, .33, -.225), (2.85, .19, -.330), (3.2, .012, -.50)], 0, (0, 2.7))
    bow(B, .66, .435, -.24, .015, 'slate', .47, lean=-.03, flat=1.3)
    bolts(B, .66, .435, -.24, .47, .019, lean=-.03)
    trim(B, half, .57, 13, .0085, .66, .435, -.24, .47)
    wall_details(B, .42, -.235)
    B.finish()
    return D


def export(name, make):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    displays = make()
    tris = sum(len(p.vertices) - 2 for o in bpy.data.objects for p in o.data.polygons)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', export_format='GLB', export_yup=True, export_texcoords=False, export_apply=False, export_vertex_color='ACTIVE')
    print('DISPLAYS', name, tris, 'triangles', json.dumps(displays))


for name, make in (('kaan', kaan), ('hurjet', hurjet), ('hurkus', hurkus)):
    if not ONLY or name in ONLY:
        export(name, make)
