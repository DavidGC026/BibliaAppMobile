/** Mismo estado de las tareas al escribir, leer e imprimir. */
export function taskCss(accent: string) {
  return `
    ul[data-type="taskList"] { list-style: none; padding: 0; margin: 6px 0; }
    li[data-type="taskItem"] { display: flex; gap: 4px; align-items: flex-start; margin: 0; }
    li[data-type="taskItem"] > label { flex: none; display: flex; padding: 7px; margin-left: -6px; user-select: none; }
    li[data-type="taskItem"] input { width: 19px; height: 19px; accent-color: ${accent}; }
    li[data-type="taskItem"] > div { flex: 1; min-width: 0; padding: 4px 0; }
    li[data-type="taskItem"][data-checked="true"] > div > p { text-decoration: line-through; opacity: .68; }
    span[style*="background-color"]:not([style^="color:"]):not([style*="; color:"]) { color: #221f19; }
    p:has(> span[style*="line-height"]) { line-height: normal; }
  `
}
