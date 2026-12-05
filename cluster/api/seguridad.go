// seguridad.go: políticas de seguridad de la API que se aplican a TODAS las peticiones.
//
//   - CORS: solo los orígenes permitidos pueden usar la API desde un navegador.
//   - Límite de peticiones por IP (y uno más estricto para el login) contra abuso y fuerza bruta.
//   - Cabeceras de seguridad HTTP.
//   - Tamaño máximo del cuerpo de las peticiones (1 MB).
//   - Registro de cada acceso (método, ruta, estado, tiempo, usuario e IP).
package main

import (
	"bufio"
	"fmt"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

var totalPeticiones uint64 // contador para las métricas

// ---------------------------------------------------------------------------
// Límite de peticiones por IP (ventana fija)
// ---------------------------------------------------------------------------

type Limitador struct {
	mu      sync.Mutex
	maximo  int
	ventana time.Duration
	cuentas map[string]*conteo
}

type conteo struct {
	inicio time.Time
	n      int
}

func NuevoLimitador(maximo int, ventana time.Duration) *Limitador {
	l := &Limitador{maximo: maximo, ventana: ventana, cuentas: map[string]*conteo{}}
	go func() { // limpia las IP antiguas para que el mapa no crezca sin límite
		for {
			time.Sleep(time.Minute)
			l.mu.Lock()
			for k, c := range l.cuentas {
				if time.Since(c.inicio) > l.ventana {
					delete(l.cuentas, k)
				}
			}
			l.mu.Unlock()
		}
	}()
	return l
}

// Permitir devuelve false cuando la IP ya superó su cupo en la ventana actual
func (l *Limitador) Permitir(clave string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	c, ok := l.cuentas[clave]
	if !ok || time.Since(c.inicio) > l.ventana {
		l.cuentas[clave] = &conteo{inicio: time.Now(), n: 1}
		return true
	}
	c.n++
	return c.n <= l.maximo
}

var (
	limiteGeneral = NuevoLimitador(enteroEntorno("LIMITE_POR_MIN", 300), time.Minute)
	limiteLogin   = NuevoLimitador(enteroEntorno("LIMITE_LOGIN_POR_MIN", 5), time.Minute)
)

func enteroEntorno(clave string, defecto int) int {
	if v, err := strconv.Atoi(os.Getenv(clave)); err == nil && v > 0 {
		return v
	}
	return defecto
}

// IP del cliente. Detrás del proxy de la interfaz web se usa X-Real-IP (solo si CONFIAR_PROXY=true).
func ipDe(r *http.Request) string {
	if os.Getenv("CONFIAR_PROXY") == "true" {
		if ip := r.Header.Get("X-Real-IP"); ip != "" {
			return ip
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// ---------------------------------------------------------------------------
// CORS
// ---------------------------------------------------------------------------

func origenesPermitidos() []string {
	lista := []string{}
	for _, o := range strings.Split(entorno("ORIGENES_PERMITIDOS", "http://localhost:3000,http://localhost:8080"), ",") {
		if o = strings.TrimSpace(o); o != "" {
			lista = append(lista, o)
		}
	}
	return lista
}

func origenPermitido(origen string) bool {
	for _, o := range origenesPermitidos() {
		if o == origen {
			return true
		}
	}
	return false
}

// ---------------------------------------------------------------------------
// Registro de la respuesta (para conocer el código de estado)
// ---------------------------------------------------------------------------

type respuestaRegistrada struct {
	http.ResponseWriter
	estado  int
	usuario string
}

func (r *respuestaRegistrada) WriteHeader(codigo int) {
	r.estado = codigo
	r.ResponseWriter.WriteHeader(codigo)
}

// Hijack es necesario para que el WebSocket pueda tomar la conexión
func (r *respuestaRegistrada) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	h, ok := r.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, fmt.Errorf("el servidor no permite WebSocket")
	}
	return h.Hijack()
}

func (r *respuestaRegistrada) Flush() {
	if f, ok := r.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

// ---------------------------------------------------------------------------
// Middleware general
// ---------------------------------------------------------------------------

func seguridad(siguiente http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		inicio := time.Now()
		rr := &respuestaRegistrada{ResponseWriter: w, estado: 200}
		atomic.AddUint64(&totalPeticiones, 1)
		ip := ipDe(r)

		// 1) Cabeceras de seguridad
		h := rr.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
			h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		}

		// 2) CORS: solo los orígenes de la lista
		if origen := r.Header.Get("Origin"); origen != "" && origenPermitido(origen) {
			h.Set("Access-Control-Allow-Origin", origen)
			h.Set("Vary", "Origin")
			h.Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
			h.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		}
		if r.Method == http.MethodOptions {
			rr.WriteHeader(http.StatusNoContent)
			return
		}

		// 3) Límite de peticiones por IP
		if strings.HasPrefix(r.URL.Path, "/api/") {
			limite, nombre := limiteGeneral, "general"
			if r.URL.Path == "/api/login" {
				limite, nombre = limiteLogin, "login"
			}
			if !limite.Permitir(ip) {
				h.Set("Retry-After", "60")
				registrarLog("AVISO", "límite %s superado por %s en %s", nombre, ip, r.URL.Path)
				if nombre == "login" {
					guardarAcceso(Acceso{Fecha: time.Now(), Usuario: "-", Evento: "bloqueado", IP: ip})
				}
				responderError(rr, 429, "demasiadas peticiones: espera un minuto e inténtalo de nuevo")
				return
			}
		}

		// 4) Tamaño máximo del cuerpo
		r.Body = http.MaxBytesReader(rr, r.Body, 1<<20)

		siguiente.ServeHTTP(rr, r)

		// 5) Registro del acceso
		if r.URL.Path != "/health" && r.URL.Path != "/api/admin/logs" && r.URL.Path != "/ws" {
			usuario := rr.usuario
			if usuario == "" {
				usuario = "-"
			}
			registrarLog("ACCESO", "%s %s -> %d en %.1f ms (usuario %s, ip %s)", r.Method, r.URL.Path, rr.estado,
				float64(time.Since(inicio).Microseconds())/1000, usuario, ip)
		}
	})
}
