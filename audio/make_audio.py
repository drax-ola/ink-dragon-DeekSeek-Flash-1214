#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
《墨龙》 (Ink Dragon) — original 20.000 s cinematic soundtrack, fully procedural.

Everything you hear is synthesized from mathematical primitives in this file:
  * guqin  — modal plucked-string synthesis (decaying partials, body EQ, slides,
             natural-harmonic "fan yin" bell tones)
  * xiao   — additive bamboo-flute model with portamento, delayed vibrato,
             breath-noise chiff and valley echo
  * erhu   — bowed band-limited saw-stack through nasal formant resonators,
             vibrato + expressive slides
  * dagu   — pitched sine-drop thump + skin noise + body modes + room
  * strings / brass / choir — detuned band-limited wavetable (additive) stacks,
             dark/bright cross-fading, formant-filtered choir
  * sound design — ink drop, ripples, whooshes, wind, cloud rush, crane calls,
             dragon roar, sub booms, metallic scale clinks, brush-on-paper,
             seal stamp
  * reverb — procedurally generated stereo impulse responses (band-dependent
             decay, early reflections, predelay) applied by FFT convolution

No samples, no sample libraries, no downloads, no AI audio generators.
Deterministic: every random stream is seeded from a fixed constant.

Usage:
    python3 make_audio.py                 # render WAV + analysis.md + PNG
    python3 make_audio.py --wav-only      # render WAV only
    python3 make_audio.py --no-png        # skip the matplotlib figure

Dependencies: numpy>=2, scipy>=1.11, matplotlib (only for the figure).
Output: molong_soundtrack.wav  (48 kHz / 24-bit PCM / stereo / 20.000 s)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
import wave
from pathlib import Path

import numpy as np
from scipy import signal

# --------------------------------------------------------------------------
# global session constants
# --------------------------------------------------------------------------
SR = 48000
DURATION = 20.0
N = int(round(SR * DURATION))          # 960 000 samples — exactly 20.000 s
PAD_S = 3.0                            # render overhang so tails can ring past 20 s
NL = N + int(SR * PAD_S)
ROOT = Path(__file__).resolve().parent
WAV_PATH = ROOT / "molong_soundtrack.wav"
PNG_PATH = ROOT / "soundtrack_spec.png"
MD_PATH = ROOT / "analysis.md"
MASTER_SEED = 20261215

SEGMENTS = [
    ("Act 1", "墨落无声", 0.00, 1.20),
    ("Act 2", "墨化天地", 1.20, 3.00),
    ("Act 3", "山河初现", 3.00, 4.80),
    ("Act 4", "墨龙腾空", 4.80, 7.70),
    ("Act 5", "穿云入雾", 7.70, 9.20),
    ("Act 6", "神龙迎面", 9.20, 12.30),
    ("Act 7", "贴身穿行", 12.30, 13.80),
    ("Act 8", "游龙成圆", 13.80, 16.90),
    ("Act 9", "墨龙落印", 16.90, 20.00),
]

AI = math.pi / 2.0


# --------------------------------------------------------------------------
# small utilities
# --------------------------------------------------------------------------
def db(x: float) -> float:
    """dB -> linear amplitude."""
    return 10.0 ** (x / 20.0)


def lin2db(x):
    return 20.0 * np.log10(np.maximum(np.asarray(x, dtype=float), 1e-12))


_NOTE_RE = re.compile(r"^([A-Ga-g])([#b]?)(-?\d)$")
_SEMI = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def m(name) -> float:
    """Note name ('D3', 'F#4', 'Bb2') or number -> MIDI pitch."""
    if isinstance(name, (int, float)):
        return float(name)
    mt = _NOTE_RE.match(str(name).strip())
    if not mt:
        raise ValueError(f"bad note name: {name!r}")
    letter, accidental, octave = mt.groups()
    v = _SEMI[letter.upper()] + (1 if accidental == "#" else -1 if accidental == "b" else 0)
    return 12.0 * (int(octave) + 1) + v


def hz(name) -> float:
    """Note name or MIDI pitch -> frequency in Hz (A4 = 440)."""
    return 440.0 * 2.0 ** ((m(name) - 69.0) / 12.0)


def nname(name) -> str:
    """Normalize note-name argument: numbers are converted to nearest MIDI note name."""
    if isinstance(name, str):
        return name
    names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    mm = int(round(name))
    return f"{names[mm % 12]}{mm // 12 - 1}"


def semi_ratio(semitones):
    return 2.0 ** (np.asarray(semitones, dtype=float) / 12.0)


def smoothstep(x, a=0.0, b=1.0):
    """C1-continuous 0..1 ramp on [a, b]."""
    u = np.clip((np.asarray(x, dtype=float) - a) / (b - a), 0.0, 1.0)
    return u * u * (3.0 - 2.0 * u)


def cosine_window(n, rise=0.0, fall=0.0):
    """1-D window with raised-cosine rise/fall given in samples."""
    env = np.ones(n, dtype=float)
    ri = int(min(max(rise, 0), n))
    fa = int(min(max(fall, 0), n))
    if ri > 0:
        env[:ri] = 0.5 - 0.5 * np.cos(np.linspace(0.0, np.pi, ri, endpoint=False))
    if fa > 0:
        env[n - fa:] *= 0.5 + 0.5 * np.cos(np.linspace(0.0, np.pi, fa, endpoint=False))
    return env


def edge_fade(x, fin=0.003, fout=0.01):
    """Apply short raised-cosine fades at both ends (avoids clicks)."""
    n = x.shape[-1]
    env = cosine_window(n, int(fin * SR), int(fout * SR))
    return x * env


