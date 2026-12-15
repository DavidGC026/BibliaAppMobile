import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';

interface Playback {
  text: string;
  rate: number;
  url?: string;
  onReady(): void;
  onBackup(): void;
  onEnd(): void;
  onError(): void;
}

export interface VersePlayback {
  cancel(): void;
  pause(): void;
  resume(): void;
}

/** Cada versículo es dueño de su reproductor. Ignorar un final tardío evita
 * saltos de versículo al detener, cambiar de voz o pasar al audio local. */
export function playVerse({ text, rate, url, onReady, onBackup, onEnd, onError }: Playback): VersePlayback {
  let current = true;
  let paused = false;
  let player: AudioPlayer | null = null;
  let subscription: { remove(): void } | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let speechId = 0;
  const clearTimer = () => { clearTimeout(timeout); timeout = undefined; };

  function release() {
    clearTimer();
    subscription?.remove();
    subscription = undefined;
    const previous = player;
    player = null;
    if (previous) {
      try { previous.pause(); } catch { /* El reproductor ya se cerró. */ }
      previous.remove();
    }
  }

  function finish(ok: boolean) {
    if (!current || paused) return;
    current = false;
    release();
    if (ok) onEnd();
    else onError();
  }

  function speak() {
    const id = ++speechId;
    onReady();
    try {
      Speech.speak(text, {
        language: 'es-ES',
        rate: Math.min(1.5, Math.max(0.5, rate * 0.9)),
        onDone: () => { if (speechId === id) finish(true); },
        onError: () => { if (speechId === id) finish(false); },
      });
    } catch { finish(false); }
  }

  function fallback() {
    release();
    if (!current || paused) return;
    onBackup();
    speak();
  }

  function start() {
    if (!player) return speak();
    // No confundir una descarga colgada con una pausa solicitada por el lector.
    clearTimer();
    timeout = setTimeout(fallback, 10_000);
    try { player.play(); } catch { fallback(); }
  }

  if (url) {
    try {
      const recording = createAudioPlayer({ uri: url });
      player = recording;
      subscription = recording.addListener('playbackStatusUpdate', status => {
        if (!current || paused || player !== recording) return;
        if (status.error) return fallback();
        if (status.didJustFinish) return finish(true);
        if (status.playing && timeout !== undefined) {
          clearTimer();
          onReady();
        }
      });
      start();
    } catch { fallback(); }
  } else speak();

  return {
    cancel() {
      if (!current) return;
      current = false;
      speechId++;
      if (!player) void Speech.stop().catch(() => {});
      release();
    },
    pause() {
      if (!current || paused) return;
      paused = true;
      clearTimer();
      if (player) {
        try { player.pause(); } catch { release(); }
      } else {
        // Android no permite pausar Speech. Al reanudar, repetir esta frase.
        speechId++;
        void Speech.stop().catch(() => {});
      }
    },
    resume() {
      if (!current || !paused) return;
      paused = false;
      start();
    },
  };
}
