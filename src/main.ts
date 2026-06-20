import "./style.css";
import { HandLandmarker, type HandLandmarkerResult } from "@mediapipe/tasks-vision";
import { startHandTracking } from "./handTracking";
import { GestureDetector, mirrorLandmarks, type GestureResult } from "./gestures";
import { DrawingModel, type Point, type Stroke } from "./drawing";
import { DrawingSync } from "./sync";

const canvas = document.querySelector<HTMLCanvasElement>("#preview")!;
const ctx = canvas.getContext("2d")!;
const modeEl = document.querySelector<HTMLDivElement>("#mode")!;
const openOutputBtn = document.querySelector<HTMLButtonElement>("#open-output")!;
const clearAllBtn = document.querySelector<HTMLButtonElement>("#clear-all")!;

const drawing = new DrawingModel();
const sync = new DrawingSync();
const gestures = new GestureDetector();

const ERASE_RADIUS = 0.035;
/** How close to the grab point a stroke must pass to be picked up. */
const GRAB_RADIUS = 0.05;
/** How close two strokes' points must be to count as touching/connected for the grab group. */
const TOUCH_RADIUS = 0.02;

let lastPalmForMove: Point | null = null;
/** Strokes currently being dragged, fixed at the moment the grab started (not recomputed while dragging). */
let grabbedStrokes: Stroke[] = [];

function resizeCanvas(): void {
  canvas.width = canvas.clientWidth;
  canvas.height = canvas.clientHeight;
}
window.addEventListener("resize", resizeCanvas);

openOutputBtn.addEventListener("click", () => {
  window.open("/output.html", "whitevideo-output", "width=1280,height=720");
});

clearAllBtn.addEventListener("click", () => {
  drawing.clear();
  lastPalmForMove = null;
  grabbedStrokes = [];
  sync.publish(drawing.getStrokes());
});

function applyGesture(gesture: GestureResult): void {
  if (gesture.mode === "erase" && gesture.pinkyTip) {
    drawing.endStroke();
    drawing.eraseNear(gesture.pinkyTip, ERASE_RADIUS);
    lastPalmForMove = null;
    grabbedStrokes = [];
    return;
  }

  if (gesture.mode === "draw" && gesture.indexTip) {
    drawing.addPoint({ ...gesture.indexTip });
    lastPalmForMove = null;
    grabbedStrokes = [];
    return;
  }

  if (gesture.mode === "move" && gesture.palmCenter) {
    drawing.endStroke();
    if (lastPalmForMove) {
      const dx = gesture.palmCenter.x - lastPalmForMove.x;
      const dy = gesture.palmCenter.y - lastPalmForMove.y;
      drawing.translateStrokes(grabbedStrokes, dx, dy);
    } else {
      const seeds = drawing.strokesNear(gesture.palmCenter, GRAB_RADIUS);
      grabbedStrokes = drawing.expandTouchingGroup(seeds, TOUCH_RADIUS);
    }
    lastPalmForMove = gesture.palmCenter;
    return;
  }

  drawing.endStroke();
  lastPalmForMove = null;
  grabbedStrokes = [];
}

function renderPreview(
  video: HTMLVideoElement,
  result: HandLandmarkerResult,
  gesture: GestureResult,
): void {
  const { width, height } = canvas;

  ctx.save();
  ctx.scale(-1, 1);
  ctx.drawImage(video, -width, 0, width, height);
  ctx.restore();

  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.fillRect(0, 0, width, height);

  const hand = result.landmarks[0];
  if (hand) {
    const landmarks = mirrorLandmarks(hand);

    ctx.strokeStyle = "rgba(0, 220, 255, 0.6)";
    ctx.lineWidth = 2;
    for (const connection of HandLandmarker.HAND_CONNECTIONS) {
      const a = landmarks[connection.start];
      const b = landmarks[connection.end];
      ctx.beginPath();
      ctx.moveTo(a.x * width, a.y * height);
      ctx.lineTo(b.x * width, b.y * height);
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(0, 220, 255, 0.8)";
    for (const p of landmarks) {
      ctx.beginPath();
      ctx.arc(p.x * width, p.y * height, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawing.render(ctx, { clearBeforeDraw: false, strokeStyle: "#ffffff", lineWidth: 0.006 });

  if (gesture.mode === "move") {
    if (grabbedStrokes.length > 0) {
      drawing.renderHighlight(ctx, grabbedStrokes, "rgba(255, 200, 0, 0.95)", 0.009);
    }
    if (gesture.palmCenter) {
      const r = GRAB_RADIUS * Math.min(width, height);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(gesture.palmCenter.x * width, gesture.palmCenter.y * height, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  if (gesture.mode === "erase" && gesture.pinkyTip) {
    const r = ERASE_RADIUS * Math.min(width, height);
    ctx.strokeStyle = "rgba(255, 80, 80, 0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(gesture.pinkyTip.x * width, gesture.pinkyTip.y * height, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (gesture.dwellPoint && gesture.dwellProgress > 0) {
    drawDwellRing(gesture.dwellPoint, gesture.dwellProgress, width, height);
  }

  modeEl.textContent = modeLabel(gesture.mode);
  modeEl.className = `mode mode-${gesture.mode}`;
}

const DWELL_RING_RADIUS = 0.045;

/** Draws a partial arc around the candidate fingertip showing progress toward arming. */
function drawDwellRing(point: Point, progress: number, width: number, height: number): void {
  const r = DWELL_RING_RADIUS * Math.min(width, height);
  const cx = point.x * width;
  const cy = point.y * height;
  const start = -Math.PI / 2;

  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255, 220, 0, 0.95)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, start, start + Math.PI * 2 * progress);
  ctx.stroke();
}

function modeLabel(mode: GestureResult["mode"]): string {
  switch (mode) {
    case "draw":
      return "描画中";
    case "erase":
      return "消去中";
    case "move":
      return "移動中";
    default:
      return "待機中";
  }
}

async function main(): Promise<void> {
  resizeCanvas();
  const tracker = await startHandTracking();

  function loop(): void {
    const timestampMs = performance.now();
    const result = tracker.detect(timestampMs);
    const gesture = gestures.update(result, timestampMs);

    applyGesture(gesture);
    renderPreview(tracker.video, result, gesture);
    sync.publish(drawing.getStrokes());

    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
}

main().catch((err: unknown) => {
  console.error(err);
  modeEl.textContent = `エラー: ${err instanceof Error ? err.message : String(err)}`;
  modeEl.className = "mode mode-error";
});
