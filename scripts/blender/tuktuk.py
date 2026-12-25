"""Models a Bajaj-style three-wheeler, the Colombo tuk-tuk. Run through `npm run scenery -- tuktuk`.

blender -b --factory-startup -P tuktuk.py -- full|traffic <out.glb> [preview.png]

"full" is the one the player drives; "traffic" has the same shape with far fewer triangles.

All coordinates below are the game's: x right-to-left (+x is the kerb side), y up, +z forwards, ground
at y = 0. Fixed points the game relies on: driver's seat top 0.86 at z 0.32, passenger bench top 0.92,
roof underside above 1.78, wheels of radius 0.24 at z 1.08 and at x +-0.6, z -0.72.
Colours and finishes are chosen in the game by material name (FINISH in src/traffic/models.ts).
"""
import bpy, sys, math, random
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:]
FULL = args.pop(0) == 'full'
SKIP = () if FULL else ('wiper', 'louvre', 'windowseam', 'dial', 'flap', 'mirrorglass', 'archlip', 'trim', 'forkhead', 'gearbox', 'step', 'grip', 'roofrail')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
B = lambda x, y, z: (x, -z, y)  # game -> Blender axes
PREVIEW = dict(paint=(0.6, 0.02, 0.02), canvas=(0.02, 0.02, 0.025), glass=(0.02, 0.04, 0.05), dark=(0.03, 0.03, 0.03), tyre=(0.012, 0.012, 0.012),
               chrome=(0.7, 0.7, 0.7), rim=(0.5, 0.5, 0.5), seat=(0.12, 0.03, 0.02), floor=(0.05, 0.05, 0.05), head=(1, 0.9, 0.6), tail=(0.5, 0, 0), amber=(0.7, 0.2, 0), plate=(0.9, 0.9, 0.85))
mats = {}
for k, c in PREVIEW.items():
    m = bpy.data.materials.new(k)
    m.diffuse_color = (*c, 1)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*c, 1)
    b.inputs['Roughness'].default_value = 0.25 if k in ('paint', 'glass', 'chrome', 'head', 'tail') else 0.7
    b.inputs['Metallic'].default_value = 1 if k == 'chrome' else 0
    mats[k] = m


def mesh(name, verts, faces, mat, solid=0.0, bevel=0.0, smooth=40, bseg=2, offset=-1):
    """solid: sheet thickness (inwards); bevel: rounded edges"""
    if name in SKIP:
        return None
    if not FULL:
        bseg = 1
        bevel = bevel if bevel >= 0.03 else 0
    me = bpy.data.meshes.new(name)
    me.from_pydata([B(*v) for v in verts], [], faces)
    me.materials.append(mats[mat])
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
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
    for mod in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if not solid:
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode='OBJECT')
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.set_sharp_from_angle(angle=math.radians(smooth))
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
    if not FULL:
        sides = 3 if r < 0.022 else 4
        if len(pts) > 12:
            pts = pts[::2] if closed else pts[:-1:2] + pts[-1:]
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
            vs.append(tuple(p + (ref * math.cos(q) + t * math.sin(q)) * r))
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
    return mesh(name, vs, fs, mat, smooth=35)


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


# ------------------------------------------------------------- front
def cowl(u, v):
    y = 0.44 + 0.74 * v
    w = ramp(v, (0, 0.34), (0.3, 0.43), (0.7, 0.51), (1, 0.565))
    zf = ramp(v, (0, 1.22), (0.3, 1.33), (0.65, 1.385), (1, 1.31))
    zb = ramp(v, (0, 0.88), (0.5, 0.9), (1, 1.06))
    x, z = bow(u, w, zf, zb, 0.62)
    return x, y, z


grid('cowl', cowl, 22, 7, 'paint', solid=0.022)
box('shelf', 1.0, 0.03, 0.17, 0, 1.165, 1.13, 'dark', 0.01)
box('footwell', 0.82, 0.72, 0.03, 0, 0.81, 1.06, 'dark', 0.01, rx=0.12)
# black bumper trim round the nose
tube('trim', [(*(lambda p: (p[0] * 1.02, 0.58, p[2] + 0.012))(cowl(u / 12, 0.19)),) for u in range(1, 12)], 0.018, 'dark', 5)


def screen(u, v):
    x = (u * 2 - 1) * (0.535 - 0.01 * v)
    z = 1.30 - 0.13 * v - 0.07 * (u * 2 - 1) ** 2
    return x, 1.2 + 0.56 * v, z


