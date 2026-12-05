// auth.go: inicio de sesión, tokens JWT y control de acceso por rol.
//
// Cómo funciona:
//  1. El usuario envía su usuario y clave a POST /api/login.
//  2. La API compara la clave con el hash guardado (bcrypt). Nunca se guarda la clave en texto.
//  3. Si es correcta, responde con un token JWT firmado (HS256) que vence en 2 horas.
//  4. En cada petición siguiente el cliente envía "Authorization: Bearer <token>".
//  5. La función protegido() verifica la firma, la fecha de vencimiento y el rol.
package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"go.mongodb.org/mongo-driver/mongo"
	"golang.org/x/crypto/bcrypt"
)

const (
	RolAdmin    = "admin"
	RolAnalista = "analista"
)

// Colección "usuarios" de MongoDB
type Usuario struct {
	Nombre    string    `bson:"_id" json:"usuario"`
	HashClave string    `bson:"hash_clave" json:"-"` // nunca se envía al cliente
	Rol       string    `bson:"rol" json:"rol"`
	Creado    time.Time `bson:"creado" json:"creado"`
}

// Colección "accesos": registro de auditoría de los inicios de sesión
type Acceso struct {
	Fecha   time.Time `bson:"fecha" json:"fecha"`
	Usuario string    `bson:"usuario" json:"usuario"`
	Evento  string    `bson:"evento" json:"evento"` // login_ok, login_fallido, bloqueado
	IP      string    `bson:"ip" json:"ip"`
}

var (
	claveJWT        []byte
	usuariosMemoria = map[string]Usuario{} // respaldo si MongoDB no está disponible
	hashFalso       []byte                 // se usa para que un usuario inexistente tarde lo mismo en responder
)

// Prepara la clave secreta de los tokens y crea los usuarios iniciales
func iniciarSeguridad() {
	secreto := os.Getenv("JWT_SECRET")
	if secreto == "" {
		b := make([]byte, 32)
		rand.Read(b)
		secreto = hex.EncodeToString(b)
		registrarLog("AVISO", "JWT_SECRET no está definido: se generó una clave aleatoria (los tokens se invalidan al reiniciar la API)")
	}
	claveJWT = []byte(secreto)
	hashFalso, _ = bcrypt.GenerateFromPassword([]byte("clave-inexistente"), bcrypt.DefaultCost)

	usuarios := []struct{ nombre, rol, variable, defecto string }{
		{"admin", RolAdmin, "ADMIN_CLAVE", "admin2026"},
		{"analista", RolAnalista, "ANALISTA_CLAVE", "analista2026"},
	}
	for _, u := range usuarios {
		clave := os.Getenv(u.variable)
		if clave == "" {
			clave = u.defecto
			registrarLog("AVISO", "%s no está definida: el usuario %s usa la clave de demostración", u.variable, u.nombre)
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(clave), bcrypt.DefaultCost)
		if err != nil {
			continue
		}
		us := Usuario{Nombre: u.nombre, HashClave: string(hash), Rol: u.rol, Creado: time.Now()}
		usuariosMemoria[u.nombre] = us
		guardarUsuario(us)
	}
}

func buscarUsuario(nombre string) (Usuario, bool) {
	if colUsuarios != nil {
		ctx, cancel := contexto()
		defer cancel()
		var u Usuario
		err := colUsuarios.FindOne(ctx, map[string]string{"_id": nombre}).Decode(&u)
		if err == nil {
			return u, true
		}
		if errors.Is(err, mongo.ErrNoDocuments) {
			return Usuario{}, false
		}
	}
	u, ok := usuariosMemoria[nombre]
	return u, ok
}

// ---------------------------------------------------------------------------
// Tokens JWT
// ---------------------------------------------------------------------------

type Claims struct {
	Rol string `json:"rol"`
	jwt.RegisteredClaims
}

