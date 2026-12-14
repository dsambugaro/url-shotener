package main

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humagin"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	alphabet      = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
	codeLength    = 7
	codeAttempts  = 5
	clickTimeout  = 500 * time.Millisecond
	insertTimeout = 3 * time.Second
	maxReferrer   = 2048
	maxUserAgent  = 512
)

var (
	codePattern = regexp.MustCompile(`^[A-Za-z0-9]{7}$`)
	errNotFound = errors.New("não encontrado")
)

// target é o valor guardado no Redis em link:<code>.
type target struct {
	URL       string     `json:"url"`
	ExpiresAt *time.Time `json:"expiresAt"`
}

// linkCache é o vínculo código → URL (Redis).
type linkCache interface {
	pinger
	// Reserve devolve false se o código já existe.
	Reserve(ctx context.Context, code string, t target) (bool, error)
	// Get devolve errNotFound se o código não existe.
	Get(ctx context.Context, code string) (target, error)
	Delete(ctx context.Context, code string) error
}

// store guarda os metadados da listagem e os cliques (Postgres).
type store interface {
	pinger
	InsertLink(ctx context.Context, code string, t target) (createdAt time.Time, err error)
	InsertClick(ctx context.Context, c click) error
	ListLinks(ctx context.Context, limit, offset int) (links []linkWithClicks, total int, err error)
	// Stats devolve errNotFound se o código não existe.
	Stats(ctx context.Context, code string) (stats, error)
}

type click struct {
	Code         string
	Referrer     *string
	ReferrerHost *string
	UserAgent    *string
	IP           *netip.Addr
}

// Exportada porque a Huma ignora, na documentação, struct embutida não exportada.
type Link struct {
	ShortCode   string     `json:"shortCode" example:"aB3xY9z" doc:"Código de 7 caracteres [A-Za-z0-9]"`
	ShortURL    string     `json:"shortUrl" example:"http://localhost:3000/aB3xY9z" doc:"Endereço curto completo"`
	OriginalURL string     `json:"originalUrl" example:"https://exemplo.com/artigo" doc:"URL de destino"`
	CreatedAt   time.Time  `json:"createdAt" doc:"Criação, em UTC"`
	ExpiresAt   *time.Time `json:"expiresAt" doc:"Expiração, em UTC; null se o link não expira"`
}

type linkWithClicks struct {
	Link
	Clicks int `json:"clicks" minimum:"0" doc:"Total de cliques"`
}

type dayClicks struct {
	Date   string `json:"date" format:"date" example:"2026-01-31" doc:"Dia em UTC"`
	Clicks int    `json:"clicks" minimum:"0" doc:"Cliques no dia"`
}

type referrerClicks struct {
	Referrer string `json:"referrer" example:"exemplo.com" doc:"Host de origem, ou (direto)"`
	Clicks   int    `json:"clicks" minimum:"1" doc:"Cliques vindos desse host"`
}

type recentClick struct {
	ClickedAt time.Time `json:"clickedAt" doc:"Momento do acesso, em UTC"`
	Referrer  string    `json:"referrer" example:"exemplo.com" doc:"Host de origem, ou (direto)"`
	UserAgent *string   `json:"userAgent" maxLength:"512" doc:"User-agent; null se não enviado"`
	IP        *string   `json:"ip" example:"203.0.113.7" doc:"IP do visitante; null se desconhecido"`
}

type stats struct {
	Link
	TotalClicks  int              `json:"totalClicks" minimum:"0" doc:"Total de cliques desde a criação"`
	ClicksByDay  []dayClicks      `json:"clicksByDay" nullable:"false" minItems:"30" maxItems:"30" doc:"Últimos 30 dias em UTC, incluindo hoje, em ordem crescente"`
	TopReferrers []referrerClicks `json:"topReferrers" nullable:"false" maxItems:"10" doc:"Hosts com mais cliques, do maior para o menor"`
	RecentClicks []recentClick    `json:"recentClicks" nullable:"false" maxItems:"20" doc:"Cliques mais recentes primeiro"`
}

type shortenInput struct {
	Body struct {
		// Sem format:"uri": URL inválida é 400 no handler, não 422 no schema.
		URL       string     `json:"url" maxLength:"2048" example:"https://exemplo.com/artigo" doc:"URL de destino, http ou https"`
		ExpiresAt *time.Time `json:"expiresAt,omitempty" doc:"Expiração opcional, no futuro"`
	}
}

type shortenOutput struct{ Body Link }

type CodeInput struct {
	// Sem pattern: código fora do formato é 404 no handler, não 422 no schema.
	Code string `path:"code" example:"aB3xY9z" doc:"Código de 7 caracteres [A-Za-z0-9]; outro formato responde 404"`
}

