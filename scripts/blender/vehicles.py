"""Models the cars, van, buses and two-wheelers of Colombo's traffic. Run through `npm run scenery -- vehicles`.

blender -b --factory-startup -P vehicles.py -- <vehicle> full|traffic <out.glb> [preview.png]

"full" is the one the player drives; "traffic" has the same shape with far fewer triangles (and a rider
on the two-wheelers). The shapes are generic, not copies of any one make, and carry no badges.
Sizes must match VEHICLE_TYPES in src/traffic/models.ts, seats match HANDLING in src/player/vehicle.ts.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import *

args = sys.argv[sys.argv.index('--') + 1:]
WHAT = args.pop(0)
FULL = args.pop(0) == 'full'
setup(FULL, ('fine', 'wiper', 'aerial', 'nut', 'rubber', 'spoke'))
both = (1, -1)


def st(z, w, yb, yr, yc, xr, wi=None, **k):
    return dict(z=z, w=w, wi=w - 0.07 if wi is None else wi, xr=xr, yb=yb, yr=yr, yc=yc, **k)


def flare(wheels, r, out=0.014, wide=0.09):
    """the body swells a little round the wheel arches"""
    def f(x, y, z):
        for wz, wy in wheels:
            d = math.hypot(z - wz, y - wy)
            if abs(x) > 0.5 and d < r + wide * 2:
                k = max(0, 1 - max(0, d - r) / wide)
                x += math.copysign(out * k * k * (3 - 2 * k), x)
        return x, y, z
    return f


def circle(cz, cy, r, n=28):
    return [(cz + r * math.cos(i / n * math.tau), cy + r * math.sin(i / n * math.tau)) for i in range(n)]


def arches(b, wheels, r, half, deep=0.3):
    n = 28 if FULL else 16
    s = []
    for z, y in wheels:
        # open at the bottom: the cut runs on down past the sill
        a = [(z + r * math.cos(q), y + r * math.sin(q)) for q in [i / n * math.pi for i in range(n + 1)]] + [(z - r, -0.2), (z + r, -0.2)]
        for k in both:
            s.append(prism(a, 'x', k * (half - deep), k * (half + 0.3)))
    b.cut(s, 'dark')


def wheel(x, z, r, w, sides, kind='alloy', rim=0.66, spokes=5):
    """tyre with tread shoulders, a dished rim and spokes or a pressed steel disc"""
    h = w / 2
    q = r * rim
    lathe('tyre', [(q, -h * 0.9), (r * 0.97, -h), (r * 0.97, h), (q, h * 0.9)] if not FULL else [(q, -h * 0.9), (r * 0.9, -h), (r * 0.975, -h * 0.8), (r, -h * 0.4), (r, h * 0.4), (r * 0.975, h * 0.8), (r * 0.9, h), (q, h * 0.9)],
          'tyre', (x, r, z), 'x', 28 if r > 0.4 else 24, cap=False)
    if FULL:
        for g in (-0.4, 0, 0.4):
            lathe('fine', [(r + 0.0012, g * h - 0.004), (r + 0.0012, g * h + 0.004)], 'black', (x, r, z), 'x', 24, cap=False)
    for s in sides:
        if kind == 'alloy':
            lathe('barrel', [(q * 1.02, h * 0.86), (q * 0.96, h * 0.95), (q * 0.9, h * 0.8), (q * 0.88, h * 0.1), (0, h * 0.1)], 'rim' if FULL else 'dark', (x, r, z), 'x', 24, s, cap=False)
            lathe('back', [(q * 0.86, h * 0.14), (0.0, h * 0.14)], 'dark', (x, r, z), 'x', 16, s)
            lathe('hub', [(q * 0.27, h * 0.3), (q * 0.25, h * 0.78), (q * 0.12, h * 0.84), (0.0, h * 0.84)], 'rim', (x, r, z), 'x', 12, s)
            n = spokes
            for i in range(n):
                a = i / n * math.tau + 0.3
                for t in ((-0.1, 0.1) if FULL else (0,)):
                    c, d = math.cos(a + t), math.sin(a + t)
                    t0, t1 = (0.055, 0.075) if FULL else (0.11, 0.13)
                    vs = []
                    for rr, hw, xx in ((q * 0.2, q * t0, h * 0.78), (q * 0.94, q * t1, h * 0.88)):
                        for ox in (0, -h * 0.28):
                            for o in (-1, 1):
                                vs.append((x + s * (xx + ox), r + d * rr + c * hw * o, z + c * rr - d * hw * o))
                    mesh('arm', vs, [(0, 1, 5, 4), (2, 3, 7, 6), (0, 4, 6, 2), (1, 3, 7, 5), (0, 2, 3, 1), (4, 5, 7, 6)], 'rim', bevel=0.004)
            if not FULL:
                lathe('lip', [(q * 1.02, h * 0.9), (q * 0.88, h * 0.9)], 'rim', (x, r, z), 'x', 24, s, cap=False)
        else:
            dish = 0.5 if kind == 'steel' else -0.3
            lathe('disc', [(q * 1.02, h * 0.88), (q * 0.95, h * 0.95), (q * 0.88, h * 0.7), (q * 0.74, h * (0.1 + dish * 0.8)), (q * 0.42, h * (0.2 + dish)), (q * 0.36, h * (0.5 + dish)), (q * 0.2, h * (0.56 + dish)), (0, h * (0.56 + dish))],
                  'rim', (x, r, z), 'x', 24, s, cap=False)
            n = 8
            for i in range(n):
                a = i / n * math.tau
                if FULL:
                    lathe('nut', [(q * 0.045, 0), (q * 0.045, h * 0.12), (0, h * 0.13)], 'chrome', (x + s * h * (0.21 + dish), r + math.sin(a) * q * 0.52, z + math.cos(a) * q * 0.52), 'x', 6, s)
                    lathe('fine', [(q * 0.075, 0.004), (0, 0.004)], 'black', (x + s * h * (0.12 + dish * 0.86), r + math.sin(a + 0.39) * q * 0.68, z + math.cos(a + 0.39) * q * 0.68), 'x', 8, s)


def plate(z, y, w=0.46, h=0.12, rx=0.0):
    box('plate', w, h, 0.012, 0, y, z, 'plate', 0, rx=rx)
    if FULL:  # unreadable marks: a dark band where the number goes
        f = 1 if z > 0 else -1
        for i in range(7):
            if i != 2:
                box('fine', w * 0.075, h * 0.55, 0.002, (i - 3) * w * 0.12, y, z + f * 0.007, 'black', 0, rx=rx)


def mirror(x, y, z, w=0.2, h=0.13, mat='paint'):
    for s in both:
        tube('stem', [(s * (x - 0.1), y - 0.06, z), (s * (x + 0.02), y - 0.03, z)], 0.022, 'dark', 5)
        box('mirror', w, h, 0.09, s * (x + w * 0.45), y, z, mat, 0.034, bseg=3)
        box('fine', w * 0.84, h * 0.76, 0.006, s * (x + w * 0.45), y, z - 0.046, 'chrome', 0)


def handle(b, z, y):
    for s in both:
        p, n = b.hit('x', z, y, s)
        box('handle', 0.022, 0.026, 0.15, p.x + s * 0.016, y, z, 'paint' if FULL else 'dark', 0.008)


def round_lamp(b, x, y, r, mat, side=1, lift=0.0):
    p, n = b.hit('z', x, y, side)
    lathe('lamp', [(r, -0.03), (r, 0.004), (r * 0.7, 0.014), (0, 0.02)], mat, (x, y, p.z + side * lift), 'z', 14, side)


def wipers(b, spots, long, zlo, rise):
    for x, d in spots:
        pts = []
        for i in range(5):
            t = i / 4
            p, n = b.hit('y', x + d * long * t, zlo - rise * t)
            pts.append(tuple(p + n * 0.012))
        tube('wiper', pts, 0.007, 'black', 4)


# ---------------------------------------------------------------- cars
def cars(kind):
    """saloon, small tall hatchback and SUV: the same way of building, different outlines"""
    if kind == 'car':
        r, wz, W = 0.315, (1.33, -1.31), 0.88
        top = [st(-2.1, .77, .965, .985, 1.0, .62), st(-1.82, .835, .985, 1.005, 1.03, .68), st(-1.5, .865, .975, 1.02, 1.06, .7),
               st(-1.08, .878, .965, 1.225, 1.285, .625, .80), st(-0.62, .88, .955, 1.375, 1.435, .575, .805), st(-0.1, .88, .945, 1.41, 1.47, .575, .805),
               st(0.36, .88, .935, 1.375, 1.435, .575, .805), st(0.8, .878, .925, 1.165, 1.225, .64, .80), st(1.2, .87, .905, .95, 1.0, .70),
               st(1.65, .85, .845, .885, .925, .68), st(1.98, .80, .755, .79, .825, .62)]
        levels = [(.22, .004), (.5, .006), (.78, -.004), (1, -.035)]
        front, rear = [2.1, 2.19, 2.2, 2.22, 2.17], [-2.14, -2.15, -2.13, -2.19, -2.14]
        sill, bf, br, base = .2, .34, .2, .945
        windows = [[(-1.33, 1.0), (-1.2, 1.08), (-0.78, 1.345), (-0.31, 1.375), (-0.27, 0.99)], [(-0.21, .985), (-0.24, 1.378), (0.22, 1.365), (0.44, 1.27), (0.86, .965)]]
        screen = ([(-.66, 1.0), (.66, 1.0), (.565, 1.375), (-.565, 1.375)], .3, 1.5)
        rearw = ([(-.62, 1.07), (.62, 1.07), (.545, 1.37), (-.545, 1.37)], -1.7, -.5)
        doors = [[(-0.24, .97), (-0.24, .32)], [(0.93, .92), (0.95, .7), (0.89, .32), (-0.93, .32), (-0.98, .55), (-1.2, .83), (-1.26, .965)]]
        head = [(.45, .735), (.46, .63), (.72, .655), (.9, .72), (.9, .785), (.7, .765)]
        tail = [(.42, .9), (.44, .76), (.9, .74), (.9, .93), (.66, .93)]
        lampx, taily = (.55, .69), (.62, .86)
    elif kind == 'hatch':
        r, wz, W = 0.275, (1.2, -1.2), 0.74
        top = [st(-1.76, .66, 1.0, 1.10, 1.13, .60, .635), st(-1.70, .70, 1.0, 1.42, 1.46, .575, .665), st(-1.55, .715, .99, 1.575, 1.625, .56, .675), st(-1.0, .735, .98, 1.615, 1.66, .565, .69),
               st(-0.3, .74, .97, 1.615, 1.665, .565, .69), st(0.3, .74, .96, 1.575, 1.625, .56, .69), st(0.72, .738, .95, 1.31, 1.355, .60, .685),
               st(1.1, .73, .935, 1.0, 1.05, .62), st(1.42, .71, .88, .925, .965, .59), st(1.62, .68, .80, .845, .88, .54)]
        levels = [(.2, .004), (.48, .008), (.78, 0), (1, -.03)]
        front, rear = [1.71, 1.80, 1.82, 1.84, 1.79], [-1.80, -1.83, -1.82, -1.86, -1.81]
        sill, bf, br, base = .2, .24, .12, .97
        windows = [[(-1.54, 1.08), (-1.5, 1.5), (-1.05, 1.52), (-1.05, 1.02)], [(-.98, 1.02), (-.98, 1.545), (-.33, 1.555), (-.31, 1.01)], [(-.25, 1.005), (-.27, 1.555), (.2, 1.54), (.42, 1.44), (.84, .985)]]
        screen = ([(-.57, 1.045), (.57, 1.045), (.525, 1.545), (-.525, 1.545)], .15, 1.4)
        rearw = ([(-.54, 1.12), (.54, 1.12), (.5, 1.5), (-.5, 1.5)], -2.1, -1.4)
        doors = [[(-0.28, .99), (-0.28, .3)], [(.88, .95), (.9, .72), (.82, .3), (-.82, .3), (-.88, .55), (-1.01, .8), (-1.02, 1.0)]]
        head = [(.38, .80), (.37, .66), (.56, .65), (.76, .70), (.76, .87), (.6, .85)]
        tail = [(.5, 1.0), (.5, .74), (.9, .72), (.9, 1.02)]
        lampx, taily = (.47, .74), (.58, .9)
    else:
        r, wz, W = 0.385, (1.44, -1.42), 0.94
        top = [st(-2.33, .85, 1.12, 1.22, 1.26, .77, .81), st(-2.25, .895, 1.12, 1.58, 1.62, .715, .85), st(-2.08, .915, 1.12, 1.77, 1.82, .69, .86), st(-1.2, .938, 1.115, 1.82, 1.87, .69, .875),
               st(-0.3, .94, 1.11, 1.82, 1.875, .69, .875), st(0.4, .94, 1.10, 1.775, 1.825, .68, .875), st(0.78, .94, 1.095, 1.48, 1.53, .74, .87),
               st(1.12, .935, 1.085, 1.16, 1.20, .78), st(1.7, .92, 1.045, 1.10, 1.135, .77), st(2.12, .88, .985, 1.04, 1.07, .72)]
        levels = [(.18, .004), (.45, .012), (.74, .006), (1, -.02)]
        front, rear = [2.28, 2.35, 2.37, 2.44, 2.38], [-2.35, -2.36, -2.36, -2.44, -2.38]
        sill, bf, br, base = .37, .26, .13, 1.11
        windows = [[(-2.05, 1.2), (-1.98, 1.68), (-1.42, 1.72), (-1.36, 1.16)], [(-1.28, 1.155), (-1.33, 1.725), (-.4, 1.745), (-.38, 1.15)], [(-.31, 1.15), (-.33, 1.745), (.3, 1.73), (.5, 1.63), (.88, 1.135)]]
        screen = ([(-.73, 1.2), (.73, 1.2), (.65, 1.745), (-.65, 1.745)], .2, 1.4)
        rearw = ([(-.68, 1.24), (.68, 1.24), (.61, 1.69), (-.61, 1.69)], -2.6, -1.9)
        doors = [[(-0.355, 1.13), (-0.355, .47)], [(.93, 1.09), (.96, .85), (.9, .47), (-.88, .47), (-.95, .72), (-1.24, .98), (-1.32, 1.13)]]
        head = [(.52, 1.0), (.52, .83), (.78, .82), (1.1, .89), (1.1, 1.04)]
        tail = [(.7, 1.12), (.7, .78), (1.1, .78), (1.1, 1.14)]
        lampx, taily = (.63, .92), (.8, .95)
    wheels = [(z, r) for z in wz]
    R = r + 0.045
    b = Body(top, levels, front, rear, sill, bf, br, bulge=flare(wheels, R), crease=[('col', 5, .85), ('col', 3, .25), ('level', 0, .3), ('level', 2, .35)])
    # glass
    b.inlay([prism(fillet(w, .035), 'x', -2, 2) for w in windows], .012, 'glass')
    b.inlay([prism(fillet(p, .06), 'z', lo, hi) for p, lo, hi in (screen, rearw)], .008, 'glass')
    # lamps
    m = lambda p: [(-x, y) for x, y in p]
    # the clusters taper off round the corners
    (hy, ty), rake = (head[2][1], tail[1][1]), .9
    zf = lambda p: front[0] - .3 - bf * .75 - rake * (p[1] - hy)
    zr = lambda p: rear[0] + .17 + br * .9 + .5 * (p[1] - ty)
    b.inlay([prism(fillet(p, .025), 'z', zf, 3) for p in (head, m(head))], .012, 'lamp')
    b.inlay([prism(fillet(p, .02), 'z', -3, zr) for p in (tail, m(tail))], .006, 'tail', 'tail')
    f0, r0 = front[0], rear[0]
    if kind == 'car':
        b.inlay([prism(fillet([(-.4, .725), (.4, .725), (.34, .6), (-.34, .6)], .03), 'z', 1.6, 3)], .03, 'black')
        b.inlay([prism(fillet([(-.5, .4), (.5, .4), (.44, .27), (-.44, .27)], .03), 'z', 1.6, 3)], .03, 'black')
        b.inlay([prism(fillet([(s * .6, .42), (s * .8, .44), (s * .78, .33), (s * .6, .3)], .03), 'z', 1.4, 3) for s in both], .02, 'black')
        for y in (.632, .663, .694):
            b.ribbon('fine', 'z', [(-.33, y), (.33, y)], .012, 'chrome', lift=.016)
        b.ribbon('trim', 'z', [(-.41, .733), (-.2, .738), (.2, .738), (.41, .733)], .018, 'chrome', lift=.004)
        fog, py, pr = (.69, .37), .5, .7
        b.inlay([prism([(-.55, .34), (.55, .34), (.55, .24), (-.55, .24)], 'z', -3, -1.6)], .012, 'dark')
    elif kind == 'hatch':
        b.inlay([prism(fillet([(-.34, .74), (.34, .74), (.34, .66), (-.34, .66)], .02), 'z', 1.4, 3)], .025, 'black')
        b.inlay([prism(fillet([(-.48, .46), (.48, .46), (.42, .28), (-.42, .28)], .04), 'z', 1.4, 3)], .03, 'black')
        b.ribbon('trim', 'z', [(-.36, .70), (.36, .70)], .02, 'chrome', lift=.006)
        for y in (.33, .37, .41):
            b.ribbon('fine', 'z', [(-.4, y), (.4, y)], .01, 'dark', lift=.012)
        fog, py, pr = (.58, .38), .54, .66
        b.inlay([prism([(-.5, .36), (.5, .36), (.5, .25), (-.5, .25)], 'z', -3, -1.4)], .012, 'dark')
    else:
        b.inlay([prism(fillet([(-.46, 1.0), (.46, 1.0), (.4, .77), (-.4, .77)], .03), 'z', 1.8, 3)], .035, 'black')
        b.inlay([prism(fillet([(-.6, .58), (.6, .58), (.52, .44), (-.52, .44)], .03), 'z', 1.8, 3)], .03, 'black')
        b.inlay([prism(fillet([(s * .68, .62), (s * .86, .64), (s * .84, .5), (s * .68, .48)], .03), 'z', 1.6, 3) for s in both], .02, 'black')
        for x in (-.32, -.19, -.065, .065, .19, .32):
            p, n = b.hit('z', x, .89)
            box('slat', .045, .2, .03, x, .885, p.z - .012, 'chrome', .008)
        b.ribbon('trim', 'z', [(-.47, 1.008), (.47, 1.008)], .024, 'chrome', lift=.004)
        fog, py, pr = (.76, .56), .68, .63
        b.inlay([prism([(-.7, .56), (.7, .56), (.7, .42), (-.7, .42)], 'z', -3, -1.8)], .015, 'dark')
    arches(b, wheels, R, W)
    b.lighten(9500 if FULL else {'car': 1900, 'hatch': 1800, 'suv': 2000}[kind])
    b.finish()

    for s in both:
        x, y = lampx
        round_lamp(b, s * x, y, .052, 'head', lift=-.005)
        round_lamp(b, s * (x + .13), y + .012, .04, 'chrome' if FULL else 'head', lift=-.005)
        round_lamp(b, s * fog[0], fog[1], .035, 'lamp', lift=-.012)
        p, n = b.hit('z', s * taily[0], taily[1], -1)
        box('reverse', .1, .035, .012, s * taily[0], taily[1] - .05, p.z - .002, 'lamp', .003)
        # window rubbers, belt trim and sill
        for w in windows:
            b.ribbon('rubber', 'x', fillet(w, .035), .012, 'black', s, .001, closed=True)
        for d in doors:
            b.ribbon('seam', 'x', d, .007, 'black', s, .0012)
        lo = windows[0][0][0], windows[-1][-1][0]
        b.ribbon('belt', 'x', [(lo[0] - .02, base + .035), (lo[1] + .02, base + .01)], .012, 'chrome' if kind != 'hatch' else 'black', s, .004)
    for z in ((.02, -.95) if kind == 'car' else (.0, -.72) if kind == 'hatch' else (-.06, -1.02)):
        handle(b, z - .1, base - .085)
    # bonnet and boot gaps
    zc = {'car': 1.17, 'hatch': 1.1, 'suv': 1.1}[kind]
    ze = {'car': 1.98, 'hatch': 1.6, 'suv': 2.12}[kind]
    xw = W - .1
    for s in both:
        b.ribbon('seam', 'y', [(s * (xw - .02), zc), (s * (xw - .05), (zc + ze) / 2), (s * (xw - .16), ze)], .007, 'black', 1, .0012)
    b.ribbon('fine', 'y', [(-(xw - .16), ze), (0, ze + .07), (xw - .16, ze)], .007, 'black', 1, .0012)
    b.ribbon('cowl', 'y', [(-(xw - .06), zc - .02), (0, zc + .03), (xw - .06, zc - .02)], .05, 'dark', 1, .0015)
    if kind == 'car':
        b.ribbon('seam', 'z', [(-.68, .95), (-.66, .62), (.66, .62), (.68, .95)], .007, 'black', -1)
    else:
        k = .5 if kind == 'hatch' else .68
        t = 1.5 if kind == 'hatch' else 1.7
        lo = .52 if kind == 'hatch' else .66
        b.ribbon('seam', 'z', [(-k - .08, 1.05 if kind == 'hatch' else 1.2), (-k - .06, lo), (k + .06, lo), (k + .08, 1.05 if kind == 'hatch' else 1.2)], .007, 'black', -1)
    for s in both:  # bumper joins
        b.ribbon('fine', 'x', [(wz[0] + R + .03, .55 if kind != 'suv' else .72), (f0 - .12 - bf * .75, .6 if kind != 'suv' else .8)], .006, 'black', s)
        b.ribbon('fine', 'x', [(wz[1] - R - .03, .55 if kind != 'suv' else .72), (r0 + .1 + br * .5, .62 if kind != 'suv' else .74)], .006, 'black', s)
    p, _ = b.hit('z', 0, py)
    plate(p.z + .016, py)
    p, _ = b.hit('z', 0, pr, -1)
    plate(p.z - .016, pr)
    mirror(W - .02, base + .075, {'car': .8, 'hatch': .78, 'suv': .84}[kind], h=.13 if kind != 'suv' else .16)
    wipers(b, [(-.5, .9), (.02, .9)], .5, zc - .05, .1)
    if kind != 'suv':
        p, n = b.hit('y', 0, -.9 if kind == 'car' else -1.35)
        tube('aerial', [tuple(p), (0, p.y + .16, p.z - .1)], .005, 'black', 4)
    else:
        for s in both:
            pts = [tuple(b.hit('y', s * .64, z)[0] + Vector((0, h, 0))) for z, h in ((.2, .0), (.1, .05), (-.8, .055), (-1.8, .05), (-1.92, .0))]
            tube('rail', pts, .017, 'chrome', 6)
            tube('step', [(s * .9, .42, .82), (s * .97, .4, .7), (s * .97, .4, -.72), (s * .9, .42, -.84)], .035, 'dark', 6)
        lathe('spare', [(.2, -.08), (.35, -.09), (.37, -.04), (.37, .05), (.33, .095), (.3, .1), (.1, .115), (0, .115)], 'dark', (0.12, 1.09, b.hit('z', .12, .95, -1)[0].z - .09), 'z', 24, -1)
        lathe('cover', [(.31, .0), (.31, .108), (.1, .124), (0, .124)], 'paint', (0.12, 1.09, b.hit('z', .12, .95, -1)[0].z - .09), 'z', 20, -1)
    tube('pipe', [(-W * .55, sill + .05, r0 + .3), (-W * .55, sill + .04, r0 - .015)], .026, 'chrome', 8)
    for z in wz:
        for s in both:
            wheel(s * (W - .105), z, r, .2 if kind != 'suv' else .25, (s,), spokes=5 if kind != 'suv' else 6)
    box('floor', W * 1.5, .06, (wz[0] - wz[1]) - 2 * R, 0, sill + .02, (wz[0] + wz[1]) / 2, 'dark', 0)
    return kind


# ---------------------------------------------------------------- van
def van():
    r, wz, W = .325, (1.6, -1.5), .88
    top = [st(-2.28, .81, 1.18, 1.55, 1.58, .76, .78), st(-2.22, .84, 1.18, 1.86, 1.9, .71, .82), st(-2.0, .865, 1.18, 1.915, 1.965, .70, .84), st(-1.0, .88, 1.18, 1.93, 1.98, .70, .85), st(0.3, .88, 1.175, 1.93, 1.985, .70, .85),
           st(1.2, .88, 1.17, 1.90, 1.955, .69, .85), st(1.5, .88, 1.16, 1.78, 1.83, .70, .845), st(1.86, .87, 1.135, 1.45, 1.5, .73, .83), st(2.12, .845, 1.09, 1.18, 1.22, .74, .79), st(2.27, .81, 1.02, 1.07, 1.1, .68, .74)]
    levels = [(.2, .003), (.48, .006), (.78, .003), (1, -.02)]
    b = Body(top, levels, [2.33, 2.36, 2.36, 2.39, 2.34], [-2.33, -2.34, -2.34, -2.39, -2.34], .26, .22, .08, power=3,
             bulge=flare([(z, r) for z in wz], r + .05), crease=[('col', 5, .5), ('col', 3, .35), ('level', 0, .3), ('level', 2, .3)])
    windows = [[(-2.12, 1.26), (-2.1, 1.79), (-1.12, 1.81), (-1.12, 1.25)], [(-1.02, 1.25), (-1.02, 1.81), (.1, 1.815), (.1, 1.245)], [(.2, 1.245), (.2, 1.815), (.83, 1.81), (.83, 1.24)],
               [(.92, 1.24), (.92, 1.8), (1.3, 1.77), (1.52, 1.66), (1.93, 1.2)]]
    b.inlay([prism(fillet(w, .045), 'x', -2, 2) for w in windows], .012, 'glass')
    b.inlay([prism(fillet(p, .07), 'z', lo, hi) for p, lo, hi in (([(-.70, 1.22), (.70, 1.22), (.655, 1.86), (-.655, 1.86)], 1.0, 2.4), ([(-.66, 1.24), (.66, 1.24), (.62, 1.8), (-.62, 1.8)], -2.6, -2.0))], .008, 'glass')
    head = [(.46, .95), (.46, .77), (.7, .76), (1.1, .82), (1.1, 1.02), (.72, .98)]
    tail = [(.7, 1.14), (.7, .7), (1.1, .7), (1.1, 1.14)]
    m = lambda p: [(-x, y) for x, y in p]
    b.inlay([prism(fillet(p, .025), 'z', lambda p: 2.0 - .9 * (p[1] - .76), 3) for p in (head, m(head))], .012, 'lamp')
    b.inlay([prism(fillet(p, .02), 'z', -3, lambda p: -2.06 + .12 * (p[1] - .7)) for p in (tail, m(tail))], .008, 'tail', 'tail')
    b.inlay([prism(fillet([(-.42, .93), (.42, .93), (.4, .8), (-.4, .8)], .02), 'z', 1.7, 3)], .025, 'black')
    b.inlay([prism(fillet([(-.62, .5), (.62, .5), (.56, .34), (-.56, .34)], .04), 'z', 1.7, 3)], .03, 'black')
    arches(b, [(z, r) for z in wz], r + .05, W)
    b.lighten(9500 if FULL else 2000)
    b.finish()
    b.ribbon('trim', 'z', [(-.43, .865), (.43, .865)], .03, 'chrome', lift=.004)
    for s in both:
        round_lamp(b, s * .57, .865, .055, 'head', lift=-.005)
        round_lamp(b, s * .71, .875, .045, 'chrome' if FULL else 'head', lift=-.005)
        p, _ = b.hit('z', s * .8, .85, -1)
        box('reverse', .1, .07, .012, s * .79, .84, p.z - .002, 'lamp', .003)
        for w in windows:
            b.ribbon('rubber', 'x', fillet(w, .045), .014, 'black', s, .001, closed=True)
        b.ribbon('seam', 'x', [(.875, 1.86), (.875, .55), (1.12, .42), (1.18, .38)], .008, 'black', s)
        b.ribbon('mould', 'x', [(-2.0, .72), (-1.9, .72)], .03, 'dark', s, .004)
        b.ribbon('mould', 'x', [(-1.08, .72), (1.18, .72)], .03, 'dark', s, .004)
    # sliding door on the kerb side, with its rail
    b.ribbon('seam', 'x', [(.15, 1.87), (.15, .36), (-1.02, .36), (-1.07, .6), (-1.07, 1.87), (.15, 1.87)], .008, 'black', 1)
    b.ribbon('seam', 'x', [(-1.1, 1.12), (-2.15, 1.12)], .022, 'dark', 1, .002)
    b.ribbon('seam', 'z', [(-.72, 1.17), (-.7, .52), (.7, .52), (.72, 1.17)], .008, 'black', -1)
    b.ribbon('fine', 'z', [(-.75, 1.06), (-.3, 1.10), (.3, 1.10), (.75, 1.06)], .007, 'black')
    handle(b, 1.0, 1.08)
    p, _ = b.hit('x', .0, 1.07, 1)
    box('handle', .022, .026, .15, p.x + .016, 1.07, .03, 'dark', .008)
    p, _ = b.hit('z', 0, .6)
    plate(p.z + .008, .6)
    p, _ = b.hit('z', 0, .78, -1)
    plate(p.z - .008, .78)
    mirror(W - .02, 1.36, 1.72, .17, .22, 'dark')
    wipers(b, [(-.55, .95), (.05, .95)], .55, 2.06, .12)
    for z in (-1.4, -.5, .4):  # roof ribs
        b.ribbon('seam', 'y', [(-.58, z), (.58, z)], .03, 'paint', 1, .006)
    for z in wz:
        for s in both:
            wheel(s * (W - .11), z, r, .2, (s,), 'steel')
    box('floor', 1.3, .06, 2.4, 0, .28, .05, 'dark', 0)


# ---------------------------------------------------------------- buses
def big_wheels(front, rear, W, r=.5):
    for s in both:
        wheel(s * (W - .17), front, r, .27, (s,), 'steel', .58)
        wheel(s * (W - .17), rear, r, .27, (s,), 'deep', .58)
        if FULL:
            lathe('tyre', [(r * .6, -.13), (r * .97, -.13), (r, -.06), (r, .06), (r * .97, .13), (r * .6, .13)], 'tyre', (s * (W - .5), r, rear), 'x', 24, cap=False)


def letters(z, y, w, h, lift, seed=3):
    """lit dots on a route board: reads as writing from a distance, says nothing"""
    R = random.Random(seed)
    x = -w / 2
    while x < w / 2 - .06:
        k = R.choice((.045, .06, .075))
        box('led', k, h * R.choice((1, 1, .75)), .006, -(x + k / 2), y, z + lift, 'led', 0)
        x += k + (.02 if R.random() > .18 else .09)


def bus():
    W, wz = 1.25, (3.5, -3.3)
    k = dict(yb=2.84, yr=2.965, xr=.88)
    top = [dict(z=z, w=w, wi=w - .13, yc=yc, **k) for z, w, yc in ((-5.35, 1.21, 3.03), (-5.0, 1.24, 3.07), (-2.5, 1.25, 3.085), (0, 1.25, 3.09), (2.5, 1.25, 3.085), (4.7, 1.24, 3.07), (5.2, 1.21, 3.03))]
    b = Body(top, [(.2, .004), (.5, .006), (.8, .004), (1, -.02)], [5.36, 5.45, 5.52, 5.55, 5.53], [-5.47, -5.5, -5.52, -5.54, -5.52], .55, .26, .13, power=3.4,
             bulge=flare([(z, .5) for z in wz], .58, .02, .08), crease=[('level', 3, .3)])
    rows = lambda zs, y0=1.92, y1=2.68: [[(a, y0), (a, y1), (c, y1), (c, y0)] for a, c in zs]
    kerb = [(-5.12, -4.12), (-4.0, -3.0), (-2.88, -1.88), (-1.76, -.76), (.98, 1.98), (2.1, 3.1), (3.22, 4.04)]
    off = [(-5.12 + i * 1.12, -4.12 + i * 1.12) for i in range(8)]
    doors = [(-.52, .72), (4.22, 5.0)]
    drv = [(3.94, 1.72), (3.94, 2.68), (4.98, 2.68), (5.06, 1.72)]
    sides = {1: rows(kerb), -1: rows(off) + [drv]}
    b.inlay([prism(fillet(w, .05), 'x', s * .6, s * 2) for s in both for w in sides[s]], .022, 'glass')
    b.inlay([prism([(a, .62), (a, 2.7), (c, 2.7), (c, .62)], 'x', .8, 2) for a, c in doors], .06, 'dark')
    b.inlay([prism(fillet([(s * .05, 1.62), (s * .05, 2.5), (s * 1.1, 2.5), (s * 1.13, 1.62)], .06), 'z', 4.6, 6) for s in both], .015, 'glass')
    b.inlay([prism(fillet([(-.95, 1.95), (-.95, 2.62), (.95, 2.62), (.95, 1.95)], .06), 'z', -6, -5)], .015, 'glass')
    b.inlay([prism([(-.9, 2.6), (.9, 2.6), (.9, 2.86), (-.9, 2.86)], 'z', 4.6, 6)], .02, 'black')
    b.inlay([prism(fillet([(-.52, 1.02), (.52, 1.02), (.52, 1.42), (-.52, 1.42)], .04), 'z', 5, 6)], .03, 'black')
    arches(b, [(z, .5) for z in wz], .58, W, .72)
    b.lighten(9000 if FULL else 2600)
    b.finish()
    for s in both:
        for w in sides[s]:
            b.ribbon('rubber', 'x', fillet(w, .05), .018, 'black', s, .001, closed=True)
            m = (w[0][0] + w[2][0]) / 2
            if w is not drv:
                b.ribbon('slide', 'x', [(m, 1.93), (m, 2.67)], .035, 'chrome', s, .002)
                for y in (2.05, 2.18):  # passengers' guard bars
                    b.ribbon('fine', 'x', [(w[0][0], y), (w[2][0], y)], .014, 'chrome', s, .008)
        runs = [(-5.2, -.56), (.76, 4.18)] if s > 0 else [(-5.2, 5.2)]
        for a, c in runs:
            b.ribbon('stripe', 'x', [(a, 1.6), (c, 1.6)], .17, 'white', s, .003, step=.25)
            b.ribbon('stripe', 'x', [(a, 1.44), (c, 1.44)], .06, 'yellow', s, .003, step=.25)
            b.ribbon('stripe', 'x', [(a, 1.84), (c, 1.84)], .03, 'dark', s, .006, step=.25)
            b.ribbon('fine', 'x', [(a, 1.3), (c, 1.3)], .025, 'paint', s, .012, step=.25)
        for z in (-4.5, -2.1, -1.2, 1.4, 2.4) if s > 0 else (-4.5, -2.1, -1.2, 0, 1.2, 2.4):
            b.ribbon('seam', 'x', [(z, .62), (z, 1.28)], .01, 'black', s)
        b.ribbon('gutter', 'x', [(-5.1, 2.8), (5.0, 2.8)], .03, 'dark', s, .012, step=.5)
        # twin round lamps, indicators, rear clusters
        for x, m, r in ((1.0, 'head', .085), (.78, 'head' if FULL else 'lamp', .075)):
            p, n = b.hit('z', s * x, 1.05)
            lathe('bezel', [(r + .025, -.05), (r + .03, .02), (r + .012, .035), (r, .02), (0, .02)], 'chrome', (s * x, 1.05, p.z), 'z', 16)
            lathe('lens', [(r, .02), (r * .8, .036), (r * .4, .045), (0, .048)], m, (s * x, 1.05, p.z), 'z', 16)
        p, n = b.hit('z', s * 1.02, 1.27)
        box('ind', .14, .07, .05, s * 1.0, 1.27, p.z - .0, 'amber', .012)
        for y, m in ((1.42, 'amber'), (1.24, 'tail'), (1.06, 'tail'), (.9, 'lamp')):
            p, n = b.hit('z', s * 1.04, y, -1)
            lathe('rear', [(.08, -.04), (.078, .02), (.05, .035), (0, .04)], m, (s * 1.03, y, p.z), 'z', 14, -1)
        # mirrors on arms
        tube('stem', [(s * 1.18, 2.55, 5.2), (s * 1.38, 2.6, 5.42), (s * 1.4, 2.42, 5.44)], .014, 'dark', 5)
        box('mirror', .19, .34, .07, s * 1.38, 2.24, 5.44, 'dark', .032)
        box('fine', .16, .3, .005, s * 1.38, 2.24, 5.403, 'chrome', 0)
    # doors: folding leaves with tall windows, step and grab rails
    for a, c in doors:
        m = (a + c) / 2
        for lo, hi in ((a + .02, m - .015), (m + .015, c - .02)):
            box('leaf', .025, 2.02, hi - lo, W - .058, 1.66, (lo + hi) / 2, 'paint', .008)
            for y, h in ((2.2, .78), (1.2, .7)):
                box('pane', .03, h, hi - lo - .1, W - .054, y, (lo + hi) / 2, 'glass', .01)
        tube('fine', [(W - .02, 1.3, m), (W + .005, 1.4, m), (W + .005, 2.1, m), (W - .02, 2.2, m)], .013, 'chrome', 6)
        box('tread', .16, .05, c - a, W - .06, .56, m, 'chrome', .01)
    z = b.hit('z', 0, 2.73)[0].z
    letters(z, 2.73, 1.35, .13, -.012)
    z = b.hit('z', 0, 1.2)[0].z
    for y in (1.1, 1.18, 1.26, 1.34):
        box('fine', 1.0, .018, .02, 0, y, z - .016, 'chrome', .003)
    box('bar', .09, 1.0, .02, 0, 2.06, b.hit('z', 0, 2.06)[0].z + .002, 'paint', .006)
    # bumpers with turned-back ends
    for zc, f in ((5.55, 1), (-5.55, -1)):
        for g, w in (('bumper', 1.0),):
            pts = [(-1.2, .72, zc - f * .34), (-1.17, .72, zc - f * .08), (-1.0, .72, zc + f * .03), (1.0, .72, zc + f * .03), (1.17, .72, zc - f * .08), (1.2, .72, zc - f * .34)]
            vs = [(x, y + dy, z) for x, y, z in pts for dy in (-.13, .13)]
            mesh(g, vs, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2)[::f] for i in range(5)], 'dark' if f < 0 else 'chrome', solid=.05, bevel=.02)
    plate(5.60, .72, .5, .13)
    plate(b.hit('z', 0, 1.1, -1)[0].z - .008, 1.1, .5, .13)
    wipers(b, [], 0, 0, 0)
    for x in (-.95, .2):
        pts = [(x + .5 * t, 1.66 + .42 * t, b.hit('z', x + .5 * t, 1.66 + .42 * t)[0].z + .012) for t in (0, .35, .7, 1)]
        tube('wiper', pts, .009, 'black', 4)
    # ladder, roof rack rails and vents
    zr = b.hit('z', -.55, 2.0, -1)[0].z - .07
    for x in (-.78, -.42):
        tube('ladder', [(x, .95, zr + .03), (x, 2.9, zr + .06), (x, 3.13, zr + .22), (x, 3.13, zr + .6)], .015, 'chrome', 5)
    for i in range(7):
        tube('ladder', [(-.78, 1.1 + i * .3, zr + .035), (-.42, 1.1 + i * .3, zr + .035)], .011, 'chrome', 5)
    for x in (-.95, .95):
        tube('rack', [(x, 3.0, -5.0), (x, 3.16, -4.9), (x, 3.16, 1.0), (x, 3.0, 1.1)], .015, 'chrome', 5)
    for z in (-4.6, -3.2, -1.8, -.4, .9):
        tube('rack', [(-.95, 3.16, z), (.95, 3.16, z)], .012, 'chrome', 5)
    for z in (2.0, 3.6):
        box('vent', .7, .1, .7, 0, 3.12, z, 'paint', .035)
    big_wheels(*wz, W)
    for s in both:
        box('flap', .34, .34, .015, s * (W - .22), .36, -3.96, 'black', 0)
    tube('pipe', [(-.9, .42, -4.6), (-.95, .42, -5.6)], .05, 'dark', 8)
    box('under', 1.5, .3, 8.6, 0, .55, 0, 'dark', 0)


def metrobus():
    W, wz = 1.275, (3.45, -3.0)
    k = dict(yb=2.9, yr=3.01, xr=.95)
    top = [dict(z=z, w=w, wi=w - .11, yc=yc, **k) for z, w, yc in ((-5.85, 1.235, 3.06), (-5.4, 1.27, 3.09), (-2.7, 1.275, 3.1), (0, 1.275, 3.1), (2.7, 1.275, 3.1), (5.1, 1.265, 3.09), (5.6, 1.225, 3.05))]
    b = Body(top, [(.2, .002), (.5, .003), (.8, .003), (1, -.02)], [5.78, 5.93, 6.02, 6.05, 6.02], [-5.98, -6.02, -6.04, -6.05, -6.03], .36, .42, .15, power=3,
             crease=[('level', 0, .15)])
    band = [(-5.12, 1.42), (-5.28, 2.86), (4.78, 2.86), (4.98, 1.42)]
    b.inlay([prism(fillet(band, .08), 'x', s * .6, s * 2) for s in both], .012, 'glass')
    doors = [(-.52, .72), (4.06, 4.86)]
    b.inlay([prism(fillet([(a, .42), (a, 2.78), (c, 2.78), (c, .42)], .04), 'x', .8, 2) for a, c in doors], .05, 'dark')
    b.inlay([prism(fillet([(-1.13, 1.18), (-1.1, 2.56), (1.1, 2.56), (1.13, 1.18)], .12), 'z', 5.2, 7)], .012, 'glass')
    b.inlay([prism(fillet([(-.98, 2.62), (-.96, 2.87), (.96, 2.87), (.98, 2.62)], .04), 'z', 5.1, 7)], .02, 'black')
    b.inlay([prism(fillet([(-1.0, 1.95), (-.97, 2.72), (.97, 2.72), (1.0, 1.95)], .1), 'z', -7, -5.5)], .012, 'glass')
    b.inlay([prism(fillet([(-.8, .72), (-.8, 1.3), (.8, 1.3), (.8, .72)], .05), 'z', -7, -5.5)], .03, 'dark')
    head = lambda s: [(s * .62, .82), (s * .6, .7), (s * .9, .68), (s * 1.24, .74), (s * 1.24, .95), (s * .95, .86)]
    tail = lambda s: [(s * .92, .8), (s * .92, 1.4), (s * 1.24, 1.4), (s * 1.24, .8)]
    b.inlay([prism(fillet(head(s), .03), 'z', 5.45, 7) for s in both], .014, 'lamp')
    b.inlay([prism(fillet(tail(s), .05), 'z', -7, -5.88) for s in both], .01, 'black')
    b.inlay([prism(fillet([(-.55, .62), (.55, .62), (.5, .46), (-.5, .46)], .03), 'z', 5.4, 7)], .02, 'black')
    arches(b, [(z, .5) for z in wz], .575, W, .72)
    b.lighten(9000 if FULL else 2600)
    # red ends, on slanted joins
    b.split((0, .38, 5.1), (0, .5, 2.72), 'red')
    b.split((0, .38, -5.6), (0, .45, -2.72), 'red')
    b.finish()
    for s in both:
        for z in [-3.8 + 1.42 * i for i in range(6)]:
            if s > 0 and any(a - .1 < z < c + .1 for a, c in doors):
                continue
            b.ribbon('pillar', 'x', [(z, 1.43), (z, 2.85)], .05, 'black', s, -.004, step=.5)
            b.ribbon('fine', 'x', [(z + .05, 2.45), (z + 1.36, 2.45)], .02, 'black', s, -.006)
        for z in (-4.4, -1.9, -1.0, 1.2, 2.2):
            b.ribbon('seam', 'x', [(z, .42), (z, 1.38)], .01, 'black', s)
        for a, c in ((-5.0, -3.62), (-2.38, -.56), (.76, 2.84)) if s > 0 else ((-5.0, -3.62), (-2.38, 2.84)):
            b.ribbon('skirt', 'x', [(a, .5), (c, .5)], .05, 'dark', s, .003, step=.4)
        for z in (1.6, -1.4):
            p, _ = b.hit('x', z, .72, s)
            box('marker', .02, .045, .09, p.x + s * .004, .72, z, 'amber', .006)
        for i in range(6):
            b.ribbon('fine', 'x', [(-5.3, .86 + i * .07), (-4.75, .86 + i * .07)], .035, 'dark', s, .003)
        for y, m in ((.94, 'tail'), (1.1, 'tail'), (1.27, 'amber')):  # round rear lamps on a black panel, clear of the red paint
            p, n = b.hit('z', s * 1.06, y, -1)
            lathe('rear', [(.068, -.03), (.068, .006), (.045, .018), (0, .022)], m, (s * 1.06, y, p.z), 'z', 16, -1)
        for x, r in ((.78, .06), (.98, .052)):
            p, n = b.hit('z', s * x, .775)
            lathe('lens', [(r, -.03), (r, .0), (r * .7, .01), (0, .014)], 'head', (s * x, .772, p.z - .008), 'z', 14)
        # mirrors reaching forward from the roof corners
        tube('stem', [(s * 1.1, 2.86, 5.66), (s * 1.3, 2.86, 6.02), (s * 1.41, 2.7, 6.2), (s * 1.42, 2.4, 6.22)], .026, 'dark', 6)
        box('mirror', .2, .42, .1, s * 1.42, 2.2, 6.22, 'dark', .045)
        box('fine', .165, .36, .005, s * 1.42, 2.2, 6.168, 'chrome', 0)
    for a, c in doors:
        m = (a + c) / 2
        for lo, hi in ((a + .02, m - .01), (m + .01, c - .02)):
            box('leaf', .02, 2.3, hi - lo, W - .045, 1.6, (lo + hi) / 2, 'black', .006)
            box('pane', .026, 2.1, hi - lo - .07, W - .041, 1.6, (lo + hi) / 2, 'glass', .015)
            tube('fine', [(W - .025, 1.1, hi - .09), (W - .02, 1.9, hi - .09)], .012, 'yellow', 6)
    letters(b.hit('z', 0, 2.745)[0].z, 2.745, 1.4, .13, -.012, 8)
    p = b.hit('z', 0, .95)[0]
    lathe('badge', [(.07, -.01), (.07, .008), (.05, .012), (0, .012)], 'chrome', (0, .98, p.z), 'z', 16)
    plate(b.hit('z', 0, .54)[0].z - .004, .54, .5, .13)
    plate(b.hit('z', 0, .56, -1)[0].z - .008, .56, .5, .13)
    for i in range(6):
        box('fine', 1.5, .03, .03, 0, .79 + i * .09, b.hit('z', 0, 1.0, -1)[0].z + .02, 'black', 0, rx=.5)
    for s in (-1, 1):
        x = [(s * (1.0 - .75 * t), 1.24 + .5 * t) for t in (0, .35, .7, 1)]
        tube('wiper', [(a, y, b.hit('z', a, y)[0].z + .014) for a, y in x], .01, 'black', 4)
    # cooling pod and hatches on the roof
    box('pod', 2.0, .24, 2.4, 0, 3.16, -4.3, 'red', .09, bseg=3)
    box('pod', 1.7, .16, 2.0, 0, 3.13, .6, 'white', .06, bseg=3)
    for z in (-2.0, 3.2):
        box('vent', .7, .06, .7, 0, 3.11, z, 'dark', .025)
    big_wheels(*wz, W)
    box('under', 1.5, .25, 9, 0, .42, 0, 'dark', 0)


# ---------------------------------------------------------------- people on two wheels
def rider(hip, shoulder, hand, knee, foot, helmet=True, stride=0.0):
    """x of hand, knee and foot is mirrored for the other side"""
    H, S = Vector(hip), Vector(shoulder)
    up = (S - H).normalized()
    fwd = Vector((0, 0, 1))
    mid = H.lerp(S, .5) - fwd * .015
    torso = [[(H + Vector((s * .075, 0, 0)), .108), (mid + Vector((s * .065, 0, 0)), .1), (H.lerp(S, .82) + Vector((s * .075, 0, .01)), .112), (S + Vector((s * .06, .01, -.01)), .07)] for s in both]
    arms, skin, legs, shoes = [], [], [], []
    for s in both:
        sh = S + Vector((s * .175, -.045, 0))
        hd = Vector((s * hand[0], hand[1] + .015, hand[2]))
        d = hd - sh
        el = sh.lerp(hd, .5) + Vector((s * .06, -.09, -.02))
        cuff = sh.lerp(el, .8)
        arms.append([(S + Vector((s * .08, -.03, 0)), .075), (sh, .068), (cuff, .056)])
        skin += [[(sh.lerp(el, .6), .04), (el, .04), (el.lerp(hd, .85), .029), (hd, .036)], [(hd, .036), (hd + Vector((-s * .03, -.012, .012)), .03)]]
        kn, ft = Vector((s * knee[0], knee[1] + s * stride * .3, knee[2] + s * stride * .5)), Vector((s * foot[0], foot[1] + .02, foot[2] + s * stride))
        legs += [[(H + Vector((s * .08, -.02, 0)), .102), (H.lerp(kn, .5) + Vector((s * .05, .005, 0)), .083), (kn, .064), (kn.lerp(ft, .4) - fwd * .015, .06), (kn.lerp(ft, .93), .046)]]
        shoes += [[(ft + Vector((0, -.045, -.03)), .042), (ft + Vector((0, -.05, .07)), .043), (ft + Vector((s * .01, -.055, .15)), .035)]]
    organic('shirt', torso + arms, 'shirt', tris=1300)
    organic('trousers', legs + [[(H + Vector((-.06, 0, 0)), .108), (H + Vector((.06, 0, 0)), .108)]], 'trousers', tris=1100)
    organic('shoe', shoes, 'shoe', .012, tris=300)
    neck = S + Vector((0, .06, .02)) + up * .03
    head = neck + Vector((0, .145, .035))
    skin += [[(S, .055), (neck + Vector((0, .05, .01)), .05)], [(head + Vector((0, -.055, .035)), .055), (head + Vector((0, 0, .015)), .082), (head + Vector((0, .04, -.005)), .088)],
             [(head + Vector((0, -.02, .095)), .014), (head + Vector((0, .015, .09)), .009)]]
    organic('skin', skin, 'skin', .011, tris=1300)
    if helmet:
        organic('helmet', [[(head + Vector((0, -.055, .0)), .118), (head + Vector((0, .035, -.006)), .135)]], 'helmet', .013, tris=500)

        def visor(u, v):
            a, e = (u * 2 - 1) * 1.15, -.42 + .85 * v
            r = .1415
            return head.x + r * .97 * math.sin(a) * math.cos(e), head.y + .025 + r * math.sin(e), head.z - .003 + r * math.cos(a) * math.cos(e)
        grid('visor', visor, 12, 5, 'glass', solid=.004)
    else:
        organic('hair', [[(head + Vector((0, .03, -.03)), .084), (head + Vector((0, .055, .012)), .082)], [(head + Vector((0, -.02, -.04)), .066), (head + Vector((0, .03, -.03)), .084)]], 'hair', .012, tris=350)
        for s in both:
            box('fine', .02, .012, .006, head.x + s * .034, head.y + .012, head.z + .088, 'black', 0)


def ring(name, z, y, R, r, mat, sides=8, n=36, x=0.0):
    tube(name, [(x, y + R * math.sin(i / n * math.tau), z + R * math.cos(i / n * math.tau)) for i in range(n)], r, mat, sides, closed=True)


def guard(name, z, y, r, a0, a1, w, mat, crown=.02, n=12):
    def f(u, v):
        a = math.radians(a0 + (a1 - a0) * u)
        t = v * 2 - 1
        q = r - crown * t * t
        return t * w / 2, y + math.sin(a) * q, z + math.cos(a) * q
    grid(name, f, n, 4, mat, flip=a1 > a0, solid=.006)


def moto():
    r = .3
    F, Q = (.65, r), (-.65, r)
    for (z, y), w in ((F, .09), (Q, .115)):
        h = w / 2
        lathe('tyre', [(r * .7, -h * .7), (r * .95, -h * .9), (r * .95, h * .9), (r * .7, h * .7)] if not FULL else [(r * .7, -h * .7), (r * .86, -h), (r * .96, -h * .7), (r, -h * .2), (r, h * .2), (r * .96, h * .7), (r * .86, h), (r * .7, h * .7)], 'tyre', (0, y, z), 'x', 28, cap=False)
        lathe('ringrim', [(r * .72, -h * .72), (r * .66, -h * .5), (r * .66, h * .5), (r * .72, h * .72)], 'rim', (0, y, z), 'x', 28, cap=False)
        lathe('hub', [(.045, -.05), (.05, 0), (.045, .05)], 'dark', (0, y, z), 'x', 12)
        for i in range(6):
            a = i / 6 * math.tau + .2
            c, d = math.cos(a), math.sin(a)
            tube('arm', [(0, y + d * .035, z + c * .035), (0, y + d * r * .69, z + c * r * .69)], [.022, .013], 'rim', 6)
        lathe('fine', [(.115, 0), (.115, .005), (.06, .005), (.06, 0)], 'chrome', (.055, y, z), 'x', 24, cap=False)
    guard('mudguard', *F, .328, 20, 150, .125, 'paint')
    guard('mudguard', *Q, .332, 60, 178, .14, 'dark')
    # fork, yokes, bars
    for s in both:
        tube('fork', [(s * .085, .3, .65), (s * .085, .62, .565)], .026, 'dark', 8)
        tube('fork', [(s * .085, .6, .57), (s * .085, 1.02, .46)], .017, 'chrome', 8)
        tube('bars', [(0, 1.05, .455), (s * .09, 1.06, .455), (s * .2, 1.1, .44), (s * .33, 1.09, .385)], .012, 'dark', 6)
        tube('grip', [(s * .235, 1.1, .425), (s * .35, 1.088, .375)], .018, 'black', 8)
        tube('fine', [(s * .2, 1.1, .47), (s * .31, 1.09, .45)], .006, 'chrome', 4)
        tube('stem', [(s * .2, 1.1, .44), (s * .25, 1.24, .43), (s * .28, 1.27, .43)], .006, 'dark', 4)
        box('mirror', .11, .065, .025, s * .3, 1.285, .43, 'dark', .012)
        for z, y in ((.56, .93), (-.82, .82)):
            lathe('ind', [(.026, -.035), (.028, .02), (.015, .032), (0, .034)], 'amber', (s * .15, y, z), 'z', 8, 1 if z > 0 else -1)
            tube('fine', [(s * .05, y, z), (s * .15, y, z)], .007, 'dark', 4)
        tube('shock', [(s * .115, .33, -.62), (s * .11, .78, -.42)], .02, 'chrome', 6)
        tube('swing', [(s * .085, .4, -.05), (s * .09, .3, -.67)], .02, 'dark', 6)
        tube('peg', [(s * .08, .42, -.02), (s * .21, .42, -.02)], .014, 'black', 6)
    box('yoke', .2, .035, .06, 0, 1.0, .468, 'dark', .01)
    lathe('dial', [(.05, -.03), (.055, .015), (.045, .022), (0, .022)], 'dark', (-.045, 1.08, .5), 'z', 14, -1)
    # headlamp in a small cowl
    organic('cowl', [[((-.055, .95, .53), .062), ((-.045, 1.05, .52), .045)], [((.055, .95, .53), .062), ((.045, 1.05, .52), .045)], [((-.05, .97, .57), .06), ((.05, .97, .57), .06)]], 'paint', .012, 500)
    lathe('bezel', [(.082, -.03), (.086, .01), (.076, .02), (.07, .012), (0, .012)], 'chrome', (0, .955, .612), 'z', 18)
    lathe('lens', [(.072, .012), (.05, .026), (0, .034)], 'head', (0, .955, .612), 'z', 18)
    # tank, side panels, tail, seat
    organic('tank', [[((s * .045, .87, .02), .085), ((s * .062, .905, .16), .098), ((s * .065, .915, .29), .1), ((s * .04, .9, .39), .075)] for s in both], 'paint', .012, 1200)
    lathe('fine', [(.03, 0), (.03, .012), (0, .014)], 'chrome', (0, 1.0, .24), 'z', 12)
    organic('panel', [[((s * .1, .72, -.05), .05), ((s * .105, .74, -.2), .055), ((s * .085, .8, -.42), .045), ((s * .06, .87, -.72), .035), ((s * .035, .9, -.86), .028)] for s in both] + [[((-.04, .89, -.8), .035), ((.04, .89, -.8), .035)]], 'paint', .011, 900)
    organic('seat', [[((x, .9, .02), .05), ((x * 1.15, .915, -.12), .058), ((x * 1.2, .925, -.3), .06), ((x, .945, -.5), .055), ((x * .7, .955, -.72), .045)] for x in (-.075, 0, .075)], 'seat', .013, 700)
    tube('grab', [(-.09, .9, -.6), (-.1, .955, -.82), (0, .965, -.9), (.1, .955, -.82), (.09, .9, -.6)], .012, 'dark', 6)
    box('tail', .11, .05, .03, 0, .87, -.895, 'tail', .012)
    box('plate', .17, .1, .008, 0, .71, -.9, 'plate', 0, rx=-.25)
    tube('fine', [(0, .85, -.86), (0, .74, -.9)], .02, 'dark', 4)
    # frame and engine
    tube('frame', [(0, .98, .45), (0, .84, .2), (0, .78, -.15), (0, .8, -.5)], .022, 'dark', 6)
    tube('frame', [(0, .92, .47), (0, .6, .36), (0, .34, .22), (0, .32, -.1), (0, .5, -.16), (0, .78, -.15)], .02, 'dark', 6)
    organic('case', [[((x, .4, .1), .085), ((x, .42, -.08), .09)] for x in (-.075, .075)] + [[((-.1, .4, .02), .075), ((.1, .4, .02), .075)]], 'rim', .014, 500)
    for s in both:
        lathe('cover', [(.075, 0), (.07, .02), (.03, .028), (0, .028)], 'dark', (s * .155, .4, .02), 'x', 16, s)
    n = 6 if FULL else 1
    for i in range(n):
        box('fin', .17 if FULL else .15, .012 if FULL else .2, .17, 0, .52 + i * .034 if FULL else .61, .1 + i * .008 if FULL else .12, 'rim' if FULL else 'dark', 0, rx=.25)
    box('barrel', .13, .24, .13, 0, .61, .12, 'dark', .01, rx=.25)
    tube('exhaust', [(-.03, .62, .2), (-.05, .52, .33), (-.08, .34, .28), (-.13, .28, .05), (-.15, .32, -.2)], .019, 'chrome', 8)
    tube('exhaust', [(-.15, .32, -.2), (-.155, .345, -.32), (-.165, .42, -.68), (-.165, .43, -.74)], [.022, .045, .048, .035], 'chrome', 12)
    box('chain', .02, .05, .56, .105, .36, -.36, 'dark', .008, rx=.12)
    if not FULL:
        rider((0, 1.05, -.3), (0, 1.5, -.12), (.3, 1.09, .4), (.19, .96, .14), (.18, .47, -.03))


def bike_wheel(z, r, spokes):
    ring('tyre', z, r, r - .018, .018, 'tyre', 6, 40)
    ring('rimring', z, r, r - .042, .011, 'chrome', 5, 40) if FULL else ring('rimring', z, r, r - .042, .017, 'chrome', 4, 40)
    tube('hub', [(-.05, r, z), (.05, r, z)], .02, 'chrome', 8)
    for i in range(spokes):
        a = i / spokes * math.tau
        s = .03 if i % 2 else -.03
        o = .5 if i % 4 < 2 else -.5
        tube('wire', [(s, r + math.sin(a + o) * .02, z + math.cos(a + o) * .02), (0, r + math.sin(a) * (r - .045), z + math.cos(a) * (r - .045))], .0022 if FULL else .004, 'rim', 3)


def bicycle():
    r = .34
    zb, zf = -.52, .52
    for z in (zb, zf):
        bike_wheel(z, r, 28 if FULL else 8)
        guard('mudguard', z, r, r + .03, 35 if z > 0 else 20, 165 if z > 0 else 175, .06, 'paint', .015, 14)
    BB, ST, HT, HB = (0, .3, -.05), (0, .84, -.245), (0, .9, .375), (0, .7, .425)
    t = lambda a, c, q=.016, m='paint': tube('frame', [a, c], q, m, 8)
    t(ST, BB), t(BB, HB), t((0, .8, -.232), (0, .86, .385)), t(HT, HB, .019)
    for s in both:
        t((s * .02, .3, -.06), (s * .055, r, zb), .009)
        t((s * .02, .82, -.24), (s * .055, r, zb), .008)
        tube('forkblade', [(s * .03, .69, .43), (s * .045, .5, .455), (s * .045, r, zf)], .01, 'chrome', 6)
        tube('bars', [(0, .985, .35), (s * .1, .99, .36), (s * .24, 1.0, .33), (s * .27, .995, .22)], .011, 'chrome', 6)
        tube('grip', [(s * .262, .998, .28), (s * .272, .994, .19)], .016, 'black', 8)
        tube('fine', [(s * .1, .97, .385), (s * .25, .975, .33), (s * .265, .97, .24)], .004, 'chrome', 4)
        # carrier stays, cranks and pedals
        tube('stay', [(s * .065, .76, -.68), (s * .058, r, zb)], .005, 'chrome', 4)
        tube('crank', [(s * .06, .3, -.05), (s * .075, .3, -.05 + s * .15)], .01, 'chrome', 5)
        box('pedal', .09, .02, .07, s * .125, .3, -.05 + s * .15, 'black', .006)
    tube('stem', [(0, .88, .38), (0, .985, .35)], .011, 'chrome', 6)
    tube('post', [(0, .82, -.24), (0, .9, -.262)], .012, 'chrome', 6)
    organic('saddle', [[((s * .055, .925, -.36), .035), ((s * .045, .93, -.27), .03), ((s * .012, .925, -.13), .02)] for s in both] + [[((-.05, .925, -.35), .034), ((.05, .925, -.35), .034)]], 'seat', .01, 400)
    lathe('chainring', [(.09, -.003), (.09, .003), (.07, .004), (.07, -.004)], 'chrome', (-.06, .3, -.05), 'x', 24, cap=False)
    lathe('spider', [(.03, -.004), (.03, .006), (0, .008)], 'chrome', (-.06, .3, -.05), 'x', 12)
    box('chainguard', .012, .075, .44, -.07, .36, -.25, 'paint', .005, rx=.05)
    for x in (-.07, -.025, .025, .07):
        tube('rackbar', [(x, .765, -.3), (x, .765, -.72)], .005, 'chrome', 4)
    for z in (-.3, -.5, -.72):
        tube('rackbar', [(-.07, .765, z), (.07, .765, z)], .005, 'chrome', 4)
    lathe('lampshell', [(.02, -.05), (.036, -.02), (.038, .01), (0, .01)], 'chrome', (0, .84, .46), 'z', 12)
    lathe('lens', [(.034, .01), (.02, .018), (0, .02)], 'head', (0, .84, .46), 'z', 12)
    box('tail', .035, .035, .012, 0, .56, -.82, 'tail', .006)
    lathe('bell', [(.022, 0), (.02, .012), (0, .02)], 'chrome', (.12, 1.015, .355), 'z', 10)
    if not FULL:
        rider((0, 1.03, -.26), (0, 1.48, -.07), (.265, 1.0, .24), (.13, .84, .1), (.125, .395, -.07), helmet=False, stride=.15)


def escooter():
    r = .115
    for z in (.43, -.43):
        lathe('tyre', [(r * .6, -.026), (r * .9, -.03), (r, -.016), (r, .016), (r * .9, .03), (r * .6, .026)], 'tyre', (0, r, z), 'x', 24, cap=False)
        for s in both:
            lathe('hub', [(r * .64, .018), (r * .56, .028), (r * .3, .034), (0, .034)], 'rim', (0, r, z), 'x', 18, s)
        for s in both:
            box('axle', .012, .05, .08, s * .042, r + .01, z - .02 * (1 if z > 0 else -1), 'dark', .005)
    organic('deck', [[((s * .05, .155, -.36), .034), ((s * .058, .155, -.1), .036), ((s * .05, .155, .24), .034)] for s in both] + [[((0, .155, -.36), .034), ((0, .155, .24), .034)], [((0, .155, .22), .034), ((0, .2, .34), .03), ((0, .27, .4), .028)]], 'paint', .011, 900)
    box('mat', .135, .008, .56, 0, .191, -.07, 'black', .003)
    guard('mudguard', -.43, r, .14, 30, 170, .07, 'dark', .012, 10)
    guard('mudguard', .43, r, .14, 15, 130, .07, 'dark', .012, 10)
    for s in both:
        tube('forkleg', [(s * .042, r, .43), (s * .04, .24, .42), (0, .29, .41)], .011, 'dark', 6)
        tube('grip', [(s * .13, 1.075, .4), (s * .24, 1.07, .385)], .018, 'black', 8)
        tube('fine', [(s * .1, 1.07, .425), (s * .19, 1.06, .425)], .005, 'chrome', 4)
        box('strip', .006, .018, .4, s * .094, .155, -.06, 'chrome', .002)
    tube('column', [(0, .27, .413), (0, .45, .408), (0, 1.07, .4)], [.028, .024, .021], 'paint', 10)
    box('latch', .04, .06, .05, 0, .33, .385, 'dark', .01)
    tube('bars', [(-.2, 1.075, .4), (.2, 1.075, .4)], .014, 'dark', 8)
    box('display', .07, .03, .06, 0, 1.095, .395, 'black', .01, rx=-.4)
    lathe('lens', [(.024, -.01), (.024, .012), (.014, .02), (0, .022)], 'head', (0, .98, .418), 'z', 12)
    box('tail', .05, .02, .02, 0, .2, -.565, 'tail', .006)
    if not FULL:
        rider((0, 1.03, -.06), (0, 1.52, -.02), (.2, 1.075, .38), (.1, .63, .04), (.075, .245, -.06))


VIEWS = {
    'car': ([(5.2, 2.2, 5.6), (-5.0, 2.6, -5.8), (9, 1.4, 0), (-3, 1.6, -8)], .8),
    'bus': ([(9, 3.4, 12), (-9, 4, -12), (19, 2, 0), (-9, 3, 12)], 1.5),
    'moto': ([(3, 1.9, 3.3), (-3, 2, -3.2), (5, 1.3, 0), (0.4, 1.5, 5)], .92),
}
KIND = {'car': 'car', 'hatch': 'car', 'suv': 'car', 'van': 'car', 'bus': 'bus', 'metrobus': 'bus', 'moto': 'moto', 'bicycle': 'moto', 'escooter': 'moto'}
{'van': van, 'bus': bus, 'metrobus': metrobus, 'moto': moto, 'bicycle': bicycle, 'escooter': escooter}.get(WHAT, lambda: cars(WHAT))()
v, y = VIEWS[KIND[WHAT]]
export(WHAT, args[0], args[1] if len(args) > 1 else None, v, (0, y, 0), {'car': 1.3, 'bus': 2.0, 'moto': .6}[KIND[WHAT]])
