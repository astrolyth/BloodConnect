# 🩸 BloodConnect

Connects blood donors with hospitals during emergencies. Hospital coordinators post an urgent request; the system finds compatible, eligible donors nearby and alerts them in real time; a donor's contact details reach the hospital only if the donor accepts.

Built with **ASP.NET Core (.NET 10)**, **React + TypeScript**, and **Azure SQL**, using Microsoft packages only on the .NET side, and designed to run on Azure's free tiers.

---

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Project structure](#project-structure)
- [Running locally](#running-locally)
- [Testing](#testing)
- [Running with Docker](#running-with-docker)
- [Deploying to Azure (free)](#deploying-to-azure-free)
- [API](#api)
- [Configuration](#configuration)
- [Troubleshooting](#troubleshooting)

---

## Features

| Feature | How it works |
|---|---|
| **Blood-type compatibility matching** | Searching for A− returns O− and A− donors. Rules live in [`Domain/BloodGroups.cs`](src/BloodConnect.Api/Domain/BloodGroups.cs) and are unit-tested for all eight groups. |
| **Emergency requests** | Coordinators post a request with blood group, units, urgency (Normal / Urgent / Critical), radius and expiry. A background worker matches donors and pushes the request to them over SignalR. Donors accept or decline from their profile. |
| **Donor eligibility** | A donor is hidden from matching until `Donation:WaitingPeriodDays` (default 56) have passed since their last donation. |
| **Privacy by design** | Public search shows first name + last initial, distance rounded to whole km, and map pins rounded to ~1 km. Phone and email are never in search results; a coordinator sees them only for donors who **accepted** that coordinator's request. |
| **Audit log** | Every search, contact reveal, contact share, user-list view and role change is recorded (who, what, when, JSON details), visible to admins. |
| **Coordinator dashboard** | Open requests, fill rate (requests where accepted donors covered the units) and average donor response time over the last 30 days. |
| **Roles** | `Donor` (everyone who registers), `Coordinator` (posts requests), `Admin` (promotes coordinators, reads the audit log). |

## Tech stack

| Area | Choice |
|---|---|
| Front end | React 19 + TypeScript, built with Vite. Own design system (`web/src/theme.css`, self-hosted Archivo font), no UI framework. Small built-in router (History API). |
| Maps | MapLibre GL with free, keyless [OpenFreeMap](https://openfreemap.org) vector tiles, recoloured at runtime, with 3D buildings and an animated camera. Geocoding via OpenStreetMap Nominatim. |
| Motion | [Motion](https://motion.dev) for interface transitions (menus, dialogs, lists, shared-layout pills), anime.js for the home-page headline sequence and counters. Both respect *reduce motion*. |
| Back end | ASP.NET Core 10 minimal APIs, C#. Built-in validation (`AddValidation`), ProblemDetails errors. |
| Layout | Modular monolith: Auth, Donors, Requests/Matching, Notifications, Dashboard, Admin as separate feature files in one deployable. |
| Messaging | In-process `System.Threading.Channels` queue + `BackgroundService` (the "BloodRequestCreated → matching → notify" flow). |
| Data | Azure SQL / SQL Server with EF Core 10 and migrations. Distance search = indexed bounding box in SQL + exact haversine in C#. Audit details stored as JSON. |
| Real time | ASP.NET Core SignalR (`/hubs/notifications`), `@microsoft/signalr` client. |
| Security | ASP.NET Core Identity, HttpOnly `SameSite=Strict` auth cookie, role-based policies, account lockout, secrets via `dotnet user-secrets` locally and App Service settings in Azure. |
| Testing | MSTest unit tests, integration tests with `WebApplicationFactory` against a real SQL Server, Playwright end-to-end tests. |
| DevOps | Azure Pipelines YAML (build → test → deploy), Bicep infrastructure, Application Insights (codeless agent). Dockerfile + docker-compose for local or any container host. |

## Architecture

```
Browser (React SPA) ──HTTP /api──►  ASP.NET Core app (one process)
       ▲                             ├─ Auth / Donors / Requests / Dashboard / Admin endpoints
       │                             ├─ Channel<BloodRequestCreated> ──► MatchingWorker (BackgroundService)
       └──── SignalR /hubs ◄─────────┴─ NotificationHub ◄───────────────────┘
                                      │
                                      ▼
                         Azure SQL (Identity, requests, responses, audit)
```

1. Coordinator `POST /api/requests` → row saved → event written to the channel.
2. `MatchingWorker` finds donors who are compatible, available, past their waiting period and inside the radius; it records each as `Notified`.
3. SignalR pushes `requestCreated` to those donors (and `responseUpdated` to the coordinator).
4. Donor accepts → coordinator's request view now includes that donor's phone/email, and the access is audited.

On restart, open requests with no matches are re-queued, so an event in the in-memory channel is never lost for good.

## Project structure

```
BloodConnect.slnx
src/BloodConnect.Api/
  Program.cs                 # services, auth, middleware, endpoint mapping
  Domain/                    # pure rules: blood groups, geo, eligibility, privacy
  Data/                      # entities, DbContext, seed, EF migrations
  Features/                  # endpoints per module + SignalR hub + matching worker
  wwwroot/                   # React build output (git-ignored)
tests/BloodConnect.Tests/    # MSTest: domain unit tests + API integration tests
web/                         # React + TypeScript (Vite)
  src/pages/                 # Home, Login, Register, FindDonor, Profile, Requests, Admin
  e2e/                       # Playwright tests
infra/main.bicep             # Azure resources (free tiers)
azure-pipelines.yml          # CI/CD
Dockerfile, docker-compose.yml
```

## Running locally

**Prerequisites:** [.NET 10 SDK](https://dotnet.microsoft.com/download), Node.js 22+, Docker Desktop.

```bash
# 1. Database (SQL Server in Docker, bound to localhost only)
docker compose up -d --wait db

# 2. Local secrets (stored outside the repo by dotnet user-secrets)
cd src/BloodConnect.Api
dotnet user-secrets set "ConnectionStrings:Default" "Server=localhost,1433;Database=BloodConnect;User Id=sa;Password=Local_dev_Pass1!;TrustServerCertificate=True"
dotnet user-secrets set "Admin:Email" "admin@bloodconnect.local"
dotnet user-secrets set "Admin:Password" "<pick one, 8+ chars with a lowercase letter and a digit>"
cd ../..

# 3. API (applies migrations and creates the admin on first start) → http://localhost:5080
dotnet run --project src/BloodConnect.Api

# 4. React dev server with hot reload → http://localhost:5173 (proxies /api and /hubs to :5080)
cd web && npm install && npm run dev
```

Or skip step 4: `cd web && npm run build` writes the app into `wwwroot`, and `dotnet run` serves everything at http://localhost:5080.

**Making a coordinator:** register a normal account, sign in as the admin, open **Admin**, and change that user's role to `Coordinator`. The user is signed out within a minute and gets the new role at their next login.

**Apple Silicon:** SQL Server has no arm64 image; Docker Desktop runs it under emulation (enable *Use Rosetta* in Docker settings if it fails to start).

## Testing

```bash
docker compose up -d --wait db      # tests need a real SQL Server

dotnet test                         # 31 unit + integration tests; each run uses its own throwaway database
cd web && npm run e2e               # builds the app, starts it, runs Playwright (first time: npx playwright install chromium)
```

Integration tests read the server from `BLOODCONNECT_TEST_SQL` (default: the compose database). E2E tests fake geolocation and block map tiles and geocoding, so they don't need the internet. The map needs WebGL; without it the page shows a text fallback and search still works.

## Running with Docker

```bash
cp .env.example .env                # edit the admin email/password
docker compose up --build           # app at http://localhost:8080
```

The image is a single container (React build + API) on `mcr.microsoft.com/dotnet/aspnet:10.0`, so it also runs on any container host if you'd rather not use App Service.

## Deploying to Azure (free)

| Resource | Tier | Cost | Limits worth knowing |
|---|---|---|---|
| App Service | F1 Free (Linux) | $0 | 60 CPU-min/day, 1 GB RAM, sleeps after ~20 min idle (first request wakes it), no custom-domain TLS |
| Azure SQL Database | Free offer (serverless) | $0 | 100k vCore-seconds + 32 GB per month; auto-pauses when idle (first query after a pause takes a few seconds; the app retries automatically) |
| Application Insights | Pay-as-you-go | $0 | Ingestion capped at 0.1 GB/day, under the 5 GB/month free allowance |
| Azure DevOps | Basic (≤5 users) | $0 | One free Microsoft-hosted pipeline job; new organizations must [request the free grant](https://aka.ms/azpipelines-parallelism-request) |

**One-time setup**

1. Create an Azure DevOps project, push this repo, and create a pipeline from `azure-pipelines.yml`.
2. **Project settings → Service connections → New → Azure Resource Manager**, name it `bloodconnect-azure` (or change `azureServiceConnection` in the YAML).
3. On the pipeline, add **secret** variables `sqlAdminPassword` (Azure SQL rules: 8+ chars, 3 of upper/lower/digit/symbol) and `adminPassword`.
4. Adjust `resourceGroup`, `location` and `adminEmail` at the top of `azure-pipelines.yml`.
5. Run the pipeline. On `main`, it provisions everything with Bicep (idempotent) and deploys. The site URL is printed by the Bicep step and shown in the App Service resource.

Pull requests run build + all tests but don't deploy. Track work in **Azure Boards** (user stories, sprints) and link them from commits with `AB#<id>`.

## API

All endpoints are under `/api`. Errors are [ProblemDetails](https://www.rfc-editor.org/rfc/rfc9457) JSON.

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/auth/register` | anyone | Create donor account, sign in |
| POST | `/auth/login` · `/auth/logout` | anyone | Cookie sign-in / sign-out |
| GET | `/auth/me` | signed in | Current profile, roles, eligibility date |
| PUT | `/auth/availability` · `/auth/profile` | signed in | Update availability / profile |
| GET | `/donors?bloodGroup=&lat=&lng=&radiusKm=&availability=` | anyone | Privacy-safe compatible donor search |
| GET | `/stats` | anyone | Public counters for the home page |
| POST | `/requests` | coordinator | Post an emergency request |
| GET | `/requests/{id}` | coordinator (owner) | Request with responses; contact shown for accepted donors |
| POST | `/requests/{id}/close` | coordinator (owner) | Mark fulfilled or cancelled |
| GET | `/requests/inbox` | signed in | Open requests this donor was matched to |
| POST | `/requests/{id}/respond` | matched donor | Accept or decline |
| GET | `/dashboard` | coordinator | Stats + request list (admins see all) |
| GET · PUT | `/admin/users` · `/admin/users/{id}/role` | admin | List users / change role |
| GET | `/admin/audit?take=` | admin | Latest audit events |

SignalR hub: `/hubs/notifications` (signed in). Server → client events: `requestCreated`, `responseUpdated`.

## Configuration

| Key | Default | Notes |
|---|---|---|
| `ConnectionStrings:Default` | none | SQL Server / Azure SQL connection string |
| `Admin:Email`, `Admin:Password` | none | First admin, created at startup if missing |
| `Donation:WaitingPeriodDays` | `56` | Days after a donation before a donor is matched again |

Environment variables use `__` for `:` (e.g. `ConnectionStrings__Default`).

## Troubleshooting

| Symptom | Fix |
|---|---|
| `A network-related or instance-specific error` on start | Database not running: `docker compose up -d --wait db` |
| `Login failed for user 'sa'` | Password in user-secrets doesn't match `MSSQL_SA_PASSWORD` used by compose |
| SQL container exits immediately on a Mac | Docker Desktop → Settings → General → enable *Use Rosetta for x86/amd64 emulation* |
| `/api/...` returns 401 in the Vite dev server | Start the API too (`dotnet run`); the dev server only proxies |
| Donor never gets matched | They need a location on their profile, must be marked Available, and must be past the waiting period |
| First request on Azure is slow | Free App Service sleeps when idle and Azure SQL auto-pauses; both wake on the first request |