type redirectInput struct {
	CodeInput
	referrer, userAgent, ip string
}

// Resolve lê do pedido o que vai para o clique. O IP depende dos proxies confiáveis do Gin.
func (i *redirectInput) Resolve(ctx huma.Context) []error {
	i.referrer, i.userAgent = ctx.Header("Referer"), ctx.Header("User-Agent")
	i.ip = humagin.Unwrap(ctx).ClientIP()
	return nil
}

type redirectOutput struct {
	Location     string `header:"Location" doc:"URL original"`
	CacheControl string `header:"Cache-Control" doc:"Sempre no-store, para todo acesso contar"`
}

type listInput struct {
	Limit  int `query:"limit" minimum:"1" maximum:"100" default:"20" doc:"Itens por página"`
	Offset int `query:"offset" minimum:"0" default:"0" doc:"Itens a pular"`
}

type listOutput struct {
	Body struct {
		Items []linkWithClicks `json:"items" nullable:"false" maxItems:"100" doc:"Links, do mais recente para o mais antigo"`
		Total int              `json:"total" minimum:"0" doc:"Total de links criados"`
	}
}

type statsOutput struct{ Body stats }

type shortener struct {
	links   linkCache
	db      store
	baseURL string
	newCode func() string
}

func (s *shortener) register(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID:   "shorten",
		Method:        http.MethodPost,
		Path:          "/api/v1/shorten",
		Summary:       "Cria um link curto",
		DefaultStatus: http.StatusCreated,
		Errors:        []int{http.StatusBadRequest, http.StatusUnprocessableEntity, http.StatusServiceUnavailable},
	}, s.shorten)
	huma.Register(api, huma.Operation{
		OperationID:   "redirect",
		Method:        http.MethodGet,
		Path:          "/{code}",
		Summary:       "Redireciona para a URL original e registra o clique",
		DefaultStatus: http.StatusFound,
		Errors:        []int{http.StatusNotFound, http.StatusGone, http.StatusServiceUnavailable},
	}, s.redirect)
	huma.Register(api, huma.Operation{
		OperationID: "list-urls",
		Method:      http.MethodGet,
		Path:        "/api/v1/urls",
		Summary:     "Lista os links, do mais recente para o mais antigo",
		Errors:      []int{http.StatusUnprocessableEntity, http.StatusServiceUnavailable},
	}, s.list)
	huma.Register(api, huma.Operation{
		OperationID: "stats",
		Method:      http.MethodGet,
		Path:        "/api/v1/stats/{code}",
		Summary:     "Estatísticas de cliques de um link",
		Errors:      []int{http.StatusNotFound, http.StatusServiceUnavailable},
	}, s.stats)
}

func (s *shortener) shorten(ctx context.Context, in *shortenInput) (*shortenOutput, error) {
	if _, ok := parseHTTPURL(in.Body.URL); !ok {
		return nil, huma.Error400BadRequest("URL inválida: use um endereço http:// ou https://")
	}
	t := target{URL: in.Body.URL}
	if in.Body.ExpiresAt != nil {
		// Microssegundo é a precisão do Postgres.
		expiresAt := in.Body.ExpiresAt.UTC().Truncate(time.Microsecond)
		if !expiresAt.After(time.Now()) {
			return nil, huma.Error400BadRequest("A expiração precisa estar no futuro")
		}
		// O fuso pode empurrar 9999 para 10000 em UTC, que a RFC 3339 não representa.
		if expiresAt.Year() > 9999 {
			return nil, huma.Error400BadRequest("A expiração precisa ser até o ano 9999, em UTC")
		}
		t.ExpiresAt = &expiresAt
	}

	code, err := s.reserveCode(ctx, t)
	if err != nil {
		return nil, huma.Error503ServiceUnavailable("não foi possível criar o link", err)
	}
	// Sem o cancelamento do pedido: se o cliente sair depois do commit, o INSERT pareceria
	// falho, a chave seria apagada e o link ficaria na lista respondendo 404.
	insertCtx, cancelInsert := context.WithTimeout(context.WithoutCancel(ctx), insertTimeout)
	defer cancelInsert()
	createdAt, err := s.db.InsertLink(insertCtx, code, t)
	if err != nil {
		// Prazo próprio: o do INSERT pode ter acabado, e a chave precisa sair mesmo assim.
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancel()
		if delErr := s.links.Delete(cleanup, code); delErr != nil {
			slog.Error("link sem metadados ficou no Redis", "code", code, "err", delErr)
		}
		return nil, huma.Error503ServiceUnavailable("não foi possível criar o link", err)
	}
	return &shortenOutput{Link{code, s.shortURL(code), t.URL, createdAt, t.ExpiresAt}}, nil
}

