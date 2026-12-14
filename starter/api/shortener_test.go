package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/alicebob/miniredis/v2"
	"github.com/danielgtaylor/huma/v2"
)

const testBaseURL = "http://curto.test"

var errDown = errors.New("fora do ar")

type fakeCache struct {
	mu    sync.Mutex
	err   error
	links map[string]target
}

func (f *fakeCache) Ping(context.Context) error { return f.err }

func (f *fakeCache) Reserve(_ context.Context, code string, t target) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if _, taken := f.links[code]; taken || f.err != nil {
		return false, f.err
	}
	if f.links == nil {
		f.links = map[string]target{}
	}
	f.links[code] = t
	return true, nil
}

func (f *fakeCache) Get(_ context.Context, code string) (target, error) {
	t, ok := f.links[code]
	if !ok && f.err == nil {
		return t, errNotFound
	}
	return t, f.err
}

func (f *fakeCache) Delete(ctx context.Context, code string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	delete(f.links, code)
	return nil
}

type fakeStore struct {
	mu       sync.Mutex
	err      error
	hang     bool   // InsertClick espera o prazo do contexto
	onInsert func() // roda dentro de InsertLink
	clicks   []click
}

func (f *fakeStore) Ping(context.Context) error { return f.err }

func (f *fakeStore) InsertLink(ctx context.Context, _ string, _ target) (time.Time, error) {
	if f.onInsert != nil {
		f.onInsert()
	}
	if err := ctx.Err(); err != nil {
		return time.Time{}, err
	}
	return time.Now().UTC(), f.err
}

