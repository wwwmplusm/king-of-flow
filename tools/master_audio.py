# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=1.26", "scipy>=1.11", "soundfile>=0.13"]
# ///
"""Master the nine local recordings. Keep inputs, tempo, sample count and stereo intact."""

import argparse
from dataclasses import dataclass
from pathlib import Path
import re
import subprocess
import tempfile

import numpy as np
from scipy import signal
import soundfile as sf


ROOT = Path(__file__).resolve().parents[1]
FFMPEG = ["ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-threads", "1", "-filter_threads", "1"]


@dataclass(frozen=True)
class Mix:
    source: Path
    target: float
    eq: str
    pulse_hz: float = 0
    blend: float = 1


GUITAR_EQ = (
    "highpass=f=29,bass=g=-1.9:f=130,equalizer=f=250:w=1.1:g=-0.6,"
    "equalizer=f=850:w=0.85:g=1.25,treble=g=-1.8:f=4600,stereotools=slev=1.07"
)
ATMOS_EQ = "highpass=f=28,equalizer=f=255:w=0.85:g=-1.35,treble=g=-1.8:f=4700,stereotools=slev=0.83"
GROOVE_EQ = (
    "highpass=f=29,bass=g=-2.6:f=106,equalizer=f=440:w=0.75:g=1.6,"
    "treble=g=-4.5:f=6800,lowpass=f=15200"
)
WORK_EQ = "highpass=f=27,equalizer=f=110:w=1.15:g=-1.65,treble=g=-2.3:f=3800,stereotools=slev=0.84"

# All four recordings are sample-aligned. Blend each with the dry take to
# reduce the baked-in pulse without touching note placement or articulation.
MIXES = [
    *(Mix(ROOT / f"audio/acoustic-{i}.mp3", -20, GUITAR_EQ, blend=weight)
      for i, weight in enumerate((1, .10 / .30, .22 / .55, .38 / .80))),
    *(Mix(ROOT / f"demo/atmos-00{i}-focus-medium.mp3", -21, ATMOS_EQ, 16) for i in (1, 2)),
    *(Mix(ROOT / f"demo/groove-00{i}-focus-medium.mp3", -20, GROOVE_EQ, bpm * 8 / 60)
      for i, bpm in enumerate((118, 124), 1)),
    Mix(ROOT / "work.wav", -21.5, WORK_EQ, 16),
]


TITLES = (
    "Акустика · без пульсации", "Акустика · низкая глубина",
    "Акустика · средняя глубина", "Акустика · высокая глубина",
    "Атмосфера 01", "Атмосфера 02", "Грув 01", "Грув 02", "Час работы",
)


def tags(mix):
    index = MIXES.index(mix)
    return {"TITLE": TITLES[index], "ALBUM": "Поток", "TRACKNUMBER": str(index + 1),
            "TRACKTOTAL": str(len(MIXES))}


def playlists(dest):
    for name, order in (("Potok", (2, 4, 6, 5, 7, 8)), ("Acoustic", (0, 1, 2, 3))):
        entries = ["#EXTM3U"]
        for i in order:
            path = dest / (MIXES[i].source.stem + ".flac")
            if not path.is_file():
                break
            entries.extend([f"#EXTINF:{round(sf.info(path).duration)},{TITLES[i]}", path.name])
        else:
            (dest / (name + ".m3u8")).write_text("\n".join(entries) + "\n", encoding="utf-8")


def meter(path):
    proc = subprocess.run([*FFMPEG, "-i", str(path), "-af", "ebur128=peak=true:framelog=verbose",
                           "-f", "null", "-"], check=True, capture_output=True, text=True)
    return tuple(float(re.search(rf"\b{key}:\s*([-\d.]+) ", proc.stderr).group(1))
                 for key in ("I", "Peak", "LRA"))


def bands(block, filters):
    """Adjacent zero-phase bands sum exactly to the supplied audio."""
    prev = 0
    for filt in filters:
        low = signal.sosfiltfilt(filt, block, axis=0)
        yield low - prev
        prev = low
    yield block - prev


def pulse_profiles(src, hz, filters, groove):
    # Estimate the repeating RMS contour, averaging out unrelated events.
    # Only two smooth harmonics of that measured *gain* curve are used.
    sr, n = src.samplerate, 64
    src.seek(12 * sr)
    sample = src.read(90 * sr)
    phase = np.floor((np.arange(len(sample)) * hz / sr + 12 * hz) % 1 * n).astype(int)
    count = np.bincount(phase, minlength=n)
    profiles = []
    for part, amount in zip(bands(sample, filters), (0, .57, .44, 0) if groove else (.58, .79, .73)):
        power = np.bincount(phase, weights=np.mean(part ** 2, axis=1), minlength=n) / count
        contour = 10 * np.log10(np.maximum(power, 1e-12))
        spectrum = np.fft.rfft(contour)
        spectrum[0] = 0
        spectrum[3:] = 0
        correction = np.clip(-amount * np.fft.irfft(spectrum, n), -3, 3)
        profiles.append(correction)
    return profiles


