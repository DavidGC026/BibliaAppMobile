import { AppState, type NativeEventSubscription } from 'react-native';
import {
  downloadBible,
  type DownloadProgress,
} from '@/lib/offline/bibleStore';
import {
  downloadCrossReferences,
  downloadDictionary,
  type StudyDownloadProgress,
} from '@/lib/offline/studyStore';
import { getMeta, setMeta } from '@/lib/db';
import { backgroundDownloads } from '@/lib/offline/backgroundDownloads';
import type { BibleVersion } from '@/lib/types';
import { downloadStudyBook, studyBookTargetId, type StudyBookDownload } from '@/lib/offline/chapterStudyDownload';
import { STUDY_LABELS, type ChapterStudyKind } from '@/lib/study';

export type OfflineDownloadKind = 'bible' | 'dictionary' | 'references' | ChapterStudyKind;
export type OfflineDownloadStatus = 'queued' | 'running' | 'done' | 'error';

export type OfflineDownloadTask = {
  id: string;
  kind: OfflineDownloadKind;
  targetId: string;
  label: string;
  status: OfflineDownloadStatus;
  progress?: DownloadProgress | StudyDownloadProgress;
  error?: string;
  updatedAt: string;
  studyBook?: StudyBookDownload;
};

type Listener = (tasks: OfflineDownloadTask[]) => void;

const QUEUE_META_KEY = 'offline_download_queue_v1';

let tasks: OfflineDownloadTask[] = [];
let listeners = new Set<Listener>();
let hydrated = false;
let hydrating: Promise<void> | null = null;
let queueRun: Promise<void> | null = null;
let startingService = false;
let appStateSubscription: NativeEventSubscription | null = null;
let queueWrite: Promise<void> = Promise.resolve();

class DownloadInterruptedError extends Error {}

function now() {
  return new Date().toISOString();
}

function notify() {
  const snapshot = getOfflineDownloadSnapshot();
  listeners.forEach((listener) => listener(snapshot));
}

async function persistQueue() {
  const persistent = tasks.filter((task) => task.status === 'queued' || task.status === 'running' || task.status === 'error');
  const snapshot = JSON.stringify(
    persistent.map((task) => ({
      ...task,
      status: task.status === 'running' ? 'queued' : task.status,
    })),
  );
  const write = queueWrite.catch(() => {}).then(() => setMeta(QUEUE_META_KEY, snapshot));
  queueWrite = write;
  await write;
}

function upsertTask(next: OfflineDownloadTask) {
  const idx = tasks.findIndex((task) => task.id === next.id);
  if (idx >= 0) tasks[idx] = next;
  else tasks.push(next);
  notify();
  persistQueue().catch(() => {});
}

function taskId(kind: OfflineDownloadKind, targetId: string) {
  return `${kind}:${targetId}`;
}

export function getOfflineDownloadSnapshot() {
  return tasks.map((task) => ({ ...task, progress: task.progress ? { ...task.progress } : undefined }));
}

export type OfflineStatusSummary = {
  status: 'idle' | 'syncing' | 'error';
  queued: number;
  running: number;
  error: number;
  done: number;
};

/** Resume el estado global de las descargas offline: listo, en curso o con fallos. */
export function summarizeOfflineDownloads(list: OfflineDownloadTask[] = tasks): OfflineStatusSummary {
  const queued = list.filter((t) => t.status === 'queued').length;
  const running = list.filter((t) => t.status === 'running').length;
  const error = list.filter((t) => t.status === 'error').length;
  const done = list.filter((t) => t.status === 'done').length;
  const status: OfflineStatusSummary['status'] = running + queued > 0 ? 'syncing' : error > 0 ? 'error' : 'idle';
  return { status, queued, running, error, done };
}

export function subscribeOfflineDownloads(listener: Listener) {
  listeners.add(listener);
  listener(getOfflineDownloadSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

async function restoreQueue() {
  if (hydrated) return;
  if (hydrating) return hydrating;
  hydrating = (async () => {
    try {
      const raw = await getMeta(QUEUE_META_KEY);
      const saved = raw ? JSON.parse(raw) : [];
      if (Array.isArray(saved)) {
        tasks = saved
          .filter((task) => task && typeof task.id === 'string')
          .map((task) => ({
            ...task,
            status: task.status === 'done' ? 'done' : task.status === 'error' ? 'error' : 'queued',
            updatedAt: task.updatedAt ?? now(),
          }));
      }
      hydrated = true;
      notify();
    } finally {
      hydrating = null;
    }
  })();
  return hydrating;
}

export async function hydrateOfflineDownloads() {
  await restoreQueue();
  if (!appStateSubscription) {
    appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') requestQueueRun().catch(reportQueueError);
    });
  }
  await requestQueueRun();
}

function reportQueueError(error: unknown) {
  console.error('No se pudo continuar la cola de descargas:', error);
}

async function requestQueueRun() {
  if (queueRun || startingService || !tasks.some((task) => task.status === 'queued')) return;
  if (backgroundDownloads) {
    // Android 12+ exige comenzar el servicio mientras la app está visible.
    // Una cola restaurada en segundo plano espera a la siguiente apertura.
    if (AppState.currentState !== 'active') return;
    startingService = true;
    try {
      backgroundDownloads.start();
    } catch (error) {
      startingService = false;
      throw error;
    }
  } else {
    runQueue().catch(reportQueueError);
  }
}

