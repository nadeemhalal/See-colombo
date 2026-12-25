"""Models the street trees: a spreading shade tree and a coconut palm, each in a detailed and a
distant version, plus the leaf/bark texture they share. Run through `npm run scenery`.

blender -b --factory-startup -P trees.py -- atlas <atlas.png>
blender -b --factory-startup -P trees.py -- meshes <trees.glb>

Everything is original geometry made here; no outside assets are used.
"""
import bpy, sys, math, random
import numpy as np
from mathutils import Vector, Matrix, Euler, noise

job, out = sys.argv[sys.argv.index('--') + 1:][:2]
R = random.Random(11)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- texture atlas
# UV layout (origin bottom left): two leaf clusters on top, a palm frond below, bark at the bottom.
CLUSTERS = [(0.0, 0.5, 0.5, 1.0), (0.5, 0.5, 1.0, 1.0)]
FROND = (0.0, 0.25, 1.0, 0.5)
BARK = (0.01, 0.01, 0.49, 0.24)
PALM_BARK = (0.51, 0.01, 0.99, 0.24)


class Geo:
    def __init__(self):
        self.v, self.f, self.c, self.uv, self.n = [], [], [], [], []

    def add(self, verts, faces, colors, uvs=None, normals=None):
        b = len(self.v)
        self.v += [tuple(p) for p in verts]
        self.c += [tuple(c) for c in colors]
        self.uv += [tuple(u) for u in (uvs or [(0, 0)] * len(verts))]
        self.n += [tuple(n) for n in (normals or [(0, 0, 1)] * len(verts))]
        self.f += [tuple(b + i for i in f) for f in faces]

    def obj(self, name, mat, custom_normals=False):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        for i, c in enumerate(self.c):
            ca.data[i].color = (*c[:3], 1)
        uvl = me.uv_layers.new(name='UVMap')
        for l in me.loops:
            uvl.data[l.index].uv = self.uv[l.vertex_index]
        for p in me.polygons:
            p.use_smooth = True
        if custom_normals:
            me.normals_split_custom_set_from_vertices(self.n)
        me.materials.append(mat)
        ob = bpy.data.objects.new(name, me)
        scene.collection.objects.link(ob)
        return ob


def leaf_mat():
    m = bpy.data.materials.new('leaf')
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = 0.7
    at = nt.nodes.new('ShaderNodeVertexColor')
    at.layer_name = 'Color'
    nt.links.new(at.outputs['Color'], bsdf.inputs['Base Color'])
    return m


def leaf(g, base, direction, up, length, width, col):
    """one leaf: a pointed oval folded a little along its rib"""
    d = Vector(direction).normalized()
    s = d.cross(Vector(up)).normalized()
    u = s.cross(d).normalized()
    rib, left, right = [], [], []
    prof = [0.0, 0.62, 1.0, 0.86, 0.45, 0.0]
    n = len(prof)
    vs, cs = [], []
    for i, w in enumerate(prof):
        t = i / (n - 1)
        p = Vector(base) + d * length * t - u * length * 0.18 * t * t
        k = 0.85 + 0.3 * t
        for off, lift, shade in ((-w, 0.16, 0.94), (0, 0, 1.22), (w, 0.16, 1.06)):
            vs.append(p + s * off * width / 2 + u * abs(off) * lift * width)
            cs.append([min(1, c * k * shade) for c in col])
    fs = []
    for i in range(n - 1):
        a = i * 3
        fs += [(a, a + 1, a + 4, a + 3), (a + 1, a + 2, a + 5, a + 4)]
    g.add(vs, fs, cs)


def rod(g, a, b, r, col):
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    s = d.cross(Vector((0, 0, 1))).normalized() * r
    g.add([a - s, a + s, b + s * 0.6, b - s * 0.6], [(0, 1, 2, 3)], [col] * 4)


