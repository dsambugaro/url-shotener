package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
)

func TestHealth(t *testing.T) {
	for _, tc := range []struct {
		name              string
		redisErr, postErr error
		want              int
	}{
		{"tudo no ar", nil, nil, http.StatusOK},
		{"postgres fora", nil, errDown, http.StatusServiceUnavailable},
		{"redis fora", errDown, nil, http.StatusServiceUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			engine, _ := newAPI(&fakeCache{err: tc.redisErr}, &fakeStore{err: tc.postErr}, testBaseURL)
			rec := httptest.NewRecorder()
			engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/health", nil))
			if rec.Code != tc.want {
				t.Fatalf("status = %d, want %d", rec.Code, tc.want)
			}
		})
	}
}

func TestEveryRouteIsDocumented(t *testing.T) {
	engine, api := newAPI(&fakeCache{}, &fakeStore{}, testBaseURL)
	versioned := regexp.MustCompile(`^/api/v\d+/`)
	param := regexp.MustCompile(`[:*](\w+)`)
	for _, r := range engine.Routes() {
		// O link curto é a única exceção: precisa ser curto.
		shortLink := r.Method == http.MethodGet && r.Path == "/:code"
		if !shortLink && !versioned.MatchString(r.Path) {
			t.Errorf("%s %s sem versão: use /api/v<número>/", r.Method, r.Path)
		}
		// As próprias rotas da documentação.
		if strings.HasPrefix(r.Path, "/api/v1/openapi") || strings.HasPrefix(r.Path, "/api/v1/docs") || strings.HasPrefix(r.Path, "/api/v1/schemas") {
			continue
		}
		var op *huma.Operation
		if item := api.OpenAPI().Paths[param.ReplaceAllString(r.Path, "{$1}")]; item != nil {
			op = map[string]*huma.Operation{
				http.MethodGet: item.Get, http.MethodPost: item.Post, http.MethodPut: item.Put,
				http.MethodPatch: item.Patch, http.MethodDelete: item.Delete,
				http.MethodHead: item.Head, http.MethodOptions: item.Options,
			}[r.Method]
		}
		if op == nil || op.Summary == "" {
			t.Errorf("%s %s sem documentação: registre com huma.Register e Summary", r.Method, r.Path)
		}
	}
}

// openapi.yaml é a cópia versionada da documentação; `make openapi` atualiza.
func TestOpenAPIFileIsCurrent(t *testing.T) {
	_, api := newAPI(&fakeCache{}, &fakeStore{}, testBaseURL)
	want, err := api.OpenAPI().YAML()
	if err != nil {
		t.Fatal(err)
	}
	if os.Getenv("UPDATE_OPENAPI") != "" {
		if err := os.WriteFile("openapi.yaml", want, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got, err := os.ReadFile("openapi.yaml")
	if err != nil || string(got) != string(want) {
		t.Fatalf("openapi.yaml ausente ou desatualizado: rode `make openapi` (%v)", err)
	}
}

func TestInternalErrorIsNotExposed(t *testing.T) {
	engine, api := newAPI(&fakeCache{}, &fakeStore{}, testBaseURL)
	huma.Get(api, "/api/v1/boom", func(context.Context, *struct{}) (*struct{}, error) {
		return nil, errors.New("senha=123")
	})
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/boom", nil))
	if rec.Code != http.StatusInternalServerError || strings.Contains(rec.Body.String(), "senha") {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body)
	}
}
