// Fuente web lib/note-files/lists.ts. Regenerar con node scripts/sync_notes.cjs.
import { attr, child, val } from "./read-package"
import { limited } from "./word"

type List = { kind: "ol" | "ul" | "task"; level: number; id: string; start?: number; done?: boolean }
type Level = { bullet: boolean; start: number }

/** Word guarda cada párrafo numerado por separado. Reconstruir listas Tiptap y sus niveles. */
export function readLists(numbering: Element | undefined) {
  const levels = new Map<string, Level>()
  const instances = new Map<string, string>()
  const starts = new Map<string, number>()
  for (const node of Array.from(numbering?.children || [])) {
    if (node.localName === "abstractNum") {
      const abstract = attr(node, "abstractNumId")
      for (const level of Array.from(node.children)) {
        if (level.localName !== "lvl") continue
        levels.set(abstract + "/" + attr(level, "ilvl"), {
          bullet: val(level, "numFmt") === "bullet", start: Number(val(level, "start") || 1),
        })
      }
    }
    if (node.localName === "num") {
      const id = attr(node, "numId")
      instances.set(id, val(node, "abstractNumId"))
      for (const override of Array.from(node.children)) {
        if (override.localName === "lvlOverride" && val(override, "startOverride")) {
          starts.set(id + "/" + attr(override, "ilvl"), Number(val(override, "startOverride")))
        }
      }
    }
  }
  return function descriptor(pPr: Element | undefined, style: Element | undefined, name: string): List | undefined {
    const num = child(pPr, "numPr") || child(child(style, "pPr"), "numPr")
    const id = val(num, "numId")
    if (id === "0" || (!id && !/^list(bullet|number)/.test(name))) return undefined
    const level = limited(Math.floor(Number(val(num, "ilvl"))), 0, 8)
    const entry = levels.get(instances.get(id) + "/" + level)
    const start = starts.get(id + "/" + level) ?? entry?.start ?? 1
    const bullet = entry?.bullet ?? name.startsWith("listbullet")
    return { kind: bullet ? "ul" : "ol", id, level, start: limited(Math.floor(start), 0, 999999) }
  }
}

export function listBuilder(output: string[]) {
  const stack: List[] = []
  const endItem = (item: List) => item.kind === "task" ? "</div></li>" : "</li>"
  function close(depth = 0) {
    while (stack.length > depth) {
      const item = stack.pop()!
      output.push(endItem(item), item.kind === "ol" ? "</ol>" : "</ul>")
    }
  }
  function add(item: List, html: string) {
    while (stack.length && stack[stack.length - 1].level > item.level) close(stack.length - 1)
    const current = stack[stack.length - 1]
    if (current?.level === item.level && current.kind === item.kind && current.id === item.id) {
      output.push(endItem(current))
    } else {
      if (current?.level === item.level) close(stack.length - 1)
      output.push(item.kind === "task" ? '<ul data-type="taskList">' : item.kind === "ul" ? "<ul>"
        : item.start === 1 ? "<ol>" : `<ol start="${item.start}">`)
      stack.push(item)
    }
    output.push(item.kind === "task" ? `<li data-type="taskItem" data-checked="${!!item.done}"><div>` : "<li>", html)
  }
  return { close, add }
}
