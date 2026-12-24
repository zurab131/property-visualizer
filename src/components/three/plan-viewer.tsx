"use client";

import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BufferAttribute,
  BufferGeometry,
  type Group,
  type Object3D,
  PMREMGenerator,
  Raycaster,
  ShapeUtils,
  Vector2,
  Vector3,
  type Camera,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Button } from "@/components/ui/button";
import { finishLook, type FinishLook } from "@/config/finishes";
import { targetStages, type StyleOption, type TargetStage } from "@/config/generation";
import { bounds, centroid, roomArea } from "@/lib/floorplan/geometry";
import {
  bestViewDirection,
  buildWalls,
  canStand,
  EYE_HEIGHT,
  furnish,
  startPoint,
  walk,
} from "@/lib/floorplan/model3d";
import type { Plan, Point } from "@/lib/floorplan/schema";
import { cn } from "@/lib/utils";
import { Furniture } from "./furniture";
import { PhotoOverlay } from "./photo-overlay";
import { floorTexture } from "./textures";

export interface ViewerPhoto {
  id: string;
  name: string;
}

type Mode = "dollhouse" | "walk";

/** Exposed for tests and the performance check (time to first rendered frame). */
declare global {
  interface Window {
    __viewerReadyAt?: number;
  }
}

const TRANSITION_MS = 900;
const WALK_SPEED = 1.4;
const RUN_SPEED = 3;
const TURN_SPEED = 1.8;

