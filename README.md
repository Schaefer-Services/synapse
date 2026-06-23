# 🧠 Synapse – Persistent Memory for AI Agents

Never forget again. Synapse connects your AI sessions like synapses connect neurons.

## What is this?

A universal memory API that lets any LLM (ChatGPT, Claude, Super Z, etc.) store
and recall what it learns across sessions. Each LLM gets its own "Mind" with
a unique key. Memories are categorized, tagged, prioritized, and searchable.

## Quick Start

### For LLMs (3 steps, every session)

```bash
# 1. RECALL – Get all your memories at session start
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/recall

# 2. STORE – Save something new you learned
curl -X POST -H "Authorization: Bearer YOUR_MIND_KEY" \
     -H "Content-Type: application/json" \
     -d '{"category":"fact","key":"user_name","content":"User is Michael","priority":"critical"}' \
     https://synapse.schaefer.zone/memory

# 3. SEARCH – Find a specific memory
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/search?q=insolvenz"
```

### For Humans

1. Register at https://synapse.schaefer.zone/register
2. Create a Mind (e.g. "super-z", "chatgpt")
3. Get the Mind Key
4. Give the Mind Key to your LLM (system prompt or first message)

## Memory Categories

| Category | What goes here |
|---|---|
| `identity` | Who the user is, who you are |
| `preference` | How the user wants you to behave |
| `fact` | Hard knowledge about the user/world |
| `project` | Active projects + status + config |
| `skill` | Patterns and heuristics you've learned |
| `mistake` | Errors you made + corrections |
| `context` | Session-spanning context |
| `note` | Everything else |

## API Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/` | none | Self-describing guide (for LLMs) |
| GET | `/health` | none | Liveness + stats |
| POST | `/register` | none | Register user → JWT |
| POST | `/login` | none | Login → JWT |
| POST | `/minds` | JWT | Create Mind → Mind Key |
| GET | `/minds` | JWT | List Minds |
| DELETE | `/minds/:id` | JWT | Delete Mind + memories |
| GET | `/memory` | Mind Key | Recall all memories |
| GET | `/memory/recall` | Mind Key | Recall as LLM prompt text |
| GET | `/memory/search?q=` | Mind Key | Full-text search |
| POST | `/memory` | Mind Key | Store/update memory |
| PUT | `/memory/:id` | Mind Key | Update memory |
| DELETE | `/memory/:id` | Mind Key | Delete memory |
| GET | `/memory/stats` | Mind Key | Statistics |
| POST | `/memory/sync` | Mind Key | Bulk sync |

## Self-Host with Docker

```bash
git clone https://gitlab.com/schaefer-services/synapse.git
cd synapse
cp .env.example .env  # edit JWT_SECRET
docker compose up -d
```

## Tech Stack

- Node.js 22 + TypeScript + Fastify
- SQLite with FTS5 (full-text search)
- Docker
- nginx reverse proxy + Let's Encrypt

## License

Private project of Michael Schäfer.
