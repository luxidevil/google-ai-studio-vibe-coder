# Workspace

## Overview

Luxi IDE — a Replit-like AI-powered vibe coding platform. Users create projects, write code in a Monaco editor, and get real-time AI coding assistance powered by Google Gemini (configured via admin panel).

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Frontend**: React + Vite + shadcn/ui + Tailwind CSS
- **Code Editor**: Monaco Editor (@monaco-editor/react)
- **AI**: Google Gemini (via user-provided API key, streaming SSE)

## Artifacts

- **luxi-ide** (`/`): Main frontend — Home (project dashboard), IDE (Monaco editor + AI chat), Admin panel
- **api-server** (`/api`): Express 5 backend — projects, files, AI chat, admin routes

## Features

### Core IDE
- Project dashboard with create/browse projects
- Full-screen IDE: resizable 3-panel layout (file tree | Monaco editor | AI chat)
- File management: create, edit, delete files with auto-save
- Language detection from file extension
- Monaco Editor with vs-dark theme

### AI Assistant
- Gemini-powered streaming chat sidebar
- Context-aware: sends current file content to AI
- "Apply to file" button extracts code blocks directly into editor
- Conversation history maintained per session

### Admin Panel (`/admin`)
- Login: LUXI / LUXI (Basic auth)
- Paste Gemini API key from Google AI Studio
- Select Gemini model (Flash / Pro variants)
- View platform stats (projects, files, AI requests)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## Admin Access

- URL: `/admin`
- Username: LUXI
- Password: LUXI

## Database Schema

- `projects` — coding projects with name, language, description
- `files` — files within projects with path, content, language
- `settings` — key/value store for admin config (Gemini API key, model)
- `ai_requests` — tracks AI usage count per project
