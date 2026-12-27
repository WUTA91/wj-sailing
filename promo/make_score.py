"""Original ambient score for the Fushan Bay sailing promo film.

Pure synthesis (no samples): warm detuned pad, felt-piano motif, glassy bells,
ocean wash, transition whooshes and a soft sub. 48 kHz stereo, 43.5 s.
"""
import math
import wave
import numpy as np

SR = 48000
DUR = 44.95
N = int(round(DUR * SR))
t_all = np.arange(N, dtype=np.float64) / SR
rng = np.random.default_rng(20261227)


def midi(n):
    return 440.0 * 2.0 ** ((n - 69) / 12.0)


def pan_gains(p):
    """p in [-1, 1] -> equal-power L/R gains."""
    a = (p + 1.0) * 0.25 * math.pi
    return math.cos(a), math.sin(a)


def add(buf, start, sig, pan=0.0, gain=1.0):
    i0 = int(round(start * SR))
    if i0 < 0:
        sig = sig[-i0:]
        i0 = 0
    if i0 >= N or len(sig) == 0:
        return
    i1 = min(N, i0 + len(sig))
    seg = sig[: i1 - i0]
    gl, gr = pan_gains(pan)
    buf[i0:i1, 0] += seg * gl * gain
    buf[i0:i1, 1] += seg * gr * gain


def env_ar(n, attack, release):
    e = np.ones(n)
    na = min(n, max(1, int(attack * SR)))
    nr = min(n, max(1, int(release * SR)))
    e[:na] *= np.sin(np.linspace(0, math.pi / 2, na)) ** 2
    e[-nr:] *= np.cos(np.linspace(0, math.pi / 2, nr)) ** 2
    return e


# ----------------------------------------------------------------- pad
def pad_voice(freq, dur, detune_cents=5.0):
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    sig = np.zeros(n)
    for side, det in ((0, -detune_cents), (1, detune_cents)):
        f = freq * 2.0 ** (det / 1200.0)
        part = np.zeros(n)
        for k in range(1, 7):
            amp = 1.0 / (k ** 1.9)
            drift = 0.35 * np.sin(2 * np.pi * (0.07 + 0.013 * k) * t + rng.uniform(0, 6.28))
            part += amp * np.sin(2 * math.pi * f * k * t + drift + rng.uniform(0, 6.28))
        part *= 1.0 + 0.10 * np.sin(2 * math.pi * 0.11 * t + rng.uniform(0, 6.28))
        sig += part if side == 0 else part
    return sig / 2.0


def render_pad(chords):
    buf = np.zeros((N, 2))
    for t0, t1, notes in chords:
        dur = (t1 - t0) + 2.6
        env = env_ar(int(round(dur * SR)), 2.4, 2.6)
        for idx, n in enumerate(notes):
            f = midi(n)
            v = pad_voice(f, dur) * env
            pan = (-0.55 + 1.1 * (idx / max(1, len(notes) - 1))) * 0.9
            add(buf, t0 - 0.8, v, pan=pan, gain=0.055)
            # quiet sub octave for body
            if idx == 0:
                sub = np.sin(2 * math.pi * (f / 2.0) * np.arange(len(v)) / SR) * env
                add(buf, t0 - 0.8, sub, pan=0.0, gain=0.05)
    return buf


# chords: (start, end, midi notes)
CHORDS = [
    (0.0, 7.3, [50, 57, 66, 73, 76]),          # Dmaj9 — title card + opening
    (7.3, 14.6, [47, 54, 57, 62, 66]),          # Bm7
    (14.6, 21.9, [43, 50, 55, 59, 69]),         # Gmaj9
    (21.9, 29.2, [45, 52, 57, 61, 64]),         # Aadd9
    (29.2, 32.5, [47, 54, 57, 62, 66]),         # Bm7 (lift)
    (32.5, 36.0, [43, 50, 55, 59, 66]),         # Gmaj7
    (36.0, 39.9, [50, 57, 62, 66, 69]),         # Dmaj
    (39.9, 44.7, [50, 57, 64, 66, 74]),         # Dmaj9 resolve (end card)
]

