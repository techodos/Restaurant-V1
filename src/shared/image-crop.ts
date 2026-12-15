/**
 * Crop maths for the photo cropper (`components/ui/image-crop-dialog.tsx`). Pure, so it is unit-tested without a browser.
 *
 * The model is "a fixed frame, the photo moves under it" (what phones do): the frame has the chosen aspect ratio, and
 * `view` says how far the photo is zoomed and where its centre sits. Everything is a FRACTION of the frame, so the
 * result does not depend on how big the frame is on screen:
 *   zoom 1  = the photo just covers the frame (the smaller side fits exactly)
 *   cx, cy  = the photo centre's offset from the frame centre, in frame widths / heights
 */
export const CROP_MAX_ZOOM = 4;
/** the longest side of a cropped photo; more than a dish page or banner can show */
export const CROP_MAX_EDGE = 2400;

export interface CropView {
  zoom: number;
  cx: number;
  cy: number;
}

export const CROP_START_VIEW: CropView = { zoom: 1, cx: 0, cy: 0 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The photo's size as a fraction of the frame's width and height at this zoom. */
export function frameFractions(imageRatio: number, frameRatio: number, zoom: number): { wf: number; hf: number } {
  return { wf: zoom * Math.max(1, imageRatio / frameRatio), hf: zoom * Math.max(1, frameRatio / imageRatio) };
}

/** Keeps the zoom in range and the photo covering the whole frame (no empty edge can show). */
export function clampView(view: CropView, imageRatio: number, frameRatio: number): CropView {
  const zoom = clamp(view.zoom, 1, CROP_MAX_ZOOM);
  const { wf, hf } = frameFractions(imageRatio, frameRatio, zoom);
  const mx = (wf - 1) / 2;
  const my = (hf - 1) / 2;
  return { zoom, cx: clamp(view.cx, -mx, mx), cy: clamp(view.cy, -my, my) };
}

/** The part of the original photo (in its own pixels) that sits inside the frame. */
export function cropSource(view: CropView, imageW: number, imageH: number, frameRatio: number): { sx: number; sy: number; sw: number; sh: number } {
  const { wf, hf } = frameFractions(imageW / imageH, frameRatio, view.zoom);
  const sw = imageW / wf;
  const sh = imageH / hf;
  const sx = ((wf / 2 - 0.5 - view.cx) / wf) * imageW;
  const sy = ((hf / 2 - 0.5 - view.cy) / hf) * imageH;
  // rounding can leave a hair outside the photo
  return { sx: clamp(sx, 0, imageW - sw), sy: clamp(sy, 0, imageH - sh), sw, sh };
}

/** Output pixels for a crop: its own size, scaled down (never up) so the long side is at most `maxEdge`. */
export function cropOutputSize(sw: number, sh: number, maxEdge = CROP_MAX_EDGE): { w: number; h: number } {
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  return { w: Math.max(1, Math.round(sw * scale)), h: Math.max(1, Math.round(sh * scale)) };
}
