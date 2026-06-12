/* =============================================================
 * state.js — 세션 상태 단일 소스
 * KC/DAG/점수(시계열)/로그를 보관하고 갱신한다.
 * 점수는 1~7 척도, 게이지 표시용 %는 별도 변환.
 * ============================================================= */

window.State = (() => {
  let s = blank();

  function blank() {
    return {
      activated: false,
      phase: 0, // 0=시작전/추출, 1=진행, 2=종료
      difficulty: null,
      assignmentText: "", // 과제 본문 (자동 첫 전송용)
      kcs: [], // {id, content, criterion, is_prerequisite, level: "Y"|"SOME"|"N"}
      dag: [], // {id, description, kc_ids, dependencies, status: "todo"|"progress"|"done"}
      checklistIntro: "",
      // 점수: 1~7 시계열 누적(가중 이동평균). null이면 아직 없음.
      driAvg: null,
      veAvg: null,
      firstTurnSent: false, // 첫 튜터 주입을 보냈는지
      feedback: "", // 패널 하단에 표시할 최신 피드백
      interactions: [], // 질문별 기록: {ts, question, summary, dri, ve, driReason, veReason}
      log: [], // {ts, type, text, payload}
    };
  }

  function get() {
    return s;
  }

  function set(next) {
    s = next;
  }

  function reset() {
    s = blank();
  }

  // ---- KC ----
  function setKcs(kcs) {
    // 쉽고 근본이 되는(선이수) 개념이 먼저 오도록 정렬.
    // 같은 그룹 내에서는 추출된 원래 순서를 유지(안정 정렬).
    const ordered = kcs
      .map((k, i) => ({ k, i }))
      .sort((a, b) => {
        const pa = a.k.is_prerequisite ? 0 : 1;
        const pb = b.k.is_prerequisite ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return a.i - b.i;
      })
      .map((x) => x.k);
    s.kcs = ordered.map((k) => ({ ...k, level: "N" }));
  }
  function setKcLevel(id, level) {
    const kc = s.kcs.find((k) => k.id === id);
    if (kc) kc.level = level;
  }
  function applyKcUpdates(updates) {
    (updates || []).forEach((u) => setKcLevel(u.id, u.new_level));
  }

  // ---- DAG ----
  function setDag(dag) {
    s.dag = dag.map((d) => ({ ...d, status: "todo" }));
  }
  function applyDagUpdates(updates) {
    (updates || []).forEach((u) => {
      const node = s.dag.find((d) => d.id === u.id);
      if (node) node.status = u.new_status;
    });
    autoCompleteDagByKc();
    enforceSequentialOrder();
  }
  // 해결 과정은 위→아래 순서. 앞 단계가 done이 아니면 뒤 단계는 done이 될 수 없다.
  // 또한 중간을 건너뛰고 뒤 단계가 진행/완료로 표시되면, 건너뛴 단계가 있는지 감지한다.
  // 반환: 건너뛴(놓쳤을 수 있는) 단계가 있으면 true
  function enforceSequentialOrder() {
    let prevDone = true;
    let skipped = false;
    for (const node of s.dag) {
      // 앞이 안 끝났는데 done이면 progress로 강등
      if (node.status === "done" && !prevDone) {
        node.status = "progress";
      }
      // 앞 단계가 아직 todo인데 이 단계가 진행/완료 → 건너뛴 것으로 간주
      if ((node.status === "progress" || node.status === "done") && !prevDone) {
        skipped = true;
      }
      prevDone = node.status === "done";
    }
    s.dagSkipDetected = skipped;
    return skipped;
  }
  // 규칙 보강: 한 단계의 연결 KC가 전부 Y이면 done 처리
  function autoCompleteDagByKc() {
    s.dag.forEach((node) => {
      if (node.status === "done") return;
      if (!node.kc_ids || node.kc_ids.length === 0) return;
      const allKnown = node.kc_ids.every((kid) => {
        const kc = s.kcs.find((k) => k.id === kid);
        return kc && kc.level === "Y";
      });
      if (allKnown) node.status = "done";
    });
  }

  // ---- 점수 (1~7 가중 이동평균) ----
  function updateScores(driScore, veScore) {
    const a = window.CONFIG.SCORE_ALPHA;
    s.driAvg = s.driAvg == null ? driScore : s.driAvg * (1 - a) + driScore * a;
    s.veAvg = s.veAvg == null ? veScore : s.veAvg * (1 - a) + veScore * a;
  }
  // 1~7 → 0~100%
  function toPercent(score) {
    if (score == null) return 0;
    const { SCALE_MIN, SCALE_MAX } = window.CONFIG;
    return Math.round(((score - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * 100);
  }

  // 점수(0~6) → 색 구분: "low"|"mid"|"high"
  function scoreColor(score) {
    if (score == null) return "none";
    const c = window.CONFIG;
    if (score <= c.SCORE_COLOR_LOW_MAX) return "low";
    if (score <= c.SCORE_COLOR_MID_MAX) return "mid";
    return "high";
  }

  // 질문별 상호작용 기록
  function addInteraction(rec) {
    s.interactions.push({
      ts: new Date().toISOString(),
      question: rec.question || "",
      summary: rec.summary || "",
      dri: rec.dri,
      ve: rec.ve,
      driReason: rec.driReason || "",
      veReason: rec.veReason || "",
      // 이 시점의 누적 평균(최근 가중)을 %로 스냅샷 — 리포트 그래프용
      driPct: toPercent(s.driAvg),
      vePct: toPercent(s.veAvg),
      // 이 질문에서 진행된 해결 과정 단계 설명들 (리포트 hover용)
      dagSteps: rec.dagSteps || [],
    });
  }

  // ---- 로그 ----
  function addLog(type, text, payload) {
    s.log.unshift({
      ts: new Date().toISOString(),
      type,
      text,
      payload: payload || null,
    });
  }

  return {
    blank,
    get,
    set,
    reset,
    setKcs,
    setKcLevel,
    applyKcUpdates,
    setDag,
    applyDagUpdates,
    autoCompleteDagByKc,
    updateScores,
    toPercent,
    scoreColor,
    addInteraction,
    addLog,
  };
})();

