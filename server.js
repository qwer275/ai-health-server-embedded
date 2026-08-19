// server.js
// All real API keys live here, in environment variables (see .env.example).
// The browser never sees them. Requires Node 18+ (built-in fetch/FormData/Blob).

require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// Only allow browser requests from your published frontend's origin
// (e.g. https://your-username.github.io). Set ALLOWED_ORIGIN in .env.
// Same-origin requests (e.g. Postman, curl, server-to-server) aren't
// affected — CORS is a browser-enforced restriction only.
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "*";
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: "15mb" })); // OCR images arrive as base64 JSON
app.use(express.static(path.join(__dirname, "public")));

// ---------------------------------------------------------------------------
// Gemini Flash (triage + lab-report analysis)
// which: "triage" -> GEMINI_TRIAGE_API_KEY, "lab" -> GEMINI_LAB_API_KEY
// Mirrors the original client-side model list + OpenRouter fallback.
// ---------------------------------------------------------------------------
async function callGemini(promptText, apiKey) {
  const models = ["gemini-3.6-flash", "gemini-flash-latest", "gemini-1.5-flash-latest"];

  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: promptText }] }] })
      });
      if (response.ok) {
        const data = await response.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text && text.length > 20) {
          return text.replace(/```html/g, "").replace(/```/g, "");
        }
      }
    } catch (err) {
      console.warn(`Gemini model ${model} failed:`, err.message);
    }
  }
  return null;
}

async function callOpenRouterFallback(promptText) {
  if (!process.env.OPENROUTER_API_KEY) return null;
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.OPENROUTER_API_KEY}`
      },
      body: JSON.stringify({
        model: "google/gemini-2.0-flash-001",
        messages: [{ role: "user", content: promptText }]
      })
    });
    if (res.ok) {
      const data = await res.json();
      const text = data.choices?.[0]?.message?.content;
      if (text) return text.replace(/```html/g, "").replace(/```/g, "");
    }
  } catch (err) {
    console.warn("OpenRouter fallback failed:", err.message);
  }
  return null;
}

app.post("/api/gemini", async (req, res) => {
  const { prompt, which } = req.body || {};
  if (!prompt) return res.status(400).json({ error: "prompt is required" });

  const apiKey = which === "lab" ? process.env.GEMINI_LAB_API_KEY : process.env.GEMINI_TRIAGE_API_KEY;

  let html = apiKey ? await callGemini(prompt, apiKey) : null;
  if (!html) html = await callOpenRouterFallback(prompt);

  res.json({ html: html || null });
});

// ---------------------------------------------------------------------------
// OCR.space (lab report image -> text)
// ---------------------------------------------------------------------------
app.post("/api/ocr", async (req, res) => {
  const { base64Image } = req.body || {};
  if (!base64Image) return res.status(400).json({ error: "base64Image is required" });
  if (!process.env.OCR_API_KEY) return res.json({ text: "" });

  try {
    const formData = new FormData();
    formData.append("apikey", process.env.OCR_API_KEY);
    formData.append("base64Image", base64Image);
    formData.append("language", "eng");
    formData.append("isOverlayRequired", "false");
    formData.append("detectOrientation", "true");
    formData.append("scale", "true");

    const ocrRes = await fetch("https://api.ocr.space/parse/image", {
      method: "POST",
      body: formData
    });

    let text = "";
    if (ocrRes.ok) {
      const ocrJson = await ocrRes.json();
      text = ocrJson.ParsedResults?.[0]?.ParsedText || "";
    }
    res.json({ text });
  } catch (err) {
    console.warn("OCR proxy failed:", err.message);
    res.json({ text: "" });
  }
});

// ---------------------------------------------------------------------------
// Google Places (doctor search + hotel search share the same shape)
// A user-supplied key from Settings (BYOK) takes priority over the server's
// own key if they choose to set one; otherwise the server default is used.
// ---------------------------------------------------------------------------
app.post("/api/places/search", async (req, res) => {
  const { textQuery, maxResultCount, apiKey } = req.body || {};
  if (!textQuery) return res.status(400).json({ error: "textQuery is required" });

  const keyToUse = apiKey || process.env.GOOGLE_PLACES_API_KEY;
  if (!keyToUse) return res.json({ places: [] });

  try {
    const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": keyToUse,
        "X-Goog-FieldMask": "places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.regularOpeningHours,places.location"
      },
      body: JSON.stringify({ textQuery, maxResultCount: maxResultCount || 20 })
    });

    if (!response.ok) {
      return res.status(response.status).json({ places: [] });
    }
    const data = await response.json();
    res.json(data);
  } catch (err) {
    console.warn("Places proxy failed:", err.message);
    res.json({ places: [] });
  }
});

// ---------------------------------------------------------------------------
// Bring-your-own-key AI chat (Settings > AI engine). If the user hasn't
// entered their own key, we fall back to the server's default for that engine.
// ---------------------------------------------------------------------------
app.post("/api/chat", async (req, res) => {
  const { engine, apiKey, systemPrompt, userPrompt } = req.body || {};
  if (!userPrompt) return res.status(400).json({ error: "userPrompt is required" });

  try {
    if (engine === "openai") {
      const key = apiKey || process.env.OPENAI_API_KEY;
      if (!key) return res.json({ text: null });
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            { role: "system", content: systemPrompt || "" },
            { role: "user", content: userPrompt }
          ],
          temperature: 0.3
        })
      });
      const data = await r.json();
      const text = data.choices?.[0]?.message?.content;
      return res.json({ text: text ? text.replace(/```html/g, "").replace(/```/g, "") : null });
    }

    if (engine === "gemini") {
      const key = apiKey || process.env.GEMINI_TRIAGE_API_KEY;
      if (!key) return res.json({ text: null });
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${key}`;
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${systemPrompt || ""}\n\nPatient Query: ${userPrompt}` }] }]
        })
      });
      const data = await r.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      return res.json({ text: text ? text.replace(/```html/g, "").replace(/```/g, "") : null });
    }

    // Default / "openrouter"
    const key = apiKey || process.env.OPENROUTER_API_KEY;
    if (!key) return res.json({ text: null });
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
      body: JSON.stringify({
        model: "google/gemini-2.0-flash-001",
        messages: [
          { role: "system", content: systemPrompt || "" },
          { role: "user", content: userPrompt }
        ]
      })
    });
    const data = await r.json();
    const text = data.choices?.[0]?.message?.content;
    res.json({ text: text ? text.replace(/```html/g, "").replace(/```/g, "") : null });
  } catch (err) {
    console.warn("Chat proxy failed:", err.message);
    res.json({ text: null });
  }
});

app.listen(PORT, () => {
  console.log(`MediPassage backend running at http://localhost:${PORT}`);
});
