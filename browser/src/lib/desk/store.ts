import { clipBlobs, deleteStoredClip, deleteStoredTake, emptyDesk, loadClips, loadDesk, loadTakes, saveClip, saveDesk, saveTake, takeFromStored, type DeskDoc, type StoredClip, type StoredTake } from "@/lib/desk/db";
import { requestRepaint, session, sessionWall } from "@/lib/desk/runtime";
import type { Bookmark, Clip, Edit, Hold, Layout, PenId, PenSize, Slot, Stroke, Take, Tool } from "@/lib/desk/types";
import { create } from "zustand";

type DeskState = {
  ready: boolean;
  clips: Clip[];
  strokes: Stroke[];
  bookmarks: Bookmark[];
  takes: Take[];
  primaryId: string | null;
  secondaryId: string | null;
  layout: Layout;
  linked: boolean;
  sync: { p: number; s: number } | null;
  opacity: number;
  tool: Tool;
  pen: PenId;
  penSize: PenSize;
  hold: Hold;
  micMessage: string | null;
  quotaMessage: string | null;
  focused: Slot;
  playingTakeId: string | null;
  recording: boolean;
  clipAudio: boolean;
  rate: number;
  setClipAudio: (clipAudio: boolean) => void;
  undoStack: Edit[];
  redoStack: Edit[];
  hydrate: () => Promise<void>;
  addClip: (clip: Clip, blob: Blob) => void;
  renameClip: (id: string, name: string) => void;
  removeClip: (id: string) => void;
  setPrimary: (id: string) => void;
  setSecondary: (id: string | null) => void;
  setLayout: (layout: Layout) => void;
  setLinked: (linked: boolean, sync: { p: number; s: number } | null) => void;
  setSync: (sync: { p: number; s: number } | null) => void;
  setOpacity: (opacity: number) => void;
  setTool: (tool: Tool) => void;
  setPen: (pen: PenId) => void;
  setPenSize: (penSize: PenSize) => void;
  setHold: (hold: Hold) => void;
  setMicMessage: (micMessage: string | null) => void;
  setFocused: (focused: Slot) => void;
  setRecording: (recording: boolean) => void;
  setRate: (rate: number) => void;
  setFps: (id: string, fps: number) => void;
  addStroke: (stroke: Stroke) => void;
  removeStroke: (id: string) => void;
  clearStrokes: (clipId: string) => void;
  moveStroke: (id: string, points: Stroke["points"]) => void;
  commitStrokeReplace: (before: Stroke) => void;
  undo: () => void;
  redo: () => void;
  addBookmark: (bookmark: Bookmark) => void;
  renameBookmark: (id: string, label: string) => void;
  removeBookmark: (id: string) => void;
  addTake: (take: Take, blob: Blob) => void;
  removeTake: (id: string) => void;
  setPlayingTake: (id: string | null) => void;
};

function pushUndo(stack: Edit[], edit: Edit) {
  return [...stack, edit].slice(-80);
}

let hydrated = false;
let hydrating = false;
let saveTimer = 0;
const finishedIds = new Set<string>();

function deskSnapshot(): DeskDoc {
  const current = useDesk.getState();
  return {
    id: "desk",
    strokes: current.strokes,
    bookmarks: current.bookmarks,
    samples: {},
    primaryId: current.primaryId,
    secondaryId: current.secondaryId,
    finishedIds: [...finishedIds],
  };
}

export function markClipExported(clipId: string) {
  finishedIds.add(clipId);
  window.clearTimeout(saveTimer);
  void saveDesk(deskSnapshot()).catch(() => undefined);
}

function unmarkClipFinished(clipId: string) {
  if (!finishedIds.delete(clipId)) return;
  window.clearTimeout(saveTimer);
  void saveDesk(deskSnapshot()).catch(() => undefined);
}

