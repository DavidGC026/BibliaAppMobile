import * as FileSystem from 'expo-file-system/legacy';
import { MIME } from './note-files/word';
import { taskCss } from './editor/taskCss';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Genera un PDF de la nota (conserva el formato HTML del editor) y abre la
 * hoja de compartir del sistema. En web abre el dialogo de impresion.
 */
export async function exportNoteAsPdf(options: { title: string; contentHtml: string }): Promise<void> {
  const title = options.title.trim() || 'Nota';
  const date = new Date().toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https: http:">
<style>
  @page { margin: 48px; }
  body {
    font-family: Georgia, 'Times New Roman', serif;
    color: #1F2937;
    line-height: 1.65;
    font-size: 14px;
  }
  h1.__note-title {
    font-size: 24px;
    line-height: 1.3;
    margin: 0 0 4px;
    color: #111827;
  }
  p.__note-meta {
    margin: 0 0 24px;
    font-size: 11px;
    color: #6B7280;
    border-bottom: 1px solid #E5E7EB;
    padding-bottom: 12px;
  }
  img { max-width: 100%; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #BBB; padding: 6px; vertical-align: top; }
  th { text-align: left; background: #F4F3F1; }
  td p, th p, li p { margin: 0; }
  tr, img, blockquote, aside { break-inside: avoid; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid; }
  pre { white-space: pre-wrap; }
  body { overflow-wrap: anywhere; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  ${taskCss('#92700C')}
  blockquote {
    margin: 12px 0;
    padding: 8px 16px;
    border-left: 3px solid #92700C;
    color: #4B5563;
  }
  footer.__note-footer {
    margin-top: 32px;
    padding-top: 12px;
    border-top: 1px solid #E5E7EB;
    font-size: 10px;
    color: #9CA3AF;
  }
</style>
</head>
<body>
  <h1 class="__note-title">${escapeHtml(title)}</h1>
  <p class="__note-meta">${escapeHtml(date)}</p>
  ${options.contentHtml}
  <footer class="__note-footer">Exportado desde BibliaAPP</footer>
</body>
</html>`;

  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: title, UTI: 'com.adobe.pdf' });
  }
}

/** El nombre no admite subdirectorios ni caracteres reservados por Windows. */
export async function shareWordFile(title: string, base64: string) {
  if (!FileSystem.cacheDirectory || !(await Sharing.isAvailableAsync())) {
    throw new Error('Compartir archivos no está disponible en este dispositivo.');
  }
  const name = title.replace(/[^a-zA-Z0-9áéíóúüñÁÉÍÓÚÜÑ _-]+/g, ' ').trim().slice(0, 70) || 'Nota';
  const uri = FileSystem.cacheDirectory + name + '-' + Date.now() + '.docx';
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  await Sharing.shareAsync(uri, { mimeType: MIME, UTI: 'org.openxmlformats.wordprocessingml.document', dialogTitle: name });
}