/** Triangulated floor / ceiling polygon at height y; UVs in metres for repeating textures. */
function polygonGeometry(points: Point[], y: number, facingUp: boolean) {
  const contour = points.map((p) => new Vector2(p.x, p.y));
  const triangles = ShapeUtils.triangulateShape(contour, []);
  const positions: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  for (const tri of triangles) {
    const [a, first, second] = tri.map((i) => points[i]!) as [Point, Point, Point];
    let b = first;
    let c = second;
    // Normal y of (b-a)×(c-a) in the xz plane (z = plan y).
    const ny = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y);
    if (ny > 0 !== facingUp) [b, c] = [c, b];
    for (const p of [a, b, c]) {
      positions.push(p.x, y, p.y);
      uvs.push(p.x, p.y);
      normals.push(0, facingUp ? 1 : -1, 0);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  return geometry;
}

const FOV = 55;

/** What the public tour does with the viewer from outside. */
export interface ViewerApi {
  /** JPEG data URL of the current view, at most 1280 px wide (for a buyer's request) */
  snapshot: () => string | null;
}

export interface ViewerFinish {
  stage: TargetStage;
  style: string | null;
  furniture: boolean;
}

export function PlanViewer({
  plan,
  styles,
  photos,
  finish,
  photoSource,
  onActivity,
  apiRef,
  watermark,
  formatArea = (m2) => `${m2.toFixed(1)} m²`,
  exports = true,
}: {
  plan: Plan;
  styles: StyleOption[];
  photos: ViewerPhoto[];
  /** Controlled finish (public tour packages); without it the viewer shows its own finish bar */
  finish?: ViewerFinish;
  /** Where a camera point's photo and its renovation come from; default: the cabinet's private routes */
  photoSource?: (assetId: string) => { before: string; after: string | null };
  onActivity?: (kind: "mode" | "photo") => void;
  apiRef?: React.RefObject<ViewerApi | null>;
  watermark?: string | null;
  formatArea?: (m2: number) => string;
  exports?: boolean;
}) {
  const t = useTranslations("viewer");
  const tStage = useTranslations("generation.stages");
  const [mode, setMode] = useState<Mode>("dollhouse");
  const [stage, setStage] = useState<TargetStage>("finished");
  const [styleKey, setStyleKey] = useState(styles[0]?.key ?? "");
  const [withFurniture, setWithFurniture] = useState(true);
  const [ready, setReady] = useState(false);
  const [photo, setPhotoState] = useState<string | null>(null);
  const setPhoto = useCallback(
    (assetId: string | null) => {
      if (assetId) onActivity?.("photo");
      setPhotoState(assetId);
    },
    [onActivity],
  );
  const [walkTarget, setWalkTarget] = useState<Point | null>(null);
  const container = useRef<HTMLDivElement>(null);
  // Soft shadows cost too much on phones; desktops get them.
  const [richLighting] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches,
  );
  const cameraLabel = useRef<HTMLSpanElement>(null);
  const exporter = useRef<{
    png: () => string;
    jpeg: (maxWidth: number) => string;
    glb: () => Promise<ArrayBuffer>;
  } | null>(null);
  const held = useRef(new Set<string>());

  const activeStage = finish?.stage ?? stage;
  const activeFurniture = finish ? finish.furniture : withFurniture;
  const style = styles.find((s) => s.key === (finish ? finish.style : styleKey));
  const look = useMemo(() => finishLook(activeStage, style), [activeStage, style]);
  const furniture = useMemo(
    () => (look.furniture && activeFurniture ? furnish(plan) : []),
    [look, plan, activeFurniture],
  );
  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      snapshot: () => exporter.current?.jpeg(1280) ?? null,
    };
  }, [apiRef]);
  const typedRooms = plan.rooms.some((r) => r.type !== "other");
  const labels = useRef<HTMLDivElement>(null);
  const labelPoints = useMemo(
    () => plan.rooms.map((r) => ({ c: centroid(r.polygon), v: new Vector3() })),
    [plan.rooms],
  );
  const placeLabels = useCallback(
    (camera: Camera | null) => {
      const layer = labels.current;
      if (!layer) return;
      layer.hidden = !camera;
      if (!camera) return;
      const { width, height } = layer.getBoundingClientRect();
      labelPoints.forEach(({ c, v }, i) => {
        const el = layer.children[i] as HTMLElement | undefined;
        if (!el) return;
        v.set(c.x, 0.05, c.y).project(camera);
        const off = v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05;
        el.style.visibility = off ? "hidden" : "visible";
        el.style.transform = `translate(${((v.x + 1) / 2) * width}px, ${((1 - v.y) / 2) * height}px) translate(-50%, -50%)`;
      });
    },
    [labelPoints],
  );
  const photoPoints = (plan.cameras ?? []).filter((c) => photos.some((p) => p.id === c.assetId));

  const enterWalk = useCallback((at?: Point) => {
    setWalkTarget(at ?? null);
    setMode("walk");
  }, []);

  function download(url: string, name: string) {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
  }

  async function exportGlb() {
    const buffer = await exporter.current?.glb();
    if (!buffer) return;
    const url = URL.createObjectURL(new Blob([buffer], { type: "model/gltf-binary" }));
    download(url, "plan.glb");
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        ref={container}
        className="relative h-[70vh] min-h-[420px] overflow-hidden rounded-2xl border border-border bg-paper-deep"
        data-testid="viewer"
        data-mode={mode}
        data-ready={ready ? "true" : "false"}
      >
        <Canvas
          shadows={richLighting}
          dpr={[1, 1.75]}
          camera={{ fov: FOV, near: 0.05, far: 300, position: [10, 12, 14] }}
          gl={{ antialias: true }}
          aria-label={t("canvasLabel", { rooms: plan.rooms.length })}
          role="img"
        >
          <Scene
            plan={plan}
            look={look}
            furniture={furniture}
            mode={mode}
            shadows={richLighting}
            walkTarget={walkTarget}
            held={held}
            photos={photos}
            onWalk={enterWalk}
            onPhoto={setPhoto}
            onReady={() => {
              if (window.__viewerReadyAt === undefined) window.__viewerReadyAt = performance.now();
              setReady(true);
            }}
            onCamera={(x, y, z) => {
              const el = cameraLabel.current;
              if (!el) return;
              el.dataset.x = x;
              el.dataset.y = y;
              el.dataset.z = z;
            }}
            onLabels={placeLabels}
            registerExporter={(api) => (exporter.current = api)}
          />
        </Canvas>
        <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" hidden>
          {plan.rooms.map((room) => (
            <div
              key={room.id}
              className="absolute start-0 top-0 rounded-full bg-surface/85 px-2 py-0.5 text-center text-[11px] leading-tight whitespace-nowrap shadow-sm rtl:start-auto rtl:left-0"
              data-testid="room-label"
            >
              {room.name}
              <span className="ms-1 text-muted">{formatArea(roomArea(room))}</span>
            </div>
          ))}
        </div>

        {!ready && (
          <div className="absolute inset-0 grid place-items-center text-sm text-muted" role="status">
            {t("loading")}
          </div>
        )}

        <div className="absolute start-3 top-3 flex gap-1 rounded-full bg-surface/90 p-1 shadow-sm backdrop-blur">
          {(["dollhouse", "walk"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              data-testid={`mode-${m}`}
              onClick={() => {
                if (m !== mode) onActivity?.("mode");
                if (m === "walk") enterWalk();
                else setMode("dollhouse");
              }}
              className={cn(
                "rounded-full px-3 py-1.5 text-xs font-medium transition",
                mode === m ? "bg-foreground text-background" : "hover:bg-border/60",
              )}
            >
              {t(`modes.${m}`)}
            </button>
          ))}
        </div>

        <div className={cn("absolute end-3 top-3 flex gap-1", exports && "max-sm:top-16")}>
          {exports && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="bg-surface/90"
                onClick={() => exporter.current && download(exporter.current.png(), "plan.png")}
                data-testid="export-png"
              >
                PNG
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="bg-surface/90"
                onClick={exportGlb}
                data-testid="export-glb"
              >
                GLB
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant="outline"
            className="bg-surface/90"
            onClick={() =>
              document.fullscreenElement ? document.exitFullscreen() : container.current?.requestFullscreen()
            }
          >
            {t("fullscreen")}
          </Button>
        </div>

        <p className="pointer-events-none absolute inset-x-3 bottom-3 text-center text-xs text-foreground/70 max-sm:top-28 max-sm:bottom-auto">
          {t(mode === "walk" ? (richLighting ? "hints.walk" : "hints.walkTouch") : "hints.dollhouse")}
        </p>

        {mode === "walk" && (
          <div className="absolute end-4 bottom-10 flex flex-col gap-2 [@media(pointer:fine)]:hidden">
            <HoldButton held={held} action="forward" label={t("forward")}>
              ▲
            </HoldButton>
            <HoldButton held={held} action="back" label={t("back")}>
              ▼
            </HoldButton>
          </div>
        )}
        {photoPoints.length > 0 && (
          <div
            className="absolute start-3 bottom-10 flex max-h-[40%] max-w-[45%] flex-col gap-1 overflow-y-auto"
            aria-label={t("photos")}
            role="group"
            data-testid="photo-points"
          >
            {photoPoints.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setPhoto(c.assetId)}
                className="truncate rounded-full bg-surface/90 px-3 py-1 text-start text-xs shadow-sm hover:bg-surface"
              >
                <span aria-hidden className="me-1 inline-block size-2 rounded-full bg-accent" />
                {photos.find((p) => p.id === c.assetId)?.name}
              </button>
            ))}
          </div>
        )}
        {watermark && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden"
            data-testid="watermark"
          >
            <span className="-rotate-12 font-serif text-4xl whitespace-nowrap text-foreground/15 select-none sm:text-6xl">
              {watermark}
            </span>
          </div>
        )}
        <span ref={cameraLabel} className="sr-only" data-testid="camera" />

        {photo && (
          <PhotoOverlay
            assetId={photo}
            source={photoSource?.(photo)}
            name={photos.find((p) => p.id === photo)?.name ?? ""}
            onClose={() => setPhoto(null)}
          />
        )}
      </div>

      {!finish && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3" data-testid="finish-bar">
          <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("stage")}>
            {targetStages.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={stage === s}
                onClick={() => setStage(s)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs transition",
                  stage === s
                    ? "border-foreground bg-foreground text-background"
                    : "border-border hover:bg-surface",
                )}
              >
                {tStage(s)}
              </button>
            ))}
          </div>
          {stage === "finished" && (
            <>
              <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("style")}>
                {styles.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    role="radio"
                    aria-checked={styleKey === s.key}
                    onClick={() => setStyleKey(s.key)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition",
                      styleKey === s.key ? "border-accent bg-surface" : "border-border hover:bg-surface",
                    )}
                  >
                    <span className="flex" aria-hidden>
                      {s.swatches.map((c) => (
                        <span
                          key={c}
                          className="-me-1 size-3 rounded-full border border-white"
                          style={{ background: c }}
                        />
                      ))}
                    </span>
                    {s.name}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={withFurniture}
                  onChange={(e) => setWithFurniture(e.target.checked)}
                />
                {t("furniture")}
              </label>
            </>
          )}
        </div>
      )}
      {!finish && stage === "finished" && withFurniture && !typedRooms && (
        <p className="text-xs text-muted">{t("noRoomTypes")}</p>
      )}
    </div>
  );
}

