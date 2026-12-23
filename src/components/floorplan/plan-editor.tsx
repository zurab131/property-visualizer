"use client";

import { useTranslations } from "next-intl";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { calibrateByTotalArea, calibrateByWallLength } from "@/lib/floorplan/calibrate";
import {
  areaDiscrepancies,
  bounds,
  centroid,
  clampOpening,
  nearestWall,
  pointOnWall,
  round,
  roomArea,
  snapPoint,
  snapTargets,
  totalArea,
  wallLength,
} from "@/lib/floorplan/geometry";
import { commit, createHistory, redo, replace, undo, type History } from "@/lib/floorplan/history";
import { emptyPlan, roomTypes, type Plan, type Point, type RoomType } from "@/lib/floorplan/schema";
import { cn } from "@/lib/utils";

export interface VersionView {
  id: string;
  number: number;
  origin: string;
  note: string | null;
  createdAt: string;
}

type Tool = "select" | "wall" | "door" | "window" | "room" | "photo";
type Selection = { kind: "wall" | "opening" | "room" | "camera"; id: string } | null;
/** A vertex being dragged: a wall end or a room corner */
type Drag =
  | { kind: "wall-end"; id: string; end: "a" | "b"; before: Plan }
  | { kind: "room-vertex"; id: string; index: number; before: Plan }
  | { kind: "camera"; id: string; before: Plan }
  | { kind: "pan"; from: Point; view: View }
  | null;
type View = { x: number; y: number; scale: number };

const tools: Tool[] = ["select", "wall", "door", "window", "room", "photo"];
const GRID = 0.05;
const DEFAULT_WALL = 0.12;
const origins = ["recognized", "edited", "restored", "manual"] as const;

let counter = 0;
const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

const fmt = (n: number, digits = 2) => n.toFixed(digits);

