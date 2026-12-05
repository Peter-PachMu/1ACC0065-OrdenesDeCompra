import { useState } from 'react'
import { pedir } from '../api.js'
import { Aviso } from '../componentes/Basicos.jsx'

export default function Login({ alIngresar }) {
  const [usuario, setUsuario] = useState('')
  const [clave, setClave] = useState('')
  const [verClave, setVerClave] = useState(false)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)

  async function enviar(evento) {
    evento.preventDefault()
    setError('')
    setCargando(true)
    try {
      const datos = await pedir('/api/login', { metodo: 'POST', cuerpo: { usuario: usuario.trim(), clave } })
      alIngresar(datos)
    } catch (e) {
      if (e.estado === 429) setError('Demasiados intentos seguidos. Espera un minuto e inténtalo de nuevo.')
      else if (e.estado === 401) setError('Usuario o clave incorrectos. Revisa tus datos.')
      else setError('No se pudo conectar con el servidor. Verifica que el sistema esté en ejecución.')
    } finally {
      setCargando(false)
    }
  }

  return (
    <main className="login-fondo">
      <div className="login-caja">
        <div className="login-marca" aria-hidden="true">
          <svg width="44" height="44" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#1F3864" /><path d="M7 22l6-7 5 4 7-9" stroke="white" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </div>
        <h1>Riesgo en Compras Públicas</h1>
        <p className="login-subtitulo">Detecta qué órdenes de compra del Estado tienen más probabilidad de anularse.</p>
        <form onSubmit={enviar} noValidate>
          <label htmlFor="usuario">Usuario</label>
          <input id="usuario" name="usuario" type="text" autoComplete="username" autoFocus required value={usuario} onChange={(e) => setUsuario(e.target.value)} />
          <label htmlFor="clave">Clave</label>
          <div className="campo-clave">
            <input id="clave" name="clave" type={verClave ? 'text' : 'password'} autoComplete="current-password" required value={clave} onChange={(e) => setClave(e.target.value)} />
            <button type="button" className="boton-texto" onClick={() => setVerClave(!verClave)} aria-pressed={verClave}>
              {verClave ? 'Ocultar' : 'Mostrar'}
            </button>
          </div>
          {error && <Aviso tipo="error">{error}</Aviso>}
          <button type="submit" className="boton boton-primario boton-ancho" disabled={cargando || !usuario || !clave}>
            {cargando ? 'Ingresando…' : 'Ingresar'}
          </button>
        </form>
        <p className="login-pie">CC65 · Programación Concurrente y Distribuida · UPC</p>
      </div>
    </main>
  )
}
