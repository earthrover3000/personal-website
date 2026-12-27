export const GRIP_GLYPH: string;
export const GRIP_LABEL: string;
export function landingIndex(
  rects: readonly { top: number; height: number }[], y: number,
): number;
export function keyStep(
  key: string, from: number, count: number,
): number | null;
export function placeGhost(ghost: HTMLElement, x: number, y: number): void;
export function trackDrag(on: {
  lift: (x: number, y: number) => void;
  move: (x: number, y: number) => void;
  end: (dropped: boolean) => void;
}): () => void;
