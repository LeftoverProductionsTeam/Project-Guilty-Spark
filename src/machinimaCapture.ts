import { aspectRatio } from './machinima';
import type { MachinimaSettings } from './machinima';
export const VIEWPORT_RECORDING_LIMIT_MS = 120_000;
export function cropFrame(width: number, height: number, ratio: number) {
  const w = Math.min(width, height * ratio),
    h = w / ratio;
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
}
export function downloadMedia(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function paintDialogue(context: CanvasRenderingContext2D, width: number, height: number, text: string) {
  const size = Math.max(8, Math.floor(Math.min(width * 0.034, height * 0.043)));
  const lineHeight = size * 1.25;
  const padding = size * 0.35;
  const maxWidth = width * 0.84 - 2 * padding;
  context.save();
  context.font = `600 ${size}px sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (line && context.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  let y = height * 0.91 - (lines.length - 0.5) * lineHeight;
  for (const row of lines) {
    const boxWidth = Math.min(maxWidth, context.measureText(row).width) + 2 * padding;
    context.fillStyle = 'rgba(0,0,0,0.82)';
    context.fillRect((width - boxWidth) / 2, y - lineHeight / 2, boxWidth, lineHeight);
    context.fillStyle = '#fff';
    context.fillText(row, width / 2, y, maxWidth);
    y += lineHeight;
  }
  context.restore();
}

function frameCanvas(source: HTMLCanvasElement, aspect: MachinimaSettings['aspect'], dialogue?: () => string | undefined) {
  if (!source.width || !source.height) throw new Error('Wait for the viewport to render.');
  const crop = cropFrame(source.width, source.height, aspectRatio(aspect)),
    scale = Math.min(1, 1920 / crop.width, 1080 / crop.height),
    canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.floor((crop.width * scale) / 2) * 2);
  canvas.height = Math.max(2, Math.floor((crop.height * scale) / 2) * 2);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Frame capture is unavailable.');
  const draw = () => {
    context.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
    const line = dialogue?.();
    if (line) paintDialogue(context, canvas.width, canvas.height, line);
  };
  draw();
  return { canvas, draw };
}
export async function captureFrame(source: HTMLCanvasElement, aspect: MachinimaSettings['aspect']) {
  const { canvas } = frameCanvas(source, aspect),
    blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) => (value ? resolve(value) : reject(new Error('The rendered frame could not be captured.'))),
        'image/png',
      ),
    );
  downloadMedia('spark-frame-' + Date.now() + '.png', blob);
  return { width: canvas.width, height: canvas.height };
}
/** Records only this owned editor canvas; no desktop, microphone or game capture. */
export function recordViewport(
  source: HTMLCanvasElement,
  settings: MachinimaSettings,
  onState: (active: boolean, detail: string) => void,
  dialogue?: () => string | undefined,
): () => void {
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(
    (value) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(value),
  );
  if (!mime)
    throw new Error('WebM recording is unavailable in this browser. PNG frame capture is still available.');
  const { canvas, draw } = frameCanvas(source, settings.aspect, dialogue),
    stream = canvas.captureStream(settings.fps),
    chunks: Blob[] = [];
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  } catch (error) {
    stream.getTracks().forEach((t) => t.stop());
    throw error;
  }
  let raf = 0,
    total = 0,
    failed = false,
    done = false;
  const started = performance.now();
  const beforeUnload = (e: BeforeUnloadEvent) => {
    e.preventDefault();
    e.returnValue = '';
  };
  const stop = () => {
    if (recorder.state !== 'inactive') recorder.stop();
  };
  const cleanup = () => {
    cancelAnimationFrame(raf);
    stream.getTracks().forEach((t) => t.stop());
    window.removeEventListener('beforeunload', beforeUnload);
  };
  recorder.ondataavailable = (e) => {
    if (e.data.size) {
      chunks.push(e.data);
      total += e.data.size;
      if (total > 128 * 1024 * 1024) {
        failed = true;
        stop();
      }
    }
  };
  recorder.onerror = () => {
    if (done) return;
    done = true;
    failed = true;
    stop();
    cleanup();
    onState(false, 'Recording failed; use PNG capture or try another browser.');
  };
  recorder.onstop = () => {
    if (done) return;
    done = true;
    cleanup();
    if (!failed && chunks.length) {
      downloadMedia('spark-viewport-' + Date.now() + '.webm', new Blob(chunks, { type: mime }));
      onState(false, 'Silent viewport clip exported.');
    } else onState(false, 'Recording exceeded its limit or returned no frames.');
  };
  const loop = () => {
    if (recorder.state !== 'recording') return;
    try {
      draw();
    } catch {
      failed = true;
      stop();
      return;
    }
    if (performance.now() - started >= VIEWPORT_RECORDING_LIMIT_MS) {
      stop();
      return;
    }
    raf = requestAnimationFrame(loop);
  };
  try {
    recorder.start(1000);
    window.addEventListener('beforeunload', beforeUnload);
    raf = requestAnimationFrame(loop);
    onState(
      true,
      `Recording ${canvas.width} × ${canvas.height} at ${settings.fps} fps · silent · 120 s maximum`,
    );
  } catch (error) {
    cleanup();
    throw error;
  }
  return stop;
}
