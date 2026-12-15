// Fuente web lib/note-files/import-docx.ts. Regenerar con node scripts/sync_notes.cjs.
import { htmlTable } from "./tables"
import { dataUrl, raster } from "./images"
import { listBuilder, readLists } from "./lists"
import { attr, child, enabled, readPackage, relationId, val } from "./read-package"
import { escapeXml, imageWarning, limited, linkWarning, MAX_HTML, MiB, safeFont, safeLink } from "./word"

const highlights = new Map(Object.entries({
  black: "000000", blue: "0000FF", cyan: "00FFFF", green: "00FF00", magenta: "FF00FF",
  red: "FF0000", yellow: "FFFF00", white: "FFFFFF", darkBlue: "000080", darkCyan: "008080",
  darkGreen: "008000", darkMagenta: "800080", darkRed: "800000", darkYellow: "808000",
  darkGray: "808080", lightGray: "C0C0C0",
}))

function styled(content: string, props: Element | undefined, lineHeight: number) {
  if (!content || content === "<br>") return content
  const css: string[] = []
  const characterStyle = val(props, "rStyle").toLowerCase()
  const font = safeFont(attr(child(props, "rFonts"), "ascii") || attr(child(props, "rFonts"), "hAnsi"))
  const size = Number(val(props, "sz"))
  const color = val(props, "color")
  const bg = highlights.get(val(props, "highlight")) || attr(child(props, "shd"), "fill")
  if (font) css.push(`font-family: ${font}`)
  if (size > 0) css.push(`font-size: ${Math.round(limited(size, 8, 288) / 1.5 * 100) / 100}px`)
  if (/^[\da-f]{6}$/i.test(color)) css.push(`color: #${color}`)
  if (bg && /^[\da-f]{6}$/i.test(bg)) css.push(`background-color: #${bg}`)
  if (lineHeight) css.push(`line-height: ${lineHeight}`)
  let html = css.length ? `<span style="${css.join("; ")}">${content}</span>` : content
  if (enabled(props, "strike") || enabled(props, "dstrike")) html = `<s>${html}</s>`
  if (enabled(props, "u")) html = `<u>${html}</u>`
  if (enabled(props, "i") || enabled(props, "iCs") || characterStyle === "emphasis") html = `<em>${html}</em>`
  if (enabled(props, "b") || enabled(props, "bCs") || characterStyle === "strong") html = `<strong>${html}</strong>`
  return html
}

const simplified = "Se simplificaron campos, cambios controlados u objetos que el editor no admite."
const first = (element: Element, tag: string) => element.getElementsByTagNameNS("*", tag).item(0)

