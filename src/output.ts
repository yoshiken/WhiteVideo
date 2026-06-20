import { DrawingModel } from "./drawing";
import { DrawingSync } from "./sync";

const canvas = document.querySelector<HTMLCanvasElement>("#output")!;
const ctx = canvas.getContext("2d")!;

const drawing = new DrawingModel();
const sync = new DrawingSync();

function resizeCanvas(): void {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

sync.subscribe((strokes) => {
  drawing.setStrokes(strokes);
});

function loop(): void {
  drawing.render(ctx, { background: "#000000", strokeStyle: "#ffffff", lineWidth: 0.006 });
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