# ----------------------------------------------------------------- felt piano
def piano_note(n, dur=3.2):
    f = midi(n)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    sig = np.zeros(m)
    for k in range(1, 9):
        fk = f * k * math.sqrt(1.0 + 0.00035 * k * k)
        amp = (1.0 / (k ** 1.75)) * np.exp(-t * (0.75 + 0.42 * k))
        sig += amp * np.sin(2 * math.pi * fk * t + 0.2 * k)
    # soft mallet / felt attack transient
    thump = rng.normal(0, 1, m) * np.exp(-t * 90.0)
    sig += 0.06 * thump
    attack = 1.0 - np.exp(-t / 0.006)
    sig *= attack
    # gentle low-pass-ish smoothing by averaging a short window (first ms)
    sig[-int(0.15 * SR):] *= np.cos(np.linspace(0, math.pi / 2, int(0.15 * SR))) ** 2
    return sig


def render_piano(events):
    buf = np.zeros((N, 2))
    for t0, n, vel, pan in events:
        sig = piano_note(n) * vel
        add(buf, t0, sig, pan=pan, gain=0.16)
    return buf


PIANO = [
    # title card
    (0.7, 74, 0.52, -0.2), (1.85, 69, 0.42, 0.2), (2.75, 78, 0.36, 0.25),
    # s1 opening glide
    (4.05, 81, 0.45, -0.2), (5.2, 78, 0.42, 0.2), (6.35, 76, 0.4, 0.05),
    # s2 pass
    (7.85, 71, 0.48, 0.25), (9.15, 78, 0.46, -0.2), (10.45, 81, 0.42, 0.3),
    (11.5, 78, 0.38, -0.1),
    # s3 hero
    (12.35, 67, 0.44, -0.25), (13.5, 74, 0.48, 0.2), (14.65, 71, 0.42, -0.1),
    (15.75, 69, 0.4, 0.25),
    # s4 tack
    (17.0, 76, 0.48, -0.2), (18.3, 73, 0.44, 0.2), (19.55, 69, 0.42, -0.1),
    (20.45, 78, 0.46, 0.25),
    # s5/6 helm + top
    (21.95, 76, 0.42, -0.15), (23.35, 81, 0.44, 0.2), (24.55, 78, 0.4, -0.2),
    (25.55, 74, 0.4, 0.1),
    # s7 orbit
    (26.6, 71, 0.42, 0.15), (27.8, 74, 0.45, -0.2), (28.95, 78, 0.44, 0.2),
    (29.85, 81, 0.4, 0.22),
    # s8 slow-mo pass
    (31.2, 76, 0.46, -0.15), (32.4, 79, 0.42, 0.25), (33.55, 78, 0.4, -0.1),
    # s9 closing
    (35.0, 74, 0.44, 0.0), (36.4, 78, 0.4, 0.2), (37.8, 71, 0.36, -0.15),
    # end card
    (40.35, 74, 0.5, 0.0), (41.65, 81, 0.4, 0.2), (43.0, 78, 0.34, -0.12),
]

# ----------------------------------------------------------------- bells
def bell(freq, dur=4.0):
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    sig = np.sin(2 * math.pi * freq * t) * np.exp(-t * 1.25)
    sig += 0.35 * np.sin(2 * math.pi * freq * 2.01 * t) * np.exp(-t * 2.6)
    sig += 0.12 * np.sin(2 * math.pi * freq * 3.02 * t) * np.exp(-t * 4.0)
    sig *= 1.0 - np.exp(-t / 0.02)
    return sig


def render_bells(events):
    buf = np.zeros((N, 2))
    for t0, n, vel, pan in events:
        add(buf, t0, bell(midi(n)), pan=pan, gain=0.05 * vel)
    return buf


