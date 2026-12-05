// Conexión WebSocket con la API. Se reconecta sola si se corta y reparte cada evento a quien lo pida.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

const Contexto = createContext({ estado: 'conectando', suscribir: () => () => {} })

export function ProveedorTiempoReal({ token, children }) {
  const oyentes = useRef(new Map()) // tipo de evento -> conjunto de funciones
  const [estado, setEstado] = useState('conectando')

  useEffect(() => {
    if (!token) return
    let ws
    let cerrado = false
    let intento = 0
    let temporizador

    const conectar = () => {
      const protocolo = window.location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${protocolo}://${window.location.host}/ws?token=${encodeURIComponent(token)}`)
      ws.onopen = () => {
        intento = 0
        setEstado('conectado')
      }
      ws.onmessage = (mensaje) => {
        try {
          const evento = JSON.parse(mensaje.data)
          oyentes.current.get(evento.tipo)?.forEach((f) => f(evento.datos, evento))
        } catch {
          /* mensaje que no es JSON: se ignora */
        }
      }
      ws.onclose = () => {
        if (cerrado) return
        setEstado('reconectando')
        intento += 1
        temporizador = setTimeout(conectar, Math.min(1000 * 2 ** intento, 15000))
      }
      ws.onerror = () => ws.close()
    }
    conectar()
    return () => {
      cerrado = true
      clearTimeout(temporizador)
      if (ws) ws.close()
    }
  }, [token])

  const suscribir = useCallback((tipo, funcion) => {
    if (!oyentes.current.has(tipo)) oyentes.current.set(tipo, new Set())
    oyentes.current.get(tipo).add(funcion)
    return () => oyentes.current.get(tipo)?.delete(funcion)
  }, [])

  return <Contexto.Provider value={{ estado, suscribir }}>{children}</Contexto.Provider>
}

export const useEstadoConexion = () => useContext(Contexto).estado

// useEvento('prediccion', (datos) => ...) ejecuta la función cada vez que llega un evento de ese tipo
export function useEvento(tipo, funcion) {
  const { suscribir } = useContext(Contexto)
  const ref = useRef(funcion)
  ref.current = funcion
  useEffect(() => suscribir(tipo, (datos, evento) => ref.current(datos, evento)), [tipo, suscribir])
}
