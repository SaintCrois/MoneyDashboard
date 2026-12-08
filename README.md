# น้องไทนี่ โดย WhyMove

ผลงานสำหรับ Trinity Securities Future Finance Innovation Hackathon 2026 (หัวข้อ AI for Insight)

น้องไทนี่ให้นักลงทุนมือใหม่จดไว้ว่าซื้อหรือสนใจหุ้นเพราะอะไร ได้ไอเดียมาจากไหน อะไรจะทำให้เหตุผลนั้นไม่จริง และตั้งใจจะทำอะไรถ้าไม่จริง แล้วกลับมาเช็กเหตุผลนั้นให้เมื่อสัญญาณที่ผู้ใช้ตั้งไว้เกิดขึ้น เช่น ราคาลงถึงระดับที่ตั้ง ตัวเลขของเหตุผลเปลี่ยน หรือมีข่าวที่เกี่ยวกับเหตุผล ไทนี่ไม่บอกว่าควรซื้อ ขาย หรือถือ ถ้าผู้ใช้อยากได้คำแนะนำ จะส่งต่อให้ผู้แนะนำการลงทุนเมื่อผู้ใช้ยินยอมเท่านั้น

หน้าแชตออกแบบตามข้อจำกัดของ LINE คือข้อความสั้น ปุ่มตอบเร็ว และการ์ดขนาดเล็ก ส่วนที่ใหญ่กว่านั้น เช่น ผลเช็กแบบเต็ม ภาพรวมของหุ้นที่จด และมุมมองของบริษัทหลักทรัพย์ เปิดเป็นหน้าเว็บ

WhyMove ซึ่งเป็นงานรอบแรกของทีม ยังอยู่ใน repo นี้และทำหน้าที่เป็นเครื่องยนต์ข่าว (ดึงข่าว จับคู่ข่าวกับบริษัท) เอกสารของระบบเดิมอยู่ครึ่งล่างของไฟล์นี้

## ส่วนไหนทำงานจริง ส่วนไหนจำลอง

| ส่วน | สถานะ |
|---|---|
| การเช็กเหตุผลเจ็ดขั้น (ราคา เทียบตลาดและกลุ่ม สัญญาณ ข่าว เหตุผล AI) | ทำงานจริง มีเทสต์อัตโนมัติ |
| ข่าว | ข่าวจริง ดึงจาก RSS และไฟล์ข่าวย้อนหลังที่ทีมรวบรวมเอง ทุกชิ้นมีลิงก์ต้นฉบับ |
| ราคาหุ้นใน repo นี้ | ข้อมูลจำลองที่ทีมแต่งขึ้น (`server/data/demo/prices_demo_mock.csv`) ราคาจริงที่ผู้จัดให้ใช้พัฒนาอยู่ในเครื่องของทีมเท่านั้น ไม่อยู่ใน repo |
| LINE บัญชี Trinity ผู้แนะนำการลงทุน และการทักหาผู้ใช้เอง | จำลอง ในต้นแบบผู้ใช้ข้ามไปวันที่ต้องการเอง |
| การอ่านรูปหน้าพอร์ต | จำลอง กดปุ่มแล้วได้พอร์ตตัวอย่างที่เตรียมไว้ ยังไม่มีการอ่านรูปจริงและไม่มีรูปถูกส่งไปที่ไหน ทุกที่ที่แสดงพอร์ตติดป้ายบอก |

## ข้อมูลไหลยังไง

```mermaid
flowchart LR
  prices["ไฟล์ราคาหุ้น"] --> s1["1 อ่านราคา"]
  prices --> s2["2 เทียบกับตลาดและหุ้นกลุ่มเดียวกัน"]
  sectors["รายชื่อหุ้นในหมวด"] --> s2
  note["สิ่งที่ผู้ใช้จด"] --> s3["3 เทียบกับสัญญาณที่ตั้งไว้"]
  prices --> s3
  news["ข่าว"] --> s4["4 เลือกข่าวในช่วงที่ถือ"]
  s4 --> s5["5 จับคู่ข่าวกับบริษัท"]
  note --> s6["6 เทียบกับเหตุผลที่จด"]
  prices --> s6
  s5 --> s6
  s5 --> s7["7 AI อ่านข่าวเทียบกับเหตุผล"]
  note --> s7
  s1 --> card["การ์ดผลเช็ก"]
  s2 --> card
  s3 --> card
  s6 --> card
  s7 --> card
```

