import { SidePanel } from "@/components/desk/side-panel";
import { Stage } from "@/components/desk/stage";
import { TakeDriver } from "@/components/desk/take-driver";
import { Timeline } from "@/components/desk/timeline";
import { ToolRail } from "@/components/desk/tool-rail";
import { Transport } from "@/components/desk/transport";
import { Button } from "@/components/ui/button";
import { clearExportError, exportVoiceNote, useExportStatus } from "@/lib/desk/export-take";
import { makePracticeClip } from "@/lib/desk/practice";
import { probeVideo } from "@/lib/desk/probe";
import { followSecondary, setPlaybackRate, stepFrames, togglePlay, toggleRecording } from "@/lib/desk/player";
import { cancelLoop, clock, draft, requestRepaint, setFollow } from "@/lib/desk/runtime";
import { useDesk } from "@/lib/desk/store";
import { RATES } from "@/lib/desk/types";
import * as Dialog from "@radix-ui/react-dialog";
import { CircleHelp, Download, Mic } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const SHORTCUTS = [
  ["Space", "Play or pause"],
  ["Left / Right", "One frame"],
  ["Shift + arrows", "Ten frames"],
  ["M", "Mark this frame"],
  ["[ ]", "Slower or faster"],
  ["Ctrl/Cmd + Z", "Undo"],
];

