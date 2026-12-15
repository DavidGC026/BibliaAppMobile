// Fuente web lib/note-workspace.ts. Regenerar con node scripts/sync_notes.cjs.
/** HTML compartido por los editores. Las plantillas solo contienen texto propio. */
function tasks(...items: string[]) {
  return '<ul data-type="taskList">' + items.map(text =>
    '<li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>' +
    text + '</p></div></li>').join("") + "</ul>"
}

export const noteTemplates = [
  {
    id: "tasks", title: "Lista de tareas", description: "Pendientes y prioridades",
    html: "<h2>Hoy</h2>" + tasks("", "") + "<h2>Esta semana</h2>" + tasks("") + "<p></p>",
  },
  {
    id: "meeting", title: "Reunión", description: "Agenda, acuerdos y responsables",
    html: "<p><strong>Fecha</strong> · </p><p><strong>Participantes</strong> · </p>" +
      "<h2>Objetivo</h2><p></p><h2>Temas</h2><ul><li><p></p></li></ul>" +
      "<h2>Acuerdos</h2><table><tbody><tr><th><p>Acuerdo</p></th><th><p>Responsable</p></th><th><p>Fecha</p></th></tr>" +
      "<tr><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table><h2>Seguimiento</h2>" + tasks("") + "<p></p>",
  },
  {
    id: "class", title: "Apuntes de clase", description: "Conceptos, preguntas y repaso",
    html: "<h2>Tema</h2><p></p><h2>Ideas principales</h2><ul><li><p></p></li></ul>" +
      "<h2>Ejemplos</h2><p></p><h2>Preguntas</h2><p></p><h2>Para repasar</h2>" + tasks("") + "<p></p>",
  },
  {
    id: "study", title: "Estudio bíblico", description: "Pasaje, contexto y aplicación",
    html: "<h2>Pasaje</h2><p></p><h2>Contexto</h2><p></p><h2>¿Qué observo?</h2><p></p>" +
      "<h2>Interpretación</h2><p></p><h2>¿Cómo lo aplico?</h2>" + tasks("") + "<h2>Oración</h2><p></p>",
  },
  {
    id: "journal", title: "Diario personal", description: "Gratitud y reflexión",
    html: "<h2>Lo que quiero recordar</h2><p></p><h2>Hoy agradezco</h2><ul><li><p></p></li></ul>" +
      "<h2>Lo que aprendí</h2><p></p><h2>Mañana</h2>" + tasks("") + "<p></p>",
  },
]

export function normalizeSearch(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim()
}

export function countTasks(html: string): { done: number; total: number } {
  let total = 0
  let done = 0
  for (const [tag] of html.matchAll(/<li\b[^>]*>/gi)) {
    if (!/\bdata-type\s*=\s*["']taskItem["']/i.test(tag)) continue
    total++
    if (/\bdata-checked\s*=\s*["']true["']/i.test(tag)) done++
  }
  return { done, total }
}
