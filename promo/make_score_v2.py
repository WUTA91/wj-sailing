"""v2 score: original "keynote product film" arrangement (Apple-style genre,
no existing melody/samples). Pure numpy synthesis, 48 kHz stereo, 44.93 s.

Elements: felt-piano ostinato, warm sub pulse, soft heartbeat kick, lush pad,
airy shimmer, ticks, risers/downlifters, final resolve at the end card.
"""
import math
import wave
import numpy as np

SR = 48000
DUR = 44.93
N = int(round(DUR * SR))
rng = np.random.default_rng(20261228)
t_all = np.arange(N, dtype=np.float64) / SR

BAR = 8.0 / 3.0     # 90 BPM, 4/4 -> 2.6667 s per bar
BEAT = BAR / 4.0
EIGHTH = BEAT / 2.0
SIXT = BEAT / 4.0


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


def env_ar(dur, attack, release):
    n = int(round(dur * SR))
    e = np.ones(n)
    na = min(n, max(1, int(attack * SR)))
    nr = min(n, max(1, int(release * SR)))
    e[:na] *= np.sin(np.linspace(0, math.pi / 2, na)) ** 2
    e[-nr:] *= np.cos(np.linspace(0, math.pi / 2, nr)) ** 2
    return e


def smooth_curve(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def seg_env(t0, t1, att, rel, total=N):
    """Global envelope for an event active from t0 to t1."""
    t = t_all
    up = smooth_curve((t - t0) / max(1e-3, att))
    dn = 1.0 - smooth_curve((t - t1) / max(1e-3, rel))
    return np.clip(np.minimum(up, dn), 0.0, 1.0)


# ------------------------------------------------------------------ instruments
def piano_note(n, dur=2.6, bright=1.0):
    f = midi(n)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    sig = np.zeros(m)
    for k in range(1, 10):
        fk = f * k * math.sqrt(1.0 + 0.00032 * k * k)
        amp = (1.0 / (k ** 1.55)) * np.exp(-t * (0.85 + 0.55 * k / bright))
        sig += amp * np.sin(2 * math.pi * fk * t + 0.15 * k + rng.uniform(0, 0.4))
    # hammer/felt thump
    thump = rng.normal(0, 1, m) * np.exp(-t * 110.0) * 0.10
    sig += thump
    sig *= 1.0 - np.exp(-t / 0.005)
    # gentle early fade tail
    nr = int(0.25 * SR)
    sig[-nr:] *= np.cos(np.linspace(0, math.pi / 2, nr)) ** 2
    return sig


def pluck(n, dur=0.22):
    """Warm filtered pluck for the 16th pulse."""
    f = midi(n)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    sig = np.sin(2 * math.pi * f * t) * np.exp(-t * 16.0)
    sig += 0.45 * np.sin(2 * math.pi * f * 2 * t) * np.exp(-t * 26.0)
    sig += 0.22 * np.sin(2 * math.pi * f * 3 * t) * np.exp(-t * 38.0)
    sig += 0.12 * np.sin(2 * math.pi * f * 4 * t) * np.exp(-t * 55.0)
    sig *= 1.0 - np.exp(-t / 0.004)
    nr = min(m, int(0.03 * SR))
    sig[-nr:] *= np.cos(np.linspace(0, math.pi / 2, nr)) ** 2
    return sig


def bass_pulse(n, dur=0.34):
    """Round sub bass with a soft pluck edge."""
    f = midi(n)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    sig = np.sin(2 * math.pi * f * t) * np.exp(-t * 7.0)
    sig += 0.28 * np.sin(2 * math.pi * f * 2 * t) * np.exp(-t * 13.0)
    sig += 0.10 * np.sin(2 * math.pi * f * 3 * t) * np.exp(-t * 22.0)
    sig *= 1.0 - np.exp(-t / 0.012)
    nr = int(0.05 * SR)
    sig[-nr:] *= np.cos(np.linspace(0, math.pi / 2, nr)) ** 2
    return sig


def heartbeat(dur=0.42, f0=72.0, f1=38.0):
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    f = f1 + (f0 - f1) * np.exp(-t * 30.0)
    ph = 2 * math.pi * np.cumsum(f) / SR
    sig = np.sin(ph) * np.exp(-t * 11.0)
    sig += 0.35 * np.sin(2 * ph) * np.exp(-t * 20.0)
    sig *= 1.0 - np.exp(-t / 0.004)
    return sig


def bell(n, dur=3.6):
    f = midi(n)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    sig = np.sin(2 * math.pi * f * t) * np.exp(-t * 1.35)
    sig += 0.38 * np.sin(2 * math.pi * f * 2.01 * t) * np.exp(-t * 2.8)
    sig += 0.14 * np.sin(2 * math.pi * f * 3.02 * t) * np.exp(-t * 4.5)
    sig *= 1.0 - np.exp(-t / 0.015)
    return sig


def pad_chord(notes, dur, cutoff_hz=1800.0, attack=1.8, release=2.2, seed=0):
    r = np.random.default_rng(seed)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    out = np.zeros((m, 2))
    for idx, n in enumerate(notes):
        f = midi(n)
        pan = (-0.6 + 1.2 * idx / max(1, len(notes) - 1))
        gl, gr = pan_gains(pan)
        for det in (-6.0, 6.0):
            ff = f * 2.0 ** (det / 1200.0)
            part = np.zeros(m)
            for k in range(1, 10):
                fk = ff * k
                if fk > cutoff_hz * 3.2:
                    break
                w = (1.0 / (k ** 1.85)) * math.exp(-fk / cutoff_hz)
                ph = r.uniform(0, 6.28)
                drift = 0.3 * np.sin(2 * np.pi * r.uniform(0.05, 0.13) * t + r.uniform(0, 6.28))
                part += w * np.sin(2 * np.pi * fk * t + ph + drift)
            out[:, 0] += part * gl
            out[:, 1] += part * gr
    e = env_ar(dur, attack, release)
    return out * e[:, None] / max(1, len(notes))


def riser(dur=2.2, f_lo=220.0, f_hi=1400.0, seed=0):
    r = np.random.default_rng(seed)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    u = t / dur
    noise = r.normal(0, 1, m)
    # bandpass rising via FFT-blended two bands
    def band(sig, lo, hi):
        X = np.fft.rfft(sig)
        f = np.fft.rfftfreq(len(sig), 1.0 / SR)
        mk = 1.0 / (1.0 + (f / hi) ** 3) * 1.0 / (1.0 + (lo / np.maximum(f, 1.0)) ** 3)
        return np.fft.irfft(X * mk, len(sig))
    n_lo = band(noise, 400, 1800)
    n_hi = band(noise, 1500, 6500)
    nsig = n_lo * (1 - u) + n_hi * u
    nsig /= (np.max(np.abs(nsig)) + 1e-9)
    f = f_lo * (f_hi / f_lo) ** (u ** 1.4)
    sweep = np.sin(2 * math.pi * np.cumsum(f) / SR)
    env = u ** 2.2
    # quick cut at the end
    cut = int(0.02 * SR)
    env[-cut:] *= np.linspace(1, 0, cut)
    return (nsig * 0.7 + sweep * 0.22) * env


def downlifter(dur=1.6, seed=0):
    r = np.random.default_rng(seed + 7)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    u = t / dur
    noise = r.normal(0, 1, m)
    X = np.fft.rfft(noise)
    f = np.fft.rfftfreq(m, 1.0 / SR)
    mk = 1.0 / (1.0 + (f / 3200.0) ** 2) * 1.0 / (1.0 + (150.0 / np.maximum(f, 1.0)) ** 3)
    sig = np.fft.irfft(X * mk, m)
    sig /= (np.max(np.abs(sig)) + 1e-9)
    env = (1 - u) ** 2.4 * (1 - np.exp(-t / 0.02))
    return sig * env


def glass_tick(dur=0.09, seed=99):
    r = np.random.default_rng(seed)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    n = r.normal(0, 1, m) * np.exp(-t * 95.0)
    # highpassish alias with sine ping
    ping = np.sin(2 * math.pi * 6200.0 * t) * np.exp(-t * 70.0)
    return (n * 0.25 + ping * 0.5)


# ------------------------------------------------------------------ harmony plan
# F major. Each bar: pad voicing, bass root, pulse pattern notes (midi)
CH = {
    "Fmaj9": dict(pad=[41, 48, 57, 64, 67, 72], root=41, tones=[65, 69, 72, 76], penta=[65, 67, 69, 72, 76, 81]),
    "Bbmaj9": dict(pad=[46, 53, 58, 62, 65, 69], root=46, tones=[62, 65, 69, 70], penta=[62, 65, 69, 70, 74, 77]),
    "Dm9": dict(pad=[38, 45, 53, 60, 64, 69], root=38, tones=[62, 64, 65, 69], penta=[62, 64, 65, 69, 72, 76]),
    "Cadd9": dict(pad=[36, 43, 52, 55, 62, 67], root=36, tones=[60, 62, 64, 67], penta=[60, 62, 64, 67, 72, 74]),
    "Gm9": dict(pad=[43, 50, 57, 58, 65, 69], root=43, tones=[62, 65, 67, 70], penta=[65, 67, 70, 72, 74, 77]),
    "Csus": dict(pad=[36, 43, 48, 55, 60, 64], root=36, tones=[60, 62, 65, 67], penta=[60, 62, 64, 65, 67, 72]),
}

# bar index -> (chord, energy 0..1)   bar length = 8/3 s
PROG = [
    ("Fmaj9", 0.15), ("Fmaj9", 0.30), ("Bbmaj9", 0.45), ("Bbmaj9", 0.55),
    ("Dm9", 0.60), ("Dm9", 0.65), ("Fmaj9", 0.72), ("Cadd9", 0.78),
    ("Dm9", 0.85), ("Bbmaj9", 0.90), ("Fmaj9", 0.98), ("Cadd9", 1.00),
    ("Dm9", 0.95), ("Bbmaj9", 0.90), ("Gm9", 0.82), ("Csus", 0.80),
    ("Fmaj9", 0.60),
]

# ------------------------------------------------------------------ render layers
buffers = {k: np.zeros((N, 2)) for k in ("pad", "piano", "pluck", "bass", "drums", "bells", "fx", "shimmer")}


def render_pads():
    for b, (name, energy) in enumerate(PROG):
        t0 = b * BAR
        t1 = t0 + BAR
        ch = CH[name]
        cutoff = 1100.0 + 1500.0 * energy
        dur = BAR + 2.4
        seg = pad_chord(ch["pad"], dur, cutoff_hz=cutoff, attack=1.6, release=2.2, seed=100 + b)
        # place with overlap
        i0 = int(round((t0 - 0.5) * SR))
        i0c = max(0, i0)
        if i0c < N:
            seg2 = seg[i0c - i0:]
            n = min(len(seg2), N - i0c)
            buffers["pad"][i0c:i0c + n] += seg2[:n] * (0.11 + 0.10 * energy)
        # airy high shimmer in later half
        if energy > 0.55:
            hi_notes = [n + 12 for n in ch["pad"][-3:]]
            seg_hi = pad_chord(hi_notes, BAR + 2.0, cutoff_hz=5200.0, attack=2.0, release=2.0, seed=500 + b)
            i0c = max(0, i0)
            seg2 = seg_hi[i0c - i0:]
            n = min(len(seg2), N - i0c)
            buffers["shimmer"][i0c:i0c + n] += seg2[:n] * 0.035 * (energy - 0.4)


def render_pulse():
    """16th-note pluck arp + 8th-note bass pulse + kick."""
    for b, (name, energy) in enumerate(PROG):
        ch = CH[name]
        if b == 0:
            continue  # intro stays calm
        t0 = b * BAR
        bass_n = ch["root"] + 12 if ch["root"] < 40 else ch["root"]  # F2..C3 range
        tones = ch["tones"]
        # 16th pluck arp (starts bar 1, lighter early)
        for s in range(16):
            t = t0 + s * SIXT
            if t < 2.67 or t > 39.55:
                continue
            # accent pattern
            acc = 1.0 if s % 4 == 0 else (0.62 if s % 2 == 0 else 0.42)
            vel = acc * (0.5 + 0.5 * energy)
            if b >= 14 and s > 11:
                continue  # thin out before resolve
            idx = [0, 2, 1, 3, 2, 1, 3, 2, 0, 2, 1, 3, 2, 3, 1, 2][s]
            note = tones[idx % len(tones)] + 12
            # soft gate every 2 beats to create breathing
            if s in (7, 15) and b % 2 == 0 and energy < 0.6:
                vel *= 0.45
            pan = -0.35 if s % 2 == 0 else 0.35
            add(buffers["pluck"], t + rng.uniform(-0.004, 0.004), pluck(note), pan=pan, gain=0.085 * vel)
        # bass: 8th pulse with sidechain-ish envelope
        for s in range(8):
            t = t0 + s * EIGHTH
            if t < 2.6 or t > 39.4:
                continue
            if b >= 15 and s >= 4:
                continue
            vel = (1.0 if s == 0 else (0.82 if s == 4 else 0.55)) * (0.55 + 0.45 * energy)
            add(buffers["bass"], t, bass_pulse(bass_n), pan=0.0, gain=0.16 * vel)
        # heartbeat kick: bars from 2 on, beat 1 (and extra ghost later)
        if b >= 1:
            add(buffers["drums"], t0, heartbeat(0.42, 68, 40), pan=0.0, gain=0.20 * (0.5 + 0.5 * energy))
            if b >= 5 and b <= 14:
                add(buffers["drums"], t0 + 2 * BEAT, heartbeat(0.34, 60, 38), pan=0.0, gain=0.10 * energy)
        # ticks from bar 2
        if b >= 2 and b <= 14:
            for s in range(16):
                if s % 2 == 1 and energy > 0.35:
                    t = t0 + s * SIXT
                    add(buffers["drums"], t, glass_tick(), pan=0.25 if s % 4 == 1 else -0.25, gain=0.038 * energy)


def render_piano():
    """Sparse felt-piano ostinato & motif on top of the pulse."""
    # intro notes
    intro = [(0.55, 72, 0.62, -0.15), (1.42, 79, 0.5, 0.1), (2.18, 76, 0.5, -0.05), (2.84, 72, 0.42, 0.15)]
    for t, n, v, pan in intro:
        add(buffers["piano"], t, piano_note(n, 3.2, bright=1.15) * v, pan=pan, gain=0.16)
    # 8th-note broken-chord ostinato from bar 1 to bar 14
    for b in range(1, 15):
        name, energy = PROG[b]
        tones = CH[name]["tones"]
        root = CH[name]["root"] + 24
        notes_bar = [root, tones[1], tones[0], tones[2], root + 12, tones[2], tones[1], tones[3]]
        if b >= 13:
            notes_bar = notes_bar[:6]
        for s, n in enumerate(notes_bar):
            t = b * BAR + s * EIGHTH + rng.uniform(-0.006, 0.006)
            if t > 39.2:
                continue
            vel = (1.0 if s == 0 else (0.68 if s == 4 else 0.52)) * (0.55 + 0.45 * energy)
            pan = (-0.3 + 0.6 * (s / 7.0))
            add(buffers["piano"], t, piano_note(n, 1.8, bright=1.0) * vel, pan=pan, gain=0.145)
        # sparse high counter notes
        if energy > 0.55:
            top = CH[name]["penta"][-1] + 12
            if b % 2 == 0:
                add(buffers["piano"], b * BAR + 1.5 * BEAT, piano_note(top, 3.0, bright=1.2) * 0.5, pan=0.25, gain=0.12)
    # final resolve notes
    final = [(40.02, 72, 0.7, -0.1), (40.05, 84, 0.55, 0.15), (41.25, 79, 0.45, 0.0), (42.35, 76, 0.4, -0.1)]
    for t, n, v, pan in final:
        add(buffers["piano"], t, piano_note(n, 4.2, bright=1.1) * v, pan=pan, gain=0.16)


def render_bells():
    events = [
        (0.45, 84, 0.55, 0.1), (3.22, 89, 0.6, -0.2), (7.27, 84, 0.45, 0.2),
        (11.93, 89, 0.55, -0.15), (16.4, 84, 0.45, 0.2), (21.27, 91, 0.5, -0.2),
        (26.0, 89, 0.55, 0.15), (30.47, 84, 0.45, -0.15), (34.53, 89, 0.4, 0.2),
        (40.22, 89, 0.75, -0.1), (40.42, 84, 0.6, 0.2), (42.1, 96, 0.35, 0.1),
    ]
    for t, n, v, pan in events:
        add(buffers["bells"], t, bell(n), pan=pan, gain=0.17 * v)


def render_fx():
    # risers peaking exactly at footage cuts / reveals
    for i, (cut, dur, g) in enumerate([
        (3.20, 2.6, 0.17), (11.93, 2.2, 0.15), (21.27, 2.4, 0.17), (30.47, 2.8, 0.19),
        (39.73, 3.0, 0.20), (26.00, 2.2, 0.13), (34.53, 2.4, 0.13),
    ]):
        r = riser(dur, 180.0 + 40 * (i % 3), 1100.0 + 350 * (i % 3), seed=300 + i)
        add(buffers["fx"], cut - dur, r, pan=(-0.25 if i % 2 else 0.25), gain=g)
    # downlifters right after big cuts
    for i, (cut, g) in enumerate([(3.22, 0.08), (21.29, 0.07), (26.02, 0.07), (30.49, 0.08), (39.75, 0.10)]):
        add(buffers["fx"], cut, downlifter(1.8, seed=700 + i), pan=0.0, gain=g)
    # warm low swells ("braam-lite") entering big sections
    for t, notes, g in [(11.6, [29, 41, 48], 0.11), (25.7, [34, 41, 48], 0.12), (39.45, [29, 41, 48, 53], 0.15)]:
        dur = 3.2
        m = int(dur * SR)
        tt = np.arange(m) / SR
        sig = np.zeros(m)
        for n in notes:
            f = midi(n)
            for k in range(1, 9):
                sig += (1.0 / k ** 1.25) * np.sin(2 * math.pi * f * k * tt + 0.3 * k) * np.exp(-tt * (0.8 + 0.25 * k))
        sig *= (1 - np.exp(-tt / 0.35))
        sig /= (np.max(np.abs(sig)) + 1e-9)
        add(buffers["fx"], t, sig, pan=0.0, gain=g)
    # end-card sub boom
    add(buffers["fx"], 40.18, heartbeat(1.8, 54, 33), pan=0.0, gain=0.34)


# ------------------------------------------------------------------ reverb & mix
def make_ir(seconds=2.9, decay=0.62, seed=17):
    r = np.random.default_rng(seed)
    m = int(seconds * SR)
    tt = np.arange(m, dtype=np.float64) / SR
    ir = r.normal(0, 1, (m, 2))
    env = np.exp(-tt / decay)
    env[: int(0.014 * SR)] *= np.linspace(0, 1, int(0.014 * SR))
    ir *= env[:, None]
    ker = np.ones(9) / 9.0
    for c in range(2):
        ir[:, c] = np.convolve(ir[:, c], ker, mode="same")
        spec = np.fft.rfft(ir[:, c])
        f = np.fft.rfftfreq(m, 1.0 / SR)
        spec *= 1.0 / (1.0 + (f / 6000.0) ** 1.7)
        ir[:, c] = np.fft.irfft(spec, m)
    ir /= np.sqrt(np.sum(ir ** 2, axis=0, keepdims=True)) + 1e-9
    return ir


def reverb(stereo, mix=0.34):
    ir = make_ir()
    L = len(stereo) + len(ir) - 1
    nfft = 1 << (L - 1).bit_length()
    out = np.zeros((N + len(ir), 2))
    for c in range(2):
        s = np.fft.rfft(stereo[:, c], nfft)
        h = np.fft.rfft(ir[:, c], nfft)
        out[:, c] = np.fft.irfft(s * h, nfft)[: N + len(ir)]
    dry = np.zeros((N + len(ir), 2))
    dry[:N] = stereo
    wet = 0.88 * out + 0.12 * out[:, ::-1]
    return dry + wet * mix


print("v2: pads"); render_pads()
print("v2: pulse"); render_pulse()
print("v2: piano"); render_piano()
print("v2: bells"); render_bells()
print("v2: fx"); render_fx()

# ocean bed (very subtle)
def fft_band_noise(n, lo, hi, seed):
    r = np.random.default_rng(seed)
    x = r.normal(0, 1, n)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1.0 / SR)
    mask = np.exp(-0.5 * ((np.log(np.maximum(f, 1.0)) - math.log(math.sqrt(lo * hi))) / (0.55 * math.log(hi / lo))) ** 2)
    mask[f < lo * 0.45] = 0.0
    mask[f > hi * 1.8] = 0.0
    y = np.fft.irfft(X * mask, n)
    return y / (np.std(y) + 1e-9)


