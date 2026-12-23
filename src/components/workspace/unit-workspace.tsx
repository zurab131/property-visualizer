"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { AddRoomForm } from "@/components/app/catalog-forms";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import type { PriceRow, StyleOption } from "@/config/generation";
import { uploadRules, type AssetKind } from "@/config/uploads";
import { cn } from "@/lib/utils";
import { CompareView } from "./compare-view";
import { GeneratePanel } from "./generate-panel";
import { PlanPanel } from "./plan-panel";
import { failureCode, runPool, toErrorCode, uploadFile, type UploadErrorCode } from "./upload";

export interface WorkspaceAsset {
  id: string;
  kind: string;
  status: string;
  error: string | null;
  originalName: string;
  roomId: string | null;
  width: number | null;
  height: number | null;
  hadGps: boolean;
  mimeType: string | null;
  analysis?: unknown;
}

interface Room {
  id: string;
  name: string;
  type: string;
}

interface QueueItem {
  key: string;
  name: string;
  progress: number;
  error?: UploadErrorCode;
}

type Filter = "all" | "plans" | "unassigned" | { roomId: string };

const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);
const fileUrl = (id: string, variant: "thumb" | "display" | "original") =>
  `/api/assets/${id}/file?variant=${variant}`;

/** Left: rooms, upload, files. Centre: the selected file on a large canvas (full screen on demand). */
export function UnitWorkspace({
  unitId,
  rooms,
  initialAssets,
  canEdit,
  prices,
  balance,
  styles,
  simulated,
  planPrice,
  hasPlan,
}: {
  unitId: string;
  rooms: Room[];
  planPrice: number;
  hasPlan: boolean;
  initialAssets: WorkspaceAsset[];
  canEdit: boolean;
  prices: PriceRow[];
  balance: number;
  styles: StyleOption[];
  simulated: boolean;
}) {
  const t = useTranslations("workspace");
  const [assets, setAssets] = useState(initialAssets);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(initialAssets[0]?.id ?? null);
  const [dragging, setDragging] = useState(false);
  const [actionError, setActionError] = useState<UploadErrorCode | null>(null);
  const [preview, setPreview] = useState<{ assetId: string; url: string } | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/units/${unitId}/assets`, { cache: "no-store" });
    if (res.ok) setAssets(await res.json());
  }, [unitId]);

  // Poll while the server is still processing something.
  const busy = assets.some((a) => a.status === "processing");
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(refresh, 1200);
    return () => clearInterval(timer);
  }, [busy, refresh]);

  const currentRoom = typeof filter === "object" ? filter.roomId : null;

  const startUploads = useCallback(
    async (files: File[], kind: AssetKind) => {
      if (files.length === 0) return;
      const items = files.map((file) => ({ file, key: crypto.randomUUID() }));
      setQueue((q) => [...q, ...items.map(({ key, file }) => ({ key, name: file.name, progress: 0 }))]);
      const update = (key: string, patch: Partial<QueueItem>) =>
        setQueue((q) => q.map((item) => (item.key === key ? { ...item, ...patch } : item)));

      await runPool(items, 3, async ({ file, key }) => {
        try {
          const result = await uploadFile(
            file,
            { unitId, roomId: kind === "photo" ? currentRoom : null, kind },
            (p) => update(key, { progress: p }),
          );
          setQueue((q) => q.filter((item) => item.key !== key));
          await refresh();
          setSelectedId((current) => current ?? result.id);
        } catch (error) {
          update(key, { error: failureCode(error), progress: 0 });
        }
      });
    },
    [currentRoom, refresh, unitId],
  );

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (canEdit) void startUploads(Array.from(event.dataTransfer.files), "photo");
  };

  const visible = assets.filter((a) => {
    if (filter === "all") return true;
    if (filter === "plans") return a.kind === "floorplan";
    if (filter === "unassigned") return a.kind === "photo" && !a.roomId;
    return a.roomId === filter.roomId;
  });
  const selected = assets.find((a) => a.id === selectedId) ?? null;

  async function assignRoom(asset: WorkspaceAsset, roomId: string) {
    setActionError(null);
    const res = await fetch(`/api/assets/${asset.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId: roomId || null }),
    });
    if (!res.ok) return setActionError(toErrorCode((await res.json().catch(() => ({}))).error));
    await refresh();
  }

  async function remove(asset: WorkspaceAsset) {
    if (!window.confirm(t("confirmDelete"))) return;
    setActionError(null);
    const res = await fetch(`/api/assets/${asset.id}`, { method: "DELETE" });
    if (!res.ok) return setActionError(toErrorCode((await res.json().catch(() => ({}))).error));
    setSelectedId(null);
    await refresh();
  }

  const filters: { key: string; label: string; value: Filter; count: number }[] = [
    { key: "all", label: t("allFiles"), value: "all", count: assets.length },
    ...rooms.map((room) => ({
      key: room.id,
      label: room.name,
      value: { roomId: room.id },
      count: assets.filter((a) => a.roomId === room.id).length,
    })),
    {
      key: "unassigned",
      label: t("unassigned"),
      value: "unassigned",
      count: assets.filter((a) => a.kind === "photo" && !a.roomId).length,
    },
    {
      key: "plans",
      label: t("plans"),
      value: "plans",
      count: assets.filter((a) => a.kind === "floorplan").length,
    },
  ];
  const isActive = (value: Filter) =>
    typeof value === "object" && typeof filter === "object"
      ? value.roomId === filter.roomId
      : value === filter;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(300px,360px)_1fr] lg:items-start">
      <aside className="flex flex-col gap-6" aria-label={t("allFiles")}>
        <section>
          <h2 className="caps mb-3 text-xs text-faint">{t("rooms")}</h2>
          <nav className="flex flex-wrap gap-2" data-testid="room-filters">
            {filters.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.value)}
                aria-pressed={isActive(f.value)}
                className={cn(
                  "rounded-full border px-3 py-1 text-sm transition",
                  isActive(f.value)
                    ? "border-foreground bg-foreground text-background"
                    : "border-border hover:border-foreground/40",
                )}
              >
                {f.label} <span className="opacity-60">{f.count}</span>
              </button>
            ))}
          </nav>
          {canEdit && (
            <div className="mt-4">
              <AddRoomForm unitId={unitId} />
            </div>
          )}
        </section>

        {canEdit ? (
          <section
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              "rounded-[3px] border border-dashed p-5 text-center transition",
              dragging ? "border-accent bg-accent/5" : "border-line",
            )}
            data-testid="dropzone"
          >
            <p className="text-sm">{t("upload.drop")}</p>
            <p className="mt-1 text-xs text-faint">
              {t("upload.hint", { mb: mb(uploadRules.photo.maxBytes) })}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <FilePicker
                label={t("upload.choose")}
                accept={uploadRules.photo.accept}
                multiple
                onFiles={(f) => startUploads(f, "photo")}
              />
              <FilePicker
                label={t("upload.camera")}
                accept="image/*"
                capture
                onFiles={(f) => startUploads(f, "photo")}
                variant="outline"
              />
            </div>
            <div className="mt-4 border-t border-border pt-4">
              <FilePicker
                label={t("upload.plan")}
                accept={uploadRules.floorplan.accept}
                onFiles={(f) => startUploads(f, "floorplan")}
                variant="ghost"
              />
              <p className="mt-1 text-xs text-faint">
                {t("upload.planHint", { mb: mb(uploadRules.floorplan.maxBytes) })}
              </p>
            </div>
          </section>
        ) : (
          <p className="text-sm text-muted">{t("readOnly")}</p>
        )}

        {queue.length > 0 && (
          <ul className="flex flex-col gap-2" aria-live="polite" data-testid="upload-queue">
            {queue.map((item) => (
              <li key={item.key} className="text-xs">
                <div className="flex justify-between gap-2">
                  <span className="truncate">{t("upload.uploading", { name: item.name })}</span>
                  {item.error ? (
                    <button
                      type="button"
                      className="text-faint hover:text-foreground"
                      onClick={() => setQueue((q) => q.filter((i) => i.key !== item.key))}
                      aria-label="×"
                    >
                      ×
                    </button>
                  ) : (
                    <span>{Math.round(item.progress * 100)}%</span>
                  )}
                </div>
                {item.error ? (
                  <p role="alert" className="mt-1 text-red-800">
                    {t(`errors.${item.error}`)}
                  </p>
                ) : (
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-border">
                    <div
                      className="h-full bg-accent transition-[width]"
                      style={{ width: `${item.progress * 100}%` }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {visible.length > 0 ? (
          <ul className="grid grid-cols-3 gap-2" data-testid="asset-grid">
            {visible.map((asset) => (
              <li key={asset.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(asset.id)}
                  aria-pressed={asset.id === selectedId}
                  aria-label={asset.originalName}
                  data-status={asset.status}
                  className={cn(
                    "relative block aspect-square w-full overflow-hidden rounded-[2px] bg-paper-deep outline-offset-2",
                    asset.id === selectedId && "outline-2 outline-accent outline-solid",
                  )}
                >
                  <AssetThumb asset={asset} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          assets.length === 0 && <p className="text-sm text-muted">{t("empty")}</p>
        )}
      </aside>

      <div className="flex flex-col gap-6 lg:sticky lg:top-6">
        <Canvas
          asset={selected}
          previewUrl={preview && preview.assetId === selected?.id ? preview.url : null}
          rooms={rooms}
          canEdit={canEdit}
          error={actionError}
          onAssignRoom={assignRoom}
          onRemove={remove}
        />
        {selected?.kind === "photo" && selected.status === "ready" && (
          <GeneratePanel
            key={selected.id}
            assetId={selected.id}
            prices={prices}
            styles={styles}
            simulated={simulated}
            initialBalance={balance}
            canEdit={canEdit}
            previewUrl={preview && preview.assetId === selected.id ? preview.url : null}
            onPreview={(url) => setPreview(url ? { assetId: selected.id, url } : null)}
          />
        )}
        {selected?.kind === "floorplan" && selected.status === "ready" && (
          <PlanPanel
            key={selected.id}
            unitId={unitId}
            assetId={selected.id}
            price={planPrice}
            initialBalance={balance}
            canEdit={canEdit}
            hasPlan={hasPlan}
          />
        )}
      </div>
    </div>
  );
}

function FilePicker({
  label,
  accept,
  multiple,
  capture,
  onFiles,
  variant = "primary",
}: {
  label: string;
  accept: string;
  multiple?: boolean;
  capture?: boolean;
  onFiles: (files: File[]) => void;
  variant?: "primary" | "outline" | "ghost";
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button type="button" size="sm" variant={variant} onClick={() => ref.current?.click()}>
        {label}
      </Button>
      <input
        ref={ref}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        capture={capture ? "environment" : undefined}
        aria-label={label}
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
    </>
  );
}

/** PDFs uploaded before plans were rendered to images have no preview. */
const unrenderedPdf = (asset: WorkspaceAsset) => asset.mimeType === "application/pdf" && !asset.width;

function AssetThumb({ asset }: { asset: WorkspaceAsset }) {
  const t = useTranslations("workspace");
  if (asset.status === "ready" && unrenderedPdf(asset)) {
    return <span className="grid size-full place-items-center text-xs font-medium text-muted">PDF</span>;
  }
  if (asset.status === "ready") {
    // eslint-disable-next-line @next/next/no-img-element -- private, signed, already resized
    return <img src={fileUrl(asset.id, "thumb")} alt="" loading="lazy" className="size-full object-cover" />;
  }
  const failed = asset.status === "rejected" || asset.status === "failed";
  return (
    <span
      className={cn(
        "grid size-full place-items-center p-1 text-center text-[11px]",
        failed ? "text-red-800" : "text-muted",
      )}
    >
      {failed ? t("status.rejected") : t("status.processing")}
    </span>
  );
}

function Canvas({
  asset,
  previewUrl,
  rooms,
  canEdit,
  error,
  onAssignRoom,
  onRemove,
}: {
  asset: WorkspaceAsset | null;
  previewUrl: string | null;
  rooms: Room[];
  canEdit: boolean;
  error: UploadErrorCode | null;
  onAssignRoom: (asset: WorkspaceAsset, roomId: string) => void;
  onRemove: (asset: WorkspaceAsset) => void;
}) {
  const t = useTranslations("workspace");
  const ref = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = () =>
    document.fullscreenElement ? document.exitFullscreen() : ref.current?.requestFullscreen();

  return (
    <section className="flex flex-col gap-3">
      <div
        ref={ref}
        className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-[2px] bg-[#1f1d1a] text-[#ece8df] [&:fullscreen]:aspect-auto"
        data-testid="canvas"
      >
        {!asset && <p className="px-6 text-center text-sm opacity-70">{t("select")}</p>}
        {asset?.status === "ready" &&
          !unrenderedPdf(asset) &&
          (previewUrl ? (
            <CompareView
              key={previewUrl}
              before={fileUrl(asset.id, "display")}
              after={previewUrl}
              alt={asset.originalName}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- private, signed, already resized
            <img
              key={asset.id}
              src={fileUrl(asset.id, "display")}
              alt={asset.originalName}
              className="absolute inset-0 size-full object-contain"
            />
          ))}
        {asset?.status === "ready" && asset.mimeType === "application/pdf" && (
          <a
            href={fileUrl(asset.id, "original")}
            className={
              unrenderedPdf(asset)
                ? "underline underline-offset-4"
                : "absolute start-3 top-3 rounded-full bg-black/40 px-3 py-1 text-xs backdrop-blur hover:bg-black/60"
            }
          >
            {t("openPdf")}
          </a>
        )}
        {asset?.status === "processing" && <p className="text-sm opacity-70">{t("upload.processing")}</p>}
        {(asset?.status === "rejected" || asset?.status === "failed") && (
          <p role="alert" className="px-6 text-center text-sm">
            {t(`errors.${toErrorCode(asset.error)}`)}
          </p>
        )}
        {asset && (
          <button
            type="button"
            onClick={toggleFullscreen}
            className="absolute end-3 top-3 rounded-full bg-black/40 px-3 py-1 text-xs backdrop-blur hover:bg-black/60"
          >
            {fullscreen ? t("exitFullscreen") : t("fullscreen")}
          </button>
        )}
      </div>

      {asset && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="me-auto truncate text-muted" title={asset.originalName}>
            {asset.originalName}
            {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ""}
          </span>
          {asset.hadGps && <span className="text-xs text-faint">{t("gpsRemoved")}</span>}
          {canEdit && asset.kind === "photo" && asset.status === "ready" && (
            <label className="flex items-center gap-2">
              <span className="text-muted">{t("room")}</span>
              <Select
                aria-label={t("room")}
                value={asset.roomId ?? ""}
                onChange={(e) => onAssignRoom(asset, e.target.value)}
                className="h-8 w-auto"
              >
                <option value="">{t("noRoom")}</option>
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {canEdit && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onRemove(asset)}>
              {t("delete")}
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-800">
          {t(`errors.${error}`)}
        </p>
      )}
    </section>
  );
}
