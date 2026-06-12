/* =============================================================
 * analysis_engine.js — OpenAI 호출 래퍼 (background 경유)
 * 추출(extract)과 분석(analyze)을 background로 보내고 결과를 받는다.
 * ============================================================= */

window.AnalysisEngine = (() => {
  function call(type, payload) {
    console.log(`[EduDRIVE] background로 '${type}' 요청 전송`);
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type, payload }, (resp) => {
        if (chrome.runtime.lastError) {
          console.error(`[EduDRIVE] '${type}' 메시지 오류:`, chrome.runtime.lastError.message);
          return reject(new Error(chrome.runtime.lastError.message));
        }
        if (!resp) {
          console.error(`[EduDRIVE] '${type}' 응답 없음`);
          return reject(new Error("응답 없음"));
        }
        if (!resp.ok) {
          console.error(`[EduDRIVE] '${type}' 실패:`, resp.error);
          return reject(new Error(resp.error || "알 수 없는 오류"));
        }
        console.log(`[EduDRIVE] '${type}' 성공`);
        resolve(resp.data);
      });
    });
  }

  // 국면 0: 과제 명세 → KC/DAG
  async function extract(fileContent) {
    const sys = await window.Prompts.render("extract", { fileContent });
    return call("extract", { systemPrompt: sys });
  }

  // 국면 1: 상호작용 분석
  async function analyze({ kcList, currentKcLevels, dagStatus, recentContext, userInput, assistantResponse }) {
    const sys = await window.Prompts.render("analyze", {});
    const user =
      `## 과제 개념 목록\n${kcList}\n\n` +
      `## 현재 학생 개념 수준\n${currentKcLevels}\n\n` +
      `## 현재 해결 과정 상태\n${dagStatus}\n\n` +
      `## 직전까지의 대화 맥락 (최근 순)\n${recentContext || "(없음)"}\n\n` +
      `## 직전 학생 질문\n${userInput}\n\n` +
      `## AI 튜터 응답\n${assistantResponse}`;
    return call("analyze", { systemPrompt: sys, userPrompt: user });
  }

  // 종료: 학습 리포트
  async function report({ assignmentTitle, kcFinal, dagFinal, interactionHistory }) {
    const sys = await window.Prompts.render("report", {
      assignmentTitle, kcFinal, dagFinal, interactionHistory,
    });
    return call("report", { systemPrompt: sys });
  }

  return { extract, analyze, report };
})();

