import { NIVELES } from '../catalogos.js'

export function Tarjeta({ titulo, ayuda, children, className = '' }) {
  return (
    <section className={'tarjeta ' + className}>
      {titulo && (
        <header className="tarjeta-cabecera">
          <h2>{titulo}</h2>
          {ayuda && <p className="ayuda">{ayuda}</p>}
        </header>
      )}
      {children}
    </section>
  )
}

export function Kpi({ etiqueta, valor, detalle, color }) {
  return (
    <div className={'kpi' + (color ? ' kpi-' + color : '')}>
      <span className="kpi-etiqueta">{etiqueta}</span>
      <strong className="kpi-valor">{valor}</strong>
      {detalle && <span className="kpi-detalle">{detalle}</span>}
    </div>
  )
}

// El nivel de riesgo se muestra con color, símbolo y texto (no solo con color)
export function InsigniaNivel({ nivel }) {
  const n = NIVELES[nivel]
  if (!n) return <span className="insignia">{nivel}</span>
  return (
    <span className={'insignia insignia-' + n.clase}>
      <span aria-hidden="true">{n.icono}</span> {n.texto}
    </span>
  )
}

export function Cargando({ texto = 'Cargando…' }) {
  return (
    <div className="cargando" role="status">
      <span className="rueda" aria-hidden="true" /> {texto}
    </div>
  )
}

export function Aviso({ tipo = 'info', children }) {
  return (
    <div className={'aviso aviso-' + tipo} role={tipo === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  )
}

export function Insignia({ tipo = 'neutro', children }) {
  return <span className={'insignia insignia-' + tipo}>{children}</span>
}
