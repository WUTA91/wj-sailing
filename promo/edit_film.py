"""Assemble the Fushan Bay promo film.

Reads the 1080p60 engine takes in promo/raw, grades them, adds Apple-style
typography / end card, and encodes H.264 + AAC with the original score.

Usage:
  python promo/edit_film.py --preview   # write composed still previews
  python promo/edit_film.py             # render promo/film.mp4
"""
import math
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1920, 1080, 30
FF = r"D:/WorkBuddy/_cache/bin/ffmpeg.exe"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "promo", "raw")
OUT_DIR = os.path.join(ROOT, "promo")
PREVIEW_DIR = os.path.join(OUT_DIR, "preview")

FONT_SC = r"C:/Windows/Fonts/NotoSansSC-VF.ttf"
FONT_EN = {
    "light": r"C:/Windows/Fonts/segoeuil.ttf",
    "semilight": r"C:/Windows/Fonts/segoeuisl.ttf",
    "regular": r"C:/Windows/Fonts/segoeui.ttf",
    "semibold": r"C:/Windows/Fonts/seguisb.ttf",
}

_font_cache = {}


def font_sc(weight, size):
    key = ("sc", weight, size)
    if key not in _font_cache:
        f = ImageFont.truetype(FONT_SC, size)
        f.set_variation_by_name(weight)
        _font_cache[key] = f
    return _font_cache[key]


def font_en(weight, size):
    key = ("en", weight, size)
    if key not in _font_cache:
        _font_cache[key] = ImageFont.truetype(FONT_EN[weight], size)
    return _font_cache[key]


# ------------------------------------------------------------------ text sprites
def tracked_width(text, font, tracking):
    return sum(font.getlength(ch) for ch in text) + tracking * max(0, len(text) - 1)


def draw_tracked(draw, x, y, text, font, fill, tracking=0.0):
    for ch in text:
        draw.text((x, y), ch, font=font, fill=fill)
        x += font.getlength(ch) + tracking
    return x


class Sprite:
    def __init__(self, img):
        arr = np.asarray(img.convert("RGBA"), dtype=np.float32)
        self.rgb = arr[..., :3].copy()
        self.alpha = arr[..., 3:4].copy() / 255.0
        self.w = img.width
        self.h = img.height


def lower_caption_sprite(kicker, headline, sub=None):
    fk = font_sc("Medium", 22)
    fh = font_sc("Light", 62)
    fs = font_sc("Regular", 27)
    tk, th, ts = 5.0, 2.2, 1.0
    wk = tracked_width(kicker, fk, tk)
    wh = tracked_width(headline, fh, th)
    ws = tracked_width(sub, fs, ts) if sub else 0
    pad = 8
    width = int(math.ceil(max(wk, wh, ws) + pad * 2 + 12))
    hair_y = pad
    y = hair_y + 2 + 22
    kick_y = y
    y = kick_y + 30 + 12
    head_y = y
    y = head_y + 78
    sub_y = None
    if sub:
        sub_y = y + 8
        y = sub_y + 40
    height = int(y + pad + 4)
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # thin accent rule
    d.rectangle((pad, hair_y, pad + 46, hair_y + 2), fill=(245, 245, 247, 225))
    draw_tracked(d, pad, kick_y, kicker, fk, (245, 245, 247, 195), tk)
    # soft baked shadow keeps text legible over bright sails and spray
    for ox, oy, a in ((0, 3, 155), (1, 1, 80)):
        draw_tracked(d, pad + ox, head_y + oy, headline, fh, (4, 8, 14, a), th)
    draw_tracked(d, pad, head_y, headline, fh, (247, 247, 249, 252), th)
    if sub:
        draw_tracked(d, pad + 1, sub_y + 2, sub, fs, (4, 8, 14, 110), ts)
        draw_tracked(d, pad, sub_y, sub, fs, (233, 239, 245, 215), ts)
    return img, pad


