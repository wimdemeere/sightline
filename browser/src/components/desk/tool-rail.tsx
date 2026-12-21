import { Button } from "@/components/ui/button";
import { draft, requestRepaint } from "@/lib/desk/runtime";
import { useDesk } from "@/lib/desk/store";
import type { Hold, PenId, PenSize, Tool } from "@/lib/desk/types";
import { ArrowUpRight, Circle, DraftingCompass, Eraser, Minus, Pencil, Redo2, Square, Type, Undo2 } from "lucide-react";
import type { ReactNode } from "react";

const TOOLS: { id: Tool; label: string; icon: ReactNode }[] = [
  { id: "freehand", label: "Freehand", icon: <Pencil className="size-5" /> },
  { id: "line", label: "Line", icon: <Minus className="size-5" /> },
  { id: "arrow", label: "Arrow", icon: <ArrowUpRight className="size-5" /> },
  { id: "circle", label: "Circle", icon: <Circle className="size-5" /> },
  { id: "rect", label: "Rectangle", icon: <Square className="size-5" /> },
  { id: "angle", label: "Angle", icon: <DraftingCompass className="size-5" /> },
  { id: "text", label: "Text", icon: <Type className="size-5" /> },
  { id: "eraser", label: "Eraser", icon: <Eraser className="size-5" /> },
];

const PENS: { id: PenId; label: string; className: string }[] = [
  { id: "amber", label: "Yellow", className: "bg-pen-amber" },
  { id: "chalk", label: "Chalk", className: "bg-pen-chalk" },
  { id: "red", label: "Red", className: "bg-pen-red" },
  { id: "blue", label: "Blue", className: "bg-pen-blue" },
];

const SIZES: PenSize[] = [2, 4, 8];

export function ToolRail() {
  const tool = useDesk((state) => state.tool);
  const pen = useDesk((state) => state.pen);
  const penSize = useDesk((state) => state.penSize);
  const hold = useDesk((state) => state.hold);
  const recording = useDesk((state) => state.recording);
  const setTool = useDesk((state) => state.setTool);
  const setPen = useDesk((state) => state.setPen);
  const setPenSize = useDesk((state) => state.setPenSize);
  const setHold = useDesk((state) => state.setHold);
  const undo = useDesk((state) => state.undo);
  const redo = useDesk((state) => state.redo);
  const clearStrokes = useDesk((state) => state.clearStrokes);
  const primaryId = useDesk((state) => state.primaryId);
  const toolLabel = TOOLS.find((item) => item.id === tool)?.label ?? "Draw";

  return (
    <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-line px-2 py-2">
      <p className="hidden w-24 shrink-0 text-sm text-muted sm:block">{toolLabel}</p>
      {TOOLS.map((item) => (
        <Button
          key={item.id}
          size="icon"
          variant={tool === item.id ? "active" : "ghost"}
          aria-label={item.label}
          aria-pressed={tool === item.id}
          title={item.label}
          onClick={() => setTool(item.id)}
        >
          {item.icon}
        </Button>
      ))}
      <Button
        size="sm"
        variant="quiet"
        disabled={!primaryId}
        aria-label="Erase all"
        title="Erase all drawings"
        onClick={() => {
          if (!primaryId) return;
          draft.current = null;
          clearStrokes(primaryId);
          requestRepaint();
        }}
      >
        Erase all
      </Button>
      <div className="mx-1 h-6 w-px shrink-0 bg-line" />
      {PENS.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-label={item.label}
          aria-pressed={pen === item.id}
          title={item.label}
          className={`size-11 rounded-full border-2 ${pen === item.id ? "border-fg" : "border-transparent"} ${item.className}`}
          onClick={() => setPen(item.id)}
        />
      ))}
      <div className="flex gap-1">
        {SIZES.map((size) => (
          <Button
            key={size}
            size="icon"
            variant={penSize === size ? "active" : "ghost"}
            aria-label={`Stroke ${size === 2 ? "thin" : size === 4 ? "medium" : "thick"}`}
            aria-pressed={penSize === size}
            onClick={() => setPenSize(size)}
          >
            <span className="rounded-full bg-current" style={{ width: size + 4, height: size + 4 }} />
          </Button>
        ))}
      </div>
      <HoldButton current={hold} value="frame" label="Frame" disabled={recording} onClick={setHold} />
      <HoldButton current={recording ? "keep" : hold} value="keep" label="Keep" disabled={recording} onClick={setHold} />
      <Button size="icon" variant="ghost" aria-label="Undo" onClick={undo}>
        <Undo2 className="size-5" />
      </Button>
      <Button size="icon" variant="ghost" aria-label="Redo" onClick={redo}>
        <Redo2 className="size-5" />
      </Button>
    </div>
  );
}

function HoldButton({
  current,
  value,
  label,
  disabled,
  onClick,
}: {
  current: Hold;
  value: Hold;
  label: string;
  disabled?: boolean;
  onClick: (hold: Hold) => void;
}) {
  return (
    <Button
      size="sm"
      variant={current === value ? "active" : "ghost"}
      aria-pressed={current === value}
      disabled={disabled}
      title={value === "frame" ? "Show the mark only on this frame" : "Keep the mark from here on"}
      onClick={() => onClick(value)}
    >
      {label}
    </Button>
  );
}
