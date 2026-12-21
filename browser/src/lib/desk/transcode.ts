import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";

let engine: Promise<FFmpeg> | null = null;

function ffmpeg() {
  if (!engine) {
    const instance = new FFmpeg();
    engine = (async () => {
      try {
        await instance.load({
          coreURL: await toBlobURL(coreURL, "text/javascript"),
          wasmURL: await toBlobURL(wasmURL, "application/wasm"),
        });
        return instance;
      } catch (error) {
        engine = null;
        throw error;
      }
    })();
  }
  return engine;
}

export async function transcodeToMp4(file: File, onProgress?: (ratio: number) => void) {
  const ff = await ffmpeg();
  const ext = (file.name.match(/\.([a-z0-9]{1,5})$/i)?.[1] || "mov").toLowerCase();
  const input = `source.${ext}`;
  const output = "playable.mp4";
  let progress = 0;
  const onRatio = ({ progress: ratio }: { progress: number }) => {
    if (!Number.isFinite(ratio)) return;
    progress = Math.max(progress, Math.min(0.99, ratio));
    onProgress?.(progress);
  };
  ff.on("progress", onRatio);
  try {
    await ff.writeFile(input, await fetchFile(file));
    const code = await ff.exec([
      "-i",
      input,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0?",
      "-vf",
      "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "23",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      output,
    ]);
    if (code !== 0) throw new Error("The video could not be converted.");
    const data = await ff.readFile(output);
    const bytes = data instanceof Uint8Array ? data.slice() : new TextEncoder().encode(String(data));
    onProgress?.(1);
    return new Blob([bytes], { type: "video/mp4" });
  } finally {
    ff.off("progress", onRatio);
    await ff.deleteFile(input).catch(() => undefined);
    await ff.deleteFile(output).catch(() => undefined);
  }
}
