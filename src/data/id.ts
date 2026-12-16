/** Идентификатор в духе UUID v7: префикс времени делает ключи сортируемыми. */
export function uuid7(): string {
  const ts = Date.now().toString(16).padStart(12, '0')
  const r = Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(16).padStart(2, '0')).join('')
  const variant = (8 + (parseInt(r[3], 16) & 3)).toString(16)
  return `${ts.slice(0, 8)}-${ts.slice(8)}-7${r.slice(0, 3)}-${variant}${r.slice(4, 7)}-${r.slice(7, 19)}`
}
