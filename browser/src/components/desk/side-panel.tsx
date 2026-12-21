import { Button } from "@/components/ui/button";
import { formatClock } from "@/lib/desk/geometry";
import { seekPrimary } from "@/lib/desk/player";
import { clock } from "@/lib/desk/runtime";
import { useDesk } from "@/lib/desk/store";
import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

export function SidePanel({ onImport, onPractice, busy, status }: { onImport: () => void; onPractice: () => void; busy: boolean; status?: string | null }) {
  return (
    <div className="scroll-thin flex h-full flex-col overflow-y-auto">
      <ClipList onImport={onImport} onPractice={onPractice} busy={busy} status={status} />
      <MarkList />
    </div>
  );
}

function ClipList({ onImport, onPractice, busy, status }: { onImport: () => void; onPractice: () => void; busy: boolean; status?: string | null }) {
  const clips = useDesk((state) => state.clips);
  const primaryId = useDesk((state) => state.primaryId);
  const setPrimary = useDesk((state) => state.setPrimary);
  const renameClip = useDesk((state) => state.renameClip);
  const removeClip = useDesk((state) => state.removeClip);
  const [pendingId, setPendingId] = useState<string | null>(null);

  return (
    <section className="flex flex-col gap-2 px-4 py-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-muted">File</h2>
        <Button size="sm" variant="quiet" onClick={onImport} disabled={busy}>
          {busy ? "Working…" : "Import"}
        </Button>
      </div>
      {status ? <p className="text-sm text-fg">{status}</p> : null}
      {clips.length === 0 ? <p className="text-sm text-pretty text-muted">No file yet.</p> : null}
      <ul className="flex flex-col gap-2">
        {clips.map((clip) => {
          const active = primaryId === clip.id;
          return (
            <li key={clip.id} className={`rounded-md border px-3 py-2 ${active ? "border-fg bg-surface-2" : "border-transparent bg-surface-2"}`}>
              <input
                className="w-full bg-transparent text-sm text-fg outline-none"
                aria-label="File name"
                defaultValue={clip.name}
                onBlur={(event) => renameClip(clip.id, event.target.value)}
              />
              <p className="text-xs tabular-nums text-muted">
                {active ? "In use" : "Not open"} · {formatClock(clip.duration)}
              </p>
              <div className="mt-2 flex flex-wrap gap-1">
                <Button size="sm" variant={active ? "active" : "ghost"} aria-pressed={active} onClick={() => setPrimary(clip.id)}>
                  {active ? "In use" : "Open"}
                </Button>
              {pendingId === clip.id ? (
                <Button
                  size="sm"
                  variant="record"
                  onClick={() => {
                    removeClip(clip.id);
                    setPendingId(null);
                  }}
                >
                  Remove
                </Button>
              ) : (
                <Button size="sm" variant="ghost" aria-label={`Remove ${clip.name}`} onClick={() => setPendingId(clip.id)}>
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
          </li>
          );
        })}
      </ul>
      <Button size="sm" variant="ghost" onClick={onPractice} disabled={busy}>
        {busy ? "Preparing practice clip…" : "Load a practice clip"}
      </Button>
    </section>
  );
}

function MarkList() {
  const primaryId = useDesk((state) => state.primaryId);
  const allBookmarks = useDesk((state) => state.bookmarks);
  const bookmarks = allBookmarks.filter((mark) => mark.clipId === primaryId);
  const addBookmark = useDesk((state) => state.addBookmark);
  const renameBookmark = useDesk((state) => state.renameBookmark);
  const removeBookmark = useDesk((state) => state.removeBookmark);
  const clearStrokes = useDesk((state) => state.clearStrokes);
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <section className="flex flex-col gap-2 border-t border-line px-4 py-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-muted">Marks</h2>
        <Button
          size="sm"
          variant="quiet"
          disabled={!primaryId}
          onClick={() => {
            if (!primaryId) return;
            addBookmark({
              id: crypto.randomUUID(),
              clipId: primaryId,
              t: clock.primary,
              label: "Mark",
            });
          }}
        >
          Mark frame
        </Button>
      </div>
      {bookmarks.length === 0 ? <p className="text-sm text-muted">No marks on this clip.</p> : null}
      <ul className="flex flex-col gap-2">
        {bookmarks.map((mark) => (
          <li key={mark.id} className="flex items-center gap-2">
            <button type="button" className="text-sm tabular-nums text-accent" onClick={() => seekPrimary(mark.t)}>
              {formatClock(mark.t)}
            </button>
            <BookmarkLabelInput value={mark.label} onCommit={(next) => renameBookmark(mark.id, next)} />
            <Button size="sm" variant="ghost" aria-label={`Remove ${mark.label}`} onClick={() => removeBookmark(mark.id)}>
              <Trash2 className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
      {confirmClear ? (
        <Button
          size="sm"
          variant="record"
          onClick={() => {
            if (primaryId) clearStrokes(primaryId);
            setConfirmClear(false);
          }}
        >
          Clear drawings
        </Button>
      ) : (
        <Button size="sm" variant="ghost" disabled={!primaryId} onClick={() => setConfirmClear(true)}>
          Clear drawings
        </Button>
      )}
    </section>
  );
}

function BookmarkLabelInput({ value, onCommit }: { value: string; onCommit: (next: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => {
    setText(value);
  }, [value]);
  return (
    <input
      className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none"
      aria-label="Mark label"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => onCommit(text)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
    />
  );
}
