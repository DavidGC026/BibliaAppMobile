// Fuente web lib/note-files/images.ts. Regenerar con node scripts/sync_notes.cjs.
import { imageWarning, MiB } from "./word"

type Raster = { bytes: Uint8Array; type: "jpeg" | "png"; width: number; height: number }
const MAX_IMAGE = 4 * MiB
const MAX_PIXELS = 12_000_000

// Leer las dimensiones antes de entregar la imagen al editor. Nunca insertar SVG, HTML o URL del archivo.
export function raster(bytes: Uint8Array): Raster | null {
  if (bytes.length < 24 || bytes.length > MAX_IMAGE) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const valid = (width: number, height: number, type: Raster["type"]) =>
    width && height && width * height <= MAX_PIXELS ? { bytes, width, height, type } : null
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && view.getUint32(12) === 0x49484452) {
    return valid(view.getUint32(16), view.getUint32(20), "png")
  }
  if (view.getUint16(0) === 0xffd8) {
    for (let i = 2; i + 9 < bytes.length && bytes[i] === 0xff;) {
      const marker = bytes[i + 1]
      if ([0xc0, 0xc1, 0xc2].includes(marker)) return valid(view.getUint16(i + 7), view.getUint16(i + 5), "jpeg")
      if (marker === 0xda || marker === 0xd9) break
      i += 2 + view.getUint16(i + 2)
    }
  }
  return null
}

export function dataUrl(image: Raster) {
  let binary = ""
  for (let i = 0; i < image.bytes.length; i += 8192) {
    binary += String.fromCharCode(...image.bytes.subarray(i, i + 8192))
  }
  return `data:image/${image.type};base64,${btoa(binary)}`
}

async function readImage(src: string): Promise<Raster | null> {
  const prefix = /^data:image\/(?:png|jpe?g);base64,/i.exec(src)?.[0]
  if (prefix && src.length <= MAX_IMAGE * 1.4) {
    return raster(Uint8Array.from(atob(src.slice(prefix.length)), c => c.charCodeAt(0)))
  }

  // /uploads exige la sesión del sitio. No seguir redirecciones ni pedir URL de terceros.
  const url = new URL(src, document.location.href)
  if (!/^https?:$/.test(url.protocol) || url.origin !== document.location.origin || url.search || url.hash ||
    !/^\/uploads\/[\w-]+\.(?:png|jpe?g|webp)$/i.test(url.pathname)) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    const response = await fetch(url.href, {
      mode: "same-origin", credentials: "same-origin", redirect: "error", signal: controller.signal,
    })
    if (!response.ok || !response.body || Number(response.headers.get("content-length")) > MAX_IMAGE) return null
    const chunks: Uint8Array<ArrayBuffer>[] = []
    const reader = response.body.getReader()
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > MAX_IMAGE) return null
      chunks.push(new Uint8Array(value))
    }
    const blob = new Blob(chunks)
    if (!url.pathname.endsWith(".webp")) return raster(new Uint8Array(await blob.arrayBuffer()))
    // El servidor ya redimensionó los WebP propios. Word necesita un formato compatible.
    const bitmap = await createImageBitmap(blob)
    try {
      if (bitmap.width * bitmap.height > MAX_PIXELS) return null
      const canvas = document.createElement("canvas")
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0)
      return readImage(canvas.toDataURL("image/png"))
    } finally {
      bitmap.close()
    }
  } finally {
    controller.abort()
    clearTimeout(timer)
  }
}

export async function noteImages(root: DocumentFragment, warnings: Set<string>) {
  const images = new Map<Element, Raster>()
  let remaining = 8 * MiB
  const elements = Array.from(root.querySelectorAll("img"))
  if (elements.length > 32) warnings.add(imageWarning)
  const queue = elements.slice(0, 32)
  const worker = async () => {
    while (queue.length) {
      const element = queue.shift()!
      const image = await readImage(element.getAttribute("src") || "").catch(() => null)
      if (!image || image.bytes.length > remaining) {
        warnings.add(imageWarning)
      } else {
        images.set(element, image)
        remaining -= image.bytes.length
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  return images
}