def build_atlas():
    mat = leaf_mat()
    g = Geo()
    # the camera looks straight down on a 4 x 4 square: 1 unit = a quarter of the texture
    for ci, (cx, cy) in enumerate(((1, 3), (3, 3))):
        c = Vector((cx, cy, 0))
        twigs = []
        for i in range(11):
            a = i / 11 * math.tau + R.uniform(-0.2, 0.2)
            L = R.uniform(0.55, 0.8)
            tip = c + Vector((math.cos(a) * L, math.sin(a) * L, R.uniform(-0.15, 0.1)))
            rod(g, c, tip, 0.014, (0.16, 0.1, 0.05))
            twigs.append((c, tip, a))
        n = 290 if ci == 0 else 230
        for i in range(n):
            a0, tip, a = twigs[i % len(twigs)]
            t = R.uniform(0.15, 1.0)
            p = a0.lerp(tip, t) + Vector((0, 0, R.uniform(-0.12, 0.14)))
            da = a + R.choice((-1, 1)) * R.uniform(0.25, 1.15)
            hue = R.random()
            col = (0.115 + 0.13 * hue, 0.25 + 0.14 * hue, 0.045 + 0.03 * hue)
            if R.random() < 0.02:
                col = (0.42, 0.33, 0.08)  # the odd yellowing leaf
            L = R.uniform(0.2, 0.31)
            # keep every leaf inside its own cell
            e = p + Vector((math.cos(da), math.sin(da), 0)) * L
            if max(abs(e.x - cx), abs(e.y - cy)) > 0.96:
                da = math.atan2(cy - p.y, cx - p.x)
            leaf(g, p, (math.cos(da), math.sin(da), R.uniform(-0.3, 0.25)), (R.uniform(-0.5, 0.5), R.uniform(-0.5, 0.5), 1), L, L * R.uniform(0.4, 0.52), col)
    # palm frond along x, stalk at the left
    y0 = 1.5
    rod(g, (0.0, y0, 0.05), (3.9, y0, 0.05), 0.03, (0.42, 0.4, 0.13))
    N = 84
    for i in range(N):
        t = i / (N - 1)
        x = 0.42 + t * 3.36
        L = 0.62 * (math.sin(math.pi * (0.16 + 0.8 * t)) ** 0.6)
        for side in (-1, 1):
            ang = side * (math.radians(62 - 30 * t) + R.uniform(-0.07, 0.07))
            k = R.uniform(0.75, 1.15)
            col = (0.17 * k + 0.05 * t, 0.29 * k, 0.05)
            LL = min(L * R.uniform(0.88, 1.05), 0.47 / max(0.2, abs(math.sin(ang))))
            leaf(g, (x, y0, R.uniform(-0.03, 0.03)), (math.cos(ang), math.sin(ang), -0.12), (0, side * 0.5, 1), LL, 0.048, col)
    g.obj('leaves', mat)

    # bark: painted per vertex from noise on a dense grid
    def bark(x0, x1, y0, y1, fn):
        nx, ny = 440, 220
        b = Geo()
        vs, cs, fs = [], [], []
        for j in range(ny + 1):
            for i in range(nx + 1):
                u, v = i / nx, j / ny
                vs.append((x0 + (x1 - x0) * u, y0 + (y1 - y0) * v, -0.3))
                cs.append(fn(u, v))
        for j in range(ny):
            for i in range(nx):
                a = j * (nx + 1) + i
                fs.append((a, a + 1, a + nx + 2, a + nx + 1))
        b.add(vs, fs, cs)
        b.obj('bark', mat)

    def wrap(v):  # noise coordinates that join up around the trunk
        return math.cos(v * math.tau), math.sin(v * math.tau)

    def broad(u, v):
        a, b = wrap(v)
        n = noise.fractal(Vector((u * 5, a * 3.2, b * 3.2)), 1.0, 2.0, 5)
        crack = abs(noise.noise(Vector((u * 7, a * 5, b * 5))))
        k = 0.62 + 0.4 * n
        k *= 0.45 + 0.55 * min(1, crack * 6)
        return (0.36 * k, 0.285 * k, 0.215 * k)

    def palm(u, v):
        a, b = wrap(v)
        n = noise.fractal(Vector((u * 9, a * 2.5, b * 2.5)), 1.0, 2.0, 4)
        ring = (u * 20 + 0.18 * noise.noise(Vector((u * 6, a, b)))) % 1.0
        k = 0.8 + 0.3 * n
        k *= 0.5 + 0.5 * min(1, ring * 7) if ring < 0.5 else 1 - 0.25 * (ring - 0.5)
        return (0.45 * k, 0.385 * k, 0.31 * k)

    bark(0, 2, 0, 1, broad)
    bark(2, 4, 0, 1, palm)

    cam = bpy.data.cameras.new('cam')
    cam.type = 'ORTHO'
    cam.ortho_scale = 4
    co = bpy.data.objects.new('cam', cam)
    co.location = (2, 2, 6)
    scene.collection.objects.link(co)
    scene.camera = co
    # soft light from everywhere, so the texture holds colour and only a hint of shading
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (1, 1, 1, 1)
    bg.inputs['Strength'].default_value = 1.15
    scene.world = w
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 1024
    scene.view_settings.view_transform = 'Standard'
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    for ob in list(scene.objects):
        bpy.data.objects.remove(ob, do_unlink=True)


