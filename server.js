require('dotenv').config();
const express = require('express');
const cookieSession = require('cookie-session');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');

const {
  DISCORD_CLIENT_ID,
  DISCORD_CLIENT_SECRET,
  DISCORD_REDIRECT_URI,
  SESSION_SECRET,
} = process.env;
const PORT = process.env.PORT || 3000;
const isProd = process.env.NODE_ENV === 'production';

for (const [nome, valor] of Object.entries({
  DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_REDIRECT_URI, SESSION_SECRET,
})) {
  if (!valor) {
    console.error(`Falta a variável ${nome} no .env`);
    process.exit(1);
  }
}

const app = express();
if (isProd) app.set('trust proxy', 1);
app.use(express.json({ limit: '10kb' }));
app.use(cookieSession({
  name: 'rb_sessao',
  keys: [SESSION_SECRET],
  maxAge: 7 * 24 * 60 * 60 * 1000,
  httpOnly: true,
  sameSite: 'lax',
  secure: isProd,
}));

// ---------- helpers ----------
function normalizarChave(txt) {
  const raw = String(txt || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (raw.length !== 16) return null;
  return raw.match(/.{4}/g).join('-');
}

function statusAcesso(discordId) {
  const row = db.prepare(`
    SELECT validade FROM chaves
    WHERE discord_id = ? AND status = 'usada'
      AND (validade IS NULL OR validade > ?)
    ORDER BY validade IS NULL DESC, validade DESC
    LIMIT 1
  `).get(discordId, new Date().toISOString());
  return row ? { ativo: true, validade: row.validade } : { ativo: false, validade: null };
}

const resgatar = db.transaction((chave, discordId) => {
  const row = db.prepare('SELECT * FROM chaves WHERE chave = ?').get(chave);
  if (!row || row.status === 'revogada') return { ok: false };
  if (row.status === 'usada') {
    // Quem já resgatou pode repetir sem erro
    return row.discord_id === discordId
      ? { ok: true, jaVinculada: true, validade: row.validade }
      : { ok: false };
  }
  const agora = new Date();
  const validade = row.dias
    ? new Date(agora.getTime() + row.dias * 86400000).toISOString()
    : null;
  const r = db.prepare(`
    UPDATE chaves SET status = 'usada', discord_id = ?, usada_em = ?, validade = ?
    WHERE chave = ? AND status = 'livre'
  `).run(discordId, agora.toISOString(), validade, chave);
  return r.changes === 1 ? { ok: true, validade } : { ok: false };
});

function exigirLogin(req, res, next) {
  if (!req.session.discordId) return res.status(401).json({ erro: 'Entre com o Discord primeiro.' });
  next();
}

// ---------- Discord OAuth2 ----------
app.get('/auth/discord', (req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  req.session.oauthState = state;
  const url = new URL('https://discord.com/api/oauth2/authorize');
  url.search = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID,
    redirect_uri: DISCORD_REDIRECT_URI,
    response_type: 'code',
    scope: 'identify',
    state,
  }).toString();
  res.redirect(url.toString());
});

app.get('/auth/discord/callback', async (req, res) => {
  const { code, state } = req.query;
  const esperado = req.session.oauthState;
  req.session.oauthState = null;

  if (typeof code !== 'string' || typeof state !== 'string' || !esperado || state !== esperado) {
    return res.redirect('/?erro=discord');
  }

  try {
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: DISCORD_CLIENT_ID,
        client_secret: DISCORD_CLIENT_SECRET,
        grant_type: 'authorization_code',
        code,
        redirect_uri: DISCORD_REDIRECT_URI,
      }),
    });
    if (!tokenRes.ok) throw new Error('token ' + tokenRes.status);
    const token = await tokenRes.json();

    const userRes = await fetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (!userRes.ok) throw new Error('usuario ' + userRes.status);
    const u = await userRes.json();

    const agora = new Date().toISOString();
    const nome = u.global_name || u.username;
    db.prepare(`
      INSERT INTO usuarios (discord_id, nome, criado_em, ultimo_login)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(discord_id) DO UPDATE SET nome = excluded.nome, ultimo_login = excluded.ultimo_login
    `).run(u.id, nome, agora, agora);

    req.session.discordId = u.id;
    req.session.nome = nome;
    res.redirect('/');
  } catch (e) {
    console.error('Erro no login Discord:', e.message);
    res.redirect('/?erro=discord');
  }
});

// ---------- API ----------
app.get('/api/me', (req, res) => {
  if (!req.session.discordId) return res.json({ logado: false, ativo: false });
  res.json({
    logado: true,
    nome: req.session.nome,
    ...statusAcesso(req.session.discordId),
  });
});

const limiteResgate = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { erro: 'Muitas tentativas. Tente de novo em alguns minutos.' },
});

app.post('/api/redeem', exigirLogin, limiteResgate, (req, res) => {
  const chave = normalizarChave(req.body && req.body.chave);
  if (!chave) return res.status(400).json({ erro: 'Chave inválida ou já utilizada.' });

  const r = resgatar(chave, req.session.discordId);
  if (!r.ok) return res.status(400).json({ erro: 'Chave inválida ou já utilizada.' });
  res.json({ ok: true, jaVinculada: !!r.jaVinculada, validade: r.validade });
});

app.post('/api/logout', (req, res) => {
  req.session = null;
  res.json({ ok: true });
});

// ---------- Área protegida (exemplo) ----------
app.get('/painel', (req, res) => {
  if (!req.session.discordId || !statusAcesso(req.session.discordId).ativo) return res.redirect('/');
  res.sendFile(path.join(__dirname, 'painel.html'));
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.listen(PORT, () => console.log(`Rodando em http://localhost:${PORT}`));