func crearToken(u Usuario) (string, time.Time, error) {
	vence := time.Now().Add(2 * time.Hour)
	c := Claims{Rol: u.Rol, RegisteredClaims: jwt.RegisteredClaims{
		Subject:   u.Nombre,
		Issuer:    "api-compras",
		IssuedAt:  jwt.NewNumericDate(time.Now()),
		ExpiresAt: jwt.NewNumericDate(vence),
	}}
	texto, err := jwt.NewWithClaims(jwt.SigningMethodHS256, c).SignedString(claveJWT)
	return texto, vence, err
}

func validarToken(texto string) (*Claims, error) {
	c := &Claims{}
	t, err := jwt.ParseWithClaims(texto, c, func(t *jwt.Token) (interface{}, error) { return claveJWT, nil },
		jwt.WithValidMethods([]string{"HS256"})) // rechaza tokens firmados con otro algoritmo
	if err != nil || !t.Valid {
		return nil, errors.New("token inválido o vencido")
	}
	return c, nil
}

type claveContexto struct{}

func usuarioDe(r *http.Request) *Claims {
	c, _ := r.Context().Value(claveContexto{}).(*Claims)
	return c
}

func contieneRol(roles []string, rol string) bool {
	for _, r := range roles {
		if r == rol {
			return true
		}
	}
	return false
}

// protegido exige un token válido y, si se indican roles, que el usuario tenga uno de ellos.
func protegido(siguiente http.HandlerFunc, roles ...string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		cabecera := r.Header.Get("Authorization")
		if !strings.HasPrefix(cabecera, "Bearer ") {
			responderError(w, 401, "falta el token: envía la cabecera Authorization: Bearer <token>")
			return
		}
		claims, err := validarToken(strings.TrimPrefix(cabecera, "Bearer "))
		if err != nil {
			responderError(w, 401, err.Error())
			return
		}
		if len(roles) > 0 && !contieneRol(roles, claims.Rol) {
			registrarLog("AVISO", "acceso denegado: %s (%s) intentó usar %s", claims.Subject, claims.Rol, r.URL.Path)
			responderError(w, 403, "tu rol no tiene permiso para esta operación")
			return
		}
		if rr, ok := w.(*respuestaRegistrada); ok {
			rr.usuario = claims.Subject // para el registro de accesos
		}
		siguiente(w, r.WithContext(context.WithValue(r.Context(), claveContexto{}, claims)))
	}
}

// ---------------------------------------------------------------------------
// POST /api/login
// ---------------------------------------------------------------------------

func loginHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		responderError(w, 405, "usa el método POST")
		return
	}
	var pedido struct {
		Usuario string `json:"usuario"`
		Clave   string `json:"clave"`
	}
	if err := json.NewDecoder(r.Body).Decode(&pedido); err != nil {
		responderError(w, 400, "el cuerpo no es un JSON válido")
		return
	}
	ip := ipDe(r)
	u, existe := buscarUsuario(strings.TrimSpace(pedido.Usuario))
	hash := hashFalso
	if existe {
		hash = []byte(u.HashClave)
	}
	err := bcrypt.CompareHashAndPassword(hash, []byte(pedido.Clave)) // siempre se compara, exista o no el usuario
	if !existe || err != nil {
		guardarAcceso(Acceso{Fecha: time.Now(), Usuario: pedido.Usuario, Evento: "login_fallido", IP: ip})
		registrarLog("AVISO", "inicio de sesión fallido (usuario %q) desde %s", pedido.Usuario, ip)
		responderError(w, 401, "usuario o clave incorrectos")
		return
	}
	token, vence, err := crearToken(u)
	if err != nil {
		responderError(w, 500, "no se pudo crear el token")
		return
	}
	guardarAcceso(Acceso{Fecha: time.Now(), Usuario: u.Nombre, Evento: "login_ok", IP: ip})
	registrarLog("INFO", "inicio de sesión de %s (%s) desde %s", u.Nombre, u.Rol, ip)
	responderJSON(w, 200, map[string]interface{}{"token": token, "usuario": u.Nombre, "rol": u.Rol, "expira": vence})
}
