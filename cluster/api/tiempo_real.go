// tiempo_real.go: WebSocket para enviar datos en vivo a la interfaz web.
//
// Patrón: un "Hub" guarda a los clientes conectados. Cualquier parte de la API llama a hub.difundir()
// y el Hub deja el mensaje en el canal de cada cliente; una goroutine por cliente lo escribe en su
// conexión. Así una conexión lenta no frena al resto.
//
// Eventos que se envían (JSON):
//
//	entrenamiento      avance de cada iteración (para todos)
//	entrenamiento_fin  resultado final del entrenamiento (para todos)
//	prediccion         cada predicción atendida (para todos)
//	cluster            métricas de los nodos cada 2 s (solo administradores)
//	log                cada línea del registro del sistema (solo administradores)
package main

import (
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

type Evento struct {
	Tipo  string      `json:"tipo"`
	Datos interface{} `json:"datos"`
	Hora  time.Time   `json:"hora"`
}

type clienteWS struct {
	conn    *websocket.Conn
	envio   chan []byte
	rol     string
	usuario string
}

type Hub struct {
	mu       sync.RWMutex
	clientes map[*clienteWS]bool
}

var hub = &Hub{clientes: map[*clienteWS]bool{}}

func (h *Hub) agregar(c *clienteWS) {
	h.mu.Lock()
	h.clientes[c] = true
	h.mu.Unlock()
}

func (h *Hub) quitar(c *clienteWS) {
	h.mu.Lock()
	if h.clientes[c] {
		delete(h.clientes, c)
		close(c.envio)
	}
	h.mu.Unlock()
}

func (h *Hub) cantidad() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.clientes)
}

func (h *Hub) hayAdmins() bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.clientes {
		if c.rol == RolAdmin {
			return true
		}
	}
	return false
}

// difundir envía el evento a todos los clientes (o solo a los administradores)
func (h *Hub) difundir(e Evento, soloAdmin bool) {
	e.Hora = time.Now()
	datos, err := json.Marshal(e)
	if err != nil {
		return
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.clientes {
		if soloAdmin && c.rol != RolAdmin {
			continue
		}
		select {
		case c.envio <- datos:
		default: // el cliente va lento: se descarta este mensaje en vez de bloquear a los demás
		}
	}
}

var mejorador = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 4096,
	CheckOrigin: func(r *http.Request) bool {
		origen := r.Header.Get("Origin")
		return origen == "" || origenPermitido(origen)
	},
}

// GET /ws?token=<jwt>  (el navegador no puede enviar cabeceras en un WebSocket, por eso el token va en la URL)
func wsHandler(w http.ResponseWriter, r *http.Request) {
	claims, err := validarToken(r.URL.Query().Get("token"))
	if err != nil {
		responderError(w, 401, err.Error())
		return
	}
	conn, err := mejorador.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	c := &clienteWS{conn: conn, envio: make(chan []byte, 64), rol: claims.Rol, usuario: claims.Subject}
	hub.agregar(c)
	registrarLog("INFO", "WebSocket conectado: %s (%s)", c.usuario, c.rol)

	// Goroutine escritora: es la única que escribe en la conexión
	go func() {
		ping := time.NewTicker(30 * time.Second)
		defer ping.Stop()
		defer conn.Close()
		for {
			select {
			case mensaje, ok := <-c.envio:
				if !ok {
					return
				}
				conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
				if err := conn.WriteMessage(websocket.TextMessage, mensaje); err != nil {
					return
				}
			case <-ping.C:
				conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
				if err := conn.WriteMessage(websocket.PingMessage, nil); err != nil {
					return
				}
			}
		}
	}()

	// Al conectarse, el cliente recibe el estado actual del entrenamiento
	if datos, err := json.Marshal(Evento{Tipo: "entrenamiento", Datos: verEstado(), Hora: time.Now()}); err == nil {
		c.envio <- datos
	}

	// Esta goroutine solo lee, para detectar cuándo el cliente se desconecta
	conn.SetReadLimit(1024)
	conn.SetReadDeadline(time.Now().Add(70 * time.Second))
	conn.SetPongHandler(func(string) error {
		conn.SetReadDeadline(time.Now().Add(70 * time.Second))
		return nil
	})
	for {
		if _, _, err := conn.ReadMessage(); err != nil {
			break
		}
	}
	hub.quitar(c)
	registrarLog("INFO", "WebSocket desconectado: %s", c.usuario)
}

// Cada 2 segundos, si hay algún administrador conectado, envía las métricas del cluster
func iniciarTelemetria() {
	go func() {
		for {
			time.Sleep(2 * time.Second)
			if hub.hayAdmins() {
				hub.difundir(Evento{Tipo: "cluster", Datos: recolectarCluster()}, true)
			}
		}
	}()
}
