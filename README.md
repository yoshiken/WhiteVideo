# WhiteVideo

Webカメラに映る手をジェスチャーで認識し、空中に線を描いて Google Meet などの画面共有に映すツールです。ブラウザだけで完結し、サーバーやインストールは不要です。

## ジェスチャー

- **人差し指を立てて少し静止**: その指先に沿って線を描く
- **小指を立てて少し静止**: 小指の先端が触れている線を消す
- **グー（握る）**: つかんだ位置の近くにある線と、それに繋がっている線だけを移動

## 使い方

```sh
npm install
npm run dev
```

ブラウザで `http://localhost:5173` を開き、カメラへのアクセスを許可してください。

1. 操作画面でジェスチャーを使って線を描く（手元プレビューにカメラ映像と手の認識結果が薄く重なって表示されます）
2. 「出力ウィンドウを開く」を押すと、黒背景に線だけを表示する別ウィンドウが開きます
3. Google Meet などで画面共有を行う際は、**出力ウィンドウ**をタブ/ウィンドウ共有してください（自分の姿は映らず、線だけが共有されます）

## 構成

- 手の認識: [`@mediapipe/tasks-vision`](https://www.npmjs.com/package/@mediapipe/tasks-vision) の `HandLandmarker`
- 操作画面（`index.html` / `src/main.ts`）と出力画面（`output.html` / `src/output.ts`）は別ウィンドウに分離し、`BroadcastChannel` で描画状態を同期

## 動作環境

- カメラへのアクセスには HTTPS または `localhost` が必要です（`npm run dev` の `localhost` でそのまま動作します）
- WSL2 などでサーバーを起動している場合は、カメラを使う側のブラウザ（Windowsホストなど）から `http://localhost:5173` にアクセスしてください

## ビルド

```sh
npm run build
npm run preview
```
