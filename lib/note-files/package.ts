// Fuente web lib/note-files/package.ts. Regenerar con node scripts/sync_notes.cjs.
import { strToU8, zipSync } from "fflate"
import type { noteImages } from "./images"
import { escapeXml, limited, MAX_XML, MIME, R, W } from "./word"

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006"
const PIC = DRAWING + "/picture"
const REL = "http://schemas.openxmlformats.org/package/2006/relationships"
const types = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>
  <Override PartName="/word/document.xml" ContentType="${MIME}.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>`

function styles() {
  const paragraph = (id: string, name: string, run = "", p = "") => `
    <w:style w:type="paragraph" w:styleId="${id}">
      <w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
      <w:pPr>${p}</w:pPr><w:rPr>${run}</w:rPr>
    </w:style>`
  const quote = '<w:pBdr><w:left w:val="single" w:sz="16" w:space="10" w:color="AF883F"/></w:pBdr><w:ind w:left="360"/>'
  return `<w:styles xmlns:w="${W}">
    <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
      <w:name w:val="Normal"/><w:qFormat/>
      <w:pPr><w:spacing w:after="140" w:line="302" w:lineRule="auto"/></w:pPr>
      <w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="24"/><w:lang w:val="es-MX"/></w:rPr>
    </w:style>
    ${paragraph("Title", "Title", '<w:b/><w:color w:val="722431"/><w:sz w:val="52"/>', '<w:keepNext/><w:spacing w:after="320"/>')}
    ${[40, 34, 30, 28, 26, 24].map((size, i) => paragraph("Heading" + (i + 1), "heading " + (i + 1),
      `<w:b/><w:color w:val="46212B"/><w:sz w:val="${size}"/>`,
      `<w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${i}"/>`)).join("")}
    ${paragraph("Quote", "Quote", "<w:i/>", quote)}
    ${paragraph("BibliaVerse", "Versículo", '<w:color w:val="574019"/>', quote)}
    ${paragraph("BibliaStrong", "Diccionario Strong", "", quote)}
    ${paragraph("BibliaTask", "Tarea")}
    ${paragraph("BibliaRule", "Separador", "", '<w:pBdr><w:bottom w:val="single" w:sz="6" w:color="AF883F"/></w:pBdr>')}
    ${paragraph("BibliaCode", "Código", '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="21"/>')}
  </w:styles>`
}

function numbering(instances: string[]) {
  const abstract = (ordered: boolean) => `
    <w:abstractNum w:abstractNumId="${Number(ordered)}"><w:multiLevelType w:val="multilevel"/>
      ${Array.from({ length: 9 }, (_, level) => `
        <w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? "decimal" : "bullet"}"/>
          <w:lvlText w:val="${ordered ? "%" + (level + 1) + "." : "•"}"/><w:lvlJc w:val="left"/>
          <w:pPr><w:ind w:left="${(level + 1) * 420}" w:hanging="320"/></w:pPr>
        </w:lvl>`).join("")}
    </w:abstractNum>`
  return `<w:numbering xmlns:w="${W}">${abstract(false)}${abstract(true)}${instances.join("")}</w:numbering>`
}

/** Partes y relaciones del paquete OPC que Word abre como contenido editable. */
export class DocxPackage {
  private files: Record<string, Uint8Array> = {}
  private relationships: string[] = []
  private lists: string[] = []
  private imageCount = 0
  private taskCount = 0
  private images: Awaited<ReturnType<typeof noteImages>>

  constructor(images: Awaited<ReturnType<typeof noteImages>>) {
    this.images = images
    this.relate("styles", "styles.xml")
    this.relate("numbering", "numbering.xml")
  }

  relate(type: string, target: string) {
    const id = `rId${this.relationships.length + 1}`
    this.relationships.push(`<Relationship Id="${id}" Type="${R}/${type}" Target="${escapeXml(target)}"${type === "hyperlink" ? ' TargetMode="External"' : ""}/>`)
    return id
  }

  list(ordered: boolean, level: number, start: number) {
    const id = this.lists.length + 1
    this.lists.push(`<w:num w:numId="${id}"><w:abstractNumId w:val="${Number(ordered)}"/>
      <w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${limited(start, 0, 999999)}"/></w:lvlOverride></w:num>`)
    return `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`
  }

  checkbox(done: boolean) {
    // Controles de contenido de Word 2010+. El glifo también se ve en lectores sin esa extensión.
    return `<w:sdt><w:sdtPr><w:id w:val="${++this.taskCount}"/>
      <w14:checkbox><w14:checked w14:val="${Number(done)}"/>
        <w14:checkedState w14:val="2611" w14:font="Segoe UI Symbol"/>
        <w14:uncheckedState w14:val="2610" w14:font="Segoe UI Symbol"/>
      </w14:checkbox></w:sdtPr>
      <w:sdtContent><w:r><w:rPr><w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol"/></w:rPr>
      <w:t>${done ? "☑" : "☐"}</w:t></w:r></w:sdtContent></w:sdt>`
  }

  drawing(element: Element): string {
    const image = this.images.get(element)
    const alt = escapeXml(element.getAttribute("alt") || "Imagen")
    if (!image) return `<w:r><w:t>[${alt}]</w:t></w:r>`
    const id = ++this.imageCount
    const path = `media/image${id}.${image.type}`
    const rel = this.relate("image", path)
    this.files["word/" + path] = image.bytes
    const width = element.closest<HTMLElement>(".note-image-block")?.style.width || ""
    const max = width.endsWith("%") ? 624 * limited(parseFloat(width), 1, 100) / 100 : Math.min(image.width, 624)
    // Documento carta con 1" de margen. 9 525 EMU por píxel CSS.
    const scale = Math.min(max / image.width, 800 / image.height) * 9525
    const size = `cx="${Math.round(image.width * scale)}" cy="${Math.round(image.height * scale)}"`
    return `<w:r><w:drawing><wp:inline>
      <wp:extent ${size}/><wp:docPr id="${id}" name="Imagen ${id}" descr="${alt}"/>
      <a:graphic><a:graphicData uri="${PIC}"><pic:pic>
        <pic:nvPicPr><pic:cNvPr id="${id}" name="Imagen ${id}"/><pic:cNvPicPr/></pic:nvPicPr>
        <pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
        <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
      </pic:pic></a:graphicData></a:graphic>
    </wp:inline></w:drawing></w:r>`
  }

  blob(body: string) {
    const document = `<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="${DRAWING}/wordprocessingDrawing" xmlns:a="${DRAWING}/main" xmlns:pic="${PIC}"
      xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" mc:Ignorable="w14">
      <w:body>${body || "<w:p/>"}
        <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
      </w:body></w:document>`
    const parts = {
      "[Content_Types].xml": types,
      "_rels/.rels": `<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
      "word/document.xml": document,
      "word/_rels/document.xml.rels": `<Relationships xmlns="${REL}">${this.relationships.join("")}</Relationships>`,
      "word/styles.xml": styles(),
      "word/numbering.xml": numbering(this.lists),
    }
    for (const [name, xml] of Object.entries(parts)) {
      const bytes = strToU8(XML + xml)
      if (bytes.length > MAX_XML) throw new Error("La nota es demasiado extensa para exportarla. Divídela en varias notas.")
      this.files[name] = bytes
    }
    return new Blob([new Uint8Array(zipSync(this.files, { level: 5 }))], { type: MIME })
  }
}
