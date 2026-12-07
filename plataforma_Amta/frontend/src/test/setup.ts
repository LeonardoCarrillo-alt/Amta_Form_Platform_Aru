/**
 * Setup de tests del frontend.
 *
 * Node.js 26 expone un global `localStorage` experimental que queda en
 * `undefined` si el proceso no arranca con `--localstorage-file`. Vitest copia
 * los globals de jsdom, pero no sobrescribe ese global ya existente, así que
 * los tests ven `localStorage === undefined` y fallan al llamar a `.clear()`.
 *
 * Restauramos el Storage de jsdom cuando detectamos ese caso. El shim en
 * memoria es el último recurso si jsdom tampoco lo expone.
 */

function createMemoryStorage(): Storage {
  const items = new Map<string, string>()
  return {
    get length() {
      return items.size
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => Array.from(items.keys())[index] ?? null,
    removeItem: (key) => {
      items.delete(key)
    },
    setItem: (key, value) => {
      items.set(key, String(value))
    },
  }
}

if (typeof globalThis.localStorage === 'undefined') {
  const storage =
    typeof window !== 'undefined' && window.localStorage
      ? window.localStorage
      : createMemoryStorage()

  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  })
}

// jsdom no implementa scrollTo/scrollIntoView; la tarjeta los usa al avanzar o mostrar errores.
if (typeof window !== 'undefined') {
  window.scrollTo = (() => undefined) as typeof window.scrollTo
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => undefined
}
