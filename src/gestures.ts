import type { HandLandmarkerResult } from "@mediapipe/tasks-vision";
import type { Point } from "./drawing";

export type GestureMode = "draw" | "erase" | "move" | "idle";

export interface GestureResult {
  mode: GestureMode;
  /** Smoothed index fingertip position, mirrored to natural (selfie) view. Valid in "draw" mode. */
  indexTip: Point | null;
  /** Smoothed pinky fingertip position, mirrored to natural (selfie) view. Valid in "erase" mode. */
  pinkyTip: Point | null;
  /** Smoothed palm center position, mirrored to natural (selfie) view. Valid in "move" mode. */
  palmCenter: Point | null;
  /** 0..1 progress toward arming draw/erase while holding still. 0 when not candidate-posed or already armed. */
  dwellProgress: number;
  /** The point the dwell ring should be drawn around (index or pinky tip), or null. */
  dwellPoint: Point | null;
}

interface FingerIndices {
  pip: number;
  tip: number;
}

const WRIST = 0;
const INDEX: FingerIndices = { pip: 6, tip: 8 };
const MIDDLE: FingerIndices = { pip: 10, tip: 12 };
const RING: FingerIndices = { pip: 14, tip: 16 };
const PINKY: FingerIndices = { pip: 18, tip: 20 };
const PALM_LANDMARKS = [0, 5, 9, 13, 17];

const DEBOUNCE_FRAMES = 4;
const EMA_ALPHA = 0.4;

/** How long a candidate pose must hold its fingertip still before it "arms" (ms). */
const DWELL_MS = 350;
/** Fingertip must stay within this normalized radius of the dwell anchor to keep accumulating. */
const STILL_RADIUS = 0.035;
/** Frames a candidate pose may briefly drop out for (flicker tolerance) before disarming. */
const GRACE_FRAMES = 6;

type Candidate = "draw" | "erase" | null;

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isExtended(landmarks: Point[], finger: FingerIndices): boolean {
  const wrist = landmarks[WRIST];
  return dist(landmarks[finger.tip], wrist) > dist(landmarks[finger.pip], wrist);
}

function ema(prev: Point | null, next: Point): Point {
  if (!prev) return { ...next };
  return {
    x: prev.x + EMA_ALPHA * (next.x - prev.x),
    y: prev.y + EMA_ALPHA * (next.y - prev.y),
  };
}

/** Mirrors raw MediaPipe landmarks horizontally to match the natural (selfie) view. */
export function mirrorLandmarks(hand: { x: number; y: number }[]): Point[] {
  return hand.map((lm) => ({ x: 1 - lm.x, y: lm.y }));
}

function palmCenterOf(landmarks: Point[]): Point {
  let x = 0;
  let y = 0;
  for (const i of PALM_LANDMARKS) {
    x += landmarks[i].x;
    y += landmarks[i].y;
  }
  return { x: x / PALM_LANDMARKS.length, y: y / PALM_LANDMARKS.length };
}

export class GestureDetector {
  private smoothedIndexTip: Point | null = null;
  private smoothedPinkyTip: Point | null = null;
  private smoothedPalm: Point | null = null;

  private pendingMode: GestureMode = "idle";
  private pendingCount = 0;
  private confirmedMode: GestureMode = "idle";

  // Dwell state for arming draw/erase.
  private armed: Candidate = null;
  private dwellAnchor: Point | null = null;
  private dwellStartMs = 0;
  private candidateMissingFrames = 0;

