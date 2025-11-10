import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { spawn } from "child_process";

type StemResult = {
  stem: string;
  title: string;
  note_events: {
    pitch: number;
    start: number;
    end: number;
    velocity: number;
  }[];
  midi_path: string | null;
  musicxml_path: string | null;
  has_notes: boolean;
};

type PythonResponse = {
  tracks: StemResult[];
};

const PY_SCRIPT = path.join(process.cwd(), "scripts", "process_audio.py");

async function runPython(sourceUrl: string, workingDir: string) {
  const pythonBin = process.env.PYTHON_EXECUTABLE ?? "python3";
  return new Promise<PythonResponse>((resolve, reject) => {
    const proc = spawn(
      pythonBin,
      [PY_SCRIPT, "--source", sourceUrl, "--workdir", workingDir],
      {
        cwd: workingDir,
        env: {
          ...process.env,
          PYTHONUNBUFFERED: "1",
        },
      },
    );

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr || `Python exited with code ${code}`));
        return;
      }
      try {
        const parsed: PythonResponse = JSON.parse(stdout.trim());
        resolve(parsed);
      } catch (error) {
        reject(
          new Error(
            `Не удалось обработать ответ скрипта. ${error instanceof Error ? error.message : ""}`,
          ),
        );
      }
    });
  });
}

async function serializeTrack(track: StemResult) {
  const base: Record<string, unknown> = {
    stem: track.stem,
    title: track.title,
    noteEvents: track.note_events,
    hasNotes: track.has_notes,
  };

  if (track.midi_path) {
    const midiBuffer = await fs.readFile(track.midi_path);
    base.midi = {
      filename: `${track.stem}.mid`,
      base64: midiBuffer.toString("base64"),
    };
  }

  if (track.musicxml_path) {
    const xmlBuffer = await fs.readFile(track.musicxml_path, "utf8");
    base.musicXml = {
      filename: `${track.stem}.musicxml`,
      content: xmlBuffer,
    };
  }

  return base;
}

export async function POST(request: Request) {
  try {
    const workingDir = await fs.mkdtemp(path.join(os.tmpdir(), "analyze-"));
    try {
      const contentType = request.headers.get("content-type") ?? "";
      let sourceArg: string | null = null;

      if (contentType.includes("multipart/form-data")) {
        const formData = await request.formData();
        const file = formData.get("file");
        if (!file || typeof file === "string") {
          return NextResponse.json(
            { error: "Файл не найден в запросе." },
            { status: 400 },
          );
        }

        const arrayBuffer = await file.arrayBuffer();
        const originalName = "name" in file && file.name ? file.name : "upload";
        const safeName = originalName.replace(/[^a-zA-Z0-9.\-_]/g, "_");
        const finalName = safeName || "upload.wav";
        const filePath = path.join(workingDir, finalName);
        await fs.writeFile(filePath, Buffer.from(arrayBuffer));
        sourceArg = filePath;
      } else if (contentType.includes("application/json") || !contentType) {
        const body = await request.json();
        if (body?.sourceUrl && typeof body.sourceUrl === "string") {
          sourceArg = body.sourceUrl;
        }
      }

      if (!sourceArg) {
        return NextResponse.json(
          { error: "Укажите ссылку или загрузите файл с аудио." },
          { status: 400 },
        );
      }

      const pythonResult = await runPython(sourceArg, workingDir);
      const serialized = await Promise.all(
        pythonResult.tracks.map((track) => serializeTrack(track)),
      );
      return NextResponse.json({ tracks: serialized });
    } finally {
      await fs.rm(workingDir, { recursive: true, force: true });
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Неожиданная ошибка обработки.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