ขั้น 1 ถึง 6 เป็นโค้ดทั้งหมด ขั้น 7 เป็นขั้นเดียวที่ใช้ AI และทำงานเฉพาะเมื่อผู้ใช้กดสั่งบนการ์ด AI ได้รับเฉพาะข้อความข่าวกับเหตุผล ไม่ได้รับราคา และทุกประโยคที่ AI เขียนถูกตรวจก่อนแสดง ประโยคที่มีตัวเลขนอกข่าว คำแนะนำซื้อขาย หรือการคาดการณ์ราคาหุ้น จะถูกตัดออกและการ์ดบอกว่าตัดกี่ข้อ

## รันในเครื่อง

เครื่องต้องมี Python 3.10 ขึ้นไป Node.js 18 ขึ้นไป และ Docker Desktop (ใช้รัน PostgreSQL)

**1. ตั้งค่าครั้งแรก** รันจากโฟลเดอร์หลักของ repo

```sh
python -m venv .venv
.venv/bin/pip install -r server/requirements.txt     # Windows: .venv\Scripts\pip
cp .env.example .env                                  # Windows: copy .env.example .env
docker compose up -d
```

**2. เปิดหลังบ้าน** (เปิดทิ้งไว้) ตารางในฐานข้อมูลถูกสร้างเองตอนเปิดครั้งแรก

```sh
./dev.sh                                              # macOS และ Linux
uvicorn app.main:app --app-dir server --port 8000     # Windows
```

**3. ใส่บริษัทและข่าว** (ทำครั้งเดียว ต้องตั้ง `TEAM_MODE=1` ใน `.env` ก่อน)

- เปิด http://localhost:8000/docs แล้วเรียก `POST /api/companies/sync` เพื่อโหลดรายชื่อบริษัท
- เรียก `POST /api/news/ingest` เพื่อดึงข่าวปัจจุบันจาก RSS
- รัน `python -m server.scripts.import_news` เพื่อนำเข้าข่าวย้อนหลังของหุ้นตัวอย่าง

**4. เปิดหน้าเว็บ** (อีกหน้าต่างหนึ่ง) แล้วเปิด http://localhost:5173

```sh
cd web
npm install
npm run dev
```

## ค่าใน `.env` ที่ควรรู้

| ชื่อ | ใช้ทำอะไร |
|---|---|
| `TEAM_MODE=1` | เปิดคำขอที่แก้ข้อมูลในฐานข้อมูล ตั้งเฉพาะในเครื่องของทีม ห้ามตั้งบนเครื่องที่คนนอกเข้าได้ |
| `SET100_EOD_CSV` | ที่อยู่ของไฟล์ราคาจริงในเครื่อง ถ้าไม่ตั้ง ระบบใช้ราคาจำลองใน repo และติดป้ายบนจอ |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | โมเดลของขั้นที่ 7 ถ้าไม่ตั้ง การเช็กยังทำงานครบจากโค้ด |
| `TINY_AI_ACCESS_CODE` | รหัสที่ต้องพิมพ์ทุกครั้งก่อนให้ AI อ่านข่าวด้วยคีย์ของเซิร์ฟเวอร์ กันไม่ให้คนนอกใช้โควตาของทีม |
| `GEMINI_MAX_CALLS_PER_DAY`, `GEMINI_MAX_CALLS_PER_MINUTE` | เพดานจำนวนครั้งที่เรียก AI |

ไม่ต้องตั้งคีย์ AI บนเซิร์ฟเวอร์ก็ใช้ AI ได้ ผู้ใช้แต่ละคนใส่คีย์ Google Gemini ของตัวเองได้ที่หน้าตั้งค่าของเว็บ คีย์เก็บในเบราว์เซอร์ของเขา ส่งมาเฉพาะตอนกดให้ AI อ่าน เซิร์ฟเวอร์ไม่เก็บ ไม่เขียนลง log และไม่นับรวมในเพดานของทีม

