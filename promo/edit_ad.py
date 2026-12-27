"""Apple-ad style 32 s promo (v3): bright studio product shots, sunny in-engine
gameplay, kinetic bold typography, color tiles, device mockups, original
upbeat score (score_v3.wav). 1920x1080 @ 30 fps.

Usage:
  python promo/edit_ad.py --preview 0.6 2.6 3.6 7.6 10.8 12.6 14.6 17.2 20.2 24.2 28.2
  python promo/edit_ad.py
"""
import math
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H, FPS = 1920, 1080, 30
DUR = 32.0
TOTAL = int(DUR * FPS)
FF = r"D:/WorkBuddy/_cache/bin/ffmpeg.exe"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "promo", "raw")
OUT = os.path.join(ROOT, "promo")
PREVIEW_DIR = os.path.join(OUT, "ad_preview")

FONT_SC = r"C:/Windows/Fonts/NotoSansSC-VF.ttf"

# palette (sRGB 0..255)
INK = (29, 29, 31)
GRAY = (110, 110, 115)
WHITE = (245, 245, 247)
PURE = (255, 255, 255)
BLUE = (0, 113, 227)
T_BLUE = (10, 124, 255)
T_CORAL = (255, 107, 87)
T_YELLOW = (255, 208, 64)
T_MINT = (104, 224, 196)

_fc = {}


def font_sc(weight, size):
    k = (weight, size)
    if k not in _fc:
        f = ImageFont.truetype(FONT_SC, size)
        f.set_variation_by_name(weight)
        _fc[k] = f
    return _fc[k]


def tracked_w(text, font, tracking):
    return sum(font.getlength(ch) for ch in text) + tracking * max(0, len(text) - 1)


def draw_tracked(d, x, y, text, font, fill, tracking=0.0):
    for ch in text:
        d.text((x, y), ch, font=font, fill=fill)
        x += font.getlength(ch) + tracking
    return x


class Sprite:
    def __init__(self, img):
        arr = np.asarray(img.convert("RGBA"), dtype=np.float32)
        self.rgb = arr[..., :3].copy()
        self.alpha = arr[..., 3:4].copy() / 255.0
        self.w = img.width
        self.h = img.height


def text_sprite(text, font, color, tracking=0.0, pad=10):
    w = int(math.ceil(tracked_w(text, font, tracking))) + pad * 2
    h = int(font.size * 1.42) + pad * 2
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    draw_tracked(d, pad, pad * 0.6, text, font, color, tracking)
    return Sprite(img)


def rounded_rgba(w, h, r, fill, ss=2):
    im = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
    ImageDraw.Draw(im).rounded_rectangle((0, 0, w * ss - 1, h * ss - 1), radius=r * ss, fill=fill)
    return im.resize((w, h), Image.LANCZOS)


def card_sprite(w, h, r, fill, items):
    """items: list of (text, font, fill, x, y, tracking) drawn on rounded card."""
    base = rounded_rgba(w, h, r, fill)
    d = ImageDraw.Draw(base)
    for (text, font, col, x, y, tr) in items:
        draw_tracked(d, x, y, text, font, col, tr)
    return Sprite(base)


def pill_sprite(text, font, bg, fg, pad_x=36, h=76, r=38, dot=None, tracking=1.5):
    tw = tracked_w(text, font, tracking)
    extra = 0
    if dot is not None:
        extra = 22 + 14
    w = int(math.ceil(tw + pad_x * 2 + extra))
    base = rounded_rgba(w, h, r, bg)
    d = ImageDraw.Draw(base)
    x = pad_x
    if dot is not None:
        cy = h / 2
        d.ellipse((x, cy - 9, x + 18, cy + 9), fill=dot)
        x += 22 + 14
    # vertical center using font bbox
    bbox = font.getbbox("国")
    th = bbox[3] - bbox[1]
    ty = (h - th) / 2 - bbox[1] + 1
    draw_tracked(d, x, ty, text, font, fg, tracking)
    return Sprite(base)


def paste(f, sp, x, y, op=1.0, anchor="lt"):
    if op <= 0.002:
        return
    if anchor == "ct":
        x -= sp.w / 2.0
        y -= sp.h / 2.0
    x0 = int(round(x))
    y0 = int(round(y))
    x1, y1 = x0 + sp.w, y0 + sp.h
    cx0, cy0 = max(0, x0), max(0, y0)
    cx1, cy1 = min(W, x1), min(H, y1)
    if cx1 <= cx0 or cy1 <= cy0:
        return
    sx0, sy0 = cx0 - x0, cy0 - y0
    sx1, sy1 = sx0 + (cx1 - cx0), sy0 + (cy1 - cy0)
    reg = f[cy0:cy1, cx0:cx1]
    a = sp.alpha[sy0:sy1, sx0:sx1] * op
    reg *= 1.0 - a
    reg += sp.rgb[sy0:sy1, sx0:sx1] * a