export async function importDocx(file: File): Promise<{ html: string; warnings: string[] }> {
  const warnings = new Set<string>()
  const { body, links, images, styles, numbering } = await readPackage(file, warnings)
  const listInfo = readLists(numbering)
  let imageBudget = MiB
  let imageCount = 0
  let htmlBudget = MAX_HTML
  function charge(text: string) {
    htmlBudget -= text.length
    if (htmlBudget < 0) throw new Error("El documento es demasiado extenso para una sola nota. Divídelo antes de importar.")
  }

  function picture(drawing: Element) {
    const blip = first(drawing, "blip")
    const bytes = blip && images.get(relationId(blip, "embed"))
    const alt = escapeXml(first(drawing, "docPr")?.getAttribute("descr") || "Imagen")
    const image = bytes && imageCount < 32 && bytes.length <= imageBudget && raster(bytes)
    if (!image) {
      warnings.add(imageWarning)
      return `<p>[${alt}]</p>`
    }
    imageCount++
    imageBudget -= image.bytes.length
    const cx = Number(first(drawing, "extent")?.getAttribute("cx"))
    const width = cx ? limited(Math.round(cx / 59436), 1, 100) : 60
    return `<div class="note-image-block" style="width: ${width}%; text-align: center"><img src="${dataUrl(image)}" alt="${alt}"></div>`
  }

  function paragraph(element: Element, lists: ReturnType<typeof listBuilder>, output: string[]) {
    const props = child(element, "pPr")
    const id = val(props, "pStyle")
    const style = styles.get(id)
    const name = (val(style, "name") || id).toLowerCase().replace(/\s/g, "")
    const align = val(props, "jc")
    const alignment = align === "both" ? "justify" : /^(left|center|right)$/.test(align) ? align : ""
    const alignmentStyle = alignment ? ` style="text-align: ${alignment}"` : ""
    const spacing = child(props, "spacing")
    const line = Number(attr(spacing, "line"))
    const lineHeight = line && ["", "auto"].includes(attr(spacing, "lineRule"))
      ? limited(Math.round(line / 2.4) / 100, 0.5, 5) : 0
    const images: string[] = []
    let checkbox: string | undefined
    const runs: string[] = []

    function visit(parent: Element, href = "") {
      for (const node of Array.from(parent.children)) {
        switch (node.localName) {
          case "hyperlink": {
            const link = safeLink(links.get(relationId(node)) || "")
            if (!link) warnings.add(linkWarning)
            visit(node, link || "")
            break
          }
          case "ins": case "moveTo": case "fldSimple":
            warnings.add(simplified)
            visit(node, href)
            break
          case "sdt": {
            const content = child(node, "sdtContent")
            if (content) visit(content, href)
            break
          }
          case "smartTag":
            visit(node, href)
            break
          case "r": {
            const rPr = child(node, "rPr")
            if (enabled(rPr, "vanish")) {
              warnings.add(simplified)
              break
            }
            let text = ""
            for (const item of Array.from(node.children)) {
              switch (item.localName) {
                case "t": {
                  let value = item.textContent || ""
                  if (checkbox && !runs.length && !text) value = value.trimStart()
                  if (!runs.length && !text && !checkbox) {
                    const glyph = value.match(/^([☐☑☒])\s*/)?.[0]
                    if (glyph) {
                      checkbox = glyph[0]
                      value = value.slice(glyph.length)
                    }
                  }
                  text += escapeXml(value)
                  break
                }
                case "tab": text += "\t"; break
                case "cr": case "br": text += "<br>"; break
                case "noBreakHyphen": text += "‑"; break
                case "softHyphen": text += "\u00ad"; break
                case "drawing": images.push(picture(item)); break
                case "rPr": case "lastRenderedPageBreak": break
                default: warnings.add(simplified)
              }
            }
            if (text) {
              const content = styled(text, rPr, lineHeight)
              const html = href ? `<a href="${escapeXml(href)}">${content}</a>` : content
              charge(html)
              runs.push(html)
            }
            break
          }
          case "pPr": case "proofErr": case "bookmarkStart": case "bookmarkEnd": break
          default: warnings.add(simplified)
        }
      }
    }
    visit(element)
    const text = runs.join("")
    const p = `<p${alignmentStyle}>${text}</p>`
    const list = listInfo(props, style, name)
    if (checkbox) {
      const indent = Number(attr(child(props, "ind"), "left"))
      lists.add({ kind: "task", id: "tasks", done: checkbox !== "☐", level: limited(Math.round(indent / 420) - 1, 0, 8) }, p)
    } else if (list) {
      lists.add(list, p)
    } else {
      lists.close()
      const heading = name.match(/^(?:heading|título|titulo|überschrift)([1-6])$/)?.[1]
        || (["title", "título", "titulo"].includes(name) ? "1" : "")
      if (heading) output.push(`<h${heading}${alignmentStyle}>${text}</h${heading}>`)
      else if (id === "BibliaVerse") output.push(`<blockquote class="biblia-verse-quote">${text}</blockquote>`)
      else if (id === "BibliaStrong") {
        const code = text.replace(/<[^>]+>/g, " ").match(/\b[GH]\d{1,6}\b/i)?.[0]
        output.push(`<aside class="biblia-dict-entry"${code ? ' data-strong="' + code + '"' : ""}>${text}</aside>`)
      } else if (id === "BibliaRule" && !text) output.push("<hr>")
      else if (id === "BibliaCode") output.push(`<pre><code>${text.replace(/<br>/g, "\n").replace(/<[^>]+>/g, "")}</code></pre>`)
      else if (["quote", "intensequote", "cita"].includes(name)) output.push(`<blockquote>${p}</blockquote>`)
      else if (text || !images.length) output.push(p)
    }
    if (images.length) {
      if (text || checkbox || list) warnings.add("Las imágenes integradas en el texto se colocaron al final del párrafo.")
      for (const image of images) {
        charge(image)
        output.push(image)
      }
    }
  }

  function blocks(parent: Element): string {
    const output: string[] = []
    const lists = listBuilder(output)
    for (const node of Array.from(parent.children)) {
      if (node.localName === "p") paragraph(node, lists, output)
      else if (node.localName === "tbl") {
        lists.close()
        output.push(htmlTable(node, blocks, warnings))
      } else if (node.localName === "sdt") {
        const body = child(node, "sdtContent")
        lists.close()
        if (body) output.push(blocks(body))
      } else if (!["sectPr", "tcPr", "bookmarkStart", "bookmarkEnd"].includes(node.localName)) warnings.add(simplified)
    }
    lists.close()
    return output.join("")
  }
  const html = blocks(body)
  if (new TextEncoder().encode(html).length > MAX_HTML) throw new Error("La nota supera 4 MB de contenido. Divide el archivo antes de importar.")
  if (!html.replace(/<[^>]+>/g, "").trim() && !/<img |<table |data-type="taskList"/.test(html)) throw new Error("El documento no contiene texto, tablas ni imágenes compatibles.")
  return { html, warnings: [...warnings] }
}
