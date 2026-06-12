/* =============================================================
 * background.js — OpenAI 호출 (API 키는 여기서만)
 * content script로부터 extract / analyze 요청을 받아 처리.
 * ============================================================= */

importScripts("config.js");

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === "extract") {
    handleExtract(msg.payload)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((e) => sendResponse({ ok: false, error: String(e.message || e) }));
    return true;
  }
  if (msg.type === "analyze") {
    handleAnalyze(msg.payload)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((e) => sendResponse({ ok: false, error: String(e.message || e) }));
    return true;
  }
  if (msg.type === "report") {
    handleReport(msg.payload)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((e) => sendResponse({ ok: false, error: String(e.message || e) }));
    return true;
  }
});

function ensureKey() {
  const k = self.CONFIG.OPENAI_API_KEY;
  if (!k || k.startsWith("sk-여기에")) {
    throw new Error("API 키가 설정되지 않았습니다. config.js를 확인하세요.");
  }
  return k;
}

async function chat(model, messages) {
  console.log("[EduDRIVE BG] OpenAI 호출:", model);
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ensureKey()}`,
    },
    body: JSON.stringify({ model, messages, temperature: 0.3 }),
  });
  if (!res.ok) {
    const body = await res.text();
    console.error("[EduDRIVE BG] OpenAI 오류", res.status, body.slice(0, 200));
    throw new Error(`OpenAI ${res.status}: ${body.slice(0, 300)}`);
  }
  const data = await res.json();
  console.log("[EduDRIVE BG] OpenAI 응답 수신");
  return data.choices?.[0]?.message?.content || "";
}

// JSON 추출: 코드블록 표시나 잡텍스트가 섞여 와도 첫 { ... } 블록을 파싱
function parseJson(text) {
  let t = text.trim();
  t = t.replace(/^```(json)?/i, "").replace(/```$/, "").trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("JSON을 찾을 수 없습니다: " + t.slice(0, 120));
  return JSON.parse(t.slice(start, end + 1));
}

async function handleExtract({ systemPrompt }) {
  const out = await chat(self.CONFIG.EXTRACT_MODEL, [
    { role: "system", content: "당신은 정확한 JSON만 출력하는 도구입니다." },
    { role: "user", content: systemPrompt },
  ]);
  return parseJson(out);
}

async function handleAnalyze({ systemPrompt, userPrompt }) {
  const out = await chat(self.CONFIG.ANALYZE_MODEL, [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ]);
  return parseJson(out);
}

async function handleReport({ systemPrompt }) {
  const out = await chat(self.CONFIG.ANALYZE_MODEL, [
    { role: "system", content: "당신은 정확한 JSON만 출력하는 도구입니다." },
    { role: "user", content: systemPrompt },
  ]);
  return parseJson(out);
}
