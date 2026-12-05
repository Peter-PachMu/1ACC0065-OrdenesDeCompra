// Comunicación con la API. Todas las peticiones usan el mismo origen (nginx o el proxy de Vite).

const CLAVE_SESION = 'sesion-riesgo-compras'
let sesion = leerSesion()
let alExpirar = () => {}

function leerSesion() {
  try {
    return JSON.parse(sessionStorage.getItem(CLAVE_SESION)) || null
  } catch {
    return null
  }
}

export function sesionActual() {
  return sesion
}

export function guardarSesion(datos) {
  sesion = datos
  sessionStorage.setItem(CLAVE_SESION, JSON.stringify(datos))
}

export function cerrarSesion() {
  sesion = null
  sessionStorage.removeItem(CLAVE_SESION)
}

// Se llama cuando el servidor responde 401 con una sesión abierta (el token venció)
export function alVencerSesion(funcion) {
  alExpirar = funcion
}

export async function pedir(ruta, { metodo = 'GET', cuerpo } = {}) {
  const cabeceras = {}
  if (cuerpo !== undefined) cabeceras['Content-Type'] = 'application/json'
  if (sesion?.token) cabeceras['Authorization'] = 'Bearer ' + sesion.token

  let respuesta
  try {
    respuesta = await fetch(ruta, {
      method: metodo,
      headers: cabeceras,
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    })
  } catch {
    const error = new Error('No se pudo conectar con el servidor')
    error.estado = 0
    throw error
  }
  let datos = null
  try {
    datos = await respuesta.json()
  } catch {
    /* respuesta sin cuerpo */
  }
  if (!respuesta.ok) {
    if (respuesta.status === 401 && sesion?.token) alExpirar()
    const error = new Error(datos?.error || `Error ${respuesta.status}`)
    error.estado = respuesta.status
    throw error
  }
  return datos
}