export function ReviewDesk() {
  const hydrate = useDesk((state) => state.hydrate);
  const ready = useDesk((state) => state.ready);
  const recording = useDesk((state) => state.recording);
  const primaryId = useDesk((state) => state.primaryId);
  const micMessage = useDesk((state) => state.micMessage);
  const quotaMessage = useDesk((state) => state.quotaMessage);
  const setMicMessage = useDesk((state) => state.setMicMessage);
  const addBookmark = useDesk((state) => state.addBookmark);
  const undo = useDesk((state) => state.undo);
  const redo = useDesk((state) => state.redo);
  const rate = useDesk((state) => state.rate);
  const takes = useDesk((state) => state.takes);
  const exportStatus = useExportStatus();
  const latestTake = takes.filter((take) => take.clipId === primaryId).at(-1) ?? null;
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [convertNote, setConvertNote] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
    setFollow(followSecondary);
    return () => {
      setFollow(null);
      cancelLoop();
    };
  }, [hydrate]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      if (event.key === " ") {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        stepFrames(event.shiftKey ? -10 : -1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        stepFrames(event.shiftKey ? 10 : 1);
      } else if (event.key === "m" || event.key === "M") {
        if (!primaryId) return;
        addBookmark({ id: crypto.randomUUID(), clipId: primaryId, t: clock.primary, label: "Mark" });
      } else if (event.key === "[") {
        const index = RATES.findIndex((value) => value === rate);
        setPlaybackRate(RATES[Math.max(0, index - 1)] ?? RATES[0]);
      } else if (event.key === "]") {
        const index = RATES.findIndex((value) => value === rate);
        setPlaybackRate(RATES[Math.min(RATES.length - 1, index + 1)] ?? RATES[RATES.length - 1]);
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (event.key === "Escape") {
        draft.current = null;
        requestRepaint();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addBookmark, primaryId, rate, redo, undo]);

  async function importFiles(list: FileList | File[]) {
    const files = [...list].filter((file) => file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v|mkv|ogg|hevc)$/i.test(file.name));
    if (files.length === 0) {
      setImportError("Choose a video file.");
      return;
    }
    setImportError(null);
    setBusy(true);
    try {
      for (const file of files) {
        let url = URL.createObjectURL(file);
        let stored: Blob = file;
        let name = file.name.replace(/\.[^.]+$/, "") || "Clip";
        try {
          setConvertNote(`Checking ${file.name}…`);
          let meta = await probeVideo(url, 0, 3000).catch(() => null);
          if (!meta) {
            URL.revokeObjectURL(url);
            setConvertNote(`Converting ${file.name} so it can play…`);
            const { transcodeToMp4 } = await import("@/lib/desk/transcode");
            const blob = await transcodeToMp4(file, (ratio) => {
              setConvertNote(`Converting ${file.name}… ${Math.round(ratio * 100)}%`);
            });
            stored = blob;
            name = `${name} (playable)`;
            url = URL.createObjectURL(blob);
            meta = await readableVideo(url);
          }
          if (!meta) throw new Error("unreadable");
          useDesk.getState().addClip(
            {
              id: crypto.randomUUID(),
              name,
              url,
              duration: meta.duration || 0,
              width: meta.width,
              height: meta.height,
              fps: 30,
              createdAt: Date.now(),
            },
            stored,
          );
        } catch {
          URL.revokeObjectURL(url);
          setImportError("That video could not be opened. A very large HEVC file may be too big to convert in the browser.");
        } finally {
          setConvertNote(null);
        }
      }
    } finally {
      setBusy(false);
      setConvertNote(null);
    }
  }

  function readableVideo(url: string) {
    return probeVideo(url, 0).catch(() => null);
  }

  async function loadPractice() {
    setBusy(true);
    setImportError(null);
    let url: string | null = null;
    try {
      const made = await makePracticeClip();
      url = URL.createObjectURL(made.blob);
      const meta = await probeVideo(url, made.duration);
      useDesk.getState().addClip(
        {
          id: crypto.randomUUID(),
          name: "Practice clip",
          url,
          duration: meta.duration || made.duration,
          width: meta.width || made.width,
          height: meta.height || made.height,
          fps: made.fps,
          createdAt: Date.now(),
        },
        made.blob,
      );
      url = null; // ownership transferred to the store
    } catch {
      if (url) URL.revokeObjectURL(url);
      setImportError("The practice clip could not be created.");
    } finally {
      setBusy(false);
    }
  }

  const banner = convertNote || importError || micMessage || quotaMessage || exportStatus.error;

  return (
    <div
      className="relative z-10 flex h-dvh min-h-0 flex-col bg-bg text-fg"
      onDragOver={(event) => {
        if (![...event.dataTransfer.types].includes("Files")) return;
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        void importFiles(event.dataTransfer.files);
      }}
    >
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-3">
        <div className="min-w-0">
          <h1 className="text-base font-semibold tracking-tight">Sightline</h1>
          <p className="hidden text-xs text-muted sm:block">Review desk</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Dialog.Root>
            <Dialog.Trigger asChild>
              <Button size="icon" variant="ghost" aria-label="Keyboard shortcuts">
                <CircleHelp className="size-5" />
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/70" />
              <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[min(100%-2rem,24rem)] -translate-x-1/2 -translate-y-1/2 rounded-md border border-line bg-surface p-5">
                <Dialog.Title className="text-base font-semibold">Shortcuts</Dialog.Title>
                <Dialog.Description className="mt-1 text-sm text-muted">While you are not typing in a field.</Dialog.Description>
                <ul className="mt-4 flex flex-col gap-2">
                  {SHORTCUTS.map(([key, label]) => (
                    <li key={key} className="flex items-center justify-between gap-4 text-sm">
                      <span className="text-muted">{label}</span>
                      <span className="tabular-nums text-fg">{key}</span>
                    </li>
                  ))}
                </ul>
                <Dialog.Close asChild>
                  <Button className="mt-5" variant="quiet">
                    Close
                  </Button>
                </Dialog.Close>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <Button
            variant="quiet"
            disabled={!ready || !latestTake || recording || exportStatus.takeId !== null}
            title={latestTake ? "Download the MP4 with this voice and the drawings" : "Record a voice note, then export it"}
            onClick={() => {
              if (latestTake) void exportVoiceNote(latestTake.id);
            }}
          >
            <Download className="size-4" />
            {exportStatus.takeId ? `Exporting ${Math.round(exportStatus.ratio * 100)}%` : "Export"}
          </Button>
          <Button variant={recording ? "record" : "solid"} disabled={!ready || !primaryId} onClick={() => void toggleRecording()}>
            <Mic className="size-4" />
            {recording ? "Stop" : "Record"}
          </Button>
        </div>
      </header>
      {banner ? (
        <div className="flex items-center justify-between gap-3 border-b border-line bg-surface px-3 py-2 text-sm text-fg">
          <p>{banner}</p>
          {convertNote ? null : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setImportError(null);
                setMicMessage(null);
                clearExportError();
              }}
            >
              Dismiss
            </Button>
          )}
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-48 flex-1">
            <Stage busy={busy} onImport={() => fileRef.current?.click()} onPractice={() => void loadPractice()} />
          </div>
          {primaryId ? <ToolRail /> : null}
          {primaryId ? <Transport /> : null}
          {primaryId ? <Timeline /> : null}
        </div>
        <aside className="h-56 shrink-0 border-t border-line lg:h-auto lg:w-80 lg:border-t-0 lg:border-l">
          <SidePanel busy={busy} status={convertNote} onImport={() => fileRef.current?.click()} onPractice={() => void loadPractice()} />
        </aside>
      </div>
      {dragOver ? (
        <div className="pointer-events-none absolute inset-4 z-30 flex items-center justify-center rounded-md border border-accent bg-bg/80">
          <p className="text-base font-medium">Drop a video to import</p>
        </div>
      ) : null}
      <input
        ref={fileRef}
        className="hidden"
        type="file"
        accept="video/*,.mp4,.mov,.webm,.m4v,.mkv"
        multiple
        onChange={(event) => {
          if (event.target.files) void importFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <TakeDriver />
    </div>
  );
}
