import { useEffect, useRef, useState } from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer } from 'recharts'
import { pedir } from '../api.js'
import { useEvento } from '../tiempoReal.jsx'
import { Tarjeta, Kpi, Aviso, Cargando, Insignia } from '../componentes/Basicos.jsx'
import { numero, porcentaje, fechaHora } from '../formato.js'

export default function Entrenamiento({ sesion }) {
  const esAdmin = sesion.rol === 'admin'
  const [p, setP] = useState({ iteraciones: '100', lr: '0.5', lambda: '0.00001' })
  const [errores, setErrores] = useState({})
  const [estado, setEstado] = useState(null)
  const [puntos, setPuntos] = useState([])
  const [fin, setFin] = useState(null)
  const [historial, setHistorial] = useState(undefined)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const idActual = useRef('')

  const cargarHistorial = () => pedir('/api/entrenamientos').then(setHistorial).catch(() => setHistorial([]))
  useEffect(() => {
    cargarHistorial()
    pedir('/api/entrenar/estado').then(setEstado).catch(() => {})
  }, [])

  useEvento('entrenamiento', (d) => {
    setEstado(d)
    if (d.id && d.id !== idActual.current) {
      idActual.current = d.id
      setPuntos([])
      setFin(null)
    }
    if (d.iteracion > 0) setPuntos((ps) => (ps.some((x) => x.it === d.iteracion) ? ps : [...ps, { it: d.iteracion, perdida: d.perdida }]))
  })
  useEvento('entrenamiento_fin', (d) => {
    setFin(d)
    cargarHistorial()
  })

  function validar() {
    const e = {}
    const it = Number(p.iteraciones)
    if (!Number.isInteger(it) || it < 1 || it > 1000) e.iteraciones = 'Debe ser un número entero entre 1 y 1000.'
    if (!(Number(p.lr) > 0) || Number(p.lr) > 5) e.lr = 'Debe ser mayor que 0 y no pasar de 5.'
    if (p.lambda === '' || Number(p.lambda) < 0) e.lambda = 'Debe ser 0 o más.'
    setErrores(e)
    return Object.keys(e).length === 0
  }

  async function iniciar(evento) {
    evento.preventDefault()
    setError('')
    if (!validar()) return
    setEnviando(true)
    try {
      await pedir('/api/entrenar', { metodo: 'POST', cuerpo: { iteraciones: Number(p.iteraciones), lr: Number(p.lr), lambda: Number(p.lambda) } })
    } catch (e) {
      setError(e.estado === 409 ? 'Ya hay un entrenamiento en curso. Espera a que termine.' : e.estado === 403 ? 'Tu rol no permite iniciar entrenamientos.' : e.message)
    } finally {
      setEnviando(false)
    }
  }

  const corriendo = estado?.corriendo
  const avance = estado?.total_iteraciones ? Math.round((100 * estado.iteracion) / estado.total_iteraciones) : 0
  const campo = (clave, etiqueta, ayuda, extra = {}) => (
    <div className="campo">
      <label htmlFor={clave}>{etiqueta}</label>
      <input id={clave} type="number" step="any" value={p[clave]} onChange={(e) => setP({ ...p, [clave]: e.target.value })} disabled={!esAdmin || corriendo} aria-invalid={!!errores[clave]} aria-describedby={clave + '-a'} {...extra} />
      <small id={clave + '-a'} className={errores[clave] ? 'error-campo' : 'ayuda'}>{errores[clave] || ayuda}</small>
    </div>
  )

  return (
    <div className="pagina">
      <div className="dos-columnas dos-columnas-entrenar">
        <Tarjeta titulo="Configurar entrenamiento" ayuda="El cálculo se reparte entre los nodos del cluster. Puedes seguir el avance en vivo.">
          {!esAdmin && <Aviso tipo="info">Solo el administrador puede iniciar un entrenamiento. Tú puedes ver su avance y sus resultados.</Aviso>}
          <form onSubmit={iniciar} noValidate className="formulario">
            {campo('iteraciones', 'Iteraciones', 'Cuántas veces se ajusta el modelo (1 a 1000).', { min: 1, max: 1000, step: 1 })}
            {campo('lr', 'Tasa de aprendizaje', 'Qué tan grande es cada ajuste. Si el error sube, usa un valor menor.')}
            {campo('lambda', 'Regularización', 'Evita que el modelo se ajuste demasiado a los datos de entrenamiento.')}
            {error && <Aviso tipo="error">{error}</Aviso>}
            {esAdmin && (
              <button type="submit" className="boton boton-primario boton-ancho" disabled={enviando || corriendo}>
                {corriendo ? 'Entrenando…' : enviando ? 'Enviando…' : 'Iniciar entrenamiento'}
              </button>
            )}
          </form>
        </Tarjeta>

        <Tarjeta titulo="Avance en vivo">
          {!estado || (!corriendo && puntos.length === 0 && !fin) ? (
            <p className="vacio">No hay un entrenamiento en curso.</p>
          ) : (
            <>
              <div className="progreso-texto">
                <span>{corriendo ? `Iteración ${estado.iteracion} de ${estado.total_iteraciones}` : fin?.estado === 'terminado' ? 'Entrenamiento terminado' : estado.mensaje}</span>
                <strong>{avance}%</strong>
              </div>
              <div className="progreso" role="progressbar" aria-valuenow={avance} aria-valuemin={0} aria-valuemax={100} aria-label="Avance del entrenamiento">
                <div className="progreso-relleno" style={{ width: avance + '%' }} />
              </div>
              <h3 className="subtitulo">Error del modelo en cada iteración</h3>
              <div className="grafico">
                <ResponsiveContainer width="100%" height={220}>
                  <LineChart data={puntos} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e3e8f1" />
                    <XAxis dataKey="it" tick={{ fontSize: 12 }} minTickGap={36} label={{ value: 'Iteración', position: 'insideBottom', offset: -2, fontSize: 12 }} />
                    <YAxis domain={['auto', 'auto']} tick={{ fontSize: 12 }} width={56} tickFormatter={(v) => numero(v, 3)} />
                    <Tooltip formatter={(v) => numero(v, 5)} labelFormatter={(l) => 'Iteración ' + l} />
                    <Line type="monotone" dataKey="perdida" name="Error" stroke="#1F3864" strokeWidth={2} dot={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="ayuda">Si la línea baja y se aplana, el modelo ya aprendió lo que podía con estos datos.</p>
            </>
          )}
        </Tarjeta>
      </div>

      {fin && (
        <Tarjeta titulo="Resultado del último entrenamiento">
          {fin.estado !== 'terminado' ? (
            <Aviso tipo="error">El entrenamiento terminó con un error: {fin.estado}</Aviso>
          ) : (
            <div className="rejilla-kpi">
              <Kpi etiqueta="AUC-PR en prueba" valor={numero(fin.auc_pr_test, 4)} detalle={`en validación: ${numero(fin.auc_pr_val, 4)}`} color="azul" />
              <Kpi etiqueta="Anuladas halladas (5 %)" valor={porcentaje(fin.recall_top5_test * 100)} detalle="al revisar el 5 % de mayor riesgo" color="verde" />
              <Kpi etiqueta="Veces mejor que el azar" valor={numero(fin.lift_top5_test, 1)} detalle={`precisión ${porcentaje(fin.precision_top5_test * 100, 2)}`} color="naranja" />
              <Kpi etiqueta="Duración" valor={numero(fin.segundos, 1) + ' s'} detalle={`${fin.nodos} nodos · ${fin.iteraciones} iteraciones`} color="gris" />
            </div>
          )}
        </Tarjeta>
      )}

      <Tarjeta titulo="Historial de entrenamientos">
        {historial === undefined ? (
          <Cargando />
        ) : historial.length === 0 ? (
          <p className="vacio">Todavía no hay entrenamientos guardados.</p>
        ) : (
          <div className="tabla-contenedor">
            <table>
              <thead>
                <tr><th>Fecha</th><th>Estado</th><th className="num">Nodos</th><th className="num">Iteraciones</th><th className="num">AUC-PR val.</th><th className="num">AUC-PR prueba</th><th className="num">Halladas 5 %</th><th className="num">Veces mejor</th><th className="num">Duración</th></tr>
              </thead>
              <tbody>
                {historial.map((h) => (
                  <tr key={h.id}>
                    <td>{fechaHora(h.inicio)}</td>
                    <td><Insignia tipo={h.estado === 'terminado' ? 'bajo' : h.estado === 'en_curso' ? 'medio' : 'alto'}>{h.estado === 'terminado' || h.estado === 'en_curso' ? h.estado : 'error'}</Insignia></td>
                    <td className="num">{h.nodos}</td><td className="num">{h.iteraciones}</td>
                    <td className="num">{numero(h.auc_pr_val, 4)}</td><td className="num">{numero(h.auc_pr_test, 4)}</td>
                    <td className="num">{porcentaje(h.recall_top5_test * 100)}</td><td className="num">{numero(h.lift_top5_test, 1)}</td><td className="num">{numero(h.segundos, 1)} s</td>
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
