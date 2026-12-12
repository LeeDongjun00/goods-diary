import * as ort from "./ort.wasm.bundle.min.js";

// Stay on one worker thread, including WebViews without cross-origin isolation.
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
const side = 320;
const size = side * side;
const session = ort.InferenceSession.create(
  new URL("./u2netp.onnx", import.meta.url).href,
  {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  },
);
session.catch((e) => postMessage({ error: String(e) }));

self.onmessage = async ({ data: { id, pixels } }) => {
  try {
    const net = await session;
    const input = new Float32Array(size * 3);
    const mean = [0.485, 0.456, 0.406],
      std = [0.229, 0.224, 0.225];
    let max = 1;
    for (let i = 0; i < pixels.length; i += 4)
      max = Math.max(max, pixels[i], pixels[i + 1], pixels[i + 2]);
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < size; i++)
        input[c * size + i] = (pixels[i * 4 + c] / max - mean[c]) / std[c];
    }
    const tensor = new ort.Tensor("float32", input, [1, 3, side, side]);
    const out = net.outputNames[0];
    const result = await net.run({ [net.inputNames[0]]: tensor }, [out]);
    const mask = result[out].data;
    let lo = Infinity,
      hi = -Infinity;
    for (const v of mask) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    if (hi - lo < 0.12) throw new Error("uncertain mask");
    const alpha = new Uint8ClampedArray(size);
    for (let i = 0; i < size; i++) {
      const x = Math.min(
        1,
        Math.max(0, ((mask[i] - lo) / (hi - lo) - 0.12) / 0.76),
      );
      alpha[i] = 255 * x * x * (3 - 2 * x);
    }
    postMessage({ id, alpha }, [alpha.buffer]);
  } catch (e) {
    postMessage({ id, error: String(e) });
  }
};
