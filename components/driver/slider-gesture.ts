/** Pixel geometry measured once when a drag starts; no layout reads on pointer moves. */
export type SliderGeometry = { trackWidth: number; thumbWidth: number; travel: number };
export function sliderGeometry(trackWidth: number, thumbWidth: number): SliderGeometry {
  const width = Number.isFinite(trackWidth) ? Math.max(0, trackWidth) : 0;
  const thumb = Number.isFinite(thumbWidth) ? Math.min(width, Math.max(0, thumbWidth)) : 0;
  return { trackWidth: width, thumbWidth: thumb, travel: Math.max(0, width - thumb) };
}
export function sliderPosition(startX: number, clientX: number, travel: number) {
  if (!Number.isFinite(startX) || !Number.isFinite(clientX) || !Number.isFinite(travel) || travel <= 0) return 0;
  return Math.max(0, Math.min(travel, clientX - startX));
}
export function sliderFill(distance: number, geometry: SliderGeometry) {
  return geometry.trackWidth > 0
    ? (geometry.thumbWidth + sliderPosition(0, distance, geometry.travel)) / geometry.trackWidth
    : 0;
}
