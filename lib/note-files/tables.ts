// Fuente web lib/note-files/tables.ts. Regenerar con node scripts/sync_notes.cjs.
import { child, enabled, val } from "./read-package"
import { limited } from "./word"

function wordCell(span: number, merge: "" | "restart" | "continue", content: string, header = false) {
  const columns = span > 1 ? `<w:gridSpan w:val="${span}"/>` : ""
  const rows = merge ? `<w:vMerge w:val="${merge}"/>` : ""
  const shade = header ? '<w:shd w:val="clear" w:fill="F2E7D0"/>' : ""
  const tail = !content || content.endsWith("</w:tbl>") ? "<w:p/>" : ""
  return `<w:tc><w:tcPr>${columns}${rows}${shade}</w:tcPr>${content}${tail}</w:tc>`
}

export function wordTable(table: HTMLTableElement, render: (cell: HTMLTableCellElement) => string) {
  // Word representa rowspan con una celda de continuación por fila.
  const occupied = new Map<number, { span: number; lastRow: number }>()
  let columns = 1
  const rows = Array.from(table.rows).map((row, index) => {
    const cells = Array.from(row.cells)
    const header = cells.length && cells.every(c => c.tagName === "TH")
    let col = 0
    const result: string[] = []
    function continueRows() {
      while (occupied.has(col)) {
        const { span, lastRow } = occupied.get(col)!
        result.push(wordCell(span, "continue", ""))
        if (index >= lastRow) occupied.delete(col)
        col += span
      }
    }
    for (const cell of cells) {
      continueRows()
      const span = cell.colSpan
      if (col + span > 63) throw new Error("Las tablas de Word admiten hasta 63 columnas.")
      const rows = cell.rowSpan || table.rows.length - index
      if (rows > 1) occupied.set(col, { span, lastRow: index + rows - 1 })
      result.push(wordCell(span, rows > 1 ? "restart" : "", render(cell), cell.tagName === "TH"))
      col += span
    }
    continueRows()
    columns = Math.max(columns, col)
    return `<w:tr>${header ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${result.join("")}</w:tr>`
  }).join("")
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"].map(side =>
    `<w:${side} w:val="single" w:sz="6" w:color="CFC3AC"/>`).join("")
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${borders}</w:tblBorders></w:tblPr>
    <w:tblGrid>${`<w:gridCol w:w="${Math.floor(9360 / columns)}"/>`.repeat(columns)}</w:tblGrid>${rows}</w:tbl>`
}

interface Cell { tag: "td" | "th"; span: number; rows: number; html: string }

export function htmlTable(table: Element, blocks: (cell: Element) => string, warnings: Set<string>) {
  const rows: Cell[][] = []
  let active = new Map<number, Cell>()
  for (const row of Array.from(table.children)) {
    if (row.localName !== "tr") continue
    const tag = enabled(child(row, "trPr"), "tblHeader") ? "th" : "td"
    const cells: Cell[] = []
    const next = new Map<number, Cell>()
    let col = 0
    for (const node of Array.from(row.children)) {
      if (node.localName !== "tc") continue
      const props = child(node, "tcPr")
      const span = limited(Math.floor(Number(val(props, "gridSpan"))), 1, 63)
      if (col + span > 63) throw new Error("La tabla supera el límite de 63 columnas.")
      const merge = child(props, "vMerge")
      const previous = active.get(col)
      const html = blocks(node) || "<p></p>"
      if (merge && val(props, "vMerge") !== "restart" && previous?.span === span && html === "<p></p>") {
        previous.rows++
        next.set(col, previous)
      } else {
        if (merge && val(props, "vMerge") !== "restart") warnings.add("Se separaron algunas celdas para conservar su contenido.")
        const cell: Cell = { tag, span, rows: 1, html }
        cells.push(cell)
        if (merge) next.set(col, cell)
      }
      col += span
    }
    active = next
    if (col) rows.push(cells)
  }
  const html = rows.map(cells => "<tr>" + cells.map(cell => {
    const span = cell.span > 1 ? ` colspan="${cell.span}"` : ""
    const height = cell.rows > 1 ? ` rowspan="${cell.rows}"` : ""
    return `<${cell.tag}${span}${height}>${cell.html}</${cell.tag}>`
  }).join("") + "</tr>").join("")
  return html ? `<table class="biblia-note-table"><tbody>${html}</tbody></table>` : ""
}
