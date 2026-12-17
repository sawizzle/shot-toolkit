"""Draws the "Daddy" style ornaments (purple chrome filigree, amethysts, sparkles, the plumed hat) as SVG and
rasterises each one to a PNG at twice its display size with headless Chrome.

  python3 icons/ornaments/make_ornaments.py            every piece
  python3 icons/ornaments/make_ornaments.py hat-header  only the named pieces

Writes icons/ornaments/src/<name>.svg (the sources) and icons/ornaments/<name>.png (what the panel loads), and prints
each piece's display size in px and rem, which is what index.html's style sheet uses. Premiere's UXP has no inline
SVG, masks or filters, so the panel only ever places these PNGs with <img>.

Scrolls are drawn the way a penman does: a spine whose curvature changes smoothly along its length (straight ->
log spiral), fleshed out to a ribbon that swells and tapers, with a ball terminal. Sizes are display pixels at the
Normal text size."""
import base64, math, os, shutil, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "src")
ROOT = os.path.dirname(os.path.dirname(HERE))
DARK = "#1B0842"       # hairline round chrome shapes
INK = "#2A1650"        # the hat's outline and band
RIM = "#C77DFF"        # rim light


def f(v):
    return ("%.2f" % v).rstrip("0").rstrip(".")


# ------------------------------------------------------------------ geometry
def spine(x, y, heading, segs, step=0.25):
    """segs: ('l', length, k0, k1) curvature (1/r, + = clockwise on screen) changing evenly, or
             ('s', r0, r1, turns, sign) a log spiral from radius r0 to r1."""
    pts = [(x, y)]
    th = math.radians(heading)
    for s in segs:
        if s[0] == "l":
            _, L, k0, k1 = s
            n = max(2, int(L / step))
            ks = [k0 + (k1 - k0) * (i + 0.5) / n for i in range(n)]
        else:
            _, r0, r1, turns, sign = s
            A = turns * 2 * math.pi
            L = A * (r0 - r1) / math.log(r0 / r1) if abs(r0 - r1) > 1e-6 else A * r0
            n = max(2, int(L / step))
            ks = [sign / (r0 + (r1 - r0) * (i + 0.5) / n) for i in range(n)]
        ds = L / n
        for k in ks:
            th += k * ds / 2
            x += math.cos(th) * ds; y += math.sin(th) * ds
            th += k * ds / 2
            pts.append((x, y))
    return pts