BELLS = [
    (0.5, 86, 0.75, 0.15), (0.72, 90, 0.5, -0.2), (3.25, 88, 0.45, 0.1),
    (7.3, 90, 0.42, -0.2), (14.6, 86, 0.5, 0.2), (21.9, 88, 0.4, -0.15),
    (29.2, 90, 0.45, 0.1), (32.5, 86, 0.38, -0.2), (36.0, 88, 0.45, 0.15),
    (40.25, 90, 0.8, -0.1), (40.45, 86, 0.6, 0.2), (42.6, 93, 0.35, 0.1),
]

# ----------------------------------------------------------------- ocean + air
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


def render_ocean():
    buf = np.zeros((N, 2))
    for ch, seed in ((0, 11), (1, 29)):
        wash = fft_band_noise(N, 260, 1900, seed)
        env = 0.55 + 0.22 * np.sin(2 * math.pi * 0.085 * t_all + 0.6 * ch)
        env += 0.14 * np.sin(2 * math.pi * 0.137 * t_all + 1.7 + ch)
        env += 0.10 * np.sin(2 * math.pi * 0.061 * t_all + 2.3)
        env = np.clip(env, 0.15, 1.0)
        air = fft_band_noise(N, 2200, 6500, seed + 100)
        buf[:, ch] += wash * env * 0.028 + air * (0.55 + 0.2 * np.sin(2 * math.pi * 0.11 * t_all + ch)) * 0.008
    fade = np.ones(N)
    n_in, n_out = int(2.0 * SR), int(2.5 * SR)
    fade[:n_in] = np.sin(np.linspace(0, math.pi / 2, n_in)) ** 2
    fade[-n_out:] = np.cos(np.linspace(0, math.pi / 2, n_out)) ** 2
    return buf * fade[:, None]


# ----------------------------------------------------------------- whoosh / boom
def whoosh(dur=1.5, peak_at=0.72, bright=5200, seed=0):
    r = np.random.default_rng(seed)
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    x = r.normal(0, 1, m)
    # time-varying lowpass: blend a brighter and darker filtered noise
    def band(sig, lo, hi):
        X = np.fft.rfft(sig)
        f = np.fft.rfftfreq(len(sig), 1.0 / SR)
        mask = 1.0 / (1.0 + (f / hi) ** 3)
        mask *= 1.0 / (1.0 + (lo / np.maximum(f, 1.0)) ** 3)
        return np.fft.irfft(X * mask, len(sig))
    brightn = band(x, 500, bright)
    darkn = band(x, 120, 1400)
    env = np.zeros(m)
    pk = peak_at * dur
    rise = t < pk
    env[rise] = (t[rise] / pk) ** 2.4
    fall = ~rise
    env[fall] = np.exp(-(t[fall] - pk) * 7.5 / max(0.2, dur * (1 - peak_at)))
    mix = np.clip((t / pk), 0, 1) ** 1.5
    sig = (brightn * mix + darkn * (1 - mix * 0.7)) * env
    sig /= np.max(np.abs(sig)) + 1e-9
    return sig


def boom(dur=1.8, f0=58.0, f1=38.0):
    m = int(round(dur * SR))
    t = np.arange(m, dtype=np.float64) / SR
    f = f1 + (f0 - f1) * np.exp(-t * 5.0)
    ph = 2 * math.pi * np.cumsum(f) / SR
    sig = np.sin(ph) * np.exp(-t * 2.6)
    sig += 0.25 * np.sin(2 * ph) * np.exp(-t * 5.0)
    sig *= 1.0 - np.exp(-t / 0.008)
    return sig


def render_fx():
    buf = np.zeros((N, 2))
    cuts = [3.2, 7.27, 11.93, 16.4, 21.27, 24.13, 26.0, 30.47, 34.53]
    for i, cut in enumerate(cuts):
        w = whoosh(1.5, 0.72, bright=4200 + 400 * (i % 3), seed=100 + i)
        add(buf, cut - 1.0, w, pan=-0.35 if i % 2 else 0.35, gain=0.085)
    # title card soft impact + end-card resolve boom
    add(buf, 0.42, boom(1.8, 62, 42), pan=0.0, gain=0.18)
    add(buf, 40.25, boom(2.4, 55, 34), pan=0.0, gain=0.28)
    add(buf, 40.25, whoosh(2.2, 0.30, bright=3600, seed=500), pan=0.0, gain=0.06)
    return buf


