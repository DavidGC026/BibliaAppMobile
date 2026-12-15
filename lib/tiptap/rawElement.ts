/**
 * Utilidad compartida por los nodos que renderizan HTML ya compuesto.
 *
 * ProseMirror acepta un nodo del DOM como DOMOutputSpec, que es la unica via
 * para devolver HTML interno crudo sin que se escape.
 *
 * ponytail: espejo de desktop/src/lib/tiptap/rawElement.ts
 */
export function rawElement(
  tag: string,
  attrs: Record<string, string>,
  html: string,
): HTMLElement {
  const dom = document.createElement(tag)
  Object.entries(attrs).forEach(([key, value]) => dom.setAttribute(key, value))
  const fragment = document.createElement('template')
  fragment.innerHTML = html
  fragment.content.querySelectorAll('script,style,link,base,meta,object,embed,iframe,svg,form').forEach(el => el.remove())
  fragment.content.querySelectorAll('*').forEach(el => {
    for (const { name, value } of Array.from(el.attributes)) {
      if (/^on/i.test(name) || (name === 'href' && !/^(https?:\/\/|mailto:|tel:|#|\/(?!\/))/i.test(value))) el.removeAttribute(name)
    }
  })
  dom.appendChild(fragment.content)
  return dom
}

/** Se conservan la referencia y la versión de los bloques importados. */
export function blockData(element: HTMLElement) {
  return Object.fromEntries(Array.from(element.attributes)
    .filter(({ name }) => name.startsWith('data-') && name !== 'data-block-action')
    .map(({ name, value }) => [name, value]))
}
