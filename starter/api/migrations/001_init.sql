-- shortcut: roda só quando o volume está vazio (`make reset-db`); usar goose/migrate se precisar evoluir schema com dados.

CREATE TABLE links (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    code         text NOT NULL UNIQUE,
    original_url text NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz
);

CREATE TABLE clicks (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    code          text NOT NULL REFERENCES links (code),
    referrer      text,
    referrer_host text,
    user_agent    text,
    ip            inet,
    clicked_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX clicks_code_clicked_at_idx ON clicks (code, clicked_at);
