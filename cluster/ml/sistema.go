// sistema.go: medidas del sistema (CPU y memoria) que los nodos y la API reportan al panel de administración.
package ml

import (
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Segundos de CPU que ha usado este proceso. Lee /proc/self/stat, que solo existe en Linux
// (es decir, dentro de los contenedores). En otros sistemas devuelve false.
func segundosCPU() (float64, bool) {
	b, err := os.ReadFile("/proc/self/stat")
	if err != nil {
		return 0, false
	}
	s := string(b)
	i := strings.LastIndex(s, ")")
	if i < 0 {
		return 0, false
	}
	campos := strings.Fields(s[i+2:])
	if len(campos) < 13 {
		return 0, false
	}
	utime, e1 := strconv.ParseFloat(campos[11], 64) // campo 14 del archivo
	stime, e2 := strconv.ParseFloat(campos[12], 64) // campo 15 del archivo
	if e1 != nil || e2 != nil {
		return 0, false
	}
	return (utime + stime) / 100.0, true // el kernel cuenta en centésimas de segundo
}

// MedidorCPU calcula cada 2 segundos qué porcentaje del total de núcleos usó el proceso.
type MedidorCPU struct {
	mu    sync.RWMutex
	valor float64
}

func NuevoMedidorCPU() *MedidorCPU {
	m := &MedidorCPU{}
	go m.correr()
	return m
}

func (m *MedidorCPU) correr() {
	antesCPU, ok := segundosCPU()
	antesT := time.Now()
	for {
		time.Sleep(2 * time.Second)
		cpu, ok2 := segundosCPU()
		ahora := time.Now()
		if ok && ok2 {
			pct := (cpu - antesCPU) / ahora.Sub(antesT).Seconds() / float64(runtime.NumCPU()) * 100
			if pct < 0 {
				pct = 0
			}
			if pct > 100 {
				pct = 100
			}
			m.mu.Lock()
			m.valor = pct
			m.mu.Unlock()
		}
		antesCPU, ok, antesT = cpu, ok2, ahora
	}
}

// Valor devuelve el último porcentaje calculado (0 a 100).
func (m *MedidorCPU) Valor() float64 {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.valor
}

// MemoriaMB devuelve la memoria que usa el programa, en megabytes.
func MemoriaMB() float64 {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	return float64(ms.Alloc) / 1048576
}