function discardFinishedWork() {
  if (finishedIds.size === 0) return;
  const done = new Set(finishedIds);
  const state = useDesk.getState();
  const doomed = state.takes.filter((take) => done.has(take.clipId));
  for (const take of doomed) {
    URL.revokeObjectURL(take.audioUrl);
    void deleteStoredTake(take.id).catch(() => undefined);
  }
  finishedIds.clear();
  useDesk.setState({
    strokes: state.strokes.filter((stroke) => !done.has(stroke.clipId)),
    takes: state.takes.filter((take) => !done.has(take.clipId)),
    playingTakeId: doomed.some((take) => take.id === state.playingTakeId) ? null : state.playingTakeId,
    undoStack: [],
    redoStack: [],
  });
  window.clearTimeout(saveTimer);
  void saveDesk(deskSnapshot()).catch(() => undefined);
  requestRepaint();
}

export const useDesk = create<DeskState>((set, get) => ({
  ready: false,
  clips: [],
  strokes: [],
  bookmarks: [],
  takes: [],
  primaryId: null,
  secondaryId: null,
  layout: "single",
  linked: false,
  sync: null,
  opacity: 0.45,
  tool: "freehand",
  pen: "amber",
  penSize: 4,
  hold: "frame",
  micMessage: null,
  quotaMessage: null,
  focused: "primary",
  playingTakeId: null,
  recording: false,
  clipAudio: false,
  rate: 1,
  undoStack: [],
  redoStack: [],

  hydrate: async () => {
    if (hydrated || hydrating) return;
    hydrating = true;
    const createdUrls: string[] = [];
    try {
      const [storedClips, desk, storedTakes] = await Promise.all([loadClips(), loadDesk(), loadTakes()]);
      const doc = desk ?? emptyDesk();
      const clips = storedClips
        .map((row) => {
          clipBlobs.set(row.id, row.blob);
          const url = URL.createObjectURL(row.blob);
          createdUrls.push(url);
          return {
            id: row.id,
            name: row.name,
            url,
            duration: row.duration,
            width: row.width,
            height: row.height,
            fps: row.fps,
            createdAt: row.createdAt,
          };
        })
        .sort((a, b) => a.createdAt - b.createdAt);
      const ids = new Set(clips.map((clip) => clip.id));
      const finished = new Set((doc.finishedIds ?? []).filter((id) => ids.has(id)));
      const keptTakes = [];
      for (const row of storedTakes) {
        if (finished.has(row.clipId)) {
          void deleteStoredTake(row.id).catch(() => undefined);
          continue;
        }
        keptTakes.push(row);
      }
      const strokes = finished.size > 0 ? doc.strokes.filter((stroke) => !finished.has(stroke.clipId)) : doc.strokes;
      const takes = keptTakes.map((row) => {
        const url = URL.createObjectURL(row.blob);
        createdUrls.push(url);
        return takeFromStored(row, url);
      }).sort((a, b) => a.createdAt - b.createdAt);
      const primaryId = doc.primaryId && ids.has(doc.primaryId) ? doc.primaryId : (clips[0]?.id ?? null);
      const secondaryId = doc.secondaryId && ids.has(doc.secondaryId) ? doc.secondaryId : null;
      finishedIds.clear();
      hydrated = true;
      set({
        ready: true,
        clips,
        strokes,
        bookmarks: doc.bookmarks,
        takes,
        primaryId,
        secondaryId,
      });
      if (finished.size > 0) void saveDesk({ id: "desk", strokes, bookmarks: doc.bookmarks, samples: {}, primaryId, secondaryId, finishedIds: [] }).catch(() => undefined);
    } catch {
      for (const url of createdUrls) {
        try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      }
      hydrated = true;
      set({ ready: true, quotaMessage: "Saved clips could not be opened. New imports will still play." });
    } finally {
      hydrating = false;
    }
  },

  addClip: (clip, blob) => {
    clipBlobs.set(clip.id, blob);
    set((state) => ({
      clips: [...state.clips, clip],
      primaryId: clip.id,
      quotaMessage: null,
    }));
    const row: StoredClip = { ...clip, blob };
    void saveClip(row).catch(() => {
      set({ quotaMessage: "This clip will play now, but the browser refused to keep it for next time." });
    });
  },

  renameClip: (id, name) => {
    const clean = name.trim();
    if (!clean) return;
    set((state) => ({ clips: state.clips.map((clip) => (clip.id === id ? { ...clip, name: clean } : clip)) }));
    const clip = get().clips.find((item) => item.id === id);
    const blob = clipBlobs.get(id);
    if (!clip || !blob) return;
    void saveClip({ ...clip, blob, name: clean }).catch(() => undefined);
  },

  removeClip: (id) => {
    const clip = get().clips.find((item) => item.id === id);
    if (clip) URL.revokeObjectURL(clip.url);
    clipBlobs.delete(id);
    finishedIds.delete(id);
    const doomed = get().takes.filter((take) => take.clipId === id);
    for (const take of doomed) URL.revokeObjectURL(take.audioUrl);
    set((state) => ({
      clips: state.clips.filter((item) => item.id !== id),
      strokes: state.strokes.filter((stroke) => stroke.clipId !== id),
      bookmarks: state.bookmarks.filter((mark) => mark.clipId !== id),
      takes: state.takes.filter((take) => take.clipId !== id),
      primaryId: state.primaryId === id ? (state.clips.find((item) => item.id !== id)?.id ?? null) : state.primaryId,
      secondaryId: state.secondaryId === id ? null : state.secondaryId,
      layout: state.secondaryId === id ? "single" : state.layout,
      linked: state.secondaryId === id ? false : state.linked,
      playingTakeId: doomed.some((take) => take.id === state.playingTakeId) ? null : state.playingTakeId,
      undoStack: [],
      redoStack: [],
    }));
    void deleteStoredClip(id).catch(() => undefined);
    for (const take of doomed) void deleteStoredTake(take.id).catch(() => undefined);
  },

  setPrimary: (id) => set((state) => ({ primaryId: id, secondaryId: state.secondaryId === id ? null : state.secondaryId })),
  setSecondary: (id) =>
    set((state) => ({
      secondaryId: id,
      layout: id ? (state.layout === "single" ? "split" : state.layout) : "single",
      linked: id ? state.linked : false,
      sync: id ? state.sync : null,
    })),
  setLayout: (layout) => set({ layout }),
  setLinked: (linked, sync) => set({ linked, sync }),
  setSync: (sync) => set({ sync }),
  setOpacity: (opacity) => set({ opacity }),
  setTool: (tool) => set({ tool }),
  setPen: (pen) => set({ pen }),
  setPenSize: (penSize) => set({ penSize }),
  setHold: (hold) => set({ hold }),
  setMicMessage: (micMessage) => set({ micMessage }),
  setFocused: (focused) => set({ focused }),
  setRecording: (recording) => set({ recording }),
  setClipAudio: (clipAudio) => set({ clipAudio }),
  setRate: (rate) => set({ rate }),
  setFps: (id, fps) => set((state) => ({ clips: state.clips.map((clip) => (clip.id === id ? { ...clip, fps } : clip)) })),

  addStroke: (stroke) => {
    unmarkClipFinished(stroke.clipId);
    set((state) => ({
      strokes: [...state.strokes, stroke],
      undoStack: pushUndo(state.undoStack, { kind: "add", stroke }),
      redoStack: [],
    }));
    requestRepaint();
  },

  removeStroke: (id) => {
    const stroke = get().strokes.find((item) => item.id === id);
    if (!stroke) return;
    if (session.recording) {
      const wall = sessionWall();
      if (wall != null && stroke.wallErased == null) {
        const after: Stroke = { ...stroke, wallErased: wall };
        set((state) => ({
          strokes: state.strokes.map((item) => (item.id === id ? after : item)),
          undoStack: pushUndo(state.undoStack, { kind: "replace", before: stroke, after }),
          redoStack: [],
        }));
        requestRepaint();
        return;
      }
    }
    set((state) => ({
      strokes: state.strokes.filter((item) => item.id !== id),
      undoStack: pushUndo(state.undoStack, { kind: "remove", stroke }),
      redoStack: [],
    }));
    requestRepaint();
  },

  clearStrokes: (clipId) => {
    if (session.recording) {
      const wall = sessionWall();
      if (wall != null) {
        const targets = get().strokes.filter(
          (stroke) =>
            stroke.clipId === clipId &&
            stroke.wallErased == null &&
            (stroke.takeId == null || stroke.takeId === session.takeId),
        );
        if (targets.length === 0) return;
        const targetIds = new Set(targets.map((stroke) => stroke.id));
        const afterList = targets.map((stroke) => ({ ...stroke, wallErased: wall }));
        const afterById = new Map(afterList.map((stroke) => [stroke.id, stroke]));
        set((state) => ({
          strokes: state.strokes.map((stroke) => (targetIds.has(stroke.id) ? (afterById.get(stroke.id) ?? stroke) : stroke)),
          undoStack: pushUndo(state.undoStack, { kind: "eraseBatch", before: targets, after: afterList }),
          redoStack: [],
        }));
        requestRepaint();
        return;
      }
    }
    const strokes = get().strokes.filter((stroke) => stroke.clipId === clipId);
    if (strokes.length === 0) return;
    set((state) => ({
      strokes: state.strokes.filter((stroke) => stroke.clipId !== clipId),
      undoStack: pushUndo(state.undoStack, { kind: "clear", strokes }),
      redoStack: [],
    }));
    requestRepaint();
  },

  moveStroke: (id, points) => {
    set((state) => ({
      strokes: state.strokes.map((stroke) => (stroke.id === id ? { ...stroke, points } : stroke)),
    }));
    requestRepaint();
  },

  commitStrokeReplace: (before) => {
    const after = get().strokes.find((stroke) => stroke.id === before.id);
    if (!after) return;
    const same =
      before.points.length === after.points.length &&
      before.points.every((point, index) => point.x === after.points[index].x && point.y === after.points[index].y);
    if (same) return;
    set((state) => ({
      undoStack: pushUndo(state.undoStack, { kind: "replace", before, after }),
      redoStack: [],
    }));
  },

  undo: () => {
    const edit = get().undoStack.at(-1);
    if (!edit) return;
    const wall = session.recording ? sessionWall() : null;
    set((state) => {
      let strokes = state.strokes;
      let bookmarks = state.bookmarks;
      if (edit.kind === "add") {
        if (wall != null && edit.stroke.takeId != null && edit.stroke.takeId === session.takeId) {
          strokes = strokes.map((stroke) => (stroke.id === edit.stroke.id ? { ...stroke, wallErased: wall } : stroke));
        } else {
          strokes = strokes.filter((stroke) => stroke.id !== edit.stroke.id);
        }
      } else if (edit.kind === "remove") strokes = [...strokes, edit.stroke];
      else if (edit.kind === "replace") strokes = strokes.map((stroke) => (stroke.id === edit.before.id ? edit.before : stroke));
      else if (edit.kind === "clear") strokes = [...strokes, ...edit.strokes];
      else if (edit.kind === "eraseBatch") {
        const beforeById = new Map(edit.before.map((stroke) => [stroke.id, stroke]));
        strokes = strokes.map((stroke) => beforeById.get(stroke.id) ?? stroke);
      } else if (edit.kind === "addBookmark") bookmarks = bookmarks.filter((mark) => mark.id !== edit.bookmark.id);
      else if (edit.kind === "removeBookmark") bookmarks = [...bookmarks, edit.bookmark];
      else if (edit.kind === "renameBookmark") {
        bookmarks = bookmarks.map((mark) => (mark.id === edit.id ? { ...mark, label: edit.before } : mark));
      }
      return { strokes, bookmarks, undoStack: state.undoStack.slice(0, -1), redoStack: [...state.redoStack, edit] };
    });
    requestRepaint();
  },

  redo: () => {
    const edit = get().redoStack.at(-1);
    if (!edit) return;
    set((state) => {
      let strokes = state.strokes;
      let bookmarks = state.bookmarks;
      if (edit.kind === "add") {
        const exists = strokes.some((stroke) => stroke.id === edit.stroke.id);
        strokes = exists
          ? strokes.map((stroke) => (stroke.id === edit.stroke.id ? edit.stroke : stroke))
          : [...strokes, edit.stroke];
      } else if (edit.kind === "remove") strokes = strokes.filter((stroke) => stroke.id !== edit.stroke.id);
      else if (edit.kind === "replace") strokes = strokes.map((stroke) => (stroke.id === edit.after.id ? edit.after : stroke));
      else if (edit.kind === "clear") {
        const ids = new Set(edit.strokes.map((stroke) => stroke.id));
        strokes = strokes.filter((stroke) => !ids.has(stroke.id));
      } else if (edit.kind === "eraseBatch") {
        const afterById = new Map(edit.after.map((stroke) => [stroke.id, stroke]));
        strokes = strokes.map((stroke) => afterById.get(stroke.id) ?? stroke);
      } else if (edit.kind === "addBookmark") bookmarks = [...bookmarks, edit.bookmark];
      else if (edit.kind === "removeBookmark") bookmarks = bookmarks.filter((mark) => mark.id !== edit.bookmark.id);
      else if (edit.kind === "renameBookmark") {
        bookmarks = bookmarks.map((mark) => (mark.id === edit.id ? { ...mark, label: edit.after } : mark));
      }
      return { strokes, bookmarks, redoStack: state.redoStack.slice(0, -1), undoStack: [...state.undoStack, edit] };
    });
    requestRepaint();
  },

  addBookmark: (bookmark) => {
    unmarkClipFinished(bookmark.clipId);
    set((state) => ({
      bookmarks: [...state.bookmarks, bookmark],
      undoStack: pushUndo(state.undoStack, { kind: "addBookmark", bookmark }),
      redoStack: [],
    }));
  },
  renameBookmark: (id, label) => {
    const before = get().bookmarks.find((mark) => mark.id === id);
    const next = label.trim() || "Mark";
    if (!before || before.label === next) return;
    set((state) => ({
      bookmarks: state.bookmarks.map((mark) => (mark.id === id ? { ...mark, label: next } : mark)),
      undoStack: pushUndo(state.undoStack, { kind: "renameBookmark", id, before: before.label, after: next }),
      redoStack: [],
    }));
  },
  removeBookmark: (id) => {
    const bookmark = get().bookmarks.find((mark) => mark.id === id);
    if (!bookmark) return;
    set((state) => ({
      bookmarks: state.bookmarks.filter((mark) => mark.id !== id),
      undoStack: pushUndo(state.undoStack, { kind: "removeBookmark", bookmark }),
      redoStack: [],
    }));
  },

  addTake: (take, blob) => {
    unmarkClipFinished(take.clipId);
    set((state) => ({ takes: [...state.takes, take] }));
    const row: StoredTake = {
      id: take.id,
      clipId: take.clipId,
      blob,
      marks: take.marks,
      durationMs: take.durationMs,
      createdAt: take.createdAt,
      linked: take.linked,
      sync: take.sync,
      secondaryId: take.secondaryId,
    };
    void saveTake(row)
      .then(() => {
        if (useDesk.getState().quotaMessage) useDesk.setState({ quotaMessage: null });
      })
      .catch(() => {
        set({ quotaMessage: "The voice note will play now, but it could not be stored for next time." });
      });
  },

  removeTake: (id) => {
    const take = get().takes.find((item) => item.id === id);
    if (take) URL.revokeObjectURL(take.audioUrl);
    set((state) => ({
      takes: state.takes.filter((item) => item.id !== id),
      strokes: state.strokes.filter((stroke) => stroke.takeId !== id),
      playingTakeId: state.playingTakeId === id ? null : state.playingTakeId,
    }));
    void deleteStoredTake(id).catch(() => undefined);
  },

  setPlayingTake: (id) => set({ playingTakeId: id }),
}));

if (typeof window !== "undefined") {
  useDesk.subscribe((state, previous) => {
    if (!state.ready || !previous.ready) return;
    if (
      state.strokes === previous.strokes &&
      state.bookmarks === previous.bookmarks &&
      state.primaryId === previous.primaryId &&
      state.secondaryId === previous.secondaryId
    ) {
      return;
    }
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      void saveDesk(deskSnapshot())
        .then(() => {
          if (useDesk.getState().quotaMessage) useDesk.setState({ quotaMessage: null });
        })
        .catch(() => undefined);
    }, 400);
  });
  window.addEventListener("pagehide", discardFinishedWork);
}
