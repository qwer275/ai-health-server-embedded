# MediPassage

**🔗 Live demo: [qwer275.github.io/ai-health-server-embedded](https://qwer275.github.io/ai-health-server-embedded/)**

> Note: the backend runs on Render's free tier, which sleeps after inactivity.
> The first request after a while can take up to ~50 seconds to wake it up —
> that's expected, not a bug. It'll be fast again after that.

A healthcare triage & doctor-finder app with an Express backend that proxies
all third-party API calls (Gemini, Google Places, OCR.space, OpenRouter,
OpenAI) so no API key is ever exposed to the browser.

## Setup

```bash
npm install
cp .env.example .env    # then fill in your real keys
npm start                # serves the app at http://localhost:3000
```

## Project structure

```text
.
├── public/           # static frontend (served as-is)
│   ├── index.html
│   ├── app.js
│   └── styles.css
├── server.js          # Express backend — holds all API keys
├── package.json
├── .env.example        # template — safe to commit
└── .env                # your real keys — gitignored, never commit
```

## Deployment

This project is deployed as two pieces:

- **Frontend** (`public/`) → GitHub Pages, auto-deployed by
  `.github/workflows/pages.yml` on every push to `main`.
- **Backend** (`server.js`) → Render, using `render.yaml` as a starting
  config (real key values are set in Render's dashboard, not in the repo).

`public/app.js` points at the deployed backend via the `API_BASE` constant
near the top of the file.

## Notes

- Users can still bring their own AI/Places API key via the in-app Settings
  panel; those are sent per-request to the backend rather than called
  directly from the browser.
- `.env` is gitignored. Never commit real keys — rotate immediately if one
  is ever pushed by mistake.

