// evaluacion: evaluación experimental del modelo sobre el conjunto de PRUEBA (julio y agosto de 2026).
//
// Lee dataset_limpio.csv y modelo.txt, calcula el riesgo de cada orden de prueba y responde:
//   - ¿Cuántas órdenes anuladas se encuentran si solo se revisa el 1 %, 2 %, 5 %, 10 % o 20 % de mayor riesgo?
//   - ¿Cuánto dinero de órdenes anuladas se alcanza a detectar?
//   - ¿En qué sectores funciona mejor el modelo (salud y saneamiento incluidos)?
//   - ¿Los niveles ALTO, MEDIO y BAJO realmente separan las órdenes por su tasa de anulación?
//
// Genera impacto.json (lo muestra la interfaz web) y escribe las tablas en pantalla (para el informe).
//
// Uso:  go run ./cluster/evaluacion -datos dataset_limpio.csv -modelo modelo.txt -salida impacto.json
package main

import (
	"bufio"
	"encoding/json"
	"flag"
	"fmt"
	"math"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
)

const NF = 24

var nombresSector = []string{"Salud", "Educación", "Municipal", "Gobierno regional", "Seguridad y justicia", "Saneamiento", "Otros"}
var columnasContinuas = []int{0, 1, 23}

type orden struct {
	z      float64 // puntaje de riesgo (más alto = más riesgo)
	p      float64 // probabilidad corregida
	y      uint8
	sector uint8
	monto  float64
}

type modelo struct {
	w       []float64
	media   []float64
	desv    []float64
	pesoPos float64
}

func cargarModelo(ruta string) (modelo, error) {
	m := modelo{pesoPos: 1}
	datos, err := os.ReadFile(ruta)
	if err != nil {
		return m, err
	}
	v := map[string]float64{}
	for _, l := range strings.Split(string(datos), "\n") {
		partes := strings.SplitN(strings.TrimSpace(l), "=", 2)
		if len(partes) == 2 {
			if x, err := strconv.ParseFloat(partes[1], 64); err == nil {
				v[partes[0]] = x
			}
		}
	}
	for j := 0; j <= NF; j++ {
		x, ok := v[fmt.Sprintf("w%d", j)]
		if !ok {
			return m, fmt.Errorf("falta w%d en %s", j, ruta)
		}
		m.w = append(m.w, x)
	}
	for _, j := range columnasContinuas {
		a, ok1 := v[fmt.Sprintf("media_x%d", j)]
		b, ok2 := v[fmt.Sprintf("desv_x%d", j)]
		if !ok1 || !ok2 {
			return m, fmt.Errorf("falta la media o desviación de x%d: vuelve a ejecutar ml_engine.go", j)
		}
		m.media = append(m.media, a)
		m.desv = append(m.desv, b)
	}
	if pp, ok := v["peso_pos"]; ok && pp > 0 {
		m.pesoPos = pp
	}
	return m, nil
}

// Lee solo las filas de prueba (split = 2) que no son anulaciones masivas
func cargarPrueba(ruta string, m modelo) ([]orden, error) {
	f, err := os.Open(ruta)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 1<<20)
	sc.Scan() // encabezado
	filas := []orden{}
	for sc.Scan() {
		linea := sc.Text()
		if !strings.HasPrefix(linea, "2,") { // no es del conjunto de prueba
			continue
		}
		c := strings.Split(linea, ",")
		if len(c) < 3+NF || c[2] == "1" {
			continue
		}
		var x [NF]float64
		for j := 0; j < NF; j++ {
			x[j], _ = strconv.ParseFloat(c[3+j], 64)
		}
		monto := math.Expm1(x[0]) // x0 = log(1 + monto)
		for k, j := range columnasContinuas {
			x[j] = (x[j] - m.media[k]) / m.desv[k]
		}
		z := m.w[NF]
		for j := 0; j < NF; j++ {
			z += m.w[j] * x[j]
		}
		sector := 6
		for s := 0; s < 7; s++ {
			if x[16+s] == 1 {
				sector = s
			}
		}
		y, _ := strconv.Atoi(c[1])
		filas = append(filas, orden{z: z, p: 1 / (1 + math.Exp(-(z - math.Log(m.pesoPos)))), y: uint8(y), sector: uint8(sector), monto: monto})
	}
	return filas, sc.Err()
}

// ---------------------------------------------------------------------------
// Métricas
// ---------------------------------------------------------------------------

type Corte struct {
	PctRevisado      float64 `json:"pct_revisado"`
	OrdenesRevisadas int     `json:"ordenes_revisadas"`
	AnuladasHalladas int     `json:"anuladas_halladas"`
	Recall           float64 `json:"recall"`    // % de las anuladas que se encuentran
	Precision        float64 `json:"precision"` // % de anuladas dentro de lo revisado
	Lift             float64 `json:"lift"`      // veces mejor que el azar
	MontoHallado     float64 `json:"monto_anulado_hallado"`
	PctMonto         float64 `json:"pct_monto_anulado"` // % del dinero de anuladas que se alcanza
	AnuladasAzar     float64 `json:"anuladas_halladas_al_azar"`
}