ocean = np.zeros((N, 2))
for ch, seed in ((0, 31), (1, 47)):
    wash = fft_band_noise(N, 300, 1800, seed)
    env = 0.55 + 0.22 * np.sin(2 * np.pi * 0.085 * t_all + 0.6 * ch) + 0.12 * np.sin(2 * np.pi * 0.131 * t_all + 1.4)
    ocean[:, ch] = wash * np.clip(env, 0.15, 1.0) * 0.016
oa = np.ones(N)
oa[: int(2.0 * SR)] = np.sin(np.linspace(0, math.pi / 2, int(2.0 * SR))) ** 2
oa[-int(2.2 * SR):] = np.cos(np.linspace(0, math.pi / 2, int(2.2 * SR))) ** 2
ocean *= oa[:, None]

# sidechain-style gentle duck of pad/shimmer under kick (simple beat envelope)
duck = np.ones(N)
for b in range(1, 16):
    t0 = b * BAR
    i0 = int(t0 * SR)
    seg = int(0.30 * SR)
    if i0 < N:
        n = min(seg, N - i0)
        duck[i0:i0 + n] *= 1.0 - 0.18 * np.exp(-np.arange(n) / (0.11 * SR))
buffers["pad"] *= duck[:, None]
buffers["shimmer"] *= duck[:, None]

