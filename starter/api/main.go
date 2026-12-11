package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humagin"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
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
func newAPI(db pinger) (*gin.Engine, huma.API) {
	engine := gin.New()
	// Sem gin.Logger: ele grava a query string, que pode ter dado pessoal.
	engine.Use(gin.Recovery())

	config := huma.DefaultConfig("API", "1.0.0")
	// Sob /api para passar pelo proxy do front.
	config.OpenAPIPath, config.DocsPath, config.SchemasPath = "/api/v1/openapi", "/api/v1/docs", "/api/v1/schemas"
	config.DocsRenderer = huma.DocsRendererSwaggerUI
	config.CreateHooks = nil // sem o campo "$schema" nas respostas
	api := humagin.New(engine, config)

	huma.Register(api, huma.Operation{
		OperationID: "health",
		Method:      http.MethodGet,
		Path:        "/api/v1/health",
		Summary:     "Estado da API e do banco",
		Errors:      []int{http.StatusServiceUnavailable},
	}, func(ctx context.Context, _ *struct{}) (*healthOutput, error) {
		ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		if err := db.Ping(ctx); err != nil {
			return nil, huma.Error503ServiceUnavailable("banco indisponível", err)
		}
		out := &healthOutput{}
		out.Body.Status = "ok"
		return out, nil
	})

	return engine, api
}

func routes(db pinger) http.Handler {
	engine, _ := newAPI(db)
	return engine
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer db.Close()

	addr := os.Getenv("ADDR")
	if addr == "" {
		addr = ":8080"
	}
	srv := &http.Server{
		Addr:              addr,
		Handler:           routes(db),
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
