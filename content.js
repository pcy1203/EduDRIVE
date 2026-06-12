/* =============================================================
 * content.js — EduDRIVE 진입점 / 오케스트레이터
 * 모듈들을 연결하고 전체 워크플로우를 제어한다.
 * ============================================================= */

(() => {
  "use strict";

  let pendingFile = null;
  let isRewriting = false; // 우리가 유발한 전송인지 가드
  let analyzing = false;

  // ---------- 부트 ----------
  async function boot() {
    console.log("[EduDRIVE] content script 시작. CONFIG 로드됨?", !!window.CONFIG);
    if (!window.CONFIG) {
      console.error("[EduDRIVE] CONFIG가 로드되지 않았습니다. manifest의 js 순서를 확인하세요.");
    }
    window.Panel.setHandlers({
      onActivate: activate,
      onFileSelected: (f) => (pendingFile = f),
      onAnalyzeFile: analyzeFile,
      onFinishAssess: finishAssessment,
      onDownload: downloadSession,
      onReport: runLearningReport,
    });

    // 기존 세션 복원
    const saved = await window.Store.load();
    if (saved && saved.activated) {
      window.State.set(saved);
      if (window.State.get().phase >= 1) {
        window.Panel.renderMain();
        installInterceptors();
      } else {
        window.Panel.renderUpload();
      }
    } else {
      window.Panel.renderActivatePopup();
    }

    watchUrlChanges();
  }

  function activate() {
    const s = window.State.get();
    s.activated = true;
    s.phase = 0;
    persist();
    window.Panel.renderUpload();
  }

  // ---------- 국면 0: 추출 ----------
  async function analyzeFile() {
    if (!pendingFile) return;
    window.Panel.setUploadLoading(true);
    try {
      const content = await readFile(pendingFile);
      const data = await window.AnalysisEngine.extract(content);
      const s = window.State.get();
      s.assignmentText = content; // 자동 첫 전송에 사용
      s.difficulty = data.difficulty || null;
      window.State.setKcs(data.kcs || []);
      window.State.setDag(data.dag || []);
      s.checklistIntro = data.checklist_intro || "";
      window.State.addLog("system", `과제 분석 완료 (난이도: ${s.difficulty}, 개념 ${s.kcs.length}개)`);
      persist();
      window.Panel.renderSelfAssessment();
    } catch (e) {
      window.Panel.setUploadLoading(false);
      alert("분석 실패: " + e.message);
    }
  }

  function finishAssessment() {
    const s = window.State.get();
    s.phase = 1;
    // 주의: 여기서 autoCompleteDagByKc()를 호출하지 않는다.
    // 자기평가에서 '이해함'으로 둔 KC 때문에 DAG 단계가 시작부터 완료되는 것을 막기 위함.
    // DAG는 실제 상호작용(분석) 결과로만 진행된다. 최초에는 '과제 시작'만 완료 상태.
    window.State.addLog("system", "사전 자기평가 완료");
    persist();
    window.Panel.renderMain();
    installInterceptors();
    // 과제 분석이 끝났으니, ChatGPT에게 과제 맥락 + 학습 원칙을 자동 전송
    autoSendFirstContext();
  }

  // 첫 자동 메시지: ChatGPT는 아직 과제를 모르므로 과제 내용 + 튜터 원칙을 주입.
  // 화면에는 "과제 컨텍스트 전송됨"으로 표시.
  async function autoSendFirstContext() {
    const s = window.State.get();
    if (s.firstTurnSent) return;

    const injected = await window.Prompts.render("tutor_first", {
      kcSummary: kcSummaryText(),
      dagSummary: dagSummaryText(),
      assignment: s.assignmentText || "(과제 본문 없음)",
    });

    s.firstTurnSent = true;
    window.State.addLog("send", "과제 컨텍스트 자동 전송");
    persist();

    // 입력창이 준비될 때까지 잠깐 기다렸다가 자동 전송
    waitForEditor(() => {
      isRewriting = true;
      window.DomAdapter.sendText(injected, () => {
        isRewriting = false;
        // 학생 원문은 없으므로 라벨만 표시
        window.DomAdapter.annotateLastUserMessage("📋 과제 컨텍스트 전송됨", "");
        window.Panel.updateFeedback("과제가 준비되었어요. 먼저 직접 풀어보고, 막히는 부분을 질문해보세요.", "tip");
        // 자동 컨텍스트 턴은 분석 호출/입력창 비활성화 없이 그대로 둔다.
      });
    });
  }

  function waitForEditor(cb, tries = 0) {
    if (window.DomAdapter.getEditor()) return cb();
    if (tries > 40) return; // ~6초 후 포기
    setTimeout(() => waitForEditor(cb, tries + 1), 150);
  }

  // ---------- 국면 1: 전송 가로채기 ----------
  function installInterceptors() {
    // 입력 중 실시간 의존도 검사 (입력창 테두리/경고)
    document.addEventListener("input", onEditorInput, true);

    // Enter 전송
    document.addEventListener("keydown", (e) => {
      if (isRewriting) return;
      const ed = window.DomAdapter.getEditor();
      if (!ed || !ed.contains(e.target)) return;
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      interceptSend(() => reEnter(ed));
    }, true);

    // 전송 버튼 클릭
    document.addEventListener("click", (e) => {
      if (isRewriting) return;
      const btn = e.target.closest("button");
      if (!btn) return;
      const sendBtn = window.DomAdapter.pick(window.DomAdapter.SELECTORS.sendButton);
      if (!sendBtn || btn !== sendBtn) return;
      e.preventDefault();
      e.stopPropagation();
      interceptSend(() => sendBtn.click());
    }, true);
  }

  function onEditorInput(e) {
    if (isRewriting) return; // 우리가 써넣은 텍스트는 검사하지 않음
    const ed = window.DomAdapter.getEditor();
    if (!ed || !ed.contains(e.target)) return;
    const text = window.DomAdapter.getEditorText();
    const res = window.DependencyGuard.check(text);
    window.DomAdapter.setEditorWarningBorder(res.flagged);
    if (res.flagged) window.Panel.updateFeedback(res.message, "warn");
  }

  function reEnter(ed) {
    const ev = new KeyboardEvent("keydown", {
      key: "Enter", code: "Enter", bubbles: true, cancelable: true,
    });
    ed.dispatchEvent(ev);
  }

  async function interceptSend(triggerSend) {
    const ed = window.DomAdapter.getEditor();
    if (!ed) return;
    const userInput = window.DomAdapter.getEditorText().trim();
    if (!userInput) return;

    const s = window.State.get();

    // 첫 컨텍스트는 자동 전송으로 이미 보냈으므로, 학생 질문은 항상 followup.
    const injected = await window.Prompts.render("tutor_followup", {
      kcStatusShort: kcShortText(),
      dagStatusShort: dagStatusText(),
      userInput,
    });
    const label = "🎓 튜터 모드 적용됨";

    isRewriting = true;
    window.DomAdapter.replaceEditorText(injected);
    window.DomAdapter.setEditorWarningBorder(false);
    window.State.addLog("send", `질문 전송: ${userInput.slice(0, 40)}…`);
    persist();

    setTimeout(() => {
      triggerSend();
      isRewriting = false;
      // 학생이 쓴 원문은 그대로 보여주고, 작은 라벨만 덧붙임
      window.DomAdapter.annotateLastUserMessage(label, userInput);
      window.DomAdapter.setEditorEnabled(false);
      window.DomAdapter.showAnalyzingIndicator("질문과 답변을 분석 중 …");
      waitAndAnalyze(userInput);
    }, 0);
  }

  // ---------- 응답 완료 → 분석 ----------
  function waitAndAnalyze(userInput, opts) {
    opts = opts || {};
    window.State.addLog("system", "응답 대기 시작");
    persist();
    window.Panel.refresh();

    let done = false;

    // 안전장치: 일정 시간 내 완료 감지가 안 되면 입력창을 다시 켠다.
    const safety = setTimeout(() => {
      if (!done) {
        window.State.addLog("error", "응답 완료 감지 시간 초과 — 입력창을 다시 활성화합니다.");
        window.DomAdapter.setEditorEnabled(true);
        window.DomAdapter.hideAnalyzingIndicator();
        persist();
        window.Panel.refresh();
      }
    }, 90000); // 90초

    window.DomAdapter.watchForCompletion(
      async (assistantText) => {
        done = true;
        clearTimeout(safety);
        window.State.addLog("done", `튜터 응답 도착 (${assistantText.length}자)`);
        persist();
        window.Panel.refresh();
        if (analyzing) return;
        analyzing = true;
        try {
          window.State.addLog("system", "분석 API 호출 중…");
          persist();
          const data = await window.AnalysisEngine.analyze({
            kcList: kcListText(),
            currentKcLevels: kcShortText(),
            dagStatus: dagStatusText(),
            recentContext: recentContextText(),
            userInput,
            assistantResponse: assistantText,
          });
          applyAnalysis(data, opts, userInput);
        } catch (e) {
          window.State.addLog("error", "분석 실패: " + e.message);
          window.Panel.updateFeedback("분석을 가져오지 못했습니다. 콘솔(F12)을 확인해주세요.", "warn");
        } finally {
          analyzing = false;
          window.DomAdapter.setEditorEnabled(true);
          window.DomAdapter.hideAnalyzingIndicator();
          persist();
          window.Panel.refresh();
          // 분석 후 피드백을 글로우와 함께 강조
          const fb = window.State.get().feedback;
          if (fb) window.Panel.updateFeedback(fb, "tip");
        }
      },
      (st) => {
        console.debug("[EduDRIVE] tick", st);
      }
    );
  }

  function applyAnalysis(data, opts, userInput) {
    opts = opts || {};
    // 자동 컨텍스트 초기화 턴은 점수에 반영하지 않음
    if (!opts.skipScores) {
      const dri = clampScore(data?.dri?.score);
      const ve = clampScore(data?.ve?.score);
      window.State.updateScores(dri, ve);
      const qsum = data.question_summary || data.summary || "";
      // 이번 질문에서 진행/완료된 해결 과정 단계 설명 모으기
      const dag = window.State.get().dag;
      const dagSteps = (data.dag_updates || [])
        .filter((u) => u.new_status === "progress" || u.new_status === "done")
        .map((u) => {
          const node = dag.find((d) => d.id === u.id);
          const label = u.new_status === "done" ? "완료" : "진행";
          return node ? `${node.description} (${label})` : null;
        })
        .filter(Boolean);
      // 질문별 기록 (학생은 요약만, 교사는 reason·점수까지)
      window.State.addInteraction({
        question: userInput,
        summary: qsum,
        dri, ve,
        driReason: data?.dri?.reason || "",
        veReason: data?.ve?.reason || "",
        dagSteps,
      });
      window.State.addLog(
        "analysis",
        `질문: ${qsum} · 능동적 학습 ${dri}/6, 개념 이해 ${ve}/6`,
        data
      );
    }
    window.State.applyKcUpdates(data.kc_updates);
    window.State.applyDagUpdates(data.dag_updates);
    const s = window.State.get();
    if (data.feedback) s.feedback = data.feedback;
  }

  function clampScore(v) {
    const n = Number(v);
    if (isNaN(n)) return window.CONFIG.SCALE_MIN;
    return Math.max(window.CONFIG.SCALE_MIN, Math.min(window.CONFIG.SCALE_MAX, n));
  }

  // ---------- 종료: 다운로드 ----------
  // ---------- 학습 리포트 ----------
  function runLearningReport() {
    const ed = window.DomAdapter.getEditor();
    if (!ed) {
      alert("입력창을 찾지 못했습니다. 페이지를 새로고침해주세요.");
      return;
    }
    window.Panel.showReportLoading();
    const reqText =
      "지금까지 내가 이 과제를 학습하며 너와 나눈 대화를 바탕으로, 내가 이해하게 된 핵심 내용들을 정리해서 알려줘.";

    isRewriting = true;
    window.DomAdapter.replaceEditorText(reqText);
    setTimeout(() => {
      const sendBtn = window.DomAdapter.pick(window.DomAdapter.SELECTORS.sendButton);
      if (sendBtn) sendBtn.click();
      else reEnter(ed);
      isRewriting = false;
      window.DomAdapter.annotateLastUserMessage("📑 학습 리포트 확인 요청됨", "");
      window.State.addLog("system", "학습 리포트 요청 전송");
      persist();

      // 응답 완료를 기다린 뒤 리포트 API 호출
      window.DomAdapter.watchForCompletion(async (assistantText) => {
        try {
          window.State.addLog("system", "학습 리포트 API 호출 중…");
          persist();
          const reportData = await window.AnalysisEngine.report({
            assignmentTitle: assignmentTitleText(assistantText),
            kcFinal: kcShortText(),
            dagFinal: dagStatusText(),
            interactionHistory: interactionHistoryText(),
          });
          window.Panel.renderReport(reportData);
          window.State.addLog("done", "학습 리포트 생성 완료");
        } catch (e) {
          window.State.addLog("error", "리포트 실패: " + e.message);
          window.Panel.renderReport({
            key_concepts: [],
            overall_comment: "리포트 생성 중 오류가 발생했습니다: " + e.message,
          });
        } finally {
          persist();
        }
      });
    }, 0);
  }

  function assignmentTitleText(assistantText) {
    const s = window.State.get();
    return (s.assignmentText || "").split("\n")[0].replace(/^#+\s*/, "") || "프로그래밍 과제";
  }

  function interactionHistoryText() {
    const items = window.State.get().interactions;
    if (!items.length) return "(질문 기록 없음)";
    return items
      .map((it, i) => `${i + 1}. ${it.summary || it.question} / 주도성 ${levelLabel(it.dri)} / 개념활용 ${levelLabel(it.ve)}`)
      .join("\n");
  }
  // 0~6 점수를 Low/Medium/High로 (리포트에 점수 노출 안 함)
  function levelLabel(score) {
    const c = window.State.scoreColor(score);
    return c === "low" ? "Low" : c === "mid" ? "Medium" : c === "high" ? "High" : "-";
  }

  // ---------- 종료: 다운로드 ----------
  function downloadSession() {
    const s = window.State.get();
    const blob = new Blob([JSON.stringify(s, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `edudrive_${window.Store.activeKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ---------- 텍스트 헬퍼 ----------
  function kcSummaryText() {
    return window.State.get().kcs
      .map((k) => `- [${iconOf(k.level)}] ${k.content} (${k.criterion})`)
      .join("\n");
  }
  function kcListText() {
    return window.State.get().kcs.map((k) => `- ${k.id}: ${k.content}`).join("\n");
  }
  function kcShortText() {
    return window.State.get().kcs
      .map((k) => `- ${k.content}: ${iconOf(k.level)}`)
      .join("\n");
  }
  function dagSummaryText() {
    return window.State.get().dag
      .map((d) => `- ${d.id}: ${d.description} [필요 개념: ${(d.kc_ids || []).join(", ")}]`)
      .join("\n");
  }
  function dagStatusText() {
    const label = { todo: "대기", progress: "진행", done: "완료" };
    return window.State.get().dag
      .map((d) => `- ${d.id}: ${d.description} → ${label[d.status] || d.status}`)
      .join("\n");
  }
  // 최근 상호작용 맥락 (최대 5개, 최근 순)
  function recentContextText() {
    const items = window.State.get().interactions.slice(-5).reverse();
    if (!items.length) return "(없음)";
    return items
      .map((it, i) => `${i + 1}. ${it.summary || it.question} (능동 ${it.dri}/6, 개념 ${it.ve}/6)`)
      .join("\n");
  }
  function iconOf(level) {
    return level === "Y" ? "O" : level === "SOME" ? "△" : "X";
  }

  // ---------- 기타 ----------
  function readFile(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || "").slice(0, 12000));
      r.onerror = () => reject(new Error("파일 읽기 실패"));
      r.readAsText(file);
    });
  }

  async function persist() {
    const realKey = window.Store.currentConversationKey();
    if (realKey) await window.Store.migrateTempToKey(realKey);
    await window.Store.save(window.State.get());
  }

  // URL 변화 처리:
  //  - 새 채팅이 /c/{key}로 바뀐 경우(첫 전송): 임시 데이터를 그 key로 이전
  //  - 다른 대화로 이동한 경우: 그 대화의 저장 데이터를 다시 로드
  let lastConvKey = window.Store.currentConversationKey();

  function watchUrlChanges() {
    let last = location.href;
    setInterval(async () => {
      if (location.href === last) return;
      last = location.href;
      const newKey = window.Store.currentConversationKey();

      // 같은 대화면 무시
      if (newKey === lastConvKey) return;

      // 임시 세션이 실제 key를 얻은 경우(첫 전송): 이전 처리
      const hadTemp = sessionStorage.getItem("edudrive_temp_id");
      if (lastConvKey === null && newKey && hadTemp) {
        await window.Store.migrateTempToKey(newKey);
        lastConvKey = newKey;
        return;
      }

      // 그 외(다른 대화로 이동): 해당 대화의 데이터를 다시 로드
      lastConvKey = newKey;
      await reloadForCurrentConversation();
    }, 1000);
  }

  // 현재 대화 key에 맞는 상태를 불러와 패널을 다시 그린다.
  async function reloadForCurrentConversation() {
    sessionStorage.removeItem("edudrive_temp_id"); // 새 대화 맥락이므로 임시ID 초기화
    const saved = await window.Store.load();
    if (saved && saved.activated) {
      window.State.set(saved);
      if (window.State.get().phase >= 1) {
        window.Panel.renderMain();
      } else {
        window.Panel.renderUpload();
      }
    } else {
      // 이 대화에는 저장된 EduDRIVE 세션이 없음 → 활성화 팝업부터
      window.State.reset();
      window.Panel.renderActivatePopup();
      document.body.classList.remove("edudrive-active", "edudrive-dim-chat");
    }
  }

  // ---------- 시작 ----------
  if (document.body) boot();
  else window.addEventListener("DOMContentLoaded", boot);
})();