// Ordena de mayor a menor riesgo y calcula los resultados al revisar el pct % de mayor riesgo
func evaluarConjunto(filas []orden, pcts []float64) (cortes []Corte, aucpr float64, curva []map[string]float64) {
	sort.Slice(filas, func(i, j int) bool { return filas[i].z > filas[j].z })
	n := len(filas)
	totalAnul, montoAnul := 0, 0.0
	for _, o := range filas {
		totalAnul += int(o.y)
		if o.y == 1 {
			montoAnul += o.monto
		}
	}
	if n == 0 || totalAnul == 0 {
		return
	}
	prev := float64(totalAnul) / float64(n)
	// acumulados
	hits := make([]int, n+1)
	monto := make([]float64, n+1)
	ap := 0.0
	for i, o := range filas {
		hits[i+1] = hits[i] + int(o.y)
		monto[i+1] = monto[i]
		if o.y == 1 {
			monto[i+1] += o.monto
			ap += float64(hits[i+1]) / float64(i+1)
		}
	}
	aucpr = ap / float64(totalAnul)
	corteEn := func(pct float64) Corte {
		k := int(math.Ceil(pct / 100 * float64(n)))
		if k < 1 {
			k = 1
		}
		h := hits[k]
		return Corte{PctRevisado: pct, OrdenesRevisadas: k, AnuladasHalladas: h,
			Recall: 100 * float64(h) / float64(totalAnul), Precision: 100 * float64(h) / float64(k),
			Lift: (float64(h) / float64(k)) / prev, MontoHallado: monto[k], PctMonto: 100 * monto[k] / montoAnul,
			AnuladasAzar: prev * float64(k)}
	}
	for _, p := range pcts {
		cortes = append(cortes, corteEn(p))
	}
	for p := 1; p <= 100; p++ {
		c := corteEn(float64(p))
		curva = append(curva, map[string]float64{"pct_revisado": float64(p), "pct_anuladas": c.Recall, "pct_monto": c.PctMonto})
	}
	return
}

type ResultadoSector struct {
	Sector       string  `json:"sector"`
	Ordenes      int     `json:"ordenes"`
	Anuladas     int     `json:"anuladas"`
	Tasa         float64 `json:"tasa_anulacion"`
	Recall5      float64 `json:"recall_top5"`
	Precision5   float64 `json:"precision_top5"`
	Lift5        float64 `json:"lift_top5"`
	MontoAnulado float64 `json:"monto_anulado"`
	PctMontoTop5 float64 `json:"pct_monto_top5"`
}

type Nivel struct {
	Nivel         string  `json:"nivel"`
	Regla         string  `json:"regla"`
	Ordenes       int     `json:"ordenes"`
	PctOrdenes    float64 `json:"pct_ordenes"`
	Anuladas      int     `json:"anuladas"`
	TasaObservada float64 `json:"tasa_observada"`
	PctAnuladas   float64 `json:"pct_de_las_anuladas"`
}

