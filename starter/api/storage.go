package main

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type redisCache struct{ client *redis.Client }

func newRedisCache(url string) (*redisCache, error) {
	opts, err := redis.ParseURL(url)
	if err != nil {
		return nil, err
	}
	// Sem isto o cliente ignora o prazo do contexto e um Redis travado segura o pedido.
	opts.ContextTimeoutEnabled = true
	opts.DialTimeout, opts.ReadTimeout, opts.WriteTimeout = time.Second, time.Second, time.Second
	opts.MaxRetries, opts.DialerRetries = 1, 1
	return &redisCache{redis.NewClient(opts)}, nil
}

func (r *redisCache) Ping(ctx context.Context) error { return r.client.Ping(ctx).Err() }

func (r *redisCache) Reserve(ctx context.Context, code string, t target) (bool, error) {
	value, err := json.Marshal(t)
	if err != nil {
		return false, err
	}
	// Sem TTL: com ele a chave sumiria e o 410 viraria 404.
	return r.client.SetNX(ctx, "link:"+code, value, 0).Result()
}

func (r *redisCache) Get(ctx context.Context, code string) (target, error) {
	var t target
	value, err := r.client.Get(ctx, "link:"+code).Bytes()
	if errors.Is(err, redis.Nil) {
		return t, errNotFound
	}
	if err != nil {
		return t, err
	}
	return t, json.Unmarshal(value, &t)
}

func (r *redisCache) Delete(ctx context.Context, code string) error {
	return r.client.Del(ctx, "link:"+code).Err()
}

type pgStore struct{ *pgxpool.Pool }

func newPGStore(ctx context.Context, url string) (*pgStore, error) {
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, err
	}
	// Por padrão o pgx devolve datas no fuso da máquina; a API responde em UTC.
	config.AfterConnect = func(_ context.Context, conn *pgx.Conn) error {
		conn.TypeMap().RegisterType(&pgtype.Type{
			Name: "timestamptz", OID: pgtype.TimestamptzOID, Codec: &pgtype.TimestamptzCodec{ScanLocation: time.UTC},
		})
		return nil
	}
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		return nil, err
	}
	return &pgStore{pool}, nil
}

func (p *pgStore) InsertLink(ctx context.Context, code string, t target) (createdAt time.Time, err error) {
	err = p.QueryRow(ctx,
		`INSERT INTO links (code, original_url, expires_at) VALUES ($1, $2, $3) RETURNING created_at`,
		code, t.URL, t.ExpiresAt).Scan(&createdAt)
	return createdAt, err
}

func (p *pgStore) InsertClick(ctx context.Context, c click) error {
	_, err := p.Exec(ctx,
		`INSERT INTO clicks (code, referrer, referrer_host, user_agent, ip) VALUES ($1, $2, $3, $4, $5)`,
		c.Code, c.Referrer, c.ReferrerHost, c.UserAgent, c.IP)
	return err
}

func (p *pgStore) ListLinks(ctx context.Context, limit, offset int) ([]linkWithClicks, int, error) {
	var total int
	if err := p.QueryRow(ctx, `SELECT count(*) FROM links`).Scan(&total); err != nil {
		return nil, 0, err
	}
	// Pagina antes de contar: só os links da página têm os cliques contados.
	rows, _ := p.Query(ctx, `
		SELECT l.code, l.original_url, l.created_at, l.expires_at,
		       (SELECT count(*) FROM clicks c WHERE c.code = l.code)
		FROM (SELECT * FROM links ORDER BY created_at DESC, id DESC LIMIT $1 OFFSET $2) l
		ORDER BY l.created_at DESC, l.id DESC`, limit, offset)
	links, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (l linkWithClicks, err error) {
		err = row.Scan(&l.ShortCode, &l.OriginalURL, &l.CreatedAt, &l.ExpiresAt, &l.Clicks)
		return l, err
	})
	return links, total, err
}

func (p *pgStore) Stats(ctx context.Context, code string) (s stats, err error) {
	// Um só retrato do banco: um clique no meio não deixa o total diferente da soma.
	err = pgx.BeginTxFunc(ctx, p, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT code, original_url, created_at, expires_at, (SELECT count(*) FROM clicks WHERE code = $1)
			FROM links WHERE code = $1`, code).
			Scan(&s.ShortCode, &s.OriginalURL, &s.CreatedAt, &s.ExpiresAt, &s.TotalClicks)
		if errors.Is(err, pgx.ErrNoRows) {
			return errNotFound
		}
		if err != nil {
			return err
		}

		rows, _ := tx.Query(ctx, `
			WITH today AS (SELECT date_trunc('day', now() AT TIME ZONE 'UTC') AS d)
			SELECT to_char(day, 'YYYY-MM-DD'), count(c.id)
			FROM today, generate_series(today.d - interval '29 days', today.d, interval '1 day') AS day
			LEFT JOIN clicks c ON c.code = $1
				AND c.clicked_at >= day AT TIME ZONE 'UTC'
				AND c.clicked_at < (day + interval '1 day') AT TIME ZONE 'UTC'
			GROUP BY day ORDER BY day`, code)
		if s.ClicksByDay, err = pgx.CollectRows(rows, pgx.RowToStructByPos[dayClicks]); err != nil {
			return err
		}

		rows, _ = tx.Query(ctx, `
			SELECT coalesce(referrer_host, '(direto)') AS host, count(*) AS total
			FROM clicks WHERE code = $1 GROUP BY host ORDER BY total DESC, host LIMIT 10`, code)
		if s.TopReferrers, err = pgx.CollectRows(rows, pgx.RowToStructByPos[referrerClicks]); err != nil {
			return err
		}

		rows, _ = tx.Query(ctx, `
			SELECT clicked_at, coalesce(referrer_host, '(direto)'), user_agent, host(ip)
			FROM clicks WHERE code = $1 ORDER BY clicked_at DESC, id DESC LIMIT 20`, code)
		s.RecentClicks, err = pgx.CollectRows(rows, pgx.RowToStructByPos[recentClick])
		return err
	})
	return s, err
}
