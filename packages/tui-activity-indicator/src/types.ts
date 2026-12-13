export type ActivityState =
  | "thinking"
  | "searching"
  | "writing"
  | "running"
  | "asking"
  | "working";

export interface SpriteCell {
  char: string;
  color?: string;
  bold?: boolean;
}

export type SpriteFrame = readonly SpriteCell[];

export interface ActivityPreset {
  sprites: readonly SpriteFrame[];
  frames: readonly string[];
  intervalMs: number;
  color: string;
  shimmerHalo: string;
  defaultLabel: string;
  phrases?: readonly string[];
  reducedGlyph: string;
}

export interface ShimmerCharStyle {
  color: string;
  bold: boolean;
}