def canvas_bg(color):
    f = np.empty((H, W, 3), dtype=np.float32)
    f[:, :] = np.array(color, dtype=np.float32)
    return f


def ease_out(u):
    u = min(1.0, max(0.0, u))
    return 1.0 - (1.0 - u) ** 3


def ease_io(u):
    u = min(1.0, max(0.0, u))
    return u * u * (3 - 2 * u)


def ease_back(u):
    u = min(1.0, max(0.0, u))
    c1 = 1.25
    c3 = c1 + 1.0
    return 1.0 + c3 * (u - 1) ** 3 + c1 * (u - 1) ** 2


def appear(t, t0, dur=0.22, slide=28.0):
    if t < t0:
        return 0.0, slide
    u = (t - t0) / dur
    e = ease_out(u)
    return e, slide * (1.0 - e)


# ------------------------------------------------------------------ video decode
class ClipReader:
    def __init__(self, take, src, dur, speed=1.0, fps=FPS):
        self.frames = int(round(dur * fps)) + 3
        src_len = dur * speed + 0.25
        vf = f"setpts=(PTS-STARTPTS)/{speed:.4f},fps={fps},scale={W}:{H}:flags=lanczos"
        cmd = [FF, "-hide_banner", "-loglevel", "error", "-ss", f"{src:.3f}", "-t", f"{src_len:.3f}",
               "-i", os.path.join(RAW, take + ".avi"), "-vf", vf, "-frames:v", str(self.frames),
               "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
        self.p = subprocess.Popen(cmd, stdout=subprocess.PIPE, bufsize=10 ** 8)
        self.nb = W * H * 3

    def next(self):
        buf = self.p.stdout.read(self.nb)
        if len(buf) < self.nb:
            # pad with last/black
            buf = buf + b"\x00" * (self.nb - len(buf))
        return np.frombuffer(buf, dtype=np.uint8).reshape(H, W, 3)

    def close(self):
        try:
            self.p.stdout.close()
            self.p.kill()
        except Exception:
            pass


class StudioRange:
    """Studio footage (60 fps source) sampled at 30 fps, output as float frames composited on flat color."""
    def __init__(self, color, src, dur, cx, cy, scale):
        self.color = color
        self.cx, self.cy, self.scale = cx, cy, scale
        self.reader = ClipReader("s_" + color, src, dur, 1.0)
        self.bg = STUDIO_RGB[color]
        self.tw, self.th = int(round(W * scale)), int(round(H * scale))
        self.ox = int(round(cx - W * 0.5 * scale))
        self.oy = int(round(cy - H * 0.5 * scale))

    def next(self, frame):
        raw = self.reader.next()
        frame[:, :] = self.bg
        im = Image.fromarray(raw).resize((self.tw, self.th), Image.BILINEAR)
        arr = np.asarray(im, dtype=np.float32)
        x0, y0 = max(0, self.ox), max(0, self.oy)
        x1, y1 = min(W, self.ox + self.tw), min(H, self.oy + self.th)
        if x1 > x0 and y1 > y0:
            frame[y0:y1, x0:x1] = arr[y0 - self.oy:y1 - self.oy, x0 - self.ox:x1 - self.ox]

    def close(self):
        self.reader.close()


def sample_studio_rgb(color):
    cmd = [FF, "-hide_banner", "-loglevel", "error", "-ss", "0.5", "-i", os.path.join(RAW, "s_" + color + ".avi"),
           "-frames:v", "1", "-vf", "scale=64:36", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    raw = subprocess.check_output(cmd)
    arr = np.frombuffer(raw[:64 * 36 * 3], dtype=np.uint8).reshape(36, 64, 3)
    px = arr[2, 2].astype(np.float32)
    return px


STUDIO_RGB = {c: sample_studio_rgb(c) for c in ("blue", "coral", "yellow", "mint")}


# ------------------------------------------------------------------ sprites
def build_sprites():
    S = {}
    # ---- hook card 1: 没有发动机。
    f_big = font_sc("Black", 204)
    S["h1_w1"] = text_sprite("没有", f_big, INK, 6.0)
    S["h1_w2"] = text_sprite("发动机", f_big, INK, 6.0)
    S["h1_dot"] = text_sprite("。", f_big, INK, 0.0)
    # underline bar sized to w2
    barm = Image.new("RGBA", (S["h1_w2"].w - 20, 26), (0, 0, 0, 0))
    ImageDraw.Draw(barm).rounded_rectangle((0, 0, S["h1_w2"].w - 21, 25), radius=13, fill=BLUE + (255,))
    S["h1_bar"] = Sprite(barm)

    # ---- hook card 2: 只有[风]。
    f_big2 = font_sc("Black", 232)
    S["h2_w1"] = text_sprite("只有", f_big2, INK, 8.0)
    S["h2_feng"] = text_sprite("风", f_big2, PURE, 0.0)
    S["h2_dot"] = text_sprite("。", f_big2, INK, 0.0)
    fw = int(S["h2_feng"].w * 0.80)
    fh = int(S["h2_feng"].h * 0.88)
    S["h2_box"] = (fw, fh)
    f_small = font_sc("Medium", 42)
    S["h2_sub"] = text_sprite("无动力帆船  ·  0 L 燃油", f_small, GRAY, 3.0)

    # ---- studio cards
    f_st = font_sc("Black", 124)
    S["st"] = {
        "blue": (text_sprite("船，很小。", f_st, PURE, 4.0), PURE),
        "coral": (text_sprite("海，很大。", f_st, INK, 4.0), INK),
        "yellow": (text_sprite("风，很自由。", f_st, INK, 4.0), INK),
        "mint": (text_sprite("它，听你的。", f_st, INK, 4.0), INK),
    }
    f_st_tag = font_sc("Medium", 34)
    S["st_tag"] = {
        "blue": text_sprite("OPTIMIST  ·  3.5 m²", f_st_tag, (255, 255, 255, 225), 4.0),
        "coral": text_sprite("OPTIMIST  ·  3.5 m²", f_st_tag, (29, 29, 31, 200), 4.0),
        "yellow": text_sprite("OPTIMIST  ·  3.5 m²", f_st_tag, (29, 29, 31, 200), 4.0),
        "mint": text_sprite("OPTIMIST  ·  3.5 m²", f_st_tag, (29, 29, 31, 200), 4.0),
    }

    # ---- day montage overlay
    f_m = font_sc("Black", 122)
    S["m_text"] = text_sprite("真的海。", f_m, PURE, 6.0)

    # ---- number card
    S["n6"] = text_sprite("6", font_sc("Black", 440), BLUE, 0.0)
    S["n_line"] = text_sprite("道涌浪", font_sc("Black", 168), INK, 6.0)
    S["n_sub"] = text_sprite("实时叠加，每一次都不一样。", font_sc("Medium", 50), GRAY, 1.5)

    # ---- pills
    f_pill = font_sc("Bold", 46)
    p1 = pill_sprite("自动调帆", f_pill, PURE + (247,), INK + (255,), dot=T_BLUE)
    p2 = pill_sprite("自动压舷", f_pill, PURE + (247,), INK + (255,), dot=T_CORAL)
    p3 = pill_sprite("也可以全手动", f_pill, INK + (245,), PURE + (255,), dot=T_MINT)
    S["pills"] = [p1, p2, p3]

    # ---- tiles
    S["tile_head"] = text_sprite("小艇，大本事。", font_sc("Black", 70), INK, 4.0)
    tb = font_sc("Black", 102)
    ts = font_sc("Medium", 40)
    tw, th, r = 848, 392, 40
    S["tiles"] = [
        card_sprite(tw, th, r, T_BLUE + (255,), [
            ("4 个机位", tb, PURE + (255,), 56, 92, 2.0),
            ("追尾 · 俯视战术 · 舵手 · 电影", ts, (255, 255, 255, 235), 58, 248, 1.0),
        ]),
        card_sprite(tw, th, r, T_CORAL + (255,), [
            ("真实物理", tb, INK + (255,), 56, 92, 2.0),
            ("升力 · 横倾 · 压舷 · 浮力", ts, (29, 29, 31, 205), 58, 248, 1.0),
        ]),
        card_sprite(tw, th, r, T_YELLOW + (255,), [
            ("风，会移动", tb, INK + (255,), 56, 92, 2.0),
            ("阵风团顺风漂移 · 航向慢摆", ts, (29, 29, 31, 205), 58, 248, 1.0),
        ]),
        card_sprite(tw, th, r, T_MINT + (255,), [
            ("电脑 + 手机", tb, INK + (255,), 56, 92, 2.0),
            ("Vulkan / Mobile · 实机 60 fps", ts, (29, 29, 31, 205), 58, 248, 1.0),
        ]),
    ]

    # ---- devices
    S["dev_head"] = text_sprite("电脑。手机。", font_sc("Black", 104), INK, 5.0)
    S["dev_sub"] = text_sprite("同一条航线，都能乘风。", font_sc("Bold", 48), GRAY, 1.5)
    LAP = dict(x=198, y=300, w=1064, h=596, r=28, bez=16)
    PH = dict(x=1342, y=252, w=380, h=704, r=54, bez=16)
    S["dev_lap"] = LAP
    S["dev_ph"] = PH
    # laptop bezel w/ shadow baked as one sprite (shadow behind)
    S["lap_bezel"] = make_device_bezel(LAP["w"], LAP["h"], LAP["r"], LAP["bez"])
    S["ph_bezel"] = make_device_bezel(PH["w"], PH["h"], PH["r"], PH["bez"])
    S["lap_inner"] = (LAP["x"] + LAP["bez"], LAP["y"] + LAP["bez"], LAP["w"] - 2 * LAP["bez"], LAP["h"] - 2 * LAP["bez"])
    S["ph_inner"] = (PH["x"] + PH["bez"], PH["y"] + PH["bez"], PH["w"] - 2 * PH["bez"], PH["h"] - 2 * PH["bez"])
    # notch bar
    nw, nh = 96, 24
    nimg = rounded_rgba(nw, nh, 12, INK + (255,))
    S["notch"] = Sprite(nimg)

    # ---- view chips
    f_chip = font_sc("Bold", 42)
    S["chips"] = {
        "top": pill_sprite("俯视战术", f_chip, PURE + (245,), INK + (255,), dot=T_BLUE, pad_x=40, h=78, r=39),
        "hero": pill_sprite("低机位追尾", f_chip, PURE + (245,), INK + (255,), dot=T_CORAL, pad_x=40, h=78, r=39),
        "helm": pill_sprite("舵手视角", f_chip, PURE + (245,), INK + (255,), dot=T_YELLOW, pad_x=40, h=78, r=39),
        "cine": pill_sprite("环绕镜头", f_chip, PURE + (245,), INK + (255,), dot=T_MINT, pad_x=40, h=78, r=39),
    }

    # ---- brand studio card
    S["brand_title"] = text_sprite("逐风 · 浮山湾", font_sc("Black", 148), PURE, 8.0)
    S["brand_sub"] = text_sprite("写实 3D 无动力帆船模拟", font_sc("Medium", 48), (255, 255, 255, 240), 3.0)
    rule = Image.new("RGBA", (150, 10), (0, 0, 0, 0))
    ImageDraw.Draw(rule).rounded_rectangle((0, 2, 149, 7), radius=3, fill=(255, 255, 255, 235))
    S["brand_rule"] = Sprite(rule)

    # ---- end card
    S["end_title"] = text_sprite("逐风 · 浮山湾", font_sc("Black", 142), INK, 8.0)
    S["end_tag"] = text_sprite("风，就够了。", font_sc("Medium", 58), GRAY, 3.0)
    S["end_btn"] = pill_sprite("Windows  ·  Android", font_sc("Bold", 42), BLUE + (255,), PURE + (255,), pad_x=48, h=92, r=46, tracking=2.0)
    S["end_foot"] = text_sprite("Godot 4.5 实机画面  ·  原创配乐", font_sc("Regular", 27), (140, 140, 146), 2.0)
    icon = Image.open(os.path.join(ROOT, "build", "icon-512.png")).convert("RGBA").resize((168, 168), Image.LANCZOS)
    mask = Image.new("L", (168, 168), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 167, 167), radius=38, fill=255)
    tile = Image.new("RGBA", (168, 168), (0, 0, 0, 0))
    tile.paste(icon, (0, 0), mask)
    S["end_icon"] = Sprite(tile)
    # soft shadow under icon
    sh = Image.new("RGBA", (220, 220), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((26, 34, 194, 194), radius=44, fill=(0, 0, 0, 70))
    sh = sh.filter(ImageFilter.GaussianBlur(16))
    S["end_icon_shadow"] = Sprite(sh)
    return S


def make_device_bezel(w, h, r, bez):
    # soft shadow
    pad = 70
    sh = Image.new("RGBA", (w + pad * 2, h + pad * 2), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((pad, pad + 26, pad + w, pad + h + 26), radius=r, fill=(0, 0, 0, 48))
    sh = sh.filter(ImageFilter.GaussianBlur(28))
    bezel = Image.new("RGBA", (w + pad * 2, h + pad * 2), (0, 0, 0, 0))
    bezel.alpha_composite(sh)
    # bezel body supersampled
    body = rounded_rgba(w, h, r, (24, 24, 27, 255), ss=2)
    bezel.alpha_composite(body, (pad, pad))
    # subtle rim
    d = ImageDraw.Draw(bezel)
    d.rounded_rectangle((pad, pad, pad + w - 1, pad + h - 1), radius=r, outline=(70, 70, 76, 160), width=2)
    sp = Sprite(bezel)
    sp.pad = pad
    return sp


def screen_mask(w, h, r):
    im = rounded_rgba(w, h, r, (255, 255, 255, 255), ss=2)
    return (np.asarray(im, dtype=np.float32)[..., 3:4] / 255.0).copy()


def draw_screen(f, raw, rect, radius, dy=0):
    x, y, w, h = rect
    y = int(round(y + dy))
    im = Image.fromarray(raw)
    scale = max(w / im.width, h / im.height)
    nw, nh = int(round(im.width * scale)), int(round(im.height * scale))
    im = im.resize((nw, nh), Image.BILINEAR)
    left = (nw - w) // 2
    top = (nh - h) // 2
    arr = np.asarray(im, dtype=np.float32)[top:top + h, left:left + w]
    m = screen_mask(w, h, radius)
    reg = f[y:y + h, x:x + w]
    reg[:] = reg * (1 - m) + arr * m


# ------------------------------------------------------------------ section players (stateful, called sequentially)
class SectionState:
    def __init__(self):
        self.reset()

    def reset(self):
        self.cur = None
        self.key = None


def open_studio(state, color, src, dur, cx, cy, scale):
    key = (color, round(src, 2))
    if state.key != key:
        if state.cur is not None:
            state.cur.close()
        state.cur = StudioRange(color, src, dur, cx, cy, scale)
        state.key = key


def open_day(state, take, src, dur, speed=1.0):
    key = (take, round(src, 2), speed)
    if state.key != key:
        if state.cur is not None:
            state.cur.close()
        state.cur = ClipReader(take, src, dur, speed)
        state.key = key


def build_players():
    P = {}
    for k in ("B", "C", "E", "G_lap", "G_ph", "H", "I"):
        P[k] = SectionState()
    return P


PLAYERS = build_players()


# ------------------------------------------------------------------ sections
def sec_hook(t, S):
    f = canvas_bg(WHITE)
    if t < 2.0:
        # 没有 发动机。
        w1, w2, dot = S["h1_w1"], S["h1_w2"], S["h1_dot"]
        gap = 4
        total = w1.w + gap + w2.w + dot.w - 30
        x0 = (W - total) / 2.0
        cy = 540
        op1, dy1 = appear(t, 0.10, 0.24, 36)
        op2, dy2 = appear(t, 0.62, 0.24, 36)
        op3, dy3 = appear(t, 1.10, 0.18, 14)
        paste(f, w1, x0 + 10, cy - w1.h / 2 + dy1, op1)
        x2 = x0 + w1.w - 20 + gap
        # underline sweep
        bu = ease_out((t - 1.00) / 0.34)
        if bu > 0.0:
            bar = S["h1_bar"]
            bw = max(1, int(bar.w * bu))
            sub = bar.rgb[:, :bw]
            suba = bar.alpha[:, :bw] * 1.0
            bx = int(x2 + 4)
            by = int(cy + w2.h / 2 - 72)
            if by + 26 <= H:
                reg = f[by:by + 26, bx:bx + bw]
                reg *= (1 - suba)
                reg += sub * suba
        paste(f, w2, x2, cy - w2.h / 2 + dy2, op2)
        paste(f, dot, x2 + w2.w - 26, cy - dot.h / 2 + dy3, op3)
    else:
        # 只有[风]。
        w1, feng, dot = S["h2_w1"], S["h2_feng"], S["h2_dot"]
        bxw, bxh = S["h2_box"]
        gap = 10
        total = w1.w + bxw + dot.w - 26
        x0 = (W - total) / 2.0
        cy = 510
        op1, dy1 = appear(t, 2.04, 0.16, 26)
        paste(f, w1, x0 + 8, cy - w1.h / 2 + dy1, op1)
        bx = x0 + w1.w - 14
        by = cy - bxh / 2 + 4
        pop = ease_back((t - 2.18) / 0.24)
        if t >= 2.18:
            bw = int(bxw * min(1.06, pop))
            bh = int(bxh * min(1.06, pop))
            box = rounded_rgba(max(4, bw), max(4, bh), int(54 * min(1.06, pop)), BLUE + (255,))
            sp = Sprite(box)
            paste(f, sp, bx + (bxw - sp.w) / 2, by + (bxh - sp.h) / 2, 1.0)
            # character
            opf, dyf = appear(t, 2.28, 0.2, 16)
            paste(f, feng, bx + (bxw - feng.w) / 2, by + (bxh - feng.h) / 2 + dyf, opf)
        opd, dyd = appear(t, 2.5, 0.16, 12)
        paste(f, dot, bx + bxw - 26, cy - dot.h / 2 + dyd, opd)
        ops, dys = appear(t, 2.45, 0.25, 14)
        paste(f, S["h2_sub"], W / 2, 800 + dys, ops, anchor="ct")
    return f


STUDIO_CARDS = [
    ("blue", 3.0, 4.0, 0.55),
    ("coral", 4.0, 5.0, 1.75),
    ("yellow", 5.0, 6.0, 2.15),
    ("mint", 6.0, 7.0, 4.15),
]


def sec_studio_cards(t, S):
    for (color, t0, t1, src) in STUDIO_CARDS:
        if t0 <= t < t1:
            f = np.empty((H, W, 3), dtype=np.float32)
            open_studio(PLAYERS["B"], color, src, t1 - t0 + 0.05, 1360, 565, 0.95)
            PLAYERS["B"].cur.next(f)
            text, col = S["st"][color]
            op, dy = appear(t, t0 + 0.05, 0.20, 34)
            paste(f, text, 108, 545 - text.h / 2 + dy, op)
            tag = S["st_tag"][color]
            opt, dyt = appear(t, t0 + 0.22, 0.2, 12)
            paste(f, tag, 114, 120 + dyt, opt * 0.9)
            return f
    return canvas_bg(WHITE)


DAY_MONTAGE = [
    ("d_pass", 4.0, 7.0, 7.5),
    ("d_hero", 1.6, 7.5, 8.0),
    ("d_top", 2.6, 8.0, 8.5),
    ("d_cinema", 2.0, 8.5, 9.0),
    ("d_helm", 0.8, 9.0, 9.5),
    ("d_pass", 6.6, 9.5, 10.0),
]


def sec_day_montage(t, S):
    for (take, src, t0, t1) in DAY_MONTAGE:
        if t0 <= t < t1:
            open_day(PLAYERS["C"], take, src, t1 - t0 + 0.1, 1.0)
            raw = PLAYERS["C"].cur.next()
            f = raw.astype(np.float32)
            # 真的海。 overlay
            op, dy = appear(t, 7.06, 0.22, 30)
            out = 1.0 - ease_io((t - 8.70) / 0.25)
            o = op * max(0.0, out)
            if o > 0.002:
                paste(f, S["m_text"], 108, 792 + dy, o)
            return f
    return canvas_bg(WHITE)


def sec_number(t, S):
    f = canvas_bg(WHITE)
    n6 = S["n6"]
    op, dy = appear(t, 10.04, 0.26, 60)
    paste(f, n6, 176, 520 - n6.h / 2 + dy, op)
    op2, dy2 = appear(t, 10.22, 0.24, 34)
    paste(f, S["n_line"], 660, 410 - S["n_line"].h / 2 + dy2, op2)
    op3, dy3 = appear(t, 10.58, 0.26, 24)
    paste(f, S["n_sub"], 668, 600 + dy3, op3)
    return f


def sec_hero_pills(t, S):
    f = np.empty((H, W, 3), dtype=np.float32)
    open_day(PLAYERS["E"], "d_hero", 1.2, 2.2, 1.0)
    raw = PLAYERS["E"].cur.next()
    f[:, :] = raw.astype(np.float32)
    x = 96
    y = 902
    for i, (sp, t0) in enumerate(zip(S["pills"], (12.18, 12.84, 13.42))):
        op, dy = appear(t, t0, 0.2, 26)
        paste(f, sp, x, y + dy, op)
        x += sp.w + 22
    return f


def sec_tiles(t, S):
    f = canvas_bg(WHITE)
    op, dy = appear(t, 14.02, 0.2, 24)
    paste(f, S["tile_head"], 92, 58 + dy, op)
    xs = [96, 976]
    ys = [176, 588]
    for i, sp in enumerate(S["tiles"]):
        t0 = 14.02 + i * 0.32
        if t < t0:
            continue
        u = (t - t0) / 0.24
        e = ease_back(u)
        op = ease_out(u)
        x = xs[i % 2]
        y = ys[i // 2] + 44 * (1 - e)
        paste(f, sp, x, y, op)
    return f


DEV_LAP = dict(x=198, y=300, w=1064, h=596, r=28, bez=16)
DEV_PH = dict(x=1342, y=252, w=380, h=704, r=54, bez=16)


def sec_devices(t, S):
    f = canvas_bg(WHITE)
    # headlines
    op, dy = appear(t, 16.04, 0.22, 26)
    paste(f, S["dev_head"], 190, 46 + dy, op)
    op2, dy2 = appear(t, 16.95, 0.24, 20)
    paste(f, S["dev_sub"], 196, 178 + dy2, op2)
    # device entrance
    u_lap = min(1.0, max(0.0, (t - 16.05) / 0.42))
    u_ph = min(1.0, max(0.0, (t - 16.16) / 0.42))
    e_lap = ease_back(u_lap)
    e_ph = ease_back(u_ph)
    dy_lap = 120 * (1.0 - e_lap)
    dy_ph = 150 * (1.0 - e_ph)
    op_lap = ease_out(u_lap * 2.0)
    op_ph = ease_out(u_ph * 2.0)
    pad = 70
    # draw bezels (with baked shadow)
    bz = S["lap_bezel"]
    if op_lap > 0.002:
        paste(f, bz, DEV_LAP["x"] - pad, DEV_LAP["y"] - pad + dy_lap, op_lap)
    # laptop screen
    open_day(PLAYERS["G_lap"], "d_pass", 2.6, 4.0, 1.0)
    raw_l = PLAYERS["G_lap"].cur.next()
    if op_lap > 0.9:
        draw_screen(f, raw_l, S["lap_inner"], 18, dy=dy_lap)
    bz2 = S["ph_bezel"]
    if op_ph > 0.002:
        paste(f, bz2, DEV_PH["x"] - pad, DEV_PH["y"] - pad + dy_ph, op_ph)
    open_day(PLAYERS["G_ph"], "d_top", 1.8, 4.0, 1.0)
    raw_p = PLAYERS["G_ph"].cur.next()
    if op_ph > 0.9:
        draw_screen(f, raw_p, S["ph_inner"], 40, dy=dy_ph)
        # notch
        ix, iy, iw, ih = S["ph_inner"]
        notch = S["notch"]
        paste(f, notch, ix + (iw - notch.w) / 2, iy + 16 + dy_ph, 1.0)
    return f


DAY_VIEWS = [
    ("d_top", 2.1, 19.5, 20.5, "top"),
    ("d_hero", 1.0, 20.5, 21.5, "hero"),
    ("d_helm", 0.6, 21.5, 22.5, "helm"),
    ("d_cinema", 1.6, 22.5, 23.5, "cine"),
]


def sec_day_views(t, S):
    for (take, src, t0, t1, chip) in DAY_VIEWS:
        if t0 <= t < t1:
            open_day(PLAYERS["H"], take, src, t1 - t0 + 0.1, 1.0)
            raw = PLAYERS["H"].cur.next()
            f = raw.astype(np.float32)
            # subtle punch-in zoom handled by source camera; chip pops in
            sp = S["chips"][chip]
            op, dy = appear(t, t0 + 0.05, 0.2, 24)
            paste(f, sp, 66, 62 + dy, op)
            return f
    return canvas_bg(WHITE)


def sec_brand(t, S):
    f = np.empty((H, W, 3), dtype=np.float32)
    open_studio(PLAYERS["I"], "blue", 1.2, 3.6, 1515, 585, 0.84)
    PLAYERS["I"].cur.next(f)
    title = S["brand_title"]
    # word-by-word: 逐风 / · / 浮山湾 as one slide-in with alpha
    op, dy = appear(t, 23.62, 0.28, 40)
    paste(f, title, 100, 372 + dy, op)
    op2, dy2 = appear(t, 24.15, 0.26, 26)
    paste(f, S["brand_sub"], 112, 560 + dy2, op2)
    ru = ease_out((t - 24.45) / 0.36)
    if ru > 0:
        rule = S["brand_rule"]
        bw = max(1, int(rule.w * ru))
        reg = f[700:710, 112:112 + bw]
        sub = rule.rgb[:, :bw]
        sa = rule.alpha[:, :bw]
        reg *= (1 - sa)
        reg += sub * sa
    return f


def sec_end(t, S):
    f = canvas_bg(WHITE)
    # icon with shadow
    op, dy = appear(t, 27.06, 0.3, 26)
    paste(f, S["end_icon_shadow"], 960 - 110, 186 - 20 + dy, op)
    paste(f, S["end_icon"], 960, 190 + dy, op, anchor="ct")
    op2, dy2 = appear(t, 27.22, 0.28, 30)
    paste(f, S["end_title"], 960, 452 + dy2, op2, anchor="ct")
    op3, dy3 = appear(t, 27.66, 0.26, 20)
    paste(f, S["end_tag"], 960, 628 + dy3, op3, anchor="ct")
    # button pop
    if t >= 28.16:
        u = (t - 28.16) / 0.28
        e = ease_back(u)
        op4 = ease_out(u * 1.6)
        paste(f, S["end_btn"], 960, 776 + 16 * (1 - e), op4, anchor="ct")
    op5, dy5 = appear(t, 28.85, 0.3, 12)
    paste(f, S["end_foot"], 960, 1002 + dy5, op5, anchor="ct")
    # fade out at the very end
    rem = TOTAL - 1 - int(round(t * FPS))
    if rem < 18:
        f *= max(0.0, rem / 18.0) ** 1.4
    return f


SPRITES = build_sprites()


def render_frame(i):
    t = i / FPS
    if t < 3.0:
        return sec_hook(t, SPRITES)
    if t < 7.0:
        return sec_studio_cards(t, SPRITES)
    if t < 10.0:
        return sec_day_montage(t, SPRITES)
    if t < 12.0:
        return sec_tiles(t, SPRITES) if False else sec_number(t, SPRITES)
    if t < 14.0:
        return sec_hero_pills(t, SPRITES)
    if t < 16.0:
        return sec_tiles(t, SPRITES)
    if t < 19.5:
        return sec_devices(t, SPRITES)
    if t < 23.5:
        return sec_day_views(t, SPRITES)
    if t < 27.0:
        return sec_brand(t, SPRITES)
    return sec_end(t, SPRITES)


def close_all():
    for st in PLAYERS.values():
        if st.cur is not None:
            st.cur.close()
            st.cur = None
            st.key = None


def preview(times):
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    for tt in times:
        close_all()
        i = int(round(tt * FPS))
        # warm up sequential frames within current shot so stateful readers align
        f = render_frame(i)
        out = np.clip(f, 0, 255).astype(np.uint8)
        p = os.path.join(PREVIEW_DIR, f"t{tt:05.2f}.jpg")
        Image.fromarray(out).save(p, quality=92)
        print("preview", p)
    close_all()


def render():
    out_path = os.path.join(OUT, "ad_v3_master.mp4")
    audio = os.path.join(OUT, "score_v3.wav")
    cmd = [
        FF, "-hide_banner", "-loglevel", "warning", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-i", audio,
        "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p",
        "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-profile:v", "high", "-level", "4.2",
        "-x264-params", "keyint=60:min-keyint=30:bframes=3:ref=4",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv",
        "-af", "alimiter=limit=0.95:level=disabled",
        "-c:a", "aac", "-b:a", "320k", "-ar", "48000",
        "-movflags", "+faststart", "-shortest",
        "-metadata", "title=逐风 · 浮山湾 — 广告风宣传片",
        out_path,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for i in range(TOTAL):
        f = render_frame(i)
        proc.stdin.write(np.clip(f, 0, 255).astype(np.uint8).tobytes())
        if (i + 1) % 90 == 0:
            print(f"  wrote {i + 1}/{TOTAL}", flush=True)
    proc.stdin.close()
    rc = proc.wait()
    print("ffmpeg exit", rc)
    close_all()
    if rc == 0:
        print("film ->", out_path)


if __name__ == "__main__":
    if "--preview" in sys.argv:
        args = [a for a in sys.argv[1:] if not a.startswith("--")]
        times = [float(a) for a in args] if args else [0.7, 2.6, 3.6, 6.6, 7.6, 10.8, 12.9, 14.7, 17.4, 20.2, 24.6, 28.6]
        preview(times)
    else:
        render()