func (f *fakeStore) InsertClick(ctx context.Context, c click) error {
	if f.hang {
		<-ctx.Done()
		return ctx.Err()
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.clicks = append(f.clicks, c)
	return f.err
}

func (f *fakeStore) ListLinks(context.Context, int, int) ([]linkWithClicks, int, error) {
	return []linkWithClicks{{Link: Link{ShortCode: "aaaaaaa"}}}, 1, f.err
}

func (f *fakeStore) Stats(context.Context, string) (stats, error) { return stats{}, errNotFound }

func do(links linkCache, db store, req *http.Request) *httptest.ResponseRecorder {
	engine, _ := newAPI(links, db, testBaseURL)
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	return rec
}

func shortenRequest(body string) *http.Request {
	req := httptest.NewRequest(http.MethodPost, "/api/v1/shorten", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	return req
}

func get(path string) *http.Request { return httptest.NewRequest(http.MethodGet, path, nil) }

func TestShortenValidation(t *testing.T) {
	long := "https://exemplo.com/" + strings.Repeat("a", 2048)
	for _, tc := range []struct {
		name, body string
		want       int
	}{
		{"http", `{"url":"http://exemplo.com"}`, 201},
		{"https com query", `{"url":"https://exemplo.com/a?b=ação"}`, 201},
		{"expira no futuro", `{"url":"https://exemplo.com","expiresAt":"2999-01-01T00:00:00Z"}`, 201},
		{"vazia", `{"url":""}`, 400},
		{"sem esquema", `{"url":"exemplo.com"}`, 400},
		{"sem host", `{"url":"https:///a"}`, 400},
		{"só porta", `{"url":"http://:80"}`, 400},
		{"ftp", `{"url":"ftp://exemplo.com"}`, 400},
		{"javascript", `{"url":"javascript:alert(1)"}`, 400},
		{"quebra de linha", `{"url":"https://exemplo.com/\r\nSet-Cookie: a=b"}`, 400},
		{"expira no passado", `{"url":"https://exemplo.com","expiresAt":"2020-01-01T00:00:00Z"}`, 400},
		{"ano 10000 em UTC", `{"url":"https://exemplo.com","expiresAt":"9999-12-31T23:59:59-23:00"}`, 400},
		{"campo ausente", `{}`, 422},
		{"tipo errado", `{"url":1}`, 422},
		{"longa demais", `{"url":"` + long + `"}`, 422},
		{"data inválida", `{"url":"https://exemplo.com","expiresAt":"amanhã"}`, 422},
	} {
		t.Run(tc.name, func(t *testing.T) {
			links := &fakeCache{}
			rec := do(links, &fakeStore{}, shortenRequest(tc.body))
			if rec.Code != tc.want {
				t.Fatalf("status = %d, want %d: %s", rec.Code, tc.want, rec.Body)
			}
			if created := len(links.links) == 1; created != (tc.want == 201) {
				t.Fatalf("link criado = %v com status %d", created, rec.Code)
			}
		})
	}
}

func TestShortenResponse(t *testing.T) {
	rec := do(&fakeCache{}, &fakeStore{}, shortenRequest(`{"url":"https://exemplo.com/a"}`))
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	code, _ := body["shortCode"].(string)
	expiresAt, present := body["expiresAt"]
	if !codePattern.MatchString(code) || body["shortUrl"] != testBaseURL+"/"+code ||
		body["originalUrl"] != "https://exemplo.com/a" || !present || expiresAt != nil {
		t.Fatalf("body = %s", rec.Body)
	}
}

func TestRandomCode(t *testing.T) {
	seen := map[string]bool{}
	for range 1000 {
		code := randomCode()
		if !codePattern.MatchString(code) || seen[code] {
			t.Fatalf("código inválido ou repetido: %q", code)
		}
		seen[code] = true
	}
}

func TestCodeCollision(t *testing.T) {
	for _, tc := range []struct {
		name    string
		freeAt  int // tentativa em que sai um código livre
		wantErr bool
	}{
		{"quinta tentativa serve", 5, false},
		{"desiste depois de cinco", 6, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			attempts := 0
			s := &shortener{
				links: &fakeCache{links: map[string]target{"ocupado": {URL: "https://antigo.com"}}},
				db:    &fakeStore{},
				newCode: func() string {
					if attempts++; attempts == tc.freeAt {
						return "livre00"
					}
					return "ocupado"
				},
			}
			in := &shortenInput{}
			in.Body.URL = "https://exemplo.com"
			_, err := s.shorten(context.Background(), in)
			var status huma.StatusError
			if errors.As(err, &status); tc.wantErr != (err != nil && status.GetStatus() == 503) || attempts != 5 {
				t.Fatalf("err = %v, tentativas = %d", err, attempts)
			}
			if got := s.links.(*fakeCache).links["ocupado"].URL; got != "https://antigo.com" {
				t.Fatalf("link existente sobrescrito: %s", got)
			}
		})
	}
}

func TestConcurrentCollision(t *testing.T) {
	links := &fakeCache{}
	var mu sync.Mutex
	calls := 0
	// Os dois primeiros sorteios dão o mesmo código.
	s := &shortener{links: links, db: &fakeStore{}, newCode: func() string {
		mu.Lock()
		defer mu.Unlock()
		if calls++; calls <= 2 {
			return "repetid"
		}
		return randomCode()
	}}
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() {
			in := &shortenInput{}
			in.Body.URL = "https://exemplo.com"
			if _, err := s.shorten(context.Background(), in); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if len(links.links) != 2 {
		t.Fatalf("links = %d, want 2", len(links.links))
	}
}

func TestRedirect(t *testing.T) {
	past := time.Now().Add(-time.Second)
	links := &fakeCache{links: map[string]target{
		"ativo00": {URL: "https://exemplo.com/a?b=1"},
		"expirou": {URL: "https://exemplo.com", ExpiresAt: &past},
	}}
	for _, tc := range []struct {
		name, path string
		want       int
		clicks     int
	}{
		{"ativo", "/ativo00", 302, 1},
		{"expirado", "/expirou", 410, 0},
		{"inexistente", "/naoexis", 404, 0},
		{"curto demais", "/abc", 404, 0},
		{"longo demais", "/abcdefgh", 404, 0},
		{"fora do alfabeto", "/abc-def", 404, 0},
		{"stats fora do formato", "/api/v1/stats/abc-def", 404, 0},
		{"stats inexistente", "/api/v1/stats/naoexis", 404, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db := &fakeStore{}
			rec := do(links, db, get(tc.path))
			if rec.Code != tc.want || len(db.clicks) != tc.clicks {
				t.Fatalf("status = %d, cliques = %d", rec.Code, len(db.clicks))
			}
			if tc.want == 302 && (rec.Header().Get("Location") != "https://exemplo.com/a?b=1" || rec.Header().Get("Cache-Control") != "no-store") {
				t.Fatalf("headers = %v", rec.Header())
			}
		})
	}
}

func TestRedisDown(t *testing.T) {
	for _, req := range []*http.Request{shortenRequest(`{"url":"https://exemplo.com"}`), get("/abcdefg")} {
		if rec := do(&fakeCache{err: errDown}, &fakeStore{}, req); rec.Code != 503 {
			t.Errorf("%s %s: status = %d, want 503", req.Method, req.URL.Path, rec.Code)
		}
	}
}

func TestRedirectSurvivesPostgres(t *testing.T) {
	var logs bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(previous) })

	for name, db := range map[string]*fakeStore{
		"fora do ar": {err: errors.New("recusado: 203.0.113.7 agente-secreto origem.test")},
		"travado":    {hang: true},
	} {
		t.Run(name, func(t *testing.T) {
			logs.Reset()
			req := get("/abcdefg")
			req.RemoteAddr = "203.0.113.7:1234"
			req.Header.Set("User-Agent", "agente-secreto")
			req.Header.Set("Referer", "https://origem.test/a")
			start := time.Now()
			rec := do(&fakeCache{links: map[string]target{"abcdefg": {URL: "https://exemplo.com"}}}, db, req)
			if rec.Code != 302 || time.Since(start) > 2*time.Second {
				t.Fatalf("status = %d em %s", rec.Code, time.Since(start))
			}
			if !strings.Contains(logs.String(), "clique perdido") {
				t.Fatalf("erro não registrado: %q", logs.String())
			}
			for _, pii := range []string{"203.0.113.7", "agente-secreto", "origem.test"} {
				if strings.Contains(logs.String(), pii) {
					t.Errorf("log contém %q: %s", pii, logs.String())
				}
			}
		})
	}
}

