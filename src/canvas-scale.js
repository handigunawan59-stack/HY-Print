const MAX_CANVAS_PIXELS = 16_000_000;
const MAX_CANVAS_EDGE = 32_767;

export function fitCanvasScale(width, height, requestedScale, maxPixels = MAX_CANVAS_PIXELS) {
  // Bound the integer bitmap first. Rounding two scaled PDF dimensions up
  // independently can otherwise exceed the area or the longest usable edge.
  const areaWidth = Math.sqrt(maxPixels * width / height);
  const maxWidth = Math.max(1, Math.min(MAX_CANVAS_EDGE, Math.floor(areaWidth)));
  const maxHeight = Math.min(MAX_CANVAS_EDGE, Math.floor(maxPixels / maxWidth));
  const limit = Math.min(maxWidth / width, maxHeight / height);
  return Math.min(requestedScale, limit * (1 - Number.EPSILON));
}