grid('windscreen', screen, 8, 2, 'glass', solid=0.012)
rim = [screen(i / 8, 0) for i in range(9)] + [screen(1, 0.5)] + [screen(1 - i / 8, 1) for i in range(9)] + [screen(0, 0.5)]
tube('screenframe', rim, 0.02, 'dark', 5, closed=True)
tube('wiper', [(0.05, 1.2, 1.335), (0.1, 1.24, 1.325), (0.26, 1.52, 1.25)], 0.007, 'dark', 4)
# headlamp in a chrome bezel, indicators either side
lathe('bezel', [(0.075, -0.05), (0.112, -0.04), (0.118, 0.02), (0.108, 0.034), (0.096, 0.03)], 'chrome', (0, 0.93, 1.38), 'z', 18)
lathe('lens', [(0.097, 0.024), (0.07, 0.043), (0.03, 0.052), (0.0, 0.054)], 'head', (0, 0.93, 1.38), 'z', 18)
for s in (1, -1):
    x, y, z = cowl(0.5 + s * 0.235, 0.62)
    lathe('ind', [(0.036, -0.03), (0.038, 0.02), (0.025, 0.034), (0, 0.038)], 'amber', (x, y, z), 'z', 10)
box('plateF', 0.34, 0.1, 0.012, 0, 0.685, 1.375, 'plate', 0, rx=-0.08)

# front wheel, fork and mudguard
TYRE = [(0.165, -0.05), (0.215, -0.056), (0.234, -0.042), (0.24, -0.018), (0.24, 0.018), (0.234, 0.042), (0.215, 0.056), (0.165, 0.05)]


def wheel(x, z, sides):
    lathe('tyre', TYRE, 'tyre', (x, 0.24, z), 'x', 22, cap=False)
    for s in sides:
        lathe('rim', [(0.168, 0.046), (0.158, 0.05), (0.15, 0.03), (0.09, 0.02), (0.062, 0.046), (0.036, 0.05), (0.03, 0.066), (0, 0.068)], 'rim', (x, 0.24, z), 'x', 18, s)


wheel(0, 1.08, (1, -1))


def fender(u, v):
    a = math.radians(-8 + 176 * u)
    t = v * 2 - 1
    r = 0.292 - 0.035 * t * t
    return t * 0.085, 0.24 + math.sin(a) * r, 1.08 + math.cos(a) * r


grid('fender', fender, 14, 4, 'paint', flip=True, solid=0.01)
tube('fork', [(0.075, 0.24, 1.08), (0.08, 0.34, 1.03), (0.07, 0.56, 0.98)], 0.018, 'dark', 5)
box('forkhead', 0.2, 0.08, 0.1, 0, 0.56, 0.98, 'dark', 0.01)

# ------------------------------------------------------------- floor and sills
box('floor', 1.14, 0.05, 1.34, 0, 0.42, 0.3, 'floor', 0.01)
for s in (1, -1):
    box('sill', 0.055, 0.12, 0.74, s * 0.575, 0.405, 0.6, 'paint', 0.018)
    box('step', 0.11, 0.02, 0.34, s * 0.63, 0.35, 0.42, 'chrome', 0.006)
box('chassis', 0.7, 0.12, 1.7, 0, 0.33, -0.25, 'dark', 0.02)
box('gearbox', 0.5, 0.22, 0.42, 0, 0.33, -0.86, 'dark', 0.04)


# ------------------------------------------------------------- rear tub, with arches over the wheels
def tubw(v):
    return ramp(v, (0, 0.625), (0.35, 0.668), (0.75, 0.66), (1, 0.628))


def tub(u, v):
    x, z = bow(u, tubw(v), -1.27 + 0.05 * (v - 0.35) ** 2, 0.34 - 0.05 * v, 0.33)
    dz = abs(z + 0.72)
    lo = 0.43
    if dz < 0.31 and abs(x) > 0.5:
        lo = max(lo, 0.24 + math.sqrt(0.31 ** 2 - dz ** 2))
    return x, lo + (1.05 - lo) * v, z


# columns bunched where the panel curves: resample u by arc length
_us = [i / 400 for i in range(401)]
_ps = [Vector(tub(u, 0.6)) for u in _us]
_d = [0]
for a, b in zip(_ps, _ps[1:]):
    _d.append(_d[-1] + (b - a).length)


def even(f):
    t = f * _d[-1]
    for i in range(400):
        if _d[i + 1] >= t:
            return _us[i] + (_us[i + 1] - _us[i]) * (t - _d[i]) / max(1e-9, _d[i + 1] - _d[i])
    return 1.0


