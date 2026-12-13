import type { ActivityPreset, ActivityState, SpriteFrame } from "./types.js";

export const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
export const SPINNER_INTERVAL_MS = 300;
export const SHIMMER_INTERVAL_MS = 55;
export const SHIMMER_CYCLE_MS = 1600;
export const CLOCK_INTERVAL_MS = 50;
export const PHRASE_HOLD_MS = 2500;

const DOT_GLYPH = "●";
const PLAY_GLYPH = "▶";

function toFlatFrames(sprites: readonly SpriteFrame[]): readonly string[] {
  return sprites.map((cells) => cells.map((c) => c.char).join(""));
}

const THINKING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "·", color: "#7C3AED" }],
  [{ char: "✢", color: "#A78BFA" }],
  [{ char: "✦", color: "#DDD6FE", bold: true }],
  [{ char: "✧", color: "#FFFFFF", bold: true }],
  [{ char: "✦", color: "#DDD6FE", bold: true }],
  [{ char: "✢", color: "#A78BFA" }]
];

const SEARCHING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "◜", color: "#38BDF8", bold: true }],
  [{ char: "◠", color: "#BAE6FD", bold: true }],
  [{ char: "◝", color: "#38BDF8", bold: true }],
  [{ char: "◞", color: "#0EA5E9" }],
  [{ char: "◡", color: "#0284C7" }],
  [{ char: "◟", color: "#0EA5E9" }]
];

const WRITING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "╴", color: "#B45309" }],
  [{ char: "─", color: "#F59E0B" }],
  [{ char: "═", color: "#FBBF24", bold: true }],
  [{ char: "≡", color: "#FEF3C7", bold: true }],
  [{ char: "═", color: "#FBBF24", bold: true }],
  [{ char: "─", color: "#D97706" }]
];

const RUNNING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "⣾", color: "#34D399" }],
  [{ char: "⣽", color: "#6EE7B7", bold: true }],
  [{ char: "⣻", color: "#D1FAE5", bold: true }],
  [{ char: "⢿", color: "#34D399", bold: true }],
  [{ char: "⡿", color: "#10B981" }],
  [{ char: "⣟", color: "#10B981" }],
  [{ char: "⣯", color: "#059669" }],
  [{ char: "⣷", color: "#34D399" }]
];

const ASKING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "?", color: "#FFFFFF", bold: true }],
  [{ char: "?", color: "#FBCFE8", bold: true }],
  [{ char: "?", color: "#F472B6", bold: true }],
  [{ char: "?", color: "#9D174D" }],
  [{ char: "?", color: "#F472B6", bold: true }]
];

const WORKING_SPRITES: readonly SpriteFrame[] = [
  [{ char: "·", color: "#0284C7" }],
  [{ char: "✢", color: "#38BDF8" }],
  [{ char: "✦", color: "#BAE6FD", bold: true }],
  [{ char: "✧", color: "#FFFFFF", bold: true }],
  [{ char: "✦", color: "#BAE6FD", bold: true }],
  [{ char: "✢", color: "#38BDF8" }]
];

export const ACTIVITY_PRESETS: Record<ActivityState, ActivityPreset> = {
  thinking: {
    sprites: THINKING_SPRITES,
    frames: toFlatFrames(THINKING_SPRITES),
    intervalMs: 140,
    color: "#A78BFA",
    shimmerHalo: "#DDD6FE",
    defaultLabel: "Thinking…",
    phrases: ["Thinking…", "Analyzing context…", "Planning next step…"],
    reducedGlyph: DOT_GLYPH
  },
  searching: {
    sprites: SEARCHING_SPRITES,
    frames: toFlatFrames(SEARCHING_SPRITES),
    intervalMs: 110,
    color: "#38BDF8",
    shimmerHalo: "#BAE6FD",
    defaultLabel: "Searching…",
    reducedGlyph: DOT_GLYPH
  },
  writing: {
    sprites: WRITING_SPRITES,
    frames: toFlatFrames(WRITING_SPRITES),
    intervalMs: 130,
    color: "#FBBF24",
    shimmerHalo: "#FEF3C7",
    defaultLabel: "Writing…",
    reducedGlyph: DOT_GLYPH
  },
  running: {
    sprites: RUNNING_SPRITES,
    frames: toFlatFrames(RUNNING_SPRITES),
    intervalMs: 90,
    color: "#34D399",
    shimmerHalo: "#A7F3D0",
    defaultLabel: "Running code…",
    reducedGlyph: PLAY_GLYPH
  },
  asking: {
    sprites: ASKING_SPRITES,
    frames: toFlatFrames(ASKING_SPRITES),
    intervalMs: 160,
    color: "#F472B6",
    shimmerHalo: "#FBCFE8",
    defaultLabel: "Asking you…",
    reducedGlyph: "?"
  },
  working: {
    sprites: WORKING_SPRITES,
    frames: toFlatFrames(WORKING_SPRITES),
    intervalMs: 140,
    color: "#38BDF8",
    shimmerHalo: "#BAE6FD",
    defaultLabel: "Working…",
    reducedGlyph: DOT_GLYPH
  }
};