def center_title_sprite(kicker, title, tagline):
    fk = font_sc("Medium", 26)
    ft = font_sc("Light", 144)
    fg = font_sc("Regular", 34)
    tk, tt, tg = 8.0, 14.0, 3.2
    wk = tracked_width(kicker, fk, tk)
    wt = tracked_width(title, ft, tt)
    wg = tracked_width(tagline, fg, tg)
    width = int(max(wk, wt, wg) + 80)
    hair_y = 26
    kick_y = hair_y + 2 + 22
    title_y = kick_y + 34 + 10
    hair2_y = title_y + 178 + 12
    tag_y = hair2_y + 2 + 22
    height = int(tag_y + 46 + 26)
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx = width / 2
    draw_tracked(d, cx - wk / 2, kick_y, kicker, fk, (246, 246, 248, 215), tk)
    # soft dark halo behind big title for sky legibility
    for off, a in ((3, 70), (6, 45)):
        d.text((cx - wt / 2 + 1, title_y + off), title, font=ft, fill=(6, 12, 22, a))
    # shadow pass via stroke-ish offset
    draw_tracked(d, cx - wt / 2 + 2, title_y + 4, title, ft, (5, 10, 18, 110), tt)
    draw_tracked(d, cx - wt / 2, title_y, title, ft, (250, 250, 252, 252), tt)
    d.rectangle((cx - 36, hair2_y, cx + 36, hair2_y + 2), fill=(246, 246, 248, 190))
    draw_tracked(d, cx - wg / 2, tag_y, tagline, fg, (246, 247, 250, 225), tg)
    return img


def endcard_sprites():
    """Separate layers so each line can fade in on its own beat."""
    def centered(text, font, tracking, color, pad=12):
        w = int(tracked_width(text, font, tracking) + pad * 2)
        h = int(font.size * 1.5 + pad)
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        draw_tracked(d, pad, pad * 0.4, text, font, color, tracking)
        return img, w

    layers = []
    # kicker
    img, w = centered("FUSHAN BAY SAILING", font_en("semibold", 23), 12.5, (239, 241, 245, 175))
    layers.append(("kicker", img, 355, 0.35, 0.8))
    # title
    img, w = centered("逐风 · 浮山湾", font_sc("Light", 132), 12.0, (248, 248, 250, 252))
    layers.append(("title", img, 388, 0.55, 0.9))
    # hairline
    hw = 92
    img = Image.new("RGBA", (hw, 4), (0, 0, 0, 0))
    ImageDraw.Draw(img).rectangle((0, 1, hw, 2), fill=(240, 242, 246, 170))
    layers.append(("hair", img, 566, 0.95, 0.8))
    # tagline
    img, w = centered("下一阵风，海上看。", font_sc("Regular", 36), 4.0, (238, 241, 246, 222))
    layers.append(("tag", img, 602, 1.10, 0.9))
    # footer
    img, w = centered("Windows  ·  Android    ｜    实机画面录制  ·  原创配乐", font_sc("Regular", 23), 2.0, (230, 234, 240, 150))
    layers.append(("foot", img, 974, 1.55, 0.8))
    img, w = centered("© 2026 FUSHAN BAY SAILING", font_en("regular", 17), 3.2, (225, 230, 238, 105))
    layers.append(("copy", img, 1016, 1.7, 0.8))
    return [(name, Sprite(img), y, delay, dur) for (name, img, y, delay, dur) in layers]


# ------------------------------------------------------------------ timeline
X = 16  # dissolve length in frames (0.533 s)
INTRO_FRAMES = 96      # 3.2 s black title card
BLACK_FRAMES = 18      # 0.6 s breath before end card
END_FRAMES = 156       # 5.2 s end card

