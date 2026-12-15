// Fuente web lib/note-files/export-docx.ts. Regenerar con node scripts/sync_notes.cjs.
import { wordTable } from "./tables"
import { noteImages } from "./images"
import { DocxPackage } from "./package"
import { escapeXml, limited, linkWarning, safeFont, safeLink } from "./word"

interface Format {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  color?: string
  background?: string
  font?: string
  size?: number
}

function color(value: string) {
  if (/^#[a-f\d]{6}$/i.test(value)) return value.slice(1)
  const rgb = value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/)
  return rgb?.slice(1).map(n => limited(Number(n), 0, 255).toString(16).padStart(2, "0")).join("")
}

function format(element: HTMLElement, base: Format): Format {
  const { style, tagName, classList } = element
  const f = { ...base }
  if (["B", "STRONG", "TH"].includes(tagName) || classList.contains("biblia-dict-lemma") ||
    style.fontWeight === "bold" || Number(style.fontWeight) >= 600) f.bold = true
  if (["I", "EM"].includes(tagName) || style.fontStyle === "italic") f.italic = true
  if (tagName === "U" || style.textDecoration.includes("underline")) f.underline = true
  if (["S", "DEL", "STRIKE"].includes(tagName) || style.textDecoration.includes("line-through")) f.strike = true
  if (tagName === "MARK") f.background = "FFF09C"
  if (tagName === "CODE") f.font = "Consolas"
  if (style.color) f.color = color(style.color)
  if (style.backgroundColor) f.background = color(style.backgroundColor)
  if (style.fontFamily) f.font = safeFont(style.fontFamily)
  if (style.fontSize.match(/^\d+(\.\d+)?(px|pt)$/)) {
    f.size = limited(Math.round(parseFloat(style.fontSize) * (style.fontSize.endsWith("pt") ? 2 : 1.5)), 8, 288)
  }
  return f
}

function textRun(text: string, f: Format = {}): string {
  const properties = [
    f.font && `<w:rFonts w:ascii="${f.font}" w:hAnsi="${f.font}"/>`,
    f.bold && "<w:b/>", f.italic && "<w:i/>", f.strike && "<w:strike/>",
    f.color && `<w:color w:val="${f.color}"/>`,
    f.size && `<w:sz w:val="${f.size}"/>`,
    f.underline && '<w:u w:val="single"/>',
    f.background && `<w:shd w:val="clear" w:fill="${f.background}"/>`,
  ].filter(Boolean).join("")
  const content = escapeXml(text).split(/(\r\n?|\n|\t)/).filter(Boolean).map(value => {
    if (value === "\t") return "<w:tab/>"
    if (/^[\n\r]/.test(value)) return "<w:br/>"
    return `<w:t xml:space="preserve">${value}</w:t>`
  }).join("")
  return `<w:r>${properties ? "<w:rPr>" + properties + "</w:rPr>" : ""}${content}</w:r>`
}

function paragraph(content: string, style = "", properties = "") {
  const named = style ? `<w:pStyle w:val="${style}"/>` : ""
  return `<w:p><w:pPr>${named}${properties}</w:pPr>${content}</w:p>`
}

function paragraphFormat(element: HTMLElement) {
  const align = element.style.textAlign
  const line = element.style.lineHeight || element.querySelector<HTMLElement>('span[style*="line-height"]')?.style.lineHeight
  const spacing = line && Number(line) > 0
    ? `<w:spacing w:line="${Math.round(limited(Number(line), 0.5, 5) * 240)}" w:lineRule="auto"/>` : ""
  return spacing + (/^(left|center|right|justify)$/.test(align)
    ? `<w:jc w:val="${align === "justify" ? "both" : align}"/>` : "")
}

const breakRun = "<w:r><w:br/></w:r>"
const blockTags = /^(H[1-6]|P|BLOCKQUOTE|ASIDE|PRE|HR|DIV|TABLE|OL|UL|IMG)$/

