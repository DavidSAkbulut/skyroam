"""Builds the Vecihi K-VI, Nu.D.36, Hürkuş, Bayraktar TB2 and Akıncı in Blender, after public photos and drawings.

  python tools/models/fleet_tr_paint.py TEXTURES
  blender -b --factory-startup -P tools/models/fleet_tr.py -- TEXTURES models [vecihi-k6|nud-36|hurkus|bayraktar-tb2|akinci ...]

Positions are metres in the frame of every model file: x left, y up, z forward, nose tip at z = 0, wheels on y = 0.
Gear that retracts is its own object, "skyroam_gear".
"""
import math
import os
import sys
import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index('--') + 1:]
TEX, OUT, ONLY = ARGS[0], ARGS[1], ARGS[2:]
RAD = math.pi / 180

# name: (colour, metallic, roughness)
PLAIN = {
    'black': ((.012, .012, .014), 0, .6), 'rubber': ((.012, .012, .012), 0, .9), 'metal': ((.55, .56, .58), 1, .3), 'chrome': ((.86, .87, .9), 1, .1),
    'dark metal': ((.10, .10, .11), 1, .45), 'wood': ((.26, .13, .05), 0, .45), 'grey': ((.38, .40, .42), 0, .5), 'white': ((.86, .86, .84), 0, .4),
    'red': ((.55, .012, .022), 0, .42), 'glass': ((.010, .016, .022), .2, .05), 'leather': ((.07, .035, .018), 0, .7), 'skin': ((.55, .33, .22), 0, .6),
    'olive': ((.09, .10, .06), 0, .6), 'wire': ((.22, .22, .23), 1, .4), 'orange': ((.7, .18, .03), 0, .25), 'yellow': ((.7, .5, .03), 0, .5),
}


def B(p):
    """Model frame -> Blender (its glTF exporter turns z-up into y-up)."""
    return Vector((p[0], -p[2], p[1]))


def pchip(xs, ys, x):
    """Smooth curve through the points without overshoot."""
    n = len(xs)
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    i = next(k for k in range(n - 1) if x <= xs[k + 1])
    h = [xs[k + 1] - xs[k] for k in range(n - 1)]
    s = [(ys[k + 1] - ys[k]) / h[k] for k in range(n - 1)]

    def slope(k):
        if k in (0, n - 1):
            return s[0] if k == 0 else s[-1]
        if s[k - 1] * s[k] <= 0:
            return 0
        a, b = 2 * h[k] + h[k - 1], h[k] + 2 * h[k - 1]
        return (a + b) / (a / s[k - 1] + b / s[k])
    t = (x - xs[i]) / h[i]
    return ((1 + 2 * t) * (1 - t) ** 2 * ys[i] + t * (1 - t) ** 2 * h[i] * slope(i) + t * t * (3 - 2 * t) * ys[i + 1] + t * t * (t - 1) * h[i] * slope(i + 1))


