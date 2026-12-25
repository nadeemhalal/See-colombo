"""Shared helpers for the vehicle models (tuktuk.py, vehicles.py) and, for its basic tools, people.py.

Everything is given in the game's coordinates: +x is the kerb side, y up, +z forwards, ground at y = 0.
Materials are only names here: the game picks colours and finishes (FINISH in src/traffic/models.ts).
"""
import bpy, bmesh, math, random
from mathutils import Vector
from mathutils.bvhtree import BVHTree

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
FULL = True
SKIP = ()
B = lambda x, y, z: (x, -z, y)  # game -> Blender axes
G = lambda v: Vector((v[0], v[2], -v[1]))  # and back
PREVIEW = dict(
    paint=(0.05, 0.12, 0.4), canvas=(0.02, 0.02, 0.025), glass=(0.02, 0.04, 0.05), dark=(0.03, 0.03, 0.03), tyre=(0.012, 0.012, 0.012),
    chrome=(0.7, 0.7, 0.7), rim=(0.5, 0.5, 0.5), seat=(0.12, 0.03, 0.02), floor=(0.05, 0.05, 0.05), head=(1, 0.9, 0.6), tail=(0.5, 0, 0),
    amber=(0.7, 0.2, 0), plate=(0.9, 0.9, 0.85), lamp=(0.6, 0.65, 0.7), white=(0.88, 0.88, 0.88), yellow=(0.8, 0.45, 0.02), red=(0.55, 0.01, 0.03),
    led=(1, 0.35, 0.02), black=(0.008, 0.008, 0.008), skin=(0.25, 0.1, 0.05), shirt=(0.08, 0.12, 0.2), trousers=(0.03, 0.04, 0.06), helmet=(0.02, 0.02, 0.02), hair=(0.01, 0.008, 0.006), shoe=(0.015, 0.015, 0.015))
mats = {}
for _k, _c in PREVIEW.items():
    _m = bpy.data.materials.new(_k)
    _m.diffuse_color = (*_c, 1)
    mats[_k] = _m


def setup(full, skip=()):
    """skip: names of parts left out of the light model"""
    global FULL, SKIP
    FULL = full
    SKIP = () if full else skip


