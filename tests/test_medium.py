
import json
import time
from pathlib import Path

from faster_whisper import WhisperModel


AUDIO_DIR = Path("test_audio")
OUTPUT = Path("artifacts/accuracy/medium-comparison.json")

EXTENSIONS = {
    ".m4a", ".wav", ".mp3",
    ".webm", ".ogg", ".flac", ".aac"
}

print("Loading Whisper Medium...")

model = WhisperModel(
    "medium",
    device="cpu",
    compute_type="int8",
)

profiles = {
    "medium-baseline": {
        "vad_filter": False,
    },
    "medium-vad": {
        "vad_filter": True,
    },
}

files = sorted(
    path for path in AUDIO_DIR.iterdir()
    if path.suffix.lower() in EXTENSIONS
)

results = {}

for profile, options in profiles.items():
    print(f"\n===== {profile} =====")

    results[profile] = []

    for audio in files:
        start = time.perf_counter()

        segments, info = model.transcribe(
            str(audio),
            language="ru",
            beam_size=5,
            **options,
        )

        segments = list(segments)

        text = "".join(
            segment.text for segment in segments
        ).strip()

        elapsed = time.perf_counter() - start

        result = {
            "file": audio.name,
            "text": text,
            "duration_seconds": round(info.duration, 3),
            "seconds": round(elapsed, 3),
            "segments": [
                {
                    "text": segment.text,
                    "avg_logprob": segment.avg_logprob,
                    "no_speech_prob": segment.no_speech_prob,
                }
                for segment in segments
            ],
        }

        results[profile].append(result)

        print(json.dumps(
            result,
            ensure_ascii=False,
        ))

OUTPUT.parent.mkdir(
    parents=True,
    exist_ok=True,
)

OUTPUT.write_text(
    json.dumps(
        results,
        ensure_ascii=False,
        indent=2,
    ),
    encoding="utf-8",
)

print(f"\nSaved: {OUTPUT}")