class Plane:
    def __init__(self):
        self.parts = {}            # (object, material) -> verts, faces, uvs per corner, smooth angle
        self.obj = 'body'
        self.zscale = 1

    def add(self, mat, verts, faces, uvs=None):
        v, f, u = self.parts.setdefault((self.obj, mat), ([], [], []))
        n = len(v)
        v.extend(B(p) for p in verts)
        f.extend(tuple(i + n for i in q) for q in faces)
        u.extend(uvs or [[(0, 0)] * len(q) for q in faces])

    def grid(self, mat, rows, uv=None, closed=False, cap=False):
        """rows of points -> quads. uv(i, j) gives the texture place of a corner."""
        m, verts, faces, uvs = len(rows[0]), [p for r in rows for p in r], [], []
        for i in range(len(rows) - 1):
            for j in range(m if closed else m - 1):
                k = (j + 1) % m
                faces.append((i * m + j, (i + 1) * m + j, (i + 1) * m + k, i * m + k))
                uvs.append([uv(i, j), uv(i + 1, j), uv(i + 1, j + 1), uv(i, j + 1)] if uv else [(0, 0)] * 4)
        if cap:
            for i, flip in ((0, False), (len(rows) - 1, True)):
                q = [i * m + j for j in range(m)]
                faces.append(tuple(q[::-1] if flip else q))
                uvs.append([(0, 0)] * m)
        self.add(mat, verts, faces, uvs)

    def body(self, mat, st, x0=0.0, seg=48, step=.07, uvz=None):
        """st: (z, half width, top y, bottom y, squareness, y of the widest place) from nose to tail."""
        zs = [-s[0] for s in st]
        z0, z1 = zs[0], zs[-1]
        n = max(8, int((z1 - z0) / step))
        a = [z0 + (z1 - z0) * i / n for i in range(n + 1)]
        a = sorted(set(a + [z0 + (z1 - z0) * k for k in (.002, .006, .012, .02)]))
        cur = lambda k, z: pchip(zs, [s[k] for s in st], z)
        u0, u1 = uvz or (z0, z1)
        rows = []
        for z in a:
            w, t, b, e, m = (cur(k, z) for k in range(1, 6))
            row = []
            for j in range(seg):
                q = -math.pi / 2 - 2 * math.pi * j / seg      # from the belly over the left side to the spine and back
                c, s = -math.cos(q), math.sin(q)
                c, s = [math.copysign(abs(v) ** (2 / e), v) for v in (c, s)]
                row.append((x0 + w * c * (1 if True else 0), m + (t - m) * s if s > 0 else m + (m - b) * s, -z))
            rows.append(row)
        self.grid(mat, rows, lambda i, j: ((a[i] - u0) / (u1 - u0), 1 - j / seg), closed=True, cap=True)

    def wing(self, mat, st, mirror=True, thick=.12, ribs=0, amp=.0, camber=.02, seg=16, up=(0, 1, 0), uvx=None):
        """st: (x, y, z of the leading edge, chord, thickness factor) from root to tip; up: direction of thickness."""
        prof = [(.5 * (1 - math.cos(math.pi * k / seg))) for k in range(seg + 1)]
        th = lambda c: 5 * (.2969 * math.sqrt(c) - .126 * c - .3516 * c ** 2 + .2843 * c ** 3 - .1036 * c ** 4)
        loop = [(c, 1) for c in prof[::-1]] + [(c, -1) for c in prof[1:]]
        ds = [0]
        for a, b in zip(st, st[1:]):
            ds.append(ds[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
        n = ribs * 4 if ribs else 0
        pos = sorted(set([d for d in ds] + [ds[-1] * i / n for i in range(n + 1)])) if n else None
        if not n:
            pos = []
            for a, b in zip(ds, ds[1:]):
                k = max(1, int((b - a) / .35))
                pos += [a + (b - a) * i / k for i in range(k)]
            pos.append(ds[-1])
        lin = lambda k, d: next(((st[i][k] + (st[i + 1][k] - st[i][k]) * (d - ds[i]) / max(1e-9, ds[i + 1] - ds[i])) for i in range(len(ds) - 1) if d <= ds[i + 1] + 1e-9), st[-1][k])
        for side in ((1, -1) if mirror else (1,)):
            rows = []
            for d in pos:
                x, y, z, c, f = (lin(k, d) for k in range(5))
                sag = 1 - amp * (.5 - .5 * math.cos(2 * math.pi * d / ds[-1] * ribs)) if ribs else 1
                row = []
                for t, s in loop:
                    h = c * (camber * 4 * t * (1 - t) + s * thick * f * th(t) * (sag if .04 < t < .97 else 1))
                    row.append((side * (x + up[0] * h), y + up[1] * h, z - c * t + up[2] * h))
                rows.append(row if side > 0 else row[::-1])
            m = len(loop)

            def uv(i, j, side=side, m=m):
                jj = j if side > 0 else m - 1 - j
                t, s = loop[jj]
                return (pos[i] / ds[-1], (1 - t * .5) if s > 0 else (.5 - t * .5))
            self.grid(mat, rows, uv, cap=True)

    def rod(self, mat, a, b, r, r2=None, flat=1.0, seg=10, along=(0, 0, 1)):
        """A strut, wire or barrel from a to b; flat < 1 squeezes it across `along` (streamlined strut)."""
        a, b, r2 = Vector(a), Vector(b), r if r2 is None else r2
        d = (b - a).normalized()
        u = Vector(along) - d * d.dot(Vector(along))
        u = u.normalized() if u.length > 1e-4 else d.orthogonal().normalized()
        w = d.cross(u)
        rows = [[p + u * math.cos(2 * math.pi * k / seg) * q + w * math.sin(2 * math.pi * k / seg) * q * flat for k in range(seg)] for p, q in ((a, r), (b, r2))]
        self.grid(mat, rows, closed=True, cap=True)

    def lathe(self, mat, c, axis, prof, seg=28, cap=False):
        """prof: (distance along axis, radius)."""
        c, ax = Vector(c), Vector(axis).normalized()
        u = ax.orthogonal().normalized()
        w = ax.cross(u)
        self.grid(mat, [[c + ax * t + (u * math.cos(2 * math.pi * k / seg) + w * math.sin(2 * math.pi * k / seg)) * r for k in range(seg)] for t, r in prof], closed=True, cap=cap)

    def ball(self, mat, c, r, seg=20):
        r = (r, r, r) if isinstance(r, (int, float)) else r
        self.grid(mat, [[(c[0] + r[0] * math.sin(math.pi * i / 12) * math.cos(2 * math.pi * k / seg), c[1] + r[1] * math.cos(math.pi * i / 12), c[2] + r[2] * math.sin(math.pi * i / 12) * math.sin(2 * math.pi * k / seg)) for k in range(seg)] for i in range(13)], closed=True)

    def wheel(self, c, r, w, hub='grey', spokes=False):
        t = w / 2
        ring = [(math.cos(q) * t, r - t * .8 + math.sin(q) * t * .8) for q in [2 * math.pi * k / 14 for k in range(15)]]
        self.lathe('rubber', c, (1, 0, 0), ring)
        for s in (1, -1):
            self.lathe(hub, c, (s, 0, 0), [(t * .55, r * .82), (t * .75, r * .55), (t * 1.15, r * .16), (t * 1.2, 0.001)])

    def disc(self, mat, c, r, tilt=0):
        self.add(mat, [(c[0] + x * r, c[1] + y * r, c[2]) for x, y in ((1, 1), (-1, 1), (-1, -1), (1, -1))], [(0, 1, 2, 3)], [[(0, 1), (1, 1), (1, 0), (0, 0)]])

    def decal(self, img, at, look, size, turn=0, up=(0, 1, 0), lift=.006, n=14):
        """Lays a picture on the skin: rays from outside, looking along `look`."""
        tree = getattr(self, 'tree', None)
        if tree is None:
            vs, fs = [], []
            for (o, m), (v, f, u) in self.parts.items():
                if m.startswith(('fus', 'wing', 'red', 'white')):
                    k = len(vs)
                    vs += v
                    fs += [tuple(i + k for i in q) for q in f]
            tree = self.tree = BVHTree.FromPolygons(vs, fs)
        d = Vector(look).normalized()
        upv = Vector(up) - d * d.dot(Vector(up))
        upv.normalize()
        right = d.cross(upv)
        c, s = math.cos(turn * RAD), math.sin(turn * RAD)
        right, upv = right * c + upv * s, upv * c - right * s
        pts = []
        for i in range(n + 1):
            row = []
            for j in range(n + 1):
                p = Vector(at) + right * (j / n - .5) * size[0] + upv * (.5 - i / n) * size[1]
                hit = tree.ray_cast(B(p - d * 1.2), B(d).normalized(), 2.4)[0]
                row.append(None if hit is None else Vector((hit.x, hit.z, -hit.y)) - d * lift)
            pts.append(row)
        verts, idx, faces, uvs = [], {}, [], []
        for i in range(n):
            for j in range(n):
                q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                if any(pts[a][b] is None for a, b in q):
                    continue
                for a, b in q:
                    if (a, b) not in idx:
                        idx[(a, b)] = len(verts)
                        verts.append(pts[a][b])
                faces.append(tuple(idx[k] for k in q))
                uvs.append([(b / n, 1 - a / n) for a, b in q])
        assert faces, f'decal {img} missed the skin'
        self.add('img ' + img, verts, faces, uvs)

    def build(self):
        objs = {}
        for (obj, mat), (v, f, u) in self.parts.items():
            me = bpy.data.meshes.new(f'{obj} {mat}')
            me.from_pydata([(a, b * self.zscale, c) for a, b, c in v], [], f)
            lay = me.uv_layers.new(name='UVMap')
            k = 0
            for q in u:
                for t in q:
                    lay.data[k].uv = t
                    k += 1
            me.materials.append(material(mat))
            bm = bmesh.new()
            bm.from_mesh(me)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0004)
            bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=.0002)
            if not mat.startswith(('img', 'disc')):
                bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(me)
            bm.free()
            me.shade_smooth()
            me.set_sharp_from_angle(angle=42 * RAD)
            ob = bpy.data.objects.new(f'{obj} {mat}', me)
            bpy.context.scene.collection.objects.link(ob)
            objs.setdefault(obj, []).append(ob)
        for name, ls in objs.items():
            bpy.ops.object.select_all(action='DESELECT')
            for o in ls:
                o.select_set(True)
            bpy.context.view_layer.objects.active = ls[0]
            if len(ls) > 1:
                bpy.ops.object.join()
            ls[0].name = ls[0].data.name = name
        return sum(len(o.data.polygons) for o in bpy.context.scene.objects)