// --- scene ---------------------------------------------------------------------------------

type Animation = {
  fromPos: Vector3;
  toPos: Vector3;
  fromLook: Vector3;
  toLook: Vector3;
  start: number;
  done: () => void;
};

function Scene({
  plan,
  look,
  furniture,
  mode,
  shadows,
  walkTarget,
  held,
  photos,
  onWalk,
  onPhoto,
  onReady,
  onCamera,
  onLabels,
  registerExporter,
}: {
  plan: Plan;
  look: FinishLook;
  furniture: ReturnType<typeof furnish>;
  mode: Mode;
  shadows: boolean;
  walkTarget: Point | null;
  held: React.RefObject<Set<string>>;
  photos: ViewerPhoto[];
  onWalk: (at?: Point) => void;
  onPhoto: (assetId: string) => void;
  onReady: () => void;
  onCamera: (x: string, y: string, z: string) => void;
  /** Places the room labels over the canvas each frame; `null` hides them. */
  onLabels: (camera: Camera | null) => void;
  registerExporter: (api: {
    png: () => string;
    jpeg: (maxWidth: number) => string;
    glb: () => Promise<ArrayBuffer>;
  }) => void;
}) {
  const get = useThree((state) => state.get);
  const model = useRef<Group>(null);
  const markers = useRef<Group>(null);
  const floors = useRef<Group>(null);
  const [animating, setAnimating] = useState(false);
  const animation = useRef<Animation | null>(null);
  const position = useRef<Point>(startPoint(plan));
  const yaw = useRef(0);
  const pitch = useRef(0);
  const readyFired = useRef(false);
  const frame = useRef(0);

  const walls = useMemo(() => buildWalls(plan), [plan]);
  const box = useMemo(() => bounds(plan), [plan]);
  const centre = useMemo(() => new Vector3((box.minX + box.maxX) / 2, 0, (box.minY + box.maxY) / 2), [box]);
  const span = Math.max(box.maxX - box.minX, box.maxY - box.minY, 4);
  const aspect = useThree((state) => state.size.width / Math.max(1, state.size.height));
  // Frame the whole flat in the view, portrait phones included.
  const dollhousePose = useMemo(() => {
    const radius = Math.hypot(box.maxX - box.minX, box.maxY - box.minY, plan.ceilingHeight) / 2 + 0.6;
    const vfov = (FOV * Math.PI) / 180;
    const fov = Math.min(vfov, 2 * Math.atan(Math.tan(vfov / 2) * aspect));
    const distance = radius / Math.sin(fov / 2);
    const dir = new Vector3(0.35, 1.05, 0.95).normalize();
    return { pos: centre.clone().add(dir.multiplyScalar(distance)), look: centre.clone() };
  }, [box, centre, aspect, plan.ceilingHeight]);

  const floorGeometries = useMemo(
    () =>
      plan.rooms.map((room) => ({
        room,
        floor: polygonGeometry(room.polygon, 0.002, true),
        ceiling: polygonGeometry(room.polygon, plan.ceilingHeight, false),
      })),
    [plan],
  );
  useEffect(
    () => () => {
      for (const g of floorGeometries) {
        g.floor.dispose();
        g.ceiling.dispose();
      }
    },
    [floorGeometries],
  );

  // Soft image-based lighting from a procedural room (no downloads).
  // Phones skip it: prefiltering the environment compiles and runs several shaders up front.
  const environment = useMemo(() => {
    if (!shadows) return null;
    const pmrem = new PMREMGenerator(get().gl);
    const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    return texture;
  }, [get, shadows]);
  useEffect(() => () => environment?.dispose(), [environment]);

  // Initial dollhouse view (once: later resizes keep where the user put the camera).
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current) return;
    placed.current = true;
    const { camera } = get();
    camera.position.copy(dollhousePose.pos);
    camera.lookAt(dollhousePose.look);
  }, [get, dollhousePose]);

  const animateTo = useCallback(
    (toPos: Vector3, toLook: Vector3, done: () => void) => {
      const { camera } = get();
      const dir = new Vector3();
      camera.getWorldDirection(dir);
      animation.current = {
        fromPos: camera.position.clone(),
        toPos,
        fromLook: camera.position.clone().add(dir.multiplyScalar(3)),
        toLook,
        start: performance.now(),
        done,
      };
      setAnimating(true);
    },
    [get],
  );

  // Mode changes: fly the camera between the overview and eye height.
  const previousMode = useRef<Mode>("dollhouse");
  useEffect(() => {
    const from = previousMode.current;
    previousMode.current = mode;
    if (mode === "walk") {
      const at =
        walkTarget && canStand(plan, walkTarget)
          ? walkTarget
          : from === "walk"
            ? position.current
            : startPoint(plan);
      position.current = at;
      const dir = new Vector3();
      const open = bestViewDirection(plan, at);
      if (from !== "walk") dir.set(open.x, 0, open.y);
      else get().camera.getWorldDirection(dir);
      dir.y = 0;
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
      dir.normalize();
      const eye = new Vector3(at.x, EYE_HEIGHT, at.y);
      animateTo(eye, eye.clone().add(dir.clone().multiplyScalar(2)), () => {
        yaw.current = Math.atan2(-dir.x, -dir.z);
        pitch.current = 0;
      });
    } else if (from === "walk") {
      animateTo(dollhousePose.pos.clone(), dollhousePose.look.clone(), () => undefined);
    }
  }, [mode, walkTarget, plan, get, animateTo, dollhousePose]);

  // Keyboard (walk mode).
  useEffect(() => {
    const map: Record<string, string> = {
      KeyW: "forward",
      ArrowUp: "forward",
      KeyS: "back",
      ArrowDown: "back",
      KeyA: "left",
      KeyD: "right",
      ArrowLeft: "turnLeft",
      ArrowRight: "turnRight",
      ShiftLeft: "run",
      ShiftRight: "run",
    };
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      const action = map[e.code];
      if (!action || mode !== "walk") return;
      e.preventDefault();
      held.current.add(action);
    };
    const up = (e: KeyboardEvent) => {
      const action = map[e.code];
      if (action) held.current.delete(action);
    };
    const clear = () => held.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, [held, mode]);

  // Pointer: drag to look (walk), click / tap to move or open a photo.
  useEffect(() => {
    const el = get().gl.domElement;
    let start: { x: number; y: number; last: { x: number; y: number }; id: number } | null = null;
    const raycaster = new Raycaster();
    const pick = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const ndc = new Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, get().camera);
      const targets: Object3D[] = [];
      if (markers.current) targets.push(markers.current);
      if (model.current) targets.push(model.current);
      // Look through furniture to the floor under it; walls and photo markers stop the ray.
      return raycaster
        .intersectObjects(targets, true)
        .find((h) => h.object.userData.assetId || h.object.userData.floor || h.object.userData.wall);
    };
    const down = (e: PointerEvent) => {
      start = { x: e.clientX, y: e.clientY, last: { x: e.clientX, y: e.clientY }, id: e.pointerId };
    };
    const move = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id || mode !== "walk" || animation.current) return;
      const dx = e.clientX - start.last.x;
      const dy = e.clientY - start.last.y;
      start.last = { x: e.clientX, y: e.clientY };
      const k = e.pointerType === "touch" ? 0.006 : 0.004;
      yaw.current += dx * k;
      pitch.current = Math.max(-1.2, Math.min(1.2, pitch.current - dy * k));
    };
    const up = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y);
      start = null;
      if (moved > 6 || animation.current) return;
      const hit = pick(e);
      if (!hit) return;
      const assetId = hit.object.userData.assetId as string | undefined;
      if (assetId) {
        onPhoto(assetId);
        return;
      }
      let at = { x: hit.point.x, y: hit.point.z };
      if (hit.object.userData.wall) {
        // A tap on a wall means "go there": stand just in front of it, on the camera's side.
        const back = raycaster.ray.direction.clone().setY(0);
        if (back.lengthSq() < 1e-6) return;
        back.normalize().multiplyScalar(-0.45);
        at = { x: at.x + back.x, y: at.y + back.z };
        if (!canStand(plan, at)) return;
      } else if (!hit.object.userData.floor) return;
      if (mode === "dollhouse") {
        onWalk(at);
      } else if (canStand(plan, at)) {
        const eye = new Vector3(at.x, EYE_HEIGHT, at.y);
        const dir = new Vector3(-Math.sin(yaw.current), 0, -Math.cos(yaw.current));
        animateTo(eye, eye.clone().add(dir.multiplyScalar(2)), () => {
          position.current = at;
          pitch.current = 0;
        });
      }
    };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [get, mode, plan, onWalk, onPhoto, animateTo]);

  useEffect(() => {
    registerExporter({
      png: () => {
        const { gl, scene, camera } = get();
        gl.render(scene, camera);
        return gl.domElement.toDataURL("image/png");
      },
      jpeg: (maxWidth) => {
        const { gl, scene, camera } = get();
        gl.render(scene, camera);
        const src = gl.domElement;
        const k = Math.min(1, maxWidth / src.width);
        const out = document.createElement("canvas");
        out.width = Math.round(src.width * k);
        out.height = Math.round(src.height * k);
        out.getContext("2d")!.drawImage(src, 0, 0, out.width, out.height);
        return out.toDataURL("image/jpeg", 0.8);
      },
      glb: async () => {
        const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
        return (await new GLTFExporter().parseAsync(model.current!, { binary: true })) as ArrayBuffer;
      },
    });
  }, [get, registerExporter]);

  useFrame(({ camera }, delta) => {
    const anim = animation.current;
    if (anim) {
      const t = Math.min(1, (performance.now() - anim.start) / TRANSITION_MS);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      camera.position.lerpVectors(anim.fromPos, anim.toPos, e);
      camera.lookAt(new Vector3().lerpVectors(anim.fromLook, anim.toLook, e));
      if (t >= 1) {
        animation.current = null;
        anim.done();
        setAnimating(false);
      }
    } else if (mode === "walk") {
      const keys = held.current;
      const dt = Math.min(delta, 0.1);
      if (keys.has("turnLeft")) yaw.current += TURN_SPEED * dt;
      if (keys.has("turnRight")) yaw.current -= TURN_SPEED * dt;
      const speed = (keys.has("run") ? RUN_SPEED : WALK_SPEED) * dt;
      const fx = -Math.sin(yaw.current);
      const fz = -Math.cos(yaw.current);
      let mx = 0;
      let mz = 0;
      if (keys.has("forward")) {
        mx += fx;
        mz += fz;
      }
      if (keys.has("back")) {
        mx -= fx;
        mz -= fz;
      }
      if (keys.has("left")) {
        mx += fz;
        mz -= fx;
      }
      if (keys.has("right")) {
        mx -= fz;
        mz += fx;
      }
      if (mx || mz) {
        const len = Math.hypot(mx, mz);
        position.current = walk(plan, position.current, { x: (mx / len) * speed, y: (mz / len) * speed });
      }
      camera.position.set(position.current.x, EYE_HEIGHT, position.current.y);
      camera.rotation.set(-pitch.current, yaw.current, 0, "YXZ");
    }
    onLabels(mode === "dollhouse" && !anim ? camera : null);
    if (++frame.current % 10 === 0) {
      onCamera(camera.position.x.toFixed(2), camera.position.y.toFixed(2), camera.position.z.toFixed(2));
    }
    if (!readyFired.current && frame.current > 1) {
      readyFired.current = true;
      onReady();
    }
  });

  const showCeiling = mode === "walk" && !animating;
  const roomFloor = (type: string) =>
    look.furniture && (type === "bathroom" || type === "kitchen")
      ? floorTexture("tile", look.wetFloor)
      : floorTexture(look.pattern, look.floor);

  return (
    <>
      <color attach="background" args={["#ebe6dc"]} />
      {environment && (
        <primitive
          object={environment}
          attach={(parent: { environment: unknown; environmentIntensity: number }, self: unknown) => {
            parent.environment = self;
            parent.environmentIntensity = 0.55;
            return () => {
              parent.environment = null;
            };
          }}
        />
      )}
      {!environment && <ambientLight intensity={0.55} color="#fffaf0" />}
      <hemisphereLight args={["#fffdf8", "#cfc6b4", 0.75]} />
      <directionalLight
        position={[centre.x + span * 0.6, span * 1.4, centre.z + span * 0.35]}
        intensity={1.6}
        castShadow={shadows}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-span}
        shadow-camera-right={span}
        shadow-camera-top={span}
        shadow-camera-bottom={-span}
        shadow-camera-far={span * 4}
      >
        <object3D attach="target" position={[centre.x, 0, centre.z]} />
      </directionalLight>
      {mode === "walk" &&
        plan.rooms.map((room) => {
          const c = centroid(room.polygon);
          return (
            <pointLight
              key={room.id}
              position={[c.x, plan.ceilingHeight - 0.3, c.y]}
              intensity={2.2}
              distance={6}
              decay={1.6}
              color="#fff3e2"
            />
          );
        })}

      <group ref={model} name="model">
        <mesh position={[centre.x, -0.012, centre.z]} userData={{ floor: true }}>
          <boxGeometry args={[box.maxX - box.minX + 0.6, 0.02, box.maxY - box.minY + 0.6]} />
          <meshStandardMaterial color="#cfc8ba" roughness={1} />
        </mesh>
        <group ref={floors} name="floors">
          {floorGeometries.map(({ room, floor, ceiling }) => (
            <group key={room.id} name={room.name}>
              <mesh geometry={floor} userData={{ floor: true }} receiveShadow>
                <meshStandardMaterial
                  map={roomFloor(room.type)}
                  roughness={look.pattern === "stone" ? 0.45 : 0.75}
                />
              </mesh>
              <mesh geometry={ceiling} visible={showCeiling}>
                <meshStandardMaterial
                  color={look.ceiling}
                  emissive={look.ceiling}
                  emissiveIntensity={0.25}
                  roughness={1}
                />
              </mesh>
            </group>
          ))}
        </group>
        <group name="walls">
          {walls.blocks.map((b, i) => (
            <mesh
              key={i}
              position={[b.x, b.y, b.z]}
              rotation={[0, b.rotationY, 0]}
              userData={{ wall: true }}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[b.length, b.height, b.depth]} />
              <meshStandardMaterial color={look.wall} roughness={0.92} />
            </mesh>
          ))}
          {/* Dark wall tops: the "cut" look of an architectural model, seen from above. */}
          {walls.blocks
            .filter((b) => b.kind !== "sill" && Math.abs(b.y + b.height / 2 - plan.ceilingHeight) < 0.01)
            .map((b, i) => (
              <mesh
                key={`cap${i}`}
                position={[b.x, plan.ceilingHeight + 0.004, b.z]}
                rotation={[0, b.rotationY, 0]}
                visible={!showCeiling}
              >
                <boxGeometry args={[b.length, 0.008, b.depth]} />
                <meshStandardMaterial color="#3a3833" roughness={1} />
              </mesh>
            ))}
          {walls.panes
            .filter((p) => p.kind === "window")
            .map((p) => (
              <mesh key={p.openingId} position={[p.x, p.y, p.z]} rotation={[0, p.rotationY, 0]}>
                <boxGeometry args={[p.width, p.height, p.depth]} />
                <meshStandardMaterial color="#cfe0e8" transparent opacity={0.28} roughness={0.05} />
              </mesh>
            ))}
        </group>
        {furniture.length > 0 && (
          <Furniture
            items={furniture}
            palette={{
              wood: look.floor,
              fabric: look.wall === "#efe9df" ? "#d9d2c5" : "#cfc9be",
              accent: look.accent,
            }}
          />
        )}
      </group>

      <group ref={markers} name="cameras">
        {(plan.cameras ?? [])
          .filter((c) => photos.some((p) => p.id === c.assetId))
          .map((c) => (
            <group key={c.id} position={[c.x, 1.4, c.y]} rotation={[0, -(c.angle * Math.PI) / 180, 0]}>
              <mesh userData={{ assetId: c.assetId }}>
                <sphereGeometry args={[0.16, 20, 14]} />
                <meshStandardMaterial color="#3d5a4c" emissive="#3d5a4c" emissiveIntensity={0.35} />
              </mesh>
              <mesh position={[0.25, 0, 0]} rotation={[0, 0, -Math.PI / 2]} userData={{ assetId: c.assetId }}>
                <coneGeometry args={[0.09, 0.18, 14]} />
                <meshStandardMaterial color="#3d5a4c" />
              </mesh>
            </group>
          ))}
      </group>

      {mode === "dollhouse" && !animating && (
        <OrbitControls
          makeDefault
          target={dollhousePose.look}
          enableDamping
          maxPolarAngle={Math.PI / 2.15}
          minDistance={3}
          maxDistance={Math.max(span * 3, dollhousePose.pos.distanceTo(dollhousePose.look) * 1.5)}
        />
      )}
    </>
  );
}

/** Touch button that walks while held (phones have no keyboard). */
function HoldButton({
  held,
  action,
  label,
  children,
}: {
  held: React.RefObject<Set<string>>;
  action: string;
  label: string;
  children: React.ReactNode;
}) {
  const stop = () => held.current.delete(action);
  return (
    <button
      type="button"
      aria-label={label}
      className="size-12 touch-none rounded-full bg-surface/90 text-lg shadow"
      onPointerDown={(e) => {
        e.preventDefault();
        held.current.add(action);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
    >
      {children}
    </button>
  );
}
