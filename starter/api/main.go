package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"runtime/debug"
	"syscall"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humagin"
	"github.com/gin-gonic/gin"
)

type pinger interface {
	Ping(context.Context) error
}

func init() {
	gin.SetMode(gin.ReleaseMode)

	// A Huma devolve err.Error() ao cliente; em 500 o detalhe fica só no log.
	newError := huma.NewError
	huma.NewError = func(status int, msg string, errs ...error) huma.StatusError {
		if status >= http.StatusInternalServerError {
			for _, err := range errs {
				slog.Error(msg, "status", status, "err", err)
			}
			errs = nil
		}
		return newError(status, msg, errs...)
	}
}

type healthOutput struct {
	Body struct {
		Status string `json:"status" example:"ok" doc:"Estado da API"`
	}
}

// Toda rota entra por huma.Register: é de onde sai a documentação (/api/v1/docs).
func newAPI(links linkCache, db store, baseURL string) (*gin.Engine, huma.API) {
	engine := gin.New()
	// Todo host de rede privada é confiável aqui: no Docker, o IP do nginx varia. Quem alcança a
	// API direto (porta 8090) pode forjar o X-Forwarded-For. Em produção, não publique a porta
	// da API e confie só no endereço do proxy.
	if err := engine.SetTrustedProxies([]string{
		"127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "::1/128", "fc00::/7",
	}); err != nil {
		panic(err) // lista constante: só falha por erro de código
	}
	// Sem gin.Logger: ele grava o IP e a query string. O Recovery padrão também pode gravar os cabeçalhos do pedido.
	engine.Use(gin.RecoveryWithWriter(nil, func(c *gin.Context, recovered any) {
		slog.Error("panic", "err", recovered, "stack", string(debug.Stack()))
		c.AbortWithStatus(http.StatusInternalServerError)
	}))

	config := huma.DefaultConfig("API", "1.0.0")
	// Sob /api para passar pelo proxy do front.
	config.OpenAPIPath, config.DocsPath, config.SchemasPath = "/api/v1/openapi", "/api/v1/docs", "/api/v1/schemas"
	config.DocsRenderer = huma.DocsRendererSwaggerUI
	config.CreateHooks = nil // sem o campo "$schema" nas respostas
	api := humagin.New(engine, config)
	// Banco travado não segura o pedido.
	api.UseMiddleware(func(ctx huma.Context, next func(huma.Context)) {
		limited, cancel := context.WithTimeout(ctx.Context(), 3*time.Second)
		defer cancel()
		next(huma.WithContext(ctx, limited))
	})

	huma.Register(api, huma.Operation{
		OperationID: "health",
		Method:      http.MethodGet,
		Path:        "/api/v1/health",
		Summary:     "Estado da API, do Postgres e do Redis",
		Errors:      []int{http.StatusServiceUnavailable},
	}, func(ctx context.Context, _ *struct{}) (*healthOutput, error) {
		ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		if err := db.Ping(ctx); err != nil {
			return nil, huma.Error503ServiceUnavailable("banco indisponível", err)
		}
		if err := links.Ping(ctx); err != nil {
			return nil, huma.Error503ServiceUnavailable("redis indisponível", err)
		}
		out := &healthOutput{}
		out.Body.Status = "ok"
		return out, nil
	})

	(&shortener{links: links, db: db, baseURL: baseURL, newCode: randomCode}).register(api)

	return engine, api
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db, err := newPGStore(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer db.Close()

	links, err := newRedisCache(os.Getenv("REDIS_URL"))
	if err != nil {
		return err
	}
	defer links.client.Close()

	baseURL := os.Getenv("PUBLIC_BASE_URL")
	if _, ok := parseHTTPURL(baseURL); !ok {
		return errors.New("PUBLIC_BASE_URL ausente ou inválida")
	}
	engine, _ := newAPI(links, db, baseURL)

	addr := os.Getenv("ADDR")
	if addr == "" {
		addr = ":8080"
	}
	srv := &http.Server{
		Addr:              addr,
		Handler:           engine,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       time.Minute,
	}

	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	slog.Info("listening", "addr", addr)

	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdown); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func main() {
	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}