# (take, src_seconds, frames@30, speed)
SHOTS = [
    ("cinema", 0.8, 138, 1.0),   # 1 opening glide
    ("pass", 0.5, 156, 1.0),     # 2 boat crosses frame
    ("hero", 0.4, 150, 1.0),     # 3 low chase, golden sparkle
    ("tack", 1.0, 162, 1.0),     # 4 tacking
    ("helm", 0.5, 102, 1.0),     # 5 helm POV
    ("top", 1.2, 72, 1.0),       # 6 tactical top
    ("cinema", 3.0, 150, 1.0),   # 7 orbit close
    ("pass", 4.6, 138, 0.72),    # 8 slow-mo departure, platform
    ("cinema", 4.0, 138, 0.88),  # 9 closing slow orbit
]

starts = []
pos = 0
for i, (_, _, frames, _) in enumerate(SHOTS):
    starts.append(pos)
    pos += frames - X if i < len(SHOTS) - 1 else frames
FOOTAGE_FRAMES = pos  # 1078 frames = 35.933 s
FOOTAGE_START = INTRO_FRAMES
END_START = INTRO_FRAMES + FOOTAGE_FRAMES + BLACK_FRAMES
TOTAL_FRAMES = END_START + END_FRAMES


def ft(frame):
    return frame / FPS


# ------------------------------------------------------------------ grade setup
def build_luts():
    x = np.linspace(0.0, 1.0, 256, dtype=np.float32)
    s = x * x * (3.0 - 2.0 * x)  # smoothstep S-curve
    y = x * 0.80 + s * 0.20 + 0.018 * np.sin(np.pi * 2.0 * (x - 0.5)) * 0.0
    # slight contrast around 0.46 pivot
    y = 0.46 + (y - 0.46) * 1.06
    y = np.clip(y, 0.0, 1.0)
    # channel balance: cool teal shadows, warm highlights
    luts = []
    for c, (lift, gain) in enumerate(((0.000, 1.040), (0.006, 1.010), (0.026, 0.985))):
        yy = lift + (gain - lift) * y
        luts.append(np.clip(yy, 0.0, 1.0) * 255.0)
    return np.stack(luts, axis=0).astype(np.float32)  # (3,256)


LUTS = build_luts()


def build_vignette():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    nx = (xx - W * 0.5) / (W * 0.5)
    ny = (yy - H * 0.5) / (H * 0.5)
    r = np.sqrt(nx * nx * 0.85 + ny * ny)
    t = np.clip((r - 0.42) / (1.12 - 0.42), 0.0, 1.0)
    t = t * t * (3.0 - 2.0 * t)
    vig = 1.0 - 0.30 * t
    return vig[..., None].astype(np.float32)


def build_scrim():
    yy = np.mgrid[0:H, 0:W][0].astype(np.float32)
    y0 = 470.0
    t = np.clip((yy - y0) / (H - y0), 0.0, 1.0)
    t = t ** 1.35
    s = 1.0 - 0.62 * t
    return s[..., None].astype(np.float32)


VIG = build_vignette()
SCRIM = build_scrim()
VIG_SCRIM = (VIG * SCRIM).astype(np.float32)

_grng = np.random.default_rng(424242)
GRAIN_TILES = [(_grng.normal(0.0, 2.05, (H, W)).astype(np.float32))[..., None] for _ in range(6)]


def grade(img_u8, frame_idx, scrim=False):
    f = np.empty((H, W, 3), dtype=np.float32)
    f[..., 0] = LUTS[0][img_u8[..., 0]]
    f[..., 1] = LUTS[1][img_u8[..., 1]]
    f[..., 2] = LUTS[2][img_u8[..., 2]]
    f *= VIG_SCRIM if scrim else VIG
    f += GRAIN_TILES[frame_idx % len(GRAIN_TILES)]
    return f


# ------------------------------------------------------------------ overlays
def ease_out(x):
    x = min(1.0, max(0.0, x))
    return 1.0 - (1.0 - x) ** 3


def ease_io(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3.0 - 2.0 * x)


