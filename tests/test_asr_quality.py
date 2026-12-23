"""Локальное сравнение ASR на одних и тех же записях, без API и базы данных."""
import argparse
import gc
import json
import re
import time
from importlib.metadata import version
from pathlib import Path

from app.services.asr import recognize

EXTENSIONS = {'.wav', '.m4a', '.mp3', '.ogg', '.webm', '.flac', '.aac', '.mp4', '.opus'}


def words(text):
    return re.findall(r'\w+', text.casefold().replace('ё', 'е'))


def distance(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        new = [i]
        for j, y in enumerate(b, 1):
            new.append(min(row[j] + 1, new[-1] + 1, row[j-1] + (x != y)))
        row = new
    return row[-1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('audio', type=Path, help='Аудиофайл или папка с записями')
    parser.add_argument('--medium', action='store_true', help='Дополнительно сравнить Medium + контекст')
    parser.add_argument('--output', type=Path, default=Path('artifacts/accuracy/asr-quality.json'))
    args = parser.parse_args()
    files = sorted(p for p in args.audio.iterdir() if p.is_file() and p.suffix.lower() in EXTENSIONS) if args.audio.is_dir() else [args.audio]
    if not files or any(not p.is_file() or p.suffix.lower() not in EXTENSIONS for p in files):
        parser.error('Укажите существующий аудиофайл или папку с аудиозаписями')
    from faster_whisper import WhisperModel
    packages = ['faster-whisper', 'ctranslate2', 'av', 'numpy', 'onnxruntime', 'tokenizers', 'huggingface-hub']
    results = {'versions': {p: version(p) for p in packages}, 'profiles': {}}
    groups = [('small', ['baseline', 'context'])]
    if args.medium:
        groups.append(('medium', ['context']))
    for size, profiles in groups:
        print(f'\nLoading {size} ...', flush=True)
        model = WhisperModel(size, device='cpu', compute_type='int8')
        for profile in profiles:
            label = f'{size}-{profile}'
            rows = []
            print(f'\n===== {label} =====', flush=True)
            for path in files:
                sidecar = path.with_suffix('.txt')
                reference = sidecar.read_text(encoding='utf-8-sig').strip() if sidecar.exists() else None
                row = {'file': path.name, 'reference': reference}
                start = time.perf_counter()
                try:
                    text, duration = recognize(model, path.read_bytes(), profile)
                    row.update(text=text, duration_seconds=round(duration, 3))
                    if reference is not None and words(reference):
                        row['word_errors'] = distance(words(reference), words(text))
                        row['reference_words'] = len(words(reference))
                        row['wer_percent'] = round(100 * row['word_errors'] / row['reference_words'], 2)
                except Exception as exc:
                    row['error'] = f'{type(exc).__name__}: {exc}'
                row['seconds'] = round(time.perf_counter() - start, 3)
                rows.append(row)
                print(json.dumps(row, ensure_ascii=False), flush=True)
            scored = [r for r in rows if 'word_errors' in r]
            total_words = sum(r['reference_words'] for r in scored)
            results['profiles'][label] = {
                'files': rows,
                'errors': sum('error' in r for r in rows),
                'empty_transcripts': sum(r.get('text') == '' for r in rows),
                'scored_files': len(scored),
                'corpus_wer_percent': round(100 * sum(r['word_errors'] for r in scored) / total_words, 2) if total_words else None,
            }
        del model
        gc.collect()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
    print('\nSaved:', args.output)


if __name__ == '__main__':
    main()
