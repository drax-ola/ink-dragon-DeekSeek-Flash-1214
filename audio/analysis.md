# 《墨龙》 (Ink Dragon) — Original 20-Second Soundtrack: Analysis & Verification

Fully procedural score (no samples, no sample libraries, no AI audio generation). Every sound is synthesized from mathematical primitives in `make_audio.py`.

- **Audio file:** `molong_soundtrack.wav` — 20.000 s, 48000 Hz, 2 channels, 24-bit PCM, 5760044 bytes
- **SHA-256:** `36c5332d22dbbe60cd8aa9a3269178ebe3eb2cce9d6dbf1c91374b0083be15ed`
- **Integrated loudness:** -16.01 LUFS  |  **Loudness range:** 10.2 LU  |  **Sample peak:** -1.30 dBFS  |  **True peak (4× oversampled):** -1.24 dBTP
- **RMS:** -18.55 dBFS  |  **Crest factor:** 17.25 dB  |  **Max momentary:** -8.66 LUFS @ 11.60 s  |  **Max short-term:** -12.03 LUFS @ 12.10 s
- **Figure:** `soundtrack_spec.png` (waveform + log-frequency spectrogram + momentary/short-term loudness, act boundaries and cue annotations)

## 1. Verification summary

| # | Check | Measured | Result |
|---|-------|----------|--------|
| 1 | Exact duration 20.000 s | 20.000000 s | **PASS** |
| 2 | 48 kHz / stereo PCM | 48000 Hz, 2 ch | **PASS** |
| 3 | Integrated loudness around -16 LUFS | -16.01 LUFS | **PASS** |
| 4 | Peak below -1 dBFS (sample) | -1.30 dBFS | **PASS** |
| 5 | True peak below -1 dBTP (4x oversampled) | -1.24 dBTP | **PASS** |
| 6 | No clipped samples (>= 0.999 FS) | 0 | **PASS** |
| 7 | Loudest 50 ms window inside 11.4-11.8 s | 11.525 s @ -8.5 dBFS RMS | **PASS** |
| 8 | Momentary max 400 ms inside 11.4-11.9 s | -8.66 LUFS @ 11.60 s | **PASS** |
| 9 | Opening quiet (< -25 LUFS) | Act 1 -28.90 LUFS | **PASS** |
| 10 | Act 5 retraction quieter than Act 4 | Act 5 -22.83 vs Act 4 -17.00 LUFS | **PASS** |
| 11 | Climax louder than grand Act 8 | Act 6 -8.66 vs Act 8 -12.68 LUFS (momentary max) | **PASS** |
| 12 | Loudest 400 ms block at 11.5 (centred) | -8.87 LUFS vs 14.6 s -14.31 / 13.0 s -13.20 | **PASS** |
| 13 | Ink drop transient around 0.85 s | 0.856 s | **PASS** |
| 14 | Low-end impacts at 5.25/6.40/11.50/12.35/12.90 s | 60-250 Hz rise: 5.25s +6.8 dB, 6.40s +6.8 dB, 11.50s +2.1 dB, 12.35s +5.3 dB, 12.90s +2.6 dB | **PASS** |
| 15 | Brush-stroke envelopes in 17.0-18.4 s (>= 3) | 17.15, 17.70, 18.12 | **PASS** |
| 16 | Clean fade start/end | first/last sample = 0; last 50 ms -51.8 dBFS RMS | **PASS** |
| 17 | Low end centred (<120 Hz L/R corr) | 0.968 | **PASS** |

### External cross-check (ffprobe / ffmpeg ebur128)

- `ffprobe`: container `wav`, duration `20.000000` s, size `5760044` bytes
  - stream: codec `pcm_s24le`, sample_rate `48000`, channels `2`, bits_per_sample `24`, sample_fmt `s32`, duration `20.000000`
- `ffmpeg ebur128=peak=true`: integrated **-16.0 LUFS**, LRA **10.4 LU**, true peak **-1.2 dBFS**
- ebur128 summary tail:

