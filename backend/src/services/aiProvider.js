const { validateEnv } = require("../config/env");

function providerSettings() {
  const env = validateEnv();
  const apiKey =
    env.AI_API_KEY ||
    (env.AI_PROVIDER === "gemini"
      ? env.GEMINI_API_KEY
      : env.AI_PROVIDER === "groq"
        ? env.GROQ_API_KEY
        : "");
  return { env, apiKey };
}

function getProviderAvailability() {
  const { env, apiKey } = providerSettings();
  return {
    configured: Boolean(env.AI_PROVIDER && apiKey && env.AI_MODEL),
    provider: env.AI_PROVIDER || null,
    model: env.AI_MODEL || null,
  };
}

function extractText(payload, provider) {
  const text =
    provider === "gemini"
      ? payload.candidates?.[0]?.content?.parts
          ?.map((part) => part.text || "")
          .join("")
      : payload.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("AI provider returned an empty response");
  }
  return text.trim();
}

async function generateText({ system, prompt }) {
  const { env, apiKey } = providerSettings();
  if (!env.AI_PROVIDER || !apiKey || !env.AI_MODEL) {
    throw new Error("AI provider is not configured");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.AI_TIMEOUT_MS);
  timeout.unref?.();

  try {
    const response =
      env.AI_PROVIDER === "gemini"
        ? await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.AI_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: system }] },
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                generationConfig: { temperature: 0.2, maxOutputTokens: 180 },
              }),
              signal: controller.signal,
            },
          )
        : await fetch(
            env.AI_PROVIDER === "openrouter"
              ? "https://openrouter.ai/api/v1/chat/completions"
              : "https://api.groq.com/openai/v1/chat/completions",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                model: env.AI_MODEL,
                temperature: 0.2,
                max_tokens: 180,
                messages: [
                  { role: "system", content: system },
                  { role: "user", content: prompt },
                ],
              }),
              signal: controller.signal,
            },
          );

    if (!response.ok) {
      throw new Error(`AI provider request failed with status ${response.status}`);
    }
    return extractText(await response.json(), env.AI_PROVIDER);
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { generateText, getProviderAvailability };
