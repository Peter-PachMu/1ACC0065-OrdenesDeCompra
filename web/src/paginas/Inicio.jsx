import { useEffect, useState } from 'react'
import { pedir } from '../api.js'
import { useEvento } from '../tiempoReal.jsx'
import { Tarjeta, Kpi, InsigniaNivel, Aviso, Cargando, Insignia } from '../componentes/Basicos.jsx'
import { porcentaje, numero, milisegundos, hora, fechaHora } from '../formato.js'
import { etiquetaDe, SECTORES } from '../catalogos.js'

// Convierte una predicción (de la API o del WebSocket) a una fila común
export function filaPrediccion(p) {
  if (p.entrada) {
    return { hora: p.fecha, usuario: p.usuario, sector: p.entrada.sector, monto: p.entrada.monto, probabilidad: p.probabilidad, nivel: p.nivel_riesgo }
  }
  return { hora: new Date().toISOString(), usuario: p.usuario, sector: p.sector, monto: p.monto, probabilidad: p.probabilidad, nivel: p.nivel_riesgo }
}

export default function Inicio({ ir, sesion }) {
  const [impacto, setImpacto] = useState(undefined) // undefined: cargando · null: no disponible
  const [metricas, setMetricas] = useState(null)
  const [entrenos, setEntrenos] = useState(undefined)
  const [feed, setFeed] = useState([])

  useEffect(() => {
    pedir('/api/impacto').then(setImpacto).catch(() => setImpacto(null))
    pedir('/api/metricas').then(setMetricas).catch(() => {})
    pedir('/api/entrenamientos').then(setEntrenos).catch(() => setEntrenos([]))
    pedir('/api/predicciones').then((l) => setFeed(l.slice(0, 8).map(filaPrediccion))).catch(() => {})
  }, [])

  useEvento('prediccion', (d) => setFeed((f) => [filaPrediccion(d), ...f].slice(0, 8)))

  const c5 = impacto?.cortes?.find((c) => c.pct_revisado === 5)
  const ultimo = entrenos?.[0]
  const p95 = metricas?.latencia_prediccion?.p95_ms

  return (
    <div className="pagina">
      <p className="intro">
        Hola, <strong>{sesion.usuario}</strong>. Este sistema estima qué órdenes de compra y de servicio del Estado tienen más probabilidad de ser
        anuladas, para que las entidades y los órganos de control prioricen su revisión.
      </p>

      {impacto === undefined && <Cargando texto="Cargando resultados de la evaluación…" />}
      {impacto === null && (
        <Aviso tipo="info">
          Todavía no hay resultados de la evaluación. Ejecuta <code>go run ./cluster/evaluacion</code> para generar <code>impacto.json</code>.
        </Aviso>
      )}
      {c5 && (
        <div className="rejilla-kpi">
          <Kpi etiqueta="Anuladas detectadas" valor={porcentaje(c5.recall)} detalle="revisando solo el 5 % de las órdenes de mayor riesgo" color="azul" />
          <Kpi etiqueta="Efectividad frente al azar" valor={`${numero(c5.lift, 1)} veces`} detalle="más anuladas halladas que revisando al azar" color="verde" />
          <Kpi etiqueta="Precisión en ese 5 %" valor={porcentaje(c5.precision, 2)} detalle={`contra ${porcentaje(impacto.prevalencia, 2)} al azar`} color="naranja" />
          <Kpi etiqueta="Respuesta de la predicción" valor={p95 !== undefined ? milisegundos(p95) : 'Sin consultas'} detalle={p95 !== undefined ? 'percentil 95 · meta: menos de 100 ms' : 'se mide al usar el simulador · meta: menos de 100 ms'} color="gris" />
        </div>
      )}

      <div className="dos-columnas">
        <Tarjeta titulo="Predicciones en vivo" ayuda="Las consultas que hacen los usuarios aparecen aquí al instante.">
          {feed.length === 0 ? (
            <p className="vacio">Aún no hay predicciones. Prueba el simulador.</p>
          ) : (
            <ul className="lista-feed">
              {feed.map((f, i) => (
                <li key={i}>
                  <span className="feed-hora">{hora(f.hora)}</span>
                  <span className="feed-detalle">
                    {etiquetaDe(SECTORES, f.sector)} · S/ {numero(f.monto)} <small>({f.usuario})</small>
                  </span>
                  <span className="feed-prob">{porcentaje(f.probabilidad * 100, 2)}</span>
                  <InsigniaNivel nivel={f.nivel} />
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>

        <Tarjeta titulo="Último entrenamiento del modelo">
          {entrenos === undefined ? (
            <Cargando />
          ) : !ultimo ? (
            <p className="vacio">Todavía no se ha entrenado desde la interfaz. Se usa el modelo cargado al iniciar la API.</p>
          ) : (
            <dl className="datos">
              <dt>Fecha</dt><dd>{fechaHora(ultimo.inicio)}</dd>
              <dt>Estado</dt><dd><Insignia tipo={ultimo.estado === 'terminado' ? 'bajo' : 'medio'}>{ultimo.estado}</Insignia></dd>
              <dt>Nodos</dt><dd>{ultimo.nodos}</dd>
              <dt>AUC-PR en prueba</dt><dd>{numero(ultimo.auc_pr_test, 4)}</dd>
              <dt>Veces mejor que el azar</dt><dd>{numero(ultimo.lift_top5_test, 1)}</dd>
              <dt>Duración</dt><dd>{numero(ultimo.segundos, 1)} s</dd>
            </dl>
          )}
        </Tarjeta>
      </div>

      <div className="acciones-rapidas">
        <button className="boton boton-primario" onClick={() => ir('simular')}>Simular una orden</button>
        <button className="boton" onClick={() => ir('impacto')}>Ver el impacto social</button>
        <button className="boton" onClick={() => ir('entrenamiento')}>Ver el entrenamiento</button>
      </div>
    </div>
  )
}