ห้าม commit ไฟล์ `.env` และห้ามใส่ไฟล์ราคาจริงหรือตัวเลขที่คิดจากไฟล์นั้นลงใน repo นี้ เพราะ repo เป็นสาธารณะ

## เทสต์

```sh
cd server && ../.venv/bin/python -m pytest -q          # หลังบ้าน 273 ข้อ
cd web && npm test                                     # หน้าเว็บ 31 ข้อ
cd web && npm run build
```

เทสต์ทั้งหมดใช้ราคาจำลองและโมเดลตัวแทน ไม่เรียก AI จริงและไม่ต้องมีไฟล์ราคาจริง

## โค้ดอยู่ตรงไหน

| ที่อยู่ | มีอะไร |
|---|---|
| `server/app/api/tiny.py` | ทุก endpoint ของไทนี่ |
| `server/app/services/tiny_service.py` | การเช็กเหตุผล สัญญาณ และการเทียบกับตลาดและกลุ่ม |
| `server/app/services/tiny_ai.py` | คำสั่งที่ส่งให้ AI และการตรวจทุกประโยคที่ AI ตอบ |
| `server/app/services/tiny_reader.py` | กติกาว่าเรียก AI ได้เมื่อไร เพดานรายวัน และการเก็บผลที่อ่านแล้วไว้ใช้ซ้ำ |
| `server/app/services/price_split_service.py` | การอ่านไฟล์ราคาและคิดการขยับของหุ้น กลุ่ม และตลาด |
| `server/data/news/replay_news.csv` | ข่าวย้อนหลังของหุ้นตัวอย่าง หัวข้อ วันที่ ลิงก์ และสรุปที่ทีมเขียนเอง |
| `server/data/reference/set_sectors.json` | รายชื่อหุ้นในแต่ละหมวดของ SET |
| `web/src/pages/Tiny.tsx`, `web/src/tiny/` | หน้าแชต การ์ดผลเช็กสองขนาด หน้าเต็มของผลเช็ก ภาพรวมของหุ้นที่จด มุมมองของบริษัทหลักทรัพย์ และหน้าที่มาของข้อมูล |
| `web/src/tiny/aiKey.ts`, `web/src/pages/Settings.tsx` | การเก็บคีย์ AI ของผู้ใช้เองในเบราว์เซอร์ |
| `docs/tiny-api.md` | รายละเอียดของ API กติกาความปลอดภัย และข้อจำกัดของข้อมูล |

## ข้อจำกัดที่รู้อยู่

- การจับคู่ข่าวกับบริษัทและกับเหตุผลใช้คำสำคัญ ยังไม่มีตัวเลขความแม่น ชุดทดสอบอยู่ใน `server/data/eval/` และยังไม่ได้ติดป้ายคำตอบ
- ตัวเลขของตลาดและกลุ่มคิดจากหุ้นที่อยู่ในไฟล์ราคา ไม่ใช่ดัชนี SET หรือดัชนีหมวด
- เหตุผลแบบตัวเลข (ปันผลต่อหุ้น กำไรต่อหุ้น) คิดย้อนจากอัตราส่วนในไฟล์ราคา ไม่ใช่ตัวเลขจากงบโดยตรง
- AI อาจตอบไม่เหมือนกันทุกครั้ง ระบบจึงเก็บผลที่อ่านครั้งแรกไว้และใช้ผลเดิมเมื่อถามคำถามเดิม
- เหตุผลและสัญญาณที่ผู้ใช้พิมพ์เอง ระบบเก็บและแสดงตามที่พิมพ์ แต่ยังตรวจให้ไม่ได้ ผู้ใช้ขอให้ AI จับคู่เหตุผลที่พิมพ์กับข้อที่ตรวจได้ได้ แล้วเลือกเอง
- มุมมองของบริษัทหลักทรัพย์เป็นภาพตัวอย่าง นับจากบันทึกในเบราว์เซอร์ของเครื่องที่เปิด ยังไม่มีการเก็บข้อมูลรวมที่เซิร์ฟเวอร์ และความเชื่อมโยงกับรายได้เป็นสมมติฐานที่ยังไม่มีตัวเลขพิสูจน์

