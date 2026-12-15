// Fuente web lib/note-files/read-package.ts. Regenerar con node scripts/sync_notes.cjs.
import { unzipSync, type Unzipped } from "fflate"
import { MAX_XML, MiB, MIME, R, W } from "./word"

// Los prefijos w: y r: no son obligatorios. Word admite también el espacio Strict.
const strictW = "http://purl.oclc.org/ooxml/wordprocessingml/main"
const strictR = "http://purl.oclc.org/ooxml/officeDocument/relationships"
export const child = (node: Element | undefined, name: string) =>
  node && Array.from(node.children).find(e => e.localName === name)
export const attr = (node: Element | undefined, name = "val") =>
  node?.getAttributeNS(W, name) ?? node?.getAttributeNS(strictW, name) ?? ""
export const val = (node: Element | undefined, name: string) => attr(child(node, name))
export const enabled = (node: Element | undefined, name: string) =>
  !!child(node, name) && !/^(0|none|off|false)$/i.test(val(node, name))
export const relationId = (node: Element, name = "id") =>
  node.getAttributeNS(R, name) ?? node.getAttributeNS(strictR, name) ?? ""

class InvalidDocument extends Error {}
const invalid = "No se pudo leer el documento. Usa un .docx válido, sin contraseña ni macros."
const tooLarge = "El documento supera los límites de tamaño o complejidad. Divide el archivo e inténtalo de nuevo."

function extract(bytes: Uint8Array, warnings: Set<string>) {
  let total = 0
  let count = 0
  const selected = new Set<string>()
  try {
    return unzipSync(bytes, {
      filter({ name, compression, size, originalSize }) {
        total += Math.max(size, originalSize)
        if (++count > 512 || total > 24 * MiB || name.length > 512) throw new InvalidDocument(tooLarge)
        if (/vbaProject\.bin$/i.test(name)) throw new InvalidDocument(invalid)
        if (/^word\/(?:header|footer|comments|footnotes|endnotes)\d*\.xml$/.test(name)) {
          warnings.add("Se importó el cuerpo del documento sin encabezados de página, pies, comentarios ni notas al pie.")
        }
        if (!/^(?:\[Content_Types\]\.xml|word\/(?:(?:document|numbering|styles)\.xml|_rels\/document\.xml\.rels|media\/[^/\\]+\.(?:png|jpe?g)))$/i.test(name)) return false
        if (selected.has(name) || (compression === 0 && originalSize !== size)) throw new InvalidDocument(invalid)
        if (/^word\/media\//i.test(name) && originalSize > MiB) return false
        if (originalSize > MAX_XML) throw new InvalidDocument(tooLarge)
        selected.add(name)
        return true
      },
    })
  } catch (error) {
    if (error instanceof InvalidDocument) throw error
    throw new InvalidDocument(invalid)
  }
}

function parse(files: Unzipped, path: string): Element | undefined {
  const bytes = files[path]
  if (!bytes) return undefined
  let xml: string
  try {
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8"
    xml = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    throw new InvalidDocument(invalid)
  }
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml)) throw new InvalidDocument(invalid)
  if ((xml.match(/</g)?.length || 0) > 180_000) throw new InvalidDocument(tooLarge)
  const doc = new DOMParser().parseFromString(xml, "application/xml")
  if (doc.getElementsByTagNameNS("*", "parsererror").length) throw new InvalidDocument(invalid)
  function check(node: Element, depth: number) {
    if (depth > 64) throw new InvalidDocument(tooLarge)
    for (const element of Array.from(node.children)) check(element, depth + 1)
  }
  check(doc.documentElement, 0)
  return doc.documentElement
}

export async function readPackage(file: File, warnings: Set<string>) {
  if (!/\.docx$/i.test(file.name)) throw new InvalidDocument("Selecciona un archivo de Word con extensión .docx.")
  if (file.size > 12 * MiB) throw new InvalidDocument("El archivo de Word no debe superar 12 MB.")
  const files = extract(new Uint8Array(await file.arrayBuffer()), warnings)
  const types = parse(files, "[Content_Types].xml")
  const main = types && Array.from(types.children).find(item => item.getAttribute("PartName") === "/word/document.xml")
  if (main?.getAttribute("ContentType") !== MIME + ".main+xml") throw new InvalidDocument(invalid)
  const root = parse(files, "word/document.xml")
  const body = child(root, "body")
  if (!root || root.localName !== "document" || ![W, strictW].includes(root.namespaceURI || "") || !body) {
    throw new InvalidDocument(invalid)
  }

  const links = new Map<string, string>()
  const images = new Map<string, Uint8Array>()
  const rels = parse(files, "word/_rels/document.xml.rels")
  for (const entry of Array.from(rels?.children || [])) {
    const id = entry.getAttribute("Id") || ""
    const type = entry.getAttribute("Type")
    const target = entry.getAttribute("Target") || ""
    if (!id) continue
    if (type?.endsWith("/hyperlink")) links.set(id, target)
    if (type?.endsWith("/image") && entry.getAttribute("TargetMode") !== "External" &&
        /^(?:\/word\/)?media\/[^/\\]+\.(?:png|jpe?g)$/i.test(target)) {
      const key = target.startsWith("/") ? target.slice(1) : "word/" + target
      if (files[key]) images.set(id, files[key])
    }
  }
  const styles = new Map<string, Element>()
  for (const style of Array.from(parse(files, "word/styles.xml")?.children || [])) {
    if (style.localName === "style") styles.set(attr(style, "styleId"), style)
  }
  return { body, links, images, styles, numbering: parse(files, "word/numbering.xml") }
}
