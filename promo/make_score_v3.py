"""v3 score: original upbeat quirky "product ad" groove (Apple-ad energy,
no existing melody/samples). 120 BPM, D major, 32.0 s, pure numpy synthesis.
Marimba ostinato, bouncy pluck bass, 4-on-floor soft kick, claps, shaker,
bright lead plucks, glock sparkles, pops/whooshes."""
import math
import wave
import numpy as np

SR = 48000
DUR = 32.0
N = int(round(DUR * SR))
rng = np.random.default_rng(20261229)
t_all = np.arange(N, dtype=np.float64) / SR
BEAT = 0.5
BAR = 2.0
S16 = BEAT / 4.0


def midi(n):
    return 440.0 * 2.0 ** ((n - 69) / 12.0)


def pan_gains(p):
    a = (max(-1.0, min(1.0, p)) + 1.0) * 0.25 * math.pi
    return math.cos(a), math.sin(a)


def add(buf, start, sig, pan=0.0, gain=1.0):
    i0 = int(round(start * SR))
    if i0 < 0:
        sig = sig[-i0:]
        i0 = 0
    if i0 >= len(buf) or len(sig) == 0:
        return
    i1 = min(len(buf), i0 + len(sig))
    seg = sig[: i1 - i0]
    gl, gr = pan_gains(pan)
    buf[i0:i1, 0] += seg * gl * gain
    buf[i0:i1, 1] += seg * gr * gain


def tail_fade(sig, secs=0.03):
    n = min(len(sig), int(secs * SR))
    sig[-n:] *= np.cos(np.linspace(0, math.pi / 2, n)) ** 2
    return sig


# ------------------------------------------------------------------ instruments
def marimba(n, dur=0.55):
    f = midi(n)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    sig = np.sin(2 * math.pi * f * t) * np.exp(-t * 13.0)
    sig += 0.36 * np.sin(2 * math.pi * f * 3.93 * t + 0.2) * np.exp(-t * 24.0)
    sig += 0.14 * np.sin(2 * math.pi * f * 9.1 * t + 0.5) * np.exp(-t * 40.0)
    sig *= 1.0 - np.exp(-t / 0.0025)
    return tail_fade(sig, 0.03)


def pluck_bass(n, dur=0.28, bright=900.0):
    f = midi(n)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    sig = np.zeros(m)
    for k in range(1, 9):
        amp = (1.0 / k) * math.exp(-k * f / bright)
        sig += amp * np.sin(2 * math.pi * f * k * t + 0.1 * k)
    sig *= np.exp(-t * 9.0) * (1.0 - np.exp(-t / 0.003))
    sig += 0.5 * np.sin(2 * math.pi * f * t) * np.exp(-t * 6.0)
    return tail_fade(sig, 0.03)


def lead_pluck(n, dur=0.34, vib=0.0):
    f = midi(n)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    fm = f * (1.0 + vib * 0.004 * np.sin(2 * math.pi * 5.6 * t))
    ph = 2 * math.pi * np.cumsum(fm) / SR
    sig = np.zeros(m)
    for k in (1, 3, 5, 2):
        amp = {1: 1.0, 3: 0.28, 5: 0.11, 2: 0.18}[k]
        sig += amp * np.sin(k * ph + 0.1 * k)
    sig *= np.exp(-t * 5.2) * (1.0 - np.exp(-t / 0.006))
    sig[-int(0.02 * SR):] *= np.cos(np.linspace(0, math.pi / 2, int(0.02 * SR))) ** 2
    return sig


def kick(dur=0.30, f0=120.0, f1=46.0, punch=1.0):
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    f = f1 + (f0 - f1) * np.exp(-t * 26.0)
    ph = 2 * math.pi * np.cumsum(f) / SR
    sig = np.sin(ph) * np.exp(-t * 11.0)
    sig += 0.25 * np.sin(2 * ph) * np.exp(-t * 24.0)
    click = rng.normal(0, 1, m) * np.exp(-t * 300.0) * 0.15 * punch
    sig = (sig + click) * (1.0 - np.exp(-t / 0.002))
    return tail_fade(sig, 0.02)