def build_lower_layers():
    specs = [
        # (t_in, t_out, kicker, headline, sub)
        (3.95, 7.05, "FUSHAN BAY · QINGDAO", "海，从不重复。", "每一道涌浪、每一阵风，都只发生一次。"),
        (8.15, 11.75, "海面 · OCEAN", "六道涌浪，叠成一片海。", "实时风场 · 移行阵风团 · 动态海况"),
        (12.95, 16.35, "物理 · PHYSICS", "升力、横倾、压舷，每一度都算数。", "帆面 CL/CD 失速 · 四点浮力采样 · 真实帆船方程"),
        (17.45, 21.15, "换舷 · TACKING", "迎风换舷，一气呵成。", "三阶段换舷辅助 · 自动调帆压舷，亦可全手动"),
        (21.95, 26.30, "视角 · CAMERA", "四个机位，四种看海方式。", "追尾 · 俯视战术 · 舵手 · 低机位电影镜头"),
        (31.15, 34.40, "平台 · PLATFORM", "电脑与手机，都能乘风。", "Godot 4.5 · Vulkan / Mobile · 实机 60 fps 录制"),
    ]
    layers = []
    for t_in, t_out, kicker, headline, sub in specs:
        img, pad = lower_caption_sprite(kicker, headline, sub)
        sp = Sprite(img)
        x = 132 - pad
        y = 905 - sp.h
        layers.append((sp, x, y, t_in, t_out, 0.60, 0.45, 14.0))
    return layers


def build_intro_sprite():
    img = center_title_sprite("写实 3D 无动力帆船模拟", "逐风 · 浮山湾", "把浮山湾的风，装进屏幕。")
    return Sprite(img)


LOWER_LAYERS = build_lower_layers()
INTRO_SPRITE = build_intro_sprite()
END_SPRITES = endcard_sprites()


def lower_caption_active(t):
    for (_, _, _, t_in, t_out, *_) in LOWER_LAYERS:
        if t_in <= t <= t_out:
            return True
    return False


def paste_sprite(f, sp, x, y, op):
    if op <= 0.002:
        return
    x0, y0 = int(round(x)), int(round(y))
    x1, y1 = x0 + sp.w, y0 + sp.h
    cx0, cy0 = max(0, x0), max(0, y0)
    cx1, cy1 = min(W, x1), min(H, y1)
    if cx1 <= cx0 or cy1 <= cy0:
        return
    sx0, sy0 = cx0 - x0, cy0 - y0
    sx1, sy1 = sx0 + (cx1 - cx0), sy0 + (cy1 - cy0)
    region = f[cy0:cy1, cx0:cx1]
    rgb = sp.rgb[sy0:sy1, sx0:sx1]
    a = sp.alpha[sy0:sy1, sx0:sx1] * op
    region *= (1.0 - a)
    region += rgb * a


def apply_footage_overlays(f, t):
    # lower-left captions
    for (sp, x, y, t_in, t_out, fin, fout, slide) in LOWER_LAYERS:
        if t < t_in or t > t_out:
            continue
        a_in = ease_out((t - t_in) / fin)
        a_out = ease_io((t_out - t) / fout)
        op = min(a_in, a_out)
        dy = slide * (1.0 - ease_out((t - t_in) / fin))
        paste_sprite(f, sp, x, y + dy, op)


def intro_frame(idx):
    """Black title card: fades in, holds, fades out just before the footage."""
    f = np.zeros((H, W, 3), dtype=np.float32)
    t = idx / FPS
    t_in, fin = 0.28, 1.0
    t_out, fout = 3.2, 0.52
    a_in = ease_out((t - t_in) / fin)
    a_out = ease_io((t_out - t) / fout)
    op = min(a_in, a_out)
    if op > 0.001:
        sp = INTRO_SPRITE
        x = (W - sp.w) / 2
        y = (H - sp.h) / 2 - 10 + 12.0 * (1.0 - ease_out((t - t_in) / fin))
        paste_sprite(f, sp, x, y, op)
    return f


