# MediPassage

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

## Notes

- Users can still bring their own AI/Places API key via the in-app Settings
  panel; those are sent per-request to the backend rather than called
  directly from the browser.
- `.env` is gitignored. Never commit real keys — rotate immediately if one
  is ever pushed by mistake.
