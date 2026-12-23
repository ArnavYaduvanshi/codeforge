# Codeforge

A browser-based coding playground. Sign in with Google or GitHub, pick a starter template (React, Next.js, Express, Vue, Hono or Angular), and write, run and preview a real Node project without installing anything. Code runs **inside your browser tab** using StackBlitz WebContainers, and Ollama Cloud models give chat help and inline code suggestions.

## Features

- **Auth**: Google and GitHub OAuth (NextAuth v5, JWT sessions). Every page except sign-in needs a session.
- **Dashboard**: create a playground from a template, rename, duplicate, delete, star.
- **Editor**: Monaco (the VS Code engine) with tabs, unsaved-change markers, and a file explorer (add, rename and delete files and folders).
- **Save**: `Ctrl+S` saves the active file, `Ctrl+Shift+S` saves all. The file is written into the running container (so hot reload fires) and the tree is persisted to MongoDB.
- **Run**: `npm install` and the dev script (`dev`, `start` or `serve`) run in a WebContainer. A live preview iframe and an interactive terminal (xterm.js) are shown beside the editor.
- **AI chat**: a side panel with streaming answers, chat/review/fix/optimize modes, the open file as optional context, "Enhance prompt", and history saved per playground.
- **AI suggestions**: ghost text after typing `{ . ( = , : ;` or Enter, or on demand with `Ctrl/Cmd+Space`. `Tab` accepts and `Esc` dismisses.

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind v4 + shadcn/ui (Base UI) · NextAuth v5 · Prisma 6 + MongoDB · Monaco · WebContainers · xterm.js · Zustand · Ollama Cloud

## Getting started

Requirements: Node 20.19+ or 22.13+, a MongoDB database (Atlas works; Prisma needs a replica set), and an [Ollama Cloud](https://ollama.com) API key for the AI features.

```bash
npm install                 # also runs prisma generate and copies Monaco into public/
cp .env.example .env        # then fill in the values
npx prisma db push          # create collections and indexes
npm run dev
```

Open http://localhost:3000.

### OAuth apps

| Provider | Callback URL |
|---|---|
| GitHub | `http://localhost:3000/api/auth/callback/github` |
| Google | `http://localhost:3000/api/auth/callback/google` |

### AI (Ollama Cloud)

Create an API key at https://ollama.com/settings/keys and set (in `.env` locally, and in Vercel's environment variables):

```bash
OLLAMA_URL="https://ollama.com"
OLLAMA_API_KEY="<your key>"
OLLAMA_MODEL="gpt-oss:120b"            # chat
OLLAMA_SUGGESTION_MODEL="gpt-oss:20b"  # inline suggestions (faster)
```

Without a key the editor and runtime still work; AI requests return a clear "not configured" error.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build / server |
| `npm test` | Unit tests (tree helpers, transformer, suggestion prompt) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run db:push` | Sync the Prisma schema to MongoDB |

## Project structure

```
app/                      pages and API routes
  api/template/[id]       starter tree for a playground (cached in memory)
  api/chat                streaming chat, prompt enhancer, history
  api/code-suggestion     inline completions
  playground/[id]         the editor
features/
  auth/                   session helpers, sign-in UI
  dashboard/              project table, cards, template modal
  playground/             server actions, ownership guard, hooks, tree helpers, explorer, Monaco editor
  webcontainers/          boot singleton, run pipeline, preview, terminal
  ai-chat/                chat side panel and markdown renderer
lib/                      Prisma client, template map, Ollama client, rate limiter
prisma/schema.prisma      data model
starters/starters-main/   starter templates read by /api/template
proxy.ts                  route protection (Next 16's name for middleware)
notes.md                  architecture and interview notes
```

## Notes

- WebContainers need cross-origin isolation, so every route sends `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (see `next.config.ts`). Remote images must be served through `/_next/image`.
- WebContainers run in Chromium-based browsers and recent Firefox and Safari. Only Node-based projects can run.
- If you edit `package.json`, press **Restart** in the preview bar to reinstall and restart.

## Roadmap

GitHub import and export, real-time collaboration (Yjs), version history, one-click deploy.

## License

[MIT](LICENSE)