def end_card_frame(idx):
    """Pure black + staggered typography; idx = frames since end-card start."""
    f = np.zeros((H, W, 3), dtype=np.float32)
    t = idx / FPS
    end_t = END_FRAMES / FPS
    out_mul = min(1.0, max(0.0, (end_t - t) / 0.95))
    out_mul = ease_io(out_mul)
    for (name, sp, y, delay, dur) in END_SPRITES:
        tt = t - delay
        if tt <= 0:
            continue
        op = ease_out(tt / dur) * out_mul
        dy = 7.0 * (1.0 - ease_out(tt / dur)) * -1.0  # drift upward into place
        if name == "hair":
            x = (W - sp.w) / 2
        else:
            x = (W - sp.w) / 2
        paste_sprite(f, sp, x, y + dy, op)
    return f


def fade_footage(f, frame_idx):
    # opening fade from black (1.2 s)
    mul = 1.0
    n_in = int(0.95 * FPS)
    if frame_idx < n_in:
        mul *= ease_io(frame_idx / n_in)
    # closing fade to black over the last 27 frames
    n_out = 27
    remaining = FOOTAGE_FRAMES - frame_idx
    if remaining <= n_out:
        mul *= ease_io((remaining - 1) / n_out)
    if mul < 0.999:
        f *= mul


# ------------------------------------------------------------------ decoding
def decode_shot(spec):
    take, src, frames, speed = spec
    src_len = frames / FPS * speed + 0.25
    vf = f"setpts=(PTS-STARTPTS)/{speed:.4f},fps={FPS},scale={W}:{H}:flags=lanczos"
    cmd = [
        FF, "-hide_banner", "-loglevel", "error",
        "-ss", f"{src:.3f}", "-t", f"{src_len:.3f}",
        "-i", os.path.join(RAW, take + ".avi"),
        "-vf", vf, "-frames:v", str(frames + 6),
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, bufsize=10 ** 8)
    nbytes = W * H * 3
    for _ in range(frames):
        buf = p.stdout.read(nbytes)
        if len(buf) < nbytes:
            p.kill()
            raise RuntimeError(f"short read from take {take} after frame")
        yield np.frombuffer(buf, dtype=np.uint8).reshape(H, W, 3)
    p.stdout.close()
    p.wait()


def frame_from_shot(spec, local_idx):
    """Grab one frame at local output index (for previews only)."""
    take, src, frames, speed = spec
    t_src = src + (local_idx / FPS) * speed
    cmd = [
        FF, "-hide_banner", "-loglevel", "error",
        "-ss", f"{t_src:.3f}", "-i", os.path.join(RAW, take + ".avi"),
        "-frames:v", "1", "-vf", f"scale={W}:{H}:flags=lanczos",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ]
    out = subprocess.check_output(cmd)
    return np.frombuffer(out[: W * H * 3], dtype=np.uint8).reshape(H, W, 3)


def shot_at(frame_idx):
    """Return (shot_index, local_frame) for a footage frame; during a dissolve
    returns (prev_idx, prev_local, next_idx, next_local, w) with w for the next shot."""
    last = len(SHOTS) - 1
    for k in range(len(SHOTS)):
        s = starts[k]
        ln = SHOTS[k][2]
        if s <= frame_idx < s + ln:
            if k < last and frame_idx >= starts[k + 1]:
                nxt = starts[k + 1]
                w = (frame_idx - nxt + 1) / float(X + 1)
                return k, frame_idx - s, k + 1, frame_idx - nxt, w
            return k, frame_idx - s, None, 0, 0.0
    return last, SHOTS[last][2] - 1, None, 0, 0.0


