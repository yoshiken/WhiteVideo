export interface Point {
  x: number;
  y: number;
}

export type Stroke = Point[];

function strokeNear(stroke: Stroke, point: Point, radius: number): boolean {
  return stroke.some((p) => Math.hypot(p.x - point.x, p.y - point.y) <= radius);
}

function strokesTouch(a: Stroke, b: Stroke, radius: number): boolean {
  return a.some((pa) => strokeNear(b, pa, radius));
}

export interface RenderOptions {
  /** Fill color drawn before the strokes. Pass null together with clearBeforeDraw:false to overlay on existing content. */
  background: string | null;
  /** Whether to clear/fill the canvas before drawing strokes. Set false to overlay on top of content already on the canvas. */
  clearBeforeDraw: boolean;
  strokeStyle: string;
  lineWidth: number;
}

const DEFAULT_OPTIONS: RenderOptions = {
  background: null,
  clearBeforeDraw: true,
  strokeStyle: "#ffffff",
  lineWidth: 0.006,
};

/**
 * Strokes are stored in normalized [0,1] coordinates (already mirrored to
 * match the natural, non-flipped view) so the same model can be rendered
 * at any canvas resolution, in any window.
 */
export class DrawingModel {
  private strokes: Stroke[] = [];
  private current: Stroke | null = null;

  beginStroke(point: Point): void {
    this.current = [point];
    this.strokes.push(this.current);
  }

  addPoint(point: Point): void {
    if (!this.current) {
      this.beginStroke(point);
      return;
    }
    this.current.push(point);
  }

  endStroke(): void {
    this.current = null;
  }

  translateAll(dx: number, dy: number): void {
    this.translateStrokes(this.strokes, dx, dy);
  }

  translateStrokes(strokes: readonly Stroke[], dx: number, dy: number): void {
    for (const stroke of strokes) {
      for (const p of stroke) {
        p.x += dx;
        p.y += dy;
      }
    }
  }

  /** Strokes that pass within `radius` (normalized units) of `point`. */
  strokesNear(point: Point, radius: number): Stroke[] {
    return this.strokes.filter((stroke) => strokeNear(stroke, point, radius));
  }

  /**
   * Grows `seeds` into the full set of strokes connected to them - any stroke
   * touching a selected stroke (within `touchRadius`) joins the group, and so
   * on transitively. Used so grabbing one line picks up everything physically
   * attached to it, not just the line directly under the hand.
   */
  expandTouchingGroup(seeds: readonly Stroke[], touchRadius: number): Stroke[] {
    const selected = new Set<Stroke>(seeds);
    const queue = [...seeds];
    while (queue.length > 0) {
      const current = queue.pop()!;
      for (const candidate of this.strokes) {
        if (selected.has(candidate)) continue;
        if (strokesTouch(current, candidate, touchRadius)) {
          selected.add(candidate);
          queue.push(candidate);
        }
      }
    }
    return [...selected];
  }

  clear(): void {
    this.strokes = [];
    this.current = null;
  }

  /** Removes any stroke that passes within `radius` (normalized units) of `point`. */
  eraseNear(point: Point, radius: number): void {
    this.strokes = this.strokes.filter((stroke) => !strokeNear(stroke, point, radius));
    if (this.current && !this.strokes.includes(this.current)) {
      this.current = null;
    }
  }

  getStrokes(): readonly Stroke[] {
    return this.strokes;
  }

  setStrokes(strokes: Stroke[]): void {
    this.strokes = strokes;
    this.current = null;
  }

  render(ctx: CanvasRenderingContext2D, options: Partial<RenderOptions> = {}): void {
    const opts = { ...DEFAULT_OPTIONS, ...options };
    const { width, height } = ctx.canvas;

    if (opts.clearBeforeDraw) {
      if (opts.background) {
        ctx.fillStyle = opts.background;
        ctx.fillRect(0, 0, width, height);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    }

    drawStrokes(ctx, this.strokes, opts.strokeStyle, opts.lineWidth);
  }

  /** Draws `strokes` on top of whatever is already on the canvas, e.g. to highlight a selection. */
  renderHighlight(
    ctx: CanvasRenderingContext2D,
    strokes: readonly Stroke[],
    strokeStyle: string,
    lineWidth: number,
  ): void {
    drawStrokes(ctx, strokes, strokeStyle, lineWidth);
  }
}

function drawStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly Stroke[],
  strokeStyle: string,
  lineWidth: number,
): void {
  const { width, height } = ctx.canvas;
  const lineWidthPx = lineWidth * Math.min(width, height);
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = Math.max(1, lineWidthPx);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const stroke of strokes) {
    if (stroke.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(stroke[0].x * width, stroke[0].y * height);
    for (let i = 1; i < stroke.length; i++) {
      ctx.lineTo(stroke[i].x * width, stroke[i].y * height);
    }
    ctx.stroke();
  }
}
