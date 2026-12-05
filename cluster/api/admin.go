// admin.go: registro del sistema (logs), métricas del cluster e impacto social.
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"runtime"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"compras/cluster/ml"
)

// ---------------------------------------------------------------------------
// Registro del sistema: se guarda en memoria (últimas 500 líneas) y se envía a los administradores
// ---------------------------------------------------------------------------

type EntradaLog struct {
	Hora    time.Time `json:"hora"`
	Nivel   string    `json:"nivel"` // INFO, AVISO, ERROR, ACCESO
	Mensaje string    `json:"mensaje"`
}

var (
	logsGuardados []EntradaLog
	candadoLogs   sync.Mutex
)

func registrarLog(nivel, formato string, a ...interface{}) {
	e := EntradaLog{Hora: time.Now(), Nivel: nivel, Mensaje: fmt.Sprintf(formato, a...)}
	fmt.Printf("%s [%s] %s\n", e.Hora.Format("15:04:05"), e.Nivel, e.Mensaje)
	candadoLogs.Lock()
	logsGuardados = append(logsGuardados, e)
	if len(logsGuardados) > 500 {
		logsGuardados = logsGuardados[len(logsGuardados)-500:]
	}
	candadoLogs.Unlock()
	hub.difundir(Evento{Tipo: "log", Datos: e}, true)
}

// GET /api/admin/logs?n=100&nivel=AVISO
func logsHandler(w http.ResponseWriter, r *http.Request) {
	n, err := strconv.Atoi(r.URL.Query().Get("n"))
	if err != nil || n < 1 || n > 500 {
		n = 100
	}
	nivel := r.URL.Query().Get("nivel")
	candadoLogs.Lock()
	salida := []EntradaLog{}
	for i := len(logsGuardados) - 1; i >= 0 && len(salida) < n; i-- {
		if nivel == "" || logsGuardados[i].Nivel == nivel {
			salida = append(salida, logsGuardados[i])
		}
	}
	candadoLogs.Unlock()
	responderJSON(w, 200, salida)
}

// GET /api/admin/accesos: historial de inicios de sesión (MongoDB)
func accesosHandler(w http.ResponseWriter, r *http.Request) {
	if colAccesos == nil {
		responderError(w, 503, "MongoDB no está disponible")
		return
	}
	lista, err := listarAccesos(50)
	if err != nil {
		responderError(w, 500, err.Error())
		return
	}
	responderJSON(w, 200, lista)
}

// ---------------------------------------------------------------------------
// Métricas del cluster
// ---------------------------------------------------------------------------

type MetricaNodo struct {
	Direccion     string  `json:"direccion"`
	Activo        bool    `json:"activo"`
	LatenciaMs    float64 `json:"latencia_ms"`
	CPU           float64 `json:"cpu"`
	MemMB         float64 `json:"mem_mb"`
	Goroutines    int     `json:"goroutines"`
	MuestrasTrain int     `json:"muestras_train"`
}

type MetricaAPI struct {
	CPU                float64 `json:"cpu"`
	MemMB              float64 `json:"mem_mb"`
	Goroutines         int     `json:"goroutines"`
	ClientesWS         int     `json:"clientes_ws"`
	Peticiones         uint64  `json:"peticiones"`
	Predicciones       uint64  `json:"predicciones"`
	PrediccionP95Ms    float64 `json:"prediccion_p95_ms"`
	PrediccionPromedio float64 `json:"prediccion_promedio_ms"`
}

type SnapshotCluster struct {
	Hora         time.Time     `json:"hora"`
	NodosActivos int           `json:"nodos_activos"`
	NodosTotal   int           `json:"nodos_total"`
	Nodos        []MetricaNodo `json:"nodos"`
	API          MetricaAPI    `json:"api"`
}

var (
	medidorAPI        = ml.NuevoMedidorCPU()
	totalPredicciones uint64
)

func numero(m map[string]interface{}, clave string) float64 {
	if v, ok := m[clave].(float64); ok {
		return v
	}
	return 0
}

// Consulta a todos los nodos al mismo tiempo (una goroutine por nodo)
func recolectarCluster() SnapshotCluster {
	direcciones := direccionesNodos()
	nodos := make([]MetricaNodo, len(direcciones))
	var wg sync.WaitGroup
	for i, d := range direcciones {
		wg.Add(1)
		go func(i int, d string) {
			defer wg.Done()
			m := MetricaNodo{Direccion: d}
			inicio := time.Now()
			if n, err := conectarNodo(d); err == nil {
				if r, err := n.pedir(ml.Mensaje{Tipo: "metricas"}); err == nil {
					m.Activo = true
					m.LatenciaMs = float64(time.Since(inicio).Microseconds()) / 1000
					m.CPU, m.MemMB, m.Goroutines, m.MuestrasTrain = r.CPU, r.MemMB, r.Goroutines, r.N
				}
				n.cerrar()
			}
			nodos[i] = m // cada goroutine escribe solo en su posición
		}(i, d)
	}
	wg.Wait()

	activos := 0
	for _, n := range nodos {
		if n.Activo {
			activos++
		}
	}
	lat := resumenLatencias()
	return SnapshotCluster{
		Hora: time.Now(), NodosActivos: activos, NodosTotal: len(nodos), Nodos: nodos,
		API: MetricaAPI{
			CPU: medidorAPI.Valor(), MemMB: ml.MemoriaMB(), Goroutines: runtime.NumGoroutine(),
			ClientesWS: hub.cantidad(), Peticiones: atomic.LoadUint64(&totalPeticiones),
			Predicciones:    atomic.LoadUint64(&totalPredicciones),
			PrediccionP95Ms: numero(lat, "p95_ms"), PrediccionPromedio: numero(lat, "promedio_ms"),
		},
	}
}

// GET /api/admin/cluster
func clusterHandler(w http.ResponseWriter, r *http.Request) {
	responderJSON(w, 200, recolectarCluster())
}

// ---------------------------------------------------------------------------
// Impacto social: resultados de la evaluación experimental (los genera cmd/evaluacion)
// ---------------------------------------------------------------------------

// GET /api/impacto
func impactoHandler(w http.ResponseWriter, r *http.Request) {
	datos, err := os.ReadFile(entorno("IMPACTO", "impacto.json"))
	if err != nil {
		responderError(w, 404, "todavía no existe impacto.json: ejecuta la evaluación (go run ./cluster/evaluacion)")
		return
	}
	var tmp interface{}
	if json.Unmarshal(datos, &tmp) != nil {
		responderError(w, 500, "impacto.json no es un JSON válido")
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Write(datos)
}