func main() {
	datos := flag.String("datos", "dataset_limpio.csv", "dataset generado por data_loader.go")
	rutaModelo := flag.String("modelo", "modelo.txt", "modelo generado por ml_engine.go")
	salida := flag.String("salida", "impacto.json", "archivo de resultados para la interfaz web")
	meses := flag.Int("meses-test", 2, "meses que abarca el conjunto de prueba")
	flag.Parse()

	m, err := cargarModelo(*rutaModelo)
	if err != nil {
		fmt.Println("error:", err)
		os.Exit(1)
	}
	filas, err := cargarPrueba(*datos, m)
	if err != nil || len(filas) == 0 {
		fmt.Println("error leyendo el conjunto de prueba:", err)
		os.Exit(1)
	}
	n := len(filas)
	anuladas, montoTotal, montoAnulado := 0, 0.0, 0.0
	for _, o := range filas {
		montoTotal += o.monto
		if o.y == 1 {
			anuladas++
			montoAnulado += o.monto
		}
	}
	prev := float64(anuladas) / float64(n)

	// 1) Resultados globales
	cortes, aucpr, curva := evaluarConjunto(filas, []float64{1, 2, 5, 10, 20})

	// 2) Por sector (el ranking se hace dentro de cada sector)
	porSector := make([][]orden, 7)
	for _, o := range filas {
		porSector[o.sector] = append(porSector[o.sector], o)
	}
	sectores := []ResultadoSector{}
	for s, lista := range porSector {
		if len(lista) == 0 {
			continue
		}
		c, _, _ := evaluarConjunto(lista, []float64{5})
		r := ResultadoSector{Sector: nombresSector[s], Ordenes: len(lista)}
		for _, o := range lista {
			r.Anuladas += int(o.y)
			if o.y == 1 {
				r.MontoAnulado += o.monto
			}
		}
		r.Tasa = 100 * float64(r.Anuladas) / float64(len(lista))
		if len(c) > 0 {
			r.Recall5, r.Precision5, r.Lift5, r.PctMontoTop5 = c[0].Recall, c[0].Precision, c[0].Lift, c[0].PctMonto
		}
		sectores = append(sectores, r)
	}

	// 3) Salud + Saneamiento (servicios críticos para el ciudadano)
	basicos := append(append([]orden{}, porSector[0]...), porSector[5]...)
	cb, _, _ := evaluarConjunto(basicos, []float64{5, 10})
	var basicosAnul int
	for _, o := range basicos {
		basicosAnul += int(o.y)
	}

	// 4) Niveles de riesgo
	nivs := []Nivel{{Nivel: "ALTO", Regla: "probabilidad ≥ 4 %"}, {Nivel: "MEDIO", Regla: "entre 2 % y 4 %"}, {Nivel: "BAJO", Regla: "menor a 2 %"}}
	for _, o := range filas {
		k := 2
		if o.p >= 0.04 {
			k = 0
		} else if o.p >= 0.02 {
			k = 1
		}
		nivs[k].Ordenes++
		nivs[k].Anuladas += int(o.y)
	}
	for k := range nivs {
		if nivs[k].Ordenes > 0 {
			nivs[k].TasaObservada = 100 * float64(nivs[k].Anuladas) / float64(nivs[k].Ordenes)
		}
		nivs[k].PctOrdenes = 100 * float64(nivs[k].Ordenes) / float64(n)
		nivs[k].PctAnuladas = 100 * float64(nivs[k].Anuladas) / float64(anuladas)
	}

	// Salida JSON para la interfaz
	resultado := map[string]interface{}{
		"generado": time.Now().Format(time.RFC3339), "conjunto": "prueba (excluye anulaciones masivas)", "meses_test": *meses,
		"ordenes": n, "anuladas": anuladas, "prevalencia": 100 * prev, "monto_total": montoTotal, "monto_anulado": montoAnulado,
		"auc_pr": aucpr, "auc_pr_azar": prev, "cortes": cortes, "curva": curva, "sectores": sectores, "niveles": nivs,
		"servicios_basicos": map[string]interface{}{
			"descripcion": "Salud y saneamiento", "ordenes": len(basicos), "anuladas": basicosAnul, "cortes": cb},
	}
	js, _ := json.MarshalIndent(resultado, "", "  ")
	if err := os.WriteFile(*salida, js, 0o644); err != nil {
		fmt.Println("error:", err)
		os.Exit(1)
	}

	// Salida en pantalla (para capturas del informe)
	fmt.Println("==================== EVALUACIÓN EXPERIMENTAL (conjunto de prueba) ====================")
	fmt.Printf("Órdenes: %d | anuladas: %d (%.2f %%) | monto total: S/ %.1f millones | monto de anuladas: S/ %.1f millones\n",
		n, anuladas, 100*prev, montoTotal/1e6, montoAnulado/1e6)
	fmt.Printf("AUC-PR: %.4f (azar: %.4f)\n\n", aucpr, prev)
	fmt.Println("Si se revisa solo el X % de mayor riesgo:")
	fmt.Printf("%-8s %-14s %-12s %-10s %-10s %-9s %-14s %s\n", "revisado", "órdenes", "anuladas", "halladas", "precisión", "veces", "% del dinero", "(al azar)")
	for _, c := range cortes {
		fmt.Printf("%-8.0f %-14d %-12d %6.1f %%   %6.2f %%   %5.1f    %6.1f %%       %.0f\n", c.PctRevisado, c.OrdenesRevisadas,
			c.AnuladasHalladas, c.Recall, c.Precision, c.Lift, c.PctMonto, c.AnuladasAzar)
	}
	fmt.Println("\nPor sector (se revisa el 5 % de mayor riesgo de cada sector):")
	fmt.Printf("%-22s %-9s %-9s %-9s %-10s %-10s %s\n", "sector", "órdenes", "anuladas", "tasa", "halladas", "precisión", "veces mejor")
	for _, s := range sectores {
		fmt.Printf("%-22s %-9d %-9d %5.2f %%   %6.1f %%    %6.2f %%    %.1f\n", s.Sector, s.Ordenes, s.Anuladas, s.Tasa, s.Recall5, s.Precision5, s.Lift5)
	}
	fmt.Printf("\nServicios críticos (salud + saneamiento): %d órdenes, %d anuladas\n", len(basicos), basicosAnul)
	for _, c := range cb {
		fmt.Printf("  revisando el %.0f %%: se hallan %.1f %% de las anuladas (%.1f veces mejor que el azar)\n", c.PctRevisado, c.Recall, c.Lift)
	}
	fmt.Println("\nNiveles de riesgo (¿separan bien?):")
	fmt.Printf("%-7s %-18s %-10s %-10s %-10s %-14s %s\n", "nivel", "regla", "órdenes", "% órdenes", "anuladas", "tasa observada", "% de las anuladas")
	for _, v := range nivs {
		fmt.Printf("%-7s %-18s %-10d %6.1f %%    %-10d %6.2f %%        %6.1f %%\n", v.Nivel, v.Regla, v.Ordenes, v.PctOrdenes, v.Anuladas, v.TasaObservada, v.PctAnuladas)
	}
	fmt.Println("\nResultados guardados en", *salida)
}