---

# AI Investment Impact Radar (เอกสารของระบบเดิม)

ส่วนนี้เป็น README เดิมของระบบที่ไทนี่สร้างต่อยอด เก็บไว้ตามเดิม คำสั่งบางส่วนเป็นของหน้า Streamlit รุ่นแรก

## WhyMove web app

The user-facing web app (React) lives in `web/`. Setup steps, including loading
the 10 companies and the news, are in [`web/README.md`](web/README.md).

## Dashboard demo (no AI API required)

On Dashboard, select a company and click **ประมวลผล (Demo)**. The app loads up
to 100 recent stored news articles and ranks them locally using company/ticker,
industry, and business keyword matches. Exact normalized headline duplicates are
removed; at most eight matching articles are shown. This is a keyword shortlist,
not semantic analysis or an exhaustive search of the database.

The processing panel lists the shortlisted news, explicitly says no real AI is
used, and displays approximately two seconds of simulated progress. It then
opens a summary view with prepared, conditional impact scenarios, the matching
news, and items to verify. The back button returns to company selection. No
provider call, key, token charge, or assessment database write occurs in this
flow. An empty/unavailable news feed or no matching articles is reported without
fabricating news or results. The result snapshot stays only in Streamlit session
state; it is separate from actual assessments. News is still collected through
the existing backend on Events.

## Optional AI assessment API

The optional backend AI analysis uses the OpenAI Responses API with validated structured output.
Existing baseline endpoints remain rule-based unless `use_ai: true` is requested.

In the backend `.env`, configure:

```dotenv
AI_ENABLED=true
OPENAI_API_KEY=your_api_key
OPENAI_MODEL=your_supported_model
```

Choose a model available to your API account that supports Responses Structured
Outputs, then restart FastAPI. No additional Python package or schema migration
is needed for this feature. Never commit the key. AI is disabled by default.

Real AI is available only through an explicit API request (see below); Dashboard
now uses the local demo journey. Each AI company/event request is potentially
billable. Saved AI results are labelled `llm_openai_v1` and can be inspected through
the API or existing Analysis assessment view.

The provider receives the selected article excerpt, company profile and stored
financial/market summaries. Requests disable provider response storage with
`store: false`. The complete input snapshot and model name are retained locally.
No real API call is made by the automated tests.

AI can examine indirect exposure without a pre-existing ticker mapping. These
interpretations do not create or overwrite evidence-based EventCompany mappings.
Missing company business descriptions (including the initial seed profiles) limit
how specifically the model can explain exposure; populate `Company.description`
and its `source` from verified business disclosures for useful segment analysis.
No financial or price data is invented to fill missing inputs. Model confidence
is subjective, not a calibrated probability. This is research assistance.

Provider timeout, refusal, invalid output, and unknown evidence references return
a clear error without saving a baseline result as AI. Check existing saved results
before retrying a client timeout.

API: `GET /api/analysis/status` returns readiness without secrets.
`POST /api/assessments/generate` accepts
`{"company_id": 1, "event_id": 2, "use_ai": true}`. AI requires one explicit
event; bulk background inference and automatic re-analysis are not enabled.

Reference: https://developers.openai.com/api/docs/guides/structured-outputs

From Global Events to Investment Insights.

An AI-powered investment research platform that monitors global and local events,
identifies potentially affected industries and publicly listed companies, analyzes
company financial health and market activity, and generates evidence-backed
investment impact assessments.

The initial MVP focuses on selected Thai publicly listed companies and one or two
industries.

## Technology Stack

- Python
- Streamlit — frontend
- FastAPI — backend
- PostgreSQL 16 — database
- SQLAlchemy — ORM
- Pandas — data processing
- Docker Compose — PostgreSQL containerization
- Pytest — automated testing
- python-dotenv — environment configuration

## Project Structure

