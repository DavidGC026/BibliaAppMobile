// Fuente web lib/note-files/word.ts. Regenerar con node scripts/sync_notes.cjs.
export const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
export const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
export const MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
export const MiB = 1024 * 1024
export const MAX_XML = 6 * MiB
export const MAX_HTML = 4 * MiB

export function escapeXml(value: string): string {
  return value.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "�")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

export function safeLink(value: string): string | null {
  if (value.length > 2048 || /[\s\\]/.test(value)) return null
  if (/^mailto:[\w.+-]+@[\w.-]+$/i.test(value)) return value
  if (!/^https?:\/\//i.test(value)) return null
  try {
    const url = new URL(value)
    return url.username || url.password ? null : url.href
  } catch {
    return null
  }
}

export function safeFont(value: string): string {
  const family = value.split(",")[0].trim().replace(/^['"]|['"]$/g, "")
  return /^[\p{L}\p{N} ._-]{1,64}$/u.test(family) ? family : ""
}

export function limited(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min
}

export const linkWarning = "Se conservó el texto de los vínculos sin una dirección web o de correo válida."
export const imageWarning = "Algunas imágenes eran externas, incompatibles, demasiado grandes o no estaban disponibles. Se usó su descripción."