# ------------------------------------------------------------------ preview
def preview(times):
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    for t in times:
        gidx = int(round(t * FPS))
        if gidx < INTRO_FRAMES:
            f = intro_frame(gidx)
        elif gidx < END_START:
            fidx = gidx - FOOTAGE_START
            if fidx >= FOOTAGE_FRAMES:
                f = np.zeros((H, W, 3), dtype=np.float32)
            else:
                k, li, k2, li2, w = shot_at(fidx)
                if k2 is not None:
                    a = frame_from_shot(SHOTS[k], li)
                    b = frame_from_shot(SHOTS[k2], li2)
                    sc = lower_caption_active(t)
                    fa = grade(a, fidx, sc)
                    fb = grade(b, fidx, sc)
                    ww = ease_io(w)
                    f = fa * (1 - ww) + fb * ww
                else:
                    a = frame_from_shot(SHOTS[k], li)
                    f = grade(a, fidx, lower_caption_active(t))
                fade_footage(f, fidx)
                apply_footage_overlays(f, t)
        else:
            f = end_card_frame(gidx - END_START)
        out = np.clip(f, 0, 255).astype(np.uint8)
        name = os.path.join(PREVIEW_DIR, f"t{t:05.2f}.jpg")
        Image.fromarray(out).save(name, quality=92)
        print("preview", name)


# ------------------------------------------------------------------ main render
def render():
    global _out_frame
    out_path = os.path.join(OUT_DIR, "film.mp4")
    audio = os.path.join(OUT_DIR, "score.wav")
    cmd = [
        FF, "-hide_banner", "-loglevel", "warning", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-i", audio,
        "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p",
        "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-profile:v", "high", "-level", "4.2",
        "-x264-params", "keyint=60:min-keyint=30:bframes=3:ref=4",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv",
        "-af", "volume=4.0dB,alimiter=limit=0.95:level=disabled",
        "-c:a", "aac", "-b:a", "320k", "-ar", "48000",
        "-movflags", "+faststart", "-shortest",
        "-metadata", "title=逐风 · 浮山湾 — 宣传片",
        out_path,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    written = 0

    def emit(arr):
        nonlocal written
        proc.stdin.write(np.clip(arr, 0, 255).astype(np.uint8).tobytes())
        written += 1
        if written % 90 == 0:
            print(f"  wrote {written}/{TOTAL_FRAMES}", flush=True)

    # --- intro title card
    for i in range(INTRO_FRAMES):
        emit(intro_frame(i))

    # --- footage with dissolves
    tail_g = None
    foot_written = 0
    for k, spec in enumerate(SHOTS):
        ln = spec[2]
        held = []
        for i, raw in enumerate(decode_shot(spec)):
            fidx = starts[k] + i
            if fidx >= FOOTAGE_FRAMES:
                break
            t = (FOOTAGE_START + fidx) / FPS
            sc = lower_caption_active(t)
            g = grade(raw, fidx, sc)
            if k > 0 and i < X and tail_g is not None:
                ww = ease_io((i + 1) / float(X + 1))
                f = tail_g[i] * (1.0 - ww)
                f += g * ww
            else:
                f = g
            if k < len(SHOTS) - 1 and i >= ln - X:
                held.append(f)
                continue
            fade_footage(f, fidx)
            apply_footage_overlays(f, t)
            emit(f)
            foot_written += 1
        tail_g = held if k < len(SHOTS) - 1 else None
    # safety pad if any take came up short (should not happen)
    while foot_written < FOOTAGE_FRAMES:
        emit(np.zeros((H, W, 3), np.float32))
        foot_written += 1

    # --- black gap + end card
    for i in range(BLACK_FRAMES):
        emit(np.zeros((H, W, 3), np.float32))
    for i in range(END_FRAMES):
        emit(end_card_frame(i))
    proc.stdin.close()
    rc = proc.wait()
    print("ffmpeg exit", rc, "total frames", written, "expected", TOTAL_FRAMES,
          "duration %.3fs" % (written / FPS))
    if rc != 0:
        sys.exit(rc)
    print("film ->", out_path)


if __name__ == "__main__":
    if "--preview" in sys.argv:
        args = [a for a in sys.argv[1:] if not a.startswith("--")]
        times = [float(a) for a in args] if args else [1.8, 5.2, 10.0, 14.5, 19.0, 22.8, 24.8, 27.8, 32.5, 36.8, 42.2]
        preview(times)
    else:
        render()