# ----------------------------------------------------------------- reverb
def make_ir(seconds=2.8, decay=0.52, seed=7):
    r = np.random.default_rng(seed)
    m = int(seconds * SR)
    tt = np.arange(m, dtype=np.float64) / SR
    ir = r.normal(0, 1, (m, 2))
    # exponential decay + early build-up; soften highs by smoothing noise
    env = np.exp(-tt / decay)
    env[: int(0.012 * SR)] *= np.linspace(0, 1, int(0.012 * SR))
    ir *= env[:, None]
    # smooth (low-pass) via cumulative moving average twice
    k = 9
    ker = np.ones(k) / k
    for c in range(2):
        ir[:, c] = np.convolve(ir[:, c], ker, mode="same")
    # gentle high trim
    for c in range(2):
        spec = np.fft.rfft(ir[:, c])
        f = np.fft.rfftfreq(m, 1.0 / SR)
        spec *= 1.0 / (1.0 + (f / 5200.0) ** 1.6)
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
        y = np.fft.irfft(s * h, nfft)[: N + len(ir)]
        out[:, c] = y
    dry = np.zeros((N + len(ir), 2))
    dry[:N] = stereo
    wet = out
    # keep reverb mostly stereo, a little cross-feed
    wet_mix = 0.88 * wet + 0.12 * wet[:, ::-1]
    return dry + wet_mix * mix


# ----------------------------------------------------------------- build & master
print("rendering pad...")
pad = render_pad(CHORDS)
print("rendering piano...")
piano = render_piano(PIANO)
print("rendering bells...")
bells = render_bells(BELLS)
print("rendering ocean...")
ocean = render_ocean()
print("rendering fx...")
fx = render_fx()

wet_bus = pad + piano + bells
wet_bus = reverb(wet_bus, mix=0.36)[:N]
mix = wet_bus + ocean + fx

# high-pass rumble at ~28 Hz
for c in range(2):
    spec = np.fft.rfft(mix[:, c])
    f = np.fft.rfftfreq(N, 1.0 / SR)
    spec *= 1.0 / np.sqrt(1.0 + (28.0 / np.maximum(f, 1e-3)) ** 4)
    mix[:, c] = np.fft.irfft(spec, N)

# global fades
fade_in = int(0.8 * SR)
fade_out = int(1.6 * SR)
mix[:fade_in] *= np.linspace(0, 1, fade_in)[:, None] ** 1.5
mix[-fade_out:] *= np.linspace(1, 0, fade_out)[:, None] ** 1.5

# gentle bus compression via soft saturation then normalise
peak = np.max(np.abs(mix))
gain = 0.95 / peak
mix = np.tanh(mix * gain * 1.15) / np.tanh(1.15)
rms = float(np.sqrt(np.mean(mix ** 2)))
print("pre-norm peak %.3f rms %.4f" % (float(np.max(np.abs(mix))), rms))
# target healthy film mix loudness (~-17 dBFS RMS)
target_rms = 10 ** (-17.5 / 20)
mix *= target_rms / (rms + 1e-9)
peak = float(np.max(np.abs(mix)))
if peak > 0.97:
    mix *= 0.97 / peak
print("final peak %.3f rms %.2f dBFS" % (float(np.max(np.abs(mix))), 20 * math.log10(float(np.sqrt(np.mean(mix ** 2))))))

pcm = np.clip(mix * 32767.0, -32768, 32767).astype(np.int16)
out = wave.open("promo/score.wav", "wb")
out.setnchannels(2)
out.setsampwidth(2)
out.setframerate(SR)
out.writeframes(pcm.tobytes())
out.close()
print("wrote promo/score.wav", round(N / SR, 2), "s")