def clap(dur=0.24, seed=0):
    r = np.random.default_rng(seed)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    sig = np.zeros(m)
    for k, off in enumerate((0.0, 0.011, 0.024)):
        tt = t - off
        env = np.where(tt >= 0, np.exp(-np.maximum(tt, 0) * (55.0 - 10.0 * k) / (1 + 0.25 * k)), 0.0)
        sig += r.normal(0, 1, m) * env * (0.9 if k == 0 else 0.7)
    # band-limit a bit with moving average
    sig = np.convolve(sig, np.ones(5) / 5.0, mode="same")
    sig += 0.35 * np.sin(2 * math.pi * 185.0 * t) * np.exp(-t * 24.0)
    sig /= (np.max(np.abs(sig)) + 1e-9)
    return sig


def shaker(dur=0.06, seed=0):
    r = np.random.default_rng(seed)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    x = r.normal(0, 1, m)
    # simple high pass via first difference
    x = np.diff(x, prepend=0.0)
    env = np.exp(-t * (90.0 if dur < 0.08 else 55.0)) * (1.0 - np.exp(-t / 0.0015))
    sig = x * env
    sig /= (np.max(np.abs(sig)) + 1e-9)
    return sig


def glock(n, dur=1.8):
    f = midi(n)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    sig = np.sin(2 * math.pi * f * t) * np.exp(-t * 2.6)
    sig += 0.3 * np.sin(2 * math.pi * f * 2.76 * t) * np.exp(-t * 5.5)
    sig += 0.15 * np.sin(2 * math.pi * f * 5.4 * t) * np.exp(-t * 8.0)
    sig *= 1.0 - np.exp(-t / 0.003)
    return sig


def pad_chord(notes, dur, cutoff=1900.0):
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    out = np.zeros((m, 2))
    for idx, n in enumerate(notes):
        f = midi(n)
        gl, gr = pan_gains(-0.5 + idx)
        part = np.zeros(m)
        for k in range(1, 8):
            fk = f * k
            if fk > cutoff * 2.4:
                break
            part += (1.0 / k ** 1.7) * math.exp(-fk / cutoff) * np.sin(2 * math.pi * fk * t + rng.uniform(0, 6.28))
        out[:, 0] += part * gl
        out[:, 1] += part * gr
    env = np.ones(m)
    na, nr = int(0.35 * SR), int(0.5 * SR)
    env[:na] *= np.sin(np.linspace(0, math.pi / 2, na)) ** 2
    env[-nr:] *= np.cos(np.linspace(0, math.pi / 2, nr)) ** 2
    return out * env[:, None] / len(notes)


def pop_sfx(freq=880.0, dur=0.12, up=True):
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    f = freq * (2.0 ** ((t / dur) * (0.9 if up else -0.9)))
    ph = 2 * math.pi * np.cumsum(f) / SR
    sig = np.sin(ph) * np.exp(-t * 24.0) * (1.0 - np.exp(-t / 0.002))
    return sig


def swish(dur=0.45, seed=0, rising=True):
    r = np.random.default_rng(seed)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    u = t / dur
    x = r.normal(0, 1, m)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(m, 1.0 / SR)
    mk = 1.0 / (1.0 + (f / 5200.0) ** 2.2) * 1.0 / (1.0 + (500.0 / np.maximum(f, 1.0)) ** 3)
    sig = np.fft.irfft(X * mk, m)
    sig /= (np.max(np.abs(sig)) + 1e-9)
    env = (u ** 2.0 if rising else (1 - u) ** 2.0)
    return sig * env


