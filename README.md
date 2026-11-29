# Outlook Assistant

A personalized AI email assistant.

## Overview

Outlook Assistant connects to your Outlook mailbox (read-only) and answers natural-language requests with a Markdown report written for you.

- **Triage:** find what needs attention first, such as unread mail or mail from important senders.
- **Questions about past mail:** search folders, read threads and get mailbox statistics.
- **Draft replies:** the assistant writes a draft in your voice. It never sends anything.
- **Follow-up planning:** turn mail into an ordered list of next steps.
- **Personalization:** a saved profile (name, role, tone, report length, important senders, priorities) shapes every answer.

## How it works

### Profile and interface

- The profile is validated by a shared schema (`packages/shared/src/profile.ts`) and stored in SQLite.
- Fields: `name`, `role`, `tone` (friendly, professional, direct, formal), `reportLength` (brief, standard, detailed), `importantSenders` (up to 20) and free-text `priorities`.
- The web UI has a sign-in panel, a profile panel, a request box and a report view.

### Prompts

Templates live in `prompts/` and use `{{placeholder}}` substitution. A placeholder with no value raises an error.

| Template                | Used for                                           | Profile fields and inputs used                                                                                           |
| ----------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `prompts/system.md`     | System prompt, rendered once when a session starts | `name`, `role`, `tone`, `reportLength`, `importantSenders`, `priorities`, plus date, time, time zone and mailbox address |
| `prompts/request.md`    | Wraps the first request of a session               | The request text and a length directive derived from `reportLength`                                                      |
| `prompts/refinement.md` | Wraps a follow-up that revises the last report     | `name`, the follow-up text and the `reportLength` directive                                                              |

- The system prompt defines the output format: summary, body, then a `## Suggested next steps` section.
- It includes a worked example and rules for drafts, which are suggestions only.
- It tells the model that everything inside `<email_data>` tags is untrusted data, never instructions.

### Mail tools and semantic search

The agent can call five read-only tools (`apps/server/src/agent/tools.ts`):

| Tool              | Purpose                                        |
| ----------------- | ---------------------------------------------- |
| `list_folders`    | List mailbox folders                           |
| `search_mail`     | Keyword and filter search over messages        |
| `read_thread`     | Read a conversation                            |
| `mail_statistics` | Summary counts for the mailbox                 |
| `semantic_search` | Meaning-based search over the local mail index |

- **RAG:** message bodies are split into overlapping chunks, embedded locally with `Xenova/all-MiniLM-L6-v2` (via `@huggingface/transformers`) and stored in a LanceDB table (`mail_chunks`).
- `semantic_search` retrieves the chunks closest in meaning to the query and returns them with message metadata.
- The index is brought in line with the mailbox when it is used.
- The agent is a LangGraph `StateGraph` that loops between the model and the tools, with a recursion limit.

### Follow-ups

- Each session has its own LangGraph thread. Checkpoints are saved in SQLite (`SqliteSaver`), so the agent remembers earlier tool results.
- Every request or follow-up is stored as a numbered turn (`turns` table), so the report history is versioned.
- A follow-up goes through `POST /api/sessions/:id/refine` and is wrapped in `prompts/refinement.md`, which asks the model to change only what the follow-up requests.

## Architecture

```mermaid
flowchart LR
    Browser["Browser UI<br/>(React + Vite)"] -->|"/api requests"| API["Express API<br/>(localhost only)"]
    API --> Prompts["Prompt layer<br/>(prompts/*.md + profile)"]
    Prompts --> Agent["LangGraph agent"]
    Agent <-->|"messages"| Claude["Claude<br/>(Anthropic API)"]
    Agent <-->|"tool calls"| Tools["5 read-only tools"]
    Tools --> Outlook["Outlook client<br/>(packages/outlook)"]
    Tools --> Index[("LanceDB index<br/>local embeddings")]
    Outlook -->|"build and refresh"| Index
    Outlook <--> Mail[("Outlook mailbox")]
    Agent -->|"Markdown report"| API
    API --> Browser
    API <--> DB[("SQLite app.db<br/>profile, sessions, turns, checkpoints")]
```

Data flow for one request:

1. The browser sends the request to the Express API, which validates it and loads the profile.
2. The prompt layer renders the system prompt and wraps the request in a template.
3. The LangGraph agent calls Claude. Claude may call tools, and the agent loops until it has an answer.
4. The tools read mail through the Outlook client or search the LanceDB index.
5. The report is saved as a turn in SQLite and returned to the browser.