# ---------------------------------------------------------------- meshes
def lerp2(rect, u, v):
    return rect[0] + (rect[2] - rect[0]) * u, rect[1] + (rect[3] - rect[1]) * v


def tube(g, pts, radii, sides, rect, shade=lambda p: 1.0):
    """a tapered tube through pts; bark runs along the tube"""
    vs, cs, us, ns, fs = [], [], [], [], []
    m = len(pts)
    for i, p in enumerate(pts):
        p = Vector(p)
        d = (Vector(pts[min(i + 1, m - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
        s = d.cross(Vector((0.31, 0.95, 0.05))).normalized()
        t = d.cross(s)
        for k in range(sides + 1):
            a = k / sides * math.tau
            n = s * math.cos(a) + t * math.sin(a)
            vs.append(p + n * radii[i])
            ns.append(n)
            us.append(lerp2(rect, i / (m - 1), k / sides))
            q = shade(p)
            cs.append((q, q, q))
    for i in range(m - 1):
        for k in range(sides):
            a = i * (sides + 1) + k
            fs.append((a, a + 1, a + sides + 2, a + sides + 1))
    g.add(vs, fs, cs, us, ns)


# the shade tree's crown: overlapping leafy masses (x, y, z, radius), wide and flat like a rain tree
BLOBS = [(0, 0, 6.5, 2.1), (2.2, 0.5, 5.7, 1.75), (-2.1, 0.9, 5.8, 1.7), (0.5, 2.3, 5.5, 1.7),
         (-0.5, -2.3, 5.75, 1.75), (1.9, -1.9, 5.2, 1.45), (-2.0, -1.5, 5.0, 1.45), (-1.4, 2.4, 5.0, 1.35), (2.4, 2.1, 5.0, 1.25)]


def broad_tree(name, mat, cards, size, detail):
    g = Geo()
    rr = random.Random(5)
    bark_shade = lambda p: 0.95 if p.z < 3 else max(0.5, 0.95 - (p.z - 3) * 0.2)
    if detail:
        tube(g, [(0, 0, -0.05), (0.02, 0, 0.25), (0.05, 0.02, 0.9), (0.0, 0.06, 1.8), (-0.05, 0.02, 2.8), (0, 0, 3.6)],
             [0.52, 0.36, 0.28, 0.25, 0.24, 0.17], 10, BARK, bark_shade)
        for i, (x, y, z, r) in enumerate(BLOBS):
            s = Vector((-0.03, 0.02, 2.5 + 0.13 * i % 0.8))
            e = Vector((x, y, z))
            mid = s.lerp(e, 0.5) + Vector((x * 0.12, y * 0.12, -0.25))
            tube(g, [s, s.lerp(mid, 0.55), mid, mid.lerp(e, 0.6), e], [0.15, 0.12, 0.09, 0.06, 0.02], 6, BARK, bark_shade)
            for k in range(3):
                a = rr.uniform(0, math.tau)
                f = mid.lerp(e, 0.3 + 0.2 * k)
                tip = f + Vector((math.cos(a), math.sin(a), 0.45)) * r * 0.75
                tube(g, [f, f.lerp(tip, 0.5) + Vector((0, 0, 0.08)), tip], [0.045, 0.03, 0.01], 4, BARK, bark_shade)
    else:
        tube(g, [(0, 0, 0), (0.05, 0.02, 1.0), (0, 0, 5.2)], [0.4, 0.27, 0.12], 6, BARK, bark_shade)
    weights = [b[3] ** 2 for b in BLOBS]
    centre = Vector((0, 0, 4.4))
    made = 0
    while made < cards:
        x, y, z, r = rr.choices(BLOBS, weights)[0]
        d = Vector((rr.gauss(0, 1), rr.gauss(0, 1), rr.gauss(0, 1))).normalized()
        if d.z < -0.35:
            d.z *= -0.6
            d.normalize()
        p = Vector((x, y, z)) + Vector((d.x, d.y, d.z * 0.72)) * r * rr.uniform(0.78, 1.0)
        # nothing buried deep inside a neighbouring mass
        if any((p - Vector(b[:3])).length < b[3] * 0.62 for b in BLOBS):
            continue
        made += 1
        # cards face mostly outwards, tilted at random
        f = (d + Vector((rr.gauss(0, 0.45), rr.gauss(0, 0.45), rr.gauss(0, 0.45)))).normalized()
        s = f.cross(Vector((rr.uniform(-1, 1), rr.uniform(-1, 1), rr.uniform(-1, 1)))).normalized()
        t = f.cross(s)
        h = size * rr.uniform(0.8, 1.15) / 2
        rect = CLUSTERS[rr.random() < 0.4]
        vs, us, cs, ns = [], [], [], []
        # darker low down and towards the trunk, where the sky cannot reach
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            q = p + s * a * h + t * b * h - f * 0.12 * size
            vs.append(q)
            us.append(lerp2(rect, (a + 1) / 2, (b + 1) / 2))
            rad = min(1.0, math.hypot(q.x, q.y) / 4.0)
            hi = min(1.0, max(0.0, (q.z - 3.6) / 3.6))
            ao = 0.42 + 0.33 * hi + 0.25 * rad
            tone = 1 + 0.12 * math.sin(made * 1.7)
            cs.append((ao * tone, ao * tone, ao * tone))
            # normals fan out from the middle of the crown, so it lights like one soft volume
            ns.append(((q - centre).normalized() * 0.75 + d * 0.45).normalized())
        g.add(vs, [(0, 1, 2, 3)], cs, us, ns)
    return g.obj(name, mat, True)


def palm_tree(name, mat, fronds, segs, detail):
    g = Geo()
    rr = random.Random(3)
    H = 9.0
    lean = lambda z: 0.6 * (z / H) ** 2
    n = 12 if detail else 4
    pts, rad = [], []
    for i in range(n + 1):
        z = H * i / n
        pts.append((lean(z), 0, z - (0.05 if i == 0 else 0)))
        rad.append(0.135 + 0.05 * (1 - z / H) + (0.12 * math.exp(-z * 2.2)))
    tube(g, pts, rad, 9 if detail else 5, PALM_BARK, lambda p: 0.6 if p.z > H - 0.5 else 1.0)
    top = Vector((0.6, 0, H))
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(fronds):
        t = (i + 0.5) / fronds
        az = i * golden + rr.uniform(-0.12, 0.12)
        el = math.radians(72 - 100 * t + rr.uniform(-6, 6))  # young fronds stand up, old ones hang
        L = 3.9 * (0.72 + 0.28 * math.sin(math.pi * min(1, t + 0.25))) * rr.uniform(0.93, 1.06)
        W = 0.62 * rr.uniform(0.9, 1.1)
        droop = 1.05 + 0.5 * t
        roll = rr.uniform(-0.35, 0.35)
        h = Vector((math.cos(az), math.sin(az), 0))
        side0 = Vector((-math.sin(az), math.cos(az), 0))
        p = top + h * 0.08
        vs, us, cs, ns = [], [], [], []
        tone = (0.82 + 0.3 * (1 - t)) if t < 0.88 else 0.75
        tint = (1.0, 1.0, 1.0) if t < 0.88 else (1.5, 1.0, 0.8)  # oldest fronds turn brown
        for k in range(segs + 1):
            u = k / segs
            e = el - droop * u ** 1.4
            d = h * math.cos(e) + Vector((0, 0, math.sin(e)))
            if k:
                p = p + d * (L / segs)
            up = side0.cross(d) * -1
            if up.z < 0 and e > -1.5:
                up = -up
            s = (side0 * math.cos(roll * u) + up * math.sin(roll * u)).normalized()
            for a in ((-1, 0, 1) if detail else (-1, 1)):
                q = p + s * a * W - up * abs(a) * W * (0.42 if detail else 0)
                vs.append(q)
                us.append(lerp2(FROND, 0.002 + 0.996 * u, 0.5 + a * 0.49))
                ao = tone * (0.5 + 0.5 * min(1, u * 2.5))
                cs.append(tuple(ao * x for x in tint))
                ns.append((up * 0.8 + Vector((0, 0, 0.5)) + s * a * 0.35 + d * 0.2).normalized())
        w = 3 if detail else 2
        fs = []
        for k in range(segs):
            for j in range(w - 1):
                a = k * w + j
                fs.append((a, a + 1, a + w + 1, a + w))
        g.add(vs, fs, cs, us, ns)
    if detail:
        for i in range(9):  # coconuts under the crown
            a = i * 2.2
            c = top + Vector((math.cos(a) * 0.25, math.sin(a) * 0.25, -0.22 - 0.1 * (i % 3)))
            vs, fs, ns = [], [], []
            for lat in range(5):
                th = math.pi * lat / 4
                for lon in range(6):
                    ph = math.tau * lon / 6
                    n_ = Vector((math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph), math.cos(th)))
                    vs.append(c + Vector((n_.x * 0.115, n_.y * 0.115, n_.z * 0.145)))
                    ns.append(n_)
            for lat in range(4):
                for lon in range(6):
                    A, B = lat * 6 + lon, lat * 6 + (lon + 1) % 6
                    fs.append((A, A + 6, B + 6, B))
            col = (0.75, 1.0, 0.45) if i % 3 else (1.0, 0.75, 0.4)
            g.add(vs, fs, [col] * len(vs), [lerp2(PALM_BARK, 0.04, 0.5)] * len(vs), ns)
    return g.obj(name, mat, True)


if job == 'atlas':
    build_atlas()
    sys.exit(0)
mat = bpy.data.materials.new('foliage')
mat.use_nodes = True
broad_tree('broadNear', mat, 420, 1.45, True)
broad_tree('broadFar', mat, 78, 2.7, False)
palm_tree('palmNear', mat, 24, 7, True)
palm_tree('palmFar', mat, 13, 3, False)
for ob in scene.objects:
    print('TRIS', ob.name, sum(len(p.vertices) - 2 for p in ob.data.polygons))
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_materials='NONE', export_normals=True,
                          export_texcoords=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=False)