```
Summary:

  Integrated loudness:
    I:         -16.0 LUFS
    Threshold: -26.6 LUFS

  Loudness range:
    LRA:        10.4 LU
    Threshold: -36.1 LUFS
    LRA low:   -22.6 LUFS
    LRA high:  -12.1 LUFS

  True peak:
    Peak:       -1.2 dBFS
[out#0/null @ 0x7a20c20240] video:0KiB audio:3750KiB subtitle:0KiB other streams:0KiB global headers:0KiB muxing overhead: unknown
size=N/A time=00:00:20.00 bitrate=N/A speed= 314x elapsed=0:00:00.06
```

## 2. Cue sheet: measured peak / RMS / loudness per act

| Act | Chinese title | Window (s) | Integrated LUFS | Momentary max (LUFS) | Peak (dBFS) | RMS (dBFS) | Crest (dB) |
|-----|---------------|------------|-----------------|----------------------|-------------|------------|------------|
| Act 1 | 墨落无声 | 0.00–1.20 | -28.90 | -26.35 | -16.61 | -31.28 | 14.67 |
| Act 2 | 墨化天地 | 1.20–3.00 | -23.42 | -19.89 | -11.70 | -25.92 | 14.21 |
| Act 3 | 山河初现 | 3.00–4.80 | -19.72 | -17.29 | -10.72 | -22.15 | 11.43 |
| Act 4 | 墨龙腾空 | 4.80–7.70 | -17.00 | -14.31 | -5.08 | -18.30 | 13.22 |
| Act 5 | 穿云入雾 | 7.70–9.20 | -22.83 | -16.00 | -9.27 | -24.29 | 15.01 |
| Act 6 | 神龙迎面 | 9.20–12.30 | -12.62 | -8.66 | -1.30 | -14.48 | 13.18 |
| Act 7 | 贴身穿行 | 12.30–13.80 | -13.90 | -12.82 | -3.41 | -16.31 | 12.89 |
| Act 8 | 游龙成圆 | 13.80–16.90 | -14.39 | -12.68 | -2.96 | -16.99 | 14.02 |
| Act 9 | 墨龙落印 | 16.90–20.00 | -24.38 | -20.63 | -10.76 | -26.94 | 16.18 |

**Cue character notes**

- **Act 1 (0.00–1.20 s):** Near silence: guqin open string, harmonic, one ink drop, ripple shimmer.
- **Act 2 (1.20–3.00 s):** Low pad swells, guqin strum/tremolo, water swirl, rising shimmer into Act 3.
- **Act 3 (3.00–4.80 s):** Xiao melody + valley echo, 3 crane cries panning R→L, guqin arpeggios.
- **Act 4 (4.80–7.70 s):** Dagu enters, spiccato ostinato, low brass/choir crescendo, big hits at 5.25/6.40.
- **Act 5 (7.70–9.20 s):** Retraction: prominent wind/cloud rush, soft low pulses, two bells, riser (golden eyes).
- **Act 6 (9.20–12.30 s):** War drums + full orchestra build to 11.50; dragon roar 10.80–11.85; power hold/rush.
- **Act 7 (12.30–13.80 s):** Fast airflow, LF impacts 12.35/12.90, metallic scale clinks L→R, driving 16ths.
- **Act 8 (13.80–16.90 s):** Grand Bb–C–D–F arrival, erhu/horn melody, drums; from 15.8 thins to breath/ink dust.
- **Act 9 (16.90–20.00 s):** 3 brush strokes, seal stamp 18.45, final long guqin resonance + reverb tail.

## 3. Mixing / mastering diagnostics

- Raw (pre-normalisation) integrated loudness: **-4.62 LUFS** → gain trim **-11.38 dB** to reach -16.0 LUFS.
- After trimming, peak was +2.25 dBFS. Only 345 samples (7.2 ms total, 14 clusters, between 11.42 s and 12.03 s) exceeded the -1.3 dBFS ceiling. A look-ahead safety limiter (5 ms look-ahead, Hann-smoothed gain) reduced those peaks by at most **3.55 dB**; the rest of the track passes through the master stage untouched.
- Final: integrated **-16.01 LUFS**, sample peak **-1.30 dBFS**.