  update(result: HandLandmarkerResult, timestampMs: number): GestureResult {
    const hand = result.landmarks[0];
    if (!hand) {
      this.resetAll();
      return {
        mode: "idle",
        indexTip: null,
        pinkyTip: null,
        palmCenter: null,
        dwellProgress: 0,
        dwellPoint: null,
      };
    }

    const landmarks: Point[] = mirrorLandmarks(hand);

    const indexExtended = isExtended(landmarks, INDEX);
    const middleExtended = isExtended(landmarks, MIDDLE);
    const ringExtended = isExtended(landmarks, RING);
    const pinkyExtended = isExtended(landmarks, PINKY);

    this.smoothedIndexTip = ema(this.smoothedIndexTip, landmarks[INDEX.tip]);
    this.smoothedPinkyTip = ema(this.smoothedPinkyTip, landmarks[PINKY.tip]);
    this.smoothedPalm = ema(this.smoothedPalm, palmCenterOf(landmarks));

    const isFist = !indexExtended && !middleExtended && !ringExtended && !pinkyExtended;

    let candidate: Candidate = null;
    let candidateTip: Point | null = null;
    if (indexExtended && !middleExtended && !ringExtended && !pinkyExtended) {
      candidate = "draw";
      candidateTip = this.smoothedIndexTip;
    } else if (pinkyExtended && !middleExtended && !ringExtended && !indexExtended) {
      candidate = "erase";
      candidateTip = this.smoothedPinkyTip;
    }

    const { dwellProgress, dwellPoint } = this.updateDwell(candidate, candidateTip, timestampMs);

    let rawMode: GestureMode = "idle";
    if (this.armed === "draw") {
      rawMode = "draw";
    } else if (this.armed === "erase") {
      rawMode = "erase";
    } else if (isFist) {
      rawMode = "move";
    }

    if (rawMode === this.pendingMode) {
      this.pendingCount++;
    } else {
      this.pendingMode = rawMode;
      this.pendingCount = 1;
    }
    if (this.pendingCount >= DEBOUNCE_FRAMES) {
      this.confirmedMode = this.pendingMode;
    }

    return {
      mode: this.confirmedMode,
      indexTip: this.smoothedIndexTip,
      pinkyTip: this.smoothedPinkyTip,
      palmCenter: this.smoothedPalm,
      dwellProgress,
      dwellPoint,
    };
  }

  /** Drives the hold-still-to-arm state machine. Returns progress (0..1) and the anchor point for UI. */
  private updateDwell(
    candidate: Candidate,
    tip: Point | null,
    timestampMs: number,
  ): { dwellProgress: number; dwellPoint: Point | null } {
    if (this.armed) {
      // Stay armed while the same candidate pose holds; allow brief flicker.
      if (candidate === this.armed) {
        this.candidateMissingFrames = 0;
      } else if (++this.candidateMissingFrames > GRACE_FRAMES) {
        this.armed = null;
        this.dwellAnchor = null;
      }
      return { dwellProgress: 0, dwellPoint: null };
    }

    if (!candidate || !tip) {
      this.dwellAnchor = null;
      this.candidateMissingFrames = 0;
      return { dwellProgress: 0, dwellPoint: null };
    }

    if (!this.dwellAnchor || dist(tip, this.dwellAnchor) > STILL_RADIUS) {
      // (Re)start the dwell timer: either first frame of this candidate, or
      // the fingertip drifted too far from where dwelling began.
      this.dwellAnchor = tip;
      this.dwellStartMs = timestampMs;
      return { dwellProgress: 0, dwellPoint: tip };
    }

    const elapsed = timestampMs - this.dwellStartMs;
    if (elapsed >= DWELL_MS) {
      this.armed = candidate;
      this.candidateMissingFrames = 0;
      this.dwellAnchor = null;
      return { dwellProgress: 1, dwellPoint: tip };
    }

    return { dwellProgress: elapsed / DWELL_MS, dwellPoint: tip };
  }

  private resetAll(): void {
    this.pendingMode = "idle";
    this.pendingCount = 0;
    this.confirmedMode = "idle";
    this.smoothedIndexTip = null;
    this.smoothedPinkyTip = null;
    this.smoothedPalm = null;
    this.armed = null;
    this.dwellAnchor = null;
    this.candidateMissingFrames = 0;
  }
}
