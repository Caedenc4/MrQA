# Azure Setup — MrQA Crawler/Agent Workers

> **Scope:** Azure is used **only** to run the Playwright crawl/agent workloads. The API server, frontend, and MongoDB stay on Railway/local.

## Architecture

```
[ Railway API (Express + SSE) ]
            │
            ├──► writes session row to Mongo (Railway)
            │
            ├──► sends Service Bus message { sessionId, projectId, url, prompt, mode }
            │
            ▼
[ Azure Service Bus queue: mrqa-sessions ]
            │
            ▼
[ Azure Container Apps Job: mrqa-worker ]   ← scales 0 → N on queue depth
   • pulls message
   • runs runSession() (existing code)
   • writes snapshots + maps to Railway Mongo
   • optionally pushes screenshots/CSS/JS bodies to Blob Storage
   • exits

[ Azure Container Registry: mrqaacr ]       ← holds the worker image
[ Log Analytics workspace ]                 ← required by ACA
[ Azure Blob Storage ] (optional)           ← large binary extras
```

## Prerequisites — what YOU need to do

### 1. Azure account
- Sign up: https://azure.microsoft.com/free
- Confirm subscription ID at: https://portal.azure.com/#view/Microsoft_Azure_Billing/SubscriptionsBlade

### 2. Local tools (PowerShell)
```powershell
winget install -e --id Microsoft.AzureCLI
winget install -e --id Docker.DockerDesktop   # if not installed
```
Then sign in:
```powershell
az login
```

### 3. Register resource providers (one-time)
```powershell
az provider register --namespace Microsoft.App
az provider register --namespace Microsoft.ContainerRegistry
az provider register --namespace Microsoft.ServiceBus
az provider register --namespace Microsoft.Storage
az provider register --namespace Microsoft.OperationalInsights
az provider register --namespace Microsoft.Insights
```

### 4. Pick values and tell me back
| Question | Example | Yours |
|---|---|---|
| Subscription ID | `00000000-0000-0000-0000-000000000000` |  |
| Region | `eastus2` |  |
| Resource group name | `rg-mrqa` |  |
| Trigger style | `servicebus` (recommended) or `rest` |  |
| Push large extras to Blob? | `yes` / `no` |  |

## What I will generate once you reply

```
worker/
  Dockerfile                # Playwright base + tsx runtime + worker entrypoint
  package.json
  tsconfig.json
  src/
    index.ts                # Service Bus listener (or argv mode for REST trigger)
    runSessionInJob.ts      # thin wrapper around server/src/agent.ts runSession()
infra/
  main.bicep                # ACR + Log Analytics + ACA env + ACA Job + (Service Bus | Blob)
  main.parameters.json
deploy.ps1                  # az login → docker build → az acr login → push → bicep deploy
DEPLOY.md                   # step-by-step run instructions
```

## Cost (rough, dev usage)

| Service | Free / cheap tier | Notes |
|---|---|---|
| ACA Job | $0 when idle | Pay per vCPU-second only while a crawl runs |
| ACR | ~$5/mo (Basic) | First 10 GB included |
| Service Bus | $0.05 / million ops (Standard) | Queue with 14-day TTL |
| Log Analytics | 5 GB free/mo | Required by ACA |
| Blob Storage | $0.018/GB/mo (Hot) | Only if you opt in |

Estimated dev: **~$5–10/month** assuming a few hours of crawl time per day.

## API changes needed (I will do these too)

`server/src/agent.ts` exposes `runSession(opts)` already. The deploy will:

1. Add `server/src/queue.ts` with `enqueueSession(opts)` that posts to Service Bus when `AZURE_SERVICE_BUS_CONNECTION` env is set; otherwise falls back to the in-process call (so local dev keeps working).
2. Patch `routes.ts` `POST /projects/:id/sessions` to call `enqueueSession` instead of `runSession` directly.
3. The worker container runs the same `runSession()` against the same Mongo URI — zero code duplication.

## Secrets the worker needs (set as ACA Job secrets)

- `MONGODB_URI` — your Railway Mongo URI
- `OPENAI_API_KEY` — same key you use locally
- `OPENAI_MODEL` — `gpt-5.5`
- `AZURE_SERVICE_BUS_CONNECTION` — created by Bicep, only if trigger=servicebus
- `AZURE_BLOB_CONNECTION` + `AZURE_BLOB_CONTAINER` — only if blob=yes

All injected as env vars — never written to the image.
