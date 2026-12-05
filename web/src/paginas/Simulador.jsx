import { useEffect, useState } from 'react'
import { pedir } from '../api.js'
import { useEvento } from '../tiempoReal.jsx'
import { Tarjeta, InsigniaNivel, Aviso, Insignia } from '../componentes/Basicos.jsx'
import { filaPrediccion } from './Inicio.jsx'
import { OBJETOS, TIPOS_CONTRATACION, SECTORES, NIVELES, etiquetaDe } from '../catalogos.js'
import { porcentaje, numero, milisegundos, hora } from '../formato.js'

// Ejemplos para probar el sistema. El «alto» combina lo que más pesa en el modelo: una entidad con muchas
// anulaciones previas, bienes por catálogo, empresa contratista y una descripción corta.
const EJEMPLOS = {
  a: { monto: '4500', largo: '30', finDeMes: true, contratista: 'juridica', objeto: 'BIENES', tipo: 'CATALOGO', sector: 'SANEAMIENTO', tasa: '25' },
  b: { monto: '1200', largo: '150', finDeMes: false, contratista: 'natural', objeto: 'SERVICIOS', tipo: 'HASTA_8_UIT', sector: 'MUNICIPAL', tasa: '0.3' },
}

export default function Simulador() {
  const [f, setF] = useState(EJEMPLOS.b)
  const [errores, setErrores] = useState({})
  const [cargando, setCargando] = useState(false)
  const [resultado, setResultado] = useState(null)
  const [errorApi, setErrorApi] = useState('')
  const [prevalencia, setPrevalencia] = useState(null)
  const [historial, setHistorial] = useState([])

  useEffect(() => {
    pedir('/api/impacto').then((d) => setPrevalencia(d.prevalencia)).catch(() => {})
    pedir('/api/predicciones').then((l) => setHistorial(l.slice(0, 10).map(filaPrediccion))).catch(() => {})
  }, [])
  useEvento('prediccion', (d) => setHistorial((h) => [filaPrediccion(d), ...h].slice(0, 10)))

  const cambiar = (campo) => (e) => setF({ ...f, [campo]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })

  function validar() {
    const e = {}
    if (!(Number(f.monto) > 0)) e.monto = 'Ingresa un monto mayor que 0.'
    if (!(Number(f.largo) >= 0) || f.largo === '') e.largo = 'Ingresa un número de caracteres (0 o más).'
    if (f.tasa === '' || Number(f.tasa) < 0 || Number(f.tasa) > 100) e.tasa = 'Ingresa un porcentaje entre 0 y 100.'
    setErrores(e)
    return Object.keys(e).length === 0
  }

  async function calcular(evento) {
    evento.preventDefault()
    setErrorApi('')
    if (!validar()) return
    setCargando(true)
    try {
      const datos = await pedir('/api/predecir', {
        metodo: 'POST',
        cuerpo: {
          monto: Number(f.monto),
          largo_descripcion: Math.round(Number(f.largo)),
          fin_de_mes: f.finDeMes,
          persona_juridica: f.contratista === 'juridica',
          objeto: f.objeto,
          tipo_contratacion: f.tipo,
          sector: f.sector,
          tasa_historica_entidad: Number(f.tasa) / 100,
        },
      })
      setResultado(datos)
    } catch (e) {
      setResultado(null)
      setErrorApi(e.estado === 429 ? 'Hiciste demasiadas consultas seguidas. Espera un momento.' : e.estado === 503 ? 'Todavía no hay un modelo cargado. Pide al administrador que entrene uno.' : e.message)
    } finally {
      setCargando(false)
    }
  }

  const nivel = resultado && NIVELES[resultado.nivel_riesgo]
  const razon = resultado && prevalencia ? (resultado.probabilidad * 100) / prevalencia : null
  const maxAporte = resultado ? Math.max(...resultado.factores.map((x) => Math.abs(x.aporte)), 0.0001) : 1

  return (
    <div className="pagina">
      <div className="dos-columnas dos-columnas-simulador">
        <Tarjeta titulo="Datos de la orden" ayuda="Ingresa los datos de una orden de compra o de servicio para estimar su riesgo de anulación.">
          <div className="ejemplos">
            <span>Probar con un ejemplo:</span>
            <button type="button" className="boton boton-chico" onClick={() => { setF(EJEMPLOS.a); setErrores({}) }}>Caso de riesgo alto</button>
            <button type="button" className="boton boton-chico" onClick={() => { setF(EJEMPLOS.b); setErrores({}) }}>Caso de riesgo bajo</button>
          </div>
          <form onSubmit={calcular} noValidate className="formulario">
            <div className="fila-campos">
              <div className="campo">
                <label htmlFor="monto">Monto de la orden (S/)</label>
                <input id="monto" type="number" min="0" step="any" inputMode="decimal" value={f.monto} onChange={cambiar('monto')} aria-invalid={!!errores.monto} aria-describedby="e-monto" />
                {errores.monto && <small id="e-monto" className="error-campo">{errores.monto}</small>}
              </div>
              <div className="campo">
                <label htmlFor="largo">Largo de la descripción</label>
                <input id="largo" type="number" min="0" step="1" value={f.largo} onChange={cambiar('largo')} aria-invalid={!!errores.largo} aria-describedby="a-largo e-largo" />
                <small id="a-largo" className="ayuda">Caracteres del texto que describe la orden.</small>
                {errores.largo && <small id="e-largo" className="error-campo">{errores.largo}</small>}
              </div>
            </div>
            <div className="fila-campos">
              <div className="campo">
                <label htmlFor="contratista">Tipo de contratista</label>
                <select id="contratista" value={f.contratista} onChange={cambiar('contratista')}>
                  <option value="juridica">Persona jurídica (empresa)</option>
                  <option value="natural">Persona natural</option>
                </select>
              </div>
              <div className="campo">
                <label htmlFor="objeto">Objeto contractual</label>
                <select id="objeto" value={f.objeto} onChange={cambiar('objeto')}>
                  {OBJETOS.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
                </select>
              </div>
            </div>
            <div className="campo">
              <label htmlFor="tipo">Tipo de contratación</label>
              <select id="tipo" value={f.tipo} onChange={cambiar('tipo')}>
                {TIPOS_CONTRATACION.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
              </select>
            </div>
            <div className="fila-campos">
              <div className="campo">
                <label htmlFor="sector">Sector de la entidad</label>
                <select id="sector" value={f.sector} onChange={cambiar('sector')}>
                  {SECTORES.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
                </select>
              </div>
              <div className="campo">
                <label htmlFor="tasa">Historial de anulación de la entidad (%)</label>
                <input id="tasa" type="number" min="0" max="100" step="0.1" value={f.tasa} onChange={cambiar('tasa')} aria-invalid={!!errores.tasa} aria-describedby="a-tasa e-tasa" />
                <small id="a-tasa" className="ayuda">Porcentaje de órdenes que la entidad anuló en meses anteriores.</small>
                {errores.tasa && <small id="e-tasa" className="error-campo">{errores.tasa}</small>}
              </div>
            </div>
            <label className="casilla">
              <input type="checkbox" checked={f.finDeMes} onChange={cambiar('finDeMes')} /> La orden se emite en los últimos días del mes
            </label>
            {errorApi && <Aviso tipo="error">{errorApi}</Aviso>}
            <button type="submit" className="boton boton-primario boton-ancho" disabled={cargando}>
              {cargando ? 'Calculando…' : 'Calcular riesgo'}
            </button>
          </form>
        </Tarjeta>

        <Tarjeta titulo="Resultado">
          <div aria-live="polite">
            {!resultado ? (
              <p className="vacio">Completa los datos y pulsa «Calcular riesgo» para ver el resultado.</p>
            ) : (
              <>
                <div className={'resultado resultado-' + nivel.clase}>
                  <span className="resultado-etiqueta">Probabilidad estimada de anulación</span>
                  <strong className="resultado-valor">{porcentaje(resultado.probabilidad * 100, 2)}</strong>
                  <InsigniaNivel nivel={resultado.nivel_riesgo} />
                  <p>{nivel.consejo}</p>
                  {razon && <p className="resultado-razon">Equivale a <strong>{numero(razon, 1)} veces</strong> el promedio de las órdenes ({porcentaje(prevalencia, 2)}).</p>}
                </div>
                <h3 className="subtitulo">¿Qué influyó más en el resultado?</h3>
                <ul className="factores">
                  {resultado.factores.map((x) => (
                    <li key={x.variable}>
                      <span className="factor-nombre">{x.variable}</span>
                      <span className="factor-barra" aria-hidden="true">
                        <span className={'factor-relleno factor-' + x.efecto} style={{ width: (Math.abs(x.aporte) / maxAporte) * 100 + '%' }} />
                      </span>
                      <span className="factor-texto">{x.efecto === 'aumenta' ? 'Aumenta el riesgo' : 'Reduce el riesgo'}</span>
                    </li>
                  ))}
                </ul>
                <p className="pie-resultado">
                  <Insignia tipo="neutro">Calculado en {milisegundos(resultado.tiempo_ms)}</Insignia>{' '}
                  {resultado.desde_cache && <Insignia tipo="neutro">Respuesta desde la caché</Insignia>}
                </p>
              </>
            )}
          </div>
        </Tarjeta>
      </div>

      <Tarjeta titulo="Predicciones recientes" ayuda="Se actualiza en tiempo real con las consultas de todos los usuarios.">
        {historial.length === 0 ? (
          <p className="vacio">Aún no hay predicciones registradas.</p>
        ) : (
          <div className="tabla-contenedor">
            <table>
              <thead><tr><th>Hora</th><th>Usuario</th><th>Sector</th><th className="num">Monto</th><th className="num">Probabilidad</th><th>Nivel</th></tr></thead>
              <tbody>
                {historial.map((h, i) => (
                  <tr key={i}>
                    <td>{hora(h.hora)}</td><td>{h.usuario}</td><td>{etiquetaDe(SECTORES, h.sector)}</td>
                    <td className="num">S/ {numero(h.monto)}</td><td className="num">{porcentaje(h.probabilidad * 100, 2)}</td><td><InsigniaNivel nivel={h.nivel} /></td>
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
