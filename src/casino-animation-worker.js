import { parentPort, workerData } from "node:worker_threads";
import { renderCasinoAnimation } from "./casino-animation.js";

try {
  const video = await renderCasinoAnimation(workerData.type, workerData.data);
  const transferable = Uint8Array.from(video);
  parentPort.postMessage(transferable, [transferable.buffer]);
} catch (error) {
  parentPort.postMessage({ error: error?.message || String(error) });
}