/** SVG editor of a unit's floor plan. Coordinates are metres; the view maps them to pixels. */
export function PlanEditor({
  unitId,
  initialPlan,
  initialVersions,
  photos = [],
  unitArea,
  backgroundUrl,
  canEdit,
}: {
  unitId: string;
  initialPlan: Plan | null;
  initialVersions: VersionView[];
  unitArea: number | null;
  backgroundUrl: string | null;
  canEdit: boolean;
  /** Ready photos of the unit, for camera points */
  photos?: { id: string; name: string }[];
}) {
  const t = useTranslations("floorplan");
  const [history, setHistory] = useState<History<Plan>>(() => createHistory(initialPlan ?? emptyPlan()));
  const plan = history.present;
  const [savedPlan, setSavedPlan] = useState<Plan | null>(initialPlan);
  const [versions, setVersions] = useState(initialVersions);
  const [tool, setTool] = useState<Tool>("select");
  const [selection, setSelection] = useState<Selection>(null);
  const [draft, setDraft] = useState<Point[]>([]);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [showBackground, setShowBackground] = useState(Boolean(backgroundUrl));
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [areaInput, setAreaInput] = useState(unitArea ? String(unitArea) : "");
  const [lengthInput, setLengthInput] = useState("");
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View>({ x: -1, y: -1, scale: 60 });
  const fitted = useRef(false);
  const dirty = savedPlan !== plan && JSON.stringify(savedPlan) !== JSON.stringify(plan);

  const change = useCallback((next: Plan) => setHistory((h) => commit(h, next)), []);

  // Keep the drawing area's pixel size in sync with the layout.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  const fit = useCallback(() => {
    const b = plan.walls.length || plan.rooms.length ? bounds(plan) : { minX: 0, minY: 0, maxX: 10, maxY: 8 };
    const w = Math.max(1, b.maxX - b.minX);
    const h = Math.max(1, b.maxY - b.minY);
    const scale = Math.min((size.width - 60) / w, (size.height - 60) / h);
    setView({ scale, x: b.minX - (size.width / scale - w) / 2, y: b.minY - (size.height / scale - h) / 2 });
  }, [plan, size]);

  useEffect(() => {
    if (fitted.current || size.width < 50) return;
    fitted.current = true;
    fit();
  }, [fit, size]);

  // A new scale changes the drawing's size: show all of it again.
  const calibration = plan.calibration;
  useEffect(() => {
    if (fitted.current) fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the scale changes
  }, [calibration]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const toMetres = useCallback(
    (e: { clientX: number; clientY: number }): Point => {
      const rect = svgRef.current!.getBoundingClientRect();
      return {
        x: view.x + (e.clientX - rect.left) / view.scale,
        y: view.y + (e.clientY - rect.top) / view.scale,
      };
    },
    [view],
  );

  const targets = useMemo(() => snapTargets(plan), [plan]);
  const snap = useCallback(
    (p: Point, from?: Point) => snapPoint(p, { targets, grid: GRID, radius: 10 / view.scale, from }),
    [targets, view.scale],
  );

  const discrepancies = useMemo(() => new Map(areaDiscrepancies(plan).map((d) => [d.roomId, d])), [plan]);

  // --- editing actions -------------------------------------------------------------------

  const removeSelected = useCallback(() => {
    if (!selection) return;
    if (selection.kind === "wall") {
      change({
        ...plan,
        walls: plan.walls.filter((w) => w.id !== selection.id),
        openings: plan.openings.filter((o) => o.wallId !== selection.id),
      });
    } else if (selection.kind === "opening") {
      change({ ...plan, openings: plan.openings.filter((o) => o.id !== selection.id) });
    } else if (selection.kind === "camera") {
      change({ ...plan, cameras: (plan.cameras ?? []).filter((c) => c.id !== selection.id) });
    } else {
      change({ ...plan, rooms: plan.rooms.filter((r) => r.id !== selection.id) });
    }
    setSelection(null);
  }, [change, plan, selection]);

  const finishRoom = useCallback(() => {
    if (draft.length >= 3) {
      const id = newId("r");
      change({
        ...plan,
        rooms: [
          ...plan.rooms,
          { id, name: t("newRoom", { n: plan.rooms.length + 1 }), type: "other", polygon: draft },
        ],
      });
      setSelection({ kind: "room", id });
    }
    setDraft([]);
  }, [change, draft, plan, t]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select")) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        setHistory((h) => (e.shiftKey ? redo(h) : undo(h)));
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        setHistory(redo);
      } else if (!canEdit) {
        return;
      } else if (e.key === "Escape") {
        setDraft([]);
        setSelection(null);
      } else if (e.key === "Enter" && tool === "room") {
        finishRoom();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        removeSelected();
      } else if (!mod && /^[1-6]$/.test(e.key)) {
        setTool(tools[Number(e.key) - 1]!);
        setDraft([]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canEdit, finishRoom, removeSelected, tool]);

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    const p = toMetres(e);
    const handle = (e.target as Element).closest<SVGElement>("[data-handle]");
    const element = (e.target as Element).closest<SVGElement>("[data-kind]");

    if (e.button === 1 || (tool === "select" && !handle && !element) || !canEdit) {
      setDrag({ kind: "pan", from: { x: e.clientX, y: e.clientY }, view });
      if (!element) setSelection(null);
      e.currentTarget.setPointerCapture(e.pointerId);
      if (!canEdit && element)
        setSelection({ kind: element.dataset.kind as "wall", id: element.dataset.id! });
      return;
    }

    if (tool === "select") {
      if (handle) {
        const [kind, id, part] = handle.dataset.handle!.split(":") as [string, string, string];
        setDrag(
          kind === "wall"
            ? { kind: "wall-end", id, end: part as "a" | "b", before: plan }
            : kind === "camera"
              ? { kind: "camera", id, before: plan }
              : { kind: "room-vertex", id, index: Number(part), before: plan },
        );
        if (kind === "camera") setSelection({ kind: "camera", id });
        e.currentTarget.setPointerCapture(e.pointerId);
      } else if (element) {
        setSelection({
          kind: element.dataset.kind as "wall" | "opening" | "room" | "camera",
          id: element.dataset.id!,
        });
      }
      return;
    }

    if (tool === "wall") {
      const q = snap(p, draft[0]);
      if (draft.length === 0) setDraft([q]);
      else {
        const a = draft[0]!;
        if (Math.hypot(q.x - a.x, q.y - a.y) >= 0.1) {
          const id = newId("w");
          change({
            ...plan,
            walls: [...plan.walls, { id, a, b: q, thickness: DEFAULT_WALL, exterior: false }],
          });
          setSelection({ kind: "wall", id });
        }
        // Keep drawing from the end point: walls usually come in chains.
        setDraft([q]);
      }
      return;
    }

    if (tool === "door" || tool === "window") {
      const hit = nearestWall(plan, p, Math.max(0.3, 12 / view.scale));
      if (!hit) {
        setStatus({ tone: "error", text: t("hints.clickWall") });
        return;
      }
      const width = tool === "door" ? 0.9 : 1.4;
      const opening = clampOpening(
        { id: newId("o"), wallId: hit.wall.id, kind: tool, offset: round(hit.along - width / 2), width },
        hit.wall,
      );
      change({ ...plan, openings: [...plan.openings, opening] });
      setSelection({ kind: "opening", id: opening.id });
      setStatus(null);
      return;
    }

    if (tool === "photo") {
      const used = new Set((plan.cameras ?? []).map((c) => c.assetId));
      const photo = photos.find((ph) => !used.has(ph.id)) ?? photos[0];
      if (!photo) {
        setStatus({ tone: "error", text: t("hints.noPhotos") });
        return;
      }
      const id = newId("c");
      const q = snapPoint(p, { grid: GRID });
      change({
        ...plan,
        cameras: [...(plan.cameras ?? []), { id, assetId: photo.id, x: q.x, y: q.y, angle: 0 }],
      });
      setSelection({ kind: "camera", id });
      setStatus(null);
      return;
    }

    if (tool === "room") {
      const q = snap(p, draft.at(-1));
      const first = draft[0];
      if (first && draft.length >= 3 && Math.hypot(q.x - first.x, q.y - first.y) < 12 / view.scale)
        finishRoom();
      else setDraft([...draft, q]);
    }
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const p = toMetres(e);
    if (drag?.kind === "pan") {
      setView({
        ...drag.view,
        x: drag.view.x - (e.clientX - drag.from.x) / drag.view.scale,
        y: drag.view.y - (e.clientY - drag.from.y) / drag.view.scale,
      });
      return;
    }
    if (drag?.kind === "wall-end") {
      const wall = drag.before.walls.find((w) => w.id === drag.id);
      if (!wall) return;
      const other = drag.end === "a" ? wall.b : wall.a;
      const q = snapPoint(p, {
        targets: snapTargets(drag.before).filter((t) => t !== wall.a && t !== wall.b),
        grid: GRID,
        radius: 10 / view.scale,
        from: other,
      });
      setHistory((h) =>
        replace(h, {
          ...drag.before,
          walls: drag.before.walls.map((w) => (w.id === drag.id ? { ...w, [drag.end]: q } : w)),
        }),
      );
      return;
    }
    if (drag?.kind === "camera") {
      const q = snapPoint(p, { grid: GRID });
      setHistory((h) =>
        replace(h, {
          ...drag.before,
          cameras: (drag.before.cameras ?? []).map((c) => (c.id === drag.id ? { ...c, x: q.x, y: q.y } : c)),
        }),
      );
      return;
    }
    if (drag?.kind === "room-vertex") {
      const room = drag.before.rooms.find((r) => r.id === drag.id);
      if (!room) return;
      const own = new Set(room.polygon);
      const prev = room.polygon[(drag.index - 1 + room.polygon.length) % room.polygon.length];
      const q = snapPoint(p, {
        targets: snapTargets(drag.before).filter((t) => !own.has(t)),
        grid: GRID,
        radius: 10 / view.scale,
        from: prev,
      });
      setHistory((h) =>
        replace(h, {
          ...drag.before,
          rooms: drag.before.rooms.map((r) =>
            r.id === drag.id ? { ...r, polygon: r.polygon.map((v, i) => (i === drag.index ? q : v)) } : r,
          ),
        }),
      );
      return;
    }
    setCursor(tool === "wall" || tool === "room" ? snap(p, draft.at(-1)) : p);
  }

  function onPointerUp() {
    if (drag && drag.kind !== "pan") {
      // One undo step for the whole drag.
      const after = history.present;
      setHistory((h) => commit({ ...h, present: drag.before }, after));
    }
    setDrag(null);
  }

  function onWheel(e: React.WheelEvent<SVGSVGElement>) {
    const p = toMetres(e);
    const factor = Math.exp(-e.deltaY * 0.0015);
    const scale = Math.min(400, Math.max(8, view.scale * factor));
    const rect = svgRef.current!.getBoundingClientRect();
    setView({ scale, x: p.x - (e.clientX - rect.left) / scale, y: p.y - (e.clientY - rect.top) / scale });
  }

  const zoom = (factor: number) =>
    setView((v) => {
      const scale = Math.min(400, Math.max(8, v.scale * factor));
      const cx = v.x + size.width / 2 / v.scale;
      const cy = v.y + size.height / 2 / v.scale;
      return { scale, x: cx - size.width / 2 / scale, y: cy - size.height / 2 / scale };
    });

  // --- saving / versions ------------------------------------------------------------------

  async function refreshVersions() {
    const res = await fetch(`/api/units/${unitId}/floorplan`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { versions: VersionView[] };
      setVersions(data.versions);
    }
  }

  async function save() {
    setSaving(true);
    setStatus(null);
    const res = await fetch(`/api/units/${unitId}/floorplan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan, note: note || undefined }),
    });
    setSaving(false);
    if (!res.ok) {
      setStatus({ tone: "error", text: t("errors.save") });
      return;
    }
    const version = (await res.json()) as VersionView;
    setSavedPlan(plan);
    setNote("");
    setStatus({ tone: "ok", text: t("saved", { n: version.number }) });
    await refreshVersions();
  }

  async function restore(id: string) {
    if (dirty && !window.confirm(t("confirmRestore"))) return;
    const res = await fetch(`/api/units/${unitId}/floorplan/versions/${id}/restore`, { method: "POST" });
    if (!res.ok) {
      setStatus({ tone: "error", text: t("errors.save") });
      return;
    }
    const loaded = await fetch(`/api/units/${unitId}/floorplan`, { cache: "no-store" });
    const data = (await loaded.json()) as { plan: Plan; versions: VersionView[] };
    setHistory(createHistory(data.plan));
    setSavedPlan(data.plan);
    setVersions(data.versions);
    setSelection(null);
    setStatus({ tone: "ok", text: t("restored", { n: data.versions[0]?.number ?? 0 }) });
  }

  // --- rendering --------------------------------------------------------------------------

  const s = view.scale;
  const px = (p: Point) => ({ x: (p.x - view.x) * s, y: (p.y - view.y) * s });
  const selectedWall = selection?.kind === "wall" ? plan.walls.find((w) => w.id === selection.id) : undefined;
  const selectedOpening =
    selection?.kind === "opening" ? plan.openings.find((o) => o.id === selection.id) : undefined;
  const selectedRoom = selection?.kind === "room" ? plan.rooms.find((r) => r.id === selection.id) : undefined;
  const selectedCamera =
    selection?.kind === "camera" ? (plan.cameras ?? []).find((c) => c.id === selection.id) : undefined;
  const total = totalArea(plan);

  const gridLines = useMemo(() => {
    if (!showGrid) return null;
    const step = s < 25 ? 1 : s < 80 ? 0.5 : 0.1;
    const lines = [];
    const x0 = Math.floor(view.x / step) * step;
    const y0 = Math.floor(view.y / step) * step;
    for (let x = x0; x < view.x + size.width / s; x += step) {
      const major = Math.abs(x - Math.round(x)) < 1e-6;
      lines.push(
        <line
          key={`x${x.toFixed(2)}`}
          x1={(x - view.x) * s}
          x2={(x - view.x) * s}
          y1={0}
          y2={size.height}
          className={major ? "stroke-line" : "stroke-border"}
          strokeWidth={major ? 1 : 0.5}
        />,
      );
    }
    for (let y = y0; y < view.y + size.height / s; y += step) {
      const major = Math.abs(y - Math.round(y)) < 1e-6;
      lines.push(
        <line
          key={`y${y.toFixed(2)}`}
          y1={(y - view.y) * s}
          y2={(y - view.y) * s}
          x1={0}
          x2={size.width}
          className={major ? "stroke-line" : "stroke-border"}
          strokeWidth={major ? 1 : 0.5}
        />,
      );
    }
    return lines;
  }, [showGrid, s, view.x, view.y, size]);

  const source = plan.source;
  const background =
    showBackground && backgroundUrl && source
      ? {
          x: (-source.originX / source.pixelsPerMetre - view.x) * s,
          y: (-source.originY / source.pixelsPerMetre - view.y) * s,
          width: (source.width / source.pixelsPerMetre) * s,
          height: (source.height / source.pixelsPerMetre) * s,
        }
      : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t("toolbar")}>
          {canEdit &&
            tools.map((name, i) => (
              <Button
                key={name}
                size="sm"
                variant={tool === name ? "primary" : "outline"}
                aria-pressed={tool === name}
                onClick={() => {
                  setTool(name);
                  setDraft([]);
                }}
                title={`${t(`tools.${name}`)} (${i + 1})`}
                data-testid={`tool-${name}`}
              >
                {t(`tools.${name}`)}
              </Button>
            ))}
          <span className="mx-1 h-6 w-px bg-border" aria-hidden />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setHistory(undo)}
            disabled={!history.past.length}
            title="Ctrl+Z"
            data-testid="undo"
          >
            {t("undo")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setHistory(redo)}
            disabled={!history.future.length}
            title="Ctrl+Shift+Z"
            data-testid="redo"
          >
            {t("redo")}
          </Button>
          <span className="mx-1 h-6 w-px bg-border" aria-hidden />
          <Button size="sm" variant="ghost" onClick={() => zoom(1.25)} aria-label={t("zoomIn")}>
            +
          </Button>
          <Button size="sm" variant="ghost" onClick={() => zoom(0.8)} aria-label={t("zoomOut")}>
            −
          </Button>
          <Button size="sm" variant="ghost" onClick={fit}>
            {t("fit")}
          </Button>
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
            {t("grid")}
          </label>
          {backgroundUrl && source && (
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <input
                type="checkbox"
                checked={showBackground}
                onChange={(e) => setShowBackground(e.target.checked)}
              />
              {t("background")}
            </label>
          )}
        </div>
        <p className="text-xs text-muted" aria-live="polite">
          {canEdit ? t(`hints.${tool}`) : t("hints.readOnly")}
        </p>
        <svg
          ref={svgRef}
          className={cn(
            "h-[62vh] min-h-[360px] w-full touch-none rounded-2xl border border-border bg-surface select-none",
            tool === "select"
              ? drag?.kind === "pan"
                ? "cursor-grabbing"
                : "cursor-grab"
              : "cursor-crosshair",
          )}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={() => setCursor(null)}
          onDoubleClick={() => tool === "room" && finishRoom()}
          onWheel={onWheel}
          data-testid="plan-canvas"
          role="img"
          aria-label={t("canvasLabel", { rooms: plan.rooms.length, walls: plan.walls.length })}
        >
          {background && (
            <image
              href={backgroundUrl!}
              {...background}
              opacity={0.35}
              preserveAspectRatio="none"
              pointerEvents="none"
            />
          )}
          {gridLines}

          {plan.rooms.map((room) => {
            const off = discrepancies.get(room.id);
            const points = room.polygon
              .map((p) => px(p))
              .map((p) => `${p.x},${p.y}`)
              .join(" ");
            const c = px(centroid(room.polygon));
            const selected = selection?.kind === "room" && selection.id === room.id;
            return (
              <g key={room.id} data-kind="room" data-id={room.id} data-testid={`room-${room.id}`}>
                <polygon
                  points={points}
                  className={cn(
                    off ? "fill-red-500/15 stroke-red-700" : "fill-accent/10 stroke-accent/50",
                    selected && "fill-accent/25 stroke-accent",
                  )}
                  strokeWidth={selected ? 2 : 1}
                  strokeDasharray={selected ? undefined : "4 3"}
                />
                <text
                  x={c.x}
                  y={c.y - 6}
                  textAnchor="middle"
                  className="fill-foreground text-[12px] font-medium"
                  pointerEvents="none"
                >
                  {room.name}
                </text>
                <text
                  x={c.x}
                  y={c.y + 10}
                  textAnchor="middle"
                  className={cn("text-[11px]", off ? "fill-red-700" : "fill-muted")}
                  pointerEvents="none"
                >
                  {fmt(roomArea(room), 1)} m²{room.labelArea ? ` / ${fmt(room.labelArea, 1)}` : ""}
                </text>
              </g>
            );
          })}

          {plan.walls.map((wall) => {
            const a = px(wall.a);
            const b = px(wall.b);
            const selected = selection?.kind === "wall" && selection.id === wall.id;
            return (
              <line
                key={wall.id}
                data-kind="wall"
                data-id={wall.id}
                data-testid={`wall-${wall.id}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                strokeWidth={Math.max(3, wall.thickness * s)}
                strokeLinecap="square"
                className={selected ? "stroke-accent" : "stroke-foreground"}
              />
            );
          })}

          {plan.openings.map((opening) => {
            const wall = plan.walls.find((w) => w.id === opening.wallId);
            if (!wall) return null;
            const a = px(pointOnWall(wall, opening.offset));
            const b = px(pointOnWall(wall, opening.offset + opening.width));
            const selected = selection?.kind === "opening" && selection.id === opening.id;
            const width = Math.max(3, wall.thickness * s) + 2;
            return (
              <g
                key={opening.id}
                data-kind="opening"
                data-id={opening.id}
                data-testid={`opening-${opening.id}`}
              >
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={width} className="stroke-surface" />
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  strokeWidth={opening.kind === "window" ? 3 : 2}
                  strokeDasharray={opening.kind === "door" ? "5 3" : undefined}
                  className={
                    selected
                      ? "stroke-accent"
                      : opening.kind === "window"
                        ? "stroke-sky-600"
                        : "stroke-sand-ink"
                  }
                />
              </g>
            );
          })}

          {canEdit && tool === "select" && selectedWall && (
            <>
              {(["a", "b"] as const).map((end) => {
                const p = px(selectedWall[end]);
                return (
                  <circle
                    key={end}
                    data-handle={`wall:${selectedWall.id}:${end}`}
                    cx={p.x}
                    cy={p.y}
                    r={7}
                    className="cursor-move fill-surface stroke-accent"
                    strokeWidth={2}
                  />
                );
              })}
            </>
          )}
          {canEdit &&
            tool === "select" &&
            selectedRoom?.polygon.map((v, i) => {
              const p = px(v);
              return (
                <rect
                  key={i}
                  data-handle={`room:${selectedRoom.id}:${i}`}
                  x={p.x - 6}
                  y={p.y - 6}
                  width={12}
                  height={12}
                  className="cursor-move fill-surface stroke-accent"
                  strokeWidth={2}
                />
              );
            })}

          {(plan.cameras ?? []).map((c) => {
            const p = px({ x: c.x, y: c.y });
            const a = (c.angle * Math.PI) / 180;
            const selected = selection?.kind === "camera" && selection.id === c.id;
            return (
              <g key={c.id} data-kind="camera" data-id={c.id} data-testid={`camera-${c.id}`}>
                <line
                  x1={p.x}
                  y1={p.y}
                  x2={p.x + Math.cos(a) * 22}
                  y2={p.y + Math.sin(a) * 22}
                  className="stroke-accent"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={selected ? 9 : 7}
                  data-handle={canEdit && tool === "select" ? `camera:${c.id}:0` : undefined}
                  className={cn("fill-accent stroke-surface", canEdit && tool === "select" && "cursor-move")}
                  strokeWidth={2}
                />
              </g>
            );
          })}

          {draft.length > 0 && cursor && (
            <polyline
              points={[...draft, cursor]
                .map((p) => px(p))
                .map((p) => `${p.x},${p.y}`)
                .join(" ")}
              className="fill-none stroke-accent"
              strokeWidth={tool === "wall" ? Math.max(3, DEFAULT_WALL * s) : 1.5}
              strokeDasharray={tool === "room" ? "6 4" : undefined}
              pointerEvents="none"
            />
          )}
          {draft.map((p, i) => {
            const q = px(p);
            return <circle key={i} cx={q.x} cy={q.y} r={4} className="fill-accent" pointerEvents="none" />;
          })}
          {cursor && (tool === "wall" || tool === "room") && (
            <>
              <circle
                cx={px(cursor).x}
                cy={px(cursor).y}
                r={4}
                className="fill-none stroke-accent"
                pointerEvents="none"
              />
              {draft.length > 0 && (
                <text
                  x={px(cursor).x + 10}
                  y={px(cursor).y - 10}
                  className="fill-accent text-[11px]"
                  pointerEvents="none"
                >
                  {fmt(Math.hypot(cursor.x - draft.at(-1)!.x, cursor.y - draft.at(-1)!.y))} m
                </text>
              )}
            </>
          )}
        </svg>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted">
          <div>
            <dt className="inline">{t("totalArea")}: </dt>
            <dd className="inline text-foreground" data-testid="total-area">
              {fmt(total, 1)} m²
            </dd>
            {unitArea ? <span> · {t("unitArea", { area: fmt(unitArea, 1) })}</span> : null}
          </div>
          <div>
            {t("counts", {
              walls: plan.walls.length,
              openings: plan.openings.length,
              rooms: plan.rooms.length,
            })}
          </div>
          {discrepancies.size > 0 && (
            <div className="text-red-700" data-testid="discrepancies">
              {t("discrepancies", { n: discrepancies.size })}
            </div>
          )}
        </dl>
      </div>

      <aside className="flex flex-col gap-5">
        <Panel title={t("properties")}>
          {!selection && <p className="text-sm text-muted">{t("nothingSelected")}</p>}
          {selectedWall && (
            <div className="flex flex-col gap-3" data-testid="wall-props">
              <NumberField
                label={t("fields.length")}
                value={wallLength(selectedWall)}
                disabled={!canEdit}
                onCommit={(length) => {
                  const current = wallLength(selectedWall) || 1;
                  const k = length / current;
                  const b = {
                    x: round(selectedWall.a.x + (selectedWall.b.x - selectedWall.a.x) * k),
                    y: round(selectedWall.a.y + (selectedWall.b.y - selectedWall.a.y) * k),
                  };
                  change({
                    ...plan,
                    walls: plan.walls.map((w) => (w.id === selectedWall.id ? { ...w, b } : w)),
                  });
                }}
              />
              <NumberField
                label={t("fields.thickness")}
                value={selectedWall.thickness}
                min={0.05}
                max={1}
                disabled={!canEdit}
                onCommit={(thickness) =>
                  change({
                    ...plan,
                    walls: plan.walls.map((w) => (w.id === selectedWall.id ? { ...w, thickness } : w)),
                  })
                }
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selectedWall.exterior}
                  disabled={!canEdit}
                  onChange={(e) =>
                    change({
                      ...plan,
                      walls: plan.walls.map((w) =>
                        w.id === selectedWall.id ? { ...w, exterior: e.target.checked } : w,
                      ),
                    })
                  }
                />
                {t("fields.exterior")}
              </label>
            </div>
          )}
          {selectedOpening && (
            <div className="flex flex-col gap-3" data-testid="opening-props">
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-xs text-muted">{t("fields.kind")}</span>
                <Select
                  value={selectedOpening.kind}
                  disabled={!canEdit}
                  onChange={(e) =>
                    change({
                      ...plan,
                      openings: plan.openings.map((o) =>
                        o.id === selectedOpening.id ? { ...o, kind: e.target.value as "door" | "window" } : o,
                      ),
                    })
                  }
                >
                  <option value="door">{t("tools.door")}</option>
                  <option value="window">{t("tools.window")}</option>
                </Select>
              </label>
              {(["width", "offset"] as const).map((field) => (
                <NumberField
                  key={field}
                  label={t(`fields.${field}`)}
                  value={selectedOpening[field]}
                  disabled={!canEdit}
                  onCommit={(value) => {
                    const wall = plan.walls.find((w) => w.id === selectedOpening.wallId)!;
                    change({
                      ...plan,
                      openings: plan.openings.map((o) =>
                        o.id === selectedOpening.id ? clampOpening({ ...o, [field]: value }, wall) : o,
                      ),
                    });
                  }}
                />
              ))}
            </div>
          )}
          {selectedRoom && (
            <div className="flex flex-col gap-3" data-testid="room-props">
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-xs text-muted">{t("fields.name")}</span>
                <Input
                  key={selectedRoom.id}
                  defaultValue={selectedRoom.name}
                  maxLength={60}
                  disabled={!canEdit}
                  data-testid="room-name"
                  onBlur={(e) =>
                    e.target.value !== selectedRoom.name &&
                    change({
                      ...plan,
                      rooms: plan.rooms.map((r) =>
                        r.id === selectedRoom.id ? { ...r, name: e.target.value } : r,
                      ),
                    })
                  }
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-xs text-muted">{t("fields.type")}</span>
                <Select
                  value={selectedRoom.type}
                  disabled={!canEdit}
                  onChange={(e) =>
                    change({
                      ...plan,
                      rooms: plan.rooms.map((r) =>
                        r.id === selectedRoom.id ? { ...r, type: e.target.value as RoomType } : r,
                      ),
                    })
                  }
                >
                  {roomTypes.map((type) => (
                    <option key={type} value={type}>
                      {t(`roomTypes.${type}`)}
                    </option>
                  ))}
                </Select>
              </label>
              <p className="text-sm">
                {t("fields.area")}: <strong>{fmt(roomArea(selectedRoom))} m²</strong>
              </p>
              <NumberField
                label={t("fields.labelArea")}
                value={selectedRoom.labelArea ?? null}
                min={0.1}
                disabled={!canEdit}
                testId="label-area"
                onCommit={(labelArea) =>
                  change({
                    ...plan,
                    rooms: plan.rooms.map((r) =>
                      r.id === selectedRoom.id ? { ...r, labelArea: labelArea || undefined } : r,
                    ),
                  })
                }
              />
              {discrepancies.get(selectedRoom.id) && (
                <p className="text-sm text-red-700" role="alert">
                  {t("discrepancy", {
                    diff: fmt(Math.abs(discrepancies.get(selectedRoom.id)!.diff) * 100, 1),
                  })}
                </p>
              )}
            </div>
          )}
          {selectedCamera && (
            <div className="flex flex-col gap-3" data-testid="camera-props">
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-xs text-muted">{t("fields.photo")}</span>
                <Select
                  value={selectedCamera.assetId}
                  disabled={!canEdit}
                  data-testid="camera-photo"
                  onChange={(e) =>
                    change({
                      ...plan,
                      cameras: (plan.cameras ?? []).map((c) =>
                        c.id === selectedCamera.id ? { ...c, assetId: e.target.value } : c,
                      ),
                    })
                  }
                >
                  {photos.map((ph) => (
                    <option key={ph.id} value={ph.id}>
                      {ph.name}
                    </option>
                  ))}
                  {!photos.some((ph) => ph.id === selectedCamera.assetId) && (
                    <option value={selectedCamera.assetId}>{t("fields.missingPhoto")}</option>
                  )}
                </Select>
              </label>
              <NumberField
                label={t("fields.direction")}
                value={selectedCamera.angle}
                min={-360}
                max={360}
                disabled={!canEdit}
                onCommit={(angle) =>
                  change({
                    ...plan,
                    cameras: (plan.cameras ?? []).map((c) =>
                      c.id === selectedCamera.id ? { ...c, angle } : c,
                    ),
                  })
                }
              />
            </div>
          )}
          {canEdit && selection && (
            <Button size="sm" variant="ghost" className="self-start text-red-700" onClick={removeSelected}>
              {t("delete")}
            </Button>
          )}
        </Panel>

        <Panel title={t("planSettings")}>
          <NumberField
            label={t("fields.ceilingHeight")}
            value={plan.ceilingHeight}
            min={2}
            max={6}
            disabled={!canEdit}
            testId="ceiling-height"
            onCommit={(ceilingHeight) => change({ ...plan, ceilingHeight })}
          />
        </Panel>

        {canEdit && (
          <Panel title={t("calibration.title")}>
            <p className="text-xs text-muted">{t("calibration.hint")}</p>
            <div className="flex items-end gap-2">
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="text-xs text-muted">{t("calibration.totalArea")}</span>
                <Input
                  inputMode="decimal"
                  value={areaInput}
                  onChange={(e) => setAreaInput(e.target.value)}
                  data-testid="calibrate-area"
                />
              </label>
              <Button
                size="sm"
                variant="outline"
                disabled={!plan.rooms.length || !(Number(areaInput.replace(",", ".")) > 0)}
                onClick={() => change(calibrateByTotalArea(plan, Number(areaInput.replace(",", "."))))}
                data-testid="calibrate-area-apply"
              >
                {t("calibration.apply")}
              </Button>
            </div>
            <div className="flex items-end gap-2">
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="text-xs text-muted">{t("calibration.wallLength")}</span>
                <Input
                  inputMode="decimal"
                  value={lengthInput}
                  onChange={(e) => setLengthInput(e.target.value)}
                  disabled={!selectedWall}
                  placeholder={selectedWall ? fmt(wallLength(selectedWall)) : t("calibration.selectWall")}
                />
              </label>
              <Button
                size="sm"
                variant="outline"
                disabled={!selectedWall || !(Number(lengthInput.replace(",", ".")) > 0)}
                onClick={() => {
                  change(
                    calibrateByWallLength(plan, selectedWall!.id, Number(lengthInput.replace(",", "."))),
                  );
                  setLengthInput("");
                }}
              >
                {t("calibration.apply")}
              </Button>
            </div>
          </Panel>
        )}

        <Panel title={t("versions.title")}>
          {canEdit && (
            <div className="flex flex-col gap-2">
              <Input
                placeholder={t("versions.note")}
                value={note}
                maxLength={200}
                onChange={(e) => setNote(e.target.value)}
              />
              <Button onClick={save} disabled={saving || !dirty} data-testid="save-plan">
                {dirty ? t("save") : t("savedState")}
              </Button>
            </div>
          )}
          {status && (
            <p
              className={cn("text-sm", status.tone === "error" ? "text-red-700" : "text-accent")}
              role={status.tone === "error" ? "alert" : "status"}
            >
              {status.text}
            </p>
          )}
          <ol className="flex flex-col divide-y divide-border text-sm" data-testid="versions">
            {versions.map((version, i) => (
              <li key={version.id} className="flex items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">#{version.number}</span>{" "}
                  <span className="text-muted">
                    {t(`versions.origin.${origins.find((o) => o === version.origin) ?? "edited"}`)}
                    {version.note ? ` · ${version.note}` : ""}
                  </span>
                  <br />
                  <time className="text-xs text-faint" dateTime={version.createdAt}>
                    {new Date(version.createdAt).toLocaleString()}
                  </time>
                </span>
                {i === 0 ? (
                  <span className="caps text-[10px] text-accent">{t("versions.current")}</span>
                ) : (
                  canEdit && (
                    <Button size="sm" variant="ghost" onClick={() => restore(version.id)}>
                      {t("versions.restore")}
                    </Button>
                  )
                )}
              </li>
            ))}
            {versions.length === 0 && <li className="py-2 text-muted">{t("versions.empty")}</li>}
          </ol>
        </Panel>
      </aside>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
      <h2 className="caps text-xs text-muted">{title}</h2>
      {children}
    </section>
  );
}

/** Number input that applies its value on blur / Enter (one undo step per change). */
function NumberField({
  label,
  value,
  onCommit,
  min = 0.01,
  max = 1000,
  disabled,
  testId,
}: {
  label: string;
  value: number | null;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  testId?: string;
}) {
  const shown = value === null ? "" : String(round(value, 2));
  const [text, setText] = useState(shown);
  const [prev, setPrev] = useState(shown);
  if (prev !== shown) {
    setPrev(shown);
    setText(shown);
  }
  const apply = () => {
    const n = Number(text.replace(",", "."));
    if (text.trim() === "" && value !== null) onCommit(0);
    else if (Number.isFinite(n) && n >= min && n <= max && String(round(n, 2)) !== shown)
      onCommit(round(n, 3));
    else setText(shown);
  };
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-xs text-muted">{label}</span>
      <Input
        inputMode="decimal"
        value={text}
        disabled={disabled}
        data-testid={testId}
        onChange={(e) => setText(e.target.value)}
        onBlur={apply}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
      />
    </label>
  );
}
