/* =============================================================
 * dependency_guard.js — 전송 전 의존도 검사 (규칙 기반)
 * 키워드 / 길이 / 코드블록 신호를 보고 부드러운 질문형 경고를 낸다.
 * 단정하지 않음 (추정이 틀릴 수 있으므로).
 * ============================================================= */

window.DependencyGuard = (() => {
  // 코드블록(``` 또는 들여쓰기 다수)나 다중 함수 정의 흔적
  function looksLikeCode(text) {
    if (text.includes("```")) return true;
    const defCount = (text.match(/\b(def |function |class |public |private )/g) || []).length;
    if (defCount >= 2) return true;
    const lines = text.split("\n");
    const indented = lines.filter((l) => /^\s{2,}\S/.test(l)).length;
    return indented >= 4;
  }

  function hasKeyword(text) {
    const cfg = window.CONFIG;
    if (!cfg || !cfg.DEP_KEYWORDS) return false;
    const lower = text.toLowerCase();
    return cfg.DEP_KEYWORDS.some((kw) => lower.includes(kw.toLowerCase()));
  }

  // 결과: { flagged: bool, message: string }
  function check(text) {
    const cfg = window.CONFIG;
    if (!cfg) {
      console.warn("[EduDRIVE] CONFIG 미로드 — 의존도 검사 건너뜀");
      return { flagged: false, message: "" };
    }
    const trimmed = (text || "").trim();
    if (!trimmed) return { flagged: false, message: "" };

    const longAndCode =
      trimmed.length >= cfg.DEP_LONG_INPUT_CHARS && looksLikeCode(trimmed);
    const kw = hasKeyword(trimmed);

    if (longAndCode) {
      return {
        flagged: true,
        message: "핵심적인 부분을 직접 찾아서 질문해보면 어떨까요?",
      };
    }
    if (kw) {
      return {
        flagged: true,
        message: "먼저 어디까지 시도해봤는지 떠올려보면 어떨까요?",
      };
    }
    return { flagged: false, message: "" };
  }

  return { check, looksLikeCode, hasKeyword };
})();

