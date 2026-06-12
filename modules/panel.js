/* =============================================================
 * panel.js — EduDRIVE 패널 UI
 * 단계별 화면(활성화 팝업 → 업로드 → 자기평가 → 진행 패널) 렌더링.
 * 학생/교사 모드 토글, 게이지, 개념/해결과정, 하단 피드백, 로그 탭.
 * 모든 표시 용어는 한글.
 * ============================================================= */

window.Panel = (() => {
  let root = null;
  let mode = "student"; // student | teacher
  let teacherTab = "concept"; // concept | progress | log
  let handlers = {}; // 외부(content.js)에서 주입하는 콜백

  function setHandlers(h) {
    handlers = h;
  }

  function ensureRoot() {
    if (root) return root;
    root = document.createElement("div");
    root.id = "edudrive-panel";
    document.body.appendChild(root);
    return root;
  }

  // ---- 0. 최초 활성화 팝업 (우상단) ----
  function renderActivatePopup() {
    ensureRoot();
    root.className = "edudrive-popup-mode";
    root.innerHTML = `
      <div class="ed-popup">
        <button class="ed-popup-x" data-act="dismiss">×</button>
        <div class="ed-popup-title">🧑‍🏫 EduDRIVE</div>
        <div class="ed-popup-body">학습 모드를 활성화하시겠습니까?</div>
        <button class="ed-btn ed-btn-primary" data-act="activate">활성화</button>
      </div>
    `;
    bind();
  }

  // ---- 0b. 업로드 화면 + 채팅 영역 딤 ----
  function renderUpload() {
    ensureRoot();
    root.className = "edudrive-full-mode";
    document.body.classList.add("edudrive-dim-chat");
    document.body.classList.add("edudrive-active");
    root.innerHTML = `
      ${header()}
      <div class="ed-section">
        <div class="ed-step-title">과제 명세서 업로드</div>
        <div class="ed-step-desc">과제 파일을 올리면 개념과 해결 과정을 분석합니다.</div>
        <label class="ed-upload">
          <input type="file" id="ed-file" accept=".txt,.md,.pdf,.py,.java,.cpp,.c,.js" hidden />
          <span>파일 선택</span>
        </label>
        <div class="ed-file-name" id="ed-file-name"></div>
        <button class="ed-btn ed-btn-primary" data-act="analyze-file" disabled id="ed-analyze-btn">분석 시작</button>
        <div class="ed-loading" id="ed-upload-loading" hidden>분석 중…</div>
      </div>
    `;
    bind();
  }

  // ---- 0c. 자기평가 체크리스트 ----
  function renderSelfAssessment() {
    ensureRoot();
    const s = window.State.get();
    const rows = s.kcs
      .map(
        (kc) => `
      <div class="ed-assess-row" data-kc="${kc.id}">
        <div class="ed-assess-text">${escapeHtml(kc.content)}</div>
        <div class="ed-assess-opts">
          <button class="ed-lvl" data-kc="${kc.id}" data-lvl="Y">O</button>
          <button class="ed-lvl" data-kc="${kc.id}" data-lvl="SOME">△</button>
          <button class="ed-lvl" data-kc="${kc.id}" data-lvl="N">–</button>
        </div>
      </div>`
      )
      .join("");
    root.className = "edudrive-full-mode";
    root.innerHTML = `
      ${header()}
      <div class="ed-section">
        <div class="ed-step-title">사전 개념 이해도 점검</div>
        <div class="ed-step-desc">${escapeHtml(s.checklistIntro || "각 개념에 대한 현재 이해 수준을 평가해주세요.")}</div>
        <div class="ed-assess-list">${rows}</div>
        <button class="ed-btn ed-btn-primary" data-act="finish-assess">평가 완료</button>
      </div>
    `;
    bind();
  }

  // ---- 1/2. 진행 패널 (메인) ----
  function renderMain() {
    ensureRoot();
    document.body.classList.remove("edudrive-dim-chat");
    document.body.classList.add("edudrive-active");
    const s = window.State.get();
    const vePct = window.State.toPercent(s.veAvg);
    const driPct = window.State.toPercent(s.driAvg);
    const veHas = s.veAvg != null;
    const driHas = s.driAvg != null;

    root.className = "edudrive-full-mode";
    const hasInteraction = (s.interactions || []).length >= 1;
    root.innerHTML = `
      ${header()}
      <div class="ed-report-row">
        <button class="ed-btn ed-btn-primary" data-act="report" ${hasInteraction ? "" : "disabled"}>📄 학습 종료 및 리포트 확인하기</button>
      </div>
      <div class="ed-gauges">
        ${gauge("능동적 학습", driPct, "dri", driHas)}
        ${gauge("개념 이해", vePct, "ve", veHas)}
      </div>
      ${mode === "teacher" ? teacherTabs() : ""}
      <div class="ed-body">
        ${mode === "teacher" ? teacherBody(s) : studentBody(s)}
      </div>
      <div class="ed-feedback-dock ${s.feedback ? "" : "is-default"}" id="ed-feedback">
        <span class="ed-feedback-icon" id="ed-feedback-icon">💡</span>
        <span class="ed-feedback-text" id="ed-feedback-text">${s.feedback ? escapeHtml(s.feedback) : "질문을 입력하면 학습 피드백이 여기에 표시됩니다."}</span>
      </div>
    `;
    bind();
  }

  function studentBody(s) {
    return `
      <div class="ed-block">
        <div class="ed-block-title">📚 개념 목록</div>
        <div class="ed-block-hint">각 개념이 무엇이었는지 스스로 떠올리면서 질문해보세요.</div>
        ${kcListHtml(s, false)}
      </div>
      <div class="ed-block">
        <div class="ed-block-title">✍️ 해결 과정</div>
        ${dagListHtml(s, false)}
      </div>
    `;
  }

  function teacherBody(s) {
    if (teacherTab === "concept")
      return `<div class="ed-block">${kcListHtml(s, true)}</div>`;
    if (teacherTab === "progress")
      return `<div class="ed-block">${dagListHtml(s, true)}</div>`;
    return logHtml(s);
  }

  function teacherTabs() {
    const t = (id, label) =>
      `<button class="ed-tab ${teacherTab === id ? "active" : ""}" data-tab="${id}">${label}</button>`;
    return `
      <div class="ed-tabs">
        ${t("concept", "개념")}
        ${t("progress", "진행")}
        ${t("log", "로그")}
      </div>`;
  }

  // 개념 목록: 학생/교사 공통, 아이콘 O/△/–
  function kcListHtml(s, isTeacher) {
    if (!s.kcs.length) return `<div class="ed-empty">아직 개념이 없습니다.</div>`;
    return s.kcs
      .map((kc) => {
        const icon = kc.level === "Y" ? "O" : kc.level === "SOME" ? "△" : "–";
        const cls = kc.level === "Y" ? "known" : kc.level === "SOME" ? "partial" : "unknown";
        return `
        <div class="ed-kc-row">
          <span class="ed-kc-icon ${cls}">${icon}</span>
          <span class="ed-kc-text">${escapeHtml(kc.content)}</span>
        </div>`;
      })
      .join("");
  }

  // 해결 과정: 노드 + 화살표 흐름. 상태를 O/△/– 아이콘으로 (KC와 통일).
  // 과제 시작(origin) → 각 단계. 학생 모드는 미도달 단계를 ? 로만 표시.
  function dagListHtml(s, isTeacher) {
    if (!s.dag.length) return `<div class="ed-empty">아직 해결 과정이 없습니다.</div>`;

    const nodes = [];
    // origin 노드
    nodes.push(`
      <div class="ed-node origin">
        <span class="ed-kc-icon known">O</span>
        <span class="ed-node-text">과제 시작</span>
      </div>`);

    s.dag.forEach((d) => {
      let cls, icon, iconCls, text;
      if (d.status === "done") {
        cls = "done"; icon = "O"; iconCls = "known"; text = escapeHtml(d.description);
      } else if (d.status === "progress") {
        cls = "current"; icon = "△"; iconCls = "partial"; text = escapeHtml(d.description);
      } else {
        cls = "locked"; icon = "–"; iconCls = "unknown";
        text = isTeacher ? escapeHtml(d.description) : "?";
      }
      nodes.push(`<div class="ed-connector"></div>`);
      nodes.push(`
        <div class="ed-node ${cls}">
          <span class="ed-kc-icon ${iconCls}">${icon}</span>
          <span class="ed-node-text">${text}</span>
        </div>`);
    });

    return `<div class="ed-flow">${nodes.join("")}</div>`;
  }

  function logHtml(s) {
    // 교사 로그: 질문별 기록 (질문 요약 + DRI/VE + 근거)
    const interactions = s.interactions
      .map((it, i) => {
        const dc = window.State.scoreColor(it.dri);
        const vc = window.State.scoreColor(it.ve);
        return `
        <div class="ed-ilog">
          <div class="ed-ilog-q">${i + 1}. ${escapeHtml(it.summary || it.question)}</div>
          <div class="ed-ilog-scores">
            <span class="ed-ilog-score ${dc}">능동 ${it.dri}/6</span>
            <span class="ed-ilog-score ${vc}">개념 ${it.ve}/6</span>
          </div>
          ${it.driReason ? `<div class="ed-ilog-reason">· 능동: ${escapeHtml(it.driReason)}</div>` : ""}
          ${it.veReason ? `<div class="ed-ilog-reason">· 개념: ${escapeHtml(it.veReason)}</div>` : ""}
        </div>`;
      })
      .join("");
    return `
      <div class="ed-log">
        <div class="ed-log-actions">
          <button class="ed-btn ed-btn-ghost" data-act="download">학습 기록 다운로드</button>
        </div>
        <div class="ed-log-list">${interactions || '<div class="ed-empty">아직 질문 기록이 없습니다.</div>'}</div>
      </div>`;
  }

  function gauge(label, pct, kind, hasData) {
    // 경고: 데이터가 있으면(질문이 한 번이라도 분석됐으면) 값이 낮을 때 경고.
    // 질문이 아예 없는 최초 상태(hasData=false)에서만 경고 없음.
    const warn = hasData && pct < 40;
    const warnIcon = warn ? '<span class="ed-gauge-warn">⚠️</span>' : "";
    // 0%여도 데이터가 있으면 막대를 아주 미세하게 보이게 (최소 2%)
    const fillPct = hasData ? Math.max(pct, 2) : pct;
    return `
      <div class="ed-gauge ed-gauge-${kind} ${warn ? "warn" : ""}">
        <div class="ed-gauge-head">
          <span class="ed-gauge-label">${warnIcon}${label}</span>
          <span class="ed-gauge-val">${pct}%</span>
        </div>
        <div class="ed-gauge-track"><div class="ed-gauge-fill" style="width:${fillPct}%"></div></div>
      </div>`;
  }

  function header() {
    return `
      <div class="ed-header">
        <span class="ed-logo">🧑‍🏫 EduDRIVE</span>
        <div class="ed-mode-toggle">
          <button class="ed-mode ${mode === "student" ? "active" : ""}" data-mode="student">학생</button>
          <button class="ed-mode ${mode === "teacher" ? "active" : ""}" data-mode="teacher">교사</button>
        </div>
      </div>`;
  }

  // ---- 부분 갱신 (전체 재렌더 없이) ----
  // kind: "warn" | "tip" | null  → 아이콘과 강조 색 결정
  function updateFeedback(text, kind) {
    const dock = document.getElementById("ed-feedback");
    const iconEl = document.getElementById("ed-feedback-icon");
    const textEl = document.getElementById("ed-feedback-text");
    if (!dock || !textEl) return;
    textEl.textContent = text || "";
    dock.classList.remove("is-default");
    if (iconEl) iconEl.textContent = kind === "warn" ? "⚠️" : "💡";
    dock.classList.toggle("warn", kind === "warn");
    // 갱신 강조: 글로우 펄스 1회
    dock.classList.remove("flash");
    void dock.offsetWidth; // 리플로우로 애니메이션 재시작
    dock.classList.add("flash");
  }
  function refresh() {
    renderMain();
  }

  // ---- 이벤트 바인딩 ----
  function bind() {
    root.querySelectorAll("[data-act]").forEach((el) => {
      el.onclick = () => handleAction(el.dataset.act, el);
    });
    root.querySelectorAll("[data-mode]").forEach((el) => {
      el.onclick = () => {
        mode = el.dataset.mode;
        renderMain();
      };
    });
    root.querySelectorAll("[data-tab]").forEach((el) => {
      el.onclick = () => {
        teacherTab = el.dataset.tab;
        renderMain();
      };
    });
    root.querySelectorAll(".ed-lvl").forEach((el) => {
      el.onclick = () => {
        const { kc, lvl } = el.dataset;
        window.State.setKcLevel(kc, lvl);
        // 같은 행의 버튼 active 갱신
        root
          .querySelectorAll(`.ed-lvl[data-kc="${kc}"]`)
          .forEach((b) => b.classList.toggle("active", b === el));
      };
    });
    const fileInput = root.querySelector("#ed-file");
    if (fileInput) {
      fileInput.onchange = () => {
        const f = fileInput.files[0];
        if (f) {
          root.querySelector("#ed-file-name").textContent = f.name;
          root.querySelector("#ed-analyze-btn").disabled = false;
          handlers.onFileSelected && handlers.onFileSelected(f);
        }
      };
    }
  }

  function handleAction(act, el) {
    switch (act) {
      case "dismiss":
        root.remove();
        root = null;
        break;
      case "activate":
        handlers.onActivate && handlers.onActivate();
        break;
      case "analyze-file":
        handlers.onAnalyzeFile && handlers.onAnalyzeFile();
        break;
      case "finish-assess":
        handlers.onFinishAssess && handlers.onFinishAssess();
        break;
      case "download":
        handlers.onDownload && handlers.onDownload();
        break;
      case "report":
        handlers.onReport && handlers.onReport();
        break;
      case "close-report":
        closeReport();
        break;
    }
  }

  function setUploadLoading(on) {
    const l = root && root.querySelector("#ed-upload-loading");
    const b = root && root.querySelector("#ed-analyze-btn");
    if (l) l.hidden = !on;
    if (b) b.disabled = on;
  }

  // ---- 학습 리포트 팝업 ----
  function showReportLoading() {
    let overlay = document.getElementById("ed-report-overlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "ed-report-overlay";
      document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
      <div class="ed-report">
        <div class="ed-report-loading">학습 리포트를 생성하고 있어요 …</div>
      </div>`;
  }

  function closeReport() {
    const o = document.getElementById("ed-report-overlay");
    if (o) o.remove();
  }

  // reportData: { key_points, overall_comment }  (OpenAI 생성)
  function renderReport(reportData) {
    const s = window.State.get();
    let overlay = document.getElementById("ed-report-overlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "ed-report-overlay";
      document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
      <div class="ed-report">
        <div class="ed-report-head">
          <span>📄 학습 리포트</span>
          <button class="ed-report-x" data-act="close-report">×</button>
        </div>
        <div class="ed-report-body">
          ${reportConcepts(s)}
          ${reportQuestionFlow(s)}
          ${reportScoreChart(s)}
          ${reportKeyPoints(reportData)}
          ${reportComment(reportData)}
        </div>
      </div>`;
    overlay.querySelectorAll("[data-act]").forEach((el) => {
      el.onclick = () => handleAction(el.dataset.act, el);
    });
    wireChartHover(overlay);
    wireQflowHover(overlay);
  }

  function wireQflowHover(overlay) {
    const tip = overlay.querySelector("#ed-qflow-tip");
    if (!tip) return;
    const section = tip.closest(".ed-report-section");
    overlay.querySelectorAll(".ed-qflow-dag").forEach((btn) => {
      const show = () => {
        tip.hidden = false;
        tip.innerHTML = `<b>진행된 해결 과정</b><br>${escapeHtml(btn.getAttribute("data-dag")).replace(/ · /g, "<br>· ")}`;
        const bRect = btn.getBoundingClientRect();
        const secRect = section.getBoundingClientRect();
        let left = bRect.left - secRect.left - 180;
        left = Math.max(4, Math.min(left, section.clientWidth - 230));
        tip.style.left = left + "px";
        tip.style.top = (bRect.top - secRect.top - tip.offsetHeight - 6) + "px";
      };
      btn.addEventListener("mouseenter", show);
      btn.addEventListener("click", show);
      btn.addEventListener("mouseleave", () => { tip.hidden = true; });
    });
  }

  function levelKo(score) {
    const c = window.State.scoreColor(score);
    return c === "low" ? "Low" : c === "mid" ? "Medium" : "High";
  }

  // (1) 학습 내용: KC 최종 상태 분포
  function reportConcepts(s) {
    const rows = s.kcs.map((kc) => {
      const icon = kc.level === "Y" ? "O" : kc.level === "SOME" ? "△" : "–";
      const cls = kc.level === "Y" ? "known" : kc.level === "SOME" ? "partial" : "unknown";
      return `<div class="ed-kc-row"><span class="ed-kc-icon ${cls}">${icon}</span><span class="ed-kc-text">${escapeHtml(kc.content)}</span></div>`;
    }).join("");
    return `<div class="ed-report-section"><h3>1. 학습한 개념</h3>${rows}</div>`;
  }

  // (2) 질문의 흐름: 질문별 주도성/개념활용 Low/Medium/High + 해결 과정 hover
  function reportQuestionFlow(s) {
    if (!s.interactions.length)
      return `<div class="ed-report-section"><h3>2. 질문의 흐름</h3><div class="ed-empty">기록된 질문이 없습니다.</div></div>`;
    const rows = s.interactions.map((it, i) => {
      const dc = window.State.scoreColor(it.dri);
      const vc = window.State.scoreColor(it.ve);
      const hasDag = it.dagSteps && it.dagSteps.length;
      const dagBtn = hasDag
        ? `<span class="ed-qflow-dag" data-dag="${escapeHtml(it.dagSteps.join(" · "))}">✍️</span>`
        : "";
      return `
      <div class="ed-qflow">
        <div class="ed-qflow-q">
          <span class="ed-qflow-num">${i + 1}</span>
          <span class="ed-qflow-qtext">${escapeHtml(it.summary || it.question)}</span>
          ${dagBtn}
        </div>
        <div class="ed-qflow-levels">
          <span class="ed-level-tag ${dc}">능동적 학습: ${levelKo(it.dri)}</span>
          <span class="ed-level-tag ${vc}">개념 이해: ${levelKo(it.ve)}</span>
        </div>
      </div>`;
    }).join("");
    return `<div class="ed-report-section"><h3>2. 질문의 흐름</h3><div class="ed-qflow-hint">✍️ 표시에 마우스를 올리면 그 질문에서 진행된 해결 과정이 보입니다</div>${rows}<div class="ed-qflow-tip" id="ed-qflow-tip" hidden></div></div>`;
  }

  // (3) % 변화율 트래킹: 누적 평균 % 시계열, smooth curve, 색 배경 밴드, 고정 툴팁
  function reportScoreChart(s) {
    const items = s.interactions;
    if (!items.length)
      return `<div class="ed-report-section"><h3>3. 능동적 학습·개념 이해 변화</h3><div class="ed-empty">기록이 없습니다.</div></div>`;

    const n = items.length;
    const stepX = 56;
    const W = Math.max(300, 48 + n * stepX);
    const H = 150, padT = 14, padB = 26, padL = 34;
    const innerH = H - padT - padB;
    const x = (i) => padL + (n === 1 ? (W - padL - 14) / 2 : (i * (W - padL - 24)) / (n - 1));
    const y = (pct) => padT + innerH - (pct / 100) * innerH;

    // 색 배경 밴드 (%): 0~28% 빨강(0~1점), 28~83% 노랑(2~4점), 83~100% 초록(5~6점)
    // 0~6 척도에서 경계: 1.5점=25%, 4.5점=75% 기준으로 환산
    const lowTopPct = 25, midTopPct = 75;
    const bandLowTop = y(lowTopPct);
    const bandMidTop = y(midTopPct);
    function bands() {
      return `
        <rect x="${padL}" y="${bandLowTop}" width="${W - padL - 6}" height="${H - padB - bandLowTop}" class="ed-band low"/>
        <rect x="${padL}" y="${bandMidTop}" width="${W - padL - 6}" height="${bandLowTop - bandMidTop}" class="ed-band mid"/>
        <rect x="${padL}" y="${padT}" width="${W - padL - 6}" height="${bandMidTop - padT}" class="ed-band high"/>`;
    }

    // Catmull-Rom → 베지어로 부드러운 곡선 path 생성
    function smoothPath(pts) {
      if (pts.length < 2) return pts.length ? `M ${pts[0][0]} ${pts[0][1]}` : "";
      let d = `M ${pts[0][0]} ${pts[0][1]}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i - 1] || pts[i];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[i + 2] || p2;
        const c1x = p1[0] + (p2[0] - p0[0]) / 6;
        const c1y = p1[1] + (p2[1] - p0[1]) / 6;
        const c2x = p2[0] - (p3[0] - p1[0]) / 6;
        const c2y = p2[1] - (p3[1] - p1[1]) / 6;
        d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
      }
      return d;
    }

    function chart(title, pctKey, color) {
      const pts = items.map((it, i) => [x(i), y(it[pctKey] ?? 0)]);
      const path = smoothPath(pts);
      const dots = items.map((it, i) => {
        const q = (it.summary || it.question || "").replace(/"/g, "&quot;");
        return `<circle cx="${x(i)}" cy="${y(it[pctKey] ?? 0)}" r="5" class="ed-cdot"
          data-q="${escapeHtml(q)}" data-info="${title}: ${it[pctKey] ?? 0}%"/>`;
      }).join("");
      const xlabels = items.map((it, i) =>
        `<text x="${x(i)}" y="${H - 8}" class="ed-xlabel">${i + 1}</text>`).join("");
      const ylabels = [0,50,100].map(p =>
        `<text x="${padL - 6}" y="${y(p) + 3}" class="ed-ylabel">${p}</text>`).join("");
      return `
        <div class="ed-report-sub">${title} (%)</div>
        <div class="ed-chart-scroll">
          <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="ed-svg2">
            ${bands()}
            ${ylabels}${xlabels}
            <path d="${path}" fill="none" stroke="${color}" stroke-width="2.5"/>
            ${dots}
          </svg>
        </div>`;
    }
    return `<div class="ed-report-section">
      <h3>3. 능동적 학습·개념 이해 변화</h3>
      <div class="ed-report-legend">배경: <span class="ed-leg low">낮음</span> <span class="ed-leg mid">보통</span> <span class="ed-leg high">높음</span> · 점에 마우스를 올리면 질문이 표시됩니다</div>
      ${chart("능동적 학습", "driPct", "#e0a458")}
      ${chart("개념 이해", "vePct", "#5b8def")}
      <div class="ed-chart-tip" id="ed-chart-tip" hidden></div>
    </div>`;
  }

  function wireChartHover(overlay) {
    const tip = overlay.querySelector("#ed-chart-tip");
    if (!tip) return;
    const section = tip.closest(".ed-report-section");
    overlay.querySelectorAll(".ed-cdot").forEach((dot) => {
      const show = () => {
        tip.hidden = false;
        tip.innerHTML = `<b>${dot.getAttribute("data-info")}</b><br>${dot.getAttribute("data-q")}`;
        // 도트의 화면 위치를 섹션 기준 좌표로 변환해 바로 위에 표시
        const dotRect = dot.getBoundingClientRect();
        const secRect = section.getBoundingClientRect();
        let left = dotRect.left - secRect.left - 80;
        left = Math.max(4, Math.min(left, section.clientWidth - 220));
        tip.style.left = left + "px";
        tip.style.top = (dotRect.top - secRect.top - tip.offsetHeight - 6) + "px";
      };
      dot.addEventListener("mouseenter", show);
      dot.addEventListener("click", show);
      dot.addEventListener("mouseleave", () => { tip.hidden = true; });
    });
  }

  // (4) 핵심 내용 (OpenAI) — 개념 위주 요약
  function reportKeyPoints(reportData) {
    const items = (reportData && reportData.key_points) || [];
    if (!items.length) return "";
    const rows = items.map((c) =>
      `<div class="ed-report-kc"><b>${escapeHtml(c.title)}</b><div>${escapeHtml(c.body)}</div></div>`
    ).join("");
    return `<div class="ed-report-section"><h3>4. 핵심 내용</h3>${rows}</div>`;
  }

  // (5) 종합 코멘트 (OpenAI)
  function reportComment(reportData) {
    const c = (reportData && reportData.overall_comment) || "";
    if (!c) return "";
    return `<div class="ed-report-section"><h3>5. 학습 코멘트</h3><div class="ed-report-comment">${escapeHtml(c)}</div></div>`;
  }

  function escapeHtml(str) {
    return String(str || "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  return {
    setHandlers,
    renderActivatePopup,
    renderUpload,
    renderSelfAssessment,
    renderMain,
    refresh,
    updateFeedback,
    setUploadLoading,
    showReportLoading,
    renderReport,
    closeReport,
  };
})();