grid('tub', lambda u, v: tub(even(u), v), 46, 5, 'paint', flip=True, solid=0.025)
tube('coping', [(*(lambda p: (p[0], 1.055, p[2]))(tub(even(i / 26), 1)),) for i in range(27)], 0.02, 'chrome', 5)
for s in (1, -1):
    wheel(s * 0.6, -0.72, (s,))
    box('well', 0.12, 0.3, 0.58, s * 0.49, 0.42, -0.72, 'dark', 0.03)
    pts = [(s * 0.672, 0.24 + 0.312 * math.sin(a), -0.72 + 0.312 * math.cos(a)) for a in [math.radians(36 + i * 108 / 9) for i in range(10)]]
    tube('archlip', pts, 0.012, 'dark', 4)
    box('flap', 0.15, 0.16, 0.012, s * 0.6, 0.27, -1.06, 'dark', 0)
    # lamps and side stripe
    box('tail', 0.1, 0.15, 0.04, s * 0.41, 0.88, -1.252, 'tail', 0.012)
    box('indR', 0.1, 0.05, 0.04, s * 0.41, 0.765, -1.255, 'amber', 0.008)
# engine cover on the back: louvres, handle, plate, bumper
box('cover', 0.72, 0.36, 0.02, 0, 0.64, -1.272, 'paint', 0.012)
for i in range(5):
    box('louvre', 0.44, 0.016, 0.02, 0, 0.545 + i * 0.034, -1.285, 'dark', 0)
box('plateR', 0.34, 0.12, 0.012, 0, 0.9, -1.275, 'plate', 0)
tube('bumper', [(-0.56, 0.42, -1.16), (-0.52, 0.41, -1.32), (-0.4, 0.41, -1.36), (0.4, 0.41, -1.36), (0.52, 0.41, -1.32), (0.56, 0.42, -1.16)], 0.024, 'chrome', 6)

# ------------------------------------------------------------- hood
Z0, Z1 = 1.24, -1.16


def hood(u, v):
    z = Z0 + (Z1 - Z0) * v
    t = u * 2 - 1
    w = 0.675 - 0.05 * max(0, (v - 0.8) / 0.2) ** 2 - 0.05 * max(0, (0.12 - v) / 0.12) ** 2
    # round shoulders with a short valance hanging down the sides
    a = abs(t)
    if a < 0.86:
        x = w * math.sin(a / 0.86 * math.pi / 2) ** 0.9
        y = 1.83 + 0.115 * math.cos(a / 0.86 * math.pi / 2) ** 0.75
    else:
        x, y = w, 1.83 - 0.075 * (a - 0.86) / 0.14
    # canvas dips between the four hoops
    y -= 0.016 * math.sin(v * 4 * math.pi) ** 2 * (1 - a ** 4)
    y -= 0.1 * max(0, (0.1 - v) / 0.1) ** 2 + 0.05 * max(0, (v - 0.86) / 0.14) ** 2
    return math.copysign(x, t), y, z


grid('hood', hood, 16, 16, 'canvas', solid=0.016)


def back(u, v):
    zb = ramp(v, (0, -0.72), (0.4, -0.7), (0.75, -0.76), (1, -0.92))
    x, z = bow(u, 0.64 + 0.02 * v, -1.2 + 0.07 * v, zb, 0.4)
    return x, 1.05 + 0.78 * v, z


grid('backcanvas', back, 22, 5, 'canvas', flip=True, solid=0.014)
box('rearwindow', 0.66, 0.27, 0.014, 0, 1.5, -1.172, 'glass', 0.02, rx=0.09)
seam = [(-0.36, 1.35), (0.36, 1.35), (0.36, 1.65), (-0.36, 1.65)]
tube('windowseam', [(x, y, -1.2 + 0.09 * (y - 1.05) - 0.002) for x, y in seam], 0.012, 'dark', 4, closed=True)

# frame: pillars, roof rails, the posts behind the driver and the passengers' grab rail
for s in (1, -1):
    tube('pillar', [(s * 0.545, 1.17, 1.19), (s * 0.575, 1.5, 1.14), (s * 0.63, 1.8, 1.05)], 0.02, 'dark')
    tube('roofrail', [(s * 0.63, 1.8, 1.05), (s * 0.645, 1.815, 0), (s * 0.62, 1.81, -1.0)], 0.016, 'dark', 5)
    tube('post', [(s * 0.62, 1.04, 0.24), (s * 0.638, 1.45, 0.17), (s * 0.64, 1.81, 0.14)], 0.018, 'chrome')
    # wing mirrors on stalks
    tube('stalk', [(s * 0.55, 1.2, 1.2), (s * 0.68, 1.26, 1.22), (s * 0.74, 1.36, 1.2)], 0.009, 'dark', 4)
    box('mirror', 0.15, 0.1, 0.035, s * 0.75, 1.4, 1.2, 'dark', 0.016)
    box('mirrorglass', 0.125, 0.078, 0.004, s * 0.75, 1.4, 1.18, 'chrome', 0)