Section automation trims (dB, applied to every event of an act before the shared hall/room sends): Act 1 +1.16, Act 2 +2.31, Act 3 +1.29, Act 4 +2.18, Act 5 +0.30, Act 6 +2.12, Act 7 +0.85, Act 8 +0.64, Act 9 -1.02.

### Dynamics evidence (listen-by-analysis)

- The **loudest 50 ms RMS window** is at **11.525 s** (-8.52 dBFS), i.e. inside the 11.50 s climax; the **maximum momentary loudness** is -8.66 LUFS at 11.60 s (a 400 ms window that contains 11.50 s).
- 400 ms K-weighted loudness at key instants: 5.25 s → -18.24 LUFS, 6.40 s → -16.85 LUFS, 8.90 s → -23.58 LUFS, 10.00 s → -17.10 LUFS, 11.00 s → -13.73 LUFS, 11.30 s → -11.11 LUFS, 11.50 s → -8.87 LUFS, 11.70 s → -8.74 LUFS, 12.00 s → -10.21 LUFS, 12.60 s → -15.00 LUFS, 13.00 s → -13.20 LUFS, 13.85 s → -14.30 LUFS, 14.60 s → -14.31 LUFS, 15.40 s → -13.40 LUFS, 17.20 s → -30.93 LUFS, 18.60 s → -20.99 LUFS, 19.20 s → -23.56 LUFS.
- Act 1 is -28.90 LUFS (near-silent macro opening); Act 5 retracts to -22.83 LUFS; Act 6 peaks 4.0 dB above Act 8's momentary maximum; Act 9 falls back to -24.38 LUFS with a clean fade tail.
- Fade / click checks: first sample [0.0, 0.0], last sample [0.0, 0.0]; max |x| in first/last 48 samples = 2.46e-05 / 3.34e-06; last 200 ms RMS -31.3 dBFS, last 50 ms RMS -51.8 dBFS.
- Stereo: overall L/R correlation 0.794; side/mid RMS -9.4 dB; low band (<120 Hz) L/R correlation 0.968 (bass mono-centred). DC offsets +3.09e-05 / +2.94e-05.

### Cue-event measurements

| Event | Measurement |
|-------|-------------|
| Ink drop ~0.85 s | 250–2500 Hz envelope peak at **0.856 s**; window peak -16.6 dBFS |
| High guqin harmonic ~0.35 s | 520–720 Hz band (D5 harmonic region): RMS 0.36–0.50 s -40.8 dBFS vs 0.20–0.33 s -54.5 dBFS (rise +13.7 dB); envelope peak 0.42 s |
| dagu #1 @ 5.25 s | 60–250 Hz rise **+6.8 dB** (after -17.9 vs before -24.7 dB); 1–8 kHz burst -37.0 dB |
| dagu #2 @ 6.40 s | 60–250 Hz rise **+6.8 dB** (after -15.7 vs before -22.5 dB); 1–8 kHz burst -38.5 dB |
| CLIMAX @ 11.50 s | 60–250 Hz rise **+2.1 dB** (after -12.7 vs before -14.8 dB); 1–8 kHz burst -21.5 dB |
| Act 7 impact 1 @ 12.35 s | 60–250 Hz rise **+5.3 dB** (after -16.2 vs before -21.5 dB); 1–8 kHz burst -31.7 dB |
| Act 7 impact 2 @ 12.90 s | 60–250 Hz rise **+2.6 dB** (after -18.9 vs before -21.5 dB); 1–8 kHz burst -22.0 dB |
| Act 8 downbeat @ 13.80 s | 60–250 Hz rise **+4.3 dB** (after -17.4 vs before -21.7 dB); 1–8 kHz burst -29.6 dB |
| seal stamp @ 18.45 s | 60–250 Hz rise **+50.3 dB** (after -19.4 vs before -69.7 dB); 1–8 kHz burst -41.9 dB |
| Brush strokes 16.9–18.45 s | envelope peaks at **17.15, 17.70, 18.12 s**; peak -10.8 dBFS |
| Falling ink-dust sparkle ~16.1–16.8 s | high-band (2.5–9 kHz) grain peaks at 16.09, 16.18, 16.23, 16.28, 16.33, 16.61 s |
| Paper-brush whisper (16.52–16.82 s) / held breath | RMS 16.6–16.9 s = -32.5 dBFS |
| Witness gap in Act 9 | RMS 17.45–17.60 s = -47.9 dBFS (near-silence between strokes) |
| Final guqin resonance | peak -13.0 dBFS in 18.55–20.00 s |
| Opening presence | RMS first 100 ms = -34.1 dBFS (soft attack, no click) |

