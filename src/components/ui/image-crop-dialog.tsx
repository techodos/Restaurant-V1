"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CROP_MAX_EDGE, CROP_MAX_ZOOM, CROP_START_VIEW, clampView, cropOutputSize, cropSource, frameFractions, type CropView } from "@/shared/image-crop";
import { cn } from "@/shared/utils";

export interface CropAspect {
  label: string;
  /** width / height */
  ratio: number;
}

const CROPPABLE = ["image/jpeg", "image/png", "image/webp", "image/avif"];

/** Mounted inside the surface that owns the colours: the super-admin shell, else the restaurant theme root. */
function themeContainer(): HTMLElement | undefined {
  return document.querySelector<HTMLElement>(".sa-root") ?? document.querySelector<HTMLElement>(".theme-root") ?? undefined;
}

function baseName(source: File | string): string {
  const raw = typeof source === "string" ? (source.split("?")[0]?.split("/").pop() ?? "") : source.name;
  return raw.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-").slice(0, 60) || "photo";
}

/**
 * Crop a photo: pick a shape, drag the photo under the frame, zoom with the slider (or pinch), then "Crop". Works on a
 * file or on an address (the photo is fetched, so a stored photo can be re-cropped). `onApply` gets a new WEBP (JPEG
 * where the browser cannot write WEBP) file; the caller uploads it through its normal path, so no rule changes.
 */
