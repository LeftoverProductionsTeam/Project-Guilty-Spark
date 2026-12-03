import type { DirectorAudio } from './directorAudio';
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

function frameCanvas(source: HTMLCanvasElement, aspect: MachinimaSettings['aspect'], dialogue?: () => string | undefined, effect?: () => {color:string;opacity:number} | undefined) {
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
    const overlay = effect?.();
    if (overlay) {
      context.save();
      context.fillStyle = overlay.color;
      context.globalAlpha = overlay.opacity;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.restore();
    }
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
/** Records the owned editor canvas and, when requested, its prepared project sound mix. */
export function recordViewport(
  source: HTMLCanvasElement,
  settings: MachinimaSettings,
  onState: (active: boolean, detail: string) => void,
  options: { dialogue?: () => string | undefined; audio?: DirectorAudio; effect?: () => {color:string;opacity:number} | undefined } = {},
): () => void {
  const { audio, dialogue } = options;
  const codecs = audio ? ['vp9,opus', 'vp8,opus'] : ['vp9', 'vp8'];
  const mime = [...codecs.map(codec => 'video/webm;codecs=' + codec), 'video/webm'].find(
    (value) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(value),
  );
  if (!mime)
    throw new Error('WebM recording is unavailable in this browser. PNG frame capture is still available.');
  const { canvas, draw } = frameCanvas(source, settings.aspect, dialogue, options.effect),
    video = canvas.captureStream(settings.fps),
    chunks: Blob[] = [];
  let recorder: MediaRecorder;
  try {
    const stream = audio ? new MediaStream([...video.getVideoTracks(), ...audio.stream.getAudioTracks()]) : video;
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  } catch (error) {
    video.getTracks().forEach((t) => t.stop());
    throw error;
  }
  let raf = 0,
    total = 0,
    failure = '',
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
    video.getTracks().forEach((t) => t.stop());
    audio?.dispose();
    window.removeEventListener('beforeunload', beforeUnload);
  };
  recorder.ondataavailable = (e) => {
    if (e.data.size) {
      chunks.push(e.data);
      total += e.data.size;
      if (total > 128 * 1024 * 1024) {
        failure = 'Recording exceeded its size limit.';
        stop();
      }
    }
  };
  recorder.onerror = () => {
    if (done) return;
    done = true;
    stop();
    cleanup();
    onState(false, 'Recording failed; use PNG capture or try another browser.');
  };
  recorder.onstop = () => {
    if (done) return;
    done = true;
    cleanup();
    if (!failure && chunks.length) {
      downloadMedia('spark-viewport-' + Date.now() + '.webm', new Blob(chunks, { type: recorder.mimeType || mime }));
      onState(false, audio ? 'Camera take with audio exported.' : 'Silent viewport clip exported.');
    } else onState(false, failure || 'Recording returned no frames.');
  };
  const loop = () => {
    if (recorder.state !== 'recording') return;
    try {
      draw();
    } catch {
      failure = 'The viewport frame could not be captured.';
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
      `Recording ${canvas.width} × ${canvas.height} at ${settings.fps} fps · ${audio ? 'map audio' : 'silent'} · 120 s maximum`,
    );
    void audio?.start().catch(error => {
      if (done) return;
      failure = 'Map audio could not start. ' + String(error);
      stop();
    });
  } catch (error) {
    cleanup();
    throw error;
  }
  return stop;
}