```text
Hackathon/
├── client/
│   ├── app.py               # Streamlit frontend (Dashboard/Events/Companies/Analysis)
│   ├── requirements.txt
│   └── tests/
├── server/
│   ├── app/
│   │   ├── main.py          # FastAPI entry point
│   │   ├── database.py      # SQLAlchemy connection & session
│   │   ├── api/             # health, companies, industries, news, events, financials, market, assessments
│   │   ├── models/          # SQLAlchemy models
│   │   ├── schemas/         # Pydantic request/response schemas
│   │   └── services/        # news ingestion/relevance, event/mapping, SET sync, financial/market/assessment
│   ├── data/
│   │   └── set_companies_template.csv  # documented SET company CSV fallback template
│   ├── scripts/
│   │   ├── init_db.py
│   │   ├── seed_data.py
│   │   ├── migrate_sprint2.py
│   │   ├── migrate_sprint3.py
│   │   └── migrate_news_matching.py
│   ├── tests/               # API, service, integration, regression tests
│   └── requirements.txt
├── database/
│   └── init.sql
├── documents/
│   ├── srs.md, sts.md, sds.md, plan.md
├── docker-compose.yml
├── .env.example
└── README.md
```

## Prerequisites

- Python 3.10+
- Docker Desktop (for PostgreSQL 16)
- Git

## Installation

1. Clone or open the repository:

   ```powershell
   cd <PROJECT_DIRECTORY>
   ```

2. Create and activate the Python virtual environment (already present at `.venv`):

   ```powershell
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   ```

3. Install backend dependencies:

   ```powershell
   pip install -r server/requirements.txt
   ```

4. Install frontend dependencies:

   ```powershell
   pip install -r client/requirements.txt
   ```

## Environment Configuration

Configuration is driven by environment variables. Copy `.env.example` to `.env`
and adjust values as needed:

```powershell
copy .env.example .env
```

`.env.example` contains required and optional variables:

| Variable | Description | Example |
|---|---|---|
| POSTGRES_DB | PostgreSQL database name | investment_radar |
| POSTGRES_USER | PostgreSQL user | radar_user |
| POSTGRES_PASSWORD | PostgreSQL password | change_this_password |
| DATABASE_URL | SQLAlchemy database URL | postgresql://radar_user:...@localhost:5432/investment_radar |
| BACKEND_URL | FastAPI backend base URL | http://localhost:8000 |
| SET_COMPANY_API_URL | (Optional) Official/authorized SET company reference API endpoint | *(unset by default)* |
| SET_COMPANY_API_KEY | (Optional) API credential for SET company API | *(unset by default)* |
| SET_COMPANY_API_KEY_HEADER | (Optional) Header name for API key (default Authorization) | Authorization |
| SET_COMPANY_CSV_PATH | (Optional) Path to documented company CSV fallback | server/data/set_companies_template.csv |
| NEWS_SOURCES_JSON | (Optional) JSON override for configured news sources | *(unset by default)* |

### Security

- `.env` is ignored by Git (see `.gitignore`).
- `.venv`, `__pycache__`, and generated files are ignored by Git.
- Never commit `.env` or any secrets/credentials.
- SET/company sync uses official/authorized APIs when configured; credentials must come from environment variables. No undocumented scraping or access bypass is implemented. If official API access is unavailable/unauthorized, a documented CSV fallback can be used.

## PostgreSQL Startup

Start the PostgreSQL 16 container with Docker Compose:

```powershell
docker compose up -d
```

This starts the `investment_radar_db` container (PostgreSQL 16), mounts a named
volume for data persistence, and applies `database/init.sql` on first init.

Verify the container is healthy:

```powershell
docker ps
```

## Database Initialization

Create all SQLAlchemy tables (idempotent, non-destructive):

```powershell
python -m server.scripts.init_db
```

Optionally seed illustrative reference data (idempotent, safe to re-run):

```powershell
python -m server.scripts.seed_data
```

The seed inserts Industries (Energy, Tourism, Petrochemicals) and Companies
(PTT, PTTEP, AOT, IVL) only. It never inserts fabricated financial or market
data.

Apply the Sprint 2 additive schema migration (idempotent, non-destructive)
to add Sprint 2 columns and constraints to an existing Sprint 1 database:

```powershell
python -m server.scripts.migrate_sprint2
```

## Backend Startup

Start the FastAPI backend:

```powershell
uvicorn app.main:app --reload --app-dir server
```