def edited_blocks(mix):
    with sf.SoundFile(mix.source) as src:
        sr = src.samplerate
        if src.channels != 2:
            raise ValueError("Expected stereo")
        if not mix.pulse_hz:
            with sf.SoundFile(MIXES[0].source) as dry:
                if (len(dry), dry.samplerate, dry.channels) != (len(src), sr, 2):
                    raise ValueError("Mismatched acoustic versions")
                for block in src.blocks(blocksize=sr * 12):
                    if mix.blend != 1:
                        original = dry.read(len(block))
                        if np.corrcoef(block.ravel(), original.ravel())[0, 1] < .86:
                            raise ValueError("Acoustic versions are not aligned")
                        block = original + (block - original) * mix.blend
                    yield block
            return

        groove = mix.source.name.startswith("groove")
        cutoffs = (115, 340, 4200) if groove else (135, 315)
        filters = [signal.butter(3, f, fs=sr, output="sos") for f in cutoffs]
        profiles = pulse_profiles(src, mix.pulse_hz, filters, groove)
        pad = sr // 4
        for start in range(0, len(src), sr * 12):
            size = min(len(src) - start, sr * 12)
            left = min(start, pad)
            src.seek(start - left)
            block = src.read(left + size + pad)
            t = (start + np.arange(size)) / sr
            phase = (t * mix.pulse_hz) % 1
            ramp = np.minimum(t / 10, 1)
            result = np.zeros((size, 2))
            for part, curve in zip(bands(block, filters), profiles):
                db = np.interp(phase, (np.arange(len(curve)) + .5) / len(curve), curve, period=1)
                result += part[left:left + size] * (10 ** (db * ramp / 20))[:, None]
            yield result


def master(mix, dest, web):
    info = sf.info(mix.source)
    outputs = [dest / (mix.source.stem + ".flac")]
    if mix.source.name.startswith("acoustic-"):
        outputs.append(web / mix.source.name)
    with tempfile.TemporaryDirectory(dir=dest) as scratch:
        raw = Path(scratch) / "processed.wav"
        args = [*FFMPEG, "-v", "error", "-f", "f32le", "-ac", "2", "-ar", str(info.samplerate),
                "-i", "pipe:0", "-af", mix.eq, "-c:a", "pcm_f32le", str(raw)]
        with subprocess.Popen(args, stdin=subprocess.PIPE) as proc:
            for block in edited_blocks(mix):
                proc.stdin.write(block.astype("<f4").tobytes())
            proc.stdin.close()
            if proc.wait():
                raise RuntimeError(f"EQ failed for {mix.source}")

        loudness, peak, _ = meter(raw)
        gain = min(mix.target - loudness, -3.5 - peak)
        for out in outputs:
            out.parent.mkdir(exist_ok=True, parents=True)
            if out.resolve() == mix.source.resolve():
                raise ValueError("The output path must be separate from the source")
            tmp = Path(scratch) / out.name
            codec = (["-c:a", "libmp3lame", "-q:a", "1"] if out.suffix == ".mp3"
                     else ["-c:a", "flac", "-sample_fmt", "s16"])
            if out.suffix == ".flac":
                for key, value in tags(mix).items():
                    codec.extend(["-metadata", f"{key}={value}"])
            subprocess.run([*FFMPEG, "-v", "error", "-i", str(raw), "-af", f"volume={gain:.3f}dB",
                            *codec, str(tmp)], check=True)
            result = sf.info(tmp)
            if (info.frames, info.channels, info.samplerate) != (result.frames, result.channels, result.samplerate):
                raise ValueError(f"Duration or channel change in {out}")
            measured = meter(tmp)
            if abs(measured[0] - mix.target) > .4 or measured[1] > -2:
                raise ValueError(f"Unexpected level for {out}: {measured}")
            tmp.replace(out)
            print(out, measured, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stems", nargs="*", help="Only process the named source stems")
    parser.add_argument("--dest", type=Path, default=ROOT / "masters")
    parser.add_argument("--web", type=Path, default=ROOT / "audio/mix")
    args = parser.parse_args()
    unknown = set(args.stems) - {m.source.stem for m in MIXES}
    if unknown:
        parser.error(f"Unknown recording(s): {sorted(unknown)}")
    args.dest.mkdir(exist_ok=True, parents=True)
    for track in MIXES:
        if not args.stems or track.source.stem in args.stems:
            master(track, args.dest, args.web)
    playlists(args.dest)