func TestShortenUndoesRedisWhenPostgresFails(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	links := &fakeCache{}
	// O cliente desiste durante o INSERT: a limpeza precisa rodar mesmo assim.
	db := &fakeStore{err: errDown, onInsert: cancel}
	rec := do(links, db, shortenRequest(`{"url":"https://exemplo.com"}`).WithContext(ctx))
	if rec.Code != 503 || len(links.links) != 0 {
		t.Fatalf("status = %d, chaves no Redis = %d", rec.Code, len(links.links))
	}
}

func TestShortenKeepsLinkWhenClientLeaves(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	links := &fakeCache{}
	rec := do(links, &fakeStore{}, shortenRequest(`{"url":"https://exemplo.com"}`).WithContext(ctx))
	if rec.Code != 201 || len(links.links) != 1 {
		t.Fatalf("status = %d, chaves no Redis = %d", rec.Code, len(links.links))
	}
}

func TestRedisCache(t *testing.T) {
	ctx := context.Background()
	cache, err := newRedisCache("redis://" + miniredis.RunT(t).Addr())
	if err != nil {
		t.Fatal(err)
	}
	defer cache.client.Close()

	if _, err := cache.Get(ctx, "abcdefg"); !errors.Is(err, errNotFound) {
		t.Fatalf("antes de criar: err = %v", err)
	}
	if ok, err := cache.Reserve(ctx, "abcdefg", target{URL: "https://primeiro.com"}); !ok || err != nil {
		t.Fatalf("primeira reserva = %v, %v", ok, err)
	}
	if ok, err := cache.Reserve(ctx, "abcdefg", target{URL: "https://segundo.com"}); ok || err != nil {
		t.Fatalf("segunda reserva = %v, %v", ok, err)
	}
	if got, err := cache.Get(ctx, "abcdefg"); err != nil || got.URL != "https://primeiro.com" {
		t.Fatalf("vínculo = %+v, %v", got, err)
	}
}

func TestClientIP(t *testing.T) {
	for _, tc := range []struct{ name, remote, forwarded, want string }{
		{"proxy da rede do Docker", "172.18.0.5:1234", "203.0.113.7", "203.0.113.7"},
		{"cliente público não forja", "198.51.100.1:1234", "203.0.113.7", "198.51.100.1"},
		{"IPv6", "[2001:db8::1]:1234", "", "2001:db8::1"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db := &fakeStore{}
			req := get("/abcdefg")
			req.RemoteAddr = tc.remote
			if tc.forwarded != "" {
				req.Header.Set("X-Forwarded-For", tc.forwarded)
			}
			do(&fakeCache{links: map[string]target{"abcdefg": {URL: "https://exemplo.com"}}}, db, req)
			if len(db.clicks) != 1 || db.clicks[0].IP == nil || db.clicks[0].IP.String() != tc.want {
				t.Fatalf("cliques = %+v, want IP %s", db.clicks, tc.want)
			}
		})
	}
}

func TestNewClick(t *testing.T) {
	for _, tc := range []struct{ name, referrer, wantHost string }{
		{"host sem porta e minúsculo", "https://Exemplo.com:8443/a?cpf=1", "exemplo.com"},
		{"vazio", "", ""},
		{"não é URL", "::lixo", ""},
		{"outro esquema", "android-app://com.exemplo", ""},
		{"host com byte inválido", "http://a%ff.com/", ""},
		{"longo", "https://exemplo.com/" + strings.Repeat("ã", 3000), "exemplo.com"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := ""
			if c := newClick("abcdefg", tc.referrer, "", ""); c.ReferrerHost != nil {
				got = *c.ReferrerHost
			}
			if got != tc.wantHost {
				t.Fatalf("host = %q, want %q", got, tc.wantHost)
			}
		})
	}

	c := newClick("abcdefg", "https://exemplo.com/"+strings.Repeat("ã", 3000), "\xff\x00"+strings.Repeat("é", 600), "lixo")
	if n := utf8.RuneCountInString(*c.Referrer); n != 2048 || !utf8.ValidString(*c.Referrer) {
		t.Errorf("referrer com %d caracteres", n)
	}
	if *c.UserAgent != strings.Repeat("é", 512) {
		t.Errorf("user-agent = %q", *c.UserAgent)
	}
	if empty := newClick("abcdefg", "", "", ""); c.IP != nil || empty.UserAgent != nil || empty.Referrer != nil {
		t.Error("ausente deveria ser nil")
	}
}

func TestList(t *testing.T) {
	rec := do(&fakeCache{}, &fakeStore{}, get("/api/v1/urls"))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), testBaseURL+"/aaaaaaa") {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body)
	}
	for _, query := range []string{"limit=0", "limit=101", "offset=-1", "limit=x"} {
		if rec := do(&fakeCache{}, &fakeStore{}, get("/api/v1/urls?"+query)); rec.Code != 422 {
			t.Errorf("%s: status = %d, want 422", query, rec.Code)
		}
	}
	if rec := do(&fakeCache{}, &fakeStore{err: errDown}, get("/api/v1/urls")); rec.Code != 503 {
		t.Errorf("postgres fora: status = %d, want 503", rec.Code)
	}
}
