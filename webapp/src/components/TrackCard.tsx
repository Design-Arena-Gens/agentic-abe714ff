"use client";

import { useEffect, useMemo, useRef } from "react";
import { Factory, Renderer } from "vexflow";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";

export type NoteEvent = {
  pitch: number;
  start: number;
  end: number;
  velocity: number;
};

export type TrackData = {
  stem: string;
  title: string;
  hasNotes: boolean;
  noteEvents: NoteEvent[];
  midi?: {
    filename: string;
    base64: string;
  };
  musicXml?: {
    filename: string;
    content: string;
  };
};

const TEMPO = 120; // beats per minute assumption

const DURATION_MAP = [
  { name: "w", beats: 4 },
  { name: "h", beats: 2 },
  { name: "q", beats: 1 },
  { name: "8", beats: 0.5 },
  { name: "16", beats: 0.25 },
];

const MIDI_NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
];

function midiToNoteKey(pitch: number) {
  const octave = Math.floor(pitch / 12) - 1;
  const note = MIDI_NOTE_NAMES[pitch % 12];
  return `${note}/${octave}`;
}

function secondsToBeats(duration: number) {
  const beatsPerSecond = TEMPO / 60;
  return duration * beatsPerSecond;
}

function quantizeBeats(beats: number) {
  let best = DURATION_MAP[DURATION_MAP.length - 1];
  let minDiff = Number.POSITIVE_INFINITY;
  for (const candidate of DURATION_MAP) {
    const diff = Math.abs(candidate.beats - beats);
    if (diff < minDiff) {
      minDiff = diff;
      best = candidate;
    }
  }
  return best.name;
}

function buildMeasures(events: NoteEvent[]) {
  if (!events.length) {
    return [["b4/q"]];
  }
  const measures: string[][] = [];
  let current: string[] = [];
  let beatsAccum = 0;
  const beatsPerMeasure = 4;

  const sorted = [...events].sort((a, b) => a.start - b.start);

  for (const event of sorted) {
    const durationSeconds = event.end - event.start;
    const beats = secondsToBeats(durationSeconds);
    const duration = quantizeBeats(beats);
    const key = midiToNoteKey(event.pitch);
    current.push(`${key}/${duration}`);
    beatsAccum += beats;
    if (beatsAccum >= beatsPerMeasure) {
      measures.push(current);
      current = [];
      beatsAccum = 0;
    }
  }

  if (current.length) {
    measures.push(current);
  }

  return measures;
}

function downloadFile(filename: string, data: BlobPart | BlobPart[], type: string) {
  const blob = new Blob(Array.isArray(data) ? data : [data], { type });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(link.href);
}

type TrackCardProps = {
  track: TrackData;
};

export function TrackCard({ track }: TrackCardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const measures = useMemo(
    () => buildMeasures(track.noteEvents),
    [track.noteEvents],
  );

  useEffect(() => {
    if (!containerRef.current) return;
    containerRef.current.innerHTML = "";

    const width = 800;
    const height = Math.max(measures.length, 1) * 120;
    const elementId = `staff-${track.stem}`;
    containerRef.current.id = elementId;
    const factory = new Factory({
      renderer: {
        elementId,
        width,
        height,
        backend: Renderer.Backends.SVG,
      },
    });
    const score = factory.EasyScore();

    measures.forEach((measureNotes, idx) => {
      const system = factory.System({
        x: 10,
        y: 40 + idx * 110,
        width: width - 40,
        spaceBetweenStaves: 10,
      });
      const notation = measureNotes.join(", ");
      const voice = score.voice(score.notes(notation), {
        time: "4/4",
      });
      system.addStave({
        voices: [voice],
      }).addClef("treble");
    });

    factory.draw();
  }, [measures, track.stem]);

  const handleMidiDownload = () => {
    if (!track.midi) return;
    const bytes = base64ToUint8Array(track.midi.base64);
    downloadFile(track.midi.filename, bytes, "audio/midi");
  };

  const handleMusicXmlDownload = () => {
    if (!track.musicXml) return;
    downloadFile(track.musicXml.filename, track.musicXml.content, "application/xml");
  };

  const handlePdfExport = async () => {
    if (!containerRef.current) return;
    const canvas = await html2canvas(containerRef.current, {
      backgroundColor: "#ffffff",
      scale: 2,
    });
    const imageData = canvas.toDataURL("image/png");
    const pdf = new jsPDF({
      orientation: canvas.width >= canvas.height ? "landscape" : "portrait",
      unit: "pt",
      format: [canvas.width, canvas.height],
    });
    pdf.addImage(imageData, "PNG", 0, 0, canvas.width, canvas.height);
    pdf.save(`${track.stem}.pdf`);
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {track.title}
          </h2>
          <p className="text-sm text-slate-500">
            {track.hasNotes
              ? "Нотная расшифровка построена автоматически."
              : "Ноты не распознаны или инструмент отсутствует."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {track.midi ? (
            <button
              onClick={handleMidiDownload}
              className="rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700"
            >
              Скачать MIDI
            </button>
          ) : null}
          {track.musicXml ? (
            <button
              onClick={handleMusicXmlDownload}
              className="rounded-full border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-500"
            >
              Скачать MusicXML
            </button>
          ) : null}
          <button
            onClick={handlePdfExport}
            className="rounded-full border border-emerald-400 px-4 py-2 text-sm font-medium text-emerald-600 transition hover:bg-emerald-50"
          >
            Экспорт PDF
          </button>
        </div>
      </div>
      <div
        ref={containerRef}
        className="overflow-auto rounded-lg border border-slate-100 bg-slate-50 p-4"
      />
    </section>
  );
}
function base64ToUint8Array(base64: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