def apply(ob):
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    for mod in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def raw(name, verts, faces, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata([B(*v) for v in verts], [], faces)
    me.materials.append(mats[mat])
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def outward(ob):
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')


def shade(ob, angle):
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.set_sharp_from_angle(angle=math.radians(angle))


def mesh(name, verts, faces, mat, solid=0.0, bevel=0.0, smooth=40, bseg=2, offset=-1):
    """solid: sheet thickness (inwards); bevel: rounded edges"""
    if name in SKIP:
        return None
    if not FULL:
        bseg = 1
        bevel = bevel if bevel >= 0.03 else 0
    ob = raw(name, verts, faces, mat)
    if solid:
        s = ob.modifiers.new('s', 'SOLIDIFY')
        s.thickness = solid
        s.offset = offset
    if bevel:
        b = ob.modifiers.new('b', 'BEVEL')
        b.width = bevel
        b.segments = bseg
        b.limit_method = 'ANGLE'
        b.angle_limit = math.radians(40)
    apply(ob)
    if not solid:
        outward(ob)
    shade(ob, smooth)
    return ob


def grid(name, fn, nu, nv, mat, flip=False, **kw):
    """a curved sheet: fn(u, v) -> point, u and v from 0 to 1"""
    if not FULL:
        nu, nv = max(4, round(nu * 0.55)), max(1, round(nv * 0.45))
    vs = [fn(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    fs = []
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            f = (a, a + 1, a + nu + 2, a + nu + 1)
            fs.append(f[::-1] if flip else f)
    return mesh(name, vs, fs, mat, **kw)


def box(name, w, h, l, x, y, z, mat, bevel=0.015, rx=0.0, taper=1.0, bseg=2):
    vs = []
    for sy in (-1, 1):
        for sz in (-1, 1):
            for sx in (-1, 1):
                k = taper if sy > 0 else 1
                Y, Z = sy * h / 2, sz * l / 2
                vs.append((x + sx * w / 2 * k, y + Y * math.cos(rx) - Z * math.sin(rx), z + Y * math.sin(rx) + Z * math.cos(rx)))
    fs = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return mesh(name, vs, fs, mat, bevel=bevel, bseg=bseg)


def tube(name, pts, r, mat, sides=6, closed=False):
    """r: one radius, or one per point"""
    rs = list(r) if isinstance(r, (list, tuple)) else [r] * len(pts)
    if not FULL:
        sides = 3 if max(rs) < 0.022 else 4
        if len(pts) > 12:
            pts = pts[::2] if closed else pts[:-1:2] + pts[-1:]
            rs = rs[::2] if closed else rs[:-1:2] + rs[-1:]
    P = [Vector(p) for p in pts]
    n = len(P)
    vs, fs = [], []
    ref = None
    for i, p in enumerate(P):
        a = P[(i - 1) % n] if (closed or i) else p
        b = P[(i + 1) % n] if (closed or i < n - 1) else p
        d = (b - a).normalized()
        if ref is None:
            ref = d.orthogonal().normalized()
        ref = (ref - d * ref.dot(d)).normalized()
        t = d.cross(ref)
        for k in range(sides):
            q = k / sides * math.tau
            vs.append(tuple(p + (ref * math.cos(q) + t * math.sin(q)) * rs[i]))
    for i in range(n if closed else n - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            c, d = ((i + 1) % n) * sides + (k + 1) % sides, ((i + 1) % n) * sides + k
            fs.append((a, b, c, d))
    if not closed:
        fs += [tuple(range(sides))[::-1], tuple((n - 1) * sides + k for k in range(sides))]
    return mesh(name, vs, fs, mat, smooth=50)


def lathe(name, prof, mat, origin, axis='x', seg=20, sign=1, cap=True):
    """spin (radius, along) pairs about the x or z axis through origin"""
    if not FULL:
        seg = max(6, round(seg * 0.6))
        prof = prof if len(prof) < 5 else [prof[i] for i in ((1, 3, 4, 6) if len(prof) == 8 and mat == 'tyre' else (0, 3, 5, 7) if len(prof) == 8 else (0, 2, 4))]
    vs, fs = [], []
    ox, oy, oz = origin
    for r, a in prof:
        for k in range(seg):
            q = k / seg * math.tau
            c, s = math.cos(q) * r, math.sin(q) * r
            vs.append((ox + a * sign, oy + s, oz + c) if axis == 'x' else (ox + c, oy + s, oz + a * sign))
    m = len(prof)
    for i in range(m - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            fs.append((a, b, b + seg, a + seg))
    if cap and prof[0][0] > 1e-4:
        fs.append(tuple(range(seg)))
    if cap and prof[-1][0] > 1e-4:
        fs.append(tuple((m - 1) * seg + k for k in range(seg)))
    ob = mesh(name, vs, fs, mat, smooth=35)
    if ob and not cap:  # an open shape has no inside: discs face along the axis, bands away from it (rims towards it)
        ends = prof[-1][0] < 1e-4 or min(r for r, _ in prof) < max(r for r, _ in prof) * 0.9 and mat != 'tyre'
        total = 0.0
        for p in ob.data.polygons:
            n, c = G(p.normal), G(p.center) - Vector(origin)
            if ends:
                total += p.area * (n.x if axis == 'x' else n.z) * sign
            else:
                c[0 if axis == 'x' else 2] = 0
                total += p.area * n.dot(c.normalized()) * (-1 if name == 'ringrim' else 1)
        if total < 0:
            ob.data.flip_normals()
            shade(ob, 35)
    return ob


def ramp(t, *keys):
    """piecewise-linear lookup with eased joints"""
    for (t0, a), (t1, b) in zip(keys, keys[1:]):
        if t <= t1:
            k = max(0, (t - t0) / (t1 - t0))
            k = k * k * (3 - 2 * k) * 0.5 + k * 0.5
            return a + (b - a) * k
    return keys[-1][1]


def bow(u, w, zfront, zback, sq):
    """u 0..1 across a U seen from above: sides run back to zback, squarer corners for smaller sq"""
    a = (u * 2 - 1) * math.pi / 2
    s, c = math.sin(a), math.cos(a)
    return w * math.copysign(abs(s) ** sq, s), zback + (zfront - zback) * max(0, c) ** sq


def fillet(poly, r, n=3):
    """round the corners of a 2D outline (r: one radius, or one per corner)"""
    out = []
    m = len(poly)
    for i, p in enumerate(poly):
        p = Vector(p)
        R = r[i] if isinstance(r, (list, tuple)) else r
        a, b = Vector(poly[i - 1]) - p, Vector(poly[(i + 1) % m]) - p
        k = min(R, a.length * 0.48, b.length * 0.48)
        if k < 1e-4:
            out.append(tuple(p))
            continue
        a, b = p + a.normalized() * k, p + b.normalized() * k
        for j in range(n + 1):
            t = j / n
            out.append(tuple(a * (1 - t) ** 2 + p * 2 * t * (1 - t) + b * t * t))
    return out


def prism(poly, axis, lo, hi):
    """a 2D outline pushed along an axis: 'x' takes (z, y), 'z' takes (x, y), 'y' takes (x, z).
    lo and hi may be functions of the outline's points, for slanted ends"""
    put = {'x': lambda p, t: (t, p[1], p[0]), 'z': lambda p, t: (p[0], p[1], t), 'y': lambda p, t: (p[0], t, p[1])}[axis]
    n = len(poly)
    lo, hi = (t if callable(t) else (lambda p, t=t: t) for t in (lo, hi))
    vs = [put(p, lo(p)) for p in poly] + [put(p, hi(p)) for p in poly]
    return vs, [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]


def join_raw(name, solids, mat):
    vs, fs = [], []
    for v, f in solids:
        b = len(vs)
        vs += v
        fs += [tuple(b + i for i in q) for q in f]
    ob = raw(name, vs, fs, mat)
    outward(ob)
    return ob


def extent(ob):
    co = [v.co for v in ob.data.vertices] or [Vector((0, 0, 0))]
    return [min(c[i] for c in co) for i in range(3)], [max(c[i] for c in co) for i in range(3)]


def boolean(ob, other, op, keep=False, solver='EXACT'):
    m = ob.modifiers.new('b', 'BOOLEAN')
    m.object = other
    m.operation = op
    m.solver = solver
    m.material_mode = 'TRANSFER'
    apply(ob)
    if not keep:
        bpy.data.objects.remove(other)


class Body:
    """A smooth closed shell to cut windows, arches and lamps into.

    stations: dicts from the back to the front: z; w half width and yb height of the shoulder line;
    wi half width at the foot of the glass; xr, yr the edge of the roof (or bonnet); yc its middle.
    levels: (0..1 down from the shoulder to the sill, how far it stands out from w).
    front, rear: z of the end face at the shoulder and at every level; bow: how far its corners sweep back.
    """
    C = 6

    def __init__(self, stations, levels, front, rear, sill, bowf=0.25, bowr=0.15, power=2.6, bulge=None, crease=(), sub=2):
        C, S = self.C, len(stations) - 1
        L = len(levels)
        lv = [(0, 0)] + list(levels)

        def top(c, st):
            k = abs(c)
            w, wi, xr, yb, yr, yc = (st[q] for q in ('w', 'wi', 'xr', 'yb', 'yr', 'yc'))
            x, y = [(0, yc), (0.42 * xr, yc - 0.1 * (yc - yr)), (0.8 * xr, yc - 0.45 * (yc - yr)), (xr, yr),
                    ((xr + wi) / 2 + 0.012, (yr + yb) / 2), (wi, yb + 0.008), (w, yb)][k]
            return math.copysign(x, c), y

        def pos(c, l, s):
            st = stations[s]
            x, y = top(c, st)
            w = st['w']
            t, dx = lv[l]
            lo = st.get('sill', sill)
            f = x / w
            x = f * (w + dx)
            y = y + (lo - y) * t
            z = st['z']
            a = abs(f) ** power
            if s == S:
                z = front[l] - bowf * a
            elif s == 0:
                z = rear[l] + bowr * a
            elif s == S - 1:
                z -= bowf * 0.35 * a
            elif s < 3:  # keep clear of the swept-back corner, or the surface folds
                z += bowr * (0.85 if s == 1 else 0.4) * a
            return x, y, z

        idx, vs, fs, keys = {}, [], [], []

        def V(c, l, s):
            k = (c, l, s)
            if k not in idx:
                idx[k] = len(vs)
                vs.append(pos(*k))
                keys.append(k)
            return idx[k]

        for s in range(S):
            for c in range(-C, C):
                fs.append((V(c, 0, s), V(c, 0, s + 1), V(c + 1, 0, s + 1), V(c + 1, 0, s)))
                fs.append((V(c, L, s), V(c + 1, L, s), V(c + 1, L, s + 1), V(c, L, s + 1)))
            for l in range(L):
                for c in (-C, C):
                    fs.append((V(c, l, s), V(c, l + 1, s), V(c, l + 1, s + 1), V(c, l, s + 1)))
        for l in range(L):
            for c in range(-C, C):
                for s in (0, S):
                    fs.append((V(c, l, s), V(c + 1, l, s), V(c + 1, l + 1, s), V(c, l + 1, s)))
        ob = raw('body', vs, fs, 'paint')
        outward(ob)
        # creases: (kind, index, weight): a column of the top, or a level of the sides
        cr = ob.data.attributes.new('crease_edge', 'FLOAT', 'EDGE')
        for e in ob.data.edges:
            a, b = (keys[i] for i in e.vertices)
            for kind, i, k in crease:
                if kind == 'col' and abs(a[0]) == abs(b[0]) == i and a[1] == b[1] == 0:
                    cr.data[e.index].value = k
                if kind == 'level' and a[1] == b[1] == i:
                    cr.data[e.index].value = k
        # move the cage so that the smooth surface passes close to the points asked for
        want = [v.co.copy() for v in ob.data.vertices]
        m = ob.modifiers.new('s', 'SUBSURF')
        m.levels = m.render_levels = sub
        m.boundary_smooth = 'ALL'
        for _ in range(3):
            ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
            got = [ev.vertices[i].co.copy() for i in range(len(want))]
            for v, a, b in zip(ob.data.vertices, want, got):
                v.co += (a - b) * 0.7
            ob.data.update()
            bpy.context.view_layer.update()
        apply(ob)
        if bulge:
            for v in ob.data.vertices:
                g = G(v.co)
                v.co = B(*bulge(*g))
        self.ob = ob
        self.ref = ob.copy()
        self.ref.data = ob.data.copy()
        me = ob.data
        me.update()
        me.calc_loop_triangles()
        self.vn = [G(n.vector) for n in me.vertex_normals]
        self.pts = [G(v.co) for v in me.vertices]
        self.tris = [tuple(t.vertices) for t in me.loop_triangles]
        self.tree = BVHTree.FromPolygons(self.pts, self.tris)

    # ------------------------------------------------ finding the surface
    def normal(self, p, tri):
        from mathutils.interpolate import poly_3d_calc
        t = self.tris[tri]
        w = poly_3d_calc([self.pts[i] for i in t], p)
        return sum((self.vn[i] * k for i, k in zip(t, w)), Vector()).normalized()

    def hit(self, axis, a, b, side=1):
        """where a line along the axis from outside first meets the surface: (point, normal)"""
        o, d = {'x': (Vector((9 * side, b, a)), Vector((-side, 0, 0))), 'z': (Vector((a, b, 9 * side)), Vector((0, 0, -side))),
                'y': (Vector((a, 9 * side, b)), Vector((0, -side, 0)))}[axis]
        p, _, i, _ = self.tree.ray_cast(o, d)
        if p is None:
            raise ValueError(f'nothing there: {axis} {a} {b} {side}')
        return p, self.normal(p, i)

    # ------------------------------------------------ cutting
    def inlay(self, solids, depth, mat, wall='dark'):
        """sink the areas inside the prisms by `depth` and give them another material"""
        for solid in solids:
            self.sink(solid, depth, mat, wall)

    def sink(self, solid, depth, mat, wall):
        """one inlay (or a plain cut without a depth); now and then the solver gives up on a cutter, so check the result and try again slightly shifted"""
        area = lambda o: sum(p.area for p in o.data.polygons if o.data.materials[p.material_index].name == mat)
        size = lambda o: sum(p.area for p in o.data.polygons)
        old = self.ob.data.copy()
        was, whole = area(self.ob), size(self.ob)
        for i in range(12):
            cut = join_raw('cut', [solid], wall)
            for j, v in enumerate(cut.data.vertices):
                v.co += Vector((math.sin(j * 1.7 + i), math.sin(j * 2.3 + i), 0)) * 0.0006 * i
            solver = 'EXACT' if i % 2 == 0 else 'MANIFOLD'
            if depth:
                off = self.ref.copy()
                off.data = self.ref.data.copy()
                scene.collection.objects.link(off)
                off.data.materials.clear()
                off.data.materials.append(mats[mat])
                ns = [n.vector.copy() for n in off.data.vertex_normals]
                for v, n in zip(off.data.vertices, ns):
                    v.co -= n * depth * (1 + 0.04 * i)
                boolean(cut, off, 'DIFFERENCE', solver=solver)
            boolean(self.ob, cut, 'DIFFERENCE', solver=solver)
            lo, hi = extent(self.ob)
            a, b = extent(self.ref)
            fits = max(abs(p - q) for p, q in zip(lo + hi, a + b)) < 0.03
            if fits and area(self.ob) - was > 2e-4 and abs(size(self.ob) - whole) < 0.15 * whole:
                bpy.data.meshes.remove(old)
                return
            self.ob.data = old.copy()
        raise ValueError(f'could not cut the {mat} part')

    def cut(self, solids, mat='dark'):
        for solid in solids:
            self.sink(solid, 0, mat, mat)

    def split(self, points, normal, mat, only='paint'):
        """repaint everything on one side of a plane (game coordinates)"""
        me = self.ob.data
        slot = [m.name for m in me.materials]
        if mat not in slot:
            me.materials.append(mats[mat])
            slot.append(mat)
        n = Vector(B(*normal))
        p = Vector(B(*points))
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=p, plane_no=n, dist=1e-5)
        for f in bm.faces:
            if slot[f.material_index] == only and (f.calc_center_median() - p).dot(n) > 0:
                f.material_index = slot.index(mat)
        bm.to_mesh(me)
        bm.free()

    def lighten(self, tris):
        """bring the shell down to about this many triangles; its shading still comes from the smooth one"""
        now = sum(len(p.vertices) - 2 for p in self.ob.data.polygons)
        if now > tris:
            m = self.ob.modifiers.new('d', 'DECIMATE')
            m.ratio = tris / now
            m.use_collapse_triangulate = True
            m.use_symmetry = False
            apply(self.ob)

    def finish(self):
        """shade the cut shell with the smooth surface's normals, so cuts leave no dents in the reflections"""
        me = self.ob.data
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=1e-5)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        bm.to_mesh(me)
        bm.free()
        shade(self.ob, 32)
        at = me.attributes.new('nrm', 'FLOAT_VECTOR', 'CORNER')
        cn = [c.vector.copy() for c in me.corner_normals]
        for f in me.polygons:
            fn = G(f.normal)
            for li in f.loop_indices:
                p, _, i, _ = self.tree.find_nearest(G(me.vertices[me.loops[li].vertex_index].co), 0.06)
                n = cn[li]
                if p is not None:
                    q = self.normal(p, i)
                    if q.dot(fn) > 0.8:
                        n = Vector(B(*q))
                at.data[li].vector = n

    # ------------------------------------------------ things laid on the surface
    def ribbon(self, name, axis, pts, width, mat, side=1, lift=0.0015, closed=False, step=0.06):
        """a flat band following the surface along 2D points: door gaps, stripes, window rubbers"""
        if name in SKIP:
            return
        if not FULL:
            step, lift, width = max(step, 0.3), max(lift, 0.004), max(width, 0.01)
        P = [Vector(p) for p in pts]
        if closed:
            P.append(P[0])
        line = [P[0]]
        for a, b in zip(P, P[1:]):
            n = max(1, math.ceil((b - a).length / step))
            line += [a.lerp(b, i / n) for i in range(1, n + 1)]
        vs = []
        m = len(line)
        for i, p in enumerate(line):
            a = line[i - 1] if i else (line[-2] if closed else p)
            b = line[i + 1] if i < m - 1 else (line[1] if closed else p)
            d = (b - a).normalized()
            o = Vector((-d.y, d.x)) * width / 2
            for q in (p + o, p - o):
                h, n = self.hit(axis, q.x, q.y, side)
                vs.append(tuple(h + n * lift))
        fs = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(m - 1)]
        ob = raw(name, vs, fs, mat)
        # face away from the body
        h, n = self.hit(axis, line[0].x, line[0].y, side)
        if G(ob.data.polygons[0].normal).dot(n) < 0:
            ob.data.flip_normals()
        shade(ob, 40)
        return ob


def organic(name, limbs, mat, voxel=0.014, tris=900):
    """clothes and skin: lists of (point, radius) melted into one smooth shape"""
    vs, fs = [], []
    for limb in limbs:
        pts = [(Vector(p), r) for p, r in limb]
        if len(pts) == 1:
            pts = [pts[0], (pts[0][0] + Vector((0, 1e-3, 0)), pts[0][1])]
        # rings with rounded ends
        rings = []
        for i, (p, r) in enumerate(pts):
            a = pts[max(0, i - 1)][0]
            b = pts[min(len(pts) - 1, i + 1)][0]
            d = (b - a).normalized()
            if i == 0:
                rings += [(p - d * r * math.cos(q), r * math.sin(q), d) for q in (0.12, 0.6, 1.1)]
            rings.append((p, r, d))
            if i == len(pts) - 1:
                rings += [(p + d * r * math.cos(q), r * math.sin(q), d) for q in (1.1, 0.6, 0.12)]
        ref = None
        base = len(vs)
        N = 14
        for p, r, d in rings:
            if ref is None:
                ref = d.orthogonal().normalized()
            ref = (ref - d * ref.dot(d)).normalized()
            t = d.cross(ref)
            for k in range(N):
                q = k / N * math.tau
                vs.append(tuple(p + (ref * math.cos(q) + t * math.sin(q)) * r))
        for i in range(len(rings) - 1):
            for k in range(N):
                a, b = base + i * N + k, base + i * N + (k + 1) % N
                fs.append((a, b, b + N, a + N))
        fs += [tuple(base + k for k in range(N))[::-1], tuple(base + (len(rings) - 1) * N + k for k in range(N))]
    ob = raw(name, vs, fs, mat)
    outward(ob)
    m = ob.modifiers.new('r', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    s = ob.modifiers.new('s', 'SMOOTH')
    s.factor = 0.6
    s.iterations = 6
    apply(ob)
    n = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    tris = tris if FULL else round(tris * 0.3)
    if n > tris:
        d = ob.modifiers.new('d', 'DECIMATE')
        d.ratio = tris / n
        apply(ob)
    shade(ob, 80)
    return ob


def export(label, out, preview=None, views=(), look=(0, 0.9, 0), reach=1.3):
    """work out how closed in each point is, join everything and write the model"""
    obs = [o for o in scene.objects if o.type == 'MESH']
    verts, faces = [], []
    for o in obs:
        b = len(verts)
        verts += [v.co.copy() for v in o.data.vertices]
        faces += [tuple(b + i for i in p.vertices) for p in o.data.polygons]
    b = len(verts)
    verts += [Vector(p) for p in ((-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0))]
    faces.append((b, b + 1, b + 2, b + 3))
    tree = BVHTree.FromPolygons(verts, faces)
    R = random.Random(2)
    dirs = [Vector((R.gauss(0, 1), R.gauss(0, 1), R.gauss(0, 1))).normalized() for _ in range(72)]
    tris = 0
    for o in obs:
        me = o.data
        cn = [c.vector.copy() for c in me.corner_normals]
        if 'nrm' not in me.attributes:
            at = me.attributes.new('nrm', 'FLOAT_VECTOR', 'CORNER')
            for i, n in enumerate(cn):
                at.data[i].vector = n
        else:
            cn = [d.vector.copy() for d in me.attributes['nrm'].data]
        ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        cache = {}
        for l in me.loops:
            n = cn[l.index]
            key = (l.vertex_index, round(n.x, 1), round(n.y, 1), round(n.z, 1))
            if key not in cache:
                p = me.vertices[l.vertex_index].co + n * 0.012
                hit = tot = 0.0
                for d in dirs:
                    w = d.dot(n)
                    if w <= 0.05:
                        continue
                    tot += w
                    h = tree.ray_cast(p, d, reach)
                    if h[0] is not None:
                        hit += w * (1 - 0.6 * h[3] / reach)
                cache[key] = 1 - hit / max(tot, 1e-6)
            k = cache[key]
            ca.data[l.index].color = (k, k, k, 1)
        me.color_attributes.active_color = ca
        me.color_attributes.render_color_index = me.color_attributes.active_color_index
        tris += sum(len(p.vertices) - 2 for p in me.polygons)
    print('TRIS', label, 'full' if FULL else 'traffic', tris)
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = label
    me = ob.data
    ns = [d.vector.copy() for d in me.attributes['nrm'].data]
    me.attributes.remove(me.attributes['nrm'])
    me.normals_split_custom_set(ns)
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_materials='EXPORT', export_normals=True, export_texcoords=False,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=False)
    if not preview:
        return
    scene.render.engine = 'BLENDER_WORKBENCH'
    sh = scene.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'MATERIAL'
    sh.show_cavity = True
    sh.show_backface_culling = True  # as the game draws it
    sh.show_specular_highlight = True
    scene.render.resolution_x, scene.render.resolution_y = 900, 600
    cam = bpy.data.cameras.new('c')
    cam.lens = 60
    co = bpy.data.objects.new('c', cam)
    scene.collection.objects.link(co)
    scene.camera = co
    for i, p in enumerate(views):
        co.location = B(*p)
        co.rotation_euler = (Vector(B(*look)) - co.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = preview.replace('.png', f'{i}.png')
        bpy.ops.render.render(write_still=True)
