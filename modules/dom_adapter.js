/* =============================================================
 * dom_adapter.js — ChatGPT DOM 어댑터
 * ChatGPT 특화 지식을 전부 여기 가둔다. (A 타입 전환 시 이 파일만 교체)
 *   - 선택자 후보
 *   - 입력 가로채기 (Enter / 전송 버튼)
 *   - contenteditable 안전 주입
 *   - 응답 완료 감지 (정지 버튼 기준)
 *   - 첫 주입 메시지 접어서 표시
 * ============================================================= */

window.DomAdapter = (() => {
  const SELECTORS = {
    editor: [
      "#prompt-textarea",
      'div[contenteditable="true"].ProseMirror',
      'div[contenteditable="true"]',
    ],
    sendButton: [
      'button[data-testid="send-button"]',
      'button[aria-label*="Send"]',
      'button[aria-label*="보내기"]',
    ],
    stopButton: [
      'button[data-testid="stop-button"]',
      'button[aria-label*="Stop"]',
      'button[aria-label*="중지"]',
      'button[aria-label*="중단"]',
    ],
    userMessages: [
      '[data-message-author-role="user"]',
    ],
    assistantMessages: [
      '[data-message-author-role="assistant"]',
      "div.agent-turn",
    ],
  };

  function pick(list) {
    for (const sel of list) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    return null;
  }
  function pickAll(list) {
    for (const sel of list) {
      const els = document.querySelectorAll(sel);
      if (els.length) return Array.from(els);
    }
    return [];
  }

  function getEditor() {
    return pick(SELECTORS.editor);
  }
  function getEditorText() {
    const ed = getEditor();
    return ed ? (ed.innerText || "").replace(/\n$/, "") : "";
  }

  // contenteditable 안전 치환: 전체 선택 → 삭제 → insertText
  function replaceEditorText(newText) {
    const ed = getEditor();
    if (!ed) return false;
    ed.focus();
    const range = document.createRange();
    range.selectNodeContents(ed);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand("delete", false);
    document.execCommand("insertText", false, newText);
    return true;
  }

  function setEditorEnabled(enabled) {
    const ed = getEditor();
    if (!ed) return;
    // 입력창을 감싸는 컨테이너 전체를 흐리게 (확실히 비활성 느낌)
    const wrap = ed.closest("form") || ed.parentElement || ed;
    if (enabled) {
      wrap.style.opacity = "";
      wrap.style.pointerEvents = "";
      wrap.style.filter = "";
      wrap.style.transition = "";
    } else {
      wrap.style.transition = "opacity .25s, filter .25s";
      wrap.style.opacity = "0.25";
      wrap.style.filter = "grayscale(0.6)";
      wrap.style.pointerEvents = "none";
    }
  }

  function setEditorWarningBorder(on) {
    const ed = getEditor();
    if (!ed) return;
    const wrapper = ed.closest("form") || ed.parentElement;
    if (!wrapper) return;
    if (on) {
      wrapper.style.outline = "2px solid #d9534f";
      wrapper.style.borderRadius = "12px";
    } else {
      wrapper.style.outline = "";
    }
  }

  // ---- 완료 감지 ----
  function isGenerating() {
    return !!pick(SELECTORS.stopButton);
  }
  function latestAssistantText() {
    const msgs = pickAll(SELECTORS.assistantMessages);
    if (!msgs.length) return null;
    return msgs[msgs.length - 1].innerText || "";
  }

  function watchForCompletion(onComplete, onTick) {
    const C = window.CONFIG || {};
    const POLL_MS = C.POLL_MS || 300;
    const STABLE_TICKS = C.STABLE_TICKS || 3;
    const APPEAR_TIMEOUT_MS = C.APPEAR_TIMEOUT_MS || 4000;
    if (!window.CONFIG) console.warn("[EduDRIVE] CONFIG 미로드 — 기본값으로 완료 감지");
    console.log("[EduDRIVE] 응답 완료 감지 시작 (polling)");
    let lastLen = -1;
    let stableCount = 0;
    let sawStop = false;
    let sawText = false;
    const startedAt = Date.now();

    const timer = setInterval(() => {
      const generating = isGenerating();
      const text = latestAssistantText() || "";
      const len = text.length;
      if (generating) sawStop = true;
      if (len > 0) sawText = true;

      // 외부에 상태 보고 (디버깅/로그용)
      if (onTick) onTick({ generating, len, sawStop, stableCount });

      // 1순위: 정지 버튼이 떴다가 사라짐 → 완료
      if (sawStop && !generating) {
        clearInterval(timer);
        console.log("[EduDRIVE] 완료 감지: 정지버튼 사라짐");
        onComplete(text);
        return;
      }

      // 2순위(보강): 정지 버튼을 못 잡는 환경.
      if (sawText) {
        if (len === lastLen) stableCount++;
        else { stableCount = 0; lastLen = len; }
        const longEnough = Date.now() - startedAt > APPEAR_TIMEOUT_MS;
        if (stableCount >= STABLE_TICKS && (longEnough || !sawStop)) {
          clearInterval(timer);
          console.log("[EduDRIVE] 완료 감지: 텍스트 길이 안정");
          onComplete(text);
          return;
        }
      }
    }, POLL_MS);
    return timer;
  }

  // ---- 주입 메시지 표시 처리 ----
  // 학생이 실제로 쓴 원문은 그대로 보이게 두고,
  // 우리가 덧붙인 시스템 지침 부분만 작은 라벨로 대체 표시한다.
  // visibleText: 학생에게 보여줄 원문 (없으면 라벨만)
  function annotateLastUserMessage(label, visibleText) {
    let tries = 0;
    const iv = setInterval(() => {
      tries++;
      const msgs = pickAll(SELECTORS.userMessages);
      if (msgs.length) {
        const last = msgs[msgs.length - 1];
        if (!last.dataset.edudriveMasked) {
          last.dataset.edudriveMasked = "1";
          // 기존 본문(주입된 긴 텍스트)을 숨김
          Array.from(last.children).forEach((c) => (c.style.display = "none"));
          const wrap = document.createElement("div");
          wrap.className = "edudrive-msg-wrap";
          // 학생 원문 표시 (있을 때만)
          if (visibleText && visibleText.trim()) {
            const body = document.createElement("div");
            body.className = "edudrive-msg-body";
            body.textContent = visibleText;
            wrap.appendChild(body);
          }
          // 작은 컨텍스트 라벨
          const tag = document.createElement("div");
          tag.className = "edudrive-mask-tag";
          tag.textContent = label;
          wrap.appendChild(tag);
          last.appendChild(wrap);
        }
        clearInterval(iv);
      }
      if (tries > 25) clearInterval(iv);
    }, 120);
  }

  // ---- 프로그래밍적으로 텍스트를 넣고 전송 ----
  // 자동 첫 메시지 전송에 사용. 텍스트를 에디터에 넣고 전송 버튼 클릭.
  function sendText(text, onSent) {
    replaceEditorText(text);
    // ProseMirror가 입력을 반영할 시간을 약간 준 뒤 전송
    setTimeout(() => {
      const sendBtn = pick(SELECTORS.sendButton);
      if (sendBtn) {
        sendBtn.click();
      } else {
        // 버튼을 못 찾으면 Enter로 시도
        const ed = getEditor();
        if (ed) {
          ed.dispatchEvent(new KeyboardEvent("keydown", {
            key: "Enter", code: "Enter", bubbles: true, cancelable: true,
          }));
        }
      }
      if (onSent) onSent();
    }, 120);
  }

  // ---- 분석 중 인디케이터 (프롬프트 바 바로 위) ----
  function showAnalyzingIndicator(text) {
    hideAnalyzingIndicator();
    const ed = getEditor();
    const anchor = ed ? (ed.closest("form") || ed.parentElement) : null;
    const el = document.createElement("div");
    el.id = "edudrive-analyzing";
    el.textContent = text || "분석 중 …";
    if (anchor && anchor.parentElement) {
      anchor.parentElement.insertBefore(el, anchor);
    } else {
      document.body.appendChild(el);
    }
  }
  function hideAnalyzingIndicator() {
    const el = document.getElementById("edudrive-analyzing");
    if (el) el.remove();
  }

  return {
    SELECTORS,
    pick,
    pickAll,
    getEditor,
    getEditorText,
    replaceEditorText,
    setEditorEnabled,
    setEditorWarningBorder,
    isGenerating,
    latestAssistantText,
    watchForCompletion,
    annotateLastUserMessage,
    sendText,
    showAnalyzingIndicator,
    hideAnalyzingIndicator,
  };
})();

