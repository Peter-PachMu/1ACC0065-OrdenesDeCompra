// Opciones que acepta la API (deben coincidir con los valores de cluster/api/main.go)

export const OBJETOS = [
  { valor: 'BIENES', etiqueta: 'Bienes' },
  { valor: 'SERVICIOS', etiqueta: 'Servicios' },
  { valor: 'CONSULTORIA_OBRAS', etiqueta: 'Consultoría u obras' },
]

export const TIPOS_CONTRATACION = [
  { valor: 'HASTA_8_UIT', etiqueta: 'Compra directa hasta 8 UIT' },
  { valor: 'SIN_PROCESO', etiqueta: 'Otras contrataciones sin proceso previo' },
  { valor: 'PROCESO_SELECCION', etiqueta: 'Proceso de selección' },
  { valor: 'EXONERACION', etiqueta: 'Exoneración o contratación directa' },
  { valor: 'CATALOGO', etiqueta: 'Catálogo electrónico' },
  { valor: 'REGIMEN_ESPECIAL', etiqueta: 'Régimen especial' },
  { valor: 'CONVENIO', etiqueta: 'Convenio' },
  { valor: 'SERVICIO_PUBLICO', etiqueta: 'Servicio público' },
  { valor: 'DECRETO_URGENCIA', etiqueta: 'Decreto de urgencia' },
]

export const SECTORES = [
  { valor: 'SALUD', etiqueta: 'Salud' },
  { valor: 'EDUCACION', etiqueta: 'Educación' },
  { valor: 'MUNICIPAL', etiqueta: 'Municipalidades' },
  { valor: 'GOBIERNO_REGIONAL', etiqueta: 'Gobierno regional' },
  { valor: 'SEGURIDAD_JUSTICIA', etiqueta: 'Seguridad y justicia' },
  { valor: 'SANEAMIENTO', etiqueta: 'Saneamiento' },
  { valor: 'OTRO', etiqueta: 'Otro' },
]

export const etiquetaDe = (lista, valor) => lista.find((o) => o.valor === valor)?.etiqueta ?? valor

export const NIVELES = {
  ALTO: { texto: 'Riesgo alto', icono: '▲', clase: 'alto', consejo: 'Conviene priorizar la revisión de esta orden antes de que avance.' },
  MEDIO: { texto: 'Riesgo medio', icono: '◆', clase: 'medio', consejo: 'Merece seguimiento si hay capacidad de revisión.' },
  BAJO: { texto: 'Riesgo bajo', icono: '▼', clase: 'bajo', consejo: 'No requiere atención especial por riesgo de anulación.' },
}