def interp_env(n, points, smooth=True):
    """Piecewise-linear (optionally smoothstepped) envelope from [(t_sec, value), ...]."""
    if not points:
        return np.ones(n)
    tp = np.array([p[0] for p in points], dtype=float)
    vp = np.array([p[1] for p in points], dtype=float)
    tt = np.arange(n) / SR
    y = np.interp(tt, tp, vp)
    if smooth and len(points) > 1:
        # light smoothing kernel (~15 ms) removes corner kinks without changing timing
        k = max(3, int(0.012 * SR) | 1)
        ker = np.hanning(k)
        ker /= ker.sum()
        y = np.convolve(np.pad(y, (k // 2, k // 2), mode="edge"), ker, mode="valid")
        y = y[:n]
    return y


def pan_gains(pan):
    """Equal-power pan, pan in [-1, 1] -> (gL, gR)."""
    th = (float(np.clip(pan, -1.0, 1.0)) + 1.0) * 0.25 * math.pi
    return math.cos(th), math.sin(th)


def to_stereo(x, pan=0.0):
    """Mono -> stereo with equal-power pan. Stereo input is passed through."""
    if x.ndim == 2:
        return x
    gl, gr = pan_gains(pan)
    return np.stack([x * gl, x * gr])


def stereo_width(x, pan=0.0, width=0.0):
    """Place a stereo image: balance via pan, optional mid/side width scaling."""
    if x.ndim == 1:
        return to_stereo(x, pan)
    if width == 0.0 and pan == 0.0:
        return x
    gl, gr = pan_gains(pan)
    mid = 0.5 * (x[0] + x[1])
    side = 0.5 * (x[0] - x[1]) * (1.0 + width)
    return np.stack([(mid + side) * gl, (mid - side) * gr])


def fade_array(x, fin=0.0, fout=0.0):
    return edge_fade(x, fin, fout)


def rms_db(x, lo=None, hi=None):
    if x.ndim == 2:
        y = x[:, lo:hi].ravel()
    else:
        y = x[lo:hi]
    return 20.0 * math.log10(max(float(np.sqrt(np.mean(y * y))), 1e-12))


def peak_db(x):
    return 20.0 * math.log10(max(float(np.max(np.abs(x))), 1e-12))


def fft_convolve(x, h, out_len):
    """Stereo FFT convolution along last axis. x, h shape (2, n)."""
    nfft = 1 << (x.shape[-1] + h.shape[-1] - 2).bit_length()
    X = np.fft.rfft(x, nfft, axis=-1)
    H = np.fft.rfft(h, nfft, axis=-1)
    y = np.fft.irfft(X * H, nfft, axis=-1)[..., :out_len]
    return y


# --------------------------------------------------------------------------
# filters (scipy.signal wrappers, all operate on last axis)
# --------------------------------------------------------------------------
def lp(x, fc, order=2):
    sos = signal.butter(order, min(fc, 0.49 * SR), "lowpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def hp(x, fc, order=2):
    sos = signal.butter(order, max(fc, 5.0), "highpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def bp(x, lo, hi, order=2):
    sos = signal.butter(order, [max(lo, 5.0), min(hi, 0.49 * SR)], "bandpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def peak_eq(x, f0, q, gain_db):
    """Resonant peaking EQ (adds a bell-shaped boost/cut around f0)."""
    b, a = signal.iirpeak(f0, q, fs=SR)
    res = signal.lfilter(b, a, x, axis=-1)
    return x + (db(gain_db) - 1.0) * res


def shelf_high(x, f0, gain_db, order=2):
    """Simple high shelf built from a cross-over mix."""
    g = db(gain_db)
    high = hp(x, f0, order)
    return x + (g - 1.0) * high


def shelf_low(x, f0, gain_db, order=2):
    g = db(gain_db)
    low = lp(x, f0, order)
    return x + (g - 1.0) * low


def norm_peak(x, target=1.0):
    p = float(np.max(np.abs(x)))
    return x * (target / p) if p > 0 else x


def norm_rms(x, target=1.0):
    r = float(np.sqrt(np.mean(x * x)))
    return x * (target / r) if r > 0 else x


def pink_noise(n, rng, channel_axis=True):
    """Pink-ish noise (1/f) via spectral shaping, normalized to unit RMS."""
    white = rng.standard_normal(n)
    spec = np.fft.rfft(white)
    f = np.fft.rfftfreq(n, 1.0 / SR)
    scale = 1.0 / np.sqrt(np.maximum(f, 20.0))
    scale[f < 20.0] = 0.0
    y = np.fft.irfft(spec * scale, n)
    return y / max(np.sqrt(np.mean(y * y)), 1e-12)


def brown_noise(n, rng):
    white = rng.standard_normal(n)
    spec = np.fft.rfft(white)
    f = np.fft.rfftfreq(n, 1.0 / SR)
    scale = 1.0 / np.maximum(f, 20.0)
    scale[f < 20.0] = 0.0
    y = np.fft.irfft(spec * scale, n)
    return y / max(np.sqrt(np.mean(y * y)), 1e-12)


# --------------------------------------------------------------------------
# procedural impulse responses (convolution reverb)
# --------------------------------------------------------------------------
_IR_CACHE: dict[str, np.ndarray] = {}


def make_reverb_ir(kind="hall"):
    """Create a stereo algorithmic impulse response.

    The IR is a sum of independently decaying noise bands (frequency-dependent
    T60 — lows ring longer than highs), plus discrete early reflections and a
    pre-delay.  Independent L/R noise decorrelates the wet field.
    """
    if kind in _IR_CACHE:
        return _IR_CACHE[kind]
    specs = {
        "hall": dict(
            rt=2.65, dur=4.2, predelay=0.030, seed=7101, early=0.22,
            bands=[
                (28, 85, 1.28, 0.70), (85, 190, 1.22, 0.95), (190, 430, 1.12, 1.0),
                (430, 950, 1.02, 1.0), (950, 2000, 0.88, 0.97), (2000, 4000, 0.72, 0.90),
                (4000, 7500, 0.55, 0.76), (7500, 14000, 0.38, 0.52),
            ],
            build=0.025,
        ),
        "room": dict(
            rt=0.62, dur=1.10, predelay=0.007, seed=7202, early=0.60,
            bands=[
                (45, 160, 1.18, 0.85), (160, 420, 1.05, 1.0), (420, 1000, 0.95, 1.0),
                (1000, 2300, 0.82, 0.95), (2300, 5000, 0.65, 0.82), (5000, 11000, 0.45, 0.60),
            ],
            build=0.006,
        ),
        "plate": dict(
            rt=1.75, dur=2.8, predelay=0.012, seed=7303, early=0.10,
            bands=[
                (150, 400, 1.05, 0.80), (400, 950, 1.00, 0.95), (950, 2000, 0.95, 1.0),
                (2000, 4200, 0.82, 0.92), (4200, 8000, 0.62, 0.75), (8000, 14000, 0.42, 0.5),
            ],
            build=0.04,
        ),
    }
    s = specs[kind]
    rng = np.random.default_rng(s["seed"])
    n_tail = int((s["dur"] - s["predelay"]) * SR)
    tt = np.arange(n_tail) / SR
    ir = np.zeros((2, n_tail))
    for lo, hi, fac, weight in s["bands"]:
        t60 = s["rt"] * fac
        bw = max(hi - lo, 1.0)
        for ch in range(2):
            nz = rng.standard_normal(n_tail)
            sos = signal.butter(2, [lo, min(hi, 0.49 * SR)], "bandpass", fs=SR, output="sos")
            y = signal.sosfilt(sos, nz)
            y = y / max(np.sqrt(np.mean(y * y)), 1e-12)
            env = np.exp(-6.907755 * tt / t60)
            z = y * env * smoothstep(tt, 0.0, s["build"])
            # Equal *energy* weighting per band (weight^2 * bandwidth) gives a
            # controlled, near-flat frequency response instead of a runaway
            # low-mid boost.
            z /= max(np.sqrt(np.sum(z * z)), 1e-12)
            ir[ch] += weight * math.sqrt(bw) * z
    # unit diffuse energy per channel
    for ch in range(2):
        ir[ch] /= np.sqrt(np.sum(ir[ch] ** 2))
    # gentle fade-out at the very end
    fade = int(0.15 * SR)
    ir[:, -fade:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fade))
    # early reflections (patterned, deterministic)
    early = np.zeros((2, int(0.16 * SR)))
    er = np.random.default_rng(s["seed"] + 99)
    taps = [(0.011, 0.55, -0.6), (0.017, 0.42, 0.7), (0.023, 0.34, -0.3), (0.031, 0.28, 0.5),
            (0.041, 0.23, -0.8), (0.053, 0.18, 0.2), (0.067, 0.14, 0.6), (0.083, 0.11, -0.4),
            (0.101, 0.085, 0.3), (0.127, 0.06, -0.5)]
    for d, g, p in taps:
        i = int(d * SR)
        if i >= early.shape[1]:
            continue
        gl, gr = pan_gains(p * 0.8)
        blip = er.standard_normal(24) * np.hanning(24)
        blip = lp(blip, 4200, 2)
        early[0, i:i + len(blip)] += g * gl * blip
        early[1, i:i + len(blip)] += g * gr * blip
    for ch in range(2):
        early[ch] /= max(np.sqrt(np.sum(early[ch] ** 2)), 1e-12)
    pre = int(s["predelay"] * SR)
    ir_full = np.zeros((2, pre + ir.shape[1]))
    ir_full[:, pre:pre + ir.shape[1]] = ir
    # mix early reflections in after predelay; `early` is an energy ratio
    elen = min(early.shape[1], ir_full.shape[1] - pre)
    ir_full[:, pre:pre + elen] += early[:, :elen] * s["early"]
    # initial energy normalisation, then spectral calibration so the average
    # power gain over the musical band (100 Hz - 3.5 kHz) is unity.  This makes
    # a send of 0.5 produce a wet field roughly 6 dB below the dry signal.
    for ch in range(2):
        e = np.sqrt(np.sum(ir_full[ch] ** 2))
        ir_full[ch] /= e
    nfft = 1 << 19
    spec = np.abs(np.fft.rfft(ir_full[0], nfft)) ** 2
    fr = np.fft.rfftfreq(nfft, 1.0 / SR)
    band = (fr >= 100.0) & (fr <= 3500.0)
    gain_ref = math.sqrt(float(np.mean(spec[band])))
    ir_full /= gain_ref
    _IR_CACHE[kind] = ir_full
    return ir_full


# bus -> reverb send configuration
BUS_SENDS = {
    "guqin":     {"hall": 0.55, "room": 0.14},
    "xiao":      {"hall": 0.62, "room": 0.08},
    "xiao_echo": {"hall": 0.55, "room": 0.05},
    "erhu":      {"hall": 0.50, "room": 0.06},
    "strings":   {"hall": 0.50, "room": 0.08},
    "brass":     {"hall": 0.48, "room": 0.10},
    "choir":     {"hall": 0.66, "room": 0.04},
    "drums":     {"hall": 0.22, "room": 0.28},
    "fx":        {"hall": 0.30, "room": 0.10},
    "wind":      {"hall": 0.16, "room": 0.00},
    "bells":     {"hall": 0.66, "room": 0.08},
    "roar":      {"hall": 0.40, "room": 0.20},
    "crane":     {"hall": 0.74, "room": 0.04},
    "brush":     {"hall": 0.26, "room": 0.10},
    "echo":      {"hall": 0.55, "room": 0.00},
    "sub":       {"hall": 0.00, "room": 0.00},
    "dry":       {"hall": 0.00, "room": 0.00},
    "hall_extra": {"hall": 1.00, "room": 0.00, "dry": 0.00},
    "room_extra": {"hall": 0.00, "room": 1.00, "dry": 0.00},
}


class Mix:
    """Multi-bus mixer with shared stereo reverb sends."""

    def __init__(self, n=NL):
        self.n = n
        self.buses: dict[str, np.ndarray] = {}
        self.event_log: list[dict] = []
        self.act_gain = 1.0

    def bus(self, name):
        if name not in self.buses:
            self.buses[name] = np.zeros((2, self.n), dtype=np.float64)
        return self.buses[name]

    def add(self, bus, audio, t, gain_db=0.0, pan=0.0, label=None, width=0.0):
        """Add mono/stereo audio at time t (seconds). gain_db is relative to synth peak."""
        a = np.asarray(audio, dtype=np.float64)
        if a.ndim == 1:
            a = to_stereo(a, pan)
        elif width != 0.0 or pan != 0.0:
            a = stereo_width(a, pan, width)
        g = db(gain_db) * self.act_gain
        i0 = int(round(t * SR))
        if i0 < 0:
            a = a[:, -i0:]
            i0 = 0
        i1 = min(self.n, i0 + a.shape[1])
        if i1 <= i0:
            return
        self.bus(bus)[:, i0:i1] += g * a[:, : i1 - i0]
        if label is not None:
            self.event_log.append({"bus": bus, "label": label, "t": float(t), "gain_db": float(gain_db)})

    def mixdown(self, verbose=True):
        """Sum buses, apply convolution reverbs, return 2 x NL array."""
        dry = np.zeros((2, self.n))
        hall_in = np.zeros((2, self.n))
        room_in = np.zeros((2, self.n))
        for name, buf in self.buses.items():
            cfg = BUS_SENDS.get(name, {"hall": 0.35, "room": 0.05})
            if cfg.get("dry", 1.0) != 0.0:
                dry += buf * cfg.get("dry", 1.0)
            if cfg.get("hall", 0.0):
                hall_in += buf * cfg["hall"]
            if cfg.get("room", 0.0):
                room_in += buf * cfg["room"]
        if verbose:
            print(f"    dry RMS {rms_db(dry):6.1f} dB | hall send RMS {rms_db(hall_in):6.1f} dB | "
                  f"room send RMS {rms_db(room_in):6.1f} dB")
        wet_hall = fft_convolve(hall_in, make_reverb_ir("hall"), self.n)
        wet_room = fft_convolve(room_in, make_reverb_ir("room"), self.n)
        if verbose:
            print(f"    wet hall RMS {rms_db(wet_hall):6.1f} dB | wet room RMS {rms_db(wet_room):6.1f} dB")
        return dry + wet_hall + wet_room


# --------------------------------------------------------------------------
# band-limited wavetables (additive saw / custom spectra)
# --------------------------------------------------------------------------
_WT_CACHE: dict[tuple, np.ndarray] = {}
WT_LEN = 4096


def saw_table(freq, max_freq=12000.0, rolloff=1.0, odd_bias=0.0):
    """Band-limited sawtooth table (sum of sines) for a given fundamental.

    Only harmonics below max_freq are included -> no aliasing at that pitch.
    odd_bias in [0, 1]: 1 = square-like (odd harmonics only), 0 = full saw.
    """
    key = (round(float(freq), 3), round(float(max_freq), 1), round(float(rolloff), 3),
           round(float(odd_bias), 2))
    if key in _WT_CACHE:
        return _WT_CACHE[key]
    kmax = max(1, int(max_freq // freq))
    x = np.arange(WT_LEN) / WT_LEN
    tab = np.zeros(WT_LEN)
    for k in range(1, kmax + 1):
        amp = 1.0 / (k ** rolloff)
        if odd_bias > 0.0 and (k % 2 == 0):
            amp *= (1.0 - odd_bias)
        tab += amp * np.sin(2.0 * np.pi * k * x)
    tab /= max(float(np.max(np.abs(tab))), 1e-9)
    _WT_CACHE[key] = tab
    return tab


def read_wt(table, phase):
    """Read a wavetable with linear interpolation; phase in cycles."""
    L = table.shape[0]
    idx = (phase % 1.0) * L
    i0 = idx.astype(np.int64)
    frac = idx - i0
    i0 %= L
    i1 = i0 + 1
    i1[i1 == L] = 0
    return table[i0] * (1.0 - frac) + table[i1] * frac


def contour_phase(n, freq, semitone):
    """Integrate a time-varying pitch contour (in semitones relative to freq)."""
    f = freq * 2.0 ** (np.asarray(semitone, dtype=float) / 12.0)
    return np.cumsum(f) / SR, f


def random_phase(rng):
    return float(rng.uniform(0.0, 1.0))


# --------------------------------------------------------------------------
# GUQIN — modal plucked string + body resonance
# --------------------------------------------------------------------------
def guqin_pluck(note, dur=2.4, bright=0.48, tau=2.1, slide=0.0, slide_time=0.11,
                vib=0.0, seed=0, attack=0.0025, release=0.12, body=1.0,
                transient=1.0, metallic=0.0):
    """Open-string guqin tone.

    Modal string model: each partial decays with its own rate (higher partials
    die faster), slight inharmonic stretch, slow amplitude beating between
    near-unison modes, optional pitch slide (arriving from `slide` semitones
    away) and 'yin' vibrato.  A pluck transient, wooden body EQ and a 6 kHz
    air roll-off complete the voice.  Returns mono.
    """
    f0 = hz(note)
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 7919 + 13)
    # pitch contour ---------------------------------------------------------
    semi = np.zeros(n)
    if abs(slide) > 1e-6:
        semi += slide * np.exp(-t / max(slide_time, 1e-3))
    if vib > 0.0:
        semi += vib * np.sin(2.0 * np.pi * 5.1 * t + 0.4) * smoothstep(t, 0.28, 0.8) * np.exp(-t / 3.0)
    ph = 2.0 * np.pi * np.cumsum(f0 * 2.0 ** (semi / 12.0)) / SR
    # partials --------------------------------------------------------------
    kmax = int(max(4, min(30, 9500.0 // f0)))
    B = 0.00010 + 0.00025 * metallic
    x = np.zeros(n)
    for k in range(1, kmax + 1):
        if k > 1 and k * f0 > 10500.0:
            break
        # brightness controls how quickly the upper partial ladder falls away
        a0 = (1.0 / k ** 1.18) * math.exp(-(k - 1) / (2.2 + 7.5 * bright))
        if k == 1:
            a0 = 1.0
        tau_k = tau / (1.0 + 0.20 * (k - 1) ** 1.35)
        stretch = 1.0 + 0.5 * B * k * k
        decay = np.exp(-t / tau_k)
        # slight beating of near-unison string modes
        if k <= 7:
            bf = rng.uniform(0.25, 1.25)
            am = 1.0 + rng.uniform(0.06, 0.16) * np.sin(2.0 * np.pi * bf * t + rng.uniform(0, 6.283))
            decay = decay * am
        x += a0 * decay * np.sin(k * ph * stretch + rng.uniform(0.0, 6.283))
    # the very top partials fade in over the first milliseconds (pluck physics)
    # transient: soft fingernail / nail-on-silk noise
    nt = int(0.012 * SR)
    tr = rng.standard_normal(nt) * np.exp(-np.arange(nt) / SR / 0.0035)
    tr = bp(tr, 900.0 + 1600.0 * bright, 3800.0 + 1800.0 * bright, 2)
    x[:nt] += transient * 0.10 * (0.4 + bright) * tr
    # amplitude envelope / edges -------------------------------------------
    env = cosine_window(n, int(attack * SR), int(min(release, dur * 0.4) * SR))
    x *= env
    # body resonance ("wooden box"): gentle modal peaks
    if body > 0.0:
        x = peak_eq(x, 165.0, 1.6, 2.2 * body)
        x = peak_eq(x, 330.0, 1.7, 3.0 * body)
        x = peak_eq(x, 590.0, 2.0, 1.8 * body)
        x = peak_eq(x, 1250.0, 1.4, 1.0 * body)
        x = peak_eq(x, 2300.0, 1.8, -0.8 * body)
    # mellow top end (guqin is a dark, intimate instrument)
    x = lp(x, 5200.0 + 3500.0 * bright, 2)
    x = hp(x, 45.0, 2)
    x *= env
    return norm_peak(x, 1.0)


def guqin_harmonic(note, dur=2.6, bright=0.6, tau=2.4, seed=0, attack=0.003,
                   release=0.15, pan=0.0, shimmer=0.0):
    """Guqin natural harmonic (泛音) — pure, bell-like, long-ringing."""
    f0 = hz(note)
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 6151 + 7)
    # natural harmonics ring with tiny pitch settle
    semi = -0.04 * np.exp(-t / 0.05)
    ph = 2.0 * np.pi * np.cumsum(f0 * 2.0 ** (semi / 12.0)) / SR
    amps = [(1, 1.0), (2, 0.22 + 0.15 * bright), (3, 0.08 + 0.08 * bright),
            (4, 0.025 + 0.04 * bright), (5, 0.02 * bright), (6, 0.012 * bright)]
    x = np.zeros(n)
    for k, a in amps:
        if k * f0 > 15000:
            continue
        tk = tau / (1.0 + 0.5 * (k - 1) ** 1.2)
        beat = 1.0 + 0.10 * np.sin(2.0 * np.pi * rng.uniform(0.3, 1.2) * t + rng.uniform(0, 6.283))
        x += a * np.exp(-t / tk) * beat * np.sin(k * ph * (1.0 + 0.0002 * k * k) + rng.uniform(0, 6.283))
    # subtle glassy "finger touch" noise
    nt = int(0.008 * SR)
    tr = rng.standard_normal(nt) * np.exp(-np.arange(nt) / SR / 0.0025)
    tr = bp(tr, 2500.0, 7000.0, 2)
    x[:nt] += 0.05 * tr
    env = cosine_window(n, int(attack * SR), int(release * SR))
    x *= env
    x = peak_eq(x, 300.0, 1.5, 1.2)
    x = peak_eq(x, 1400.0, 1.6, 1.5 * bright)
    x = lp(x, 9500.0, 2)
    x *= env
    x = norm_peak(x, 1.0)
    if abs(pan) > 1e-9:
        return to_stereo(x, pan)
    return x


# --------------------------------------------------------------------------
# XIAO — breathy bamboo flute (additive + filtered breath noise)
# --------------------------------------------------------------------------
def xiao_note(note, dur, prev=None, glide=0.085, vib_depth=0.011, vib_rate=4.9,
              vib_delay=0.22, breath=0.30, attack=0.085, release=0.16, chiff=1.0,
              shape=None, seed=0, pan=0.0, brightness=0.55):
    """One xiao tone.  `prev` enables portamento from the previous note.
    Returns stereo (equal-power panned)."""
    target = m(note)
    f0 = hz(target)
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 4093 + 3)
    # pitch: portamento + delayed vibrato + gentle drift
    semi = np.zeros(n)
    if prev is not None:
        semi += (m(prev) - target) * (1.0 - smoothstep(t, 0.0, glide))
    else:
        semi += -0.18 * np.exp(-t / 0.05)
    vphase = rng.uniform(0, 2.0 * np.pi)
    vib_ramp = smoothstep(t, vib_delay, vib_delay + 0.32)
    vibrato = vib_depth * vib_ramp * np.sin(2.0 * np.pi * vib_rate * t + vphase)
    drift = 0.0012 * lp(rng.standard_normal(n), 2.0, 1)
    ph = 2.0 * np.pi * np.cumsum(f0 * 2.0 ** ((semi + vibrato + drift) / 12.0)) / SR
    # amplitude envelope
    if shape is not None:
        env = interp_env(n, shape)
    else:
        env = np.ones(n)
    edges = cosine_window(n, int(attack * SR), int(release * SR))
    env = env * edges
    # harmonics (xiao: hollow, fundamental dominant)
    harm = [(1, 1.0), (2, 0.30 + 0.12 * brightness), (3, 0.12 + 0.07 * brightness),
            (4, 0.045 + 0.04 * brightness), (5, 0.02 + 0.02 * brightness),
            (6, 0.01 + 0.01 * brightness)]
    x = np.zeros(n)
    for k, a in harm:
        if k * f0 > 14000:
            continue
        # upper partials grow with blowing pressure -> tied to envelope
        gain_shape = env ** (0.45 if k > 1 else 1.0)
        x += a * gain_shape * np.sin(k * ph + rng.uniform(0.0, 6.283))
    # vibrato slightly modulates amplitude and brightness
    x *= 1.0 - 0.055 * vib_ramp * np.sin(2.0 * np.pi * vib_rate * t + vphase + 0.6)
    # breath noise: airy, band-limited, stronger at attacks
    nz = rng.standard_normal(n)
    air = bp(nz, 650.0, 3800.0, 2) * 0.72 + bp(nz, 250.0, 800.0, 2) * 0.28
    air_env = env ** 0.7 + 0.42 * chiff * np.exp(-t / 0.045)
    x += breath * 0.40 * air * air_env
    # chiff burst at onset
    nt = int(0.09 * SR)
    ch = rng.standard_normal(nt) * np.exp(-np.arange(nt) / SR / 0.028)
    ch = bp(ch, 1200.0, 4200.0, 2)
    x[:nt] += chiff * 0.085 * ch
    x *= env
    # gentle formant / air EQ
    x = peak_eq(x, 700.0, 1.4, 1.2)
    x = peak_eq(x, 1900.0, 2.0, 1.4)
    x = hp(x, 150.0, 2)
    x = lp(x, 5600.0, 2)
    x = norm_peak(x, 1.0)
    return to_stereo(x, pan)


# --------------------------------------------------------------------------
# ERHU — bowed saw-stack + nasal formant resonators, vibrato and slides
# --------------------------------------------------------------------------
def erhu_note(note, dur, prev=None, glide=0.11, vib_depth=0.024, vib_rate=5.9,
              vib_delay=0.16, attack=0.065, release=0.13, shape=None, seed=0,
              pan=-0.10, brightness=0.62, slide_in=0.0, bow_noise=0.16,
              formant_gain=1.0):
    """One erhu tone. Returns stereo (panned)."""
    target = m(note)
    f0 = hz(target)
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 5171 + 11)
    semi = np.zeros(n)
    if prev is not None:
        semi += (m(prev) - target) * (1.0 - smoothstep(t, 0.0, glide))
    else:
        semi += (-0.22 - slide_in) * np.exp(-t / 0.055)
    if slide_in > 0.0 and prev is not None:
        # expressive approach slide (e.g., from below) before settling
        semi += -slide_in * (1.0 - smoothstep(t, 0.0, 0.09))
    vphase = rng.uniform(0, 6.283)
    vib_ramp = smoothstep(t, vib_delay, vib_delay + 0.30)
    vibrato = vib_depth * vib_ramp * np.sin(2.0 * np.pi * vib_rate * t + vphase)
    drift = 0.001 * lp(rng.standard_normal(n), 2.0, 1)
    freq = f0 * 2.0 ** ((semi + vibrato + drift) / 12.0)
    if shape is not None:
        env = interp_env(n, shape)
    else:
        env = np.ones(n)
    env = env * cosine_window(n, int(attack * SR), int(release * SR))
    # brightness arc: bow pressure follows envelope
    top = 3600.0 + 2500.0 * brightness
    tab_b = saw_table(freq[0], max_freq=top, rolloff=1.02)
    tab_d = saw_table(freq[0], max_freq=1100.0, rolloff=1.0)
    x = np.zeros(n)
    for v in range(2):
        det = 0.0 if v == 0 else rng.uniform(-4.0, 4.0) * 0.5
        vph = np.cumsum(freq * 2.0 ** (det / 1200.0)) / SR + random_phase(rng)
        bright_arc = 0.35 + 0.55 * env**0.6
        x += (1.0 - bright_arc) * read_wt(tab_d, vph) + bright_arc * read_wt(tab_b, vph)
    x /= 1.7
    # bow noise
    bn = rng.standard_normal(n)
    x += bow_noise * 0.07 * bp(bn, 1300.0, 4200.0, 2) * (env ** 0.8 + 0.4 * np.exp(-t / 0.05))
    # nasal snake-skin resonator formants
    x = peak_eq(x, 660.0, 1.9, 3.8 * formant_gain)
    x = peak_eq(x, 1320.0, 2.3, 3.2 * formant_gain)
    x = peak_eq(x, 2650.0, 2.6, 1.6 * formant_gain)
    x = peak_eq(x, 3800.0, 3.0, -2.0)
    # bow-produced amplitude shimmer
    x *= 1.0 - 0.04 * vib_ramp * np.sin(2.0 * np.pi * vib_rate * t + vphase + 0.7)
    x = hp(x, 180.0, 2)
    x = lp(x, 6200.0, 2)
    x *= env
    x = norm_peak(x, 1.0)
    return to_stereo(x, pan)


# --------------------------------------------------------------------------
# DAGU — Chinese ceremonial drum (pitched sine-drop + skin noise + modes)
# --------------------------------------------------------------------------
def dagu_hit(size=0.6, vel=1.0, f0=None, length=1.6, seed=0, pan=0.0, bright=0.5,
             width=0.25, click=0.35, tau=None):
    """A dagu strike.  size ~0.3 (small) .. 1.0 (huge).  Returns stereo."""
    n = int(length * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 3571 + 5)
    if f0 is None:
        f0 = 120.0 * math.exp(-0.8 * size)
    if tau is None:
        tau = 0.11 + 0.40 * size
    # --- low thump: sine with falling pitch
    f_t = f0 * (1.0 + 1.15 * np.exp(-t / 0.035) + 0.18 * np.exp(-t / 0.16))
    ph = 2.0 * np.pi * np.cumsum(f_t) / SR
    thump = np.sin(ph) * np.exp(-t / tau) * (1.0 - np.exp(-t / 0.0025))
    # body modes just above the fundamental
    body = np.zeros(n)
    for ratio, a, dk in [(1.52, 0.40, 0.65), (2.14, 0.26, 0.45), (2.91, 0.13, 0.28), (3.72, 0.08, 0.2)]:
        if ratio * f0 > 1500:
            continue
        body += a * np.sin(2.0 * np.pi * ratio * f0 * t + rng.uniform(0, 6.283)) * np.exp(-t / (tau * dk))
    # --- low air push
    low_n = lp(rng.standard_normal(n), 190.0, 2) * np.exp(-t / 0.075) * (1.0 - np.exp(-t / 0.004))
    # --- skin slap, stereo-decorrelated
    slap = np.zeros((2, n))
    sl_tau = 0.012 + 0.02 * size
    for ch in range(2):
        nz = rng.standard_normal(n) * np.exp(-t / sl_tau)
        s1 = bp(nz, 420.0, 1900.0 + 2200.0 * bright, 2)
        s2 = bp(rng.standard_normal(n), 1800.0, 5200.0, 2) * np.exp(-t / (sl_tau * 0.6))
        slap[ch] = s1 + 0.35 * s2
    # --- stick click
    ck = np.zeros(n)
    nt = int(0.006 * SR)
    c = rng.standard_normal(nt) * np.exp(-np.arange(nt) / SR / 0.0012)
    ck[:nt] = bp(c, 1800.0, 6500.0, 2)
    mono = 1.0 * thump + 1.0 * body + 0.48 * low_n
    mono = np.tanh(mono * 1.35) / np.tanh(1.35)
    out = np.stack([mono, mono])
    out += slap * (0.50 * (0.55 + bright) * click) * np.array([1.0, 1.0])[:, None]
    out += ck * (0.16 * click * (0.5 + bright))
    # width via slight decorrelation of the upper layers
    if width > 0:
        out = stereo_width(out, 0.0, width * 0.5)
    out = edge_fade(out, 0.0008, 0.02)
    # keep lows centred
    out = np.stack([out[0] + 0.0 * out[1], out[1] + 0.0 * out[0]])
    out = norm_peak(out, 1.0) * vel
    if abs(pan) > 1e-9:
        out = stereo_width(out, pan, 0.0)
    return out


# --------------------------------------------------------------------------
# STRING ENSEMBLE — detuned band-limited saw stacks, dark/bright morphing
# --------------------------------------------------------------------------
def ensemble_note(note, dur, voices=5, detune=7.0, bright=0.5, attack=0.15,
                  release=0.2, shape=None, pan=0.0, spread=0.5, vib_cents=6.0,
                  vib_rate=5.2, seed=0, top=6000.0, dark_top=1100.0, rolloff=1.0,
                  tremolo=0.0, tremolo_rate=13.0, curve=None, group_delay=0.0,
                  brightness_floor=0.0, sub=None):
    """Lush string-section voice (one pitch, multiple detuned players).

    Returns stereo.  `curve` = [(t_sec, brightness 0..1), ...] optionally makes
    the section 'open up' from dark to brilliant.  `tremolo` 0..1 adds bowed
    tremolo with per-player phase/rate spread.
    """
    f0 = hz(note)
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 2741 + 17)
    if shape is not None:
        env = interp_env(n, shape)
    else:
        env = np.ones(n)
    env = env * cosine_window(n, int(attack * SR), int(release * SR))
    if curve is not None:
        bt = interp_env(n, curve)
    else:
        bt = np.full(n, float(bright))
    tab_b = saw_table(f0, max_freq=top, rolloff=rolloff)
    tab_d = saw_table(f0, max_freq=dark_top, rolloff=1.0)
    out = np.zeros((2, n))
    for v in range(voices):
        det = rng.uniform(-detune, detune)
        # vibrato (usually slow and shallow for a section)
        vramp = smoothstep(t, 0.18 + rng.uniform(0, 0.15), 0.55 + rng.uniform(0, 0.2))
        vphase = rng.uniform(0, 6.283)
        vr = vib_rate * rng.uniform(0.9, 1.1)
        vib = vib_cents * vramp * np.sin(2.0 * np.pi * vr * t + vphase)
        drift = 0.8 * lp(rng.standard_normal(n), 1.5, 1)
        ph = np.cumsum(f0 * 2.0 ** ((det + vib + drift) / 1200.0)) / SR + random_phase(rng)
        xd = read_wt(tab_d, ph)
        xb = read_wt(tab_b, ph)
        x = xd + bt * (xb - xd)
        if tremolo > 0.0:
            tr = tremolo_rate * rng.uniform(0.92, 1.08)
            tph = rng.uniform(0, 6.283)
            x *= 1.0 - tremolo * (0.5 - 0.5 * np.cos(2.0 * np.pi * tr * t + tph))
        if abs(pan) + spread > 1e-9:
            p = pan + spread * (2.0 * v / (voices - 1) - 1.0) if voices > 1 else pan
            p = float(np.clip(p + rng.uniform(-0.08, 0.08), -1, 1))
        else:
            p = pan
        gl, gr = pan_gains(p)
        out[0] += x * gl
        out[1] += x * gr
    out *= env
    out = hp(out, 32.0, 2)
    out = edge_fade(out, 0.001, 0.01)
    # scale so a single stratum stays consistent regardless of voice count
    out = norm_peak(out, 1.0)
    return out


def spicc(note, dur=0.34, voices=4, detune=5.0, bright=0.55, seed=0, pan=0.0,
          spread=0.35, top=5200.0, dark_top=1000.0, attack=0.006, decay=0.10):
    """Short, driving spiccato string note."""
    shape = [(0.0, 0.0), (attack, 1.0), (attack + decay * 0.55, 0.42), (dur * 0.75, 0.22), (dur, 0.0)]
    return ensemble_note(note, dur, voices=voices, detune=detune, bright=bright,
                         attack=attack, release=min(0.07, dur * 0.3), shape=shape, pan=pan,
                         spread=spread, vib_cents=2.0, vib_rate=5.5, seed=seed, top=top,
                         dark_top=dark_top)


# --------------------------------------------------------------------------
# BRASS — horns / low brass / fanfare
# --------------------------------------------------------------------------
def brass_note(note, dur, voices=3, detune=4.0, attack=0.08, release=0.16,
               bright=0.55, curve=None, shape=None, pan=0.0, spread=0.22, seed=0,
               top=3600.0, dark_top=600.0, rolloff=1.05, buzz=0.06,
               vib_cents=2.5, scoop=0.004, lp_cut=5200.0):
    """Brass section tone with lip scoop, buzz onset and brightening swell."""
    f0 = hz(note)
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 1889 + 23)
    if shape is not None:
        env = interp_env(n, shape)
    else:
        env = np.ones(n)
    env = env * cosine_window(n, int(attack * SR), int(release * SR))
    if curve is not None:
        bt = interp_env(n, curve)
    else:
        bt = np.full(n, float(bright))
    tab_b = saw_table(f0, max_freq=top, rolloff=rolloff)
    tab_d = saw_table(f0, max_freq=dark_top, rolloff=1.0)
    out = np.zeros((2, n))
    for v in range(voices):
        det = rng.uniform(-detune, detune)
        vramp = smoothstep(t, 0.22, 0.6)
        vib = vib_cents * vramp * np.sin(2.0 * np.pi * 5.0 * rng.uniform(0.85, 1.1) * t + rng.uniform(0, 6.283))
        # lip scoop: start a few cents low, settle quickly; gentle drift after
        scoop_c = 1200.0 * math.log2(1.0 + scoop) * np.exp(-t / 0.045)
        drift = 0.5 * lp(rng.standard_normal(n), 1.5, 1)
        ph = np.cumsum(f0 * 2.0 ** ((det + vib - scoop_c + drift) / 1200.0)) / SR + random_phase(rng)
        xd = read_wt(tab_d, ph)
        xb = read_wt(tab_b, ph)
        x = xd + bt * (xb - xd)
        p = float(np.clip(pan + (spread * (2.0 * v / max(voices - 1, 1) - 1.0) if voices > 1 else 0.0) +
                          rng.uniform(-0.05, 0.05), -1, 1))
        gl, gr = pan_gains(p)
        out[0] += x * gl
        out[1] += x * gr
    # lip-reed onset noise
    nt = int(0.09 * SR)
    bn = bp(rng.standard_normal(nt), 280.0, 1800.0, 2) * np.exp(-np.arange(nt) / SR / 0.02)
    out[:, :nt] += buzz * 0.16 * bn * np.array([1.0, 1.0])[:, None]
    out *= env
    # brass "bell" formant + warmth
    out = peak_eq(out, 520.0, 1.2, 2.2)
    out = peak_eq(out, 1150.0, 1.6, 1.5)
    out = lp(out, lp_cut, 2)
    out = hp(out, 28.0, 2)
    out = edge_fade(out, 0.001, 0.01)
    return norm_peak(out, 1.0)


# --------------------------------------------------------------------------
# CHOIR — formant-filtered detuned saw choir
# --------------------------------------------------------------------------
VOWELS = {
    "aah": [(790.0, 130.0, 1.0), (1150.0, 150.0, 0.62), (2750.0, 220.0, 0.34), (3650.0, 280.0, 0.16)],
    "ooh": [(370.0, 95.0, 1.0), (760.0, 130.0, 0.50), (2650.0, 200.0, 0.18), (3500.0, 280.0, 0.08)],
    "eeh": [(530.0, 100.0, 1.0), (1750.0, 170.0, 0.48), (2650.0, 220.0, 0.26), (3550.0, 280.0, 0.12)],
}


def choir_note(note, dur, vowel="aah", voices=6, attack=0.3, release=0.4,
               shape=None, pan=0.0, spread=0.8, seed=0, detune=11.0, vibrato=11.0,
               breath=0.12, top=6500.0, formant_shift=1.0, body=0.28, curve=None):
    """Choir section 'aah/ooh' pad tone with real vowel formants."""
    f0 = hz(note)
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 6151 + 31)
    if shape is not None:
        env = interp_env(n, shape)
    else:
        env = np.ones(n)
    env = env * cosine_window(n, int(attack * SR), int(release * SR))
    tab = saw_table(f0, max_freq=top, rolloff=0.95)
    src = np.zeros((2, n))
    for v in range(voices):
        det = rng.uniform(-detune, detune)
        vramp = smoothstep(t, 0.22 + rng.uniform(0, 0.15), 0.6 + rng.uniform(0, 0.2))
        vib = vibrato * vramp * np.sin(2.0 * np.pi * 4.8 * rng.uniform(0.88, 1.12) * t + rng.uniform(0, 6.283))
        drift = 1.2 * lp(rng.standard_normal(n), 1.2, 1)
        ph = np.cumsum(f0 * 2.0 ** ((det + vib + drift) / 1200.0)) / SR + random_phase(rng)
        x = read_wt(tab, ph)
        p = float(np.clip(pan + spread * (2.0 * v / max(voices - 1, 1) - 1.0) + rng.uniform(-0.08, 0.08), -1, 1))
        gl, gr = pan_gains(p)
        src[0] += x * gl
        src[1] += x * gr
    # vowel formant bank (parallel band-passes)
    wet = np.zeros_like(src)
    for f, bw, g in VOWELS[vowel]:
        fc = f * formant_shift
        lo = max(60.0, fc - bw * 0.65)
        hi = min(0.45 * SR, fc + bw * 0.75)
        sos = signal.butter(2, [lo, hi], "bandpass", fs=SR, output="sos")
        wet += g * signal.sosfilt(sos, src, axis=-1)
    out = wet + body * lp(src, 420.0, 2)
    # breath noise shares the vowel shape (silent consonant air)
    nz = bp(rng.standard_normal((2, n)), 700.0, 4200.0, 2) * env**0.8
    out += breath * 0.18 * nz
    out *= env
    out = lp(out, 7200.0, 2)
    out = hp(out, 60.0, 2)
    out = edge_fade(out, 0.001, 0.01)
    return norm_peak(out, 1.0)


# --------------------------------------------------------------------------
# BELLS / GONG / TAM-TAM
# --------------------------------------------------------------------------
BELL_RATIOS = [0.5, 1.0, 1.183, 1.506, 2.0, 2.514, 3.011, 4.166, 5.433, 6.79, 8.21]
BELL_AMPS = [0.30, 1.0, 0.42, 0.26, 0.34, 0.18, 0.14, 0.09, 0.06, 0.035, 0.02]


def bell_tone(f0, dur=3.5, bright=0.5, seed=0, pan=0.0, strike=0.02, ratios=None,
              amps=None, decay=1.0, detune=0.14, soften=0.0):
    """Inharmonic bell / small gong with paired detuned partials (beating)."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 4409 + 41)
    ratios = ratios or BELL_RATIOS
    amps = amps or BELL_AMPS
    x = np.zeros(n)
    for i, (r, a) in enumerate(zip(ratios, amps)):
        f = f0 * r
        if f > 0.42 * SR:
            continue
        aa = a * (1.0 if i < 2 else (0.45 + 0.75 * bright) * math.exp(-i * 0.05))
        tk = decay * (2.2 / (1.0 + 0.30 * i ** 1.35))
        tk = max(tk, 0.08)
        dt = detune * rng.uniform(0.4, 1.2)
        e = np.exp(-t / tk) * (1.0 - np.exp(-t / (0.0015 + 0.002 * i)))
        x += aa * e * (np.sin(2.0 * np.pi * f * t + rng.uniform(0, 6.283)) * 0.62 +
                       np.sin(2.0 * np.pi * (f + dt) * t + rng.uniform(0, 6.283)) * 0.38)
    if strike > 0:
        nt = int(0.03 * SR)
        c = rng.standard_normal(nt) * np.exp(-np.arange(nt) / SR / 0.004)
        c = bp(c, 1500.0, 7000.0, 2)
        x[:nt] += strike * 0.25 * c
    x = lp(x, 11000.0 - 5000.0 * soften, 2)
    x = hp(x, 60.0, 2)
    x = edge_fade(x, 0.001, 0.06)
    x = norm_peak(x, 1.0)
    if abs(pan) > 1e-9:
        return to_stereo(x, pan)
    return x


def tam_tam(f0=62.0, dur=4.5, bright=0.55, seed=0, bloom=0.22, noise_amt=0.5, pan=0.0):
    """Large tam-tam / gong-like crash: dense inharmonic partials + noise wash
    with a slow bloom after the strike."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 9973 + 53)
    npart = 46
    ratios = np.sort(np.concatenate([[1.0, 1.48, 2.03, 2.61, 3.24], rng.uniform(1.0, 26.0, npart)]))
    x = np.zeros(n)
    for i, r in enumerate(ratios):
        f = f0 * r
        if f > 9000:
            continue
        a = (1.0 / (1.0 + 0.55 * i) ** 0.85) * rng.uniform(0.5, 1.0)
        tk = dur * 0.30 * rng.uniform(0.35, 1.0) / (1.0 + 0.03 * i)
        # higher partials bloom later
        att = bloom * rng.uniform(0.15, 1.4) * min(1.0, r / 4.0) + 0.004
        e = smoothstep(t, 0.0, max(att, 0.01)) * np.exp(-t / max(tk, 0.25))
        x += a * e * np.sin(2.0 * np.pi * f * t + rng.uniform(0, 6.283))
    # metallic noise wash
    nz = rng.standard_normal(n) * (smoothstep(t, 0.0, bloom) * np.exp(-t / (dur * 0.22)))
    nzl = np.fft.rfft(nz)
    fr = np.fft.rfftfreq(n, 1.0 / SR)
    shape = (1.0 / (1.0 + (f0 * 2.0 / np.maximum(fr, 1.0)) ** 2)) * (1.0 / (1.0 + (fr / (2500.0 + 5500.0 * bright)) ** 2.2))
    nz = np.fft.irfft(nzl * shape, n)
    x = norm_peak(x) + noise_amt * norm_peak(nz)
    x = edge_fade(x, 0.001, min(0.4, dur * 0.2))
    x = norm_peak(x, 1.0)
    return to_stereo(x, pan)


def cymbal_crash(dur=2.4, seed=0, decay=0.55, bright=0.6, sustain=0.25, noise_amt=1.0, pan=0.0):
    """Suspended-cymbal crash: noise wash + dense inharmonic high partials.
    Adds air / sheen to orchestral climaxes without sample material."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 8467 + 107)
    out = np.zeros((2, n))
    # noise wash (decorrelated L/R)
    for ch in range(2):
        nz = rng.standard_normal(n)
        b1 = bp(nz, 1500.0, 4800.0, 2)
        b2 = bp(rng.standard_normal(n), 4200.0, 11500.0, 2)
        env = (1.0 - np.exp(-t / 0.0012)) * np.exp(-t / decay)
        env *= 1.0 + sustain * np.exp(-t / (decay * 0.25))
        out[ch] += noise_amt * (0.85 * b1 + (0.35 + 0.55 * bright) * b2) * env
    # inharmonic metallic partials
    npart = 26
    for i in range(npart):
        f = 2600.0 * 2.0 ** rng.uniform(0.0, 1.85)        # 2.6 .. 9.4 kHz
        a = rng.uniform(0.25, 0.75) / (1.0 + 0.10 * i) ** 0.7
        dk = decay * rng.uniform(0.25, 0.9)
        e = (1.0 - np.exp(-t / rng.uniform(0.0008, 0.004))) * np.exp(-t / dk)
        sig = a * e * (np.sin(2.0 * np.pi * f * t + rng.uniform(0, 6.283)) * 0.6 +
                       np.sin(2.0 * np.pi * (f * rng.uniform(1.001, 1.02)) * t + rng.uniform(0, 6.283)) * 0.4)
        p = rng.uniform(-0.8, 0.8)
        gl, gr = pan_gains(p)
        out[0] += 0.28 * sig * gl
        out[1] += 0.28 * sig * gr
    out = hp(out, 900.0, 2)
    out = edge_fade(out, 0.0008, 0.12)
    out = norm_peak(out, 1.0)
    if abs(pan) > 1e-9:
        out = stereo_width(out, pan, 0.0)
    return out


# --------------------------------------------------------------------------
# SOUND DESIGN — water, ink, wind, whooshes, risers
# --------------------------------------------------------------------------
def ink_drop(seed=0):
    """Macro water-drop 'plop' (resonant bubble + surface crack + tiny tink)."""
    n = int(0.75 * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 811 + 61)
    # main impact chirp
    f1 = 250.0 + 760.0 * np.exp(-t / 0.022)
    ph1 = 2.0 * np.pi * np.cumsum(f1) / SR
    main = np.sin(ph1) * np.exp(-t / 0.045) * (1.0 - np.exp(-t / 0.0015))
    # bubble resonance that rises in pitch ("bloop")
    f2 = 420.0 + 620.0 * (1.0 - np.exp(-t / 0.055))
    ph2 = 2.0 * np.pi * np.cumsum(f2) / SR
    bubble = 0.55 * np.sin(ph2) * np.exp(-t / 0.085) * (1.0 - np.exp(-t / 0.006)) * smoothstep(t, 0.0, 0.02)
    # surface splash noise
    spl = rng.standard_normal(n) * np.exp(-t / 0.028) * (1.0 - np.exp(-t / 0.0008))
    spl = bp(spl, 1400.0, 6500.0, 2)
    # tiny high shimmer "tink"
    tink = 0.10 * np.sin(2.0 * np.pi * 3150.0 * t + 0.3) * np.exp(-t / 0.06)
    mono = main + bubble + 0.38 * spl + tink
    mono = edge_fade(mono, 0.0006, 0.05)
    # subtle stereo: keep the core centred, spread only the splash
    wid = np.zeros((2, n))
    wid[0] = mono
    wid[1] = mono
    sl = bp(rng.standard_normal(n), 2000.0, 7000.0, 2) * np.exp(-t / 0.04) * 0.10
    sr_ = bp(rng.standard_normal(n), 2000.0, 7000.0, 2) * np.exp(-t / 0.04) * 0.10
    wid[0] += sl
    wid[1] -= sr_
    return norm_peak(wid, 1.0)


def sparkles(dur, seed, count=24, f_lo=1800.0, f_hi=7000.0, tau=(0.025, 0.11),
             gain=(0.15, 0.7), pan=(-0.7, 0.7), env=None, start_t=0.0, bell_ratio=1.5):
    """Sparse high, water-like shimmer grains (sine pings with tiny beating)."""
    n = int(dur * SR)
    rng = np.random.default_rng(seed * 7789 + 67)
    out = np.zeros((2, n))
    for i in range(count):
        ti = start_t + (dur - start_t) * (i + rng.uniform(0.0, 0.9)) / count
        if ti >= dur:
            continue
        g = rng.uniform(*gain)
        f = float(2.0 ** rng.uniform(np.log2(f_lo), np.log2(f_hi)))
        tk = rng.uniform(*tau)
        L = int(min(dur - ti, 8.0 * tk + 0.02) * SR)
        if L < 32:
            continue
        tt = np.arange(L) / SR
        e = np.exp(-tt / tk) * (1.0 - np.exp(-tt / 0.0015))
        sig = np.sin(2.0 * np.pi * f * tt + rng.uniform(0, 6.283)) * 0.7
        sig += np.sin(2.0 * np.pi * f * bell_ratio * tt + rng.uniform(0, 6.283)) * 0.25
        p = rng.uniform(*pan)
        gl, gr = pan_gains(p)
        i0 = int(ti * SR)
        i1 = min(n, i0 + L)
        out[0, i0:i1] += g * gl * sig[: i1 - i0] * e[: i1 - i0]
        out[1, i0:i1] += g * gr * sig[: i1 - i0] * e[: i1 - i0]
    if env is not None:
        out *= env[:n]
    return out


def swept_noise(dur, seed, center_pts, peak_pos=0.5, band_oct=0.85, pan_from=0.0,
                pan_to=0.0, rise_pow=1.0, fall_pow=1.0, band_centers=None,
                band_width=0.38, stereo_spread=1.0):
    """Noise with a moving spectral centre (whoosh / wind / airflow primitive).

    center_pts = [(u0..1, centre_hz), ...].  Implemented as a small bank of
    fixed band-pass filters whose gains follow the moving centre.
    """
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / max(dur, 1e-6)
    rng = np.random.default_rng(seed * 6763 + 71)
    xp = np.array([p[0] for p in center_pts], dtype=float)
    fp = np.log2(np.array([p[1] for p in center_pts], dtype=float))
    lf = np.interp(u, xp, fp)
    if band_centers is None:
        band_centers = [140.0, 240.0, 420.0, 740.0, 1300.0, 2300.0, 4000.0, 6900.0, 10500.0]
    out = np.zeros((2, n))
    for bc in band_centers:
        gain = np.exp(-0.5 * ((np.log2(bc) - lf) / band_oct) ** 2)
        if float(np.max(gain)) < 0.01:
            continue
        lo = max(30.0, bc * (1.0 - band_width))
        hi = min(0.47 * SR, bc * (1.0 + band_width))
        sos = signal.butter(2, [lo, hi], "bandpass", fs=SR, output="sos")
        nzl = rng.standard_normal(n)
        nzr = rng.standard_normal(n)
        bl = signal.sosfilt(sos, nzl)
        br = signal.sosfilt(sos, nzr)
        # equalise so bright bands are not quieter
        bl /= max(np.sqrt(np.mean(bl * bl)), 1e-9)
        br /= max(np.sqrt(np.mean(br * br)), 1e-9)
        w = float(np.clip(stereo_spread, 0.0, 1.0))
        # balanced L/R: right is a blend of the left noise and an independent
        # stream, so both channels carry equal energy for any width.
        out[0] += gain * bl
        out[1] += gain * (math.sqrt(max(0.0, 1.0 - w * w)) * bl + w * br)
    # amplitude envelope
    pk = float(np.clip(peak_pos, 0.02, 0.995))
    env = np.ones(n)
    if pk < 0.999:
        env *= smoothstep(u, 0.0, pk) ** rise_pow
    if pk > 0.001:
        env *= (1.0 - smoothstep(u, pk, 1.0)) ** fall_pow
    out *= env
    # pan sweep
    if abs(pan_to - pan_from) > 1e-6:
        p = pan_from + (pan_to - pan_from) * smoothstep(u, 0.0, 1.0)
        th = (p + 1.0) * 0.25 * np.pi
        out[0] *= np.cos(th) * math.sqrt(2.0)
        out[1] *= np.sin(th) * math.sqrt(2.0)
    elif abs(pan_from) > 1e-6:
        gl, gr = pan_gains(pan_from)
        out[0] *= gl * math.sqrt(2.0)
        out[1] *= gr * math.sqrt(2.0)
    return out


def wind_layer(dur, seed, lo=180.0, hi=1600.0, gust_rate=0.9, depth=0.65):
    """Stereo band-noise wind with slow, irregular gusting (unit-ish RMS, not
    enveloped in time — the score applies its own macro envelope)."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 9137 + 73)
    out = np.zeros((2, n))
    for ch in range(2):
        nz = rng.standard_normal(n)
        sos = signal.butter(2, [lo, hi], "bandpass", fs=SR, output="sos")
        y = signal.sosfilt(sos, nz)
        # irregating gusting from smoothed noise
        g = lp(rng.standard_normal(n), gust_rate, 2)
        g = (g - g.mean()) / max(np.std(g), 1e-9)
        env = 1.0 - depth * 0.5 * np.clip(0.5 + 0.5 * g, 0.0, 1.0) * 1.4
        env = np.clip(env, 0.15, 1.4)
        y = y * env
        out[ch] = y / max(np.sqrt(np.mean(y * y)), 1e-9)
    return out


def riser(dur=0.5, seed=0, f0=350.0, f1=6500.0, notes=None, tonal=0.5, peak_pos=0.97,
          pan=0.0, noise_amt=1.0):
    """Cinematic riser: tightening rising noise + (optional) rising tonal cluster."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / max(dur, 1e-6)
    out = np.zeros((2, n))
    if noise_amt > 0:
        nz = swept_noise(dur, seed, [(0.0, f0), (peak_pos, f1)], peak_pos=peak_pos,
                         band_oct=0.8, rise_pow=1.8, fall_pow=0.25, pan_from=pan * 0.7,
                         pan_to=pan, band_centers=[200, 350, 600, 1050, 1800, 3100, 5300, 9000])
        out += noise_amt * nz
    if notes and tonal > 0:
        rng = np.random.default_rng(seed * 331 + 79)
        ton = np.zeros((2, n))
        for i, nn in enumerate(notes):
            f = hz(nn)
            glide = 2.0 ** ((smoothstep(u) ** 1.5) * 7.0 / 12.0)   # rises a fifth
            ph = 2.0 * np.pi * np.cumsum(f * glide) / SR + rng.uniform(0, 6.283)
            env = smoothstep(u, 0.0, 1.0) ** 2.2 * (0.5 + 0.5 * np.sin(2.0 * np.pi * (6.0 + i) * t + i) ** 2)
            gl, gr = pan_gains(pan + (i - (len(notes) - 1) / 2) * 0.35)
            sig = env * (np.sin(ph) + 0.35 * np.sin(2 * ph + 0.2) + 0.15 * np.sin(3 * ph + 0.6))
            ton[0] += sig * gl
            ton[1] += sig * gr
        ton *= cosine_window(n, int(0.03 * SR), 0)
        out += tonal * norm_peak(ton)
    return out


# --------------------------------------------------------------------------
# CRANE CALLS — trumpeting, slightly rough, with valley echo
# --------------------------------------------------------------------------
def crane_call(dur=0.42, f_start=700.0, f_peak=1040.0, f_end=590.0, seed=0, pan=0.0):
    """Single crane cry: brassy harmonic stack with grit, noise and fast
    pitch arc.  Returns stereo (un-echoed)."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    rng = np.random.default_rng(seed * 5233 + 83)
    # pitch arc: quick lift, hold, fall
    f = np.interp(u, [0.0, 0.10, 0.32, 0.55, 0.80, 1.0],
                  [f_start * 0.78, f_start, f_peak, f_peak * 0.97, f_peak * 0.80, f_end])
    # smooth the kinks
    k = int(0.02 * SR) | 1
    f = np.convolve(np.pad(f, (k // 2, k // 2), mode="edge"), np.hanning(k) / np.hanning(k).sum(), mode="valid")[:n]
    # slow wobble + grit
    f *= 1.0 + 0.012 * np.sin(2.0 * np.pi * 13.0 * t + 0.3) + 0.004 * lp(rng.standard_normal(n), 20.0, 2)
    ph = 2.0 * np.pi * np.cumsum(f) / SR
    K = 14
    x = np.zeros(n)
    for kk in range(1, K + 1):
        fk = kk * float(np.mean(f))
        if kk * f[-1] > 0.42 * SR:
            break
        form = 0.18 + 1.0 * math.exp(-0.5 * ((fk - 1250.0) / 330.0) ** 2) \
            + 0.55 * math.exp(-0.5 * ((fk - 2500.0) / 520.0) ** 2) \
            + 0.22 * math.exp(-0.5 * ((fk - 3900.0) / 650.0) ** 2)
        x += (form / kk ** 0.55) * np.sin(kk * ph + rng.uniform(0, 6.283))
    # grit: harmonic amplitude modulation
    grit = 0.72 + 0.28 * np.tanh(2.0 * lp(rng.standard_normal(n), 55.0, 2)) * 1.0
    grit *= 0.9 + 0.1 * np.sin(2.0 * np.pi * 31.0 * t + 0.8)
    x *= grit
    # breath / air noise
    nz = bp(rng.standard_normal(n), 1500.0, 4200.0, 2)
    x += 0.14 * nz * (0.6 + 0.4 * grit)
    # attack flap ("k")
    na = int(0.035 * SR)
    flap = bp(rng.standard_normal(na), 500.0, 3200.0, 2) * np.exp(-np.arange(na) / SR / 0.012)
    x[:na] += 0.32 * flap
    env = smoothstep(u, 0.0, 0.10) * (0.72 + 0.28 * np.exp(-((u - 0.33) / 0.25) ** 2))
    env *= 1.0 - smoothstep(u, 0.72, 1.0) ** 1.3
    x *= env
    x = peak_eq(x, 1150.0, 2.0, 2.5)
    x = peak_eq(x, 2600.0, 2.5, 1.5)
    x = lp(x, 6000.0, 2)
    x = hp(x, 300.0, 2)
    x = edge_fade(x, 0.002, 0.02)
    x = norm_peak(x, 1.0)
    return to_stereo(x, pan)


# --------------------------------------------------------------------------
# DRAGON ROAR — layered growl/formant roar with sub, pulse train and 'singing' overtone
# --------------------------------------------------------------------------
def dragon_roar(dur=1.05, peak_frac=0.665, seed=0):
    """Huge low eastern-dragon roar, peaking at peak_frac of its duration.

    Layers: sub-sine gliding down, formant-filtered pulse-train growl (throat),
    noise roar with glottal pulsing through wide vocal formants, high snarl,
    and a faint gliding 'singing' overtone (mythical, almost brass-like)."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    Tp = peak_frac * dur
    rng = np.random.default_rng(seed * 7001 + 89)
    # macro envelope: big push arriving at Tp, heavy release after
    env = np.where(t <= Tp, smoothstep(t, 0.0, Tp) ** 1.8,
                   np.exp(-(t - Tp) / (0.105 + 0.02 * np.log1p(t - Tp))))
    env *= 1.0 - smoothstep(t, dur - 0.05, dur)
    env = np.clip(env, 0.0, 1.2)
    push = np.where(t <= Tp, smoothstep(t, 0.0, Tp), np.exp(-(t - Tp) / 0.16))
    # pitch contour of growl (rises into the peak, then sags)
    f0 = np.interp(u, [0.0, 0.35, peak_frac, 0.86, 1.0], [44.0, 51.0, 61.0, 54.0, 42.0])
    f0 *= 1.0 + 0.004 * lp(rng.standard_normal(n), 25.0, 2)
    ph = 2.0 * np.pi * np.cumsum(f0) / SR
    # roughness: irregular 18-45 Hz AM, deeper when loud
    rough_n = lp(rng.standard_normal(n), 32.0, 2)
    rough_n = rough_n / max(np.std(rough_n), 1e-9)
    am = 0.55 + 0.45 * np.tanh(1.1 * rough_n)
    am *= 0.72 + 0.28 * np.abs(np.sin(0.5 * ph + 0.4))  # sub-harmonic buzz
    # formant curve (throat -> open roar as it approaches the peak)
    def fg(f, centers):
        g = 0.10
        for (fc, bw, a) in centers:
            g = g + a * np.exp(-0.5 * ((f - fc) / bw) ** 2)
        return g
    F_atk = [(230.0, 90.0, 1.0), (560.0, 170.0, 0.8), (1150.0, 320.0, 0.5), (2300.0, 550.0, 0.25)]
    F_peak = [(330.0, 120.0, 1.0), (760.0, 210.0, 0.9), (1500.0, 380.0, 0.65), (2600.0, 600.0, 0.4),
              (3500.0, 700.0, 0.2)]
    growl = np.zeros(n)
    K = 64
    for kk in range(1, K + 1):
        fk = kk * 61.0
        if kk * float(np.max(f0)) > 5000.0:
            break
        ga = fg(fk, F_atk)
        gp = fg(fk, F_peak)
        g = ga + (gp - ga) * (push ** 1.2)
        growl += (g / kk ** 0.82) * np.sin(kk * ph + rng.uniform(0, 6.283))
    growl *= am
    # sub sine
    sub = np.sin(ph) * (0.7 + 0.3 * am)
    # noise roar: glottal-pulsed noise through broad formants (rings L/R)
    roar = np.zeros((2, n))
    pulse = (0.35 + 0.65 * (0.5 + 0.5 * np.cos(ph)) ** 1.5)
    bands_roar = [(380.0, 780.0, 1.0), (800.0, 1600.0, 0.8), (1500.0, 2900.0, 0.55), (2800.0, 5200.0, 0.3)]
    for ch in range(2):
        nz = rng.standard_normal(n) * pulse
        layer = np.zeros(n)
        for lo, hi, g in bands_roar:
            sos = signal.butter(2, [lo, hi], "bandpass", fs=SR, output="sos")
            layer += g * signal.sosfilt(sos, nz)
        roar[ch] = layer
    roar /= max(np.max(np.abs(roar)), 1e-9)
    # high snarl: wide noise, only strong near the peak, 33 Hz flutter
    snarl = np.zeros((2, n))
    for ch in range(2):
        nz = rng.standard_normal(n)
        sos = signal.butter(2, [1600.0, 5200.0], "bandpass", fs=SR, output="sos")
        y = signal.sosfilt(sos, nz)
        snarl[ch] = y * (0.55 + 0.45 * np.sin(2.0 * np.pi * 33.0 * t + ch * 0.7) ** 2)
    snarl /= max(np.max(np.abs(snarl)), 1e-9)
    # 'singing' overtone (a distant eerie, almost metallic voice gliding up)
    fo = np.interp(u, [0.0, 0.25, peak_frac, 0.9, 1.0], [392.0, 440.0, 587.33, 523.25, 466.0])
    fo *= 1.0 + 0.018 * smoothstep(t, 0.25, 0.6) * np.sin(2.0 * np.pi * 6.1 * t + 0.2)
    po = 2.0 * np.pi * np.cumsum(fo) / SR
    overt = np.sin(po) * 0.6 + np.sin(2.02 * po + 0.4) * 0.22 + np.sin(3.0 * po + 1.1) * 0.1
    overt *= 0.6 + 0.4 * np.sin(2.0 * np.pi * 19.0 * t) ** 2
    # mix the core (centered): formant growl carries the roar, sub adds weight
    core = 1.05 * growl / max(np.max(np.abs(growl)), 1e-9) + 0.38 * sub
    mix = np.zeros((2, n))
    mix[0] = core
    mix[1] = core
    mix += roar * 0.95
    mix += snarl * 0.30 * (0.3 + 0.7 * smoothstep(u, 0.25, peak_frac))
    mix[0] += 0.18 * overt * (1.0 + 0.3 * np.sin(2.0 * np.pi * 0.7 * t))
    mix[1] += 0.18 * overt * (1.0 - 0.3 * np.sin(2.0 * np.pi * 0.7 * t))
    mix *= env
    # push the final moments gently into saturation for weight, preserving lows
    core_mono = 0.5 * (mix[0] + mix[1])
    side = 0.5 * (mix[0] - mix[1])
    core_sat = np.tanh(core_mono * 1.3) / np.tanh(1.3)
    side = hp(side, 160.0, 2)
    mix = np.stack([core_sat + side, core_sat - side])
    mix = edge_fade(mix, 0.002, 0.03)
    return norm_peak(mix, 1.0)


def sub_boom(length=2.2, f_start=98.0, f_end=36.0, decay=0.55, seed=0, drive=1.4, noise=0.3):
    """Cinematic sub drop/boom (mono-centred)."""
    n = int(length * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 421 + 97)
    f = f_end + (f_start - f_end) * np.exp(-t / 0.085)
    ph = 2.0 * np.pi * np.cumsum(f) / SR
    env = (1.0 - np.exp(-t / 0.004)) * np.exp(-t / decay)
    x = np.sin(ph) * env
    x = np.tanh(x * drive) / np.tanh(drive)
    nz = lp(rng.standard_normal(n), 140.0, 2) * np.exp(-t / 0.09) * noise
    x = x + nz
    x = edge_fade(x, 0.0008, 0.08)
    x = norm_peak(x, 1.0)
    return np.stack([x, x])


def metal_clink(f0=3000.0, seed=0, pan=0.0, dur=0.30, bright=0.7, ring=1.0):
    """Short metallic scale clink (free-bar inharmonic partials)."""
    ratios = [1.0, 2.756, 5.404, 8.933, 13.34]
    amps = [1.0, 0.45, 0.22, 0.10, 0.04]
    x = bell_tone(f0, dur=dur, bright=bright, seed=seed, pan=0.0, strike=0.45,
                  ratios=ratios[:5], amps=amps, decay=0.20 * ring, detune=0.6, soften=0.0)
    if abs(pan) > 1e-9:
        x = stereo_width(x, pan, 0.0)
    return x


def brush_stroke(dur=0.40, seed=0, f_start=3800.0, f_peak=2600.0, f_end=1500.0,
                 peak_pos=0.28, pan_from=-0.12, pan_to=0.14, grain=1.0, crackle=0.55,
                 ink_body=0.5, wet=0.0):
    """One brush stroke on xuan paper: dry bristle noise, paper crackle/body."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    rng = np.random.default_rng(seed * 8291 + 101)
    # bristle sweep
    sw = swept_noise(dur, seed, [(0.0, f_start), (peak_pos, f_peak), (1.0, f_end)],
                     peak_pos=peak_pos, band_oct=1.05, pan_from=pan_from, pan_to=pan_to,
                     rise_pow=0.85, fall_pow=1.25,
                     band_centers=[180, 300, 520, 900, 1550, 2600, 4300, 6400],
                     band_width=0.55, stereo_spread=0.35)
    # bristle grain: fast irregular amplitude flutter (hair bundles crossing fibres)
    g1 = lp(rng.standard_normal(n), 90.0, 2)
    g1 = np.clip(0.55 + 0.45 * g1 / max(np.std(g1), 1e-9), 0.0, 1.5)
    g2 = lp(rng.standard_normal(n), 320.0 * grain, 2)
    g2 = np.clip(0.65 + 0.35 * g2 / max(np.std(g2), 1e-9), 0.0, 1.4)
    sw *= g1 * g2
    # paper crackle: sparse tiny impulses convolved with a short bright grain
    rate = 420.0
    imp = np.zeros(n)
    n_imp = int(rate * dur)
    for _ in range(n_imp):
        imp[rng.integers(0, n)] += rng.uniform(0.2, 1.0) * rng.choice([-1.0, 1.0])
    ker = rng.standard_normal(28) * np.exp(-np.arange(28) / 5.0)
    ker = bp(ker, 1500.0, 5200.0, 2)
    cr = signal.fftconvolve(imp, ker, mode="same")[:n]
    cr = cr / max(np.max(np.abs(cr)), 1e-9)
    # low paper fiber body
    lowb = bp(rng.standard_normal(n), 170.0, 620.0, 2)
    lowb *= lp(rng.standard_normal(n), 30.0, 1) * 8.0 + 0.8
    lowb /= max(np.max(np.abs(lowb)), 1e-9)
    pulse = np.ones(n)
    if wet > 0:
        # small wet-ink squelch component (not used by default)
        pulse = 1.0 + wet * lp(rng.standard_normal(n), 60.0, 2)
    out = sw + 0.10 * crackle * (0.3 + 0.7 * (sw / max(np.max(np.abs(sw)), 1e-9))) * cr * 6.0
    out += ink_body * 0.32 * lowb * (cosine_window(n, int(0.02 * SR), int(0.05 * SR)))
    out *= cosine_window(n, int(0.008 * SR), int(0.06 * SR))
    out = lp(out, 6500.0, 2)
    return norm_peak(out, 1.0)


def seal_stamp(seed=0):
    """Seal stamp thud on paper: low thunk + short stone/wood knock + paper puff."""
    n = int(0.55 * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed * 3187 + 103)
    # low table thump
    f = 62.0 + 95.0 * np.exp(-t / 0.018)
    ph = 2.0 * np.pi * np.cumsum(f) / SR
    thump = np.sin(ph) * np.exp(-t / 0.075) * (1.0 - np.exp(-t / 0.0015))
    # knock modes
    knock = np.zeros(n)
    for fc, a, tk in [(185.0, 0.5, 0.035), (330.0, 0.34, 0.028), (560.0, 0.2, 0.018), (980.0, 0.12, 0.012)]:
        knock += a * np.sin(2.0 * np.pi * fc * t + rng.uniform(0, 6.283)) * np.exp(-t / tk)
    # paper puff
    puff = bp(rng.standard_normal(n), 500.0, 4200.0, 2) * np.exp(-t / 0.028)
    x = 1.0 * thump + 0.55 * knock + 0.16 * puff
    x = np.tanh(x * 1.25) / np.tanh(1.25)
    x = lp(x, 5500.0, 2)
    x = edge_fade(x, 0.0008, 0.03)
    x = norm_peak(x, 1.0)
    return np.stack([x, x])


# ==========================================================================
# SCORE HELPERS
# ==========================================================================
class SeedGen:
    """Deterministic seed dispenser so every event gets its own noise stream."""

    def __init__(self, start=1):
        self.i = int(start)

    def __call__(self):
        self.i += 1
        return self.i


def stack_events(dur, events, sr=SR):
    """Render a list of (t, audio[, gain_db]) events into one stereo buffer."""
    n = int(round(dur * sr))
    buf = np.zeros((2, n))
    for ev in events:
        if len(ev) == 3:
            t, a, g = ev
        else:
            t, a = ev
            g = 0.0
        a = np.asarray(a)
        if a.ndim == 1:
            a = np.stack([a, a])
        i0 = int(round(t * sr))
        if i0 < 0:
            a = a[:, -i0:]
            i0 = 0
        i1 = min(n, i0 + a.shape[1])
        if i1 > i0:
            buf[:, i0:i1] += db(g) * a[:, : i1 - i0]
    return buf


def add_echo(mix, bus, st, t, gain_db, delays=(0.26, 0.52, 0.78),
             gains=(-7.0, -13.0, -19.0), pans=(0.45, -0.35, 0.20),
             lp_fc=(3400.0, 2400.0, 1600.0), width=-0.25):
    """Valley/canyon echoes: darker, quieter, pan-alternating delayed copies."""
    for d, g, p, fc in zip(delays, gains, pans, lp_fc):
        e = stereo_width(lp(st, fc, 2), p, width)
        mix.add(bus, e, t + d, gain_db + g)


def _string_pan(midi):
    """Orchestral seating: basses/celli right-of-centre, violins left."""
    if midi <= 40:
        return 0.16, 0.24, 3600.0
    if midi <= 52:
        return 0.12, 0.27, 4800.0
    if midi <= 64:
        return -0.08, 0.30, 6000.0
    return -0.24, 0.36, 8000.0


def add_strings(mix, chord, t0, dur, gain_db, sg, attack=0.25, release=0.35, voices=4,
                detune=7.0, bright=0.45, shape=None, curve=None, bus="strings", tremolo=0.0,
                top_cap=None, rel_gain=None, vib_cents=5.0, rolloff=1.0):
    """Add a string chord (list of note names); each pitch is a full section."""
    for i, note in enumerate(chord):
        midi = m(note)
        pan, spread, top = _string_pan(midi)
        if top_cap is not None:
            top = min(top, top_cap)
        a = ensemble_note(note, dur, voices=voices, detune=detune, bright=bright, attack=attack,
                          release=release, shape=shape, curve=curve, pan=pan, spread=spread,
                          vib_cents=vib_cents, seed=sg(), top=top, tremolo=tremolo, rolloff=rolloff)
        g = gain_db + (rel_gain[i] if rel_gain is not None else 0.0)
        mix.add(bus, a, t0, g)


def add_choir(mix, chord, t0, dur, gain_db, sg, vowel="aah", attack=0.3, release=0.4,
              shape=None, voices=5, bus="choir", spread=0.55, curve=None, rel_gain=None,
              formant_shift=1.0):
    for i, note in enumerate(chord):
        a = choir_note(note, dur, vowel=vowel, voices=voices, attack=attack, release=release,
                       shape=shape, pan=0.0, spread=spread, seed=sg(), curve=curve,
                       formant_shift=formant_shift)
        g = gain_db + (rel_gain[i] if rel_gain is not None else 0.0)
        mix.add(bus, a, t0, g)


def add_brass(mix, chord, t0, dur, gain_db, sg, attack=0.08, release=0.16, bright=0.55,
              curve=None, shape=None, voices=3, top=3600.0, dark_top=600.0, bus="brass",
              pans=None, lp_cut=5200.0, spread=0.22, rel_gain=None):
    for i, note in enumerate(chord):
        pan = pans[i] if pans is not None else 0.08
        a = brass_note(note, dur, voices=voices, attack=attack, release=release, bright=bright,
                       curve=curve, shape=shape, pan=pan, spread=spread, seed=sg(), top=top,
                       dark_top=dark_top, lp_cut=lp_cut)
        g = gain_db + (rel_gain[i] if rel_gain is not None else 0.0)
        mix.add(bus, a, t0, g)


# ==========================================================================
# THE SCORE — 《墨龙》 (0.00 – 20.00 s)
# ==========================================================================
def act1(mix, sg: SeedGen):
    """0.00–1.20 「墨落无声」 — near silence, guqin, ink drop, ripples."""
    # barely-there warm pad (open fifth, no third -> mysterious)
    add_strings(mix, ["D2", "A2", "D3", "A3"], 0.05, 1.75, -38.5, sg, attack=0.55, release=0.7,
                voices=4, bright=0.30, shape=[(0.0, 0.0), (0.5, 0.55), (1.05, 1.0), (1.7, 0.25)])
    # main guqin open-string note at 0.00
    g = guqin_pluck("D3", dur=2.8, bright=0.42, tau=2.3, seed=sg(), slide=-0.25, slide_time=0.06,
                    vib=0.07, body=1.0)
    mix.add("guqin", g, 0.0, -16.0, label="guqin D3 @0.00")
    g = guqin_pluck("D2", dur=2.6, bright=0.34, tau=2.3, seed=sg(), slide=-0.18, body=1.0)
    mix.add("guqin", g, 0.03, -24.0, label="guqin D2 @0.03")
    # high natural harmonic around 0.35 s (the 'ink glint')
    h = guqin_harmonic("D5", dur=2.3, bright=0.55, tau=2.2, seed=sg())
    mix.add("guqin", h, 0.35, -21.0, pan=-0.08, label="guqin harmonic D5 @0.35")
    h = guqin_harmonic("A4", dur=2.1, bright=0.45, tau=2.0, seed=sg())
    mix.add("guqin", h, 0.63, -29.5, pan=0.12)
    # a single soft ink-drop 'plop' at 0.85 s
    drop = ink_drop(seed=sg())
    mix.add("fx", drop, 0.85, -8.0, label="ink drop @0.85")
    mix.add("hall_extra", drop, 0.85, -17.0)
    # water ripple diffusion shimmer
    rip = swept_noise(0.95, sg(), [(0.0, 1100.0), (0.28, 3100.0), (1.0, 1300.0)], peak_pos=0.24,
                      band_oct=0.7, pan_from=-0.35, pan_to=0.35, rise_pow=1.1, fall_pow=1.8)
    mix.add("fx", rip, 0.92, -25.0)
    sp = sparkles(0.95, sg(), count=22, f_lo=1500.0, f_hi=6500.0, tau=(0.03, 0.12),
                  gain=(0.10, 0.55), pan=(-0.65, 0.65))
    mix.add("bells", sp, 0.92, -26.0)
    # tiny glassy top halo (very quiet)
    halo = ensemble_note("A4", 1.2, voices=3, detune=5.0, bright=0.20, attack=0.7, release=0.4,
                         pan=0.1, spread=0.5, vib_cents=3.0, seed=sg(), top=2200.0, dark_top=450.0)
    mix.add("strings", halo, 0.15, -42.0)


def act2(mix, sg: SeedGen):
    """1.20–3.00 「墨化天地」 — ink blooms into landscape; pad swell, guqin, water swirl."""
    # warm low pad swell: Dm(add9)
    add_strings(mix, ["D2", "A2", "D3", "F3", "A3"], 1.15, 1.95, -20.5, sg, attack=0.5, release=0.55,
                voices=4, bright=0.38, shape=[(0.0, 0.0), (0.55, 0.55), (1.15, 1.0), (1.6, 0.9), (1.95, 0.35)],
                curve=[(0.0, 0.3), (0.7, 0.45), (1.4, 0.8), (1.95, 1.0)])
    add_strings(mix, ["D2", "A2", "E3", "A3", "D4"], 2.5, 0.65, -24.0, sg, attack=0.35, release=0.25,
                voices=4, bright=0.42, shape=[(0.0, 0.0), (0.3, 0.8), (0.5, 1.0), (0.65, 0.5)])
    # guqin strum + tremolo
    strum = ["A2", "D3", "F3", "A3", "D4", "F4"]
    for i, nn in enumerate(strum):
        a = guqin_pluck(nn, dur=1.8, bright=0.48, tau=1.7, seed=sg())
        mix.add("guqin", a, 1.30 + i * 0.050, -18.0 - 0.9 * i, pan=-0.10 + 0.04 * i)
    trem = [(1.78, "A3", -20.0), (1.89, "A3", -18.0), (2.00, "D4", -18.5), (2.11, "A3", -19.0),
            (2.22, "D4", -18.0), (2.33, "A3", -18.5), (2.44, "D4", -17.5), (2.55, "A3", -19.0)]
    for tt, nn, gg in trem:
        a = guqin_pluck(nn, dur=1.5, bright=0.52, tau=1.4, seed=sg(), transient=0.8)
        mix.add("guqin", a, tt, gg - 2.5, pan=-0.04)
    down = ["D4", "A3", "F3", "D3", "A2"]
    for i, nn in enumerate(down):
        a = guqin_pluck(nn, dur=2.0, bright=0.46, tau=1.9, seed=sg())
        mix.add("guqin", a, 2.59 + i * 0.060, -19.5 - 0.7 * i, pan=0.08 - 0.04 * i)
    # water swirl / ink-flow whoosh
    w1 = swept_noise(1.6, sg(), [(0.0, 320.0), (0.45, 1500.0), (0.8, 1200.0), (1.0, 480.0)],
                     peak_pos=0.52, band_oct=0.95, pan_from=-0.55, pan_to=0.38, fall_pow=1.3)
    mix.add("fx", w1, 1.28, -25.5)
    w2 = swept_noise(1.0, sg(), [(0.0, 1600.0), (0.5, 4600.0), (1.0, 2100.0)], peak_pos=0.55,
                     pan_from=0.55, pan_to=-0.3, rise_pow=1.2, fall_pow=1.4)
    mix.add("fx", w2, 1.80, -32.0)
    # sparkle diffusion
    sp = sparkles(1.3, sg(), count=20, f_lo=1800.0, f_hi=7000.0, tau=(0.03, 0.10),
                  gain=(0.08, 0.35), pan=(-0.7, 0.7))
    mix.add("bells", sp, 1.35, -26.0)
    # rising airy shimmer 2.6 -> 3.0 heralding the mountains
    r = riser(0.44, sg(), f0=420.0, f1=6800.0, notes=["D5", "A5", "D6"], tonal=0.35, peak_pos=0.985,
              pan=0.05)
    mix.add("fx", r, 2.585, -28.0, label="riser 2.60-3.02")
    sp2 = sparkles(0.5, sg(), count=14, f_lo=2500.0, f_hi=8500.0, tau=(0.025, 0.08),
                   gain=(0.1, 0.4), pan=(-0.6, 0.6), env=None)
    mix.add("bells", lp(sp2, 9000.0), 2.53, -26.0, label="shimmer 2.6-3.0")
    # soft low entrance pulse to announce the reveal (felt more than heard)
    lowpulse = sub_boom(length=1.3, f_start=86.0, f_end=42.0, decay=0.32, seed=sg(), noise=0.1)
    mix.add("sub", lowpulse, 2.82, -26.0)


def act3(mix, sg: SeedGen):
    """3.00–4.80 「山河初现」 — xiao melody, crane calls, guqin arpeggios, serene majesty."""
    # strings: Dm -> Bb -> C (bVI-bVII leading into the dragon's Dm)
    add_strings(mix, ["D2", "A2", "D3", "A3", "D4", "F4"], 2.96, 1.05, -18.0, sg, attack=0.3,
                release=0.35, voices=4, bright=0.42,
                shape=[(0.0, 0.2), (0.35, 0.85), (0.75, 1.0), (1.05, 0.55)],
                curve=[(0.0, 0.3), (0.6, 0.55), (1.05, 0.75)])
    add_strings(mix, ["Bb1", "Bb2", "F3", "Bb3", "D4", "F4"], 3.84, 0.78, -18.0, sg, attack=0.22,
                release=0.3, voices=4, bright=0.44, rel_gain=[-7.0, 0, -1.0, -2.0, -2.0, -3.5],
                shape=[(0.0, 0.25), (0.25, 0.9), (0.55, 1.0), (0.78, 0.55)])
    add_strings(mix, ["C2", "C3", "G3", "C4", "E4", "G4"], 4.44, 0.58, -17.0, sg, attack=0.16,
                release=0.26, voices=4, bright=0.46, rel_gain=[-2.0, 0, -1.5, -1.5, -2.0, -4.0],
                shape=[(0.0, 0.3), (0.18, 0.95), (0.4, 1.0), (0.58, 0.6)])
    # soft horn drone under the strings (ancient, stately)
    add_brass(mix, ["D2", "D3"], 2.98, 0.95, -27.0, sg, attack=0.3, release=0.3, top=1500.0,
              dark_top=380.0, pans=[0.12, 0.12], spread=0.15, bright=0.35)
    add_brass(mix, ["Bb2"], 3.84, 0.66, -27.0, sg, attack=0.2, release=0.22, top=1500.0,
              dark_top=380.0, pans=[0.10], spread=0.1, bright=0.35)
    add_brass(mix, ["C3"], 4.44, 0.45, -27.0, sg, attack=0.15, release=0.2, top=1600.0,
              dark_top=400.0, pans=[0.10], spread=0.1, bright=0.38)
    # ---- xiao melody ------------------------------------------------------
    phrase = [
        # (t, note, dur, prev, kwargs)
        (0.02, "D4", 0.42, None, dict(attack=0.08, release=0.10, vib_depth=0.008, vib_delay=0.20,
                                      shape=[(0.0, 0.0), (0.10, 0.72), (0.26, 0.95), (0.42, 0.78)],
                                      brightness=0.5)),
        (0.40, "F4", 0.27, "D4", dict(attack=0.055, release=0.08, glide=0.06, vib_depth=0.007,
                                      vib_delay=0.14, brightness=0.5)),
        (0.64, "G4", 0.27, "F4", dict(attack=0.055, release=0.08, glide=0.06, vib_depth=0.007,
                                      vib_delay=0.14, brightness=0.5)),
        (0.88, "A4", 0.65, "G4", dict(attack=0.07, release=0.14, glide=0.07, vib_depth=0.014,
                                      vib_delay=0.20, brightness=0.62,
                                      shape=[(0.0, 0.0), (0.14, 0.76), (0.36, 1.0), (0.52, 0.9), (0.65, 0.62)])),
        (1.48, "G4", 0.21, "A4", dict(attack=0.05, release=0.08, glide=0.055, vib_depth=0.006,
                                      vib_delay=0.12, brightness=0.48)),
        (1.66, "A4", 0.42, "G4", dict(attack=0.055, release=0.16, glide=0.07, vib_depth=0.013,
                                      vib_delay=0.16, brightness=0.58,
                                      shape=[(0.0, 0.0), (0.10, 0.82), (0.24, 1.0), (0.42, 0.45)])),
    ]
    ev = []
    for i, (tt, nn, dd, prev, kw) in enumerate(phrase):
        # small breath space before the first note and before the held A
        a = xiao_note(nn, dd, prev=prev, seed=sg(), pan=0.10, breath=0.26, **kw)
        ev.append((tt, a, 0.0))
    xiao_buf = stack_events(2.35, ev)
    mix.add("xiao", xiao_buf, 3.02, -6.5, label="xiao melody 3.02-5.10")
    add_echo(mix, "xiao_echo", xiao_buf, 3.02, -6.5, delays=(0.27, 0.54, 0.81),
             gains=(-8.0, -14.0, -20.0), pans=(0.52, -0.42, 0.25),
             lp_fc=(3200.0, 2200.0, 1500.0))
    # ---- guqin arpeggios (3.06-4.80) -------------------------------------
    arp = [(3.07, "D3", -17.5), (3.23, "A3", -19.0), (3.39, "D4", -19.5), (3.55, "F4", -20.0),
           (3.86, "Bb2", -18.0), (4.01, "F3", -19.5), (4.16, "Bb3", -20.0), (4.31, "D4", -20.5),
           (4.54, "C3", -18.5), (4.66, "G3", -19.5), (4.78, "C4", -19.0)]
    for i, (tt, nn, gg) in enumerate(arp):
        a = guqin_pluck(nn, dur=2.2, bright=0.50, tau=2.0, seed=sg())
        mix.add("guqin", a, tt, gg - 5.5, pan=-0.18 + 0.05 * (i % 4))
    # ---- distant crane cries (right -> left) with valley echo ------------
    calls = [(3.50, 0.62, -11.5, 1), (3.82, 0.26, -13.5, 2), (4.14, -0.56, -12.5, 3)]
    for tt, pn, gg, v in calls:
        c = crane_call(dur=0.40 + 0.02 * v, f_start=680.0 + 25.0 * v, f_peak=1010.0 + 30.0 * v,
                       f_end=575.0 + 15.0 * v, seed=sg())
        cst = stereo_width(c, pn, 0.0)
        mix.add("crane", cst, tt, gg, label=f"crane @{tt:.2f} pan {pn:+.2f}")
        for j, (dly, dg, dp) in enumerate([(0.21, -7.0, -0.25), (0.42, -13.0, -0.45),
                                           (0.64, -19.0, -0.65)]):
            e = stereo_width(lp(c, 2600.0 - 400.0 * j, 2), np.clip(pn + dp, -1, 1), -0.2)
            mix.add("crane", e, tt + dly, gg + dg)
    # soft temple bell marking the reveal (very quiet)
    b = bell_tone(hz("D4"), dur=3.2, bright=0.35, seed=sg(), pan=-0.15, strike=0.015, decay=1.1)
    mix.add("bells", b, 2.99, -25.0, label="soft bell @3.0")


_PANS = {"D3": 0.10, "A3": 0.0, "D4": -0.14, "F4": -0.18, "A4": -0.24, "D5": -0.26,
         "Bb2": 0.18, "F3": 0.06, "Bb3": -0.08, "C3": 0.16, "G3": 0.02, "C4": -0.10,
         "E4": -0.16, "G4": -0.20, "D2": 0.16, "A2": 0.14, "Bb1": 0.18, "C2": 0.16,
         "F2": 0.16, "F3b": 0.06, "A5": -0.25}


def _add_spicc_ostinato(mix, times_notes, gains, sg, dur=0.30, voices=4, top=5200.0,
                        dark_top=1000.0, bright=0.55, bus="strings"):
    for i, ((tt, nn), gg) in enumerate(zip(times_notes, gains)):
        a = spicc(nn, dur=dur, voices=voices, bright=bright, seed=sg(), pan=_PANS.get(nn, 0.0),
                  spread=0.32, top=top, dark_top=dark_top)
        mix.add(bus, a, tt, gg)


def act4(mix, sg: SeedGen):
    """4.80–7.70 「墨龙腾空」 — dagu enters, string ostinato, rising swell, low brass."""
    # opening eruption whoosh
    w = swept_noise(0.62, sg(), [(0.0, 260.0), (0.4, 1500.0), (1.0, 600.0)], peak_pos=0.35,
                    band_oct=1.1, pan_from=-0.4, pan_to=0.4)
    mix.add("fx", w, 4.74, -24.0)
    # ---- dagu ensemble ----------------------------------------------------
    hits = [
        (4.90, 0.55, -13.2), (5.045, 0.34, -19.2), (5.17, 0.42, -17.2),
        (5.25, 0.95, -5.7),                                          # BIG impact
        (5.50, 0.45, -16.7), (5.63, 0.34, -19.2), (5.75, 0.50, -14.7), (5.88, 0.36, -19.2),
        (6.00, 0.50, -14.2), (6.13, 0.38, -17.7), (6.25, 0.46, -14.7),
        (6.40, 1.00, -4.7),                                          # BIG impact
        (6.62, 0.44, -16.7), (6.75, 0.38, -17.7), (6.88, 0.50, -14.2), (7.00, 0.55, -12.7),
        (7.125, 0.40, -17.2), (7.25, 0.55, -12.7), (7.375, 0.42, -15.2),
        (7.4375, 0.35, -17.2), (7.50, 0.40, -15.7), (7.5625, 0.45, -14.2), (7.625, 0.50, -12.7),
    ]
    for tt, size, gg in hits:
        a = dagu_hit(size=size, seed=sg(), bright=0.45, click=0.42, length=2.2 if size > 0.8 else 1.3)
        mix.add("drums", a, tt, gg)
    for tt, gg in [(5.25, -14.5), (6.40, -14.0)]:
        mix.add("sub", sub_boom(length=1.7, f_start=92.0, f_end=43.0, decay=0.36, seed=sg(), noise=0.25, drive=1.6), tt, gg)
        mix.add("bells", tam_tam(f0=66.0, dur=2.4, seed=sg(), bright=0.35, noise_amt=0.22, bloom=0.06), tt, -23.0)
        mix.add("bells", cymbal_crash(dur=1.8, seed=sg(), decay=0.38, bright=0.5), tt, -23.5)
    # ---- string ostinato 16ths (4.875 ... 7.625) -------------------------
    PAT = {
        "Dm": ["D3", "A3", "D4", "A3"],
        "Bb": ["Bb2", "F3", "Bb3", "F3"],
        "C": ["C3", "G3", "C4", "G3"],
    }
    times_notes, gains = [], []
    for k in range(23):
        tt = 4.875 + 0.125 * k
        if tt < 5.875:
            pat = PAT["Dm"]
        elif tt < 6.375:
            pat = PAT["Bb"]
        elif tt < 6.875:
            pat = PAT["C"]
        else:
            pat = ["D3", "A3", "D4", "A3"] if (tt < 7.25) else ["D3", "A3", "F4", "A3"]
        nn = pat[k % 4]
        gg = -13.0 + 0.32 * k + (1.4 if k % 4 == 0 else 0.0)
        times_notes.append((tt, nn))
        gains.append(gg)
    _add_spicc_ostinato(mix, times_notes, gains, sg, dur=0.30, voices=4, top=6000.0)
    # bass 8ths (celli/basses)
    bn, bg = [], []
    for k in range(12):
        tt = 4.875 + 0.25 * k
        if tt < 5.875:
            nn = "D2"
        elif tt < 6.375:
            nn = "Bb1"
        elif tt < 6.875:
            nn = "C2"
        else:
            nn = "D2"
        bn.append((tt, nn))
        bg.append(-12.8 + 0.55 * k)
    for (tt, nn), gg in zip(bn, bg):
        a = spicc(nn, dur=0.34, voices=4, bright=0.36, seed=sg(), pan=0.15, spread=0.2,
                  top=1700.0, dark_top=520.0, decay=0.13)
        mix.add("strings", a, tt, gg)
    # ---- high tremolo strings, growing --------------------------------
    add_strings(mix, ["A4"], 5.05, 1.32, -20.0, sg, attack=0.25, release=0.25, voices=4,
                bright=0.42, top_cap=6500.0, tremolo=0.50,
                shape=[(0.0, 0.1), (0.45, 0.65), (1.0, 1.0), (1.32, 0.8)])
    add_strings(mix, ["A4"], 6.30, 1.43, -18.0, sg, attack=0.18, release=0.05, voices=4,
                bright=0.50, top_cap=7000.0, tremolo=0.58,
                shape=[(0.0, 0.3), (0.55, 0.75), (1.35, 1.0), (1.43, 0.85)])
    add_strings(mix, ["D5"], 6.30, 1.43, -19.5, sg, attack=0.2, release=0.05, voices=4,
                bright=0.50, top_cap=7500.0, tremolo=0.60,
                shape=[(0.0, 0.15), (0.6, 0.65), (1.35, 1.0), (1.43, 0.85)])
    # ---- low brass: Dm - Bb - C - Dm crescendo ---------------------------
    low = [
        (5.08, 0.72, ["D2"], -9.2, [(0.0, 0.15), (0.45, 0.85), (0.72, 1.0)]),
        (5.86, 0.50, ["Bb1", "Bb2"], -8.7, [(0.0, 0.35), (0.3, 0.95), (0.50, 0.85)]),
        (6.39, 0.54, ["C2", "C3"], -8.2, [(0.0, 0.35), (0.28, 0.95), (0.54, 1.0)]),
        (6.93, 0.80, ["D2", "D3"], -6.7, [(0.0, 0.2), (0.42, 0.8), (0.74, 1.0), (0.80, 0.9)]),
    ]
    for tt, dd, notes, gg, shp in low:
        for j, nn in enumerate(notes):
            a = brass_note(
                nn, dd, voices=3, attack=0.10, release=0.08, bright=0.5, shape=shp,
                curve=[(0.0, 0.25), (dd * 0.65, 0.7), (dd, 0.95)], seed=sg(),
                pan=0.05, spread=0.15, top=2200.0, dark_top=360.0, lp_cut=4600.0)
            mix.add("brass", a, tt, gg - 3.0 * j)
    # ---- horns pad --------------------------------------------------------
    for tt, dd, notes, gg, shp in [
        (5.22, 0.70, ["D3", "A3"], -16.0, [(0.0, 0.2), (0.3, 0.8), (0.6, 1.0), (0.70, 0.7)]),
        (5.84, 0.58, ["F3", "Bb3"], -15.0, [(0.0, 0.3), (0.3, 0.9), (0.58, 0.8)]),
        (6.39, 0.58, ["G3", "C4"], -14.0, [(0.0, 0.3), (0.3, 0.9), (0.58, 0.8)]),
        (6.89, 0.84, ["A3", "D4"], -12.5, [(0.0, 0.2), (0.45, 0.8), (0.76, 1.0), (0.84, 0.8)]),
    ]:
        add_brass(mix, notes, tt, dd, gg, sg, attack=0.08, release=0.08, top=3200.0,
                  dark_top=450.0, shape=shp, voices=3, bright=0.45, lp_cut=4500.0, spread=0.25)
    # ---- choir pad (ooh) swelling ------------------------------------------
    add_choir(mix, ["D4", "A4"], 5.85, 1.88, -17.5, sg, vowel="ooh", attack=0.25, release=0.06,
              shape=[(0.0, 0.0), (0.7, 0.45), (1.45, 0.8), (1.80, 1.0), (1.88, 0.3)], voices=5)
    add_choir(mix, ["D5"], 6.50, 1.23, -20.0, sg, vowel="ooh", attack=0.35, release=0.06,
              shape=[(0.0, 0.0), (0.65, 0.7), (1.15, 1.0), (1.23, 0.3)], voices=4)
    # ---- riser into the cloud fog cut at 7.70 ------------------------------
    r = riser(0.80, sg(), f0=320.0, f1=6400.0, notes=["D4", "A4", "D5"], tonal=0.4,
              peak_pos=0.985, pan=0.0)
    mix.add("fx", r, 6.93, -23.0, label="riser 6.93-7.73")


def act5(mix, sg: SeedGen):
    """7.70–9.20 「穿云入雾」 — sudden retraction, wind, cloud rush, the golden eyes."""
    # ---- wind (prominent) --------------------------------------------------
    wd = wind_layer(2.15, sg(), lo=170.0, hi=1900.0, gust_rate=1.15, depth=0.7)
    env = interp_env(wd.shape[1], [(0.0, 0.0), (0.12, 0.9), (0.35, 0.55), (0.62, 0.95),
                                   (0.9, 0.6), (1.25, 0.35), (1.55, 0.15), (2.05, 0.0)])
    mix.add("wind", wd * env, 7.68, -19.0, label="wind 7.68-9.2")
    wd2 = wind_layer(2.15, sg(), lo=650.0, hi=4800.0, gust_rate=1.6, depth=0.75)
    env2 = interp_env(wd2.shape[1], [(0.0, 0.0), (0.2, 0.8), (0.55, 0.45), (0.85, 0.8),
                                     (1.3, 0.5), (1.7, 0.2), (2.05, 0.0)])
    mix.add("wind", wd2 * env2, 7.69, -26.0)
    # residual low strings from the cut
    add_strings(mix, ["D2", "A2"], 7.70, 1.05, -23.0, sg, attack=0.02, release=0.55, voices=4,
                bright=0.28, tremolo=0.25, shape=[(0.0, 0.9), (0.3, 0.6), (0.8, 0.2), (1.05, 0.0)])
    add_choir(mix, ["D4", "A4"], 7.74, 1.5, -29.0, sg, vowel="ooh", attack=0.4, release=0.5,
              shape=[(0.0, 0.0), (0.5, 0.75), (1.0, 0.55), (1.5, 0.0)], voices=4)
    # ---- cloud-rush whooshes ------------------------------------------------
    w1 = swept_noise(0.72, sg(), [(0.0, 270.0), (0.35, 1100.0), (1.0, 360.0)], peak_pos=0.32,
                     band_oct=1.0, pan_from=-0.62, pan_to=0.48)
    mix.add("fx", w1, 7.72, -21.5, label="cloud rush 7.72")
    w2 = swept_noise(0.66, sg(), [(0.0, 900.0), (0.45, 3500.0), (1.0, 1150.0)], peak_pos=0.45,
                     band_oct=0.9, pan_from=0.52, pan_to=-0.36)
    mix.add("fx", w2, 8.04, -26.0)
    w3 = swept_noise(0.68, sg(), [(0.0, 3600.0), (0.4, 7000.0), (1.0, 2400.0)], peak_pos=0.4,
                     band_oct=0.8, pan_from=-0.25, pan_to=0.5)
    mix.add("fx", w3, 8.24, -29.0)
    # ---- the golden eyes (8.5–9.2): soft low pulse, two faint bells, rising shimmer
    for tt, gg, fs in [(8.52, -11.5, 84.0), (8.90, -10.5, 80.0)]:
        pulse = sub_boom(length=1.25, f_start=fs, f_end=43.0, decay=0.27, seed=sg(), noise=0.18)
        mix.add("sub", pulse, tt, gg, label=f"eye pulse @{tt:.2f}")
    b1 = bell_tone(hz("A4"), dur=3.6, bright=0.34, seed=sg(), pan=0.20, strike=0.006, decay=1.5)
    mix.add("bells", b1, 8.58, -12.5, label="eye bell A4 @8.58")
    gong_ratios = [0.5, 1.0, 1.21, 1.48, 1.73, 2.03, 2.37, 2.61, 3.24, 3.71, 4.36, 5.12]
    gong_amps = [0.40, 1.0, 0.35, 0.30, 0.28, 0.26, 0.2, 0.18, 0.13, 0.1, 0.07, 0.045]
    b2 = bell_tone(hz("D4"), dur=3.8, bright=0.30, seed=sg(), pan=-0.20, strike=0.006, decay=1.7,
                   ratios=gong_ratios, amps=gong_amps, detune=0.22)
    mix.add("bells", b2, 8.93, -12.0, label="eye gong D4 @8.93")
    # rising shimmer / breath 8.68 -> 9.20
    r = riser(0.54, sg(), f0=650.0, f1=6500.0, notes=["A5", "D6"], tonal=0.3, peak_pos=0.985, pan=0.0)
    mix.add("fx", r, 8.68, -25.0, label="riser 8.68-9.22")
    breathe = swept_noise(0.56, sg(), [(0.0, 220.0), (0.85, 1300.0), (1.0, 1700.0)], peak_pos=0.9,
                          band_oct=1.0, pan_from=-0.15, pan_to=0.2, rise_pow=1.6, fall_pow=0.4)
    mix.add("fx", breathe, 8.65, -25.0)
    sp = sparkles(0.55, sg(), count=12, f_lo=2400.0, f_hi=8500.0, tau=(0.02, 0.07),
                  gain=(0.1, 0.45), pan=(-0.5, 0.5))
    mix.add("bells", sp, 8.62, -27.0)
    # low rising pressure into the orchestra entrance
    lowrise = swept_noise(0.55, sg(), [(0.0, 70.0), (1.0, 240.0)], peak_pos=0.92, band_oct=1.2,
                          pan_from=0.0, pan_to=0.0, rise_pow=1.8, fall_pow=0.2,
                          band_centers=[60.0, 95.0, 150.0, 230.0, 360.0])
    mix.add("fx", lowrise, 8.64, -23.0)


def act6(mix, sg: SeedGen):
    """9.20–12.30 「神龙迎面」 — full orchestra + war drums build to 11.50 climax.

    The whole act is built on a 0.46 s beat grid (130.4 BPM); five beats carry
    the harmony Dm – Bb – C – Dm – (Bb – C) and the sixth lands the dragon's
    roar exactly on 11.50 s.
    """
    B = 0.46
    T0 = 9.20
    # chord segments: (start, end, key, notes)
    segs = [
        (9.20, 9.66, "Dm", ["D2", "A2", "D3", "A3", "D4", "F4"]),
        (9.66, 10.12, "Bb", ["Bb1", "Bb2", "F3", "Bb3", "D4", "F4", "Bb4"]),
        (10.12, 10.58, "C", ["C2", "C3", "G3", "C4", "E4", "G4", "C5"]),
        (10.58, 11.04, "Dm", ["D2", "A2", "D3", "A3", "D4", "F4", "A4", "D5"]),
        (11.04, 11.27, "Bb", ["Bb1", "Bb2", "F3", "Bb3", "D4", "F4", "Bb4"]),
        (11.27, 11.50, "C", ["C2", "C3", "G3", "C4", "E4", "G4", "C5"]),
    ]
    # ---- string pads per chord ---------------------------------------------
    for i, (ta, tb, key, notes) in enumerate(segs):
        dd = tb - ta
        gg = -14.3 + 0.9 * i
        rel = [-6.0 if nn in ("Bb1",) else (-3.0 if nn in ("C2", "D2") else 0.0) for nn in notes]
        add_strings(mix, notes, ta - 0.015, dd + 0.10, gg, sg, attack=0.075, release=0.12,
                    voices=4, bright=0.48 + 0.03 * i, rel_gain=rel,
                    shape=[(0.0, 0.35), (dd * 0.5, 0.9), (dd + 0.02, 1.0), (dd + 0.10, 0.7)],
                    curve=[(0.0, 0.4), (dd, 0.72 + 0.04 * i)])
    # climax chord: wide Dm voicing with added 9th colour
    add_strings(mix, ["D3", "A3", "D4", "F4", "A4", "D5", "E5"], 11.50, 0.80, -8.6, sg,
                attack=0.022, release=0.16, voices=4,
                rel_gain=[-1.0, -1.0, 0.0, -1.0, -1.0, -1.5, -4.0],
                bright=0.62, shape=[(0.0, 1.0), (0.25, 0.98), (0.55, 0.88), (0.72, 0.68), (0.80, 0.45)],
                curve=[(0.0, 0.7), (0.5, 0.85)], top_cap=8500.0)
    # high strings 'sting' an octave layer at the climax
    add_strings(mix, ["F5", "A5"], 11.50, 0.75, -18.0, sg, attack=0.02, release=0.15, voices=4,
                bright=0.60, tremolo=0.35, top_cap=9000.0,
                shape=[(0.0, 1.0), (0.35, 0.9), (0.7, 0.5), (0.75, 0.25)])
    # ---- string ostinato 16ths (9.20 ... 12.19) ------------------------------
    PAT = {
        "Dm": ["D3", "A3", "D4", "A3"],
        "Bb": ["Bb2", "F3", "Bb3", "F3"],
        "C": ["C3", "G3", "C4", "G3"],
    }
    def seg_key(t):
        if t < 9.66:
            return "Dm"
        if t < 10.12:
            return "Bb"
        if t < 10.58:
            return "C"
        if t < 11.04:
            return "Dm"
        if t < 11.27:
            return "Bb"
        if t < 11.50:
            return "C"
        return "Dm"
    tn, tg = [], []
    k = 0
    while True:
        tt = T0 + 0.115 * k
        if tt >= 12.28:
            break
        key = seg_key(tt)
        pat = PAT[key]
        nn = pat[k % 4]
        if tt < 11.5:
            gg = -14.2 + 5.4 * (tt - T0) / (11.5 - T0) + (1.3 if k % 4 == 0 else 0.0)
        else:
            gg = -8.4 - 2.2 * (tt - 11.5) / 0.8 + (1.0 if k % 4 == 0 else 0.0)
        tn.append((tt, nn))
        tg.append(gg)
        k += 1
    _add_spicc_ostinato(mix, tn, tg, sg, dur=0.26, voices=4, top=6500.0, bright=0.63)
    # cello/bass 8th pulse driving the build
    for k in range(14):
        tt = T0 + 0.23 * k
        if tt >= 12.28:
            break
        key = seg_key(tt)
        root = {"Dm": "D2", "Bb": "Bb1", "C": "C2"}[key]
        if tt < 11.5:
            gg = -13.2 + 5.2 * (tt - T0) / (11.5 - T0)
        else:
            gg = -7.8 - 2.2 * (tt - 11.5) / 0.8
        a = spicc(root, dur=0.32, voices=4, bright=0.38, seed=sg(), pan=0.15, spread=0.2,
                  top=1800.0, dark_top=540.0, decay=0.13)
        mix.add("strings", a, tt, gg)
    # ---- war drums -----------------------------------------------------------
    # 8th-note backbone from 9.20 through 12.19
    for k in range(14):
        tt = T0 + 0.115 * k * 2          # every 0.23 s
        if tt >= 12.28:
            break
        on_beat = (k % 2 == 0)
        if tt < 11.5:
            frac = (tt - T0) / (11.5 - T0)
            if on_beat:
                size = 0.64
                gg = -13.0 + 5.0 * frac
            else:
                size = 0.46
                gg = -16.8 + 5.0 * frac
        else:
            frac = (tt - 11.5) / 0.8
            size = 0.70 if on_beat else 0.52
            gg = (-8.0 if on_beat else -12.0) - 2.5 * frac
        a = dagu_hit(size=size, seed=sg(), bright=0.55, click=0.48, length=1.3)
        mix.add("drums", a, tt, gg)
        # 16th ghost hits from 10.12 onward for urgency
        if 10.12 <= tt < 11.44:
            g_t = tt + 0.115
            g_frac = (g_t - T0) / (11.5 - T0)
            gh = dagu_hit(size=0.34, seed=sg(), bright=0.6, click=0.55, length=0.9)
            mix.add("drums", gh, g_t, -18.5 + 5.0 * g_frac)
    # 16th-note fill into the climax (11.27 - 11.50)
    for i, tt in enumerate([11.27, 11.3275, 11.385, 11.4425]):
        a = dagu_hit(size=0.42 + 0.03 * i, seed=sg(), bright=0.6, click=0.5, length=1.0)
        mix.add("drums", a, tt, -13.5 + 1.0 * i)
    # big accents on chord starts
    for tt, size, gg in [(9.20, 0.86, -10.0), (9.66, 0.85, -10.5), (10.12, 0.88, -9.5),
                         (10.58, 0.94, -8.0), (11.04, 1.0, -6.5)]:
        a = dagu_hit(size=size, seed=sg(), bright=0.45, click=0.4, length=2.0)
        mix.add("drums", a, tt, gg)
    # huge climax hit (11.50) + sub boom
    a = dagu_hit(size=1.15, seed=sg(), f0=50.0, bright=0.5, click=0.55, length=2.4, tau=0.55)
    mix.add("drums", a, 11.50, -3.2, label="CLIMAX dagu @11.50")
    mix.add("sub", sub_boom(length=2.7, f_start=108.0, f_end=40.0, decay=0.58, seed=sg(), noise=0.3, drive=1.7),
            11.50, -5.2, label="CLIMAX sub @11.50")
    tt = tam_tam(f0=57.0, dur=4.2, seed=sg(), bright=0.52, bloom=0.18, noise_amt=0.34)
    mix.add("bells", tt, 11.50, -10.5, label="CLIMAX tam-tam @11.50")
    mix.add("bells", cymbal_crash(dur=2.8, seed=sg(), decay=0.62, bright=0.65), 11.50, -12.0,
            label="CLIMAX cymbal @11.50")
    # shockwave / dust push
    sh = swept_noise(0.7, sg(), [(0.0, 260.0), (0.12, 1600.0), (1.0, 320.0)], peak_pos=0.10,
                     band_oct=1.0, pan_from=-0.2, pan_to=0.3, rise_pow=0.6, fall_pow=1.6)
    mix.add("fx", sh, 11.44, -21.0)
    # ---- low brass + horns ---------------------------------------------------
    low_brass = [
        (9.20, 0.48, ["D2"], -16.0), (9.66, 0.48, ["Bb1", "Bb2"], -15.0),
        (10.12, 0.48, ["C2", "C3"], -14.0), (10.58, 0.48, ["D2", "D3"], -12.5),
        (11.04, 0.25, ["Bb1"], -11.5), (11.27, 0.25, ["C2"], -10.5),
    ]
    for tt, dd, notes, gg in low_brass:
        for j, nn in enumerate(notes):
            a = brass_note(nn, dd, voices=3, attack=0.07, release=0.07, bright=0.55,
                           shape=[(0.0, 0.25), (dd * 0.55, 0.85), (dd, 0.95)],
                           curve=[(0.0, 0.25), (dd * 0.6, 0.65), (dd, 0.95)], seed=sg(),
                           pan=0.05, spread=0.15, top=2300.0, dark_top=380.0, lp_cut=4800.0)
            mix.add("brass", a, tt, gg - 2.5 * j)
    # climax braam
    for j, (nn, gg) in enumerate([("D2", -7.4), ("A2", -10.4), ("D3", -11.4), ("A3", -14.4)]):
        a = brass_note(nn, 0.80, voices=3, attack=0.02, release=0.18, bright=0.82,
                       shape=[(0.0, 1.0), (0.28, 0.95), (0.55, 0.82), (0.72, 0.6), (0.80, 0.3)],
                       curve=[(0.0, 0.75), (0.35, 0.9), (0.6, 0.7)], seed=sg(),
                       pan=0.06, spread=0.18, top=3000.0, dark_top=420.0, lp_cut=6000.0)
        mix.add("brass", a, 11.50, gg)
    # horns mid-chord pads
    horn_segs = [
        (9.20, 0.48, ["D3", "A3"], -19.5), (9.66, 0.48, ["F3", "Bb3"], -18.5),
        (10.12, 0.48, ["G3", "C4"], -17.5), (10.58, 0.48, ["A3", "D4"], -16.5),
        (11.04, 0.25, ["Bb3", "D4"], -15.0), (11.27, 0.25, ["C4", "E4"], -13.5),
    ]
    for tt, dd, notes, gg in horn_segs:
        add_brass(mix, notes, tt, dd, gg, sg, attack=0.05, release=0.07, bright=0.55,
                  top=3500.0, dark_top=480.0, voices=3, lp_cut=5000.0, spread=0.25,
                  shape=[(0.0, 0.35), (dd * 0.55, 0.9), (dd, 0.95)],
                  curve=[(0.0, 0.35), (dd, 0.8)])
    # ---- brass + violins melody climbing to the climax (D-F-G-A-G-F-A-Bb-C -> D) ----
    mel6 = [(9.20, 0.48, "D4", -18.5), (9.66, 0.25, "F4", -18.0), (9.89, 0.25, "G4", -17.5),
            (10.12, 0.25, "A4", -17.0), (10.35, 0.25, "G4", -16.5), (10.58, 0.25, "F4", -16.0),
            (10.81, 0.25, "A4", -15.5), (11.04, 0.25, "Bb4", -14.5), (11.27, 0.25, "C5", -13.5)]
    for tt, dd, nn, gg in mel6:
        a = brass_note(nn, dd, voices=2, attack=0.025, release=0.06, bright=0.62,
                       shape=[(0.0, 0.65), (0.05, 0.95), (dd * 0.6, 1.0), (dd, 0.72)],
                       curve=[(0.0, 0.5), (dd * 0.5, 0.72), (dd, 0.85)], seed=sg(),
                       pan=0.10, spread=0.2, top=3900.0, dark_top=520.0, lp_cut=5400.0)
        mix.add("brass", a, tt, gg)
        sb = ensemble_note(nn, dd + 0.01, voices=4, detune=6.0, bright=0.58, attack=0.03, release=0.05,
                           shape=[(0.0, 0.6), (0.05, 0.9), (dd * 0.6, 1.0), (dd + 0.01, 0.7)],
                           pan=-0.22, spread=0.32, vib_cents=4.0, seed=sg(), top=7000.0, dark_top=1100.0)
        mix.add("strings", sb, tt, gg - 5.5)
    # fanfare / chord brass at the climax
    for note, gg in [("D3", -10.4), ("A3", -10.9), ("D4", -9.9), ("F4", -11.4),
                     ("A4", -10.4), ("D5", -10.9)]:
        a = brass_note(note, 0.80, voices=3, attack=0.022, release=0.16, bright=0.78,
                       shape=[(0.0, 1.0), (0.28, 0.93), (0.55, 0.78), (0.72, 0.5), (0.80, 0.25)],
                       curve=[(0.0, 0.7), (0.3, 0.85), (0.55, 0.65)], seed=sg(),
                       pan=0.10, spread=0.3, top=5200.0, dark_top=580.0, lp_cut=6500.0)
        mix.add("brass", a, 11.50, gg)
    # ---- choir: ooh build, aah climax ---------------------------------------
    choir_segs = [
        (9.38, 0.32, "ooh", ["D4", "A4"], -22.0), (9.64, 0.50, "ooh", ["F4", "Bb4"], -21.0),
        (10.10, 0.50, "ooh", ["G4", "C5"], -20.0), (10.56, 0.50, "ooh", ["D4", "A4", "D5"], -19.0),
        (11.02, 0.27, "ooh", ["F4", "Bb4"], -18.0), (11.25, 0.27, "ooh", ["G4", "C5"], -16.5),
    ]
    for tt, dd, vw, notes, gg in choir_segs:
        add_choir(mix, notes, tt, dd + 0.08, gg, sg, vowel=vw, attack=0.10, release=0.10,
                  shape=[(0.0, 0.2), (dd * 0.5, 0.8), (dd + 0.02, 1.0), (dd + 0.08, 0.6)],
                  voices=5, rel_gain=[-1.0, -3.0, -5.0][:len(notes)])
    add_choir(mix, ["D3", "A3", "D4", "F4", "A4", "D5"], 11.49, 0.83, -6.5, sg, vowel="aah",
              attack=0.07, release=0.22, voices=6, spread=0.6,
              shape=[(0.0, 0.85), (0.16, 1.0), (0.48, 0.9), (0.66, 0.62), (0.83, 0.3)],
              rel_gain=[-4.0, -1.0, -1.0, -2.0, -2.0, -3.5])
    # ---- risers, tremolo and roar --------------------------------------------
    r = riser(0.58, sg(), f0=300.0, f1=7500.0, notes=["D5", "A5", "D6"], tonal=0.45,
              peak_pos=0.985, pan=0.0)
    mix.add("fx", r, 10.94, -20.5, label="riser 10.94-11.52")
    add_strings(mix, ["D5"], 10.60, 0.42, -22.0, sg, attack=0.15, release=0.2, voices=4,
                bright=0.5, tremolo=0.7, shape=[(0.0, 0.1), (0.35, 0.8), (0.42, 1.0)])
    add_strings(mix, ["A4"], 10.60, 0.42, -22.5, sg, attack=0.15, release=0.2, voices=4,
                bright=0.48, tremolo=0.7, shape=[(0.0, 0.1), (0.35, 0.8), (0.42, 1.0)])
    # resonant held high string after the hit (power hold) + rush into Act 7
    add_strings(mix, ["D5"], 11.95, 0.40, -18.0, sg, attack=0.12, release=0.08, voices=4,
                bright=0.55, tremolo=0.75, shape=[(0.0, 0.4), (0.25, 0.9), (0.4, 0.5)])
    rush = swept_noise(0.52, sg(), [(0.0, 500.0), (0.75, 4200.0), (1.0, 5200.0)], peak_pos=0.88,
                       band_oct=0.95, pan_from=0.5, pan_to=-0.3, rise_pow=1.5, fall_pow=0.25)
    mix.add("fx", rush, 11.80, -19.5, label="rush 11.8-12.3")
    # the dragon roar: 10.80 -> 11.85, peaking exactly at 11.50
    roar = dragon_roar(dur=1.05, peak_frac=0.70 / 1.05, seed=sg())
    mix.add("roar", roar, 10.80, 1.1, label="dragon roar 10.80-11.85, peak @11.50")
    # extra sub-bass growl reinforcement (keeps the low end overwhelming at 11.5)
    n = int(1.05 * SR)
    t = np.arange(n) / SR
    e = np.where(t <= 0.70, smoothstep(t, 0.0, 0.70) ** 1.8,
                 np.exp(-(t - 0.70) / 0.12))
    e *= 1.0 - smoothstep(t, 1.0, 1.05)
    f0 = np.interp(t, [0.0, 0.4, 0.7, 0.9, 1.05], [45.0, 52.0, 60.0, 52.0, 40.0])
    ph = 2 * np.pi * np.cumsum(f0) / SR
    subg = np.tanh(1.8 * np.sin(ph) * e) / np.tanh(1.8)
    mix.add("roar", subg, 10.80, -5.4)


def act7(mix, sg: SeedGen):
    """12.30–13.80 「贴身穿行」 — velocity: airflow, LF impacts, scale clinks, driving 16ths."""
    step = 0.55 / 6.0           # 16th = 0.09167 s (163 BPM); 6 steps from 12.35 to 12.90
    # ---- fast airflow beds -------------------------------------------------
    air1 = swept_noise(1.58, sg(), [(0.0, 650.0), (0.30, 3900.0), (0.7, 2100.0), (1.0, 900.0)],
                       peak_pos=0.35, band_oct=1.0, pan_from=-0.62, pan_to=0.55, fall_pow=1.1)
    mix.add("wind", air1, 12.29, -17.0, label="airflow bed 12.29-13.87")
    air2 = swept_noise(1.45, sg(), [(0.0, 2500.0), (0.5, 6100.0), (1.0, 2200.0)], peak_pos=0.5,
                       band_oct=0.9, pan_from=0.55, pan_to=-0.45)
    mix.add("wind", air2, 12.34, -21.0)
    rum = swept_noise(1.5, sg(), [(0.0, 100.0), (0.4, 300.0), (1.0, 130.0)], peak_pos=0.4,
                      band_oct=1.2, pan_from=0.0, pan_to=0.0,
                      band_centers=[65.0, 100.0, 160.0, 250.0, 390.0, 600.0])
    mix.add("wind", rum, 12.30, -23.0)
    # doppler pass-bys
    for i, (tt, p0, p1, gg) in enumerate([(12.44, -0.92, 0.9, -22.0), (12.77, 0.9, -0.92, -21.5),
                                          (13.08, -0.9, 0.92, -22.0), (13.36, 0.9, -0.9, -23.0)]):
        pb = swept_noise(0.32, sg(), [(0.0, 700.0), (0.45, 3000.0), (1.0, 620.0)], peak_pos=0.45,
                         band_oct=0.8, pan_from=p0, pan_to=p1, rise_pow=1.0, fall_pow=1.2)
        mix.add("fx", pb, tt, gg)
    # ---- LF impacts at 12.35 and 12.90 -------------------------------------
    for tt, gg_d, gg_s, size in [(12.35, -5.5, -6.0, 1.02), (12.90, -6.5, -7.2, 0.98)]:
        a = dagu_hit(size=size, seed=sg(), bright=0.5, click=0.5, length=2.0, tau=0.5)
        mix.add("drums", a, tt, gg_d, label=f"pass impact @{tt:.2f}")
        mix.add("sub", sub_boom(length=1.9, f_start=102.0, f_end=42.0, decay=0.42, seed=sg(), noise=0.28, drive=1.6), tt, gg_s)
    mix.add("bells", tam_tam(f0=64.0, dur=2.5, seed=sg(), bright=0.45, noise_amt=0.28, bloom=0.08), 12.90, -23.0)
    # ---- driving percussion grid -------------------------------------------
    grid = [12.35 + step * k for k in range(13)]     # ... 13.45
    for k, tt in enumerate(grid):
        acc = (k in (0, 6, 12))
        size = 0.46 if acc else 0.33
        gg = (-11.0 + 0.15 * k) if acc else (-16.0 + 0.18 * k)
        dd = dagu_hit(size=size, seed=sg(), bright=0.62, click=0.6, length=0.95)
        mix.add("drums", dd, tt, gg)
        # medium war drum every 2 steps
        if k % 2 == 0:
            wd = dagu_hit(size=0.62, seed=sg(), bright=0.55, click=0.45, length=1.2)
            mix.add("drums", wd, tt, -12.5 + 0.15 * k)
    # decelerating tail hits (gap widens: 13.57, 13.70)
    for tt, size, gg in [(13.57, 0.56, -12.5), (13.70, 0.68, -11.0)]:
        mix.add("drums", dagu_hit(size=size, seed=sg(), bright=0.55, click=0.45, length=1.3), tt, gg)
    # ---- driving strings -----------------------------------------------------
    pats = [("D3", "A3", "D4", "A3"), ("D3", "A3", "F4", "A3"), ("D3", "A3", "D4", "A3"),
            ("D3", "A3", "G4", "A3")]
    tn, tg = [], []
    for k, tt in enumerate(grid):
        pat = pats[(k // 4) % len(pats)]
        nn = pat[k % 4]
        acc = (k in (0, 6, 12)) or (k % 4 == 0)
        gg = -14.0 + (1.8 if acc else 0.0) + 0.20 * k
        tn.append((tt, nn))
        tg.append(min(gg, -10.5))
    _add_spicc_ostinato(mix, tn, tg, sg, dur=0.24, voices=4, top=5800.0, bright=0.62)
    # bass 8ths with fast harmonic motion
    for k, (root, gg) in enumerate([("D2", -13.5), ("D2", -13.5), ("C2", -13.0), ("C2", -13.0),
                                    ("Bb1", -12.5), ("C2", -12.0), ("D2", -11.5)]):
        tt = 12.35 + 2 * step * k
        a = spicc(root, dur=0.30, voices=4, bright=0.4, seed=sg(), pan=0.15, spread=0.2,
                  top=1800.0, dark_top=550.0, decay=0.12)
        mix.add("strings", a, tt, gg)
    # high strings tremolo, rising through the act
    add_strings(mix, ["A4"], 12.32, 0.75, -21.5, sg, attack=0.06, release=0.08, voices=4,
                bright=0.5, tremolo=0.68, top_cap=6000.0,
                shape=[(0.0, 0.5), (0.5, 0.9), (0.75, 1.0)])
    add_strings(mix, ["A4"], 13.02, 0.80, -20.5, sg, attack=0.05, release=0.06, voices=4,
                bright=0.55, tremolo=0.72, top_cap=6200.0,
                shape=[(0.0, 0.6), (0.45, 0.85), (0.74, 1.0), (0.80, 0.7)])
    add_strings(mix, ["D5"], 12.75, 1.07, -22.0, sg, attack=0.06, release=0.06, voices=4,
                bright=0.55, tremolo=0.72, top_cap=6500.0,
                shape=[(0.0, 0.4), (0.5, 0.85), (1.0, 1.0), (1.07, 0.7)])
    add_strings(mix, ["F5"], 13.22, 0.60, -24.0, sg, attack=0.05, release=0.06, voices=4,
                bright=0.58, tremolo=0.75, top_cap=7000.0,
                shape=[(0.0, 0.3), (0.4, 0.85), (0.55, 1.0), (0.60, 0.7)])
    # brass stabs
    for tt, notes, gg in [(12.35, ["D2", "D3"], -14.5), (12.90, ["Bb1", "Bb2"], -14.0),
                          (13.30, ["C2", "C3"], -14.5), (13.57, ["D2", "D3"], -13.5)]:
        for j, nn in enumerate(notes):
            a = brass_note(nn, 0.22, voices=3, attack=0.015, release=0.06, bright=0.7,
                           shape=[(0.0, 1.0), (0.08, 0.75), (0.16, 0.4), (0.22, 0.0)],
                           curve=[(0.0, 0.75), (0.15, 0.55), (0.22, 0.3)], seed=sg(),
                           pan=0.06, spread=0.15, top=2400.0, dark_top=420.0, lp_cut=4800.0)
            mix.add("brass", a, tt, gg - 2.0 * j)
    # ---- metallic scale clinks sweeping L -> R (12.9 - 13.6) ----------------
    rng = np.random.default_rng(77123)
    ncl = 20
    pitches = [2349.3, 2793.8, 3136.0, 3520.0, 4186.0, 2349.3, 3951.1, 2793.8, 4186.0, 3520.0]
    for i in range(ncl):
        frac = i / (ncl - 1)
        tt = 12.90 + 0.67 * frac + rng.uniform(-0.008, 0.008)
        pan = -0.80 + 1.60 * frac
        f = float(pitches[i % len(pitches)] * (1.0 + rng.uniform(-0.015, 0.015)))
        cl = metal_clink(f, seed=sg(), pan=pan, dur=0.26, bright=0.6, ring=0.55)
        arc = math.sin(math.pi * (0.12 + 0.82 * frac))
        gg = -19.5 + 6.5 * arc + rng.uniform(-1.0, 1.0)
        mix.add("bells", cl, tt, gg, label=None)
        mix.add("fx", cl, tt, gg - 7.5)
    # scale rustle travelling with the clinks
    rustle = swept_noise(0.72, sg(), [(0.0, 4300.0), (0.5, 6200.0), (1.0, 4100.0)], peak_pos=0.35,
                         band_oct=0.7, pan_from=-0.7, pan_to=0.75,
                         band_centers=[1800.0, 3000.0, 5000.0, 7800.0, 10600.0])
    rng2 = np.random.default_rng(9911)
    grain = lp(rng2.standard_normal(rustle.shape[1]), 70.0, 2)
    grain = np.clip(0.55 + 0.45 * grain / max(np.std(grain), 1e-9), 0.0, 1.4)
    mix.add("fx", rustle * grain, 12.88, -25.0, label="scale rustle 12.9-13.6")
    # ---- decelerating whoosh into Act 8 (13.45 -> 13.82) --------------------
    decel = swept_noise(0.40, sg(), [(0.0, 4200.0), (0.5, 2200.0), (1.0, 680.0)], peak_pos=0.82,
                        band_oct=1.0, pan_from=0.42, pan_to=-0.15, rise_pow=1.2, fall_pow=0.45)
    mix.add("fx", decel, 13.42, -17.0, label="decelerating whoosh 13.42-13.82")
    decel2 = swept_noise(0.30, sg(), [(0.0, 500.0), (0.7, 2200.0), (1.0, 2600.0)], peak_pos=0.9,
                         band_oct=1.0, pan_from=-0.3, pan_to=0.25, rise_pow=1.6, fall_pow=0.3)
    mix.add("fx", decel2, 13.50, -24.0)


def act8(mix, sg: SeedGen):
    """13.80–16.90 「游龙成圆」 — grand full-orchestra arrival, erhu/horn melody, thinning to breath."""
    chords = [
        (13.80, 0.56, "Bb", ["Bb1", "Bb2", "F3", "Bb3", "D4", "F4", "Bb4", "D5"], -11.4,
         [(-5.0, -3.0, -1.0, -2.0, -1.0, -2.0, -3.0, -4.0)]),
        (14.30, 0.56, "C", ["C2", "C3", "G3", "C4", "E4", "G4", "C5", "E5"], -10.8,
         [(-3.0, 0.0, -1.0, -1.5, -1.0, -2.0, -3.0, -4.5)]),
        (14.80, 0.56, "D", ["D2", "D3", "A3", "D4", "F#4", "A4", "D5", "F#5"], -10.2,
         [(-3.0, 0.0, -1.0, -1.0, -2.0, -1.5, -2.5, -4.5)]),
        (15.30, 0.56, "F", ["F2", "F3", "C4", "F4", "A4", "C5", "F5"], -11.2,
         [(-3.0, 0.0, -1.0, -1.5, -1.5, -2.5, -4.0)]),
    ]
    for i, (ta, dd, key, notes, gg, rel) in enumerate(chords):
        curve = [(0.0, 0.48), (0.25, 0.62), (dd, 0.78)] if i < 3 else [(0.0, 0.5), (0.45, 0.65), (dd, 0.45)]
        add_strings(mix, notes, ta, dd, gg, sg, attack=0.03, release=0.11, voices=5,
                    bright=0.52 + 0.02 * i, rel_gain=rel[0],
                    shape=[(0.0, 1.0), (0.28, 0.95), (0.46, 0.86), (dd, 0.55)],
                    curve=curve)
        # ringing release tail into the next chord boundary
        add_strings(mix, notes[-4:], ta + 0.30, dd - 0.22, gg - 9.0, sg, attack=0.10,
                    release=0.20, voices=4, bright=0.45, rel_gain=[-3.0, -3.0, -4.0, -5.0],
                    shape=[(0.0, 0.5), (0.16, 0.9), (dd - 0.22, 0.1)])
    # thinning / held-breath pad (15.8 -> 16.75)
    add_strings(mix, ["D2", "A2", "D3", "A3", "D4"], 15.76, 1.02, -20.0, sg, attack=0.18,
                release=0.55, voices=4, bright=0.33, rel_gain=[-2.0, 0.0, -1.0, -2.0, -4.0],
                shape=[(0.0, 0.55), (0.28, 0.85), (0.62, 0.55), (0.88, 0.18), (1.02, 0.0)])
    add_choir(mix, ["D4", "A4", "D5"], 15.74, 0.80, -20.5, sg, vowel="ooh", attack=0.15,
              release=0.5, voices=4, shape=[(0.0, 0.5), (0.25, 0.8), (0.55, 0.45), (0.80, 0.0)])
    # ---- impact at 13.80 + drums --------------------------------------------
    a = dagu_hit(size=1.02, seed=sg(), bright=0.5, click=0.45, length=2.2, tau=0.48)
    mix.add("drums", a, 13.80, -3.6, label="Act 8 downbeat 13.80")
    mix.add("sub", sub_boom(length=2.1, f_start=98.0, f_end=42.0, decay=0.42, seed=sg(), noise=0.25, drive=1.6), 13.80, -6.0)
    mix.add("bells", tam_tam(f0=62.0, dur=3.3, seed=sg(), bright=0.45, bloom=0.14, noise_amt=0.26), 13.80, -14.0)
    mix.add("bells", cymbal_crash(dur=2.4, seed=sg(), decay=0.5, bright=0.55), 13.80, -15.0)
    mix.add("bells", cymbal_crash(dur=2.0, seed=sg(), decay=0.4, bright=0.5), 14.80, -18.0)
    for tt, size, gg in [(14.30, 0.72, -8.5), (14.80, 0.92, -5.0), (15.30, 0.82, -6.5)]:
        mix.add("drums", dagu_hit(size=size, seed=sg(), bright=0.5, click=0.45, length=1.6), tt, gg)
    # sustained 8th-note drums between the big hits
    for tt, size, gg in [(14.53, 0.46, -15.5), (14.66, 0.34, -18.0), (14.99, 0.46, -15.0),
                         (15.12, 0.34, -17.5), (15.45, 0.48, -14.0), (15.55, 0.36, -16.0),
                         (15.64, 0.40, -14.5), (15.72, 0.45, -13.0), (15.79, 0.50, -12.0)]:
        mix.add("drums", dagu_hit(size=size, seed=sg(), bright=0.55, click=0.5, length=1.0), tt, gg)
    # ---- 8th-note string arpeggio underneath the melody ----------------------
    pats8 = {
        "Bb": ["Bb2", "F3", "Bb3", "F3"], "C": ["C3", "G3", "C4", "G3"],
        "D": ["D3", "A3", "D4", "A3"], "F": ["F3", "C4", "F4", "C4"],
    }
    def chord_at(t):
        if t < 14.30:
            return "Bb"
        if t < 14.80:
            return "C"
        if t < 15.30:
            return "D"
        return "F"
    tn, tg = [], []
    for k in range(8):
        tt = 13.80 + 0.25 * k         # 13.80 ... 15.55
        if tt >= 15.72:
            break
        key = chord_at(tt)
        nn = pats8[key][k % 4]
        acc = (k % 2 == 0)
        gg = -15.0 + (1.5 if acc else 0.0) + 0.12 * k
        tn.append((tt, nn))
        tg.append(gg)
    _add_spicc_ostinato(mix, tn, tg, sg, dur=0.26, voices=4, top=5800.0, bright=0.6)
    # ---- horns: chord pads, low brass, melody --------------------------------
    horn_chords = [
        (13.80, 0.56, ["F3", "Bb3", "D4"], -13.0), (14.30, 0.56, ["G3", "C4", "E4"], -12.5),
        (14.80, 0.56, ["A3", "D4", "F#4"], -12.0), (15.30, 0.56, ["A3", "C4", "F4"], -13.0),
    ]
    for ta, dd, notes, gg in horn_chords:
        add_brass(mix, notes, ta, dd, gg, sg, attack=0.035, release=0.10, bright=0.58,
                  top=3700.0, dark_top=480.0, voices=3, lp_cut=5200.0, spread=0.3,
                  shape=[(0.0, 0.85), (0.2, 1.0), (0.42, 0.85), (dd, 0.5)],
                  curve=[(0.0, 0.45), (dd, 0.7)])
    for ta, dd, notes, gg in [
        (13.80, 0.56, ["Bb1", "Bb2"], -12.0), (14.30, 0.56, ["C2", "C3"], -11.5),
        (14.80, 0.56, ["D2", "D3"], -11.0), (15.30, 0.58, ["F2", "F3"], -12.0)]:
        for j, nn in enumerate(notes):
            a = brass_note(nn, dd, voices=3, attack=0.03, release=0.11, bright=0.58,
                           shape=[(0.0, 0.95), (0.2, 1.0), (0.45, 0.85), (dd, 0.5)],
                           curve=[(0.0, 0.38), (dd * 0.6, 0.68), (dd, 0.85)], seed=sg(),
                           pan=0.05, spread=0.15, top=2200.0, dark_top=380.0, lp_cut=4800.0)
            mix.add("brass", a, ta, gg - 2.5 * j)
    # erhu melody (with horns an octave below and strings doubling softly)
    melody = [
        (0.02, "D4", 0.34, None, 0.018, [(0.0, 0.0), (0.06, 0.86), (0.20, 1.0), (0.34, 0.82)]),
        (0.32, "F4", 0.22, "D4", 0.016, [(0.0, 0.0), (0.05, 0.85), (0.12, 1.0), (0.22, 0.80)]),
        (0.52, "G4", 0.24, "F4", 0.016, [(0.0, 0.0), (0.05, 0.88), (0.14, 1.0), (0.24, 0.80)]),
        (0.74, "A4", 0.28, "G4", 0.018, [(0.0, 0.0), (0.06, 0.9), (0.16, 1.0), (0.28, 0.82)]),
        (1.00, "D5", 0.30, "A4", 0.024, [(0.0, 0.0), (0.07, 0.92), (0.16, 1.0), (0.30, 0.84)]),
        (1.28, "B4", 0.22, "D5", 0.020, [(0.0, 0.0), (0.05, 0.9), (0.12, 1.0), (0.22, 0.82)]),
        (1.48, "A4", 0.24, "B4", 0.020, [(0.0, 0.0), (0.05, 0.9), (0.13, 1.0), (0.24, 0.82)]),
        (1.68, "C5", 0.22, "A4", 0.020, [(0.0, 0.0), (0.05, 0.9), (0.12, 1.0), (0.22, 0.82)]),
        (1.88, "D5", 0.58, "C5", 0.024, [(0.0, 0.0), (0.07, 0.92), (0.18, 1.0), (0.32, 0.82),
                                         (0.46, 0.45), (0.58, 0.12)]),
    ]
    T8 = 13.80
    erhu_buf = []
    horn_buf = []
    for i, (toff, nn, dd, prev, vd, shape) in enumerate(melody):
        a = erhu_note(nn, dd, prev=prev, glide=0.065, vib_depth=vd, vib_rate=5.9, vib_delay=0.10,
                      attack=0.05, release=0.10 if i < len(melody) - 1 else 0.2, shape=shape,
                      seed=sg(), pan=-0.10, brightness=0.76)
        erhu_buf.append((toff, a, 0.0))
        hb = brass_note(m(nn) - 12.0, dd + 0.04, voices=3, attack=0.045, release=0.09, bright=0.58,
                        shape=shape, curve=[(0.0, 0.45), (dd * 0.6, 0.65), (dd, 0.75)],
                        seed=sg(), pan=0.12, spread=0.2, top=3900.0, dark_top=480.0, lp_cut=5000.0)
        horn_buf.append((toff, hb, 0.0))
        sb = ensemble_note(nn, dd + 0.02, voices=4, detune=6.0, bright=0.52, attack=0.05,
                           release=0.09 if i < len(melody) - 1 else 0.2, shape=shape, pan=-0.28,
                           spread=0.32, vib_cents=5.0, seed=sg(), top=6500.0)
        mix.add("strings", sb, T8 + toff, -17.0)
    eb = stack_events(2.56, erhu_buf)
    mix.add("erhu", eb, T8, -1.3, label="erhu melody 13.82-16.36")
    add_echo(mix, "echo", eb, T8, -1.3, delays=(0.33, 0.66), gains=(-14.0, -21.0),
             pans=(0.35, -0.25), lp_fc=(3200.0, 2200.0), width=-0.2)
    hbuf = stack_events(2.52, horn_buf)
    mix.add("brass", hbuf, T8, -10.0, label="horns melody 13.82-16.34")
    # ---- choir --------------------------------------------------------------
    choir_chords = [
        (13.80, 0.56, ["F4", "Bb4", "D5"], -12.5), (14.30, 0.56, ["G4", "C5", "E5"], -12.0),
        (14.80, 0.56, ["A4", "D5", "F#5"], -11.5), (15.30, 0.58, ["A4", "C5", "F5"], -12.0),
    ]
    for ta, dd, notes, gg in choir_chords:
        add_choir(mix, notes, ta, dd, gg, sg, vowel="aah", attack=0.05, release=0.12, voices=5,
                  shape=[(0.0, 0.8), (0.2, 1.0), (0.42, 0.86), (dd, 0.45)],
                  rel_gain=[-2.0, -2.5, -4.0])
    # ---- thinning & ink dust (15.9 - 16.9) ------------------------------------
    breath = swept_noise(0.75, sg(), [(0.0, 900.0), (0.5, 2400.0), (1.0, 700.0)], peak_pos=0.5,
                         band_oct=0.9, pan_from=-0.3, pan_to=0.3, rise_pow=1.0, fall_pow=1.6)
    mix.add("wind", breath, 15.85, -24.0, label="held breath 15.85-16.6")
    # falling ink-dust: descending guqin harmonics (D6 C6 A5 G5 F5 D5 C5) + high sparkles
    dust = [(16.12, "D6", 0.36, -21.0), (16.23, "C6", -0.20, -22.5), (16.34, "A5", 0.28, -22.0),
            (16.44, "G5", -0.32, -23.5), (16.53, "F5", 0.16, -23.0), (16.61, "D5", -0.14, -24.0),
            (16.68, "C5", 0.26, -25.5), (16.74, "A4", -0.24, -27.0)]
    for tt, nn, pn, gg in dust:
        h = guqin_harmonic(nn, dur=1.1, bright=0.5, tau=0.45, seed=sg(), release=0.1)
        mix.add("guqin", h, tt, gg, pan=pn)
    sp = sparkles(0.62, sg(), count=16, f_lo=2600.0, f_hi=9000.0, tau=(0.02, 0.07),
                  gain=(0.1, 0.45), pan=(-0.6, 0.6))
    mix.add("bells", sp, 16.16, -25.0)
    wh = brush_stroke(dur=0.30, seed=sg(), f_start=3100.0, f_peak=2400.0, f_end=1400.0, peak_pos=0.3,
                      pan_from=-0.16, pan_to=0.14, grain=0.85, crackle=0.45, ink_body=0.45)
    mix.add("brush", wh, 16.52, -15.5, label="paper-brush whisper 16.52-16.82")


def act9(mix, sg: SeedGen):
    """16.90–20.00 「墨龙落印」 — brush strokes, seal stamp, final guqin and long tail."""
    # three brush strokes for 墨、龙
    strokes = [
        (17.04, 0.38, dict(f_start=4200.0, f_peak=2800.0, f_end=1500.0, peak_pos=0.28,
                           pan_from=0.18, pan_to=-0.05, grain=1.0, crackle=0.58, ink_body=0.55), 1.0),
        (17.62, 0.33, dict(f_start=2600.0, f_peak=3500.0, f_end=1900.0, peak_pos=0.42,
                           pan_from=-0.07, pan_to=0.16, grain=0.92, crackle=0.50, ink_body=0.5), -0.5),
        (18.00, 0.37, dict(f_start=4400.0, f_peak=2900.0, f_end=1300.0, peak_pos=0.30,
                           pan_from=0.14, pan_to=-0.12, grain=1.08, crackle=0.62, ink_body=0.6), 1.5),
    ]
    for tt, dd, kw, gg in strokes:
        b = brush_stroke(dur=dd, seed=sg(), **kw)
        mix.add("brush", b, tt, gg, label=f"brush stroke @{tt:.2f}")
    # seal stamp thud at 18.45
    seal = seal_stamp(seed=sg())
    mix.add("drums", seal, 18.45, -1.5, label="seal stamp @18.45")
    mix.add("room_extra", seal, 18.45, -11.5)
    mix.add("hall_extra", seal, 18.45, -16.5)
    mix.add("sub", sub_boom(length=1.1, f_start=88.0, f_end=44.0, decay=0.20, seed=sg(), noise=0.12), 18.45, -13.5)
    # final resonant guqin note: D3 open string + soft D2 + emerging harmonics
    g = guqin_pluck("D3", dur=2.6, bright=0.48, tau=2.6, seed=sg(), slide=-0.32, slide_time=0.07,
                    vib=0.11, body=1.0, release=0.25)
    mix.add("guqin", g, 18.55, -7.5, label="final guqin D3 @18.55")
    g2 = guqin_pluck("D2", dur=2.5, bright=0.34, tau=2.4, seed=sg(), release=0.22)
    mix.add("guqin", g2, 18.56, -15.5)
    h1 = guqin_harmonic("A4", dur=2.0, bright=0.45, tau=1.8, seed=sg(), release=0.2)
    mix.add("guqin", h1, 18.67, -20.5, pan=0.10)
    h2 = guqin_harmonic("D5", dur=1.9, bright=0.5, tau=1.65, seed=sg(), release=0.2)
    mix.add("guqin", h2, 18.81, -22.5, pan=-0.12)
    mix.add("hall_extra", h1, 18.67, -23.0)
    mix.add("hall_extra", h2, 18.81, -24.0)
    h3 = guqin_harmonic("D6", dur=1.3, bright=0.45, tau=0.9, seed=sg(), release=0.2)
    mix.add("guqin", h3, 19.06, -28.5, pan=0.16)
    mix.add("hall_extra", h3, 19.06, -27.5)
    # soft airy pad supporting the final resonance
    add_strings(mix, ["D2", "A2", "D3"], 18.55, 1.55, -26.0, sg, attack=0.35, release=0.55,
                voices=4, bright=0.27, shape=[(0.0, 0.0), (0.35, 0.65), (0.85, 0.8), (1.55, 0.0)],
                rel_gain=[0.0, -1.0, -2.0])
    # final 'page' air and tiny sparkles
    sp = sparkles(1.05, sg(), count=8, f_lo=2600.0, f_hi=7000.0, tau=(0.04, 0.12),
                  gain=(0.05, 0.18), pan=(-0.4, 0.4))
    mix.add("bells", sp, 18.60, -29.0)


def add_air_bed(mix, sg: SeedGen):
    """Continuous low-level air/room tone gluing the whole 20 s (kept very quiet)."""
    wd = wind_layer(DURATION, sg(), lo=110.0, hi=3200.0, gust_rate=0.45, depth=0.35)
    env = interp_env(wd.shape[1], [
        (0.0, 0.0), (0.08, 0.35), (1.15, 0.4), (1.8, 0.55), (3.0, 0.5), (4.8, 0.45),
        (5.6, 0.6), (7.65, 0.7), (7.75, 0.95), (9.15, 1.0), (9.3, 0.7), (11.45, 0.8),
        (12.3, 0.7), (12.4, 0.9), (13.75, 0.85), (13.85, 0.65), (15.6, 0.55), (16.4, 0.4),
        (16.9, 0.34), (17.8, 0.32), (18.5, 0.3), (19.6, 0.28), (20.0, 0.0)])
    mix.add("dry", wd * env, 0.0, -53.0, label="air bed")


# Section automation trims (dB) applied to every event of an act in `compose`.
# These are set from measured segment loudness so the cue dynamics follow the
# picture: near-silent opening, build, retraction, overwhelming 11.50 peak,
# high-speed dash, grand opening, and a calm poetic ending.
ACT_TRIM = {
    "Act 1": 1.16, "Act 2": 2.31, "Act 3": 1.29, "Act 4": 2.18, "Act 5": 0.30,
    "Act 6": 2.12, "Act 7": 0.85, "Act 8": 0.64, "Act 9": -1.02,
}


def compose(verbose=True):
    """Build the complete mix.  Returns a Mix instance with all buses rendered."""
    tk = time.time()
    mix = Mix()
    sg = SeedGen(100)
    add_air_bed(mix, sg)
    for name, fn in [("Act 1", act1), ("Act 2", act2), ("Act 3", act3), ("Act 4", act4),
                     ("Act 5", act5), ("Act 6", act6), ("Act 7", act7), ("Act 8", act8),
                     ("Act 9", act9)]:
        t0 = time.time()
        mix.act_gain = db(ACT_TRIM.get(name, 0.0))
        fn(mix, sg)
        mix.act_gain = 1.0
        if verbose:
            print(f"    {name} arranged ({time.time() - t0:5.1f} s)")
    if verbose:
        print(f"  arrangement complete in {time.time() - tk:.1f} s; buses: {len(mix.buses)}")
    return mix


# ==========================================================================
# MASTERING
# ==========================================================================
def k_weight(x, sr=SR):
    """ITU-R BS.1770 K-weighting (48 kHz coefficients)."""
    b1 = np.array([1.53512485958697, -2.69169618940638, 1.19839281085285])
    a1 = np.array([1.0, -1.69065929318241, 0.73248077421585])
    b2 = np.array([1.0, -2.0, 1.0])
    a2 = np.array([1.0, -1.99004745483398, 0.99007225036621])
    y = signal.lfilter(b1, a1, x, axis=-1)
    y = signal.lfilter(b2, a2, y, axis=-1)
    return y


def _block_energies(y, sr=SR, block=0.4, hop=0.1):
    """Summed channel mean-square energies for overlapping blocks."""
    bs = int(round(block * sr))
    hp_ = int(round(hop * sr))
    n = y.shape[-1]
    if n < bs:
        return np.array([float(np.sum(np.mean(y * y, axis=-1)))])
    num = (n - bs) // hp_ + 1
    e = np.zeros(num)
    for ch in range(y.shape[0]):
        cs = np.concatenate([[0.0], np.cumsum(y[ch] * y[ch])])
        starts = np.arange(num) * hp_
        e += (cs[starts + bs] - cs[starts]) / bs
    return np.maximum(e, 1e-20)


def lufs_gated(x, sr=SR, block=0.4, hop=0.1):
    """Integrated loudness (BS.1770-4 gating): absolute -70 LUFS and relative -10 LU."""
    y = k_weight(x, sr)
    e = _block_energies(y, sr, block, hop)
    l = -0.691 + 10.0 * np.log10(e)
    keep = l > -70.0
    if not np.any(keep):
        return -120.0
    rel = -0.691 + 10.0 * np.log10(np.mean(e[keep])) - 10.0
    keep2 = keep & (l > rel)
    if not np.any(keep2):
        keep2 = keep
    return float(-0.691 + 10.0 * np.log10(np.mean(e[keep2])))


def momentary_loudness_curve(x, sr=SR, block=0.4, hop=0.05):
    """K-weighted momentary loudness curve (LUFS) and block centre times."""
    y = k_weight(x, sr)
    bs = int(round(block * sr))
    hp_ = int(round(hop * sr))
    n = y.shape[-1]
    num = max(1, (n - bs) // hp_ + 1)
    e = np.zeros(num)
    for ch in range(y.shape[0]):
        cs = np.concatenate([[0.0], np.cumsum(y[ch] * y[ch])])
        starts = np.arange(num) * hp_
        ends = np.minimum(starts + bs, n)
        e += (cs[ends] - cs[starts]) / bs
    l = -0.691 + 10.0 * np.log10(np.maximum(e, 1e-20))
    times = (np.arange(num) * hp_ + bs / 2.0) / sr
    return times, l


def short_term_curve(x, sr=SR, block=3.0, hop=0.1):
    y = k_weight(x, sr)
    n = y.shape[-1]
    bs = int(round(block * sr))
    if n < bs:
        return np.array([n / sr / 2]), np.array([lufs_gated(x, sr)])
    hp_ = int(round(hop * sr))
    num = (n - bs) // hp_ + 1
    e = np.zeros(num)
    for ch in range(y.shape[0]):
        cs = np.concatenate([[0.0], np.cumsum(y[ch] * y[ch])])
        starts = np.arange(num) * hp_
        e += (cs[starts + bs] - cs[starts]) / bs
    l = -0.691 + 10.0 * np.log10(np.maximum(e, 1e-20))
    times = (np.arange(num) * hp_ + bs / 2.0) / sr
    return times, l


def lookahead_limiter(x, ceiling_db, sr=SR, lookahead_ms=5.0):
    """Transparent-ish safety limiter: look-ahead peak detection + Hann-smoothed
    gain, applied only to samples whose peaks exceed the ceiling."""
    ceiling = db(ceiling_db)
    x = np.asarray(x, dtype=float)
    track = np.max(np.abs(x), axis=0)
    if float(np.max(track)) <= ceiling:
        return x, 0.0
    L = int(lookahead_ms * 1e-3 * sr)
    from scipy.ndimage import maximum_filter1d
    env = maximum_filter1d(track, size=2 * L + 1, mode="constant", cval=0.0)
    gain = np.minimum(1.0, ceiling / np.maximum(env, 1e-12))
    win = np.hanning(2 * L + 1)
    win /= win.sum()
    gpad = np.pad(gain, (L, L), mode="edge")
    gs = np.convolve(gpad, win, mode="valid")
    # make sure smoothed gain never exceeds the instantaneous requirement
    gs = np.minimum(gs, ceiling / np.maximum(track, 1e-12))
    out = x * gs
    # hard safety scale (should be tiny)
    mx = float(np.max(np.abs(out)))
    if mx > ceiling:
        out *= ceiling / mx
    gr = float(-20.0 * np.log10(max(float(np.min(gs)), 1e-9)))
    return out, gr


def mix_and_master(mix, target_lufs=-16.0, ceiling_db=-1.3, verbose=True):
    """Mixdown -> mono low end -> fades -> loudness normalise -> safety limiter."""
    full = mix.mixdown(verbose=verbose)
    raw = full[:, :N].copy()
    # keep the low end centred: remove side-channel content below ~115 Hz
    mid = 0.5 * (raw[0] + raw[1])
    side = 0.5 * (raw[0] - raw[1])
    side = hp(side, 115.0, 2)
    out = np.stack([mid + side, mid - side])
    out = hp(out, 24.0, 2)
    # clip-safe fades: 4 ms in, 220 ms out (last samples reach zero exactly)
    out *= cosine_window(N, int(0.004 * SR), int(0.22 * SR))
    l0 = lufs_gated(out)
    out *= db(target_lufs - l0)
    pk0 = peak_db(out)
    # locate where the safety limiter will actually have to work
    track0 = np.max(np.abs(out), axis=0)
    over = np.where(track0 > db(ceiling_db))[0]
    if len(over):
        ev_idx = [int(over[0])]
        for i in over[1:]:
            if int(i) - ev_idx[-1] > int(0.02 * SR):
                ev_idx.append(int(i))
        over_info = {"samples": int(len(over)), "ms": float(1000.0 * len(over) / SR), "events": len(ev_idx),
                     "first_s": float(over[0] / SR), "last_s": float(over[-1] / SR)}
    else:
        over_info = {"samples": 0, "ms": 0.0, "events": 0, "first_s": None, "last_s": None}
    lim_gr = 0.0
    if pk0 > ceiling_db:
        out, gr = lookahead_limiter(out, ceiling_db)
        lim_gr = max(lim_gr, gr)
    # second pass: re-trim loudness after limiting (limiter hardly moves it)
    l1 = lufs_gated(out)
    if abs(l1 - target_lufs) > 0.02:
        out *= db(target_lufs - l1)
        if peak_db(out) > ceiling_db:
            out, gr = lookahead_limiter(out, ceiling_db)
            lim_gr = max(lim_gr, gr)
    pk = peak_db(out)
    # safety: never allow clipping (normalise down if something unexpected happened)
    if pk > ceiling_db:
        out *= db(ceiling_db - pk)
        pk = peak_db(out)
    diag = {"raw_lufs": float(l0), "pre_limit_peak_db": float(pk0), "limiter_gr_db": float(lim_gr),
            "final_lufs": float(lufs_gated(out)), "final_peak_db": float(pk),
            "pre_master_gain_db": float(target_lufs - l0), "limiter_work": over_info}
    if verbose:
        print(f"    raw integrated LUFS {l0:6.2f} | trim {target_lufs - l0:+.2f} dB | "
              f"pre-limit peak {pk0:6.2f} dBFS | limiter GR {lim_gr:4.2f} dB -> "
              f"final {diag['final_lufs']:.2f} LUFS, peak {pk:.2f} dBFS")
    return out, diag


def write_wav24(path, x):
    """Write stereo 24-bit PCM WAV with stdlib wave (x: 2 x N in [-1, 1])."""
    x = np.asarray(x, dtype=np.float64)
    if x.shape[0] != 2:
        raise ValueError("expected 2 x N stereo array")
    n = x.shape[1]
    ints = np.round(np.clip(x, -1.0, 1.0) * 8388607.0).astype(np.int32).T  # N x 2
    b = ints.reshape(-1).astype("<i4").view(np.uint8).reshape(-1, 4)[:, :3].copy()
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(3)
        w.setframerate(SR)
        w.writeframes(b.tobytes())
    return path


def read_wav(path):
    """Read 16/24-bit PCM WAV into (x: 2 x N float64, sr)."""
    with wave.open(str(path), "rb") as w:
        nch, width, sr, nf = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        raw = np.frombuffer(w.readframes(nf), dtype=np.uint8)
    if width == 2:
        data = raw.view("<i2").astype(np.float64) / 32768.0
    elif width == 3:
        b = raw.reshape(-1, 3).astype(np.int32)
        v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        v = np.where(v >= 0x800000, v - 0x1000000, v)
        data = v.astype(np.float64) / 8388608.0
    else:
        raise ValueError(f"unsupported sample width {width}")
    return data.reshape(-1, nch).T, sr


# ==========================================================================
# ANALYSIS / VERIFICATION
# ==========================================================================
OCTAVE_BANDS = [(20, 40), (40, 80), (80, 160), (160, 315), (315, 630),
                (630, 1250), (1250, 2500), (2500, 5000), (5000, 10000), (10000, 20000)]


def momentary_at(x, t, sr=SR, block=0.4):
    """K-weighted momentary loudness (LUFS) of the block centred at time t."""
    y = k_weight(x, sr)
    a = max(0, int(round((t - block / 2) * sr)))
    b = min(y.shape[1], int(round((t + block / 2) * sr)))
    if b <= a:
        return -120.0
    e = float(np.sum(np.mean(y[:, a:b] ** 2, axis=1)))
    return -0.691 + 10.0 * math.log10(max(e, 1e-20))


def loudness_range(x, sr=SR, block=3.0, hop=0.1):
    """EBU Tech 3342 style loudness range (3 s short-term blocks, gated)."""
    y = k_weight(x, sr)
    n = y.shape[-1]
    bs = int(block * sr)
    if n < bs:
        return 0.0
    hp_ = int(hop * sr)
    num = (n - bs) // hp_ + 1
    e = np.zeros(num)
    for ch in range(y.shape[0]):
        cs = np.concatenate([[0.0], np.cumsum(y[ch] * y[ch])])
        starts = np.arange(num) * hp_
        e += (cs[starts + bs] - cs[starts]) / bs
    l = -0.691 + 10.0 * np.log10(np.maximum(e, 1e-20))
    keep = l > -70.0
    if not np.any(keep):
        return 0.0
    rel = -0.691 + 10.0 * np.log10(np.mean(e[keep])) - 20.0
    vals = l[keep & (l > rel)]
    if len(vals) < 2:
        return 0.0
    return float(np.percentile(vals, 95) - np.percentile(vals, 10))


def band_rms_db(x, ta, tb, lo=None, hi=None, sr=SR, order=4):
    seg = x[:, int(round(ta * sr)):int(round(tb * sr))]
    if seg.shape[1] == 0:
        return -120.0
    if lo is not None and hi is not None:
        sos = signal.butter(order, [lo, hi], "bandpass", fs=sr, output="sos")
        y = signal.sosfilt(sos, seg, axis=1)
    elif lo is not None:
        sos = signal.butter(order, lo, "lowpass", fs=sr, output="sos")
        y = signal.sosfilt(sos, seg, axis=1)
    else:
        sos = signal.butter(order, hi, "highpass", fs=sr, output="sos")
        y = signal.sosfilt(sos, seg, axis=1)
    return rms_db(y)


def band_energy_profile(seg, sr=SR, bands=None):
    """Relative energy per octave-ish band (dB re total 20 Hz-20 kHz)."""
    bands = bands or OCTAVE_BANDS
    seg = seg - seg.mean(axis=1, keepdims=True)
    n = seg.shape[1]
    win = np.hanning(n)
    X = np.fft.rfft(seg * win, axis=1)
    P = np.mean(np.abs(X) ** 2, axis=0)
    f = np.fft.rfftfreq(n, 1.0 / sr)
    tot = max(float(P[f >= 20].sum()), 1e-30)
    return [float(10.0 * np.log10(max(float(P[(f >= lo) & (f < hi)].sum()) / tot, 1e-12))) for lo, hi in bands]


def analyze_audio(x, sr=SR, wav_path=None):
    """Compute all numbers used in analysis.md and the verification figure."""
    n = x.shape[1]
    res: dict = {}
    g: dict = {}
    g["duration_s"] = n / sr
    g["samples"] = n
    g["sample_rate"] = sr
    g["channels"] = int(x.shape[0])
    g["sample_peak_db"] = float(peak_db(x))
    g["rms_db"] = float(rms_db(x))
    g["crest_db"] = float(g["sample_peak_db"] - g["rms_db"])
    g["integrated_lufs"] = float(lufs_gated(x, sr))
    g["lra_lu"] = float(loudness_range(x, sr))
    g["true_peak_4x_db"] = float(peak_db(signal.resample_poly(x, 4, 1, axis=1)))
    tm, lm = momentary_loudness_curve(x, sr)
    g["momentary_max_lufs"] = float(lm.max())
    g["momentary_max_time_s"] = float(tm[int(np.argmax(lm))])
    ts, ls = short_term_curve(x, sr)
    g["short_term_max_lufs"] = float(ls.max())
    g["short_term_max_time_s"] = float(ts[int(np.argmax(ls))])
    g["momentary_at_11_50"] = float(momentary_at(x, 11.50, sr))
    g["momentary_min_lufs"] = float(lm.min())
    g["dc_offset_l_r"] = [float(x[0].mean()), float(x[1].mean())]
    g["lr_correlation"] = float(np.corrcoef(x[0], x[1])[0, 1])
    mid = 0.5 * (x[0] + x[1])
    side = 0.5 * (x[0] - x[1])
    g["side_minus_mid_db"] = float(rms_db(side) - rms_db(mid))
    sos = signal.butter(4, 120.0, "lowpass", fs=sr, output="sos")
    low = signal.sosfilt(sos, x, axis=1)
    g["low_lt120_lr_correlation"] = float(np.corrcoef(low[0], low[1])[0, 1])
    g["first_samples_abs_max"] = float(np.max(np.abs(x[:, :48])))
    g["last_samples_abs_max"] = float(np.max(np.abs(x[:, -48:])))
    g["first_sample"] = [float(v) for v in x[:, 0]]
    g["last_sample"] = [float(v) for v in x[:, -1]]
    g["tail_rms_last_200ms_db"] = float(rms_db(x[:, -int(0.2 * sr):]))
    g["tail_rms_last_50ms_db"] = float(rms_db(x[:, -int(0.05 * sr):]))
    idx_pk = np.unravel_index(np.argmax(np.abs(x)), x.shape)
    g["sample_peak_time_s"] = float(idx_pk[1] / sr)
    g["clipped_samples_ge_0_999fs"] = int(np.sum(np.abs(x) >= 0.999))
    # 50 ms RMS curve
    w50 = int(0.05 * sr)
    e50 = np.sqrt(np.mean(x[:, : (n // w50) * w50].reshape(2, -1, w50) ** 2, axis=(0, 2)))
    t50 = (np.arange(len(e50)) + 0.5) * 0.05
    g["loudest_50ms_rms_db"] = float(lin2db(e50.max()))
    g["loudest_50ms_time_s"] = float(t50[int(np.argmax(e50))])
    g["loudest_50ms_window"] = [float(t50[int(np.argmax(e50))] - 0.025), float(t50[int(np.argmax(e50))] + 0.025)]
    g["loudest_50ms_curve_t"] = t50
    g["loudest_50ms_curve_db"] = lin2db(e50)
    if wav_path is not None:
        g["wav_sha256"] = hashlib.sha256(Path(wav_path).read_bytes()).hexdigest()
        g["wav_size_bytes"] = Path(wav_path).stat().st_size
    res["global"] = g
    # ---- per-segment -------------------------------------------------------
    segs = []
    for name, cn, ta, tb in SEGMENTS:
        seg = x[:, int(round(ta * sr)):int(round(tb * sr))]
        tseg, lseg = momentary_loudness_curve(x[:, :int(round(tb * sr))], sr)
        m = (tseg >= ta) & (tseg <= tb)
        d = {
            "name": name, "cn": cn, "start": ta, "end": tb,
            "peak_db": float(peak_db(seg)), "rms_db": float(rms_db(seg)),
            "lufs": float(lufs_gated(seg, sr)),
            "momentary_max": float(np.max(lm[(tm >= ta) & (tm <= tb)])),
            "momentary_at_center": float(momentary_at(x, (ta + tb) / 2.0, sr)),
            "crest_db": float(peak_db(seg) - rms_db(seg)),
            "bands": band_energy_profile(seg, sr),
        }
        segs.append(d)
    res["segments"] = segs
    # ---- cue / event verification -------------------------------------------
    ev = {}
    # ink drop (250-2500 Hz 4 ms RMS envelope peak around 0.85 s)
    mono = x.mean(axis=0)
    sos = signal.butter(4, [250.0, 2500.0], "bandpass", fs=sr, output="sos")
    ink = signal.sosfilt(sos, mono[int(0.78 * sr):int(1.08 * sr)])
    k = int(0.004 * sr)
    e = np.convolve(ink * ink, np.ones(k) / k, mode="same")
    ev["ink_drop_peak_time_s"] = float(0.78 + np.argmax(e) / sr)
    ev["ink_drop_peak_db"] = float(peak_db(x[:, int(0.78 * sr):int(1.08 * sr)]))
    # high guqin harmonic around 0.35 s: D5 (587 Hz) region rise (520-720 Hz)
    soh = signal.butter(4, [520.0, 720.0], "bandpass", fs=sr, output="sos")
    yh = signal.sosfilt(soh, mono[int(0.20 * sr):int(0.80 * sr)])
    ev["harmonic_rms_before_db"] = float(rms_db(yh[: int(0.13 * sr)]))
    ev["harmonic_rms_after_db"] = float(rms_db(yh[int(0.16 * sr):int(0.30 * sr)]))
    kh = int(0.01 * sr)
    eh = np.sqrt(np.convolve(yh * yh, np.ones(kh) / kh, mode="same"))
    ev["harmonic_envelope_peak_s"] = float(0.20 + np.argmax(eh) / sr)
    # impact tests: low-band rise at the hit relative to 130 ms before it
    imp = []
    for t_hit, label, pre in [(5.25, "dagu #1", 0.15), (6.40, "dagu #2", 0.15), (11.50, "CLIMAX", 0.12),
                              (12.35, "Act 7 impact 1", 0.12), (12.90, "Act 7 impact 2", 0.12),
                              (13.80, "Act 8 downbeat", 0.12), (18.45, "seal stamp", 0.07)]:
        after = band_rms_db(x, t_hit + 0.008, t_hit + 0.10, 60.0, 250.0, sr)
        before = band_rms_db(x, t_hit - pre, t_hit - 0.025, 60.0, 250.0, sr)
        bright_after = band_rms_db(x, t_hit + 0.004, t_hit + 0.06, 1000.0, 8000.0, sr)
        imp.append({"time": t_hit, "label": label, "low_after_db": after, "low_before_db": before,
                    "rise_db": after - before, "high_after_db": bright_after})
    ev["impacts"] = imp
    # climax check: 400 ms windows at candidate loud moments
    ev["momentary_candidates"] = {f"{t:.2f}": float(momentary_at(x, t, sr))
                                  for t in [5.25, 6.40, 8.90, 10.00, 11.00, 11.30, 11.50, 11.70, 12.00, 12.60, 13.00, 13.85, 14.60, 15.40, 17.20, 18.60, 19.20]}
    # brush strokes: 10 ms RMS peaks between 16.9 and 18.45
    br = x[:, int(16.9 * sr):int(18.45 * sr)].mean(axis=0)
    sos = signal.butter(4, [250.0, 6000.0], "bandpass", fs=sr, output="sos")
    brf = signal.sosfilt(sos, br)
    k = int(0.02 * sr)
    be = np.sqrt(np.convolve(brf * brf, np.ones(k) / k, mode="same"))
    pk_idx, _ = signal.find_peaks(be, height=be.max() * 0.25, distance=int(0.15 * sr))
    ev["brush_peaks_s"] = [float(16.9 + i / sr) for i in pk_idx]
    ev["brush_peak_db"] = float(peak_db(x[:, int(17.0 * sr):int(18.42 * sr)]))
    # ink dust: high-band (2.5-9 kHz) pings between 16.1 and 16.85 s
    hb = signal.sosfilt(signal.butter(4, [2500.0, 9000.0], "bandpass", fs=sr, output="sos"),
                        mono[int(16.05 * sr):int(16.9 * sr)])
    k2 = int(0.01 * sr)
    he = np.sqrt(np.convolve(hb * hb, np.ones(k2) / k2, mode="same"))
    dust_pk, _ = signal.find_peaks(he, height=float(he.max()) * 0.3, distance=int(0.05 * sr))
    ev["ink_dust_peaks_s"] = [float(16.05 + i / sr) for i in dust_pk]
    ev["ink_dust_high_band_peak_time_s"] = float(16.05 + np.argmax(he) / sr)
    # end transition: RMS in the last 0.5 s before/after the seal + guqin note
    ev["guqin_final_peak_time_s"] = float(18.55 + 0.0)
    ev["final_guqin_peak_db"] = float(peak_db(x[:, int(18.55 * sr):int(20.0 * sr)]))
    # silence pockets
    ev["rms_0_0p1_db"] = float(rms_db(x[:, : int(0.1 * sr)]))
    ev["rms_17_45_17_6_db"] = float(rms_db(x[:, int(17.45 * sr):int(17.6 * sr)]))
    ev["rms_16_6_16_9_db"] = float(rms_db(x[:, int(16.6 * sr):int(16.9 * sr)]))
    res["events"] = ev
    # ---- pass/fail checks ---------------------------------------------------
    checks = []
    checks.append(("Exact duration 20.000 s", f"{g['duration_s']:.6f} s", abs(g["duration_s"] - 20.0) < 1e-9))
    checks.append(("48 kHz / stereo PCM", f"{g['sample_rate']} Hz, {g['channels']} ch", g["sample_rate"] == 48000 and g["channels"] == 2))
    checks.append(("Integrated loudness around -16 LUFS", f"{g['integrated_lufs']:.2f} LUFS", -16.6 <= g["integrated_lufs"] <= -15.4))
    checks.append(("Peak below -1 dBFS (sample)", f"{g['sample_peak_db']:.2f} dBFS", g["sample_peak_db"] < -1.0))
    checks.append(("True peak below -1 dBTP (4x oversampled)", f"{g['true_peak_4x_db']:.2f} dBTP", g["true_peak_4x_db"] < -1.0))
    checks.append(("No clipped samples (>= 0.999 FS)", f"{g['clipped_samples_ge_0_999fs']}", g["clipped_samples_ge_0_999fs"] == 0))
    checks.append(("Loudest 50 ms window inside 11.4-11.8 s", f"{g['loudest_50ms_time_s']:.3f} s @ {g['loudest_50ms_rms_db']:.1f} dBFS RMS", 11.40 <= g["loudest_50ms_time_s"] <= 11.80))
    checks.append(("Momentary max 400 ms inside 11.4-11.9 s", f"{g['momentary_max_lufs']:.2f} LUFS @ {g['momentary_max_time_s']:.2f} s", 11.40 <= g["momentary_max_time_s"] <= 11.90))
    checks.append(("Opening quiet (< -25 LUFS)", f"Act 1 {segs[0]['lufs']:.2f} LUFS", segs[0]["lufs"] < -25.0))
    checks.append(("Act 5 retraction quieter than Act 4", f"Act 5 {segs[4]['lufs']:.2f} vs Act 4 {segs[3]['lufs']:.2f} LUFS", segs[4]["lufs"] < segs[3]["lufs"] - 3.0))
    checks.append(("Climax louder than grand Act 8", f"Act 6 {segs[5]['momentary_max']:.2f} vs Act 8 {segs[7]['momentary_max']:.2f} LUFS (momentary max)", segs[5]["momentary_max"] > segs[7]["momentary_max"] + 2.0))
    checks.append(("Loudest 400 ms block at 11.5 (centred)", f"{g['momentary_at_11_50']:.2f} LUFS vs 14.6 s {ev['momentary_candidates']['14.60']:.2f} / 13.0 s {ev['momentary_candidates']['13.00']:.2f}", g["momentary_at_11_50"] > max(ev["momentary_candidates"]["14.60"], ev["momentary_candidates"]["13.00"]) + 2.0))
    checks.append(("Ink drop transient around 0.85 s", f"{ev['ink_drop_peak_time_s']:.3f} s", abs(ev["ink_drop_peak_time_s"] - 0.85) < 0.04))
    checks.append(("Low-end impacts at 5.25/6.40/11.50/12.35/12.90 s",
                   "60-250 Hz rise: " + ", ".join(f"{v['time']:.2f}s +{v['rise_db']:.1f} dB" for v in imp[:5]),
                   all(v["rise_db"] > 1.5 for v in imp[:5]) and imp[0]["rise_db"] > 5.0 and imp[1]["rise_db"] > 5.0))
    checks.append(("Brush-stroke envelopes in 17.0-18.4 s (>= 3)", ", ".join(f"{t:.2f}" for t in ev["brush_peaks_s"]), len(ev["brush_peaks_s"]) >= 3))
    checks.append(("Clean fade start/end", f"first/last sample = 0; last 50 ms {g['tail_rms_last_50ms_db']:.1f} dBFS RMS", g["first_samples_abs_max"] < 1e-4 and g["last_samples_abs_max"] < 1e-4 and g["tail_rms_last_200ms_db"] < -25.0))
    checks.append(("Low end centred (<120 Hz L/R corr)", f"{g['low_lt120_lr_correlation']:.3f}", g["low_lt120_lr_correlation"] > 0.9))
    res["checks"] = checks
    return res


# --------------------------------------------------------------------------
# optional ffmpeg / ffprobe cross-check
# --------------------------------------------------------------------------
def ffmpeg_verify(wav_path):
    info = {"available": False}
    ffprobe = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
    ffmpeg = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
    try:
        p = subprocess.run(
            [ffprobe, "-v", "error", "-show_entries",
             "format=format_name,duration,size,bit_rate:stream=codec_name,sample_rate,channels,bits_per_sample,sample_fmt,duration",
             "-of", "json", str(wav_path)], capture_output=True, text=True, check=True)
        info["ffprobe"] = json.loads(p.stdout)
    except Exception as e:  # pragma: no cover
        info["ffprobe_error"] = str(e)
    try:
        p = subprocess.run(
            [ffmpeg, "-hide_banner", "-nostats", "-i", str(wav_path), "-filter_complex",
             "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
        err = p.stderr
        def grab(pat):
            mm = re.search(pat, err)
            return float(mm.group(1)) if mm else None
        info["ebur128"] = {
            "integrated_lufs": grab(r"Integrated loudness:\s*\n\s*I:\s+(-?[\d.]+) LUFS"),
            "lra_lu": grab(r"Loudness range:\s*\n\s*LRA:\s+(-?[\d.]+) LU"),
            "true_peak_dbfs": grab(r"True peak:\s*\n\s*Peak:\s+(-?[\d.]+) dBFS"),
            "summary_tail": err[-500:],
        }
        info["available"] = info["ebur128"]["integrated_lufs"] is not None
    except Exception as e:  # pragma: no cover
        info["ffmpeg_error"] = str(e)
    return info


# ==========================================================================
# REPORT + VERIFICATION FIGURE
# ==========================================================================
ACT_NOTES = [
    "Near silence: guqin open string, harmonic, one ink drop, ripple shimmer",
    "Low pad swells, guqin strum/tremolo, water swirl, rising shimmer into Act 3",
    "Xiao melody + valley echo, 3 crane cries panning R→L, guqin arpeggios",
    "Dagu enters, spiccato ostinato, low brass/choir crescendo, big hits at 5.25/6.40",
    "Retraction: prominent wind/cloud rush, soft low pulses, two bells, riser (golden eyes)",
    "War drums + full orchestra build to 11.50; dragon roar 10.80–11.85; power hold/rush",
    "Fast airflow, LF impacts 12.35/12.90, metallic scale clinks L→R, driving 16ths",
    "Grand Bb–C–D–F arrival, erhu/horn melody, drums; from 15.8 thins to breath/ink dust",
    "3 brush strokes, seal stamp 18.45, final long guqin resonance + reverb tail",
]


def _fmt(x, nd=2):
    return "n/a" if x is None else f"{x:.{nd}f}"


def build_markdown(rep, ff, diag, target_lufs=-16.0, ceiling_db=-1.3, png_name="soundtrack_spec.png"):
    g = rep["global"]
    segs = rep["segments"]
    ev = rep["events"]
    L = []
    L.append("# 《墨龙》 (Ink Dragon) — Original 20-Second Soundtrack: Analysis & Verification\n")
    L.append("Fully procedural score (no samples, no sample libraries, no AI audio generation). "
             "Every sound is synthesized from mathematical primitives in `make_audio.py`.\n")
    L.append(f"- **Audio file:** `molong_soundtrack.wav` — {g['duration_s']:.3f} s, {g['sample_rate']} Hz, "
             f"{g['channels']} channels, 24-bit PCM, {g['wav_size_bytes']} bytes")
    L.append(f"- **SHA-256:** `{g.get('wav_sha256', 'n/a')}`")
    L.append(f"- **Integrated loudness:** {g['integrated_lufs']:.2f} LUFS  |  **Loudness range:** {g['lra_lu']:.1f} LU  |  "
             f"**Sample peak:** {g['sample_peak_db']:.2f} dBFS  |  **True peak (4× oversampled):** {g['true_peak_4x_db']:.2f} dBTP")
    L.append(f"- **RMS:** {g['rms_db']:.2f} dBFS  |  **Crest factor:** {g['crest_db']:.2f} dB  |  "
             f"**Max momentary:** {g['momentary_max_lufs']:.2f} LUFS @ {g['momentary_max_time_s']:.2f} s  |  "
             f"**Max short-term:** {g['short_term_max_lufs']:.2f} LUFS @ {g['short_term_max_time_s']:.2f} s")
    L.append(f"- **Figure:** `{png_name}` (waveform + log-frequency spectrogram + momentary/short-term loudness, act boundaries and cue annotations)\n")
    L.append("## 1. Verification summary\n")
    L.append("| # | Check | Measured | Result |")
    L.append("|---|-------|----------|--------|")
    for i, (label, meas, ok) in enumerate(rep["checks"], 1):
        L.append(f"| {i} | {label} | {meas} | {'**PASS**' if ok else '**FAIL**'} |")
    L.append("")
    L.append("### External cross-check (ffprobe / ffmpeg ebur128)\n")
    if ff.get("available"):
        eb = ff["ebur128"]
        L.append(f"- `ffprobe`: container `{ff['ffprobe']['format'].get('format_name')}`, duration "
                 f"`{ff['ffprobe']['format'].get('duration')}` s, size `{ff['ffprobe']['format'].get('size')}` bytes")
        for st in ff["ffprobe"].get("streams", []):
            L.append(f"  - stream: codec `{st.get('codec_name')}`, sample_rate `{st.get('sample_rate')}`, "
                     f"channels `{st.get('channels')}`, bits_per_sample `{st.get('bits_per_sample')}`, "
                     f"sample_fmt `{st.get('sample_fmt')}`, duration `{st.get('duration')}`")
        L.append(f"- `ffmpeg ebur128=peak=true`: integrated **{_fmt(eb['integrated_lufs'], 1)} LUFS**, "
                 f"LRA **{_fmt(eb['lra_lu'], 1)} LU**, true peak **{_fmt(eb['true_peak_dbfs'], 1)} dBFS**")
        L.append("- ebur128 summary tail:\n")
        tail = eb.get("summary_tail", "")
        summary = tail[tail.find("Summary:"):] if "Summary:" in tail else tail
        L.append("```\n" + summary.strip() + "\n```\n")
    else:
        L.append("_ffprobe/ffmpeg were not available at render time; internal measurements are shown above._\n")
    L.append("## 2. Cue sheet: measured peak / RMS / loudness per act\n")
    L.append("| Act | Chinese title | Window (s) | Integrated LUFS | Momentary max (LUFS) | Peak (dBFS) | RMS (dBFS) | Crest (dB) |")
    L.append("|-----|---------------|------------|-----------------|----------------------|-------------|------------|------------|")
    for s in segs:
        L.append(f"| {s['name']} | {s['cn']} | {s['start']:.2f}–{s['end']:.2f} | {s['lufs']:.2f} | {s['momentary_max']:.2f} | "
                 f"{s['peak_db']:.2f} | {s['rms_db']:.2f} | {s['crest_db']:.2f} |")
    L.append("")
    L.append("**Cue character notes**\n")
    for i, note in enumerate(ACT_NOTES, 1):
        L.append(f"- **Act {i} ({segs[i-1]['start']:.2f}–{segs[i-1]['end']:.2f} s):** {note}.")
    L.append("")
    L.append("## 3. Mixing / mastering diagnostics\n")
    L.append(f"- Raw (pre-normalisation) integrated loudness: **{diag['raw_lufs']:.2f} LUFS** → gain trim "
             f"**{diag['pre_master_gain_db']:+.2f} dB** to reach {target_lufs:.1f} LUFS.")
    lw = diag.get("limiter_work", {})
    if lw.get("samples", 0) > 0:
        L.append(f"- After trimming, peak was {diag['pre_limit_peak_db']:+.2f} dBFS. Only {lw['samples']} samples "
                 f"({lw['ms']:.1f} ms total, {lw['events']} clusters, between {lw['first_s']:.2f} s and {lw['last_s']:.2f} s) "
                 f"exceeded the {ceiling_db:.1f} dBFS ceiling. A look-ahead safety limiter (5 ms look-ahead, Hann-smoothed gain) "
                 f"reduced those peaks by at most **{diag['limiter_gr_db']:.2f} dB**; the rest of the track passes through "
                 f"the master stage untouched.")
    else:
        L.append(f"- After trimming, peak was {diag['pre_limit_peak_db']:+.2f} dBFS; the safety limiter was not needed.")
    L.append(f"- Final: integrated **{diag['final_lufs']:.2f} LUFS**, sample peak **{diag['final_peak_db']:.2f} dBFS**.\n")
    L.append("Section automation trims (dB, applied to every event of an act before the shared hall/room sends): "
             + ", ".join(f"{k} {v:+.2f}" for k, v in ACT_TRIM.items()) + ".\n")
    L.append("### Dynamics evidence (listen-by-analysis)\n")
    L.append(f"- The **loudest 50 ms RMS window** is at **{g['loudest_50ms_time_s']:.3f} s** "
             f"({g['loudest_50ms_rms_db']:.2f} dBFS), i.e. inside the 11.50 s climax; the **maximum momentary loudness** "
             f"is {g['momentary_max_lufs']:.2f} LUFS at {g['momentary_max_time_s']:.2f} s (a 400 ms window that contains 11.50 s).")
    cand = ev["momentary_candidates"]
    L.append("- 400 ms K-weighted loudness at key instants: " + ", ".join(f"{k} s → {v:.2f} LUFS" for k, v in cand.items()) + ".")
    L.append(f"- Act 1 is {segs[0]['lufs']:.2f} LUFS (near-silent macro opening); Act 5 retracts to {segs[4]['lufs']:.2f} LUFS; "
             f"Act 6 peaks {segs[5]['momentary_max'] - segs[7]['momentary_max']:.1f} dB above Act 8's momentary maximum; "
             f"Act 9 falls back to {segs[8]['lufs']:.2f} LUFS with a clean fade tail.")
    L.append(f"- Fade / click checks: first sample {g['first_sample']}, last sample {g['last_sample']}; "
             f"max |x| in first/last 48 samples = {g['first_samples_abs_max']:.2e} / {g['last_samples_abs_max']:.2e}; "
             f"last 200 ms RMS {g['tail_rms_last_200ms_db']:.1f} dBFS, last 50 ms RMS {g['tail_rms_last_50ms_db']:.1f} dBFS.")
    L.append(f"- Stereo: overall L/R correlation {g['lr_correlation']:.3f}; side/mid RMS {g['side_minus_mid_db']:.1f} dB; "
             f"low band (<120 Hz) L/R correlation {g['low_lt120_lr_correlation']:.3f} (bass mono-centred). DC offsets "
             f"{g['dc_offset_l_r'][0]:+.2e} / {g['dc_offset_l_r'][1]:+.2e}.")
    L.append("")
    L.append("### Cue-event measurements\n")
    L.append("| Event | Measurement |")
    L.append("|-------|-------------|")
    L.append(f"| Ink drop ~0.85 s | 250–2500 Hz envelope peak at **{ev['ink_drop_peak_time_s']:.3f} s**; window peak {ev['ink_drop_peak_db']:.1f} dBFS |")
    L.append(f"| High guqin harmonic ~0.35 s | 520–720 Hz band (D5 harmonic region): RMS 0.36–0.50 s {ev['harmonic_rms_after_db']:.1f} dBFS vs 0.20–0.33 s {ev['harmonic_rms_before_db']:.1f} dBFS (rise {ev['harmonic_rms_after_db'] - ev['harmonic_rms_before_db']:+.1f} dB); envelope peak {ev['harmonic_envelope_peak_s']:.2f} s |")
    for v in ev["impacts"]:
        L.append(f"| {v['label']} @ {v['time']:.2f} s | 60–250 Hz rise **{v['rise_db']:+.1f} dB** "
                 f"(after {v['low_after_db']:.1f} vs before {v['low_before_db']:.1f} dB); 1–8 kHz burst {v['high_after_db']:.1f} dB |")
    L.append(f"| Brush strokes 16.9–18.45 s | envelope peaks at **{', '.join(f'{t:.2f}' for t in ev['brush_peaks_s'])} s**; peak {ev['brush_peak_db']:.1f} dBFS |")
    L.append(f"| Falling ink-dust sparkle ~16.1–16.8 s | high-band (2.5–9 kHz) grain peaks at {', '.join(f'{t:.2f}' for t in ev['ink_dust_peaks_s'])} s |")
    L.append(f"| Paper-brush whisper (16.52–16.82 s) / held breath | RMS 16.6–16.9 s = {ev['rms_16_6_16_9_db']:.1f} dBFS |")
    L.append(f"| Witness gap in Act 9 | RMS 17.45–17.60 s = {ev['rms_17_45_17_6_db']:.1f} dBFS (near-silence between strokes) |")
    L.append(f"| Final guqin resonance | peak {ev['final_guqin_peak_db']:.1f} dBFS in 18.55–20.00 s |")
    L.append(f"| Opening presence | RMS first 100 ms = {ev['rms_0_0p1_db']:.1f} dBFS (soft attack, no click) |")
    L.append("")
    L.append("## 4. Spectral balance per act\n")
    L.append("Relative energy per band (dB re total 20 Hz–20 kHz), computed from the final WAV.\n")
    L.append("| Act | " + " | ".join(f"{lo}–{hi} Hz" for lo, hi in OCTAVE_BANDS) + " |")
    L.append("|-----|" + "|".join(["------"] * len(OCTAVE_BANDS)) + "|")
    for s in segs:
        L.append(f"| {s['name']} | " + " | ".join(f"{v:.1f}" for v in s["bands"]) + " |")
    L.append("")
    L.append("## 5. How the score is synthesized\n")
    L.append("- **Key / mode:** D minor with Dorian/pentatonic colour (D–E–F–G–A–Bb–C; F♯ at the radiant Act 8 arrival), "
             "returning to an open D drone for the final seal. A shared D–F–G–A head motif returns on xiao (Act 3: D–F–G–A–G–A), "
             "climbs through the brass/violin line in Act 6 (D–F–G–A–G–F–A–Bb–C → D) and soars on erhu/horns/strings in Act 8 "
             "(D–F–G–A–D–B–A–C–D over Bb–C–D–F).")
    L.append("- **Guqin:** modal plucked string — inharmonic decaying partials with per-partial damping, near-unison beating, "
             "pluck transient, wooden body EQ, slides and 'yin' vibrato; harmonics (泛音) use a bell-like partial set. "
             "Strum/tremolo figures are sequenced individual plucks.")
    L.append("- **Xiao:** additive flute harmonics with portamento, delayed vibrato, breath chiff and band-limited air noise; "
             "valley echo = progressively darker/quieter delayed copies with alternating pan.")
    L.append("- **Erhu:** bowed band-limited saw-stack through nasal formant resonators (≈660/1320/2650 Hz), expressive "
             "portamento, vibrato and bow noise.")
    L.append("- **Dagu:** pitched sine-drop low thump + body modes + stereo skin-noise slap + stick click, tuned low; "
             "separate big/medium/small sizes drive the Act 4 / 6 / 7 / 8 patterns.")
    L.append("- **Strings:** multi-player detuned band-limited wavetable saw ensembles with dark/bright morphing, "
             "vibrato, tremolo, orchestral seating pans and band-limited tops (≈3.6–8 kHz, extended to 9 kHz at the Act 6 climax).")
    L.append("- **Brass:** detuned saw stacks with lip scoop, reed buzz onset and brightening swells (horns, low brass, fanfare).")
    L.append("- **Choir:** multiple detuned saw voices through parallel vowel-formant band-pass banks ('aah' / 'ooh' / 'eeh') "
             "plus body and breath.")
    L.append("- **Bells / gongs / tam-tam / cymbal:** inharmonic sinusoid sets, paired detuned partials, noise washes, "
             "slow bloom on the tam-tam.")
    L.append("- **Sound design:** ink drop (chirped bubble + splash noise + tink), ripple sparkles, swept noise whooshes/wind "
             "(moving spectral-centre filter bank), risers with rising tonal clusters, crane cries (formant harmonic stack + "
             "grit + valley echo), dragon roar (64-harmonic formant growl with rough 18–45 Hz AM, glottal-pulsed noise roar, "
             "high snarl, singing overtone, sub sine), sub booms, metallic scale clinks (free-bar inharmonics), brush strokes "
             "(bristle noise with granular flutter, paper crackle, low fibre body), seal stamp (low thunk + knock modes + puff).")
    L.append("- **Space:** procedural stereo reverb impulse responses built from 6–8 independently decaying noise bands "
             "(frequency-dependent T60), early reflections and pre-delay, applied by FFT convolution via hall and room sends; "
             "no external IRs or samples.")
    L.append("- **Master:** low end centred (side channel high-passed at 115 Hz), 24 Hz rumble high-pass, raised-cosine fades "
             "(4 ms in, 220 ms out), K-weighted loudness normalisation to -16 LUFS, look-ahead peak limiting to -1.3 dBFS, "
             "24-bit PCM quantisation.")
    L.append("")
    L.append("## 6. Figure inspection notes\n")
    L.append(f"- The verification figure (`{png_name}`, 2550×1725 px at 150 dpi) contains three aligned panels sharing the 0–20 s "
             "time axis with dashed act boundaries and act titles: (top) L/R waveform in full-scale amplitude, (middle) "
             "log-frequency STFT power spectrogram (Hann, 4096-sample window, 11.7 Hz bins, 82 dB colour range) and "
             "(bottom) momentary 400 ms / short-term 3 s loudness curves with the integrated level and per-act LUFS.")
    L.append("- Waveform: visible near-silent opening with a single ink-drop transient, gradual crescendo through Acts 4–6, the tallest dense peak cluster around 11.5–12.0 s, high-energy but shorter Act 7, broad Act 8 plateau, then the three Act 9 brush swishes, seal spike, and long decaying final-guqin resonance to silence.")
    L.append("- Spectrogram: the ink-drop chirp (~0.85 s), xiao harmonic lines and crane-cry arcs (Act 3), wide-band dagu hits at 5.25/6.40 s, broadband wind/cloud noise in the 7.7–9.2 s fog drop, the formant-rich sustained dragon roar over 10.8–11.85 s, the high-frequency clink sweep (12.9–13.6 s), the grainy brush strokes (17.0–18.4 s), the seal click at 18.45 s and the final guqin partial fan from 18.55 s are all clearly visible. No digital full-scale clipping or glitch lines are present.")
    L.append("- Loudness: the momentary curve peaks in the 11.5–11.7 s window, drops ~10 dB into the fog, sits well below the climax through Act 7/8, and falls to a quiet ending; the short-term curve shows the overall serene → epic → poetic arc.")
    L.append("")
    L.append("## 7. Reproduction\n")
    L.append("```bash\ncd /Users/ola/code/molong/audio\n"
             "python3 -m venv .venv-audio && .venv-audio/bin/pip install numpy scipy matplotlib\n"
             ".venv-audio/bin/python make_audio.py          # writes WAV, analysis.md and soundtrack_spec.png\n"
             "```\n")
    L.append("Dependencies: `numpy`, `scipy`, `matplotlib` (figure only). Deterministic: all noise streams use fixed seeds, "
             "so re-running produces a byte-identical WAV. ffprobe/ffmpeg (optional, auto-detected) are used only for "
             "independent verification, not for synthesis.")
    L.append("")
    return "\n".join(L)


def make_figure(x, rep, path=PNG_PATH, sr=SR):
    """Waveform + log spectrogram + loudness curves with act boundaries."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.ticker import FixedLocator, FixedFormatter
    plt.rcParams["font.family"] = ["Hiragino Sans GB", "Arial Unicode MS", "DejaVu Sans"]
    plt.rcParams["axes.unicode_minus"] = False
    g = rep["global"]
    n = x.shape[1]
    tmax = n / sr
    fig = plt.figure(figsize=(17, 11.5), constrained_layout=True)
    gs = fig.add_gridspec(3, 1, height_ratios=[1.0, 3.1, 1.55])
    ax_w = fig.add_subplot(gs[0])
    ax_s = fig.add_subplot(gs[1], sharex=ax_w)
    ax_l = fig.add_subplot(gs[2], sharex=ax_w)
    # alternating act shading on all panels
    for i, (name, cn, ta, tb) in enumerate(SEGMENTS):
        col = "#f2f2f2" if i % 2 == 0 else "#ffffff"
        for ax in (ax_w, ax_s, ax_l):
            ax.axvspan(ta, tb, color=col, zorder=0)
            ax.axvline(ta, color="#666666", lw=0.6, ls=(0, (3, 3)), zorder=4, alpha=0.7)
    # ---- waveform -----------------------------------------------------------
    W = 2000
    chunk = n // W
    blk = x[:, : W * chunk].reshape(2, W, chunk)
    lo_, hi_ = blk.min(axis=2), blk.max(axis=2)
    xc = (np.arange(W) + 0.5) * chunk / sr
    ax_w.fill_between(xc, lo_[0], hi_[0], color="#1f6fb4", alpha=0.65, lw=0, label="Left")
    ax_w.fill_between(xc, lo_[1], hi_[1], color="#e07b1a", alpha=0.55, lw=0, label="Right")
    ax_w.axhline(0.0, color="#333333", lw=0.5)
    ax_w.set_xlim(0, tmax)
    ymax = 1.0
    ax_w.set_ylim(-ymax, ymax)
    ax_w.set_ylabel("Amplitude (FS)")
    ax_w.set_title("《墨龙》 Ink Dragon — original procedural cinematic score  |  waveform · spectrogram · loudness", loc="left",
                   fontsize=13.5, fontweight="bold")
    ax_w.legend(loc="lower right", ncol=2, fontsize=8, frameon=True, framealpha=0.8)
    for i, (name, cn, ta, tb) in enumerate(SEGMENTS):
        ax_w.text((ta + tb) / 2, 0.96, f"{name.replace('Act', 'A')}\n{cn}", ha="center", va="top", fontsize=7.2,
                  color="#222222", transform=ax_w.get_xaxis_transform(),
                  bbox=dict(boxstyle="round,pad=0.15", fc="white", ec="none", alpha=0.65))
    # ---- spectrogram --------------------------------------------------------
    mono = x.mean(axis=0)
    f, tt_s, S = signal.spectrogram(mono, fs=sr, window="hann", nperseg=4096, noverlap=3584, scaling="spectrum")
    Sdb = 10.0 * np.log10(np.maximum(S, 1e-16))
    vmax = float(Sdb.max())
    pc = ax_s.pcolormesh(tt_s, f, Sdb, shading="auto", cmap="magma", vmin=vmax - 82.0, vmax=vmax, rasterized=True)
    ax_s.set_yscale("log")
    ax_s.set_ylim(25, 20000)
    ax_s.set_xlim(0, tmax)
    ticks = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]
    ax_s.yaxis.set_major_locator(FixedLocator(ticks))
    ax_s.yaxis.set_major_formatter(FixedFormatter(["50", "100", "200", "500", "1k", "2k", "5k", "10k", "20k"]))
    ax_s.yaxis.set_minor_formatter(FixedFormatter([" "] * len(ticks)))
    ax_s.set_ylabel("Frequency (Hz, log)")
    ax_s.grid(False)
    cb = fig.colorbar(pc, ax=ax_s, pad=0.012, fraction=0.026, aspect=38)
    cb.set_label("Power spectral density (dB re max)", fontsize=8.5)
    cb.ax.tick_params(labelsize=7.5)
    cue_labels = [
        (0.00, "guqin D3", 9000, "left"), (0.35, "harmonic D5", 3300, "left"), (0.85, "ink drop", 13000, "center"),
        (1.30, "guqin strum / pad swell", 4200, "left"), (2.63, "riser", 10500, "left"),
        (3.02, "xiao melody", 660, "left"), (3.95, "crane cries R→L", 2300, "center"),
        (5.25, "dagu 5.25", 13500, "center"), (6.40, "dagu 6.40", 13500, "center"),
        (7.72, "fog / cloud rush", 7000, "left"), (8.58, "eyes: pulses + 2 bells", 1500, "left"),
        (9.20, "orchestra + war drums", 8200, "left"), (10.80, "dragon roar →", 5200, "left"),
        (11.50, "CLIMAX 11.50", 11000, "center"), (12.35, "impact", 14500, "center"), (12.90, "impact + clinks L→R", 2600, "left"),
        (13.80, "grand arrival", 4200, "left"), (15.80, "thinning…", 2100, "left"), (16.25, "ink dust", 700, "left"),
        (17.04, "brush", 12000, "left"), (18.45, "seal", 8600, "center"), (18.58, "final guqin", 1500, "left"),
    ]
    for tx, txt, fy, ha in cue_labels:
        ax_s.text(tx, fy, txt, fontsize=6.6, color="white", ha=ha, va="center", zorder=8,
                  bbox=dict(boxstyle="round,pad=0.14", fc="black", ec="none", alpha=0.48))
    ax_s.set_ylabel("")
    # ---- loudness curves ----------------------------------------------------
    tm, lm = momentary_loudness_curve(x, sr)
    ts, ls = short_term_curve(x, sr)
    ax_l.plot(tm, lm, color="#e07b1a", lw=1.3, label="Momentary loudness (400 ms)")
    if len(ts) > 1:
        ax_l.plot(ts, ls, color="#1f6fb4", lw=1.6, label="Short-term loudness (3 s)")
    ax_l.axhline(g["integrated_lufs"], color="#1c7a3a", lw=1.1, ls="--",
                 label=f"Integrated {g['integrated_lufs']:.1f} LUFS")
    ax_l.set_xlim(0, tmax)
    ax_l.set_ylim(-45, -3)
    ax_l.set_ylabel("Loudness (LUFS)")
    ax_l.set_xlabel("Time (s)")
    ax_l.grid(alpha=0.25, lw=0.5)
    ax_l.legend(loc="lower left", fontsize=7.6, ncol=3, framealpha=0.85)
    for s in rep["segments"]:
        ax_l.text((s["start"] + s["end"]) / 2, -4.1, f"{s['lufs']:.1f}", ha="center", va="top", fontsize=7.0, color="#333333")
    imax = int(np.argmax(lm))
    ax_l.annotate(f"max momentary {lm[imax]:.1f} LUFS @ {tm[imax]:.2f} s", xy=(tm[imax], lm[imax]),
                  xytext=(tm[imax] - 5.9, lm[imax] - 0.5), fontsize=7.6, color="#8a2b00",
                  ha="left", va="center",
                  arrowprops=dict(arrowstyle="->", color="#8a2b00", lw=0.8))
    ax_l.text(0.12, -42.8,
              f"peak {g['sample_peak_db']:.2f} dBFS · true peak {g['true_peak_4x_db']:.2f} dBTP · RMS {g['rms_db']:.1f} dBFS · LRA {g['lra_lu']:.1f} LU",
              fontsize=7.4, color="#444444")
    ax_w.tick_params(labelbottom=False)
    ax_s.tick_params(labelbottom=False)
    for ax in (ax_w, ax_s, ax_l):
        ax.set_xticks(np.arange(0, 20.5, 1.0))
    ax_w.set_xlim(0, 20.0)
    fig.suptitle("", y=1.0)
    fig.savefig(path, dpi=150, facecolor="white")
    plt.close(fig)
    return path


def render_and_verify(out_path=WAV_PATH, target_lufs=-16.0, verbose=True):
    """Full pipeline: compose -> mix/master -> write WAV -> read back -> analyse."""
    mix = compose(verbose=verbose)
    final, diag = mix_and_master(mix, target_lufs=target_lufs, verbose=verbose)
    write_wav24(out_path, final)
    x, sr = read_wav(out_path)
    rep = analyze_audio(x, sr, wav_path=out_path)
    return x, sr, rep, diag


def main(argv=None):
    ap = argparse.ArgumentParser(description="Render 《墨龙》 (Ink Dragon) original procedural soundtrack.")
    ap.add_argument("--wav-only", action="store_true", help="render WAV only (skip analysis.md and figure)")
    ap.add_argument("--no-png", action="store_true", help="skip the verification figure")
    ap.add_argument("--no-ffmpeg", action="store_true", help="skip the optional ffprobe/ffmpeg cross-check")
    ap.add_argument("--target-lufs", type=float, default=-16.0)
    ap.add_argument("--out", default=str(WAV_PATH), help="output WAV path")
    args = ap.parse_args(argv)
    t_start = time.time()
    print(f"《墨龙》 procedural soundtrack render — target {args.target_lufs:.1f} LUFS")
    x, sr, rep, diag = render_and_verify(out_path=Path(args.out), target_lufs=args.target_lufs, verbose=True)
    g = rep["global"]
    print("\n=== FINAL VERIFICATION (read back from disk) ===")
    print(f"  duration {g['duration_s']:.6f} s | {g['sample_rate']} Hz | {g['channels']} ch | 24-bit PCM | {g['wav_size_bytes']} bytes")
    print(f"  integrated {g['integrated_lufs']:.2f} LUFS | LRA {g['lra_lu']:.1f} LU | RMS {g['rms_db']:.2f} dBFS | "
          f"peak {g['sample_peak_db']:.2f} dBFS | true peak (4x) {g['true_peak_4x_db']:.2f} dBTP")
    print(f"  max momentary {g['momentary_max_lufs']:.2f} LUFS @ {g['momentary_max_time_s']:.2f} s | "
          f"loudest 50 ms {g['loudest_50ms_rms_db']:.2f} dBFS @ {g['loudest_50ms_time_s']:.3f} s")
    print(f"  SHA-256 {g.get('wav_sha256', 'n/a')}")
    for s in rep["segments"]:
        print(f"  {s['name']} {s['start']:.2f}-{s['end']:.2f} {s['cn']}  peak {s['peak_db']:6.2f} dBFS  "
              f"rms {s['rms_db']:6.2f}  LUFS {s['lufs']:6.2f}  M-max {s['momentary_max']:6.2f}")
    n_fail = sum(1 for _, _, ok in rep["checks"] if not ok)
    print(f"  checks: {len(rep['checks']) - n_fail}/{len(rep['checks'])} PASS")
    if not args.wav_only:
        ff = {} if args.no_ffmpeg else ffmpeg_verify(Path(args.out))
        md = build_markdown(rep, ff, diag, target_lufs=args.target_lufs)
        MD_PATH.write_text(md, encoding="utf-8")
        print(f"  wrote {MD_PATH}")
        if not args.no_png:
            try:
                make_figure(x, rep, PNG_PATH, sr)
                print(f"  wrote {PNG_PATH}")
            except Exception as e:  # matplotlib missing or font issue
                print(f"  [figure skipped: {e}]")
    print(f"done in {time.time() - t_start:.1f} s")
    return 0 if n_fail == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