wet_bus = buffers["piano"] + buffers["pluck"] * 0.9 + buffers["bells"] + buffers["pad"] + buffers["shimmer"] * 1.2
wet = reverb(wet_bus, mix=0.33)[:N]
dry_fx = buffers["drums"] + buffers["bass"] + buffers["fx"]
mix = wet + dry_fx + ocean

# high-pass 28 Hz
for c in range(2):
    spec = np.fft.rfft(mix[:, c])
    f = np.fft.rfftfreq(N, 1.0 / SR)
    spec *= 1.0 / np.sqrt(1.0 + (28.0 / np.maximum(f, 1e-3)) ** 4)
    mix[:, c] = np.fft.irfft(spec, N)

# fades
fi = int(0.6 * SR)
fo = int(1.5 * SR)
mix[:fi] *= (np.linspace(0, 1, fi) ** 1.5)[:, None]
mix[-fo:] *= (np.linspace(1, 0, fo) ** 1.5)[:, None]

# soft limiting & loudness
peak = float(np.max(np.abs(mix)))
mix = np.tanh(mix / peak * 1.45) / math.tanh(1.45)
rms = float(np.sqrt(np.mean(mix ** 2)))
target = 10 ** (-15.0 / 20)
mix *= target / (rms + 1e-9)
peak = float(np.max(np.abs(mix)))
if peak > 0.94:
    mix *= 0.94 / peak
print("v2 final peak %.3f rms %.2f dBFS" % (float(np.max(np.abs(mix))), 20 * math.log10(float(np.sqrt(np.mean(mix ** 2))))))

# stereo width check + write
pcm = np.clip(mix * 32767.0, -32768, 32767).astype(np.int16)
with wave.open("promo/score_v2.wav", "wb") as out:
    out.setnchannels(2)
    out.setsampwidth(2)
    out.setframerate(SR)
    out.writeframes(pcm.tobytes())
print("wrote promo/score_v2.wav", round(N / SR, 2), "s")
