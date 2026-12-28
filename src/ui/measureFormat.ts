/**
 * One number and colour language for every Measure screen (Phase 5).
 *
 * Lengths: metres with 2 decimals, space before the unit ("14.00 m").
 * Areas: square metres with 1 decimal, space before the unit ("151.5 m²").
 * Angles and pitches: degrees with 1 decimal, no space ("22.5°").
 *
 * Use these helpers for display only. Never use them in geometry, takeoff or
 * pricing maths; pass the raw value through unchanged.
 */

export const FACE_PALETTE = [
  { code: 'A', name: 'Blue', hex: '#2563eb' },
  { code: 'B', name: 'Green', hex: '#16a34a' },
  { code: 'C', name: 'Orange', hex: '#ea580c' },
  { code: 'D', name: 'Purple', hex: '#9333ea' }
] as const;

export type FaceHex = (typeof FACE_PALETTE)[number]['hex'];

/** Shared swatch size in px so 2D, 3D and lists show the same chip. */
export const FACE_SWATCH_PX = 12;

/** Nearest golden face colour for a stored hex; keeps the four colours exact. */
export function faceHexFor(color?: string | null, fallbackIndex = 0): string {
  if (color) {
    const lower = color.toLowerCase();
    const exact = FACE_PALETTE.find((face) => face.hex === lower);
    if (exact) return exact.hex;
  }
  return FACE_PALETTE[fallbackIndex % FACE_PALETTE.length].hex;
}

function finite(value: number | string | null | undefined): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

/** Length in metres, always two decimals: 14.00 m. */
export function formatLengthM(value: number | string | null | undefined): string {
  const n = finite(value);
  return n === null ? '—' : `${n.toFixed(2)} m`;
}

/** Area in square metres, always one decimal: 151.5 m². */
export function formatAreaM2(value: number | string | null | undefined): string {
  const n = finite(value);
  return n === null ? '—' : `${n.toFixed(1)} m²`;
}

/** Angle or pitch in degrees, always one decimal: 22.5°. */
export function formatAngleDeg(value: number | string | null | undefined): string {
  const n = finite(value);
  return n === null ? '—' : `${n.toFixed(1)} °`;
}

/** Pitch given as a ratio (rise / run), shown as degrees. Display only. */
export function pitchRatioToDeg(ratio: number | string | null | undefined): string {
  const n = finite(ratio);
  if (n === null) return '—';
  return formatAngleDeg((Math.atan(n) * 180) / Math.PI);
}
