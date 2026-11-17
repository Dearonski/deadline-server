CREATE TABLE shares (
    code        CHAR(6)      PRIMARY KEY,
    title       VARCHAR(200) NOT NULL,
    subject     VARCHAR(100) NOT NULL,
    deadline_at TIMESTAMPTZ  NOT NULL,
    note        VARCHAR(1000) NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ  NOT NULL
);

CREATE INDEX shares_expires_at_idx ON shares (expires_at);