The backend listens on `http://localhost:8000`. The existing `/health` endpoint
responds `{"status": "ok"}`, and tables are created automatically on startup.

### API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Backend health check. |
| GET | `/api/companies` | List companies (optional `industry_id` filter). |
| GET | `/api/companies/{id}` | Get a single company (404 if missing). |
| POST | `/api/companies` | Create a company (rejects duplicate ticker). |
| GET | `/api/industries` | List all industries. |
| POST | `/api/industries` | Create an industry (rejects duplicate name). |
| GET | `/api/news` | List news articles (paginated). |
| GET | `/api/news/{id}` | Get a single news article (404 if missing). |
| POST | `/api/news/ingest` | Ingest articles from configured sources. |
| GET | `/api/events` | List events (optional `category` filter). |
| GET | `/api/events/{id}` | Get a single event (404 if missing). |
| POST | `/api/events/process` | Process articles into structured events. |
| GET | `/api/events/categories` | List supported event categories. |
| GET | `/api/events/{id}/industries` | Industries potentially affected by an event. |
| GET | `/api/events/{id}/companies` | Companies potentially affected by an event. |
| GET | `/api/companies/{id}/events` | Events potentially affecting a company. |

## Frontend Startup

Start the Streamlit frontend in a separate terminal:

```powershell
streamlit run client/app.py
```

The frontend listens on `http://localhost:8501` by default and retrieves all
data through the FastAPI backend (it never connects to PostgreSQL directly).

The WhyMove web app is a second frontend on `http://localhost:5173`; see
[`web/README.md`](web/README.md).

## Test Execution

Run the backend test suite:

```powershell
python -m pytest server/tests -v
```

Run the frontend test suite:

```powershell
python -m pytest client/tests -v
```

Run all tests:

```powershell
python -m pytest server/tests client/tests -v
```

## Test Execution

Tests use a per-test rolled-back transaction, so the development database is
never modified. External news sources are mocked in automated tests.

Run the backend test suite:

```powershell
python -m pytest server/tests -v
```

Run the frontend test suite:

```powershell
python -m pytest client/tests -v
```

Run all tests:

```powershell
python -m pytest server/tests client/tests -v
```

## Current Implementation Status

Sprint 1 (Foundation and Database) is complete:

- [x] Reproducible Python development environment (`.venv`, `requirements.txt`)
- [x] PostgreSQL 16 running via Docker Compose
- [x] Environment-variable-based configuration (`.env` / `.env.example`)
- [x] `.env`, `.venv`, `__pycache__` ignored by Git
- [x] SQLAlchemy models for all 9 Sprint 1 tables with relationships, constraints, and indexes
- [x] Non-destructive database initialization (`server/scripts/init_db.py`)
- [x] Idempotent reference-data seed (`server/scripts/seed_data.py`)
- [x] FastAPI backend with `/health`, `/api/companies`, `/api/industries` endpoints
- [x] Streamlit frontend shell (Dashboard, Events, Companies, Analysis)
- [x] Frontend retrieves data through FastAPI, handles backend failures gracefully
- [x] Automated tests passing

Sprint 2 (News and Event Intelligence) is complete:

- [x] News ingestion from configurable RSS sources (`server/services/news_service.py`, `news_sources.py`)
- [x] Duplicate article prevention via unique URL constraint
- [x] Graceful source-failure handling (no crash, application keeps working)
- [x] Rule-based event extraction and classification (`server/services/event_service.py`)
- [x] Event categories: Economic, Political, Regulatory, Natural Disaster, Geopolitical, Industry Development, Corporate, Energy, Tourism, Technology
- [x] Event-to-industry and event-to-company mapping (`server/services/impact_mapping_service.py`)
- [x] Additive, non-destructive schema migration (`server/scripts/migrate_sprint2.py`)
- [x] News and events API endpoints
- [x] Streamlit Events page (articles, events, mappings, ingestion/processing buttons, filters, search)
- [x] Automated tests: 28 Sprint 1 + 36 Sprint 2 = 64 passing

Sprint 3+ features (financial analysis, market analysis, AI impact assessment,
advanced dashboard analytics) are intentionally not implemented.
