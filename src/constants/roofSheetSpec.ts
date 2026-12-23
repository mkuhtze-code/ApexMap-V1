import type { SheetSpec } from '../types/exactRoofing';

/** One shared source for the default roof sheet facts. */
export const DEFAULT_ROOF_SHEET_SPEC: Readonly<SheetSpec> = {
  coverWidth: 0.762,
  maxLength: 6.0,
  endLap: 0.15,
  overhang: 0.05
};
