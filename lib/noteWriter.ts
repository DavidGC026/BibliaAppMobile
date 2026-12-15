import { noteHtmlToPlainText } from './notebookCovers';

export type Snapshot = { title: string; html: string };
type Write = (id: number | null, title: string, html: string) => Promise<number>;

export function noteHasContent(html: string) {
  return /<(?:img|table|hr|input)\b/i.test(html) || !!noteHtmlToPlainText(html);
}

export function displayNoteTitle({ title, html }: Snapshot) {
  if (title.trim()) return title.trim();
  const first = noteHtmlToPlainText(html.split(/<br\b|<\/(?:p|h[1-6]|li|div)>/i, 1)[0]);
  if (first) return Array.from(first).slice(0, 80).join('');
  if (/<img\b/i.test(html)) return 'Imagen';
  if (/<table\b/i.test(html)) return 'Tabla';
  return 'Sin título';
}

/**
 * La revisión guardada solo cambia al terminar la operación. Si se solicita
 * salir durante el primer alta, se espera el id y se actualiza la misma nota.
 */
export class NoteWriter {
  private pending: Promise<void> = Promise.resolve();
  constructor(public id: number | null, private saved: Snapshot, private write: Write) {}

  dirty(snapshot: Snapshot) {
    if (this.id === null) return !!snapshot.title.trim() || noteHasContent(snapshot.html);
    return snapshot.title.trim() !== this.saved.title.trim() || snapshot.html !== this.saved.html;
  }

  save(snapshot: Snapshot) {
    const task = this.pending.then(async () => {
      if (!this.dirty(snapshot)) return;
      this.id = await this.write(this.id, displayNoteTitle(snapshot), snapshot.html);
      this.saved = snapshot;
    });
    // El llamante recibe el error. La siguiente revisión puede reintentarlo.
    this.pending = task.catch(() => {});
    return task;
  }

  wait() {
    return this.pending;
  }
}