def sides(pts, w):
    """the two edges of a ribbon round a spine; w(t) = half width at fraction t of the length"""
    n = len(pts)
    L, R = [], []
    for i, (x, y) in enumerate(pts):
        a = pts[max(0, i - 1)]; b = pts[min(n - 1, i + 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        d = math.hypot(dx, dy) or 1
        nx, ny = -dy / d, dx / d
        h = w(i / (n - 1))
        L.append((x + nx * h, y + ny * h)); R.append((x - nx * h, y - ny * h))
    return L, R


def through(P, per=40):
    """a smooth curve through the points (Catmull-Rom), sampled evenly enough to carry a ribbon"""
    Q = [P[0]] + list(P) + [P[-1]]
    out = []
    for i in range(1, len(Q) - 2):
        p0, p1, p2, p3 = Q[i - 1], Q[i], Q[i + 1], Q[i + 2]
        for j in range(per):
            t = j / float(per)
            out.append(tuple(0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t ** 3) for k in (0, 1)))
    out.append(P[-1])
    return out


def ribbon(pts, w):
    L, R = sides(pts, w)
    return poly(L + R[::-1])


def poly(p):
    return "M" + " L".join("%.2f,%.2f" % q for q in p) + "Z"


def line(p):
    return "M" + " L".join("%.2f,%.2f" % q for q in p)


def swell(a, b, c, peak=0.45):
    """half width a at the start, b at the peak, c at the end (smooth)"""
    def fn(t):
        if t < peak:
            u = t / peak; u = u * u * (3 - 2 * u); return a + (b - a) * u
        u = (t - peak) / (1 - peak); u = u * u * (3 - 2 * u); return b + (c - b) * u
    return fn


def leaf(x, y, ang, ln, wd, bend=0.25):
    """a comma leaf from its base, pointing along ang"""
    c, s = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    def P(u, v): return (x + u * c - v * s, y + u * s + v * c)
    b = bend * ln
    p0 = P(0, 0); t = P(ln, b)
    c1 = P(ln * 0.25, -wd); c2 = P(ln * 0.75, -wd * 0.6 + b)
    c3 = P(ln * 0.7, wd * 0.9 + b); c4 = P(ln * 0.2, wd * 0.6)
    return "M%.2f,%.2f C%.2f,%.2f %.2f,%.2f %.2f,%.2f C%.2f,%.2f %.2f,%.2f %.2f,%.2fZ" % (p0 + c1 + c2 + t + c3 + c4 + p0)


def ball(p, r): return '<circle cx="%.2f" cy="%.2f" r="%.2f"/>' % (p[0], p[1], r)
def path(d, extra=""): return '<path d="%s" %s/>' % (d, extra)


# ------------------------------------------------------------------ paint: purple chrome, amethyst, white sparkles
DEFS = """
<defs>
  <linearGradient id="chr" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="{gx}" y2="{gy}">
    <stop offset="0" stop-color="#FFFFFF"/><stop offset=".2" stop-color="#E9D6FF"/><stop offset=".46" stop-color="#A972FF"/>
    <stop offset=".62" stop-color="#F4E8FF"/><stop offset=".84" stop-color="#B98BFF"/><stop offset="1" stop-color="#8246EA"/>
  </linearGradient>
  <linearGradient id="chrV" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FFFFFF"/><stop offset=".45" stop-color="#E2CBFF"/><stop offset="1" stop-color="#A56BFA"/>
  </linearGradient>
  <linearGradient id="chrH" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FFFFFF"/><stop offset=".22" stop-color="#EAD8FF"/><stop offset=".47" stop-color="#B98BFF"/><stop offset=".53" stop-color="#5B25BE"/>
    <stop offset=".66" stop-color="#8246EA"/><stop offset=".88" stop-color="#CFAEFF"/><stop offset="1" stop-color="#F4E8FF"/>
  </linearGradient>
  <linearGradient id="chrD" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#FFFFFF"/><stop offset=".2" stop-color="#E6CFFF"/><stop offset=".42" stop-color="#A66BFF"/><stop offset=".5" stop-color="#5B25BE"/>
    <stop offset=".62" stop-color="#8A4FF0"/><stop offset=".82" stop-color="#D9BEFF"/><stop offset="1" stop-color="#7C40E2"/>
  </linearGradient>
  <linearGradient id="velvet" x1="0" y1="0" x2=".55" y2="1">
    <stop offset="0" stop-color="#C58BFF"/><stop offset=".4" stop-color="#8A3FEA"/><stop offset="1" stop-color="#4A1599"/>
  </linearGradient>
  <linearGradient id="brimTop" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#5A1FB5"/><stop offset=".55" stop-color="#8A3FEA"/><stop offset="1" stop-color="#B57BFF"/>
  </linearGradient>
  <linearGradient id="brimUnder" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#4A1599"/><stop offset="1" stop-color="#2A1650"/>
  </linearGradient>
  <linearGradient id="plume" x1="1" y1="1" x2="0" y2="0">
    <stop offset="0" stop-color="#9A5CF0"/><stop offset=".4" stop-color="#C9A0FF"/><stop offset=".78" stop-color="#EAD9FF"/><stop offset="1" stop-color="#FFFFFF"/>
  </linearGradient>
  <linearGradient id="plumeS" x1="1" y1="1" x2="0" y2="0">
    <stop offset="0" stop-color="#C9A0FF"/><stop offset=".45" stop-color="#EAD9FF"/><stop offset="1" stop-color="#FFFFFF"/>
  </linearGradient>
  <linearGradient id="plate" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#4B1AA0"/><stop offset=".5" stop-color="#2A0C66"/><stop offset="1" stop-color="#3B138A"/>
  </linearGradient>
  <radialGradient id="glow" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity=".95"/><stop offset=".25" stop-color="#E2C4FF" stop-opacity=".55"/><stop offset="1" stop-color="#B070FF" stop-opacity="0"/>
  </radialGradient>
  <filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy=".6" stdDeviation=".5" flood-color="#06020C" flood-opacity=".7"/></filter>
</defs>"""


def svg(w, h, body, vb=None):
    vb = vb or (0, 0, w, h)
    return ('<svg xmlns="http://www.w3.org/2000/svg" width="%s" height="%s" viewBox="%s %s %s %s">' % (f(w), f(h), f(vb[0]), f(vb[1]), f(vb[2]), f(vb[3]))
            + DEFS.format(gx=f(max(vb[2], 60)), gy=f(max(vb[3], 40))) + body + "</svg>\n")


def G(body, sw=0.35, extra=""):
    """a group of chrome shapes: gradient fill, a hair of dark edge, a soft shadow"""
    return '<g fill="url(#chr)" stroke="%s" stroke-width="%s" stroke-linejoin="round" filter="url(#sh)" %s>%s</g>' % (DARK, sw, extra, body)


def gem(cx, cy, rx, ry=None, bezel=1.2):
    """a diamond-cut amethyst in a chrome setting"""
    ry = ry or rx
    P = lambda sx, sy, k=1.0: "%s,%s" % (f(cx + sx * rx * k), f(cy + sy * ry * k))
    b = 1 + bezel / min(rx, ry)
    o = ['<polygon points="%s %s %s %s" fill="url(#chrD)" stroke="%s" stroke-width=".4" stroke-linejoin="round"/>' % (P(0, -1, b), P(1, 0, b), P(0, 1, b), P(-1, 0, b), DARK)]
    o.append('<polygon points="%s %s %s %s" fill="#5B1FB8"/>' % (P(0, -1), P(1, 0), P(0, 1), P(-1, 0)))
    c = "%s,%s" % (f(cx), f(cy))
    for a, b2, col in (((0, -1), (-1, 0), "#E9CEFF"), ((0, -1), (1, 0), "#B274FF"), ((-1, 0), (0, 1), "#8B3DF0"), ((1, 0), (0, 1), "#42108F")):
        o.append('<polygon points="%s %s %s" fill="%s"/>' % (P(*a), P(*b2), c, col))
    t = 0.48
    o.append('<polygon points="%s %s %s %s" fill="#C99BFF" opacity=".92"/>' % (P(0, -1, t), P(1, 0, t), P(0, 1, t), P(-1, 0, t)))
    o.append('<polygon points="%s %s %s" fill="#FFFFFF" opacity=".9"/>' % (P(0, -1, t), P(-1, 0, t), P(-0.28, -0.28)))
    o.append('<polygon points="%s %s %s" fill="#7B2FE0" opacity=".9"/>' % (P(1, 0, t), P(0, 1, t), P(0.22, 0.22)))
    return "".join(o)


def roundgem(cx, cy, r, bezel=1.2, glint=None):
    """a round brilliant in a chrome collar"""
    o = ['<circle cx="%s" cy="%s" r="%s" fill="url(#chrD)" stroke="%s" stroke-width=".5"/>' % (f(cx), f(cy), f(r + bezel), DARK),
         '<circle cx="%s" cy="%s" r="%s" fill="#4A1599"/>' % (f(cx), f(cy), f(r))]
    cols = ["#F0DCFF", "#D2A6FF", "#9B55F5", "#6A26CF", "#3E0E88", "#5A1DB8", "#8E48F0", "#C792FF"]
    for i in range(8):
        a0, a1 = math.radians(-135 + i * 45 - 22.5), math.radians(-135 + i * 45 + 22.5)
        o.append('<polygon points="%s,%s %s,%s %s,%s" fill="%s"/>' % (f(cx), f(cy), f(cx + r * math.cos(a0)), f(cy + r * math.sin(a0)), f(cx + r * math.cos(a1)), f(cy + r * math.sin(a1)), cols[i]))
    pts = " ".join("%s,%s" % (f(cx + r * 0.5 * math.cos(math.radians(22.5 + i * 45))), f(cy + r * 0.5 * math.sin(math.radians(22.5 + i * 45)))) for i in range(8))
    o.append('<polygon points="%s" fill="#C99BFF" opacity=".9"/>' % pts)
    o.append('<circle cx="%s" cy="%s" r="%s" fill="#FFFFFF" opacity=".95"/>' % (f(cx - r * 0.3), f(cy - r * 0.32), f(r * 0.2)))
    if glint:
        o.append('<circle cx="%s" cy="%s" r="%s" fill="%s"/>' % (f(cx + r * 0.34), f(cy + r * 0.3), f(r * 0.15), glint))
    return "".join(o)


def sparkle(cx, cy, r, glow=True, thin=0.18):
    """a four-point white star with a soft halo"""
    o = []
    if glow:
        o.append('<circle cx="%s" cy="%s" r="%s" fill="url(#glow)"/>' % (f(cx), f(cy), f(r * 0.95)))
    k = r * thin
    d = "M%s,%s Q%s,%s %s,%s Q%s,%s %s,%s Q%s,%s %s,%s Q%s,%s %s,%sZ" % (
        f(cx), f(cy - r), f(cx + k * 0.2), f(cy - k * 0.2), f(cx + r), f(cy), f(cx + k * 0.2), f(cy + k * 0.2), f(cx), f(cy + r),
        f(cx - k * 0.2), f(cy + k * 0.2), f(cx - r), f(cy), f(cx - k * 0.2), f(cy - k * 0.2), f(cx), f(cy - r))
    o.append('<path d="%s" fill="#FFFFFF"/>' % d)
    return "".join(o)


def scroll(x, y, heading, segs, w, r_ball=None, m=None):
    """one scroll: ribbon + ball terminal. m = point transform"""
    p = spine(x, y, heading, segs)
    if m: p = m(p)
    s = path(ribbon(p, w))
    if r_ball: s += ball(p[-1], r_ball)
    return s, p


def mirror(w, h, body):
    return w, h, '<g transform="translate(%s,0) scale(-1,1)">%s</g>' % (f(w), body)


def flip(w, h, body):
    return w, h, '<g transform="translate(0,%s) scale(1,-1)">%s</g>' % (f(h), body)


# ------------------------------------------------------------------ the frame corners
def corner_top():
    """the corner for the top of the frame, 96 x 36: both arms end inside the crest band, so nothing hangs into the
    tab row and the tabs run from frame to frame"""
    b = ""
    s, p = scroll(13, 8.2, 0, [("l", 30, 0.0, 0.012), ("s", 10.6, 2.3, 1.42, 1)], swell(0.55, 2.2, 1.0, 0.5), 2.3); b += s
    s, _ = scroll(40, 8.6, 4, [("l", 26, 0.0, 0.03), ("l", 8, 0.03, -0.12), ("s", 5.4, 1.6, 1.2, -1)], swell(0.45, 1.25, 0.7, 0.55), 1.6); b += s
    b += path(leaf(30, 9.6, 42, 8.5, 2.3, 0.2))
    b += path(leaf(73, 15.5, 22, 9.5, 2.3, -0.3))
    s, _ = scroll(8.2, 13, 90, [("l", 9, 0.0, -0.03), ("l", 5, -0.03, 0.2), ("s", 3.6, 1.25, 1.0, 1)], swell(0.5, 1.5, 0.65, 0.5), 1.35); b += s
    b += path(leaf(14, 14, 45, 13, 3.2, 0.0))
    body = G(b) + gem(9, 9, 5.0, bezel=1.5) + sparkle(6.2, 6.0, 4.6, thin=0.22)
    return 96, 36, body


def corner_small():
    """the corner of a narrow panel, 28 x 28: the amethyst and two short curls (drawn for the top left)"""
    b = ""
    s, _ = scroll(12, 8, 0, [("l", 6, 0.0, 0.04), ("s", 4.4, 1.3, 1.15, 1)], swell(0.4, 1.3, 0.6, 0.5), 1.3); b += s
    s, _ = scroll(8, 12, 90, [("l", 6, 0.0, -0.04), ("s", 4.4, 1.3, 1.15, -1)], swell(0.4, 1.3, 0.6, 0.5), 1.3); b += s
    b += path(leaf(12.5, 12.5, 45, 9, 2.4, 0.0))
    return 28, 28, G(b) + gem(8.4, 8.4, 4.2, bezel=1.3) + sparkle(6, 5.8, 3.8, thin=0.22)


# ------------------------------------------------------------------ the crown (140 x 100 box)
def crown_art():
    o = []
    o.append('<path d="M16,74 L8,36 Q24,54 40,54 L46,22 Q53,44 61,50 L70,9 L79,50 Q87,44 94,22 L100,54 Q116,54 132,36 L124,74 Z" fill="url(#chrH)" stroke="%s" stroke-width="1.8" stroke-linejoin="round"/>' % DARK)
    o.append('<path d="M13,43 Q25,57 41,58 L46.5,30" stroke="#FFFFFF" stroke-width="1.4" fill="none" opacity=".75" stroke-linejoin="round" stroke-linecap="round"/>')
    o.append('<rect x="12" y="72" width="116" height="20" rx="6" fill="url(#chrH)" stroke="%s" stroke-width="1.8"/>' % DARK)
    o.append('<rect x="17" y="76.5" width="106" height="11" rx="4" fill="#2A0A62" stroke="%s" stroke-width=".8"/>' % DARK)
    for x in (30, 50, 90, 110):
        o.append(roundgem(x, 82, 3.4, bezel=1.0))
    o.append(gem(70, 82, 7, 5.6, bezel=1.4))
    for x, y, r in ((8, 34, 4.2), (46, 20, 4.6), (94, 20, 4.6), (132, 34, 4.2), (70, 8, 4.8)):
        o.append(roundgem(x, y, r, bezel=1.3))
    o.append(gem(70, 42, 7.5, 11, bezel=1.8))
    o.append(gem(34, 61, 4.5, 6, bezel=1.2))
    o.append(gem(106, 61, 4.5, 6, bezel=1.2))
    return "".join(o)


def crown_small(cx, by, w):
    """a simpler five-point crown for very small sizes: cx = centre, by = bottom, w = width"""
    k = w / 124.0
    o = ['<g transform="translate(%s,%s) scale(%s) translate(-70,-92)">' % (f(cx), f(by), f(k))]
    o.append('<path d="M16,74 L8,34 Q24,54 40,54 L46,20 Q53,44 61,50 L70,6 L79,50 Q87,44 94,20 L100,54 Q116,54 132,34 L124,74 Z" fill="url(#chrV)" stroke="%s" stroke-width="5" stroke-linejoin="round"/>' % DARK)
    o.append('<rect x="12" y="70" width="116" height="22" rx="6" fill="url(#chrV)" stroke="%s" stroke-width="5"/>' % DARK)
    for x, y, r in ((8, 32, 8), (46, 18, 8), (94, 18, 8), (132, 32, 8), (70, 6, 9)):
        o.append('<circle cx="%s" cy="%s" r="%s" fill="#FFFFFF" stroke="%s" stroke-width="4"/>' % (x, y, r, DARK))
    o.append('<circle cx="70" cy="81" r="8" fill="#8B3DF0" stroke="%s" stroke-width="3"/>' % DARK)
    for x in (36, 104):
        o.append('<circle cx="%s" cy="81" r="6" fill="#B274FF" stroke="%s" stroke-width="3"/>' % (x, DARK))
    o.append("</g>")
    return "".join(o)


def crown():
    """the crown that leads the Outcome bar (28 x 20)"""
    return 28, 20, '<g transform="scale(0.2)">%s</g>' % crown_art() + sparkle(21.5, 4.6, 3.6, thin=0.22)


# ------------------------------------------------------------------ the plumed hat
HAT_TILT = -10


def hat_art(small=False, sparkles=True):
    """A wide, flat-brimmed hat with a tall crown and one ostrich plume, drawn loose round a 240 x 200 box and tilted.
    The plume is pinned to the band at the back, rises beside the crown (never over it) and sweeps back out past the
    brim to a curled tip: an S with a dark spine. small = the master for the header (about 34 px high): no hairline
    details, heavier lines, a bigger gem, a few fat barbs."""
    ow = 4.2 if small else 1.7          # the dark outline
    rw = 2.6 if small else 1.9          # the lilac rim light outside it
    E = lambda cx, cy, rx, ry: "M%s,%s A%s,%s 0 1 0 %s,%s A%s,%s 0 1 0 %s,%sZ" % (f(cx - rx), f(cy), f(rx), f(ry), f(cx + rx), f(cy), f(rx), f(ry), f(cx - rx), f(cy))
    top = E(120, 141, 122, 21)
    under = E(120, 149.5, 121, 22)
    crown_d = ("M64,131 C64,106 68,78 76,56 Q78,50.5 83.5,52.5 Q118,68 156,53.5 Q162.5,51 164,57 "
               "C171,80 176,106 176,131 C160,145 80,145 64,131Z")
    # the plume's spine: quill on the band, up beside the crown, back and out, and the tip curls under
    sp = through([(170, 127), (184, 108), (189, 86), (200, 63), (223, 47), (250, 45), (268, 57), (268, 75), (256, 82)])
    n = len(sp)
    wmax = 19.5 if small else 15.5
    def pw(t):
        if t < 0.1: return 2.6 if small else 1.7                       # the bare quill
        u = (t - 0.1) / 0.9
        body = math.sin(math.pi * min(1.0, u ** 0.72)) ** 0.55          # full early, held, then closing into the curl
        w = max(2.2, wmax * body * (1.0 if u < 0.62 else 1.0 - 0.55 * ((u - 0.62) / 0.38) ** 1.3))
        if not small and u > 0.04: w *= 1 + 0.085 * math.sin(u * 15 * 2 * math.pi)   # the scalloped edge of an ostrich feather
        return w
    plume_d = ribbon(sp, pw)
    o = []
    # 1. rim light: a lilac line round the whole silhouette, under everything
    rim = 'fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="round"' % (RIM, f((ow / 2 + rw) * 2))
    for d in (under, top, plume_d, crown_d):
        o.append(path(d, rim))
    edge = 'stroke="%s" stroke-width="%s" stroke-linejoin="round"' % (INK, f(ow))
    # 2. brim: the darker underside band first, then the top face, then one clean white line along the front lip
    o.append(path(under, 'fill="url(#brimUnder)" ' + edge))
    o.append(path(top, 'fill="url(#brimTop)" ' + edge))
    lip = [(120 + 117.5 * math.cos(math.radians(a)), 141 + 17.6 * math.sin(math.radians(a))) for a in range(22, 152, 3)]
    o.append(path(line(lip), 'fill="none" stroke="#FFFFFF" stroke-width="%s" stroke-linecap="round"' % f(4.0 if small else 2.0)))
    o.append('<ellipse cx="119" cy="136" rx="76" ry="12.5" fill="%s" opacity=".5"/>' % INK)
    # 3. the crown, whole: tall and tapered, one saddle across the top, one dark crease
    o.append(path(crown_d, 'fill="url(#velvet)" ' + edge))
    o.append(path("M82,53 Q118,69 158,54 Q135,77 114,77 Q111,97 116,111 Q101,95 103,74 Q90,66 82,53Z", 'fill="%s" opacity=".88"' % INK))
    o.append(path("M73,80 C69.5,96 69,111 70,124", 'fill="none" stroke="#FFFFFF" stroke-width="%s" stroke-linecap="round" opacity=".6"' % f(5.0 if small else 3.2)))
    if not small:
        o.append(path("M167,80 C171.5,98 173,113 172,126", 'fill="none" stroke="%s" stroke-width="4" stroke-linecap="round" opacity=".35"' % INK))
        o.append(path("M86,55.5 Q118,70 155,56.5", 'fill="none" stroke="#E6D4FF" stroke-width="1.1" stroke-linecap="round" opacity=".8"'))
    # 4. the band, piped in lilac
    o.append(path("M64.6,113 C82,127 158,127 175.4,113 C176,119 176,125 176,131 C160,145 80,145 64,131 C64,125 64,119 64.6,113Z", 'fill="%s" ' % INK + edge))
    o.append(path("M65.2,115 C82,129 158,129 174.8,115", 'fill="none" stroke="#E6D4FF" stroke-width="%s"' % f(3.6 if small else 1.9)))
    if not small:
        o.append(path("M65,129.5 C81,143 159,143 175,129.5", 'fill="none" stroke="#C77DFF" stroke-width="1.7"'))
    # 5. the plume, beside the crown: pale vane, dark outline, a dark spine and barbs raked towards the tip
    o.append(path(plume_d, 'fill="url(#%s)" ' % ("plumeS" if small else "plume") + edge))
    L, R = sides(sp, pw)
    barbs = ""
    i0, i1 = int(n * 0.16), int(n * 0.93)
    for i in range(i0, i1, max(1, (i1 - i0) // (6 if small else 26))):
        back = sp[max(0, i - int(n * 0.04))]
        for side in (L, R):
            e = side[i]
            barbs += "M%.2f,%.2f Q%.2f,%.2f %.2f,%.2f " % (back[0], back[1], (sp[i][0] + e[0]) / 2, (sp[i][1] + e[1]) / 2, back[0] + (e[0] - back[0]) * 0.84, back[1] + (e[1] - back[1]) * 0.84)
    o.append(path(barbs, 'fill="none" stroke="%s" stroke-width="%s" stroke-linecap="round" opacity="%s"' % ("#8A4FF0", f(2.4 if small else 0.9), ".8" if small else ".65")))
    o.append(path(line(sp[:int(n * 0.95)]), 'fill="none" stroke="%s" stroke-width="%s" stroke-linecap="round"' % ("#5B25BE", f(3.6 if small else 1.7))))
    # the quill's chrome clasp where the plume is pinned to the band
    o.append(path("M163.5,130 L166.5,116 Q171,112 175.5,116 L176,129.5 Q169.5,134.5 163.5,130Z", 'fill="url(#chrD)" ' + edge))
    # 6. the amethyst on the band, and its sparkle
    g = 1.55 if small else 1.0
    o.append(gem(100, 130.5, 8.6 * g, 10 * g, bezel=2.4 * g))
    if sparkles:
        o.append(sparkle(90, 118, 15 if small else 10, thin=0.26 if small else 0.2))
        if not small:
            o.append(sparkle(sp[int(n * 0.58)][0] + 2, sp[int(n * 0.58)][1] - 9, 9))
            o.append(sparkle(34, 152, 6.5))
    return '<g transform="rotate(%s 120 120)">' % HAT_TILT + "".join(o) + "</g>"


def hat_header():
    """the hat in the crest band, 34 px high: the small-size master"""
    return ("fit", 34, hat_art(small=True), 0.5)


def emblem():
    """About page: the hat on its cane. The cane is one straight line behind the hat: the jewelled knob and the top of
    the shaft show above the crown on the left, the foot shows under the brim on the right. The one warm glint in
    the whole set is on the cane's knob."""
    x1, y1, x2, y2 = 22, 30, 246, 208
    L = math.hypot(x2 - x1, y2 - y1); A = math.degrees(math.atan2(y2 - y1, x2 - x1))
    rim = 'fill="none" stroke="%s" stroke-width="5.4"' % RIM
    cane = ('<g transform="translate(%s,%s) rotate(%.2f)">' % (x1, y1, A)
            + '<rect x="0" y="-4.8" width="%.1f" height="9.6" rx="4.8" %s/>' % (L, rim)
            + '<rect x="0" y="-4.8" width="%.1f" height="9.6" rx="4.8" fill="url(#chrH)" stroke="%s" stroke-width="1.7"/>' % (L, INK)
            + '<rect x="%.1f" y="-5.6" width="22" height="11.2" rx="2.4" fill="url(#velvet)" stroke="%s" stroke-width="1.7"/>' % (L - 23, INK)
            + '<rect x="%.1f" y="-6.6" width="4.5" height="13.2" rx="1.6" fill="url(#chrH)" stroke="%s" stroke-width="1.5"/>' % (L - 28, INK)
            + '<rect x="13" y="-7" width="8" height="14" rx="1.8" fill="url(#chrH)" stroke="%s" stroke-width="1.5"/>' % INK
            + '<rect x="24" y="-6.6" width="4" height="13.2" rx="1.6" fill="url(#chrH)" stroke="%s" stroke-width="1.5"/>' % INK
            + "</g>"
            + '<circle cx="%s" cy="%s" r="19.5" %s/>' % (x1, y1, rim)
            + roundgem(x1, y1, 14.5, bezel=3.4, glint="#FFD9A8")
            + sparkle(x1 - 7, y1 - 9, 12))
    return ("fit", 0, cane + hat_art(), 1.0, 128)


# ------------------------------------------------------------------ the crest band
def flourish_h(x0, y, ln, sign=1, k=1.0):
    """a horizontal penman's flourish from x0 running sign-ward: stem, spiral end and a counter curl"""
    def m(p): return [(x0 + sign * (q[0]), y + q[1]) for q in p]
    b = ""
    s, _ = scroll(0, 0, 0, [("l", ln * 0.55, 0.0, -0.01), ("s", 6.2 * k, 1.5 * k, 1.3, -1)], swell(0.35, 1.25 * k, 0.6, 0.6), 1.35 * k, m); b += s
    s, _ = scroll(ln * 0.18, 0.3, 6, [("l", ln * 0.3, 0.0, 0.04), ("s", 4.4 * k, 1.2 * k, 1.1, 1)], swell(0.3, 0.95 * k, 0.5, 0.6), 1.1 * k, m); b += s
    return b


def crest_flourish():
    """the flourish that closes the wordmark on the right (44 x 34); the left one is its mirror"""
    return 44, 34, G(flourish_h(9, 18.5, 34, 1)) + gem(5.2, 18.5, 2.5, 2.5, 0.9)


def word(txt, anchor):
    """half of the wordmark, baked: the panel cannot rely on a font being there (92 x 34)"""
    W = 92
    x = W - 1 if anchor == "end" else 3
    t = ('<text x="%s" y="23.4" text-anchor="%s" font-family="Didot, \'Bodoni 72\', \'Times New Roman\', serif" font-size="15" font-weight="700" '
         'letter-spacing="3.6" %%s>%s</text>' % (x, anchor, txt))
    # the tracking adds a gap after the last letter: an end-anchored word is nudged back by it
    dx = 3.6 if anchor == "end" else 0
    body = '<g transform="translate(%s,0)">' % dx
    body += t % ('fill="none" stroke="%s" stroke-width="2.2" stroke-linejoin="round" opacity=".9"' % DARK)
    body += t % 'fill="url(#chrV)"'
    body += "</g>"
    return W, 34, body


# ------------------------------------------------------------------ section bars, page title
def bar_gem():
    """the lozenge that leads a section title (20 x 20)"""
    b = path(leaf(10, 10, 180, 9, 2.0, 0)) + path(leaf(10, 10, 0, 9, 2.0, 0))
    return 20, 20, G(b, 0.3) + gem(10, 10, 4.2, 5.6, 1.2) + sparkle(7.4, 5.6, 3.6, thin=0.22)


def bar_end():
    """the curl that ends a section rule (46 x 22); the rule joins it at the left, mid height. Fine lines."""
    b = ""
    s, _ = scroll(0, 11, 0, [("l", 20, 0.0, -0.012), ("s", 4.6, 1.3, 1.3, -1)], swell(0.45, 1.05, 0.5, 0.6), 1.15); b += s
    s, _ = scroll(6, 11.2, 5, [("l", 9, 0.0, 0.05), ("s", 3.6, 1.1, 1.1, 1)], swell(0.3, 0.8, 0.45, 0.6), 0.95); b += s
    b += path(leaf(27, 11, 0, 11, 1.6, 0.0))
    return 46, 22, G(b, 0.3) + gem(41.6, 11, 2.0, 2.0, 0.9)


def title_swash():
    """the flourish in the empty space beside a page title (150 x 40): an amethyst between two S-scrolls"""
    W, H = 150, 40
    cx, cy = W / 2, 22.5
    b = ""
    for sign in (1, -1):
        def m(p, sign=sign): return [(cx + sign * q[0], cy + q[1]) for q in p]
        s, _ = scroll(9, 0, 0, [("l", 26, 0.0, -0.02), ("l", 10, -0.02, -0.05), ("s", 8.2, 1.8, 1.35, -1)], swell(0.5, 1.8, 0.8, 0.6), 1.9, m); b += s
        s, _ = scroll(16, 0.4, 8, [("l", 16, 0.0, 0.05), ("s", 6.2, 1.5, 1.25, 1)], swell(0.35, 1.2, 0.6, 0.6), 1.45, m); b += s
        s, _ = scroll(44, -3.2, -6, [("l", 16, 0.0, 0.02), ("l", 7, 0.02, 0.2)], swell(0.3, 0.8, 0.25, 0.5), None, m); b += s
        b += path(leaf(cx + sign * 26, cy - 1.0, -38 if sign > 0 else 218, 8, 2.0, 0.2 * sign * -1))
    return W, H, G(b) + gem(cx, cy, 5.0, 7.0, 1.5) + gem(cx - 11.5, cy, 1.7, 1.7, 0.8) + gem(cx + 11.5, cy, 1.7, 1.7, 0.8) + sparkle(cx - 2.6, cy - 6.4, 5, thin=0.22)


def face_ring():
    """footer face badge: a chrome ring under a small tilted crown (34 x 34); the face is a 21 px circle centred at 17,21.5"""
    cx, cy, r = 17, 21.5, 10.5
    body = ('<circle cx="%s" cy="%s" r="%s" fill="none" stroke="%s" stroke-width="3.1"/>' % (cx, cy, r + 0.9, DARK)
            + '<circle cx="%s" cy="%s" r="%s" fill="none" stroke="url(#chrD)" stroke-width="2.1"/>' % (cx, cy, r + 0.9))
    body += '<g transform="rotate(-12 %s %s)">%s</g>' % (cx, cy, crown_small(cx, 11.2, 15.5))
    return 34, 34, body


# ------------------------------------------------------------------ About: the face in a jewelled chrome ring under a crown, on its name plate
def about_hero():
    """drawn in a 240 x 270 box, shown at 144 x 162; the face is a circle of radius 85 centred at 120,128"""
    h = []
    cx, cy, R = 120, 128, 92
    h.append('<circle cx="%d" cy="%d" r="%d" fill="none" stroke="%s" stroke-width="22"/>' % (cx, cy, R, DARK))
    h.append('<circle cx="%d" cy="%d" r="%d" fill="none" stroke="url(#chrD)" stroke-width="19"/>' % (cx, cy, R))
    h.append('<circle cx="%d" cy="%d" r="%s" fill="none" stroke="#3B1190" stroke-width="5.5"/>' % (cx, cy, R))
    h.append('<circle cx="%d" cy="%d" r="%s" fill="none" stroke="#FFFFFF" stroke-width="1.2" opacity=".8"/>' % (cx, cy, R + 7.4))
    h.append('<circle cx="%d" cy="%d" r="%s" fill="none" stroke="#F1E2FF" stroke-width="1" opacity=".7"/>' % (cx, cy, R - 7.6))
    for a in (-150, -30, 150, 30, 180, 0):
        h.append(roundgem(cx + R * math.cos(math.radians(a)), cy + R * math.sin(math.radians(a)), 4.2, bezel=1.4))
    h.append('<g transform="translate(%s,0) scale(0.78)">%s</g>' % (f(120 - 70 * 0.78), crown_art()))
    # the name plate
    h.append('<path d="M34,212 C44,212 46,206 56,206 H184 C194,206 196,212 206,212 C214,212 222,220 222,232 C222,244 214,252 206,252 C196,252 194,258 184,258 '
             'H56 C46,258 44,252 34,252 C26,252 18,244 18,232 C18,220 26,212 34,212 Z" fill="url(#chrH)" stroke="%s" stroke-width="2" stroke-linejoin="round"/>' % DARK)
    h.append('<path d="M37,217 C46,217 49,211 57,211 H183 C191,211 194,217 203,217 C210,217 216,223 216,232 C216,241 210,247 203,247 C194,247 191,253 183,253 '
             'H57 C49,253 46,247 37,247 C30,247 24,241 24,232 C24,223 30,217 37,217 Z" fill="url(#plate)" stroke="%s" stroke-width="1.2" stroke-linejoin="round"/>' % DARK)
    h.append('<text x="121" y="244" text-anchor="middle" font-family="\'Bodoni 72\',Didot,\'Times New Roman\',serif" font-weight="bold" font-size="34" letter-spacing="2" '
             'fill="url(#chrV)" stroke="%s" stroke-width="1.1" paint-order="stroke">DADDY</text>' % DARK)
    h.append(gem(36, 232, 5.5, 7.5, bezel=1.4))
    h.append(gem(204, 232, 5.5, 7.5, bezel=1.4))
    h.append(gem(120, 259, 5, 5, bezel=1.3))
    for x, y, r in ((44, 70, 13), (202, 96, 10), (28, 150, 8), (196, 188, 12), (62, 208, 7), (90, 30, 9)):
        h.append(sparkle(x, y, r))
    return ("box", 144, 162, "".join(h), (0, 0, 240, 270))


PIECES = {
    "corner-tl": corner_top,
    "corner-tr": lambda: mirror(*corner_top()),
    "corner-s-tl": corner_small,
    "corner-s-tr": lambda: mirror(*corner_small()),
    "corner-s-bl": lambda: flip(*corner_small()),
    "corner-s-br": lambda: mirror(*flip(*corner_small())),
    "crest-flourish-l": lambda: mirror(*crest_flourish()),
    "crest-flourish-r": crest_flourish,
    "word-purple": lambda: word("PURPLE", "end"),
    "word-daddy": lambda: word("DADDY", "start"),
    "hat-header": hat_header,
    "crown": crown,
    "bar-gem": bar_gem,
    "bar-end": bar_end,
    "title-swash": title_swash,
    "face-ring": face_ring,
    "about-hero": about_hero,
    "about-emblem": emblem,
}


# the box round everything that is not transparent, in the drawing's own units (the page holds one 600 x 600 svg)
INK_BOX = """
const el = document.querySelector('svg'), K = 3;
const img = new Image();
await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(el)); });
const c = document.createElement('canvas'); c.width = 600 * K; c.height = 600 * K;
const g = c.getContext('2d'); g.drawImage(img, 0, 0, 600 * K, 600 * K);
const d = g.getImageData(0, 0, c.width, c.height).data;
let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
return [x0 / K, y0 / K, (x1 - x0 + 1) / K, (y1 - y0 + 1) / K];
"""


def main(only=None):
    sys.path.insert(0, os.path.join(ROOT, "demo", "walkthrough"))
    from cdp import Browser
    os.makedirs(SRC, exist_ok=True)
    prof = os.path.join(SRC, ".chrome")
    br = Browser(port=9468, profile=prof)
    page = os.path.join(SRC, "_r.html")
    def show(src, w, h):
        open(page, "w").write('<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden;line-height:0"><style>svg{display:block}</style>' + src + "</body></html>")
        br.call("Emulation.setDeviceMetricsOverride", width=max(200, int(math.ceil(w))), height=max(200, int(math.ceil(h))), deviceScaleFactor=2, mobile=False)
        br.goto("file://" + page)
    try:
        br.call("Emulation.setDefaultBackgroundColorOverride", color={"r": 0, "g": 0, "b": 0, "a": 0})
        for name, fn in PIECES.items():
            if only and name not in only: continue
            p = fn()
            if p[0] == "fit":
                # drawn loose in a big box: the ink is measured on a canvas, and the picture is cut to it (plus a hair of air)
                h, body, pad = p[1], p[2], p[3]
                show(svg(600, 600, '<g id="fit" transform="translate(150,150)">' + body + "</g>"), 600, 600)
                x, y, bw, bh = br.js(INK_BOX)
                x -= pad; y -= pad; bw += pad * 2; bh += pad * 2
                if len(p) > 4: w = p[4]; h = int(math.ceil(w * bh / bw))
                else: w = int(math.ceil(h * bw / bh))
                src = svg(w, h, '<g transform="translate(150,150)">' + body + "</g>", (x, y, bw, bh))
            elif p[0] == "box":
                w, h, src = p[1], p[2], svg(p[1], p[2], p[3], p[4])
            else:
                w, h, body = p
                src = svg(w, h, body)
            open(os.path.join(SRC, name + ".svg"), "w").write(src)
            show(src, w, h)
            r = br.call("Page.captureScreenshot", format="png", clip={"x": 0, "y": 0, "width": w, "height": h, "scale": 1})
            open(os.path.join(HERE, name + ".png"), "wb").write(base64.b64decode(r["data"]))
            print("%-18s %4d x %-4d px   %s x %s rem" % (name, w, h, f(w / 16.0), f(h / 16.0)))
        os.remove(page)
        if not only:
            # the face for the About ring, from the 512 px master (the panel never loads that one)
            import subprocess
            subprocess.check_call(["sips", "-Z", "256", os.path.join(ROOT, "icons", "face-512.png"), "--out", os.path.join(HERE, "face-256.png")], stdout=subprocess.DEVNULL)
    finally:
        br.close()
        time.sleep(0.3)
        shutil.rmtree(prof, ignore_errors=True)


if __name__ == "__main__":
    main(set(sys.argv[1:]) or None)
