# 🎓 Scorely – AI‑Powered Answer Sheet Evaluation System

**Scorely** is an end‑to‑end web application that automatically evaluates student answer sheets using computer‑vision OCR, large language models, and a custom hybrid semantic‑matching engine.  The system provides a clean admin/teacher dashboard, real‑time analytics, and a static **Report** page that can be shared as read‑only documentation.

---

## Table of Contents
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture Overview](#architecture-overview)
- [Quick Start (VS Code)](#quick-start-vs-code)
- [Running with a Single Command](#running-with-a-single-command)
- [API Documentation](#api-documentation)
- [Production Configuration](docs/production-configuration.md)
- [Development Workflow](#development-workflow)
- [Testing the Report Page](#testing-the-report-page)
- [Future Roadmap](#future-roadmap)
- [License](#license)

---

## Features
- **Automated question‑paper parsing** – upload a PDF and the system extracts questions, marks and generates reference answers.
- **Hybrid evaluation engine** – combines unit/measurement normalization, keyword matching, and semantic embeddings to give fair scores even for short numeric answers.
- **Role‑based dashboards** – separate admin and teacher UIs with RBAC.
- **Static Report page** – read‑only view of the project specification rendered from `README.md` itself.
- **Metrics & analytics** – total sheets, evaluated/pending counts, average marks, per‑teacher statistics.

---

## Tech Stack
| Layer | Technology | Reason |
|------|------------|--------|
| Frontend | **React 18** + **Vite** + **TailwindCSS** | Fast HMR, tiny bundles, utility‑first styling |
| Backend | **FastAPI** + **Uvicorn** | Async, automatic OpenAPI docs |
| Database | **MongoDB Atlas or local development MongoDB** + **Beanie ODM** | Schema‑flexible documents, async driver |
| OCR / Vision | NVIDIA NIM (`nemotron‑3.5‑super‑vl‑120b‑a12b`) | High‑accuracy handwriting & diagram transcription |
| LLM | NVIDIA NIM (`nemotron‑3.5‑lightning‑30b‑a3b`) | Generates reference answers & parsing logic |
| Embeddings | **Sentence‑Transformers** (`paraphrase‑MiniLM‑L6‑v2`) | 384‑dim dense vectors for semantic similarity |
| Auth | **JWT** (`python‑jose`) + **Passlib** (`bcrypt`, `pbkdf2_sha256`) | Stateless, secure token authentication |
| Mailer | **EmailJS REST API** | Server-side templated delivery from FastAPI |

---

## Architecture Overview
```mermaid
flowchart TD
    subgraph Client["🖥️ Frontend (React)" ]
        A1[Admin Dashboard]
        A2[Teacher Dashboard]
        A3[Question Paper Manager]
        A4[Student Evaluation & Reports]
    end
    subgraph API["⚡ FastAPI Backend" ]
        B1[/api/auth]
        B2[/api/admin]
        B3[/api/teacher]
    end
    subgraph AI["🧠 AI Engine" ]
        C1[Vision OCR]
        C2[LLM Question & Rubric Extractor]
        C3[Reference Answer Synthesizer]
        C4[Hybrid Evaluation Engine]
    end
    subgraph DB["💾 MongoDB" ]
        D1[Users]
        D2[Teachers]
        D3[Question Papers]
        D4[Answers & Results]
    end
    Client <--> |REST| API
    API <--> |AI Calls| AI
    API <--> |CRUD| DB
```

---

## Quick Start (VS Code)
1. **Open the workspace**
   ```powershell
   code D:\ai_evaluation-main
   ```
2. **Install dependencies (once)**
   - *Backend*
     ```powershell
     cd backend
     python -m venv venv
     .\venv\Scripts\Activate.ps1
     pip install -r requirements.txt
     ```
   - *Frontend*
     ```powershell
     cd ..\frontend
     npm install   # or pnpm install if you prefer pnpm
     ```
3. **Add VS Code launch configurations** – the repo already contains `.vscode/launch.json` with two configurations (`Backend: FastAPI` and `Frontend: Vite dev`) and a compound `Run Full Stack`.
4. **Run**
   - Open the **Run** view (⇧ Ctrl D).
   - Select **Run Full Stack** from the dropdown.
   - Press the **▶️ Play** button.
5. Open your browser:
   - Frontend: `http://localhost:5173`
   - Backend docs: `http://localhost:8000/docs`

---

## Running with a Single Command (no terminal juggling)
A helper script `run_project.bat` is provided in the repo root. From any terminal (or VS Code’s integrated terminal) run:
```powershell
cmd /c .\run_project.bat
```
It launches the backend and frontend in separate windows automatically.

---

## API Documentation
Node.js is the primary business API; FastAPI remains the internal AI service.

- **Node API base** – `http://localhost:8001`
- **FastAPI AI/OpenAPI docs** – `http://localhost:8000/docs`

Primary Node endpoints include:
- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/academic/subjects`
- `GET /api/academic/question-papers`
- `POST /api/academic/question-papers/import`
- `POST /api/answer-sheets`
- `POST /api/evaluations`
- `GET /api/analytics/teachers/me`
- `GET /api/analytics/institution/summary`

---

## Production Configuration

See [production configuration and initial administrator preparation](docs/production-configuration.md) for JWT secret generation, environment-based CORS, EmailJS server-side configuration, safe local demo tools, and the CLI-only one-time administrator bootstrap. No default administrator credentials are provided.

---

## Development Workflow
1. **Make changes** – edit React components under `frontend/src/` or FastAPI routes under `backend/app/`.
2. **Hot‑reload** – Vite refreshes the UI instantly; FastAPI reloads on file change if you start it with `uvicorn --reload` (add `--reload` to the launch config for dev).
3. **Static Report page** – the new `Report.tsx` renders this `README.md` as read‑only markdown. No edit controls are exposed.
4. **Testing** – run the backend tests (if any) via:
   ```powershell
   cd backend
   .\venv\Scripts\activate.ps1
   pytest
   ```

---

## Testing the Report Page
After the servers are running, navigate to:
```
http://localhost:5173/report
```
You should see the documentation rendered nicely with Tailwind’s `prose` styling. The page is static – there are no edit buttons.

---

## Future Roadmap
- Multilingual grading (regional Indian languages).
- Math formula parsing via **SymPy** / **Mathpix**.
- Diagram and sketch evaluation using vision‑language models.
- Plagiarism detection across student batches.
- Containerised deployment (Docker + CI/CD).

---

## License
This project is released under the **MIT License**.

---

*Happy coding!*