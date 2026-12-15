import { useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Keyboard } from 'react-native';
import type { NoteSaveState } from '@/components/notes/NoteEditorHeader';
import { saveNoteFont } from '@/lib/fontManager';
import { NoteWriter, type Snapshot } from '@/lib/noteWriter';
import { repoCreateNotebookNote, repoUpdateNotebookNote } from '@/lib/repo';

type Options = {
  id: number | null;
  notebookId: number;
  activeFont: string;
  mounted: boolean;
  send: (action: Record<string, unknown>) => void;
};

type HtmlRequest = { key: number; resolve: (html: string) => void; timer: ReturnType<typeof setTimeout> };

export function useNotePersistence({ id, notebookId, activeFont, mounted, send }: Options) {
  const navigation = useNavigation();
  const writer = useRef<NoteWriter | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>({ title: '', html: '' });
  const latest = useRef(snapshot);
  const ready = useRef(false);
  const busy = useRef(0);
  const deleting = useRef(false);
  const leaving = useRef(false);
  const original = useRef('');
  const font = useRef(activeFont);
  const sequence = useRef(0);
  const requests = useRef(new Map<number, HtmlRequest>());
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [locked, setLocked] = useState(false);

  useEffect(() => { font.current = activeFont; }, [activeFont]);

  const change = useCallback((patch: Partial<Snapshot>) => {
    const next = { ...latest.current, ...patch };
    if (next.title === latest.current.title && next.html === latest.current.html) return;
    latest.current = next;
    setSnapshot(next);
  }, []);

  const initialize = useCallback((initial: Snapshot) => {
    original.current = initial.html;
    change(initial);
    writer.current = new NoteWriter(id, initial, async (existing, title, html) => {
      if (existing !== null) {
        await repoUpdateNotebookNote(existing, title, html);
        return existing;
      }
      if (!Number.isSafeInteger(notebookId) || !notebookId) throw new Error('Elige una libreta válida.');
      const created = await repoCreateNotebookNote(notebookId, title, html);
      if (font.current !== 'Default') void saveNoteFont(created.id, font.current);
      return created.id;
    });
  }, [change, id, notebookId]);

  const handleMessage = (data: { type: string; html?: string; key?: number; original?: boolean }) => {
    if (data.type === 'editorReady') {
      ready.current = true;
      return;
    }
    if (typeof data.html !== 'string') return;
    // Si solo se corrigió el título conservar íntegro el HTML original.
    const html = data.original ? original.current : data.html;
    if (data.type === 'onChange') change({ html });
    if (data.type !== 'getHtmlResponse' || data.key === undefined) return;
    const request = requests.current.get(data.key);
    if (!request) return;
    requests.current.delete(request.key);
    clearTimeout(request.timer);
    change({ html });
    request.resolve(html);
  };

  // Cada petición recibe únicamente su respuesta. Un WebView lento jamás
  // autoriza el cierre con HTML anterior ni dispara un guardado al responder tarde.
  const read = useCallback(async (): Promise<Snapshot> => {
    if (!ready.current) return latest.current;
    const html = await new Promise<string>((resolve, reject) => {
      const key = ++sequence.current;
      const timer = setTimeout(() => {
        requests.current.delete(key);
        reject(new Error('El editor tardó en responder. Vuelve a intentarlo.'));
      }, 6000);
      requests.current.set(key, { key, resolve, timer });
      send({ type: 'getHtml', key });
    });
    return { title: latest.current.title, html };
  }, [send]);

  const save = useCallback(async (silent = false) => {
    const current = writer.current;
    if (!current || deleting.current) return false;
    ++busy.current;
    setSaving(true);
    try {
      const value = await read();
      if (deleting.current) return false;
      await current.save(value);
      setFailed(false);
      setSaved(current.id !== null);
      return true;
    } catch (error) {
      setFailed(true);
      if (!silent) Alert.alert('No se pudo guardar', error instanceof Error ? error.message : 'Inténtalo de nuevo.');
      return false;
    } finally {
      if (!--busy.current) setSaving(false);
    }
  }, [read]);

  usePreventRemove(mounted, ({ data }) => {
    if (deleting.current) {
      if (!leaving.current) navigation.dispatch(data.action);
      return;
    }
    if (leaving.current) return;
    leaving.current = true;
    setLocked(true);
    Keyboard.dismiss();
    void save().then(ok => {
      if (ok) navigation.dispatch(data.action);
      else {
        leaving.current = false;
        setLocked(false);
      }
    });
  });

  const dirty = writer.current?.dirty(snapshot) ?? false;
  useEffect(() => {
    if (!mounted || !dirty || locked || saving) return;
    const timer = setTimeout(() => void save(true), 3000);
    return () => clearTimeout(timer);
  }, [mounted, dirty, snapshot, locked, saving, save]);

  // Un informe largo puede escribirse varios minutos sin pausas de tres segundos.
  useEffect(() => {
    if (!mounted || !dirty || locked || saving) return;
    const timer = setTimeout(() => void save(true), 12000);
    return () => clearTimeout(timer);
  }, [mounted, dirty, locked, saving, save]);

  useEffect(() => {
    if (!mounted) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active' && !leaving.current && !deleting.current) void save(true);
    });
    return () => subscription.remove();
  }, [mounted, save]);

  useEffect(() => {
    const pending = requests.current;
    return () => {
      for (const request of pending.values()) clearTimeout(request.timer);
      pending.clear();
    };
  }, []);

  const remove = async (onRemove: (id: number) => Promise<void>) => {
    if (deleting.current || leaving.current) return;
    deleting.current = true;
    leaving.current = true;
    setLocked(true);
    try {
      const current = writer.current;
      await current?.wait();
      if (current?.id != null) await onRemove(current.id);
      leaving.current = false;
      navigation.goBack();
    } catch (error) {
      deleting.current = false;
      leaving.current = false;
      setLocked(false);
      Alert.alert('Error', error instanceof Error ? error.message : 'No se pudo eliminar');
    }
  };

  const saveState: NoteSaveState = saving ? 'saving' : failed ? 'error' : dirty ? 'dirty' : saved ? 'saved' : 'idle';
  return { initialize, handleMessage, read, save, remove, snapshot, change, locked, saveState, realId: writer.current?.id ?? id };
}