# ------------------------------------------------------------------ harmony
CH = {
    "D": dict(root=38, triad=[62, 66, 69], arp=[62, 66, 69, 74, 69, 66], pad=[50, 57, 62, 66, 69]),
    "A": dict(root=33, triad=[57, 61, 64], arp=[57, 61, 64, 69, 64, 61], pad=[45, 52, 57, 61, 64]),
    "Bm": dict(root=35, triad=[59, 62, 66], arp=[59, 62, 66, 71, 66, 62], pad=[47, 54, 59, 62, 66]),
    "G": dict(root=31, triad=[55, 59, 62], arp=[55, 59, 62, 67, 62, 59], pad=[43, 50, 55, 59, 62]),
}
PROG = ["D", "D", "A", "A", "Bm", "Bm", "G", "G", "D", "A", "Bm", "G", "D", "A", "G", "D"]

buf = {k: np.zeros((N, 2)) for k in ("drums", "bass", "marimba", "lead", "pad", "glock", "fx")}

# ---- drums
for i in range(int(32.0 / BEAT)):
    t = i * BEAT
    if t >= 31.6:
        break
    # kick from 3.0 onward (4-on-floor), softer pickup kicks at 0, 2.0
    if t >= 3.0 - 1e-6:
        add(buf["drums"], t, kick(), gain=0.26 if i % 4 == 0 else 0.22)
    elif abs(t) < 1e-6 or abs(t - 2.0) < 1e-6:
        add(buf["drums"], t, kick(0.26, 100, 48), gain=0.15)
    # claps on 2 & 4 (beat index odd: t=0.5,1.5,...)
    if (i % 2 == 1) and t <= 31.3:
        g = 0.14 if t < 3.0 else 0.20
        add(buf["drums"], t, clap(0.24, seed=10 + i), pan=0.08, gain=g)
# shaker 16ths
for i in range(int(32.0 / S16)):
    t = i * S16
    if t >= 31.8:
        break
    acc = 1.0 if i % 4 == 0 else (0.66 if i % 2 == 0 else 0.42)
    if t < 2.0:
        acc *= 0.5
    add(buf["drums"], t, shaker(0.055, seed=i), pan=0.35 if i % 2 else -0.3, gain=0.075 * acc)

