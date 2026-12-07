"""Takes the guitar out of a recording, leaving the band to play along with.

Run through `npm run separate -- <file>`, which uses the Python environment
made by `npm run separate:setup`. Demucs (htdemucs_6s) splits the song into
drums, bass, other, vocals, guitar and piano; everything but the guitar is
mixed back together. Audio is read and written through ffmpeg, so any format
ffmpeg knows works, and the result has exactly the length and timing of the
original: a recording lined up in RiffMaster stays lined up.
"""

import argparse
import os
import subprocess
import sys

import numpy as np
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model

MODEL = "htdemucs_6s"


def read_audio(path: str, rate: int) -> torch.Tensor:
    """The file as two channels of float samples at `rate`."""
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "2", "-ar", str(rate), "-"],
        check=True,
        capture_output=True,
    ).stdout
    samples = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).T.copy()
    return torch.from_numpy(samples)


def write_audio(path: str, audio: torch.Tensor, rate: int) -> None:
    """Writes two channels of float samples, encoded by the file's extension."""
    extension = os.path.splitext(path)[1].lower()
    codec = {
        ".mp3": ["-c:a", "libmp3lame", "-b:a", "256k"],
        ".m4a": ["-c:a", "aac", "-b:a", "256k"],
        ".flac": ["-c:a", "flac"],
        ".wav": ["-c:a", "pcm_s16le"],
        ".ogg": ["-c:a", "libopus", "-b:a", "192k"],
        ".opus": ["-c:a", "libopus", "-b:a", "192k"],
    }.get(extension)
    if codec is None:
        sys.exit(f"Cannot write {extension or 'files without an extension'}: use .mp3, .m4a, .flac, .wav or .ogg")
    data = audio.T.contiguous().numpy().astype(np.float32).tobytes()
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ac", "2", "-ar", str(rate), "-i", "-", *codec, path],
        input=data,
        check=True,
    )


def graphics_card() -> str:
    """'cuda' when there is a graphics card PyTorch can run on, else 'cpu'."""
    if not torch.cuda.is_available():
        return "cpu"
    major, minor = torch.cuda.get_device_capability(0)
    name = torch.cuda.get_device_name(0)
    # A build without kernels for the card loads, and fails only when used.
    # Kernels for an older card of the same generation (sm_60 for a 6.1) run on it.
    built = [arch.split("_")[1] for arch in torch.cuda.get_arch_list() if arch.startswith("sm_")]
    if not any(len(code) >= 2 and int(code[:-1]) == major and int(code[-1]) <= minor for code in built):
        print(f"This PyTorch cannot run on the {name}: using the processor. `npm run separate:setup` installs the build for it.", file=sys.stderr)
        return "cpu"
    print(f"Using the {name}", file=sys.stderr)
    return "cuda"


def main() -> None:
    parser = argparse.ArgumentParser(description="Take the guitar out of a recording.")
    parser.add_argument("input")
    parser.add_argument("output")
    parser.add_argument("--guitar", help="also write the guitar on its own to this file")
    parser.add_argument("--shifts", type=int, default=1, help="passes with the sound shifted a little, averaged: better, and that many times slower")
    parser.add_argument("--cpu", action="store_true", help="use the processor even when there is a graphics card")
    args = parser.parse_args()

    torch.set_num_threads(os.cpu_count() or 1)
    device = "cpu" if args.cpu else graphics_card()
    model = get_model(MODEL)
    model.eval()
    rate = model.samplerate
    print(f"Reading {args.input}", file=sys.stderr)
    mix = read_audio(args.input, rate)
    if mix.shape[1] == 0:
        sys.exit("The file has no sound.")
    # The model expects sound of a steady level; the stems are scaled back afterwards.
    reference = mix.mean(0)
    mean, std = reference.mean(), reference.std() + 1e-8
    def separate(on: str) -> torch.Tensor:
        with torch.no_grad():
            return apply_model(model, ((mix - mean) / std)[None], device=on, shifts=args.shifts, split=True, overlap=0.25, progress=True)[0].cpu()

    try:
        stems = separate(device)
    except torch.OutOfMemoryError:
        if device == "cpu":
            raise
        print("The graphics card ran out of memory: going on with the processor.", file=sys.stderr)
        model.cpu()
        torch.cuda.empty_cache()
        stems = separate("cpu")
    stems = stems * std + mean
    names = list(model.sources)
    guitar = names.index("guitar")
    band = sum(stems[i] for i in range(len(names)) if i != guitar)
    # Kept from clipping, all of it by the same amount so nothing else changes.
    peak = float(band.abs().max())
    if peak > 0.999:
        band = band * (0.999 / peak)
    write_audio(args.output, band, rate)
    print(f"Wrote {args.output}", file=sys.stderr)
    if args.guitar:
        write_audio(args.guitar, stems[guitar], rate)
        print(f"Wrote {args.guitar}", file=sys.stderr)


if __name__ == "__main__":
    main()