export function ImageCropDialog({
  source,
  aspects,
  title = "Crop photo",
  applyLabel = "Crop photo",
  onCancel,
  onApply,
}: {
  source: File | string;
  aspects: CropAspect[];
  title?: string;
  applyLabel?: string;
  onCancel: () => void;
  onApply: (file: File) => void;
}) {
  const [image, setImage] = useState<{ el: HTMLImageElement; url: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [aspectIndex, setAspectIndex] = useState(0);
  const [view, setView] = useState<CropView>(CROP_START_VIEW);
  const [applying, setApplying] = useState(false);
  const [container] = useState(themeContainer);
  const frame = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  const aspect = aspects[aspectIndex] ?? aspects[0]!;
  const imageRatio = image ? image.el.naturalWidth / image.el.naturalHeight : 1;
  const apply = useCallback((next: CropView) => setView(clampView(next, imageRatio, aspect.ratio)), [imageRatio, aspect.ratio]);

  // load the photo; a File is used as is, an address is fetched (a photo on another host must allow it)
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    (async () => {
      try {
        const blob = typeof source === "string" ? await (await fetch(source)).blob() : source;
        if (!CROPPABLE.includes(blob.type)) throw new Error("type");
        objectUrl = URL.createObjectURL(blob);
        const el = new Image();
        el.src = objectUrl;
        await el.decode();
        if (!cancelled) setImage({ el, url: objectUrl });
      } catch (error) {
        if (!cancelled) setFailed(error instanceof Error && error.message === "type" ? "Only JPG, PNG, WEBP or AVIF photos can be cropped." : "This photo could not be loaded for cropping. Upload it again, then crop.");
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source]);

  function chooseAspect(index: number) {
    setAspectIndex(index);
    setView(CROP_START_VIEW);
  }

  // drag to move, two fingers to pinch
  function onPointerDown(event: React.PointerEvent) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  function onPointerMove(event: React.PointerEvent) {
    const before = pointers.current.get(event.pointerId);
    const box = frame.current?.getBoundingClientRect();
    if (!before || !box || !box.width) return;
    const now = { x: event.clientX, y: event.clientY };
    if (pointers.current.size >= 2) {
      const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const was = Math.hypot(before.x - other.x, before.y - other.y);
        const is = Math.hypot(now.x - other.x, now.y - other.y);
        if (was > 0) apply({ ...view, zoom: view.zoom * (is / was) });
      }
    } else {
      apply({ ...view, cx: view.cx + (now.x - before.x) / box.width, cy: view.cy + (now.y - before.y) / box.height });
    }
    pointers.current.set(event.pointerId, now);
  }
  const onPointerEnd = (event: React.PointerEvent) => void pointers.current.delete(event.pointerId);

  function onKeyDown(event: React.KeyboardEvent) {
    const step = 0.03;
    const moves: Record<string, Partial<CropView>> = {
      ArrowLeft: { cx: view.cx - step }, ArrowRight: { cx: view.cx + step }, ArrowUp: { cy: view.cy - step }, ArrowDown: { cy: view.cy + step },
      "+": { zoom: view.zoom + 0.1 }, "=": { zoom: view.zoom + 0.1 }, "-": { zoom: view.zoom - 0.1 },
    };
    const change = moves[event.key];
    if (!change) return;
    event.preventDefault();
    apply({ ...view, ...change });
  }

  async function crop() {
    if (!image || applying) return;
    setApplying(true);
    try {
      const { sx, sy, sw, sh } = cropSource(view, image.el.naturalWidth, image.el.naturalHeight, aspect.ratio);
      const { w, h } = cropOutputSize(sw, sh, CROP_MAX_EDGE);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d")?.drawImage(image.el, sx, sy, sw, sh, 0, 0, w, h);
      let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.88));
      if (!blob || blob.type !== "image/webp") blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
      if (!blob) return void setFailed("The cropped photo could not be created. Try a different photo.");
      onApply(new File([blob], `${baseName(source)}-cropped.${blob.type === "image/webp" ? "webp" : "jpg"}`, { type: blob.type }));
    } finally {
      setApplying(false);
    }
  }

  // the photo's box inside the frame, as percentages (see shared/image-crop.ts)
  const box = useMemo(() => {
    const { wf, hf } = frameFractions(imageRatio, aspect.ratio, view.zoom);
    return { width: `${wf * 100}%`, height: `${hf * 100}%`, left: `${(0.5 + view.cx - wf / 2) * 100}%`, top: `${(0.5 + view.cy - hf / 2) * 100}%` };
  }, [imageRatio, aspect.ratio, view]);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onCancel()}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="animate-overlay fixed inset-0 z-50 bg-[color-mix(in_srgb,var(--color-ink)_45%,transparent)] backdrop-blur-sm" />
        <Dialog.Content
          aria-describedby={undefined}
          className="animate-dialog fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(38rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-[var(--radius-panel,16px)] border border-[var(--color-hairline)] bg-[var(--color-surface)] shadow-2xl focus:outline-none"
        >
          <div className="flex items-center justify-between gap-3 border-b border-[var(--color-hairline)] px-4 py-3 sm:px-5">
            <Dialog.Title className="text-[15px] font-semibold text-[var(--color-ink)]">{title}</Dialog.Title>
            <Dialog.Close className="grid size-10 place-items-center rounded-md text-[var(--color-muted-ink)] hover:bg-[color-mix(in_srgb,var(--color-ink)_7%,transparent)] hover:text-[var(--color-ink)]" aria-label="Close">
              <X className="size-4" aria-hidden />
            </Dialog.Close>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-5">
            {failed ? (
              <p role="alert" className="rounded-lg bg-[color-mix(in_srgb,var(--color-danger,#b42318)_10%,transparent)] px-3 py-3 text-[13px] text-[var(--color-danger,#b42318)]">
                {failed}
              </p>
            ) : !image ? (
              <div role="status" className="grid h-48 place-items-center text-[13px] text-[var(--color-muted-ink)]">
                <span className="flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" aria-hidden /> Loading photo…
                </span>
              </div>
            ) : (
              <>
                <div role="radiogroup" aria-label="Shape" className="flex flex-wrap gap-1.5">
                  {aspects.map((option, index) => (
                    <button
                      key={option.label}
                      type="button"
                      role="radio"
                      aria-checked={index === aspectIndex}
                      onClick={() => chooseAspect(index)}
                      className={cn(
                        "h-9 rounded-full border px-3.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)]",
                        index === aspectIndex
                          ? "border-[var(--color-ink)] bg-[var(--color-ink)] text-[var(--color-surface)]"
                          : "border-[color-mix(in_srgb,var(--color-ink)_22%,transparent)] text-[var(--color-ink)] hover:border-[var(--color-ink)]",
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>

                <div className="grid place-items-center rounded-lg bg-[color-mix(in_srgb,var(--color-ink)_8%,transparent)] p-2.5">
                  <div
                    ref={frame}
                    tabIndex={0}
                    role="img"
                    aria-label="Crop area. Drag to move the photo, use the zoom slider to zoom, or use the arrow keys and plus and minus."
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerEnd}
                    onPointerCancel={onPointerEnd}
                    onKeyDown={onKeyDown}
                    className="relative cursor-grab touch-none select-none overflow-hidden rounded-md bg-black shadow-[0_0_0_2px_var(--color-surface)] active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)]"
                    style={{ aspectRatio: aspect.ratio, width: `min(100%, calc(${aspect.ratio} * 46dvh))` }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the photo being cropped */}
                    <img src={image.url} alt="" draggable={false} className="pointer-events-none absolute max-w-none" style={box} />
                    {/* rule-of-thirds guide */}
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-0 opacity-60"
                      style={{
                        backgroundImage:
                          "linear-gradient(to right, transparent calc(33.33% - .5px), rgba(255,255,255,.55) calc(33.33% - .5px) calc(33.33% + .5px), transparent calc(33.33% + .5px) calc(66.66% - .5px), rgba(255,255,255,.55) calc(66.66% - .5px) calc(66.66% + .5px), transparent calc(66.66% + .5px)), linear-gradient(to bottom, transparent calc(33.33% - .5px), rgba(255,255,255,.55) calc(33.33% - .5px) calc(33.33% + .5px), transparent calc(33.33% + .5px) calc(66.66% - .5px), rgba(255,255,255,.55) calc(66.66% - .5px) calc(66.66% + .5px), transparent calc(66.66% + .5px))",
                      }}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <label htmlFor="crop-zoom" className="text-[13px] font-medium text-[var(--color-ink)]">
                    Zoom
                  </label>
                  <input
                    id="crop-zoom"
                    type="range"
                    min={1}
                    max={CROP_MAX_ZOOM}
                    step={0.01}
                    value={view.zoom}
                    onChange={(event) => apply({ ...view, zoom: Number(event.target.value) })}
                    className="h-11 min-w-0 flex-1 accent-[var(--color-brand)]"
                  />
                </div>
                <p className="text-xs text-[var(--color-muted-ink)]">Drag the photo to move it. Pinch or use the slider to zoom. The framed part is what is kept.</p>
              </>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-[var(--color-hairline)] px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
            <Button type="button" variant="ghost" size="md" onClick={onCancel} className="w-full sm:w-auto">
              Cancel
            </Button>
            <Button type="button" size="md" onClick={() => void crop()} disabled={!image || applying} className="w-full sm:w-auto">
              {applying ? <Loader2 className="animate-spin" aria-hidden /> : null} {applyLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
