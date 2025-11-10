"use client";

import { FormEvent, useState } from "react";
import { TrackCard, TrackData } from "@/components/TrackCard";

type Mode = "url" | "file";

type ApiTrack = {
  stem: string;
  title: string;
  noteEvents: TrackData["noteEvents"];
  hasNotes: boolean;
  midi?: TrackData["midi"];
  musicXml?: TrackData["musicXml"];
};

type ApiResponse = {
  tracks: ApiTrack[];
};

export default function Home() {
  const [mode, setMode] = useState<Mode>("url");
  const [sourceUrl, setSourceUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tracks, setTracks] = useState<TrackData[]>([]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (mode === "url" && !sourceUrl.trim()) {
      setError("Введите ссылку на YouTube или аудиофайл.");
      return;
    }

    if (mode === "file" && !file) {
      setError("Добавьте MP3 или WAV файл.");
      return;
    }

    try {
      setLoading(true);
      setTracks([]);

      let response: Response;

      if (mode === "file" && file) {
        const formData = new FormData();
        formData.append("file", file);
        response = await fetch("/api/analyze", {
          method: "POST",
          body: formData,
        });
      } else {
        response = await fetch("/api/analyze", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ sourceUrl }),
        });
      }

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error ?? "Не удалось обработать аудио.");
      }

      const payload = (await response.json()) as ApiResponse;
      const normalized: TrackData[] = payload.tracks.map((track) => ({
        stem: track.stem,
        title: track.title,
        noteEvents: track.noteEvents,
        hasNotes: track.hasNotes,
        midi: track.midi,
        musicXml: track.musicXml,
      }));
      setTracks(normalized);
    } catch (apiError) {
      setError(
        apiError instanceof Error ? apiError.message : "Ошибка обработки.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-20 font-sans">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10 lg:flex-row lg:items-center">
          <div className="flex-1">
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-emerald-500">
              Agentic Audio Lab
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-slate-900 md:text-5xl">
              Расшифровка и нотирование музыкальных треков
            </h1>
            <p className="mt-4 max-w-2xl text-base text-slate-600">
              Загрузите MP3/WAV файл или укажите ссылку на YouTube. Мы отделим
              каждый инструмент, восстановим последовательность нот и создадим
              ноты, готовые к экспорту в MIDI, MusicXML и PDF.
            </p>
          </div>
          <div className="rounded-3xl border border-slate-200 bg-slate-900/90 px-6 py-5 text-sm text-slate-100 shadow-lg">
            <p className="font-medium uppercase tracking-[0.2em] text-emerald-300">
              Поддерживаемые дорожки
            </p>
            <ul className="mt-3 space-y-1 text-slate-200">
              <li>• Вокал</li>
              <li>• Фортепиано / клавишные</li>
              <li>• Бас</li>
              <li>• Гитара</li>
              <li>• Ударные / перкуссия</li>
              <li>• Другие инструменты</li>
            </ul>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 pb-16">
        <form
          onSubmit={handleSubmit}
          className="mt-10 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
        >
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setMode("url")}
              className={`rounded-full px-5 py-2 text-sm font-medium transition ${
                mode === "url"
                  ? "bg-slate-900 text-white"
                  : "border border-slate-300 text-slate-600 hover:border-slate-500"
              }`}
            >
              Ссылка на YouTube / MP3
            </button>
            <button
              type="button"
              onClick={() => setMode("file")}
              className={`rounded-full px-5 py-2 text-sm font-medium transition ${
                mode === "file"
                  ? "bg-slate-900 text-white"
                  : "border border-slate-300 text-slate-600 hover:border-slate-500"
              }`}
            >
              Загрузка файла
            </button>
          </div>

          {mode === "url" ? (
            <div className="mt-6">
              <label className="text-sm font-medium text-slate-700">
                Ссылка на источник
              </label>
              <input
                type="url"
                value={sourceUrl}
                onChange={(event) => setSourceUrl(event.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 text-base shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
              />
            </div>
          ) : (
            <div className="mt-6">
              <label className="text-sm font-medium text-slate-700">
                MP3 / WAV файл
              </label>
              <input
                type="file"
                accept=".mp3,.wav,.flac,.ogg,.m4a"
                onChange={(event) => {
                  const nextFile = event.target.files?.[0];
                  setFile(nextFile ?? null);
                }}
                className="mt-2 w-full rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-base text-slate-600 file:mr-4 file:rounded-full file:border-0 file:bg-slate-900 file:px-4 file:py-2 file:text-sm file:font-medium file:text-white"
              />
            </div>
          )}

          <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-slate-500">
              Точность высоты и ритма зависит от качества записи и наличия шума.
            </div>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center justify-center gap-2 rounded-full bg-emerald-500 px-6 py-3 text-sm font-semibold text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                  Анализируем...
                </>
              ) : (
                "Запустить анализ"
              )}
            </button>
          </div>

          {error ? (
            <p className="mt-4 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </p>
          ) : null}
        </form>

        <div className="mt-10 space-y-10">
          {tracks.map((track) => (
            <TrackCard key={track.stem} track={track} />
          ))}
          {!loading && !tracks.length && !error ? (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white/80 p-10 text-center text-slate-500">
              <p className="text-base font-medium text-slate-600">
                Результаты появятся здесь после обработки аудио.
              </p>
              <p className="mt-2 text-sm text-slate-500">
                Мы игнорируем фоновый шум и автоматически отмечаем неопознанные
                инструменты.
              </p>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