## 4. Spectral balance per act

Relative energy per band (dB re total 20 Hz–20 kHz), computed from the final WAV.

| Act | 20–40 Hz | 40–80 Hz | 80–160 Hz | 160–315 Hz | 315–630 Hz | 630–1250 Hz | 1250–2500 Hz | 2500–5000 Hz | 5000–10000 Hz | 10000–20000 Hz |
|-----|------|------|------|------|------|------|------|------|------|------|
| Act 1 | -63.8 | -17.0 | -1.4 | -13.2 | -9.1 | -11.1 | -25.7 | -23.9 | -27.9 | -40.8 |
| Act 2 | -61.0 | -21.6 | -6.7 | -4.6 | -9.3 | -8.2 | -9.7 | -13.4 | -20.0 | -29.9 |
| Act 3 | -63.6 | -20.0 | -12.2 | -4.9 | -3.8 | -8.1 | -16.1 | -20.0 | -31.2 | -51.1 |
| Act 4 | -34.0 | -4.2 | -4.4 | -8.4 | -11.4 | -15.8 | -22.8 | -28.4 | -34.6 | -43.0 |
| Act 5 | -36.6 | -4.8 | -9.5 | -11.8 | -9.1 | -9.2 | -8.9 | -11.1 | -14.5 | -22.3 |
| Act 6 | -32.8 | -5.8 | -6.2 | -7.7 | -7.1 | -10.3 | -16.3 | -19.3 | -24.1 | -35.3 |
| Act 7 | -25.8 | -4.7 | -5.3 | -13.2 | -14.9 | -16.5 | -12.3 | -8.6 | -12.6 | -19.4 |
| Act 8 | -38.8 | -9.1 | -6.8 | -7.5 | -5.6 | -8.2 | -13.2 | -18.7 | -27.4 | -41.7 |
| Act 9 | -36.5 | -4.9 | -3.0 | -13.3 | -14.4 | -18.7 | -15.4 | -14.8 | -21.0 | -40.2 |

## 5. How the score is synthesized