func (s *shortener) reserveCode(ctx context.Context, t target) (string, error) {
	for range codeAttempts {
		code := s.newCode()
		if ok, err := s.links.Reserve(ctx, code, t); ok || err != nil {
			return code, err
		}
	}
	return "", fmt.Errorf("%d colisões de código seguidas", codeAttempts)
}

func (s *shortener) redirect(ctx context.Context, in *redirectInput) (*redirectOutput, error) {
	if !codePattern.MatchString(in.Code) {
		return nil, huma.Error404NotFound("link não encontrado")
	}
	t, err := s.links.Get(ctx, in.Code)
	if errors.Is(err, errNotFound) {
		return nil, huma.Error404NotFound("link não encontrado")
	}
	if err != nil {
		return nil, huma.Error503ServiceUnavailable("serviço indisponível", err)
	}
	if t.ExpiresAt != nil && !time.Now().Before(*t.ExpiresAt) {
		return nil, huma.Error410Gone("link expirado")
	}

	// Sem o cancelamento do pedido: o acesso conta mesmo se o visitante fechar a conexão.
	clickCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), clickTimeout)
	defer cancel()
	if err := s.db.InsertClick(clickCtx, newClick(in.Code, in.referrer, in.userAgent, in.ip)); err != nil {
		slog.Error("clique perdido", "code", in.Code, "reason", clickErrorReason(err))
	}
	return &redirectOutput{Location: t.URL, CacheControl: "no-store"}, nil
}

func (s *shortener) list(ctx context.Context, in *listInput) (*listOutput, error) {
	items, total, err := s.db.ListLinks(ctx, in.Limit, in.Offset)
	if err != nil {
		return nil, huma.Error503ServiceUnavailable("banco indisponível", err)
	}
	for i := range items {
		items[i].ShortURL = s.shortURL(items[i].ShortCode)
	}
	out := &listOutput{}
	out.Body.Items, out.Body.Total = items, total
	return out, nil
}

func (s *shortener) stats(ctx context.Context, in *CodeInput) (*statsOutput, error) {
	if !codePattern.MatchString(in.Code) {
		return nil, huma.Error404NotFound("link não encontrado")
	}
	st, err := s.db.Stats(ctx, in.Code)
	if errors.Is(err, errNotFound) {
		return nil, huma.Error404NotFound("link não encontrado")
	}
	if err != nil {
		return nil, huma.Error503ServiceUnavailable("banco indisponível", err)
	}
	st.ShortURL = s.shortURL(st.ShortCode)
	return &statsOutput{st}, nil
}

func (s *shortener) shortURL(code string) string {
	return strings.TrimRight(s.baseURL, "/") + "/" + code
}

func randomCode() string {
	b := make([]byte, codeLength)
	for i := range b {
		// crypto/rand não devolve erro desde o Go 1.24: aborta o processo.
		n, _ := rand.Int(rand.Reader, big.NewInt(int64(len(alphabet))))
		b[i] = alphabet[n.Int64()]
	}
	return string(b)
}

func parseHTTPURL(raw string) (*url.URL, bool) {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" {
		return nil, false
	}
	return u, true
}

func newClick(code, referrer, userAgent, ip string) click {
	c := click{Code: code, Referrer: cleanText(referrer, maxReferrer), UserAgent: cleanText(userAgent, maxUserAgent)}
	if c.Referrer != nil {
		// O host vem decodificado, e "%ff" vira byte inválido: conta como (direto).
		if u, ok := parseHTTPURL(*c.Referrer); ok && utf8.ValidString(u.Hostname()) {
			host := strings.ToLower(u.Hostname())
			c.ReferrerHost = &host
		}
	}
	if addr, err := netip.ParseAddr(ip); err == nil {
		c.IP = &addr
	}
	return c
}

// cleanText devolve texto que o Postgres aceita (UTF-8 válido, sem NUL), com até limit caracteres; nil se vazio.
func cleanText(s string, limit int) *string {
	s = strings.ReplaceAll(strings.ToValidUTF8(s, ""), "\x00", "")
	if r := []rune(s); len(r) > limit {
		s = string(r[:limit])
	}
	if s == "" {
		return nil
	}
	return &s
}

// clickErrorReason evita err.Error(): a mensagem do Postgres pode repetir o valor recusado (IP, user-agent).
func clickErrorReason(err error) string {
	var pgErr *pgconn.PgError
	switch {
	case errors.As(err, &pgErr):
		return "sqlstate " + pgErr.Code
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	default:
		return fmt.Sprintf("%T", err)
	}
}