# ---- bass (syncopated, from 2.0)
for b in range(16):
    ch = CH[PROG[b]]
    root = ch["root"] + 12  # D2..G2 range
    t0 = b * BAR
    if b == 0:
        continue
    pattern = [
        (0.0, root, 1.0), (0.25, root + 12, 0.62), (0.5, root, 0.8),
        (0.75, root, 0.55), (1.0, root + 7, 0.82), (1.25, root + 12, 0.55),
        (1.5, root + 7, 0.72), (1.75, root + 12, 0.82),
    ]
    if b == 15:
        pattern = [(0.0, root, 1.0), (0.25, root + 12, 0.7), (0.75, root, 0.6), (1.0, root + 7, 0.8)]
    for off, n, v in pattern:
        t = t0 + off
        if t < 2.0 or t > 31.4:
            continue
        add(buf["bass"], t, pluck_bass(n, 0.26, bright=700.0 + 180.0 * (b // 4)), pan=0.0, gain=0.24 * v)

# ---- marimba ostinato (16th/8th sparkle)
for b in range(16):
    name = PROG[b]
    arp = CH[name]["arp"]
    t0 = b * BAR
    # rhythmic pattern of positions/hits across 16 sixteenths
    seq = [0, None, 1, 2, None, 1, 3, None, 2, None, 1, 3, None, 2, 1, None]
    for s in range(16):
        idx = seq[s]
        if idx is None:
            continue
        t = t0 + s * S16
        if t > 31.3:
            continue
        n = arp[idx % len(arp)] + 12
        acc = 1.0 if s in (0, 6, 8, 12) else (0.72 if s % 2 == 0 else 0.58)
        if b in (0, 1):
            acc *= 0.9
        pan = 0.42 if s % 2 == 0 else -0.42
        add(buf["marimba"], t + rng.uniform(-0.003, 0.003), marimba(n), pan=pan, gain=0.125 * acc)

# ---- lead pluck melody
LEAD = [
    # (bar, offset_beats, midi, velocity)
    (1, 2.5, 78, 0.75), (1, 3.0, 81, 0.7), (1, 3.5, 78, 0.72),
    (2, 0.0, 81, 0.95), (2, 1.0, 85, 0.9), (2, 2.0, 86, 0.95), (2, 3.0, 85, 0.85),
    (3, 0.0, 81, 0.9), (3, 1.0, 78, 0.85), (3, 2.0, 74, 0.9), (3, 3.0, 78, 0.85),
    (4, 0.0, 74, 0.9), (4, 1.0, 78, 0.85), (4, 2.0, 81, 0.95), (4, 3.0, 78, 0.85),
    (5, 0.0, 76, 0.9), (5, 1.0, 74, 0.85), (5, 2.0, 71, 0.85), (5, 3.0, 74, 0.85),
    (6, 0.0, 79, 0.95), (6, 1.0, 83, 0.9), (6, 2.0, 86, 0.95), (6, 3.0, 83, 0.85),
    (7, 0.0, 81, 0.9), (7, 1.0, 79, 0.85), (7, 2.0, 76, 0.85), (7, 3.0, 74, 0.85),
    (8, 0.0, 78, 0.95), (8, 1.0, 81, 0.9), (8, 2.0, 86, 1.0), (8, 3.0, 81, 0.85),
    (9, 0.0, 76, 0.9), (9, 1.0, 81, 0.9), (9, 2.0, 85, 0.95), (9, 3.0, 81, 0.85),
    (10, 0.0, 83, 0.95), (10, 1.0, 81, 0.85), (10, 2.0, 78, 0.9), (10, 3.0, 74, 0.85),
    (11, 0.0, 79, 0.9), (11, 1.0, 83, 0.9), (11, 2.0, 81, 0.85), (11, 3.0, 79, 0.85),
    (12, 0.0, 78, 0.95), (12, 1.0, 81, 0.9), (12, 2.0, 83, 0.95), (12, 3.0, 81, 0.85),
    (13, 0.0, 76, 0.9), (13, 1.0, 78, 0.85), (13, 2.0, 81, 0.95), (13, 3.5, 85, 0.9),
    (14, 0.0, 79, 0.85), (14, 1.5, 76, 0.78), (14, 2.5, 71, 0.8),
    (15, 0.0, 86, 1.0), (15, 0.5, 81, 0.85), (15, 1.0, 78, 0.85), (15, 1.5, 74, 0.8),
]
for b, off, n, v in LEAD:
    t = b * BAR + off * BEAT
    if t > 31.6:
        continue
    add(buf["lead"], t, lead_pluck(n, 0.36, vib=1.0), pan=0.12, gain=0.145 * v)
    # subtle octave shimmer doubling on accent notes
    if v >= 0.95 and t < 28:
        add(buf["lead"], t + 0.004, lead_pluck(n + 12, 0.22), pan=-0.2, gain=0.045)

# ---- pads (soft, from 3.0 to 30, per bar with overlap)
for b in range(16):
    if b < 1:
        continue
    name = PROG[b]
    dur = BAR + 0.7
    seg = pad_chord(CH[name]["pad"], dur, cutoff=1700.0 + 250.0 * (b >= 8))
    i0 = int((b * BAR - 0.15) * SR)
    i0c = max(0, i0)
    s2 = seg[i0c - i0:]
    n = min(len(s2), N - i0c)
    if n > 0:
        gain = 0.13 if b < 15 else 0.16
        buf["pad"][i0c:i0c + n] += s2[:n] * gain

# ---- glock sparkles
for b, notes in [
    (1, [86, 90, 93]), (3, [90, 93]), (5, [86, 90, 93]), (7, [90, 93, 98]),
    (9, [93, 98]), (11, [90, 93]), (13, [93, 98]), (15, [98, 93, 90, 98]),
]:
    for j, n in enumerate(notes):
        add(buf["glock"], b * BAR + j * 0.25 + (0.0 if j else 0.0), glock(n), pan=-0.25 + 0.25 * j, gain=0.075)

# ---- pops / swishes on cuts
for i, t in enumerate([0.28, 0.62, 2.05, 3.0, 7.0, 10.0, 10.18, 12.0, 14.0, 14.4, 14.8, 15.2, 16.0, 19.5, 20.5, 21.5, 22.5, 23.5, 27.0]):
    f = 780.0 + (i % 5) * 140.0
    add(buf["fx"], t, pop_sfx(f, 0.11, up=(i % 2 == 0)), pan=0.25 if i % 2 else -0.25, gain=0.075)
for i, t in enumerate([3.0, 12.0, 16.0, 23.5, 27.0]):
    sw = swish(0.5, seed=10 + i, rising=True)
    add(buf["fx"], t - 0.48, sw, pan=0.0, gain=0.11)

# ------------------------------------------------------------------ mix
def make_ir(seconds=1.8, decay=0.36, seed=71):
    r = np.random.default_rng(seed)
    m = int(seconds * SR)
    tt = np.arange(m, dtype=np.float64) / SR
    ir = r.normal(0, 1, (m, 2))
    env = np.exp(-tt / decay)
    env[: int(0.01 * SR)] *= np.linspace(0, 1, int(0.01 * SR))
    ir *= env[:, None]
    ker = np.ones(7) / 7.0
    for c in range(2):
        ir[:, c] = np.convolve(ir[:, c], ker, mode="same")
        spec = np.fft.rfft(ir[:, c])
        f = np.fft.rfftfreq(m, 1.0 / SR)
        spec *= 1.0 / (1.0 + (f / 6800.0) ** 1.8)
        ir[:, c] = np.fft.irfft(spec, m)
    ir /= np.sqrt(np.sum(ir ** 2, axis=0, keepdims=True)) + 1e-9
    return ir


def reverb(stereo, mix=0.22):
    ir = make_ir()
    L = len(stereo) + len(ir) - 1
    nfft = 1 << (L - 1).bit_length()
    out = np.zeros((N + len(ir), 2))
    for c in range(2):
        out[:, c] = np.fft.irfft(np.fft.rfft(stereo[:, c], nfft) * np.fft.rfft(ir[:, c], nfft), nfft)[: N + len(ir)]
    dry = np.zeros((N + len(ir), 2))
    dry[:N] = stereo
    wet = 0.88 * out + 0.12 * out[:, ::-1]
    return dry + wet * mix


wet_in = buf["marimba"] + buf["lead"] + buf["glock"] + buf["pad"] * 0.9 + buf["fx"] * 0.8
wet = reverb(wet_in, mix=0.20)[:N]
mix = wet + buf["drums"] + buf["bass"] + buf["pad"] * 0.1

# high-pass 30 Hz
for c in range(2):
    spec = np.fft.rfft(mix[:, c])
    f = np.fft.rfftfreq(N, 1.0 / SR)
    spec *= 1.0 / np.sqrt(1.0 + (30.0 / np.maximum(f, 1e-3)) ** 4)
    mix[:, c] = np.fft.irfft(spec, N)

# fade in / out
fi = int(0.02 * SR)
fo = int(0.8 * SR)
mix[:fi] *= np.linspace(0, 1, fi)[:, None]
mix[-fo:] *= (np.cos(np.linspace(0, math.pi / 2, fo)) ** 2)[:, None]

# glue + loudness
peak = float(np.max(np.abs(mix)))
mix = np.tanh(mix / peak * 1.3) / math.tanh(1.3)
rms = float(np.sqrt(np.mean(mix ** 2)))
target = 10 ** (-14.5 / 20)
mix *= target / (rms + 1e-9)
peak = float(np.max(np.abs(mix)))
if peak > 0.93:
    mix *= 0.93 / peak
print("v3 final peak %.3f rms %.2f dBFS" % (float(np.max(np.abs(mix))), 20 * math.log10(float(np.sqrt(np.mean(mix ** 2))))))
pcm = np.clip(mix * 32767.0, -32768, 32767).astype(np.int16)
with wave.open("promo/score_v3.wav", "wb") as out:
    out.setnchannels(2)
    out.setsampwidth(2)
    out.setframerate(SR)
    out.writeframes(pcm.tobytes())
print("wrote promo/score_v3.wav", round(N / SR, 2), "s")