def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    pic = name[4:] + '.png' if name.startswith('img ') else name + '.png' if name.startswith('disc') else name + '.jpg' if name.startswith(('fus', 'wing')) else None
    if pic:
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(os.path.join(os.path.abspath(TEX), pic))
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
        if pic.endswith('.png') and pic != 'flag.png':
            m.node_tree.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
            m.surface_render_method = 'BLENDED'
        b.inputs['Roughness'].default_value = .82 if name.endswith(('vecihi', 'nud36')) else .5
        m.use_backface_culling = not name.startswith('disc')
        return m
    c, metal, rough = PLAIN[name]
    b.inputs['Base Color'].default_value = (*c, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    return m


def missile(p, x, y, z, L=1.0, r=.08, mat='olive'):
    p.lathe(mat, (x, y, z), (0, 0, -1), [(0, .001), (.03 * L, r * .6), (.1 * L, r), (.94 * L, r), (L, r * .8), (L, .001)], 14)
    for q in (45, 135, 225, 315):
        d = (math.cos(q * RAD), math.sin(q * RAD))
        for z0, c, s in ((-.8 * L, .15 * L, 2.3), (-.42 * L, .1 * L, 1.9)):
            a, b = [(x + d[0] * k * r, y + d[1] * k * r) for k in (.9, s)]
            t = (-d[1] * .004, d[0] * .004)
            p.add('black', [(a[0] + s2 * t[0], a[1] + s2 * t[1], z + z0) for s2 in (1, -1)] + [(b[0] + s2 * t[0], b[1] + s2 * t[1], z + z0 - c * .4) for s2 in (1, -1)] + [(b[0] + s2 * t[0], b[1] + s2 * t[1], z + z0 - c) for s2 in (1, -1)] + [(a[0] + s2 * t[0], a[1] + s2 * t[1], z + z0 - c) for s2 in (1, -1)], [(0, 2, 4, 6), (1, 7, 5, 3), (0, 1, 3, 2), (2, 3, 5, 4), (4, 5, 7, 6)])


def pilot(p, x, y, z, old=True):
    p.ball('leather' if old else 'white', (x, y, z), (.115, .14, .13))
    p.ball('skin', (x, y - .035, z + .055), (.082, .095, .085))
    for s in (1, -1):
        p.ball('glass', (x + s * .042, y + .012, z + .125), (.036, .03, .02), 12)
    p.ball('leather' if old else 'olive', (x, y - .3, z - .02), (.24, .17, .16))


def tb2(p):
    p.body('fus-tb2', [(0, .012, .74, .70, 2, .72), (-.12, .17, .87, .59, 2.2, .72), (-.5, .36, 1.05, .52, 2.4, .76), (-1.1, .47, 1.22, .50, 2.5, .82), (-1.9, .47, 1.32, .53, 2.5, .88), (-2.8, .42, 1.36, .60, 2.5, .92), (-3.45, .32, 1.33, .72, 2.4, .97), (-3.8, .2, 1.22, .86, 2.2, 1.03)])
    st = [(0, .90, -1.75, 1.95, .8), (.45, .91, -1.95, 1.65, .85), (.75, .93, -2.22, 1.27, .95), (1.05, .955, -2.4, 1.0, 1.05), (1.4, .98, -2.47, .92, 1.1), (5.86, 1.30, -2.75, .62, 1.0), (5.97, 1.31, -2.82, .5, .6), (6.0, 1.312, -2.92, .3, .2)]
    p.wing('wing-tb2', st, thick=.13)
    p.lathe('black', (0, 1.03, -3.78), (0, 0, -1), [(0, .2), (.12, .19), (.13, .001)])
    p.lathe('grey', (0, 1.03, -3.92), (0, 0, -1), [(0, .13), (.1, .12), (.24, .06), (.29, .001)])
    p.disc('disc2', (0, 1.03, -3.97), .88)
    for s in (1, -1):
        p.rod('grey', (s * 1.13, .97, -2.7), (s * 1.13, .97, -5.6), .062, .045, seg=16)
        p.lathe('red', (s * 1.13, .97, -3.7), (0, 0, -1), [(0, .0575), (.05, .0575)])
        p.lathe('red', (s * 1.13, .97, -4.3), (0, 0, -1), [(0, .0555), (.05, .0555)])
        # inlets, main legs, stores
        p.lathe('black', (s * .3, 1.17, -2.55), (0, 0, 1), [(-.35, .1), (0, .11), (.0, .09), (-.05, .001)], 16)
        p.rod('grey', (s * .42, .72, -2.72), (s * .98, .2, -2.8), .034, .022, flat=.55)
        p.wheel((s * 1.02, .16, -2.8), .16, .085)
        for x, r in ((1.78, .08), (2.28, .062)):
            y = 1.0 + (x - 1.4) * .072
            p.rod('grey', (s * x, y - .02, -2.95), (s * x, y - .13, -2.95), .11, .1, flat=.22)
            missile(p, s * x, y - .13 - r, -2.42, 1.0, r)
    # inverted V tail: two leaning surfaces that meet on the centre line
    n = Vector((1.13, 1.17, 0)).normalized()
    p.wing('wing-tb2', [(1.13, .97, -5.5, .92, 1), (.03, 2.12, -5.72, .70, 1), (0, 2.15, -5.76, .66, .8)], up=(n.y, n.x, 0), camber=0, thick=.09)
    p.lathe('grey', (0, .62, -1.45), (0, -1, 0), [(0, .23), (.1, .23)], 24)
    p.ball('grey', (0, .47, -1.45), .205)
    p.ball('orange', (0, .44, -1.31), (.085, .085, .085))
    p.ball('glass', (.09, .5, -1.29), (.05, .05, .05))
    p.rod('grey', (0, .62, -.72), (0, .16, -.62), .028)
    p.wheel((0, .13, -.62), .13, .07)
    p.rod('dark metal', (0, .72, -.02), (0, .72, .0), .01, .008)
    for s in (1, -1):
        look = Vector((-s * n.x, -n.y, 0))
        p.decal('flag', (s * .55, 1.6, -6.02), look, (.3, .2), up=(-s * .7, .7, 0))
        p.decal('roundel', (s * 3.6, 1.25, -3.0), (0, -1, 0), (.34, .34), up=(0, 0, 1))
        p.decal('t-tb2', (s * .5, 1.0, -.95), (-s, 0, 0), (.42, .2))


def akinci(p):
    p.body('fus-akinci', [(0, .02, 1.62, 1.56, 2, 1.59), (-.15, .27, 1.90, 1.33, 2.1, 1.6), (-.6, .5, 2.22, 1.16, 2.2, 1.64), (-1.4, .64, 2.52, 1.08, 2.25, 1.7), (-2.6, .68, 2.66, 1.07, 2.3, 1.76), (-3.9, .64, 2.58, 1.12, 2.3, 1.8), (-5.4, .57, 2.38, 1.22, 2.2, 1.82), (-7.2, .45, 2.22, 1.36, 2.1, 1.82), (-9.2, .3, 2.13, 1.56, 2, 1.85), (-11, .17, 2.08, 1.74, 2, 1.91), (-12.1, .05, 2.0, 1.88, 2, 1.94)], step=.12)
    gull = [(0, 2.02, -3.75, 2.05, .9), (.62, 2.06, -3.86, 1.9, 1), (1.4, 2.26, -4.05, 1.66, 1.05), (2.15, 2.44, -4.2, 1.5, 1.1), (3.0, 2.52, -4.3, 1.4, 1.05), (8.3, 2.80, -4.86, .82, .95), (9.3, 2.88, -5.12, .58, .9), (9.85, 2.95, -5.5, .3, .7), (10, 2.97, -5.7, .14, .3)]
    p.wing('wing-akinci', gull, thick=.15)
    for s in (1, -1):
        x = s * 2.15
        p.body('fus-akinci', [(-2.95, .2, 2.68, 2.28, 2, 2.48), (-3.3, .3, 2.80, 2.13, 2.2, 2.47), (-4.0, .35, 2.84, 2.05, 2.3, 2.46), (-5.0, .31, 2.76, 2.1, 2.3, 2.46), (-5.9, .19, 2.62, 2.24, 2.1, 2.45), (-6.4, .05, 2.5, 2.4, 2, 2.45)], x0=x, uvz=(0, 12))
        p.lathe('white', (x, 2.48, -2.96), (0, 0, 1), [(-.1, .2), (0, .2), (.2, .17), (.36, .09), (.42, .001)])
        p.disc('disc5', (x, 2.48, -2.86), 1.16)
        p.lathe('black', (x, 2.17, -3.08), (0, 0, 1), [(-.4, .15), (0, .15), (0, .12), (-.1, .001)], 18)
        for e in (1, -1):
            p.rod('dark metal', (x + e * .3, 2.5, -3.75), (x + e * .43, 2.52, -4.05), .075, .07, seg=14)
        # stores
        for xx, L, r, y in ((1.35, 1.7, .125, 2.1), (3.3, 1.5, .11, 2.44), (4.6, 1.0, .08, 2.54)):
            p.rod('grey', (s * xx, y, -4.75), (s * xx, y - .22, -4.75), .24, .2, flat=.16)
            missile(p, s * xx, y - .22 - r, -4.05, L, r, 'grey' if L > 1.2 else 'olive')
        # the two lower tail surfaces with end plates
        k = Vector((.36, .93, 0)).normalized()
        p.wing('wing-akinci', [(.05, 1.88, -10.4, 1.35, 1), (2.35, 1.0, -10.95, .8, .9)], mirror=False, up=(k.x, k.y, 0), camber=0, thick=.1) if s > 0 else p.wing('wing-akinci', [(-.05, 1.88, -10.4, 1.35, 1), (-2.35, 1.0, -10.95, .8, .9)], mirror=False, up=(-k.x, k.y, 0), camber=0, thick=.1)
        p.rod('black', (s * 2.36, 1.02, -10.85), (s * 2.36, 1.0, -11.9), .11, .06, flat=.3, along=(0, 1, 0))
    # the fin, its black leading edge and its cap
    p.wing('white', [(.0, 1.95, -9.95, 1.7, .9), (0, 2.3, -10.25, 1.42, 1), (0, 4.05, -10.85, .95, .9)], mirror=False, up=(1, 0, 0), camber=0, thick=.1)
    p.wing('black', [(.0, 2.05, -9.99, .5, 1.6), (0, 2.32, -10.22, .36, 2.1), (0, 4.06, -10.82, .24, 2.1)], mirror=False, up=(1, 0, 0), camber=0, thick=.1)
    p.rod('black', (0, 4.07, -10.6), (0, 4.05, -12.05), .12, .06, flat=.45, along=(1, 0, 0))
    p.lathe('grey', (0, 1.12, -2.2), (0, -1, 0), [(0, .27), (.1, .27)], 24)
    p.ball('dark metal', (0, .95, -2.2), .24)
    p.ball('glass', (0, .92, -2.02), .1)
    p.rod('dark metal', (0, 2.6, -1.9), (0, 2.95, -2.0), .05, .03, flat=.3)
    p.obj = 'skyroam_gear'
    p.rod('grey', (0, 1.25, -1.45), (0, .26, -1.35), .05, .04)
    p.wheel((0, .25, -1.35), .25, .16)
    for s in (1, -1):
        p.rod('grey', (s * .5, 1.35, -5.0), (s * 1.25, .34, -5.0), .07, .05)
        p.wheel((s * 1.32, .32, -5.0), .32, .2)
    p.obj = 'body'
    for s in (1, -1):
        p.decal('flag', (0, 3.4, -11.32), (-s, 0, 0), (.42, .28))
        p.decal('roundel', (s * .4, 1.85, -7.9), (-s, 0, 0), (.42, .42))
        p.decal('t-akinci', (s * .5, 1.95, -6.3), (-s, 0, 0), (.95, .22))
        p.decal('roundel', (s * 6.4, 2.72, -5.1), (0, -1, 0), (.6, .6), up=(0, 0, 1))
        p.decal('roundel', (s * 6.4, 2.6, -5.1), (0, 1, 0), (.6, .6), up=(0, 0, 1))


def hurkus(p):
    p.lathe('chrome', (0, 1.76, 0), (0, 0, -1), [(0, .001), (.03, .06), (.12, .125), (.3, .2), (.52, .25), (.72, .27), (.74, .24)], 40)
    p.disc('disc5', (0, 1.76, -.46), 1.21)
    skin = [(-.72, .285, 2.05, 1.46, 2.1, 1.76), (-1.0, .36, 2.13, 1.3, 2.2, 1.75), (-1.7, .44, 2.26, 1.12, 2.4, 1.74), (-2.6, .5, 2.38, 1.02, 2.5, 1.72), (-3.6, .52, 2.46, 1.0, 2.5, 1.72), (-5.0, .52, 2.5, 1.0, 2.5, 1.74), (-6.2, .5, 2.62, 1.05, 2.4, 1.76), (-7.0, .44, 2.66, 1.17, 2.2, 1.8), (-8.0, .33, 2.46, 1.36, 2, 1.86), (-9.4, .19, 2.2, 1.6, 2, 1.9), (-10.9, .05, 2.02, 1.86, 2, 1.94)]
    p.body('fus-hurkus', skin, step=.09)
    p.lathe('black', (0, 1.38, -.8), (0, 0, 1), [(-.35, .17), (0, .165), (.02, .15), (-.02, .13), (-.15, .001)], 24)
    glass = [(-2.95, .12, 2.42, 2.3, 2, 2.35), (-3.3, .3, 2.66, 2.2, 2.1, 2.3), (-3.9, .385, 2.93, 2.2, 2.2, 2.36), (-4.6, .4, 3.05, 2.2, 2.2, 2.4), (-5.3, .4, 3.15, 2.2, 2.2, 2.44), (-5.9, .38, 3.17, 2.2, 2.2, 2.48), (-6.6, .31, 3.0, 2.3, 2.1, 2.54), (-7.25, .16, 2.7, 2.4, 2, 2.5)]
    p.body('glass', glass, step=.08)
    zs = [-g[0] for g in glass]
    for z, w in ((3.66, .035), (5.02, .06), (6.5, .05)):          # canopy frames
        rows = []
        for zz in (z - w, z + w):
            hw, t, m = (pchip(zs, [g[k] for g in glass], zz) for k in (1, 2, 5))
            e = lambda v: math.copysign(abs(v) ** (2 / 2.2), v)
            rows.append([(-(hw + .012) * e(math.cos(q)), m + (t - m + .012) * e(math.sin(q)), -zz) for q in [180 * i / 40 * RAD for i in range(41)]])
        p.grid('white', rows)
        p.grid('white', [r[::-1] for r in rows])
    root = [(0, 1.18, -3.55, 2.5, .9), (.5, 1.2, -3.72, 2.25, 1), (.8, 1.225, -3.86, 2.05, 1), (4.7, 1.6, -4.25, 1.1, .95), (4.88, 1.66, -4.36, .96, .85), (4.97, 1.8, -4.5, .8, .8), (5.02, 2.06, -4.78, .45, .6)]
    p.wing('wing-hurkus', root, thick=.14)
    p.wing('wing-hurkus', [(.05, 2.08, -9.35, 1.2, 1), (2.05, 2.14, -9.75, .72, .9), (2.12, 2.143, -9.85, .5, .4)], camber=0, thick=.1)
    p.wing('red', [(0, 2.2, -7.5, 3.0, .35), (0, 2.5, -8.5, 2.05, .55), (0, 2.75, -9.05, 1.55, .9), (0, 3.62, -9.62, 1.12, .9), (0, 3.7, -9.75, .9, .4)], mirror=False, up=(1, 0, 0), camber=0, thick=.1)
    for s in (1, -1):
        p.rod('metal', (s * .33, 1.86, -1.0), (s * .53, 1.84, -1.42), .1, .092, seg=18)
        p.lathe('black', (s * .531, 1.84, -1.422), (s * .43, 0, -.9), [(0, .08), (.002, .001)], 18)
        p.ball('black', (s * .28, 1.02, -4.6), (.03, .02, .03), 8)
    p.rod('dark metal', (0, 3.15, -5.9), (0, 3.36, -6.0), .05, .02, flat=.2)
    p.obj = 'skyroam_gear'
    p.rod('metal', (0, 1.1, -1.5), (0, .24, -1.42), .05, .04)
    p.wheel((0, .22, -1.4), .22, .15)
    for s in (1, -1):
        p.rod('metal', (s * 1.35, 1.2, -4.75), (s * 1.3, .28, -4.7), .06, .045)
        p.wheel((s * 1.38, .28, -4.7), .28, .17)
    p.obj = 'body'
    for s in (1, -1):
        p.decal('t-105', (s * .4, 1.36, -2.35), (-s, 0, 0), (.62, .33))
        p.decal('roundel', (s * .4, 1.85, -7.25), (-s, 0, 0), (.44, .44))
        p.decal('flag', (0, 3.24, -10.15), (-s, 0, 0), (.45, .3))
        p.decal('roundel', (s * 3.2, 1.55, -4.85), (0, -1, 0), (.75, .75), up=(0, 0, 1))
        p.decal('moon', (s * 1.9, 1.2, -4.9), (0, 1, 0), (.8, .8), up=(0, 0, 1))


def rigging(p, xs, up, lo, zu, zl, r=.007):
    """Crossed wires between the wings; up/lo give the wing height at x, zu/zl the spar places."""
    for s in (1, -1):
        for a, b in zip(xs, xs[1:]):
            for fu, fl in zip(zu, zl):
                p.rod('wire', (s * a, up(a), fu), (s * b, lo(b), fl), r, seg=5)
                p.rod('wire', (s * a, lo(a), fl), (s * b, up(b), fu), r, seg=5)


def vecihi(p):
    p.body('fus-vecihi', [(-.12, .30, 1.60, 1.12, 5, 1.36), (-.3, .39, 1.72, .98, 6, 1.36), (-1.2, .44, 1.84, .9, 7, 1.38), (-2.3, .46, 1.93, .88, 7, 1.4), (-3.4, .45, 1.94, .9, 6, 1.4), (-4.3, .39, 1.86, .98, 6, 1.42), (-5.6, .24, 1.70, 1.16, 6, 1.43), (-6.85, .04, 1.55, 1.36, 5, 1.45)])
    p.body('white', [(-.42, .16, 1.94, 1.6, 3.4, 1.7), (-.55, .25, 2.10, 1.6, 3.6, 1.75), (-1.3, .27, 2.14, 1.6, 3.6, 1.78), (-1.85, .2, 2.02, 1.65, 3, 1.75)], step=.1)
    for s in (1, -1):
        for i in range(12):
            z = -.62 - i * .095
            p.rod('black', (s * .262, 1.86, z), (s * .262, 1.99, z - .03), .013, flat=.7, seg=6)
        for i in range(6):
            p.lathe('black', (s * .16, 2.095, -.66 - i * .2), (0, 1, 0), [(0, .035), (.045, .034), (.046, .001)], 12)
    p.lathe('metal', (0, 1.36, .0), (0, 0, -1), [(0, .001), (.02, .09), (.1, .13), (.16, .13)])
    p.disc('disc2', (0, 1.36, -.06), 1.38)
    for i in range(6):               # exhaust stubs on the right
        p.rod('dark metal', (-.25, 1.95, -.62 - i * .19), (-.52, 2.0, -.7 - i * .19), .034, .03)
    upy, loy = (lambda x: 2.72 + .018 * x), (lambda x: 1.0 + .03 * x)
    p.wing('wing-vecihi', [(0, 2.72, -.85, 1.7, 1), (5.2, 2.814, -.85, 1.7, 1), (5.65, 2.822, -1.02, 1.5, .85), (5.85, 2.825, -1.4, 1.0, .4)], thick=.075, ribs=18, amp=.14, camber=.045)
    p.wing('wing-vecihi', [(.3, 1.01, -1.2, 1.5, 1), (4.85, 1.146, -1.2, 1.5, 1), (5.27, 1.158, -1.36, 1.3, .85), (5.45, 1.164, -1.7, .85, .4)], thick=.075, ribs=16, amp=.14, camber=.045)
    bays, zu, zl = (.62, 2.35, 4.45), (-1.08, -2.05), (-1.42, -2.3)
    for s in (1, -1):
        for x in bays[1:]:
            for a, b in zip(zu, zl):
                p.rod('wood', (s * x, upy(x), a), (s * x, loy(x) + .04, b), .042, flat=.42)
        for a, b in ((zu[0], -1.0), (zu[1], -2.0), (zu[0], -1.9)):
            p.rod('wood', (s * .62, 2.73, a), (s * .36, 1.86, b), .034, flat=.45)
    rigging(p, bays, upy, loy, zu, zl)
    # cockpits: rims, wind screens, the pilot
    for z in (-2.75, -3.75):
        p.lathe('leather', (0, 1.925 - (.02 if z < -3 else 0), z), (0, 1, 0), [(.02 + .03 * math.sin(q), .29 + .03 * math.cos(q)) for q in [2 * math.pi * i / 10 for i in range(11)]])
        p.lathe('black', (0, 1.935 - (.02 if z < -3 else 0), z), (0, 1, 0), [(.0, .29), (.008, .001)])
        p.grid('glass', [[(x * .2, 1.95 + h * .2, z + .36 - h * .1 - abs(x) * .06) for x in (-1, -.5, 0, .5, 1)] for h in (0, 1)])
        p.grid('glass', [[(x * .2, 1.95 + h * .2, z + .355 - h * .1 - abs(x) * .06) for x in (1, .5, 0, -.5, -1)] for h in (0, 1)])
    pilot(p, 0, 2.2, -3.78)
    # tail: the round rudder is red with the crescent and star
    p.lathe('red', (0, 1.72, -7.05), (1, 0, 0), [(-.03, .001), (-.032, .5), (-.02, .56), (0, .575), (.02, .56), (.032, .5), (.03, .001)], 48)
    p.wing('red', [(0, 1.5, -5.9, 1.1, .5), (0, 1.95, -6.35, .7, .6), (0, 2.12, -6.7, .3, .4)], mirror=False, up=(1, 0, 0), camber=0, thick=.05)
    p.wing('wing-vecihi', [(0, 1.56, -5.85, 1.25, 1), (1.25, 1.56, -6.1, .95, .9), (1.5, 1.56, -6.4, .5, .5)], thick=.05, camber=0)
    for s in (1, -1):
        p.rod('wire', (s * .9, 1.57, -6.4), (0, 2.0, -6.5), .009, seg=5)
        p.rod('wood', (s * .34, .92, -1.0), (s * .8, .4, -.98), .036, flat=.5)
        p.rod('wood', (s * .34, .92, -1.95), (s * .8, .4, -1.02), .036, flat=.5)
        p.wheel((s * .92, .39, -1.0), .39, .11, 'wood')
        p.rod('wire', (s * .8, .42, -1.0), (-s * .34, .92, -1.0), .008, seg=5)
    p.rod('dark metal', (-.92, .39, -1.0), (.92, .39, -1.0), .028)
    p.rod('wood', (0, 1.25, -5.95), (0, .78, -6.6), .035, .025, flat=.7)
    for s in (1, -1):
        p.decal('moon', (0, 1.74, -7.1), (-s, 0, 0), (.86, .86))
        for y, look in ((2.8, -1), (1.05, 1)):
            x = 4.75 if look < 0 else 4.0
            p.decal('flag', (s * x, y, -1.75 if look < 0 else -1.95), (0, look, 0), (.95, .95 * 2 / 3), up=(0, 0, 1))


def nud36(p):
    p.zscale = .953          # to the real 7.3 m
    p.body('fus-nud36', [(-.42, .36, 1.70, .98, 2, 1.34), (-.7, .42, 1.78, .92, 2.2, 1.34), (-1.6, .44, 1.88, .86, 2.4, 1.36), (-2.6, .44, 1.95, .85, 2.4, 1.38), (-3.6, .42, 1.96, .88, 2.3, 1.4), (-4.2, .37, 1.9, .95, 2.2, 1.42), (-5.5, .24, 1.68, 1.12, 2.1, 1.42), (-7.15, .05, 1.52, 1.34, 2, 1.43)])
    for i in range(9):               # nine-cylinder radial with its cooling fins
        q = (90 + i * 360 / 9) * RAD
        d = Vector((math.cos(q), math.sin(q), 0))
        c = Vector((0, 1.34, -.3))
        p.lathe('dark metal', c, d, [(.16, .075)] + [(.2 + k * .022, .078 if k % 2 else .06) for k in range(13)] + [(.5, .07), (.56, .055), (.57, .001)], 14)
        for e in (1, -1):
            t = Vector((-d.y, d.x, 0)) * e * .035
            p.rod('metal', c + d * .15 + t + Vector((0, 0, .06)), c + d * .52 + t + Vector((0, 0, .06)), .009, seg=6)
    p.lathe('grey', (0, 1.34, -.06), (0, 0, -1), [(0, .1), (.1, .2), (.3, .24), (.4, .24)])
    p.lathe('metal', (0, 1.34, 0), (0, 0, -1), [(0, .001), (.01, .05), (.07, .08), (.12, .08)])
    p.disc('disc2', (0, 1.34, -.05), 1.12)
    upy, loy = (lambda x: 2.62 + .03 * x), (lambda x: .95 + .05 * x)
    tip = lambda x0, y, z, c, k: [(x0, y(x0), z, c, 1), (x0 + .35, y(x0 + .35), z - .05, c * .95, .95), (x0 + .62, y(x0 + .62), z - .2, c * .78, .8), (x0 + .78, y(x0 + .78), z - .42, c * .5, .5), (x0 + .83, y(x0 + .83), z - .62, c * .24, .2)]
    p.wing('wing-nud36', [(0, upy(0), -.95, 1.42, 1)] + tip(4.0, upy, -.95, 1.42, 1), thick=.1, ribs=17, amp=.1, camber=.035)
    p.wing('wing-nud36', [(.3, loy(.3), -1.75, 1.42, 1)] + tip(3.85, loy, -1.75, 1.42, 1), thick=.1, ribs=15, amp=.1, camber=.035)
    zu, zl = (-1.15, -1.95), (-1.95, -2.75)
    for s in (1, -1):
        x = 3.0
        for a, b in ((zu[0], zl[0]), (zu[1], zl[1]), (zu[1], zl[0])):
            p.rod('grey', (s * x, upy(x), a), (s * x, loy(x) + .05, b), .042, flat=.42)
        for a, b in ((zu[0], -1.2), (zu[1], -2.1), (zu[0], -2.0)):
            p.rod('grey', (s * .6, upy(.6), a), (s * .34, 1.85, b), .032, flat=.45)
    rigging(p, (.6, 3.0), upy, loy, zu, zl)
    for z in (-2.75, -3.75):
        p.lathe('leather', (0, 1.945, z), (0, 1, 0), [(.02 + .03 * math.sin(q), .28 + .03 * math.cos(q)) for q in [2 * math.pi * i / 10 for i in range(11)]])
        p.lathe('black', (0, 1.955, z), (0, 1, 0), [(.0, .28), (.008, .001)])
        for o in (0, -.005):
            r = [[(x * .22, 1.97 + h * .22, z + .36 + o - h * .12 - abs(x) * .08) for x in (-1, -.5, 0, .5, 1)] for h in (0, 1)]
            p.grid('glass', r if o == 0 else [q[::-1] for q in r])
    pilot(p, 0, 2.2, -3.78)
    p.wing('wing-nud36', [(0, 1.5, -6.0, 1.2, 1), (1.15, 1.5, -6.2, 1.0, .9), (1.42, 1.5, -6.42, .7, .7), (1.52, 1.5, -6.65, .35, .4)], thick=.07, camber=0)
    p.wing('white', [(0, 1.5 + .82 * k / 10, -5.7 - 1.0 * (k / 10) ** 1.6, 1.33 - 1.0 * (k / 10) ** 1.6, .5 + .02 * k) for k in range(11)], mirror=False, up=(1, 0, 0), camber=0, thick=.06)
    p.wing('red', [(0, 1.7 + .68 * math.sin(q * RAD), -7.0 - .02 * abs(math.sin(q * RAD)), .66 * max(.12, math.cos(q * RAD)) ** .7, .8) for q in range(-60, 91, 6)], mirror=False, up=(1, 0, 0), camber=0, thick=.09)
    for s in (1, -1):
        p.rod('grey', (s * .36, .95, -1.35), (s * .78, .42, -1.2), .06, .045, flat=.5)
        p.rod('grey', (s * .36, .92, -2.0), (s * .78, .4, -1.26), .032, flat=.5)
        p.wheel((s * .88, .37, -1.22), .37, .15, 'grey')
        p.rod('grey', (s * .78, .4, -1.22), (0, .72, -1.3), .024, flat=.6)
        p.decal('moon', (0, 1.78, -7.32), (-s, 0, 0), (.4, .4))
        p.decal('t-10', (s * .3, 1.42, -5.1), (-s, 0, 0), (.42, .36))
        for y, look, x, z in ((2.8, -1, 3.5, -1.6), (1.1, 1, 3.4, -2.4)):
            p.decal('flag', (s * x, y, z), (0, look, 0), (.95, .95 * 2 / 3), up=(0, 0, 1))
    p.rod('grey', (0, 1.2, -6.15), (0, .72, -6.45), .03, .025, flat=.7)


for name, make in (('vecihi-k6', vecihi), ('nud-36', nud36), ('hurkus', hurkus), ('bayraktar-tb2', tb2), ('akinci', akinci)):
    if ONLY and name not in ONLY:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    plane = Plane()
    make(plane)
    n = plane.build()
    path = os.path.abspath(f'{OUT}/{name}.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_image_format='AUTO', export_apply=False,
                              export_draco_mesh_compression_enable=True, export_draco_position_quantization=16, export_draco_normal_quantization=12, export_draco_texcoord_quantization=14)
    print('MODEL', name, n, 'faces', os.path.getsize(path) // 1024, 'KB')
