// pruebas: pruebas automáticas de funcionamiento, seguridad y rendimiento de la API en ejecución.
//
// Uso (con docker compose levantado):  go run ./cluster/pruebas -api http://localhost:8080
//
// Importante: el login permite 5 intentos por minuto por IP (política anti fuerza bruta). Esta herramienta usa
// 3 logins normales y, al final, 8 intentos fallidos para comprobar el bloqueo. Si la ejecutas dos veces seguidas,
// espera un minuto entre una y otra.
package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

var (
	api         string
	cliente     = &http.Client{Timeout: 10 * time.Second}
	aprobadas   int
	falladas    int
	numeroPrueb int
)

type respuesta struct {
	estado    int
	cuerpo    []byte
	cabeceras http.Header
	ms        float64
}

func llamar(metodo, ruta, token string, cuerpo interface{}, extra map[string]string) respuesta {
	var lector io.Reader
	switch v := cuerpo.(type) {
	case nil:
	case []byte:
		lector = bytes.NewReader(v)
	default:
		b, _ := json.Marshal(v)
		lector = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(metodo, api+ruta, lector)
	if cuerpo != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for k, v := range extra {
		req.Header.Set(k, v)
	}
	inicio := time.Now()
	resp, err := cliente.Do(req)
	if err != nil {
		return respuesta{estado: 0, ms: 0, cuerpo: []byte(err.Error())}
	}
	defer resp.Body.Close()
	datos, _ := io.ReadAll(resp.Body)
	return respuesta{estado: resp.StatusCode, cuerpo: datos, cabeceras: resp.Header, ms: float64(time.Since(inicio).Microseconds()) / 1000}
}

func comprobar(nombre string, ok bool, detalle string) {
	numeroPrueb++
	marca := "✔ APROBADA"
	if ok {
		aprobadas++
	} else {
		marca = "✘ FALLÓ   "
		falladas++
	}
	fmt.Printf("%2d. %s  %-62s %s\n", numeroPrueb, marca, nombre, detalle)
}

func percentil(ordenado []float64, p float64) float64 {
	if len(ordenado) == 0 {
		return 0
	}
	i := int(p / 100 * float64(len(ordenado)-1))
	return ordenado[i]
}

func resumenLatencias(titulo string, ms []float64, duracion time.Duration) {
	sort.Float64s(ms)
	menor := 0
	for _, v := range ms {
		if v < 100 {
			menor++
		}
	}
	fmt.Printf("    %s: %d peticiones | promedio %.2f ms | p50 %.2f | p95 %.2f | p99 %.2f | máx %.2f ms | menores a 100 ms: %.1f %%",
		titulo, len(ms), promedio(ms), percentil(ms, 50), percentil(ms, 95), percentil(ms, 99), ms[len(ms)-1], 100*float64(menor)/float64(len(ms)))
	if duracion > 0 {
		fmt.Printf(" | %.0f peticiones/s", float64(len(ms))/duracion.Seconds())
	}
	fmt.Println()
}

func promedio(v []float64) float64 {
	s := 0.0
	for _, x := range v {
		s += x
	}
	return s / float64(len(v))
}

func login(usuario, clave string) (string, int) {
	r := llamar("POST", "/api/login", "", map[string]string{"usuario": usuario, "clave": clave}, nil)
	var j struct {
		Token string `json:"token"`
	}
	json.Unmarshal(r.cuerpo, &j)
	return j.Token, r.estado
}

func main() {
	flag.StringVar(&api, "api", "http://localhost:8080", "dirección de la API")
	claveAdmin := flag.String("admin", "admin2026", "clave del usuario admin")
	claveAnalista := flag.String("analista", "analista2026", "clave del usuario analista")
	origen := flag.String("origen", "http://localhost:3000", "origen permitido por CORS")
	n := flag.Int("n", 200, "predicciones secuenciales para medir la latencia")
	concurrentes := flag.Int("concurrentes", 5, "clientes simultáneos en la prueba de carga")
	porCliente := flag.Int("por-cliente", 40, "peticiones de cada cliente simultáneo")
	flag.Parse()

	fmt.Println("=============== PRUEBAS AUTOMÁTICAS DE LA API ===============")
	fmt.Println("API:", api)
	fmt.Println("\n--- Funcionamiento y autenticación ---")

	r := llamar("GET", "/health", "", nil, nil)
	comprobar("GET /health responde 200 sin token", r.estado == 200, fmt.Sprintf("(%.1f ms)", r.ms))

	_, e := login("admin", "clave-equivocada")
	comprobar("Login con clave incorrecta es rechazado (401)", e == 401, fmt.Sprintf("(código %d)", e))
	_, e = login("usuario-inexistente", "x")
	comprobar("Login con usuario inexistente es rechazado (401)", e == 401, fmt.Sprintf("(código %d)", e))
	tAdmin, e1 := login("admin", *claveAdmin)
	tAnalista, e2 := login("analista", *claveAnalista)
	comprobar("Login correcto de admin y analista entrega un token JWT", tAdmin != "" && tAnalista != "", fmt.Sprintf("(códigos %d y %d)", e1, e2))
	if tAdmin == "" || tAnalista == "" {
		fmt.Println("\nNo se pudo iniciar sesión (¿llegaste al límite de logins? espera un minuto y repite). Se cancela.")
		os.Exit(1)
	}

	entrada := map[string]interface{}{"monto": 3500, "largo_descripcion": 60, "fin_de_mes": false, "persona_juridica": true,
		"objeto": "BIENES", "tipo_contratacion": "CATALOGO", "sector": "EDUCACION", "tasa_historica_entidad": 0.08}

	fmt.Println("\n--- Control de acceso por rol ---")
	r = llamar("POST", "/api/predecir", "", entrada, nil)
	comprobar("Predecir sin token es rechazado (401)", r.estado == 401, fmt.Sprintf("(código %d)", r.estado))
	r = llamar("POST", "/api/predecir", "esto.no.es.un.token", entrada, nil)
	comprobar("Predecir con un token falso es rechazado (401)", r.estado == 401, fmt.Sprintf("(código %d)", r.estado))
	r = llamar("POST", "/api/entrenar", tAnalista, nil, nil)
	comprobar("El analista NO puede iniciar un entrenamiento (403)", r.estado == 403, fmt.Sprintf("(código %d)", r.estado))
	r = llamar("GET", "/api/admin/logs", tAnalista, nil, nil)
	comprobar("El analista NO puede ver el registro del sistema (403)", r.estado == 403, fmt.Sprintf("(código %d)", r.estado))
	r = llamar("GET", "/api/admin/cluster", tAnalista, nil, nil)
	comprobar("El analista NO puede ver las métricas del cluster (403)", r.estado == 403, fmt.Sprintf("(código %d)", r.estado))
	r = llamar("GET", "/api/admin/cluster", tAdmin, nil, nil)
	comprobar("El admin SÍ puede ver las métricas del cluster (200)", r.estado == 200, fmt.Sprintf("(código %d)", r.estado))
	r = llamar("GET", "/api/nodos", tAdmin, nil, nil)
	var nodos []struct {
		Activo bool `json:"activo"`
	}
	json.Unmarshal(r.cuerpo, &nodos)
	activos := 0
	for _, x := range nodos {
		if x.Activo {
			activos++
		}
	}
	comprobar("El cluster tiene todos sus nodos activos", r.estado == 200 && len(nodos) > 0 && activos == len(nodos), fmt.Sprintf("(%d de %d activos)", activos, len(nodos)))

	fmt.Println("\n--- Predicciones y validación de datos ---")
	r = llamar("POST", "/api/predecir", tAnalista, entrada, nil)
	var p struct {
		Probabilidad float64 `json:"probabilidad"`
		Nivel        string  `json:"nivel_riesgo"`
		DesdeCache   bool    `json:"desde_cache"`
	}
	json.Unmarshal(r.cuerpo, &p)
	comprobar("Predecir con token válido responde 200 y una probabilidad válida", r.estado == 200 && p.Probabilidad > 0 && p.Probabilidad < 1,
		fmt.Sprintf("(probabilidad %.4f, nivel %s, %.1f ms)", p.Probabilidad, p.Nivel, r.ms))
	r = llamar("POST", "/api/predecir", tAnalista, entrada, nil)
	json.Unmarshal(r.cuerpo, &p)
	comprobar("La consulta repetida se atiende desde la caché de Redis", p.DesdeCache, fmt.Sprintf("(desde_cache = %v, %.1f ms)", p.DesdeCache, r.ms))
	malo := map[string]interface{}{}
	for k, v := range entrada {
		malo[k] = v
	}
	malo["monto"] = -5
	r = llamar("POST", "/api/predecir", tAnalista, malo, nil)
	comprobar("Un monto negativo es rechazado (400)", r.estado == 400, fmt.Sprintf("(código %d)", r.estado))
	malo["monto"] = 100
	malo["sector"] = "INVENTADO"
	r = llamar("POST", "/api/predecir", tAnalista, malo, nil)
	comprobar("Un sector inexistente es rechazado (400)", r.estado == 400, fmt.Sprintf("(código %d)", r.estado))
	r = llamar("POST", "/api/predecir", tAnalista, []byte(strings.Repeat("x", 2<<20)), nil)
	comprobar("Un cuerpo de 2 MB es rechazado por el límite de tamaño", r.estado == 400 || r.estado == 413, fmt.Sprintf("(código %d)", r.estado))

	fmt.Println("\n--- Políticas de seguridad HTTP ---")
	r = llamar("GET", "/health", "", nil, map[string]string{"Origin": *origen})
	comprobar("CORS: el origen permitido recibe su cabecera", r.cabeceras.Get("Access-Control-Allow-Origin") == *origen, "(origen "+*origen+")")
	r = llamar("GET", "/health", "", nil, map[string]string{"Origin": "http://sitio-malicioso.com"})
	comprobar("CORS: un origen no permitido NO recibe la cabecera", r.cabeceras.Get("Access-Control-Allow-Origin") == "", "(origen sitio-malicioso.com)")
	r = llamar("OPTIONS", "/api/predecir", "", nil, map[string]string{"Origin": *origen, "Access-Control-Request-Method": "POST"})
	comprobar("CORS: la petición previa (preflight) responde 204", r.estado == 204, fmt.Sprintf("(código %d)", r.estado))
	r = llamar("GET", "/health", "", nil, nil)
	cab := r.cabeceras
	comprobar("Cabeceras de seguridad presentes", cab.Get("X-Content-Type-Options") == "nosniff" && cab.Get("X-Frame-Options") == "DENY" && cab.Get("Referrer-Policy") != "",
		"(nosniff, X-Frame-Options: DENY, Referrer-Policy)")
	r = llamar("GET", "/api/entrenar/estado", tAnalista, nil, nil)
	comprobar("Las respuestas de la API no se guardan en caché del navegador", strings.Contains(r.cabeceras.Get("Cache-Control"), "no-store"), "(Cache-Control: no-store)")

	fmt.Println("\n--- WebSocket (tiempo real) ---")
	url := "ws" + strings.TrimPrefix(api, "http") + "/ws"
	cabOrigen := http.Header{"Origin": []string{*origen}}
	_, resp, err := websocket.DefaultDialer.Dial(url+"?token=falso", cabOrigen)
	codigo := 0
	if resp != nil {
		codigo = resp.StatusCode
	}
	comprobar("WebSocket sin un token válido es rechazado (401)", err != nil && codigo == 401, fmt.Sprintf("(código %d)", codigo))
	conn, _, err := websocket.DefaultDialer.Dial(url+"?token="+tAnalista, cabOrigen)
	if err == nil {
		conn.SetReadDeadline(time.Now().Add(3 * time.Second))
		_, mensaje, err2 := conn.ReadMessage()
		var ev struct {
			Tipo string `json:"tipo"`
		}
		json.Unmarshal(mensaje, &ev)
		comprobar("WebSocket con token válido conecta y recibe eventos", err2 == nil && ev.Tipo != "", fmt.Sprintf("(primer evento: %q)", ev.Tipo))
		conn.Close()
	} else {
		comprobar("WebSocket con token válido conecta y recibe eventos", false, err.Error())
	}

	fmt.Println("\n--- Rendimiento: requisito de respuesta menor a 100 ms ---")
	ms := []float64{}
	for i := 0; i < *n; i++ {
		e := map[string]interface{}{}
		for k, v := range entrada {
			e[k] = v
		}
		e["monto"] = 1000 + i // cada consulta es distinta, así no se atiende desde la caché
		ms = append(ms, llamar("POST", "/api/predecir", tAnalista, e, nil).ms)
	}
	resumenLatencias("Secuencial", ms, 0)
	sort.Float64s(ms)
	comprobar("Todas las consultas secuenciales responden en menos de 100 ms", ms[len(ms)-1] < 100, fmt.Sprintf("(máximo %.2f ms)", ms[len(ms)-1]))

	var mu sync.Mutex
	var wg sync.WaitGroup
	todos := []float64{}
	errores := 0
	inicio := time.Now()
	for c := 0; c < *concurrentes; c++ {
		wg.Add(1)
		go func(c int) {
			defer wg.Done()
			for i := 0; i < *porCliente; i++ {
				e := map[string]interface{}{}
				for k, v := range entrada {
					e[k] = v
				}
				e["monto"] = 50000 + c*1000 + i
				r := llamar("POST", "/api/predecir", tAnalista, e, nil)
				mu.Lock()
				if r.estado != 200 {
					errores++
				}
				todos = append(todos, r.ms)
				mu.Unlock()
			}
		}(c)
	}
	wg.Wait()
	resumenLatencias(fmt.Sprintf("%d clientes simultáneos", *concurrentes), todos, time.Since(inicio))
	sort.Float64s(todos)
	comprobar("Con clientes simultáneos también responde en menos de 100 ms (p95)", percentil(todos, 95) < 100 && errores == 0, fmt.Sprintf("(p95 %.2f ms, errores %d)", percentil(todos, 95), errores))

	fmt.Println("\n--- Protección contra fuerza bruta ---")
	codigos := []int{}
	for i := 0; i < 8; i++ {
		_, e := login("admin", "intento-"+fmt.Sprint(i))
		codigos = append(codigos, e)
	}
	bloqueado := false
	for _, c := range codigos {
		if c == 429 {
			bloqueado = true
		}
	}
	comprobar("Tras varios intentos de login seguidos la API bloquea (429)", bloqueado, fmt.Sprintf("(códigos %v)", codigos))

	fmt.Printf("\n=============== RESULTADO: %d aprobadas, %d falladas de %d pruebas ===============\n", aprobadas, falladas, numeroPrueb)
	if falladas > 0 {
		os.Exit(1)
	}
}
