"""Scenes for the loading-screen posters. Run through `npm run posters`.

blender -b --factory-startup -P posters.py -- <scene> <work folder> [width]

Each scene is rendered as a background (bg) and a cut-out foreground (fg), each with a second "lines"
image whose colours change at every edge; scripts/build-posters.ts turns those into inked artwork.
Everything is modelled here or taken from the game's own models.
"""
import bpy, sys, math, random, json, os
from mathutils import Vector, Matrix, noise

name, work = sys.argv[sys.argv.index('--') + 1:][:2]
W = int((sys.argv[sys.argv.index('--') + 1:] + ['1920'])[2])
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
R = random.Random(4)
FG = bpy.data.collections.new('fg')
BG = bpy.data.collections.new('bg')
sc.collection.children.link(FG)
sc.collection.children.link(BG)
layer = BG
_m = {}


def srgb(h):
    return tuple((lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4)(((h >> s) & 255) / 255) for s in (16, 8, 0))


def mat(h, rough=0.6, glow=0.0, metal=0.0):
    k = (h, rough, glow, metal)
    if k not in _m:
        m = bpy.data.materials.new(f'm{len(_m)}')
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        c = (*srgb(h), 1)
        b.inputs['Base Color'].default_value = c
        b.inputs['Roughness'].default_value = rough
        b.inputs['Metallic'].default_value = metal
        if glow:
            b.inputs['Emission Color'].default_value = c
            b.inputs['Emission Strength'].default_value = glow
        _m[k] = m
    return _m[k]


def stripes(h1, h2, size):
    """level bands of two colours"""
    m = bpy.data.materials.new('stripes')
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    geo, sep, mul, fr, gt, mix = (nt.nodes.new(t) for t in ('ShaderNodeNewGeometry', 'ShaderNodeSeparateXYZ', 'ShaderNodeMath', 'ShaderNodeMath', 'ShaderNodeMath', 'ShaderNodeMix'))
    mul.operation, fr.operation, gt.operation = 'MULTIPLY', 'FRACT', 'GREATER_THAN'
    mul.inputs[1].default_value = 1 / size
    gt.inputs[1].default_value = 0.5
    mix.data_type = 'RGBA'
    ca = [s for s in mix.inputs if s.type == 'RGBA']
    ca[0].default_value, ca[1].default_value = (*srgb(h1), 1), (*srgb(h2), 1)
    L = nt.links.new
    L(geo.outputs['Position'], sep.inputs[0]); L(sep.outputs['Z'], mul.inputs[0]); L(mul.outputs[0], fr.inputs[0]); L(fr.outputs[0], gt.inputs[0])
    L(gt.outputs[0], next(s for s in mix.inputs if s.name == 'Factor' and s.type == 'VALUE'))
    L(next(s for s in mix.outputs if s.type == 'RGBA'), b.inputs['Base Color'])
    return m


def put(me, m, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=0):
    ob = bpy.data.objects.new(me.name, me)
    if m:
        me.materials.append(m)
    ob.location, ob.rotation_euler, ob.scale = loc, rot, scale
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(smooth))
    layer.objects.link(ob)
    return ob


def raw(vs, fs, m, smooth=0, **k):
    me = bpy.data.meshes.new('g')
    me.from_pydata(vs, [], fs)
    me.update()
    return put(me, m, smooth=smooth, **k)


def box(w, d, h, x, y, z, m, bevel=0.0, rz=0.0):
    """z is the bottom"""
    vs = [(sx * w / 2, sy * d / 2, sz * h) for sz in (0, 1) for sy in (-1, 1) for sx in (-1, 1)]
    ob = raw(vs, [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)], m, loc=(x, y, z), rot=(0, 0, rz))
    if bevel:
        b = ob.modifiers.new('b', 'BEVEL')
        b.width, b.segments = bevel, 3
    return ob


def lathe(prof, m, loc=(0, 0, 0), seg=28, rot=(0, 0, 0), smooth=40, scale=(1, 1, 1)):
    vs = [(r * math.cos(k / seg * math.tau), r * math.sin(k / seg * math.tau), z) for r, z in prof for k in range(seg)]
    fs = [(i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k) for i in range(len(prof) - 1) for k in range(seg)]
    fs += [tuple(range(seg))[::-1], tuple((len(prof) - 1) * seg + k for k in range(seg))]
    return raw(vs, fs, m, smooth=smooth, loc=loc, rot=rot, scale=scale)


def prism(pts, depth, m, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0):
    """an (x, z) outline given depth along y"""
    n = len(pts)
    vs = [(x, y, z) for y in (-depth / 2, depth / 2) for x, z in pts]
    fs = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [((i + 1) % n, i, n + i, n + (i + 1) % n) for i in range(n)]
    ob = raw(vs, fs, m, loc=loc, rot=rot)
    if bevel:
        b = ob.modifiers.new('b', 'BEVEL')
        b.width, b.segments = bevel, 3
    return ob