- **Key / mode:** D minor with Dorian/pentatonic colour (D–E–F–G–A–Bb–C; F♯ at the radiant Act 8 arrival), returning to an open D drone for the final seal. A shared D–F–G–A head motif returns on xiao (Act 3: D–F–G–A–G–A), climbs through the brass/violin line in Act 6 (D–F–G–A–G–F–A–Bb–C → D) and soars on erhu/horns/strings in Act 8 (D–F–G–A–D–B–A–C–D over Bb–C–D–F).
- **Guqin:** modal plucked string — inharmonic decaying partials with per-partial damping, near-unison beating, pluck transient, wooden body EQ, slides and 'yin' vibrato; harmonics (泛音) use a bell-like partial set. Strum/tremolo figures are sequenced individual plucks.
- **Xiao:** additive flute harmonics with portamento, delayed vibrato, breath chiff and band-limited air noise; valley echo = progressively darker/quieter delayed copies with alternating pan.
- **Erhu:** bowed band-limited saw-stack through nasal formant resonators (≈660/1320/2650 Hz), expressive portamento, vibrato and bow noise.
- **Dagu:** pitched sine-drop low thump + body modes + stereo skin-noise slap + stick click, tuned low; separate big/medium/small sizes drive the Act 4 / 6 / 7 / 8 patterns.
- **Strings:** multi-player detuned band-limited wavetable saw ensembles with dark/bright morphing, vibrato, tremolo, orchestral seating pans and band-limited tops (≈3.6–8 kHz, extended to 9 kHz at the Act 6 climax).
- **Brass:** detuned saw stacks with lip scoop, reed buzz onset and brightening swells (horns, low brass, fanfare).
- **Choir:** multiple detuned saw voices through parallel vowel-formant band-pass banks ('aah' / 'ooh' / 'eeh') plus body and breath.
- **Bells / gongs / tam-tam / cymbal:** inharmonic sinusoid sets, paired detuned partials, noise washes, slow bloom on the tam-tam.
- **Sound design:** ink drop (chirped bubble + splash noise + tink), ripple sparkles, swept noise whooshes/wind (moving spectral-centre filter bank), risers with rising tonal clusters, crane cries (formant harmonic stack + grit + valley echo), dragon roar (64-harmonic formant growl with rough 18–45 Hz AM, glottal-pulsed noise roar, high snarl, singing overtone, sub sine), sub booms, metallic scale clinks (free-bar inharmonics), brush strokes (bristle noise with granular flutter, paper crackle, low fibre body), seal stamp (low thunk + knock modes + puff).
- **Space:** procedural stereo reverb impulse responses built from 6–8 independently decaying noise bands (frequency-dependent T60), early reflections and pre-delay, applied by FFT convolution via hall and room sends; no external IRs or samples.
- **Master:** low end centred (side channel high-passed at 115 Hz), 24 Hz rumble high-pass, raised-cosine fades (4 ms in, 220 ms out), K-weighted loudness normalisation to -16 LUFS, look-ahead peak limiting to -1.3 dBFS, 24-bit PCM quantisation.

## 6. Figure inspection notes

- The verification figure (`soundtrack_spec.png`, 2550×1725 px at 150 dpi) contains three aligned panels sharing the 0–20 s time axis with dashed act boundaries and act titles: (top) L/R waveform in full-scale amplitude, (middle) log-frequency STFT power spectrogram (Hann, 4096-sample window, 11.7 Hz bins, 82 dB colour range) and (bottom) momentary 400 ms / short-term 3 s loudness curves with the integrated level and per-act LUFS.
- Waveform: visible near-silent opening with a single ink-drop transient, gradual crescendo through Acts 4–6, the tallest dense peak cluster around 11.5–12.0 s, high-energy but shorter Act 7, broad Act 8 plateau, then the three Act 9 brush swishes, seal spike, and long decaying final-guqin resonance to silence.
- Spectrogram: the ink-drop chirp (~0.85 s), xiao harmonic lines and crane-cry arcs (Act 3), wide-band dagu hits at 5.25/6.40 s, broadband wind/cloud noise in the 7.7–9.2 s fog drop, the formant-rich sustained dragon roar over 10.8–11.85 s, the high-frequency clink sweep (12.9–13.6 s), the grainy brush strokes (17.0–18.4 s), the seal click at 18.45 s and the final guqin partial fan from 18.55 s are all clearly visible. No digital full-scale clipping or glitch lines are present.
- Loudness: the momentary curve peaks in the 11.5–11.7 s window, drops ~10 dB into the fog, sits well below the climax through Act 7/8, and falls to a quiet ending; the short-term curve shows the overall serene → epic → poetic arc.

## 7. Reproduction

```bash
cd /Users/ola/code/molong/audio
python3 -m venv .venv-audio && .venv-audio/bin/pip install numpy scipy matplotlib
.venv-audio/bin/python make_audio.py          # writes WAV, analysis.md and soundtrack_spec.png
```

Dependencies: `numpy`, `scipy`, `matplotlib` (figure only). Deterministic: all noise streams use fixed seeds, so re-running produces a byte-identical WAV. ffprobe/ffmpeg (optional, auto-detected) are used only for independent verification, not for synthesis.