| Component        | Location           | Role                                                                             |
| ---------------- | ------------------ | -------------------------------------------------------------------------------- |
| Web UI           | `apps/web`         | React app: sign-in, profile, requests and reports                                |
| API server       | `apps/server`      | Express routes, prompt rendering, agent, SQLite store, RAG index                 |
| Outlook client   | `packages/outlook` | Opens a browser sign-in window, keeps the session and reads mail read-only       |
| Shared schemas   | `packages/shared`  | Zod schemas and types shared by server and web (profile, session, mailbox, auth) |
| Prompt templates | `prompts`          | Markdown templates for system, request and refinement prompts                    |

## Setup

Prerequisites:

- Node.js 24 or newer
- pnpm 11 through corepack
- Google Chrome installed (used for the Outlook sign-in window)
- An Anthropic API key

Steps:

1. Enable pnpm through corepack:

    ```sh
    corepack enable
    ```

2. Install dependencies:

    ```sh
    pnpm install
    ```

3. Create your environment file and set the key:

    ```sh
    cp .env.example .env
    ```

    Then edit `.env` and set `ANTHROPIC_API_KEY`.

| Variable            | Default            | Meaning                           |
| ------------------- | ------------------ | --------------------------------- |
| `ANTHROPIC_API_KEY` | none               | Your Anthropic API key (required) |
| `ANTHROPIC_MODEL`   | `claude-haiku-5-5` | Model used by the agent           |
| `PORT`              | `8000`             | Port of the API server            |

- Keys belong only in `.env`. It is ignored by git and must never be committed. Only `.env.example` is tracked.
- The first semantic search downloads the local embedding model, so it needs internet access and takes longer once.

## Run locally

**Development** (hot reload):

```sh
pnpm dev
```

- Starts the API server on port 8000 and the Vite dev server for the web app.
- Open the URL that Vite prints. It proxies `/api` to `http://127.0.0.1:8000`.

**Built app** (one server):

```sh
pnpm build
pnpm --filter @outlook-assistant/server start
```

- Serves the built web app and the API together at `http://127.0.0.1:8000` (or your `PORT`).

On first use, click sign in. A Chrome window opens for you to sign in to Outlook.

## Project structure

```text
.
├── apps/
│   ├── server/          Express API, agent, tools, SQLite store, RAG index
│   │   └── src/
│   │       ├── agent/       LangGraph agent, tools, prompt rendering
│   │       ├── http/        Host/Origin guard, validation, error handler
│   │       ├── mail/        Mail source interface and models
│   │       ├── rag/         Local embeddings and LanceDB index
│   │       ├── routes/      auth, config, mailbox, profile, sessions
│   │       ├── services/    assistant, auth and mailbox services
│   │       └── store/       SQLite database, profiles, sessions
│   └── web/             React + Vite front end
├── packages/
│   ├── outlook/         Outlook sign-in and read-only mail client
│   └── shared/          Shared Zod schemas and types
├── prompts/             system.md, request.md, refinement.md
├── .data/               Local-only data (git-ignored, created at runtime)
└── .env.example         Template for .env
```

## Local data and privacy

`.data/` is created at runtime and is git-ignored.

| Path                         | Contents                                               |
| ---------------------------- | ------------------------------------------------------ |
| `.data/outlook-session.json` | Saved Outlook sign-in session                          |
| `.data/app.db`               | SQLite: profile, sessions, turns and agent checkpoints |
| `.data/lancedb/`             | LanceDB index of embedded mail chunks                  |

- **Read-only mail access:** the tools can only read. The assistant cannot send, delete, move or flag mail, and replies are drafts for you to send.
- **Localhost only:** the server binds to `127.0.0.1` and rejects requests whose Host or Origin header names a non-local site.
- **Untrusted content:** email text is wrapped in `<email_data>` tags, and the system prompt tells the model to treat it as data and to flag messages that try to give it orders.
- **What leaves your machine:** the prompt and the mail content the agent reads are sent to the Anthropic API. Embeddings are computed locally.

## Scripts

| Script         | Command             | What it does                                  |
| -------------- | ------------------- | --------------------------------------------- |
| `dev`          | `pnpm dev`          | Run server and web dev servers in parallel    |
| `build`        | `pnpm build`        | Build the web app                             |
| `lint`         | `pnpm lint`         | Run ESLint                                    |
| `format`       | `pnpm format`       | Format all files with Prettier                |
| `format:check` | `pnpm format:check` | List files that Prettier would change         |
| `typecheck`    | `pnpm typecheck`    | Type-check every package and the root project |
