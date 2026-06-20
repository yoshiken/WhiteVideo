import type { Stroke } from "./drawing";

const CHANNEL_NAME = "whitevideo-drawing";

export interface DrawingMessage {
  strokes: Stroke[];
}

export class DrawingSync {
  private channel: BroadcastChannel;

  constructor() {
    this.channel = new BroadcastChannel(CHANNEL_NAME);
  }

  publish(strokes: readonly Stroke[]): void {
    const message: DrawingMessage = { strokes: strokes as Stroke[] };
    this.channel.postMessage(message);
  }

  subscribe(handler: (strokes: Stroke[]) => void): () => void {
    const listener = (event: MessageEvent<DrawingMessage>) => {
      handler(event.data.strokes);
    };
    this.channel.addEventListener("message", listener);
    return () => this.channel.removeEventListener("message", listener);
  }

  close(): void {
    this.channel.close();
  }
}
