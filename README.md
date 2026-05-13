# Process Mining Platform

A self-contained process mining platform for uploading event logs, running analyses, visualising process maps, and chatting with an AI assistant — all running locally with a single command.

---

## Prerequisites

Only one thing is required:

- **[Docker Desktop](https://www.docker.com/products/docker-desktop/)** (includes Docker + Docker Compose)

> **macOS:** Install via the link above or `brew install --cask docker`  
> **Windows:** Install Docker Desktop and make sure WSL 2 is enabled  
> **Linux:** Install [Docker Engine](https://docs.docker.com/engine/install/) + [Docker Compose plugin](https://docs.docker.com/compose/install/)

No Python, Node.js, or database installation needed — everything runs inside containers.

---

## Quick Start

```bash
git clone <your-repo-url>
cd PM
docker compose up --build
```

Then open **http://localhost:3000** in your browser.

> **First run takes 10–15 minutes** — Docker pulls base images and downloads the `llama3.2:1b` AI model (~600 MB). Subsequent starts take under 30 seconds.

---

## What You Can Do

| Tab | What it does |
|---|---|
| **Event Logs** | Upload a `.csv` or `.xes` event log file |
| **Analysis** | Run process mining algorithms on your uploaded log |
| **Results** | View process maps, statistics, and interactive visualisations |
| **AI Assistant** | Ask questions about your process data in plain language |

### Supported Analysis Types

| Algorithm | Description |
|---|---|
| Process Map | As-is directly-follows graph with frequency & duration |
| Alpha Miner | Classic Petri net discovery |
| Heuristic Miner | Noise-tolerant frequency-based discovery |
| Inductive Miner | Sound process model guaranteed |
| Conformance | Token-replay fitness & precision scoring |
| Performance | Case durations, bottlenecks, throughput |

### Accepted File Formats

| Format | Columns required |
|---|---|
| CSV | `case_id`, `activity`, `timestamp` (+ optional `resource`) |
| XES / XES.GZ | Standard IEEE XES format |

---

## Typical Workflow

1. Go to **Event Logs** → upload your file → wait for status to show `ready`
2. Go to **Analysis** → select the log → pick an algorithm → click **Run Analysis**
3. Go to **Results** → select your completed job → explore the process map and stats
4. Go to **AI Assistant** → select the log and analysis result → ask questions

---

## Services & Ports

| Service | URL | Description |
|---|---|---|
| Frontend | http://localhost:3000 | Main UI |
| Upload Service | http://localhost:8001/docs | REST API for event log upload |
| Analysis Service | http://localhost:8002/docs | REST API for job dispatch |
| Results Service | http://localhost:8003/docs | REST API for results + AI chat |
| Ollama (AI) | http://localhost:11434 | Local LLM server |
| PostgreSQL | localhost:5432 | Database (internal) |
| Redis | localhost:6379 | Task queue (internal) |

Make sure none of these ports are in use before starting.

---

## Stopping the Platform

```bash
# Stop all containers (data is preserved)
docker compose down

# Stop and delete all data (logs, results, AI model)
docker compose down -v
```

---

## Troubleshooting

**Port already in use**
```bash
# Find what is using a port, e.g. 3000
lsof -i :3000        # macOS / Linux
netstat -ano | findstr :3000   # Windows
```
Stop the conflicting process or change the port in `docker-compose.yml`.

**Container fails to start / stays unhealthy**
```bash
# See logs for a specific service
docker compose logs upload-service
docker compose logs celery-worker
docker compose logs ollama
```

**AI Assistant says "Cannot reach Ollama"**

The model may still be downloading on first run. Check progress:
```bash
docker compose logs ollama-init
```

**Analysis job stays in "pending" forever**
```bash
docker compose logs celery-worker
```
Usually means the celery worker crashed — restart it:
```bash
docker compose restart celery-worker
```

**Stale Python cache causes errors after pulling updates**
```bash
rm -rf shared/__pycache__
docker compose up --build
```

---

## Rebuilding After Code Changes

```bash
# Rebuild everything
docker compose up --build

# Rebuild a specific service only
docker compose build results-service
docker compose up -d --force-recreate results-service
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, Tailwind CSS |
| API Services | FastAPI (Python 3.11) |
| Task Queue | Celery + Redis |
| Process Mining | PM4Py 2.7 |
| Database | PostgreSQL 16 + SQLAlchemy 2 |
| AI Model | Ollama (`llama3.2:1b`) — fully local, no API key needed |
| Container | Docker Compose |
