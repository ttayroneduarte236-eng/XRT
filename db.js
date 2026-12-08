const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(process.env.DB_PATH || path.join(__dirname, 'dados.db'));
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS usuarios (
    discord_id TEXT PRIMARY KEY,
    nome       TEXT NOT NULL,
    criado_em  TEXT NOT NULL,
    ultimo_login TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chaves (
    chave      TEXT PRIMARY KEY,
    status     TEXT NOT NULL DEFAULT 'livre',   -- livre | usada | revogada
    dias       INTEGER,                         -- duração após o resgate; NULL = vitalícia
    discord_id TEXT,
    usada_em   TEXT,
    validade   TEXT,                            -- NULL = vitalícia
    criada_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE INDEX IF NOT EXISTS idx_chaves_discord ON chaves(discord_id);
`);

module.exports = db;