/** El servicio conserva Headless JS activo hasta que esta promesa termine. */
export async function runOfflineDownloadsInBackground() {
  await restoreQueue();
  startingService = false;
  do {
    await runQueue();
    // También recoge tareas encoladas durante la última escritura de estado.
  } while (backgroundDownloads?.isRunning() && tasks.some((task) => task.status === 'queued'));
}

export async function enqueueBibleDownload(bible: BibleVersion) {
  if (bible.canDownload !== true) {
    throw new Error('La licencia de esta versión solo permite lectura en línea.');
  }
  await hydrateOfflineDownloads();
  const id = taskId('bible', String(bible.bibleId));
  const existing = tasks.find((task) => task.id === id && (task.status === 'queued' || task.status === 'running'));
  if (existing) return existing;
  const task: OfflineDownloadTask = {
    id,
    kind: 'bible',
    targetId: String(bible.bibleId),
    label: `${bible.abbr} - ${bible.name}`,
    status: 'queued',
    updatedAt: now(),
  };
  upsertTask(task);
  await persistQueue();
  await requestQueueRun();
  return task;
}

export async function enqueueStudyDownload(kind: 'dictionary' | 'references') {
  await hydrateOfflineDownloads();
  const id = taskId(kind, 'default');
  const existing = tasks.find((task) => task.id === id && (task.status === 'queued' || task.status === 'running'));
  if (existing) return existing;
  const task: OfflineDownloadTask = {
    id,
    kind,
    targetId: 'default',
    label: kind === 'dictionary' ? 'Diccionario Strong' : 'Referencias cruzadas',
    status: 'queued',
    updatedAt: now(),
  };
  upsertTask(task);
  await persistQueue();
  await requestQueueRun();
  return task;
}

export async function enqueueChapterStudyDownload(kind: ChapterStudyKind, book: StudyBookDownload) {
  await hydrateOfflineDownloads();
  const targetId = studyBookTargetId(kind, book.bibleId, book.bookId);
  const id = taskId(kind, targetId);
  const existing = tasks.find((task) => task.id === id && (task.status === 'queued' || task.status === 'running'));
  if (existing) return existing;
  const task: OfflineDownloadTask = {
    id, kind, targetId, studyBook: book,
    label: `${STUDY_LABELS[kind]} · ${book.bookName}`,
    status: 'queued', updatedAt: now(),
  };
  upsertTask(task);
  await persistQueue();
  await requestQueueRun();
  return task;
}

/** Quitar errores o tareas terminadas de un libro cuya copia se elimina. */
export async function forgetStudyBookTask(kind: ChapterStudyKind, bibleId: number, bookId: number) {
  const id = taskId(kind, studyBookTargetId(kind, bibleId, bookId));
  if (tasks.some((task) => task.id === id && (task.status === 'queued' || task.status === 'running'))) {
    throw new Error('Espera a que termine la descarga antes de eliminarla.');
  }
  tasks = tasks.filter((task) => task.id !== id);
  notify();
  await persistQueue();
}

function runQueue(): Promise<void> {
  if (queueRun) return queueRun;
  // Asignar antes de comenzar también evita duplicados al encolar desde un listener.
  queueRun = Promise.resolve().then(async () => {
    do {
      await drainQueue();
      // Puede llegar una tarea mientras se persiste el último estado.
    } while ((!backgroundDownloads || backgroundDownloads.isRunning()) && tasks.some((task) => task.status === 'queued'));
  }).finally(() => { queueRun = null; });
  return queueRun;
}

async function drainQueue() {
  try {
    let next = tasks.find((task) => task.status === 'queued');
    while (next) {
      const interrupted = await runTask(next);
      if (interrupted) break;
      next = tasks.find((task) => task.status === 'queued');
    }
  } finally {
    await persistQueue();
  }
}

async function runTask(task: OfflineDownloadTask) {
  upsertTask({ ...task, status: 'running', error: undefined, updatedAt: now() });
  const ensureServiceRunning = () => {
    if (backgroundDownloads && !backgroundDownloads.isRunning()) {
      throw new DownloadInterruptedError('La descarga continuará al volver a abrir la app.');
    }
  };
  const onProgress = (progress: DownloadProgress | StudyDownloadProgress) => {
    ensureServiceRunning();
    const current = tasks.find((item) => item.id === task.id);
    if (!current) return;
    upsertTask({ ...current, progress, updatedAt: now() });
    backgroundDownloads?.update(task.label, progress.phase, progress.current, progress.total);
  };

  try {
    ensureServiceRunning();
    backgroundDownloads?.update(task.label, '', 0, 0);
    if (task.kind === 'bible') {
      await downloadBible(Number(task.targetId), onProgress);
    } else if (task.kind === 'dictionary') {
      await downloadDictionary('strong', onProgress);
    } else if (task.kind === 'references') {
      await downloadCrossReferences(onProgress);
    } else if ((task.kind === 'interlinear' || task.kind === 'commentaries') && task.studyBook) {
      await downloadStudyBook(task.kind, task.studyBook, onProgress);
    } else {
      throw new Error('La descarga guardada no contiene un libro válido.');
    }
    ensureServiceRunning();
    upsertTask({ ...task, status: 'done', progress: undefined, error: undefined, updatedAt: now() });
  } catch (err) {
    const interrupted = err instanceof DownloadInterruptedError;
    const current = tasks.find((item) => item.id === task.id) ?? task;
    upsertTask({
      ...current,
      status: interrupted ? 'queued' : 'error',
      error: err instanceof Error ? err.message : 'No se pudo descargar',
      updatedAt: now(),
    });
    return interrupted;
  }
  return false;
}
