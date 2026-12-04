# Cartas Contra J

Jogo de cartas multiplayer em tempo real inspirado em *Cartas Contra a Humanidade* e *Cartas Contra Tugas*, com foco em animações fluidas (Framer Motion + flip 3D), estética Dark Lounge / Neon Elegante e fluxo de salas estilo *Gartic / Gartic Phone*.

🌐 **Produção:** https://jcartas.devarthur.com.br

## Funcionalidades

- **Salas estilo Gartic:** Crie uma sala pública (pesquisável no menu) ou privada com senha e compartilhe o link direto (`/sala/CODIGO`).
- **Múltiplos baralhos por partida:** O criador da sala escolhe quais baralhos entram no jogo (cartas pretas e brancas são misturadas).
- **Baralhos padrão inclusos (seed automático):**
  - *Clássico BR* (PT-BR)
  - *Tarefas & Tugas* (PT-PT/BR)
  - *Modo Leve / Safe*
- **Cartas em branco editáveis (Coringas):** Jogadores podem escrever respostas customizadas na hora.
- **Revelação Flip 3D & Reações ao vivo:** O Czar vira cada resposta em 3D sincronizado para todos na sala, com reações de emoji flutuantes e efeitos sonoros sutis (Web Audio API).
- **Painel Administrativo (`/admin`):** Autenticação por cookie assinado, CRUD completo de baralhos/cartas e importação/exportação em JSON e CSV persistidos em SQLite.

## Stack

- **Monorepo TypeScript:** `packages/shared` (contratos + Zod), `apps/web` (React 19 + Vite + Tailwind CSS v4 + Framer Motion), `apps/server` (Fastify + Socket.IO + Drizzle ORM + `better-sqlite3`).
- **Deploy:** Container Docker único não-root (`10001:10001`), `readOnlyRootFilesystem: true`, volume SQLite em `/app/data`, seguindo o padrão `vps-infra` (`deploy/jcartas.yaml`).

## Desenvolvimento Local

```bash
npm install
npm run build -w @jcartas/shared
npm run dev
```

- Frontend: http://localhost:5173
- Servidor / API / Socket.IO: http://localhost:8080
- Painel Admin em dev: http://localhost:5173/admin (padrão `admin` / `admin123`, configurável via `ADMIN_USERNAME` e `ADMIN_PASSWORD`)

## Testes E2E (Playwright)

```bash
npm run build
npm run test:e2e
```
