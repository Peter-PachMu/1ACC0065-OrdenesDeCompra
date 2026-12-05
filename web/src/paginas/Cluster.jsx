import { useEffect, useRef, useState } from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, Legend } from 'recharts'
import { pedir } from '../api.js'
import { useEvento } from '../tiempoReal.jsx'
import { Tarjeta, Kpi, Aviso, Cargando, Insignia } from '../componentes/Basicos.jsx'
import { numero, hora, fechaHora, milisegundos } from '../formato.js'

const COLORES = ['#1F3864', '#E07B00', '#2E7D32', '#8E24AA', '#C62828']
const NIVELES_LOG = ['', 'INFO', 'AVISO', 'ERROR', 'ACCESO']

export default function Cluster() {
  const [snap, setSnap] = useState(null)
  const [historia, setHistoria] = useState([])
  const [logs, setLogs] = useState([])
  const [nivel, setNivel] = useState('')
  const [auto, setAuto] = useState(true)
  const [accesos, setAccesos] = useState(undefined)
  const caja = useRef(null)

  function registrar(s) {
    setSnap(s)
    const punto = { hora: hora(s.hora), 'API': s.api.cpu }
    s.nodos.forEach((n, i) => { punto['Nodo ' + (i + 1)] = n.cpu })
    setHistoria((h) => [...h.slice(-29), punto])
  }

  useEffect(() => {
    pedir('/api/admin/cluster').then(registrar).catch(() => {})
    pedir('/api/admin/logs?n=200').then((l) => setLogs([...l].reverse())).catch(() => {})
    pedir('/api/admin/accesos').then(setAccesos).catch(() => setAccesos(null))
  }, [])

  useEvento('cluster', registrar)
  useEvento('log', (e) => setLogs((l) => [...l.slice(-299), e]))

  const visibles = logs.filter((l) => !nivel || l.nivel === nivel)
  useEffect(() => {
    if (auto && caja.current) caja.current.scrollTop = caja.current.scrollHeight
  }, [visibles.length, auto])

  if (!snap) return <div className="pagina"><Cargando texto="Consultando el cluster…" /></div>
  const lineas = ['API', ...snap.nodos.map((_, i) => 'Nodo ' + (i + 1))]
  const todosActivos = snap.nodos_activos === snap.nodos_total

  return (
    <div className="pagina">
      <div className="rejilla-kpi">
        <Kpi etiqueta="Nodos activos" valor={`${snap.nodos_activos} de ${snap.nodos_total}`} detalle={todosActivos ? 'el cluster está completo' : 'hay nodos que no responden'} color={todosActivos ? 'verde' : 'rojo'} />
        <Kpi etiqueta="CPU de la API" valor={numero(snap.api.cpu, 1) + ' %'} detalle={`memoria ${numero(snap.api.mem_mb, 1)} MB · ${snap.api.goroutines} goroutines`} color="azul" />
        <Kpi etiqueta="Predicciones atendidas" valor={numero(snap.api.predicciones)} detalle={`${numero(snap.api.peticiones)} peticiones en total`} color="naranja" />
        <Kpi etiqueta="Latencia de predicción" valor={milisegundos(snap.api.prediccion_p95_ms)} detalle={`percentil 95 · promedio ${milisegundos(snap.api.prediccion_promedio_ms)}`} color="gris" />
      </div>

      <Tarjeta titulo="Nodos del cluster" ayuda={`Se actualiza cada 2 segundos · ${snap.api.clientes_ws} usuario(s) conectado(s) en tiempo real`}>
        <div className="tabla-contenedor">
          <table>
            <thead><tr><th>Nodo</th><th>Estado</th><th className="num">Latencia</th><th>CPU</th><th className="num">Memoria</th><th className="num">Goroutines</th><th className="num">Órdenes de entrenamiento</th></tr></thead>
            <tbody>
              {snap.nodos.map((n, i) => (
                <tr key={n.direccion}>
                  <td><strong>Nodo {i + 1}</strong><br /><small className="ayuda">{n.direccion}</small></td>
                  <td>{n.activo ? <Insignia tipo="bajo">● Activo</Insignia> : <Insignia tipo="alto">● Sin respuesta</Insignia>}</td>
                  <td className="num">{n.activo ? milisegundos(n.latencia_ms) : '–'}</td>
                  <td><span className="barra-valor"><span className="barra-fondo"><span className="barra-relleno" style={{ width: Math.min(n.cpu, 100) + '%' }} /></span>{numero(n.cpu, 1)} %</span></td>
                  <td className="num">{n.activo ? numero(n.mem_mb, 1) + ' MB' : '–'}</td>
                  <td className="num">{n.activo ? n.goroutines : '–'}</td>
                  <td className="num">{n.activo ? numero(n.muestras_train) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 className="subtitulo">Uso de CPU en los últimos 60 segundos</h3>
        <div className="grafico">
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={historia} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e3e8f1" />
              <XAxis dataKey="hora" tick={{ fontSize: 11 }} minTickGap={50} />
              <YAxis tick={{ fontSize: 12 }} width={44} domain={[0, 100]} tickFormatter={(v) => v + ' %'} />
              <Tooltip formatter={(v) => numero(v, 1) + ' %'} />
              <Legend verticalAlign="top" height={28} />
              {lineas.map((l, i) => <Line key={l} type="monotone" dataKey={l} stroke={COLORES[i % COLORES.length]} strokeWidth={2} dot={false} isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="ayuda">Durante un entrenamiento verás subir la CPU de los nodos; en reposo debe estar cerca de cero.</p>
      </Tarjeta>

      <Tarjeta titulo="Registro del sistema (logs)" ayuda="Eventos de la API en vivo: accesos, entrenamientos, avisos y errores.">
        <div className="barra-herramientas">
          <label htmlFor="nivel-log">Mostrar</label>
          <select id="nivel-log" value={nivel} onChange={(e) => setNivel(e.target.value)}>
            {NIVELES_LOG.map((n) => <option key={n} value={n}>{n || 'Todos los niveles'}</option>)}
          </select>
          <label className="casilla"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Seguir los más recientes</label>
        </div>
        <div className="consola" ref={caja} role="log" aria-live="off" tabIndex={0}>
          {visibles.length === 0 && <div className="consola-vacia">Sin registros para este filtro.</div>}
          {visibles.map((l, i) => (
            <div key={i} className={'linea-log nivel-' + l.nivel}>
              <span className="log-hora">{hora(l.hora)}</span> <span className="log-nivel">{l.nivel}</span> <span>{l.mensaje}</span>
            </div>
          ))}
        </div>
      </Tarjeta>

      <Tarjeta titulo="Historial de inicios de sesión" ayuda="Registro de auditoría guardado en MongoDB.">
        {accesos === undefined ? <Cargando /> : accesos === null ? (
          <Aviso tipo="info">MongoDB no está disponible, por eso no se puede mostrar el historial.</Aviso>
        ) : accesos.length === 0 ? <p className="vacio">Sin registros.</p> : (
          <div className="tabla-contenedor">
            <table>
              <thead><tr><th>Fecha</th><th>Usuario</th><th>Evento</th><th>IP</th></tr></thead>
              <tbody>
                {accesos.slice(0, 10).map((a, i) => (
                  <tr key={i}>
                    <td>{fechaHora(a.fecha)}</td><td>{a.usuario}</td>
                    <td><Insignia tipo={a.evento === 'login_ok' ? 'bajo' : a.evento === 'bloqueado' ? 'alto' : 'medio'}>{a.evento.replace('_', ' ')}</Insignia></td>
                    <td>{a.ip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>
    </div>
  )
}
