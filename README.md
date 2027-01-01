# CheckMate.ai

**Modern AI chess game review and coaching.**

Engine-backed move analysis, natural-language commentary, and a responsive Play-vs-AI board built for both desktop and mobile.

![CheckMate.ai AI Chess Game Review Coach](/frontend/src/assets/banner.jpeg)

![React + Vite](https://img.shields.io/badge/Frontend-React%20%2B%20Vite-61DAFB?logo=react&logoColor=white)
![Flask + Gunicorn](https://img.shields.io/badge/Backend-Flask%20%2B%20Gunicorn-000000?logo=flask&logoColor=white)
![Version v1.1.0](https://img.shields.io/badge/Version-v1.1.0-00A29C)
![Live Demo](https://img.shields.io/badge/Demo-chess.vercel.app-00758D)

[Get started](#get-started) · [What's included](#whats-included) · [Live Demo](https://chess.vercel.app) · [Contributing](#contributing)

---

> **Active development:** CheckMate.ai is currently at **`v1.1.0`**. Core game
> review, AI coaching, mobile responsiveness, and Play-vs-AI mode are live;
> additional training features are on the roadmap.

## Get started

**Requirements:** Node.js 18+ and Python 3.10+.

```sh
git clone https://github.com/tharindudev13/chess.git
cd chess
```

### 1. Start the Flask backend

```sh
cd backend
python -m venv venv
# Windows: venv\Scripts\activate  |  macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
python app.py
```

Copy `.env.example` to `.env` and add your required backend environment variables before running.

### 2. Start the React + Vite frontend

```sh
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. If you are pointing to a custom backend URL, set it in `frontend/.env`.

## What's included

| Module | Status | Features |
| --- | --- | --- |
| **Game Review & AI Coach** | **Live · v1.1.0** | Move-by-move engine evaluation, CPL & accuracy stats, advantage graph, voice toggle, and perspective-aware AI commentary |
| **Play vs. AI** | **Live · v1.1.0** | White/Black/Random color picker, automatic board flip, confirmation-guarded Resign, and smart evaluation-based Offer Draw |
| **Responsive UI & Board** | **Live · v1.1.0** | Dark-mode Slate theme, `cburnett` SVG pieces, tapered SVG coaching arrows, legal move dots/rings, figurine move labels, 3:1 desktop layout, and decluttered mobile review screen |
| **Deployment** | **Live** | Hybrid Vercel (React/Vite SPA) + Render (Flask/Gunicorn API) architecture |

## Coming soon

Future updates will be added incrementally with full testing before release. Planned additions include deeper opening explorer stats, puzzle drills from your own blunders, and expanded post-game summaries.

### UI & layout at a glance

| View | Layout | Key Details |
| --- | --- | --- |
| **Desktop (`>= 768px`)** | 3:1 Board-to-Panel | Full-height board with vertical eval bar; compact review & timeline sidebar |
| **Mobile (`< 768px`)** | Stacked Single-Column | Comment Card → Full-Width Board → Horizontal Eval Bar → 3-Move Timeline → Slim Bottom Nav |
| **Eval Bar** | Orientation-Aware | `+` anchored to White, `-` anchored to Black, mate scores (`M#`) supported |
| **Offer Draw Logic** | Eval-Based | Rejects if AI eval ≥ `+1.5`, accepts if ≤ `-1.5`, random in equal positions |

## Development & Deployment

* **Frontend (Vercel):** Built with Vite (`npm run build`) with SPA fallback routing enabled.
* **Backend (Render):** Served via Gunicorn bound to `0.0.0.0:$PORT`, with CORS configured for local dev and the deployed Vercel origin.

## Contributing

Contributions are welcome. Please keep changes focused, test both desktop and mobile viewports before opening a pull request, and avoid committing secrets or `.env` files.

## License

This project is open source. The `cburnett` chess piece SVGs are sourced from [Lichess](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett).
