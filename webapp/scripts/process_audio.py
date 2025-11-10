import argparse
import contextlib
import io
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from basic_pitch.inference import predict
from music21 import converter


SUPPORTED_STEMS = {
    "vocals": "Вокал",
    "piano": "Фортепиано/клавишные",
    "bass": "Бас",
    "guitar": "Гитара",
    "drums": "Ударные/перкуссия",
    "other": "Другие инструменты",
}


def download_source(source: str, target_dir: Path) -> Path:
    target_dir.mkdir(parents=True, exist_ok=True)
    if source.lower().startswith(("http://", "https://")):
        if "youtube.com" in source or "youtu.be" in source:
            output_path = target_dir / "input_audio.wav"
            command = [
                "yt-dlp",
                "--extract-audio",
                "--audio-format",
                "wav",
                "--audio-quality",
                "0",
                "-o",
                str(target_dir / "download.%(ext)s"),
                source,
            ]
            subprocess.run(command, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            candidates = list(target_dir.glob("download.*"))
            if not candidates:
                raise RuntimeError("Не удалось скачать аудио с YouTube.")
            downloaded = candidates[0]
            if downloaded.suffix != ".wav":
                subprocess.run(
                    ["ffmpeg", "-y", "-i", str(downloaded), str(output_path)],
                    check=True,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                )
                downloaded.unlink(missing_ok=True)
            else:
                downloaded.rename(output_path)
            return output_path
        else:
            temp_file = target_dir / "remote_input"
            subprocess.run(
                ["curl", "-L", source, "-o", str(temp_file)],
                check=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            if temp_file.suffix.lower() not in {".mp3", ".wav", ".flac", ".ogg", ".m4a"}:
                raise RuntimeError("Неизвестный формат входного файла.")
            if temp_file.suffix.lower() == ".wav":
                return temp_file
            wav_path = target_dir / "input_audio.wav"
            subprocess.run(
                ["ffmpeg", "-y", "-i", str(temp_file), str(wav_path)],
                check=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            temp_file.unlink(missing_ok=True)
            return wav_path
    else:
        source_path = Path(source)
        if not source_path.exists():
            raise RuntimeError("Файл не найден.")
        if source_path.suffix.lower() != ".wav":
            wav_path = target_dir / "input_audio.wav"
            subprocess.run(
                ["ffmpeg", "-y", "-i", str(source_path), str(wav_path)],
                check=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            return wav_path
        return source_path


def separate_stems(audio_path: Path, working_dir: Path) -> Path:
    output_dir = working_dir / "stems"
    output_dir.mkdir(parents=True, exist_ok=True)
    command = [
        "demucs",
        "-n",
        "htdemucs_6s",
        "-o",
        str(output_dir),
        str(audio_path),
    ]
    subprocess.run(command, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    model_dir = next(output_dir.glob("*"))
    if model_dir.is_dir():
        track_folder = next(model_dir.glob("*"))
        return track_folder
    return model_dir


def generate_musicxml(midi_path: Path, xml_path: Path) -> None:
    stream = converter.parse(str(midi_path))
    stream.write("musicxml", fp=str(xml_path))


def process_stem(stem_path: Path, stem_key: str, output_dir: Path) -> dict:
    stem_output_dir = output_dir / stem_key
    stem_output_dir.mkdir(parents=True, exist_ok=True)

    with contextlib.redirect_stdout(io.StringIO()):
        _, midi_data, note_events = predict(
            stem_path,
            onset_threshold=0.3,
            frame_threshold=0.2,
            minimum_note_length=30.0,
        )

    midi_path = stem_output_dir / f"{stem_key}.mid"
    midi_data.write(str(midi_path))

    xml_path = stem_output_dir / f"{stem_key}.musicxml"
    generate_musicxml(midi_path, xml_path)
    events = []
    for item in note_events:
        start_time, end_time, pitch, amplitude = item[:4]
        events.append(
            {
                "pitch": int(pitch),
                "start": round(float(start_time), 4),
                "end": round(float(end_time), 4),
                "velocity": int(min(max(amplitude * 127, 1), 127)),
            }
        )

    return {
        "stem": stem_key,
        "title": SUPPORTED_STEMS.get(stem_key, "неопознанный инструмент"),
        "midi_path": str(midi_path),
        "musicxml_path": str(xml_path),
        "note_events": events,
        "has_notes": len(events) > 0,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", required=True)
    parser.add_argument("--workdir", default=None)
    args = parser.parse_args()

    cleanup_required = args.workdir is None
    base_dir = Path(args.workdir) if args.workdir else Path(tempfile.mkdtemp())
    base_dir.mkdir(parents=True, exist_ok=True)

    try:
        audio_path = download_source(args.source, base_dir / "download")
        stems_dir = separate_stems(audio_path, base_dir)
        output_dir = base_dir / "outputs"
        output_dir.mkdir(parents=True, exist_ok=True)

        results = []
        for stem_name, human_title in SUPPORTED_STEMS.items():
            stem_file = stems_dir / f"{stem_name}.wav"
            if not stem_file.exists():
                results.append(
                    {
                        "stem": stem_name,
                        "title": human_title,
                        "note_events": [],
                        "midi_path": None,
                        "musicxml_path": None,
                        "has_notes": False,
                    }
                )
                continue
            try:
                result = process_stem(stem_file, stem_name, output_dir)
                results.append(result)
            except Exception:
                results.append(
                    {
                        "stem": stem_name,
                        "title": human_title,
                        "note_events": [],
                        "midi_path": None,
                        "musicxml_path": None,
                        "has_notes": False,
                    }
                )

        payload = {"tracks": results}
        print(json.dumps(payload, ensure_ascii=False))
    except Exception as exc:
        error_payload = {"error": str(exc)}
        print(json.dumps(error_payload, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
    finally:
        if cleanup_required:
            shutil.rmtree(base_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
