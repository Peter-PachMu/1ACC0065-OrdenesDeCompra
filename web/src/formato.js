// Funciones para mostrar números y fechas en formato peruano

const nf = (dec) => new Intl.NumberFormat('es-PE', { minimumFractionDigits: dec, maximumFractionDigits: dec })

export const numero = (v, dec = 0) => (v === undefined || v === null || Number.isNaN(v) ? '–' : nf(dec).format(v))
export const porcentaje = (v, dec = 1) => (v === undefined || v === null || Number.isNaN(v) ? '–' : nf(dec).format(v) + ' %')

export function soles(v) {
  if (v === undefined || v === null) return '–'
  if (Math.abs(v) >= 1e6) return 'S/ ' + nf(1).format(v / 1e6) + ' millones'
  if (Math.abs(v) >= 1e3) return 'S/ ' + nf(1).format(v / 1e3) + ' mil'
  return 'S/ ' + nf(0).format(v)
}

export function hora(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

export function fechaHora(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleString('es-PE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

export const milisegundos = (v) => (v === undefined || v === null ? '–' : (v < 10 ? nf(2) : nf(1)).format(v) + ' ms')