export async function exportDocx(title: string, html: string): Promise<{ blob: Blob; warnings: string[] }> {
  if (html.length + title.length > 16 * 1024 * 1024) throw new Error("La nota es demasiado grande para exportarla.")
  const warnings = new Set<string>()
  // El contenido de template es inerte, incluidas las imágenes con URL remotas.
  const template = document.createElement("template")
  template.innerHTML = html
  const root = template.content
  root.querySelectorAll("script,style,iframe,object,embed,svg,form,button,input,.biblia-block-handle,li[data-type=taskItem] > label").forEach(node => node.remove())
  if (root.querySelector(".is-background")) warnings.add("Las imágenes de fondo se colocaron entre los párrafos.")
  const file = new DocxPackage(await noteImages(root, warnings))

  function inline(nodes: Node[], base: Format = {}): string {
    return nodes.map((item, i) => {
      if (item.nodeType === 3) return textRun(item.textContent || "", base)
      if (item.nodeType !== 1) return ""
      const element = item as HTMLElement
      if (element.tagName === "BR") return breakRun
      if (element.tagName === "IMG") return file.drawing(element)
      const f = format(element, base)
      const children = Array.from(element.childNodes)
      if (element.tagName === "A") {
        const href = safeLink(element.getAttribute("href") || "")
        if (href) {
          const rel = file.relate("hyperlink", href)
          return `<w:hyperlink r:id="${rel}">${inline(children, { ...f, color: f.color || "215E95", underline: true })}</w:hyperlink>`
        }
        warnings.add(linkWarning)
      }
      let separator = i > 0 && blockTags.test(element.tagName) ? breakRun : ""
      if (i > 0 && element.parentElement?.classList.contains("biblia-dict-head")) separator = textRun("  ")
      return separator + inline(children, f)
    }).join("")
  }

  function list(element: HTMLElement, depth: number): string {
    const tasks = element.dataset.type === "taskList"
    const level = Math.min(8, depth)
    if (depth > 8) warnings.add("Word admite hasta nueve niveles de lista. Se redujo la sangría.")
    const props = tasks
      ? `<w:ind w:left="${(level + 1) * 420}" w:hanging="320"/>`
      : file.list(element.tagName === "OL", level, Number.parseInt(element.getAttribute("start") ?? "1", 10))
    return Array.from(element.children).map(li => {
      const body = tasks ? li.querySelector(":scope > div") || li : li
      const content = Array.from(body.childNodes).filter(node => !["OL", "UL"].includes(node.nodeName))
      const marker = tasks ? file.checkbox(li.getAttribute("data-checked") === "true") + textRun(" ") : ""
      return paragraph(marker + inline(content), tasks ? "BibliaTask" : "", props)
        + Array.from(body.children).filter(el => ["UL", "OL"].includes(el.tagName)).map(el => list(el as HTMLElement, depth + 1)).join("")
    }).join("")
  }

  function block(element: HTMLElement, base: Format): string {
    const tag = element.tagName
    if (tag === "TABLE") return wordTable(element as HTMLTableElement, cell => blocks(cell, format(cell, {})))
    if (tag === "OL" || tag === "UL") return list(element, 0)
    if (tag === "HR") return paragraph("", "BibliaRule")
    if (tag === "DIV" && !element.classList.contains("note-image-block")) return blocks(element, format(element, base))
    const nodes = tag === "IMG" ? [element] : Array.from(element.childNodes)
    const style = /^H[1-6]$/.test(tag) ? "Heading" + tag.slice(-1)
      : element.classList.contains("biblia-verse-quote") ? "BibliaVerse"
      : element.classList.contains("biblia-dict-entry") ? "BibliaStrong"
      : tag === "BLOCKQUOTE" ? "Quote" : tag === "PRE" ? "BibliaCode" : ""
    let runs = inline(nodes, format(element, base))
    const code = element.getAttribute("data-strong") || ""
    if (style === "BibliaStrong" && /^[GH]\d{1,6}$/i.test(code) && !element.textContent?.includes(code)) runs = textRun(code + "  ") + runs
    return paragraph(runs, style, paragraphFormat(element))
  }

  function blocks(parent: Element | DocumentFragment, base: Format = {}) {
    const output: string[] = []
    let group: Node[] = []
    const flush = () => {
      if (group.some(node => node.nodeType === 1 || node.textContent?.trim())) output.push(paragraph(inline(group, base)))
      group = []
    }
    for (const node of Array.from(parent.childNodes)) {
      if (!blockTags.test(node.nodeName)) group.push(node)
      else {
        flush()
        output.push(block(node as HTMLElement, base))
      }
    }
    flush()
    return output.join("")
  }

  const sameTitle = root.firstElementChild?.tagName === "H1" && root.firstElementChild.textContent?.trim() === title.trim()
  const header = title.trim() && !sameTitle ? paragraph(textRun(title.trim()), "Title") : ""
  return { blob: file.blob(header + blocks(root)), warnings: [...warnings] }
}