def ball(r, loc, m, scale=(1, 1, 1), seg=20):
    return lathe([(max(1e-3, r * math.sin(i / 12 * math.pi)), -r * math.cos(i / 12 * math.pi)) for i in range(13)], m, loc=loc, seg=seg, smooth=80, scale=scale)


def arch(w, h, m, x, y, z, rz=0, d=0.1, pointed=True):
    pts = [(-w / 2, 0), (w / 2, 0), (w / 2, h - w * 0.6)]
    for i in range(1, 8):
        a = i / 8 * math.pi
        pts.append((w / 2 * math.cos(a), h - w * 0.6 + w * 0.6 * math.sin(a) ** (1.0 if pointed else 0.8)))
    pts.append((-w / 2, h - w * 0.6))
    return prism(pts, d, m, loc=(x, y, z), rot=(0, 0, rz))


def shape(file, loc, rz=0, scale=1, rough=0.45):
    j = json.load(open(os.path.join(work, file)))
    v, f, c = j['v'], j['f'], j['c']
    vs = [(v[i], -v[i + 2], v[i + 1]) for i in range(0, len(v), 3)]
    me = bpy.data.meshes.new(file)
    me.from_pydata(vs, [], [tuple(f[i:i + 3]) for i in range(0, len(f), 3)])
    ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    for i in range(len(vs)):
        ca.data[i].color = (*c[i * 3:i * 3 + 3], 1)
    m = bpy.data.materials.new('vc')
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = rough
    a = m.node_tree.nodes.new('ShaderNodeVertexColor')
    a.layer_name = 'Color'
    m.node_tree.links.new(a.outputs['Color'], b.inputs['Base Color'])
    return put(me, m, loc=loc, rot=(0, 0, rz), scale=(scale,) * 3, smooth=40)


def model(file, loc, rz, paint=None):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=file)
    root = bpy.data.objects.new('root', None)
    layer.objects.link(root)
    new = [o for o in bpy.data.objects if o not in before and o is not root]
    for o in new:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        layer.objects.link(o)
        if o.parent is None:
            o.parent = root
        if o.type == 'MESH' and paint is not None and o.data.materials and o.data.materials[0].name.startswith('paint'):
            o.data.materials[0] = mat(paint, 0.25)
    root.location, root.rotation_euler = loc, (0, 0, rz)
    return root, new


def tuk(loc, rz, paint):
    return model('public/models/tuktuk.glb', loc, rz, paint)


def palm(x, y, h=9.0, rz=0.0):
    """a palm from the game's tree model, cut out with its leaf texture"""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath='public/models/trees.glb')
    new = [o for o in bpy.data.objects if o not in before]
    m = bpy.data.materials.get('leafy')
    if not m:
        m = bpy.data.materials.new('leafy')
        m.use_nodes = True
        nt = m.node_tree
        b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(os.path.abspath('public/models/foliage.webp'))
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    for o in new:
        if o.name.startswith('palmNear'):
            for c in list(o.users_collection):
                c.objects.unlink(o)
            layer.objects.link(o)
            o.data.materials.clear()
            o.data.materials.append(m)
            o.location, o.rotation_mode, o.rotation_euler, o.scale = (x, y, 0), 'XYZ', (0, 0, rz), (h / 9,) * 3
        else:
            bpy.data.objects.remove(o, do_unlink=True)


# ------------------------------------------------------------------ people
def cut(ob, keep):
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f)], context='FACES')
    bm.to_mesh(ob.data)
    bm.free()


