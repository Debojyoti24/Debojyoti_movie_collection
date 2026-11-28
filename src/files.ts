import { getStoredFile } from './db';
import type { PickedFile, StoredFile } from './types';

// The File System Access API isn't fully in TypeScript's DOM types yet, so describe the parts we use.
type PermissionMode = { mode: 'read' | 'readwrite' };
type PermissionedHandle = FileSystemFileHandle & {
  queryPermission(d: PermissionMode): Promise<PermissionState>;
  requestPermission(d: PermissionMode): Promise<PermissionState>;
};
type ShowOpenFilePicker = (opts: {
  multiple?: boolean;
  types?: { description?: string; accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle[]>;

const picker = (window as unknown as { showOpenFilePicker?: ShowOpenFilePicker }).showOpenFilePicker;

/** Chrome / Edge: we store only a link to the file on disk — instant and zero-copy, any size. */
export const HAS_FILE_LINKS = typeof picker === 'function';

// Ask the browser not to evict stored data.
void navigator.storage?.persist?.();

export function namedError(name: string, message: string) {
  return Object.assign(new Error(message), { name });
}

export async function pickVideos(multiple: boolean): Promise<PickedFile[]> {
  if (picker) {
    try {
      const handles = await picker.call(window, {
        multiple,
        types: [
          {
            description: 'Videos',
            accept: { 'video/*': ['.mp4', '.mkv', '.webm', '.mov', '.m4v', '.avi', '.ts', '.3gp'] },
          },
        ],
      });
      return Promise.all(
        handles.map(async (handle) => {
          const f = await handle.getFile();
          return { name: f.name, size: f.size, src: { kind: 'handle' as const, handle } };
        }),
      );
    } catch (e) {
      if ((e as Error).name === 'AbortError') return [];
      throw e;
    }
  }
  // Fallback for other browsers: the browser keeps its own copy.
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*,.mkv';
    input.multiple = multiple;
    input.onchange = () =>
      resolve([...(input.files ?? [])].map((f) => ({ name: f.name, size: f.size, src: { kind: 'blob' as const, blob: f } })));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

/** Returns the video as a Blob/File. The data stays on disk; nothing is read into memory here. */
export async function openVideo(fileId: string): Promise<Blob> {
  const rec = await getStoredFile(fileId);
  if (!rec) throw namedError('NotFoundError', 'Video not found in the vault.');
  if (rec.kind === 'blob') return rec.blob;
  const h = rec.handle as PermissionedHandle;
  if ((await h.queryPermission({ mode: 'read' })) !== 'granted') {
    if ((await h.requestPermission({ mode: 'read' })) !== 'granted') {
      throw namedError('NotAllowedError', 'Permission needed');
    }
  }
  return h.getFile();
}

/** Opens a stored video only if read access is already granted (never prompts). */
export async function openVideoSilent(fileId: string): Promise<Blob | null> {
  const rec = await getStoredFile(fileId);
  if (!rec) return null;
  if (rec.kind === 'blob') return rec.blob;
  const h = rec.handle as PermissionedHandle;
  if ((await h.queryPermission({ mode: 'read' })) !== 'granted') return null;
  return h.getFile();
}

export async function blobFromStored(src: StoredFile): Promise<Blob> {
  return src.kind === 'blob' ? src.blob : src.handle.getFile();
}

function isFrameDark(video: HTMLVideoElement): boolean {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 9;
  const ctx = c.getContext('2d');
  if (!ctx) return false;
  ctx.drawImage(video, 0, 0, 16, 9);
  const data = ctx.getImageData(0, 0, 16, 9).data;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return sum / (16 * 9) < 14;
}

/** Captures a JPEG poster thumbnail from an already-loaded video element. */
export function capturePosterFromVideo(video: HTMLVideoElement): string | null {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h || video.readyState < 2) return null;
  const maxW = 480;
  const scale = w > maxW ? maxW / w : 1;
  const cw = Math.max(2, Math.round(w * scale));
  const ch = Math.max(2, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, cw, ch);
  return canvas.toDataURL('image/jpeg', 0.82);
}

/** Extracts a representative JPEG thumbnail frame from a local video Blob/File. */
export async function capturePosterFromBlob(blob: Blob): Promise<string | null> {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  const cleanup = () => {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  };

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 5000);
      video.onloadedmetadata = () => { clearTimeout(timer); resolve(); };
      video.onerror = () => { clearTimeout(timer); reject(new Error('decode')); };
      video.src = url;
    });

    if (!video.videoWidth || !video.videoHeight) return null;

    const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const seekPoints = dur > 12
      ? [Math.min(Math.max(dur * 0.12, 6), 180), Math.min(dur * 0.35, 420)]
      : dur > 1
        ? [dur * 0.25]
        : [0];

    for (let i = 0; i < seekPoints.length; i++) {
      const target = seekPoints[i];
      if (target > 0) {
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => reject(new Error('seek-timeout')), 3500);
          video.onseeked = () => { clearTimeout(timer); resolve(); };
          video.onerror = () => { clearTimeout(timer); reject(new Error('seek-err')); };
          video.currentTime = target;
        });
      } else if (video.readyState < 2) {
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 2500);
          video.onloadeddata = () => { clearTimeout(timer); resolve(); };
        });
      }

      const dataUrl = capturePosterFromVideo(video);
      if (!dataUrl) continue;
      if (i === seekPoints.length - 1 || !isFrameDark(video)) return dataUrl;
    }
    return null;
  } catch {
    return null;
  } finally {
    cleanup();
  }
}
