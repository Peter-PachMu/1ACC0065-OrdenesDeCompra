import { useEffect, useState } from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, ReferenceLine, Legend } from 'recharts'
import { pedir } from '../api.js'
import { Tarjeta, Kpi, Aviso, Cargando, Insignia, InsigniaNivel } from '../componentes/Basicos.jsx'
import { numero, porcentaje, soles } from '../formato.js'

const CRITICOS = ['Salud', 'Saneamiento']

export default function Impacto() {
  const [d, setD] = useState(undefined)
  const [pct, setPct] = useState(5)

  useEffect(() => {
    pedir('/api/impacto').then(setD).catch(() => setD(null))
  }, [])

  if (d === undefined) return <div className="pagina"><Cargando texto="Cargando resultados de la evaluación…" /></div>
  if (d === null)
    return (
      <div className="pagina">
        <Aviso tipo="info">
          Todavía no hay resultados de la evaluación. Ejecuta <code>go run ./cluster/evaluacion</code> y reinicia la API para generar <code>impacto.json</code>.
        </Aviso>
      </div>
    )

  const punto = d.curva[pct - 1]
  const revisadas = Math.round((d.ordenes * pct) / 100)
  const halladas = Math.round((d.anuladas * punto.pct_anuladas) / 100)
  const alAzar = Math.round((d.anuladas * pct) / 100)
  const dinero = (d.monto_anulado * punto.pct_monto) / 100
  const datosCurva = d.curva.map((c) => ({ pct: c.pct_revisado, 'Órdenes anuladas halladas': c.pct_anuladas, 'Dinero de anuladas alcanzado': c.pct_monto, 'Al azar': c.pct_revisado }))
  const basicos = d.servicios_basicos
  const b5 = basicos?.cortes?.find((c) => c.pct_revisado === 5)
  const maxLift = Math.max(...d.sectores.map((s) => s.lift_top5), 1)

  return (
    <div className="pagina">
      <Tarjeta titulo="La pregunta que responde este sistema" className="tarjeta-pregunta">
        <p className="pregunta">
          ¿Qué órdenes de compra y de servicio del Estado, especialmente de entidades de salud y servicios básicos, tienen alta probabilidad de ser anuladas
          después de su emisión, para que las entidades intervengan a tiempo y se eviten retrasos en la atención al ciudadano, y para que los órganos de
          control prioricen su revisión?
        </p>
        <p>
          El modelo ordena las órdenes de mayor a menor riesgo. Se evaluó con las órdenes de <strong>julio y agosto de 2026</strong> ({numero(d.ordenes)} órdenes,
          de las cuales {numero(d.anuladas)} terminaron anuladas, {porcentaje(d.prevalencia, 2)}), que el modelo no vio al entrenar.
        </p>
      </Tarjeta>

      <Tarjeta titulo="¿Cuánto se logra según la capacidad de revisión?" ayuda="Mueve el control para ver qué pasaría si solo se pudiera revisar una parte de las órdenes.">
        <div className="control-pct">
          <label htmlFor="pct">Se revisa el <strong>{pct} %</strong> de las órdenes con mayor riesgo</label>
          <input id="pct" type="range" min="1" max="50" value={pct} onChange={(e) => setPct(Number(e.target.value))} aria-valuetext={pct + ' por ciento'} />
        </div>
        <div className="rejilla-kpi">
          <Kpi etiqueta="Órdenes a revisar" valor={numero(revisadas)} detalle={`de ${numero(d.ordenes)} en dos meses`} color="gris" />
          <Kpi etiqueta="Anuladas que se encuentran" valor={numero(halladas)} detalle={`${porcentaje(punto.pct_anuladas)} del total · al azar serían ${numero(alAzar)}`} color="azul" />
          <Kpi etiqueta="Veces mejor que el azar" valor={numero(halladas / Math.max(alAzar, 1), 1)} detalle="más anuladas por orden revisada" color="verde" />
          <Kpi etiqueta="Dinero de órdenes anuladas" valor={soles(dinero)} detalle={`${porcentaje(punto.pct_monto)} de ${soles(d.monto_anulado)}`} color="naranja" />
        </div>
        <p className="en-palabras">
          <strong>En palabras simples:</strong> de cada 1 000 órdenes que se revisen siguiendo el orden de riesgo del sistema, unas{' '}
          <strong>{numero((halladas / Math.max(revisadas, 1)) * 1000)}</strong> estarían anuladas; revisando al azar serían unas <strong>{numero((alAzar / Math.max(revisadas, 1)) * 1000)}</strong>.
        </p>
        <div className="grafico">
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={datosCurva} margin={{ top: 8, right: 16, bottom: 18, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e3e8f1" />
              <XAxis dataKey="pct" ticks={[1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]} tick={{ fontSize: 12 }} tickFormatter={(v) => v + ' %'} label={{ value: 'Porcentaje de órdenes revisadas (de mayor a menor riesgo)', position: 'insideBottom', offset: -12, fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => v + ' %'} width={52} domain={[0, 100]} />
              <Tooltip formatter={(v) => porcentaje(v)} labelFormatter={(l) => 'Se revisa el ' + l + ' %'} />
              <Legend verticalAlign="top" height={30} />
              <ReferenceLine x={pct} stroke="#999" strokeDasharray="4 4" />
              <Line type="monotone" dataKey="Órdenes anuladas halladas" stroke="#1F3864" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="Dinero de anuladas alcanzado" stroke="#E07B00" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              <Line type="linear" dataKey="Al azar" stroke="#8791a3" strokeWidth={2} strokeDasharray="6 5" dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="ayuda">Mientras más separada esté la línea azul de la punteada, mejor ordena el modelo. La línea punteada es lo que se lograría revisando órdenes al azar.</p>
      </Tarjeta>

      {b5 && (
        <Tarjeta titulo="Servicios críticos para el ciudadano: salud y saneamiento" className="tarjeta-destacada">
          <p>
            Hubo <strong>{numero(basicos.ordenes)}</strong> órdenes de salud y saneamiento en el periodo de prueba, y {numero(basicos.anuladas)} se anularon. Si se revisa el 5 % de
            las de mayor riesgo, se encuentra el <strong>{porcentaje(b5.recall)}</strong> de las anuladas ({numero(b5.lift, 1)} veces mejor que el azar).
          </p>
        </Tarjeta>
      )}

      <div className="dos-columnas dos-columnas-impacto">
        <Tarjeta titulo="Resultados por sector" ayuda="En cada sector se revisa el 5 % de sus órdenes de mayor riesgo.">
          <div className="tabla-contenedor">
            <table>
              <thead><tr><th>Sector</th><th className="num">Órdenes</th><th className="num">Anuladas</th><th>Veces mejor</th></tr></thead>
              <tbody>
                {[...d.sectores].sort((a, b) => b.lift_top5 - a.lift_top5).map((s) => (
                  <tr key={s.sector}>
                    <td>{s.sector} {CRITICOS.includes(s.sector) && <Insignia tipo="medio">servicio crítico</Insignia>}</td>
                    <td className="num">{numero(s.ordenes)}</td>
                    <td className="num">{numero(s.anuladas)}</td>
                    <td>
                      <span className="barra-valor"><span className="barra-fondo"><span className="barra-relleno" style={{ width: (s.lift_top5 / maxLift) * 100 + '%' }} /></span>{numero(s.lift_top5, 1)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tarjeta>

        <Tarjeta titulo="¿Los niveles de riesgo funcionan?" ayuda="Comparamos el nivel que asigna el sistema con lo que realmente pasó.">
          <div className="tabla-contenedor">
            <table>
              <thead><tr><th>Nivel</th><th className="num">% de órdenes</th><th className="num">Se anularon</th></tr></thead>
              <tbody>
                {d.niveles.map((n) => (
                  <tr key={n.nivel}>
                    <td><InsigniaNivel nivel={n.nivel} /><br /><small className="ayuda">{n.regla}</small></td>
                    <td className="num">{porcentaje(n.pct_ordenes)}</td>
                    <td className="num"><strong>{porcentaje(n.tasa_observada, 2)}</strong><br /><small className="ayuda">{porcentaje(n.pct_de_las_anuladas)} de las anuladas</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="ayuda">Si el nivel alto tiene una tasa de anulación claramente mayor que el bajo, los niveles sirven para decidir qué revisar primero.</p>
        </Tarjeta>
      </div>

      <Aviso tipo="info">
          <strong>Cómo usar estos resultados.</strong> El sistema prioriza revisiones preventivas a partir de metadatos públicos del OSCE; sus alertas orientan la fiscalización y no constituyen prueba de irregularidad. No se incluyen las anulaciones masivas de carácter administrativo.
      </Aviso>
    </div>
  )
}