def person(loc, rz, shirt, lower, shoes, clip='Idle_Loop', frame=10, hands=None, sarong=None, cap=None, skin=(0.86, 0.66, 0.55)):
    """The game's rigged figure in painted-on clothes. hands: {'l' or 'r': point relative to the figure}"""
    root, new = model('public/models/player.glb', (0, 0, 0), 0)
    arm = next(o for o in new if o.type == 'ARMATURE')
    arm.animation_data_create()
    for t in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(t)
    act = bpy.data.actions[clip]
    arm.animation_data.action = act
    if act.slots:
        arm.animation_data.action_slot = act.slots[0]
    sc.frame_set(frame)
    for o in new:
        if o.name.startswith('Icosphere'):
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        if o.type != 'MESH':
            continue
        if 'Hair' in o.name or 'Eyebrow' in o.name:
            o.data.materials.clear()
            o.data.materials.append(mat(0x15100d, 0.5))
        if o.name.startswith('SuperHero'):
            import re
            gn = {g.index: g.name for g in o.vertex_groups}
            def kind(n):
                if re.match(r'spine|clavicle|upperarm', n): return 1
                if re.match(r'pelvis|thigh|calf', n): return 2
                if re.match(r'foot|ball', n): return 3
                return 0
            sk = o.data.materials[0]
            b = next(n for n in sk.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            for s in ('Roughness', 'Metallic'):
                for l in list(b.inputs[s].links):
                    sk.node_tree.links.remove(l)
            b.inputs['Roughness'].default_value, b.inputs['Metallic'].default_value = 0.6, 0
            src = b.inputs['Base Color'].links[0].from_socket
            mx = sk.node_tree.nodes.new('ShaderNodeMix')
            mx.data_type, mx.blend_type = 'RGBA', 'MULTIPLY'
            next(s for s in mx.inputs if s.name == 'Factor' and s.type == 'VALUE').default_value = 1
            cs = [s for s in mx.inputs if s.type == 'RGBA']
            sk.node_tree.links.new(src, cs[0])
            cs[1].default_value = (*skin, 1)
            sk.node_tree.links.new(next(s for s in mx.outputs if s.type == 'RGBA'), b.inputs['Base Color'])
            for h in (shirt, lower, shoes):
                o.data.materials.append(mat(h, 0.8))
            for p in o.data.polygons:
                w = [0, 0, 0, 0]
                for vi in p.vertices:
                    for g in o.data.vertices[vi].groups:
                        w[kind(gn[g.group])] += g.weight
                p.material_index = w.index(max(w))
            low = lambda v: (o.matrix_world @ v).z
            sh = o.copy()
            sh.data = o.data.copy()
            layer.objects.link(sh)
            cut(sh, lambda f: f.material_index == 1 or (f.material_index == 2 and low(f.calc_center_median()) > 0.86))
            for f in sh.data.polygons:
                f.material_index = 1
            sm = sh.modifiers.new('s', 'SMOOTH')
            sm.factor, sm.iterations = 0.6, 14
            ds = sh.modifiers.new('d', 'DISPLACE')
            ds.strength, ds.mid_level = 0.03, 0
            so = sh.modifiers.new('t', 'SOLIDIFY')
            so.thickness = 0.008
            if sarong:
                cut(o, lambda f: f.material_index != 2)
    if hands:
        for side, p in hands.items():
            e = bpy.data.objects.new('ik', None)
            e.location = p
            layer.objects.link(e)
            e.parent = root
            c = arm.pose.bones[f'hand_{side}'].constraints.new('IK')
            c.target, c.chain_count = e, 3
    bpy.context.view_layer.update()
    hair = next(o for o in new if o.name.startswith('Hair')).evaluated_get(bpy.context.evaluated_depsgraph_get())
    hp = [hair.matrix_world @ v.co for v in hair.data.vertices]
    head = Vector([(min(v[k] for v in hp) + max(v[k] for v in hp)) / 2 for k in range(3)])
    head.z = max(v.z for v in hp)
    if sarong:
        n = 40
        vs, fs = [], []
        for j in range(9):
            t = j / 8
            for i in range(n):
                a = i / n * math.tau
                fold = 1 + 0.05 * t * math.sin(a * 9 + 1) + 0.03 * t * math.sin(a * 5)
                vs.append(((0.205 + 0.095 * t) * fold * math.cos(a), (0.155 + 0.09 * t) * fold * math.sin(a), 1.04 - 0.88 * t))
        for j in range(8):
            for i in range(n):
                fs.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
        s = raw(vs, fs, mat(sarong, 0.85), smooth=60)
        s.parent = root
        for z in (0.24, 0.31):
            band = lathe([(0.302, z), (0.302, z + 0.03)], mat(0xe8c25a), smooth=0, scale=(1, 0.83, 1))
            band.parent = root
    if cap:
        c = ball(0.118, (head.x, head.y, head.z - 0.075), mat(cap, 0.7), (1, 1.1, 0.85))
        c.parent = root
        pk = lathe([(0.1, 0), (0.1, 0.012)], mat(cap, 0.7), loc=(head.x, head.y - 0.12, head.z - 0.075), rot=(0.18, 0, 0), scale=(0.95, 1.05, 1))
        pk.parent = root
    root.location, root.rotation_euler = loc, (0, 0, rz)
    return root


# ------------------------------------------------------------------ light, camera, output
def sky(top, mid, low):
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
    tc, sp, rp = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ'), nt.nodes.new('ShaderNodeValToRGB')
    e = rp.color_ramp.elements
    e[0].position, e[0].color = 0.0, (*srgb(low), 1)
    e[1].position, e[1].color = 0.55, (*srgb(top), 1)
    k = e.new(0.2)
    k.color = (*srgb(mid), 1)
    nt.links.new(tc.outputs['Generated'], sp.inputs[0])
    nt.links.new(sp.outputs['Z'], rp.inputs[0])
    nt.links.new(rp.outputs[0], bg.inputs['Color'])
    sc.world = w


def sun(direction, strength, colour, soft=2):
    l = bpy.data.lights.new('sun', 'SUN')
    l.energy, l.color, l.angle = strength, srgb(colour), math.radians(soft)
    o = bpy.data.objects.new('sun', l)
    o.rotation_euler = (-Vector(direction)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(o)


def camera(pos, look, lens):
    c = bpy.data.cameras.new('c')
    c.lens, c.clip_end = lens, 3000
    o = bpy.data.objects.new('c', c)
    o.location = pos
    o.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(o)
    sc.camera = o


def block(x, y, w, d, h, wall, floors, bays, win=0x2c3a48, lit=0.0, style='flat'):
    """a street building facing -y"""
    box(w, d, h, x, y, 0, mat(wall, 0.85))
    box(w + 0.5, d + 0.5, 0.45, x, y, h, mat(wall, 0.85))
    fh = h / floors
    for f in range(floors):
        if style == 'colonial':
            box(w + 0.3, d + 0.3, 0.16, x, y, f * fh + fh - 0.1, mat(0xefe6d2))
        for b in range(bays):
            bx = x - w / 2 + (b + 0.5) * w / bays
            m = mat(0xffc56b, 0.5, 1.6) if R.random() < lit else mat(win, 0.2)
            ww, wh = w / bays * 0.5, fh * 0.55
            if style == 'colonial':
                arch(ww * 1.25, wh * 1.3, mat(0xefe6d2), bx, y - d / 2 - 0.04, f * fh + fh * 0.12, d=0.16)
                arch(ww, wh * 1.15, m, bx, y - d / 2 - 0.1, f * fh + fh * 0.16, d=0.16)
            else:
                box(ww + 0.25, 0.14, wh + 0.25, bx, y - d / 2 - 0.03, f * fh + fh * 0.24, mat(0xf0ead8))
                box(ww, 0.2, wh, bx, y - d / 2 - 0.05, f * fh + fh * 0.27, m)


# ------------------------------------------------------------------ the posters
def lotus():
    global layer
    sky(0x2a2a6e, 0xe0567a, 0xffb347)
    sun((-0.75, -0.6, 0.35), 4.2, 0xffb27a)
    sun((0.8, -0.4, 0.5), 0.9, 0x7a86ff, 20)
    camera((0, -20, 1.6), (0.6, 0, 5.2), 24)
    layer = BG
    raw([(-900, 40, -0.4), (900, 40, -0.4), (900, 900, -0.4), (-900, 900, -0.4)], [(0, 1, 2, 3)], mat(0x31508a, 0.12))  # Beira Lake
    raw([(-900, -30, -0.02), (900, -30, -0.02), (900, 34, -0.02), (-900, 34, -0.02)], [(0, 1, 2, 3)], mat(0x4a4350, 0.8))
    box(300, 1, 0.9, 0, 34, 0, mat(0xd9b79a))
    for i in range(-24, 25):
        box(0.35, 0.35, 1.5, i * 5, 33.6, 0, mat(0xefd6b8))
    shape('lotustower.json', (95, 560, 0))
    for i in range(26):
        x = -480 + i * 38 + R.uniform(-9, 9)
        if 40 < x < 150:
            continue
        h = R.uniform(38, 150) if abs(x - 95) > 120 else R.uniform(25, 50)
        y = 650 + R.uniform(-30, 60)
        w = R.uniform(22, 36)
        box(w, 24, h, x, y, 0, mat(R.choice((0x5a4a86, 0x6d4f8c, 0x4c4a8a, 0x86558e)), 0.7))
        for f in range(int(h // 9)):
            for b in range(4):
                if R.random() < 0.4:
                    box(3.4, 0.6, 3.6, x - w / 2 + (b + 0.5) * w / 4, y - 12.3, 4 + f * 9, mat(0xffd27a, 0.5, 2.0))
    layer = FG
    tuk((-3.7, -13.2, 0), math.radians(28), 0xc8201c)
    person((-0.95, -15.7, 0), math.radians(12), 0xf4efe4, 0x8a5a3c, 0x3a2418, sarong=0x1f5f8f, frame=20)


def kiribath():
    global layer
    sky(0x7a3b1e, 0xd98a3d, 0xf3c27a)
    sun((-0.5, -0.45, 0.9), 3.6, 0xffe0b0, 6)
    sun((0.9, 0.5, 0.5), 1.2, 0xffa860, 25)
    camera((0, -4.2, 2.3), (0.0, 0.2, 0.28), 50)
    layer = BG
    # table with a woven cloth, clay pots, and a brass oil lamp behind
    raw([(-6, -4, 0), (6, -4, 0), (6, 3, 0), (-6, 3, 0)], [(0, 1, 2, 3)], mat(0x8c2f22, 0.8))
    for i in range(-14, 15):
        box(0.05, 7, 0.004, i * 0.42, -0.5, 0.0, mat(0xe7b13c, 0.8))
    for i in range(-8, 8):
        box(12, 0.05, 0.005, 0, i * 0.42, 0.0, mat(0xd8642c, 0.8))
    brass = mat(0xd9a233, 0.25, 0, 0.6)
    lathe([(0.32, 0), (0.34, 0.05), (0.2, 0.12), (0.07, 0.2), (0.06, 0.55), (0.11, 0.62), (0.05, 0.7), (0.05, 1.0), (0.12, 1.06), (0.36, 1.1), (0.38, 1.17), (0.1, 1.15), (0.05, 1.3), (0.09, 1.4), (0.02, 1.55)], brass, loc=(-1.35, 1.5, 0), scale=(0.62, 0.62, 0.62))
    for k in range(5):
        a = k / 5 * math.tau + 0.3
        ball(0.045, (-1.35 + 0.22 * math.cos(a), 1.5 + 0.22 * math.sin(a), 0.78), mat(0xffa51f, 0.5, 1.1), (1, 1, 2.0))
    clay = mat(0xa8512c, 0.8)
    for x, y, s in ((1.45, 1.5, 1.0), (2.25, 1.2, 0.72)):
        lathe([(0.2, 0), (0.42, 0.14), (0.5, 0.36), (0.38, 0.58), (0.28, 0.64), (0.36, 0.74), (0.3, 0.74)], clay, loc=(x, y, 0), scale=(s, s, s))
    ball(0.33, (2.5, 0.35, 0.3), mat(0x7a4a26, 0.95), (1, 1, 0.95))  # coconut
    layer = FG
    # banana leaf on a clay-red plate
    lathe([(0.9, 0.01), (1.16, 0.05), (1.2, 0.09), (1.12, 0.07), (0.85, 0.045)], mat(0xf0e4cc, 0.3), seg=64)
    n = 24
    vs, fs = [], []
    for i in range(n + 1):
        t = i / n
        w = 0.62 * math.sin(math.pi * (0.06 + 0.88 * t)) ** 0.5
        for a in (-1, -0.5, 0, 0.5, 1):
            vs.append((-1.45 + 2.9 * t, a * w + 0.05, 0.1 + 0.035 * abs(a) + 0.012 * math.sin(i * 1.9 + a)))
    for i in range(n):
        for k in range(4):
            fs.append((i * 5 + k, i * 5 + k + 5, i * 5 + k + 6, i * 5 + k + 1))
    raw(vs, fs, mat(0x2f8f3a, 0.35), smooth=60)
    box(2.9, 0.03, 0.012, 0, 0.05, 0.115, mat(0xa9d06a))
    rice = mat(0xfff6e2, 0.55)
    grain = mat(0xffffff, 0.5)
    def piece(x, y, z, r):
        o = prism([(-0.3, 0), (0, -0.19), (0.3, 0), (0, 0.19)], 0.17, rice, loc=(x, y, z + 0.085), rot=(math.pi / 2, 0, r), bevel=0.03)
        for _ in range(46):  # grains on top
            u, v = R.uniform(-1, 1), R.uniform(-1, 1)
            if abs(u) + abs(v) > 0.86:
                continue
            c, s = math.cos(r), math.sin(r)
            px, py = u * 0.3, v * 0.19
            ball(0.017, (x + px * c - py * s, y + px * s + py * c, z + 0.172), grain, (1.9, 0.9, 0.7), 7)
        return o
    for i in range(-3, 3):
        for j in range(-1, 3):
            x, y = i * 0.62 + j * 0.31, j * 0.2 + 0.02
            if -1.0 < x < 0.5:
                piece(x - 0.05, y, 0.13, 0)
    piece(-0.12, 0.1, 0.305, 0.25)
    piece(-0.52, 0.16, 0.305, -0.2)
    # lunu miris: a coconut-shell bowl of red chilli and onion
    lathe([(0.1, 0), (0.24, 0.07), (0.29, 0.19), (0.26, 0.19), (0.2, 0.12)], mat(0x4a2a18, 0.6), loc=(0.86, -0.12, 0.13), seg=36)
    ball(0.235, (0.86, -0.12, 0.27), mat(0xc4230f, 0.45), (1, 1, 0.42))
    for _ in range(60):
        a, q = R.uniform(0, math.tau), 0.2 * R.random() ** 0.5
        ball(0.022, (0.86 + q * math.cos(a), -0.12 + q * math.sin(a), 0.36 - q * 0.28), mat(R.choice((0xe8401c, 0xf0c8c8, 0x8c1408, 0xf08a5a)), 0.4), (1.5, 0.8, 0.6), 7)
    # ambul bananas
    for k in range(4):
        pts = [(1.0 + 0.5 * math.cos(math.radians(200 + t * 13)), 0.72 + k * 0.105, 0.42 + 0.4 * math.sin(math.radians(200 + t * 13))) for t in range(11)]
        cu = bpy.data.curves.new('b', 'CURVE')
        cu.dimensions, cu.bevel_depth, cu.bevel_resolution = '3D', 0.075, 4
        s = cu.splines.new('POLY')
        s.points.add(10)
        for i, p in enumerate(pts):
            s.points[i].co = (*p, 1)
            s.points[i].radius = math.sin(math.pi * (0.1 + 0.8 * i / 10)) ** 0.5
        cu.use_fill_caps = True
        cu.materials.append(mat(0xf2bf27, 0.45))
        layer.objects.link(bpy.data.objects.new('b', cu))


def metro():
    global layer
    sky(0x1f7fc4, 0x7cc7e8, 0xfff0cf)
    sun((0.6, -0.65, 0.7), 4.4, 0xfff0d2)
    sun((-0.7, -0.3, 0.6), 0.8, 0x9fc4ff, 25)
    camera((-7.4, -17.5, 1.4), (0.9, 0, 5.2), 24)
    layer = BG
    raw([(-90, -40, 0), (90, -40, 0), (90, 90, 0), (-90, 90, 0)], [(0, 1, 2, 3)], mat(0x4b4d55, 0.8))
    box(150, 4, 0.18, 0, 13.5, 0, mat(0xb9ac98))
    for i in range(-10, 10):
        box(2.4, 0.16, 0.01, i * 5, -2.6, 0, mat(0xf4f1e6))
    # Chatham Street: the lighthouse clock tower between colonial fronts
    block(-17, 21, 15, 9, 13, 0xe7a24a, 3, 6, style='colonial')
    block(-1.5, 23, 13, 9, 15.5, 0xf0e2c4, 3, 5, style='colonial')
    block(24, 22, 17, 9, 12, 0xc4503a, 3, 6, style='colonial')
    block(41, 24, 15, 9, 17, 0x5a9a94, 4, 5, style='colonial')
    block(-34, 23, 16, 9, 16, 0x8a6aa8, 4, 5, style='colonial')
    tx, ty = 10.7, 25
    stone = mat(0xf2ead8, 0.8)
    for w, h, z in ((5.6, 6, 0), (4.6, 11, 6), (5.3, 0.6, 17), (4.2, 5, 17.6), (5.2, 0.6, 22.6)):
        box(w, w, h, tx, ty, z, stone)
    arch(1.8, 3.6, mat(0x4a3a30), tx, ty - 2.8, 0, d=0.2)
    for z in (8, 12):
        arch(1.0, 2.4, mat(0x33506a), tx, ty - 2.32, z, d=0.2)
    for dx, dy, rz in ((0, -2.14, 0), (-2.14, 0, math.pi / 2)):
        rot = (math.pi / 2, 0, rz)
        lathe([(1.7, -0.1), (1.7, 0.1)], mat(0x2b2b33), loc=(tx + dx, ty + dy, 20.1), rot=rot)
        lathe([(1.5, 0), (1.5, 0.16)], mat(0xfffaf0), loc=(tx + dx, ty + dy, 20.1), rot=rot)
    box(0.16, 0.1, 1.1, tx, ty - 2.36, 20.1, mat(0x1c1c22))
    box(0.8, 0.1, 0.16, tx + 0.36, ty - 2.36, 20.05, mat(0x1c1c22))
    lathe([(1.5, 23.2), (1.5, 25.4), (1.9, 25.5), (1.2, 26.6), (0.2, 27.2), (0.08, 28.8)], mat(0x4f7f78, 0.4), loc=(tx, ty, 0))
    layer = FG
    shape('metrobus.json', (0.2, -7.6, 0), math.radians(-62), 1, 0.3)


def pettah():
    global layer
    sky(0x2c6fb5, 0x9fd0e6, 0xffe3b0)
    sun((-0.55, -0.7, 0.75), 4.4, 0xfff0d0)
    sun((0.8, -0.3, 0.5), 0.8, 0xffb080, 25)
    camera((0, -36, 1.4), (1.2, 0, 7.6), 24)
    layer = BG
    raw([(-120, -60, 0), (120, -60, 0), (120, 90, 0), (-120, 90, 0)], [(0, 1, 2, 3)], mat(0x5b5450, 0.85))
    # Jami Ul-Alfar: candy stripes, scalloped arches, pomegranate domes
    red, white = 0xb8231f, 0xf7efe4
    st = stripes(red, white, 0.72)
    y = 17
    box(26, 8, 11.5, 3.5, y, 0, st)
    box(26.6, 8.6, 0.5, 3.5, y, 11.5, mat(white))
    for i in range(27):
        lathe([(0.24, 0), (0.3, 0.35), (0.05, 0.9)], mat(red if i % 2 else white), loc=(-9 + i * 0.97, y - 4.1, 12), seg=8)
    dome = lambda x, yy, z, s: (lathe([(0.75, 0), (0.7, 0.4), (1.25, 1.0), (1.42, 1.8), (1.1, 2.6), (0.42, 3.2), (0.3, 3.5), (0.5, 3.95)], mat(red, 0.45), loc=(x, yy, z), scale=(s, s, s)),
                                lathe([(0.05, 3.9), (0.05, 5.0)], mat(0xe0b040, 0.3), loc=(x, yy, z), scale=(s, s, s), seg=8))
    for x, h, r in ((-9.5, 17.5, 1.35), (-3.4, 15, 1.05), (10.6, 15, 1.05), (16.5, 17.5, 1.35)):
        lathe([(r, 0), (r, h), (r * 1.35, h + 0.2), (r * 1.35, h + 0.7), (r * 0.8, h + 0.8), (r * 0.8, h + 2.2)], st, loc=(x, y - 4.2, 0))
        for k in range(6):
            a = -math.pi / 2 + (k - 2.5) * 0.5
        dome(x, y - 4.2, h + 2.2, r * 0.86)
    box(6.4, 5, 7.5, 3.6, y - 2.2, 11.5, st)
    box(7.2, 5.8, 0.5, 3.6, y - 2.2, 19, mat(white))
    dome(3.6, y - 2.2, 19.5, 2.0)
    lathe([(1.5, -0.1), (1.5, 0.1)], mat(0x2b2b33), loc=(3.6, y - 4.75, 15.6), rot=(math.pi / 2, 0, 0))
    lathe([(1.3, 0), (1.3, 0.16)], mat(0xfffaf0), loc=(3.6, y - 4.75, 15.6), rot=(math.pi / 2, 0, 0))
    box(0.14, 0.1, 0.95, 3.6, y - 4.95, 15.6, mat(0x1c1c22))
    box(0.7, 0.1, 0.14, 3.92, y - 4.95, 15.55, mat(0x1c1c22))
    for f, (z, h, w) in enumerate(((0, 4.2, 2.0), (4.9, 2.7, 1.5), (8.2, 2.5, 1.5))):
        for i in range(8):
            x = -6.9 + i * 2.95
            arch(w + 0.5, h + 0.35, mat(white), x, y - 4.02, z, d=0.2)
            arch(w, h, mat(0x3a2a34 if f == 0 else 0x2f5a78, 0.3), x, y - 4.1, z, d=0.24)
    block(-18, 20, 12, 8, 13, 0xe9b44c, 4, 4)
    block(24.5, 20, 14, 8, 14.5, 0x6fae9a, 4, 5)
    block(-31, 21, 13, 8, 15, 0xd8776a, 4, 5)
    block(39, 21, 14, 8, 11, 0xd9a8c0, 3, 5)
    # market stalls under bright umbrellas
    for x, c in ((-9.5, 0xe2532b), (-4.2, 0x2f8fc0), (9.2, 0xf0b52a), (14.6, 0x3f9f58), (-15, 0xf0b52a)):
        lathe([(1.9, 2.3), (1.0, 2.85), (0.05, 3.1)], mat(c, 0.7), loc=(x, 7.5, 0), seg=8, smooth=0)
        lathe([(0.05, 0), (0.05, 3)], mat(0x6b5a48), loc=(x, 7.5, 0), seg=6)
        box(2.6, 1.3, 0.8, x, 7.5, 0, mat(0x9a6a3c))
        for k in range(16):
            ball(0.17, (x - 1.1 + (k % 8) * 0.31, 7.1 + (k // 8) * 0.4, 0.92), mat(R.choice((0xf07a1c, 0xd8301c, 0xf2c52a, 0x6fae3a))), seg=10)
    layer = FG
    tuk((3.9, -29.4, 0), math.radians(-32), 0x1f7a3a)
    person((-1.9, -31.2, 0), math.radians(20), 0xd9822b, 0x33302e, 0x2a1c14, frame=40)


def galleface():
    global layer
    sky(0x1d5fa8, 0xf0a060, 0xffe08a)
    sun((-0.85, -0.4, 0.42), 4.6, 0xffc887)
    sun((0.7, -0.5, 0.6), 0.9, 0x8fa8ff, 25)
    camera((0, -15, 1.0), (0, 0, 3.2), 30)
    layer = BG
    raw([(-200, -30, 0), (200, -30, 0), (200, 60, 0), (-200, 60, 0)], [(0, 1, 2, 3)], mat(0x5f9440, 0.9))
    raw([(-400, 60, -0.3), (400, 60, -0.3), (400, 900, -0.3), (-400, 900, -0.3)], [(0, 1, 2, 3)], mat(0x2f7fa0, 0.15))
    # Old Parliament: a long Ionic front with a portico
    s1, s2 = mat(0xd8c3a0, 0.85), mat(0xefdfc0, 0.85)
    X, Y = 6, 40
    box(58, 14, 2, X, Y, 0, s1)
    box(54, 11, 11, X, Y, 2, s1)
    box(56, 13, 1.6, X, Y, 13, s2)
    box(50, 9, 2.4, X, Y, 14.6, s1)
    for k in range(5):
        box(24 - k * 0.8, 1.2, 0.4, X, Y - 10.6 + k * 0.8, k * 0.4, s2)
    box(20, 6, 2, X, Y - 6.5, 0, s1)
    for i in range(17):
        x = X - 25.5 + i * 3.19
        if abs(x - X) < 9.6:
            continue
        lathe([(0.62, 2), (0.55, 3), (0.5, 12), (0.8, 12.6), (0.8, 13)], s2, loc=(x, Y - 6.2, 0), seg=14)
    for i in range(6):
        lathe([(0.85, 2), (0.72, 3), (0.62, 12.2), (1.05, 12.8), (1.05, 13.2)], s2, loc=(X - 8 + i * 3.2, Y - 9, 0), seg=16)
    for f in (3, 8.4):
        for i in range(16):
            box(1.3, 0.2, 3, X - 23.9 + i * 3.19, Y - 5.6, f, mat(0x5a4a44, 0.4))
    box(20, 5, 1.6, X, Y - 7.4, 13.2, s2)
    prism([(-10.6, 0), (10.6, 0), (0, 4.4)], 5.2, s2, loc=(X, Y - 7.4, 14.8))
    prism([(-8.4, 0.6), (8.4, 0.6), (0, 3.9)], 0.3, s1, loc=(X, Y - 10.05, 14.8))
    lathe([(0.08, 17), (0.06, 27)], mat(0xe8e0d0), loc=(X, Y, 0), seg=6)
    for x0, w, z0, h, c, d in ((0, 5.2, 0, 2.7, 0xf2b52a, 0), (0.18, 0.62, 0.2, 2.3, 0x1f6b4a, 0.03), (0.86, 0.62, 0.2, 2.3, 0xd86a1c, 0.03), (1.7, 3.3, 0.2, 2.3, 0x8c1c33, 0.03), (2.6, 1.5, 0.75, 1.1, 0xf2b52a, 0.06)):
        box(w, 0.05, h, X + 0.1 + x0 + w / 2, Y - d, 24 + z0, mat(c))
    for x, yy, h in ((-22, 22, 11), (-15.5, 30, 10), (27, 18, 12), (20, 32, 9), (-30, 34, 10)):
        palm(x, yy, h, x)
    # kites over the Green
    for x, z, c, a in ((-9.5, 11.0, 0xe23a2a, 0.3), (-5.4, 13.6, 0xf6c22c, -0.4), (13.5, 13.2, 0x2f7fd0, 0.2)):
        o = prism([(0, -1.1), (0.75, 0.2), (0, 0.9), (-0.75, 0.2)], 0.05, mat(c, 0.7, 0.2), loc=(x, 14, z), rot=(0, a, 0))
    layer = FG
    # street cricket
    person((-2.4, -8.9, 0), math.radians(38), 0x173f8f, 0x173f8f, 0xf2f2f2, cap=0x173f8f, frame=0, clip='Jump_Land',
           hands={'r': (0.05, -0.42, 1.0), 'l': (0.12, -0.42, 0.88)})
    bat = box(0.115, 0.05, 0.6, 0, 0, 0.3, mat(0xe9c88a, 0.5), 0.015)
    grip = lathe([(0.02, 0), (0.02, 0.34)], mat(0xc22a22), seg=10)
    piv = bpy.data.objects.new('bat', None)
    layer.objects.link(piv)
    bat.parent = grip.parent = piv
    a = math.radians(38)
    p = Vector((0.09, -0.47, 0.84))
    piv.location = (-2.4 + p.x * math.cos(a) - p.y * math.sin(a), -8.9 + p.x * math.sin(a) + p.y * math.cos(a), p.z)
    piv.rotation_euler = (math.radians(-28), math.radians(38), a)
    ball(0.05, (0.9, -9.6, 1.45), mat(0xc9e02c, 0.8))
    for i in range(3):
        lathe([(0.02, 0), (0.02, 0.72)], mat(0xf0d9a0), loc=(-3.75 + i * 0.12, -8.1, 0), seg=8)


{'lotus': lotus, 'kiribath': kiribath, 'metro': metro, 'pettah': pettah, 'galleface': galleface}[name]()

sc.render.engine = 'CYCLES'
sc.render.resolution_x, sc.render.resolution_y = W, W * 9 // 16
sc.view_settings.view_transform = 'Standard'
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGBA'
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 3
sc.render.threads_mode = 'FIXED'
sc.render.threads = max(2, (os.cpu_count() or 4) // 2 - 1)  # two scenes render at once
lines = bpy.data.materials.new('lines')
lines.use_nodes = True
nt = lines.node_tree
nt.nodes.clear()
geo, inf, sc1, ad, wn, em, out = (nt.nodes.new(t) for t in ('ShaderNodeNewGeometry', 'ShaderNodeObjectInfo', 'ShaderNodeVectorMath', 'ShaderNodeVectorMath', 'ShaderNodeTexWhiteNoise', 'ShaderNodeEmission', 'ShaderNodeOutputMaterial'))
sc1.operation, ad.operation = 'MULTIPLY_ADD', 'MULTIPLY_ADD'
sc1.inputs[1].default_value = sc1.inputs[2].default_value = (0.3, 0.3, 0.3)
wn.noise_dimensions = '1D'
ad.inputs[1].default_value = (0.4, 0.4, 0.4)
nt.links.new(geo.outputs['True Normal'], sc1.inputs[0])
nt.links.new(inf.outputs['Random'], wn.inputs['W'])
nt.links.new(wn.outputs['Color'], ad.inputs[0])
nt.links.new(sc1.outputs[0], ad.inputs[2])
nt.links.new(ad.outputs[0], em.inputs['Color'])
nt.links.new(em.outputs[0], out.inputs['Surface'])
vl = bpy.context.view_layer
lc = {c.name: c for c in vl.layer_collection.children}
for part in ('bg', 'fg'):
    lc['bg'].exclude, lc['fg'].exclude = part != 'bg', part != 'fg'
    sc.render.film_transparent = part == 'fg'
    vl.material_override = None
    sc.cycles.samples = 20
    sc.render.filepath = os.path.join(work, f'{name}-{part}.png')
    bpy.ops.render.render(write_still=True)
    sc.render.film_transparent = True
    vl.material_override = lines
    sc.cycles.samples = 4
    sc.cycles.use_denoising = False
    sc.render.filepath = os.path.join(work, f'{name}-{part}-lines.png')
    bpy.ops.render.render(write_still=True)
    sc.cycles.use_denoising = True