tube('grab', [(-0.61, 1.12, 0.2), (0.61, 1.12, 0.2)], 0.017, 'chrome')
box('partition', 1.1, 0.4, 0.02, 0, 0.66, 0.14, 'dark', 0.008)

# ------------------------------------------------------------- seats and controls
box('bench', 1.12, 0.17, 0.52, 0, 0.835, -0.65, 'seat', 0.045, bseg=3)
box('benchbase', 1.08, 0.34, 0.46, 0, 0.58, -0.68, 'dark', 0.01)
for i in (-1, 0, 1):
    box('backrest', 0.365, 0.54, 0.1, i * 0.375, 1.17, -0.96, 'seat', 0.04, rx=0.1, bseg=3)
box('driverseat', 0.5, 0.12, 0.42, 0, 0.8, 0.32, 'seat', 0.045, bseg=3)
box('seatbase', 0.42, 0.32, 0.34, 0, 0.58, 0.3, 'dark', 0.012)
tube('column', [(0, 0.5, 1.0), (0, 1.1, 0.86)], 0.03, 'dark')
tube('bars', [(-0.37, 1.1, 0.76), (-0.2, 1.13, 0.83), (0.2, 1.13, 0.83), (0.37, 1.1, 0.76)], 0.014, 'chrome', 5)
for s in (1, -1):
    tube('grip', [(s * 0.26, 1.12, 0.806), (s * 0.385, 1.098, 0.754)], 0.021, 'dark')
lathe('dial', [(0.055, -0.03), (0.06, 0.01), (0.05, 0.02), (0, 0.02)], 'dark', (0, 1.17, 0.9), 'z', 10, -1)

# ------------------------------------------------------------- how closed in each point is
obs = [o for o in scene.objects if o.type == 'MESH']
verts, faces = [], []
for o in obs:
    b = len(verts)
    verts += [v.co.copy() for v in o.data.vertices]
    faces += [tuple(b + i for i in p.vertices) for p in o.data.polygons]
b = len(verts)
verts += [Vector(p) for p in ((-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0))]
faces.append((b, b + 1, b + 2, b + 3))
tree = BVHTree.FromPolygons(verts, faces)
R = random.Random(2)
dirs = []
while len(dirs) < 72:
    d = Vector((R.gauss(0, 1), R.gauss(0, 1), R.gauss(0, 1))).normalized()
    dirs.append(d)
tris = 0
for o in obs:
    me = o.data
    ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    cache = {}
    cn = me.corner_normals
    for l in me.loops:
        n = cn[l.index].vector
        key = (l.vertex_index, round(n.x, 1), round(n.y, 1), round(n.z, 1))
        if key not in cache:
            p = me.vertices[l.vertex_index].co + n * 0.012
            hit = tot = 0.0
            for d in dirs:
                w = d.dot(n)
                if w <= 0.05:
                    continue
                tot += w
                h = tree.ray_cast(p, d, 1.3)
                if h[0] is not None:
                    hit += w * (1 - 0.6 * h[3] / 1.3)
            cache[key] = 1 - hit / max(tot, 1e-6)
        k = cache[key]
        ca.data[l.index].color = (k, k, k, 1)
    tris += sum(len(p.vertices) - 2 for p in me.polygons)
print('TRIS tuktuk', tris)

# one mesh per material
groups = {m: [o for o in obs if o.data.materials[0].name == m] for m in mats}
for m, group in groups.items():
    if not group:
        continue
    bpy.ops.object.select_all(action='DESELECT')
    for o in group:
        o.select_set(True)
    bpy.context.view_layer.objects.active = group[0]
    bpy.ops.object.join()
    group[0].name = m
bpy.ops.export_scene.gltf(filepath=args[0], export_format='GLB', export_materials='EXPORT', export_normals=True, export_texcoords=False,
                          export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=False)

if len(args) > 1:  # quick look from two sides
    import os
    scene.render.engine = 'BLENDER_WORKBENCH'
    sh = scene.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'MATERIAL'
    sh.show_cavity = True
    scene.render.resolution_x, scene.render.resolution_y = 900, 700
    cam = bpy.data.cameras.new('c')
    cam.lens = 60
    co = bpy.data.objects.new('c', cam)
    scene.collection.objects.link(co)
    scene.camera = co
    for i, p in enumerate([(3.2, 1.9, 4.2), (3.4, 1.8, -4.0), (5.4, 1.3, 0.1), (0.3, 1.4, 5.4)]):
        co.location = B(*p)
        co.rotation_euler = (Vector(B(0, 0.95, 0)) - co.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = args[1].replace('.png', f'{i}.png')
        bpy.ops.render.render(write_still=True)
