# XRT BYPASS – backend

Node/Express + SQLite. Login com Discord (OAuth2) e resgate de chaves.

## 1. Discord
1. https://discord.com/developers/applications → New Application
2. OAuth2 → copie **Client ID** e **Client Secret**
3. OAuth2 → Redirects → adicione `http://localhost:3000/auth/discord/callback`
   (em produção, a URL do seu domínio, igual ao `.env`)

## 2. Rodar
```bash
npm install
cp .env.example .env      # preencha SESSION_SECRET e os dados do Discord
npm run importar -- chaves.csv      # importa as 20 chaves já geradas (7 dias após o resgate)
npm start
```
Abra http://localhost:3000

## 3. Gerenciar chaves
```bash
npm run gerar -- 50        # 50 chaves de 7 dias (prazo padrão)
npm run gerar -- 50 30     # 50 chaves de 30 dias
npm run gerar -- 50 0      # 50 chaves vitalícias
npm run importar -- chaves.csv 30
npm run prazo -- 15        # muda o prazo das chaves que ainda não foram resgatadas
npm run listar
npm run revogar -- ABCD-EFGH-JKLM-NPQR
```
O prazo padrão é de 7 dias e só começa a contar quando o cliente resgata. Para mudar o padrão, edite `DIAS_PADRAO` em `scripts/chaves.js`.

## Como funciona
- `GET /auth/discord` → login; `GET /auth/discord/callback` → guarda o ID do Discord na sessão
- `POST /api/redeem` → vincula a chave ao Discord ID (uma vez só, de forma atômica)
- `GET /api/me` → estado da sessão e do acesso
- `GET /painel` → exemplo de página que só clientes ativos acessam (`private/painel.html`)

## Em produção
- `NODE_ENV=production` e HTTPS (o cookie de sessão passa a ser `secure`)
- Faça backup do arquivo `dados.db`

## Deploy no Render
- Versão do Node fixada em 22 (`.node-version` e `engines`). Sem isso o Render usa o Node mais novo e o `better-sqlite3` não compila.
- Variáveis de ambiente: `NODE_ENV=production`, `SESSION_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` e `DISCORD_REDIRECT_URI` (com a URL do Render, também cadastrada no Discord).
- O arquivo `dados.db` precisa ficar em um **disco persistente**: crie um Disk (ex.: montado em `/var/data`) e defina `DB_PATH=/var/data/dados.db`. Sem disco, as chaves somem a cada deploy.
- Build: `npm install` · Start: `npm start`
