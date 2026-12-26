import { describe, expect, it } from "vitest";
import { CROP_MAX_ZOOM, CROP_START_VIEW, clampView, cropOutputSize, cropSource } from "@/shared/image-crop";

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe("image crop maths", () => {
  it("a frame with the photo's own shape shows the whole photo at zoom 1", () => {
    const s = cropSource(CROP_START_VIEW, 4000, 3000, 4 / 3);
    expect(s).toEqual({ sx: 0, sy: 0, sw: 4000, sh: 3000 });
  });

  it("a square frame on a landscape photo shows a centred square", () => {
    const s = cropSource(CROP_START_VIEW, 4000, 3000, 1);
    near(s.sw, 3000); near(s.sh, 3000); near(s.sx, 500); near(s.sy, 0);
  });

  it("a wide frame on a landscape photo keeps the full width and a centred band", () => {
    const s = cropSource(CROP_START_VIEW, 4000, 3000, 16 / 9);
    near(s.sw, 4000); near(s.sh, 2250); near(s.sy, 375);
  });

  it("zooming in shows a smaller part of the photo, centred until it is moved", () => {
    const s = cropSource({ zoom: 2, cx: 0, cy: 0 }, 4000, 3000, 4 / 3);
    near(s.sw, 2000); near(s.sh, 1500); near(s.sx, 1000); near(s.sy, 750);
  });

  it("dragging the photo right shows its left side, and the edge stops at the photo's edge", () => {
    const frameRatio = 1;
    const maxRight = clampView({ zoom: 1, cx: 9, cy: 0 }, 4 / 3, frameRatio);
    near(maxRight.cx, (4 / 3 - 1) / 2);
    near(cropSource(maxRight, 4000, 3000, frameRatio).sx, 0);
    const maxLeft = clampView({ zoom: 1, cx: -9, cy: 0 }, 4 / 3, frameRatio);
    near(cropSource(maxLeft, 4000, 3000, frameRatio).sx, 1000);
  });

  it("cannot move the photo off the frame on the side it fits exactly", () => {
    const v = clampView({ zoom: 1, cx: 0.4, cy: 0.4 }, 4 / 3, 4 / 3);
    expect(v).toEqual({ zoom: 1, cx: 0, cy: 0 });
  });

  it("keeps zoom between 1 and the maximum", () => {
    expect(clampView({ zoom: 0.2, cx: 0, cy: 0 }, 1, 1).zoom).toBe(1);
    expect(clampView({ zoom: 99, cx: 0, cy: 0 }, 1, 1).zoom).toBe(CROP_MAX_ZOOM);
  });

  it("the crop always stays inside the photo", () => {
    for (const zoom of [1, 1.7, 4]) for (const cx of [-5, 0, 5]) for (const cy of [-5, 0, 5]) for (const ratio of [1, 4 / 3, 3, 3 / 4]) {
      const view = clampView({ zoom, cx, cy }, 3 / 2, ratio);
      const s = cropSource(view, 3000, 2000, ratio);
      expect(s.sx).toBeGreaterThanOrEqual(0);
      expect(s.sy).toBeGreaterThanOrEqual(0);
      expect(s.sx + s.sw).toBeLessThanOrEqual(3000 + 1e-6);
      expect(s.sy + s.sh).toBeLessThanOrEqual(2000 + 1e-6);
      near(s.sw / s.sh, ratio); // and has the frame's shape
    }
  });

  it("scales a big crop down to the long-edge limit and never scales a small one up", () => {
    expect(cropOutputSize(5000, 2500, 2400)).toEqual({ w: 2400, h: 1200 });
    expect(cropOutputSize(800, 600, 2400)).toEqual({ w: 800, h: 600 });
  });
});
