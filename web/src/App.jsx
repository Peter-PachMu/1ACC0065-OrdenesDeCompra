import { useEffect, useState } from 'react'
import { sesionActual, guardarSesion, cerrarSesion, alVencerSesion } from './api.js'
import { ProveedorTiempoReal, useEstadoConexion } from './tiempoReal.jsx'
import Login from './paginas/Login.jsx'
import Inicio from './paginas/Inicio.jsx'
import Simulador from './paginas/Simulador.jsx'
import Entrenamiento from './paginas/Entrenamiento.jsx'
import Impacto from './paginas/Impacto.jsx'
import Cluster from './paginas/Cluster.jsx'
import { IconoInicio, IconoSimular, IconoEntrenar, IconoImpacto, IconoCluster, IconoSalir } from './componentes/Iconos.jsx'

const MENU = [
  { id: 'inicio', texto: 'Inicio', Icono: IconoInicio, titulo: 'Resumen general' },
  { id: 'simular', texto: 'Simular una orden', Icono: IconoSimular, titulo: 'Simular el riesgo de una orden' },
  { id: 'entrenamiento', texto: 'Entrenamiento', Icono: IconoEntrenar, titulo: 'Entrenamiento del modelo' },
  { id: 'impacto', texto: 'Impacto social', Icono: IconoImpacto, titulo: 'Impacto social del sistema' },
  { id: 'cluster', texto: 'Cluster y registros', Icono: IconoCluster, titulo: 'Estado del cluster y registros', soloAdmin: true },
]

const paginaDeHash = () => window.location.hash.replace('#', '') || 'inicio'

function EstadoConexion() {
  const estado = useEstadoConexion()
  const textos = { conectado: 'En vivo', conectando: 'Conectando…', reconectando: 'Reconectando…' }
  return (
    <span className={'conexion conexion-' + estado} role="status" title="Conexión en tiempo real con el servidor">
      <span className="punto" aria-hidden="true" /> {textos[estado]}
    </span>
  )
}

function Aplicacion({ sesion, salir }) {
  const [pagina, setPagina] = useState(paginaDeHash())
  useEffect(() => {
    const alCambiar = () => setPagina(paginaDeHash())
    window.addEventListener('hashchange', alCambiar)
    return () => window.removeEventListener('hashchange', alCambiar)
  }, [])

  const esAdmin = sesion.rol === 'admin'
  const opciones = MENU.filter((m) => !m.soloAdmin || esAdmin)
  const actual = opciones.find((m) => m.id === pagina) || opciones[0]
  const ir = (id) => { window.location.hash = id }

  return (
    <div className="app">
      <aside className="lateral">
        <div className="marca">
          <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#fff" /><path d="M7 22l6-7 5 4 7-9" stroke="#1F3864" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span>Riesgo en<br />Compras Públicas</span>
        </div>
        <nav aria-label="Menú principal">
          {opciones.map(({ id, texto, Icono }) => (
            <a key={id} href={'#' + id} className={actual.id === id ? 'activo' : ''} aria-current={actual.id === id ? 'page' : undefined}>
              <Icono /> <span>{texto}</span>
            </a>
          ))}
        </nav>
        <div className="usuario">
          <div>
            <strong>{sesion.usuario}</strong>
            <small>{esAdmin ? 'Administrador' : 'Analista'}</small>
          </div>
          <button className="boton-salir" onClick={salir} title="Cerrar sesión" aria-label="Cerrar sesión"><IconoSalir /></button>
        </div>
      </aside>
      <div className="derecha">
        <header className="barra">
          <h1>{actual.titulo}</h1>
          <EstadoConexion />
        </header>
        <main id="contenido">
          {actual.id === 'inicio' && <Inicio ir={ir} sesion={sesion} />}
          {actual.id === 'simular' && <Simulador />}
          {actual.id === 'entrenamiento' && <Entrenamiento sesion={sesion} />}
          {actual.id === 'impacto' && <Impacto />}
          {actual.id === 'cluster' && <Cluster />}
        </main>
      </div>
    </div>
  )
}

export default function App() {
  const [sesion, setSesion] = useState(sesionActual())

  const salir = () => {
    cerrarSesion()
    setSesion(null)
  }
  useEffect(() => {
    alVencerSesion(salir) // si la API responde 401 con una sesión abierta, el token venció
  }, [])
  useEffect(() => {
    if (!sesion) return
    const falta = new Date(sesion.expira).getTime() - Date.now()
    const t = setTimeout(salir, Math.max(falta, 0))
    return () => clearTimeout(t)
  }, [sesion])

  if (!sesion) {
    return <Login alIngresar={(datos) => { guardarSesion(datos); window.location.hash = 'inicio'; setSesion(datos) }} />
  }
  return (
    <ProveedorTiempoReal token={sesion.token}>
      <Aplicacion sesion={sesion} salir={salir} />
    </ProveedorTiempoReal>
  )
}
