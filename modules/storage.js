/* =============================================================
 * storage.js — chrome.storage 영속화
 * 대화별(chatgpt.com/c/{key}) 저장. 새 채팅은 임시 ID로 저장 후
 * URL에 key가 생기면 그 key로 마이그레이션.
 * ============================================================= */

window.Store = (() => {
  const PREFIX = "edudrive:";

  // 현재 대화 key 추출. /c/{key} 형태면 그 key, 아니면 임시 ID.
  function currentConversationKey() {
    const m = location.pathname.match(/\/c\/([0-9a-f-]+)/i);
    if (m) return m[1];
    return null; // 아직 대화가 시작되지 않음 (새 채팅)
  }

  // 임시 세션 ID (대화 key가 아직 없을 때)
  function tempId() {
    let id = sessionStorage.getItem("edudrive_temp_id");
    if (!id) {
      id = "temp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
      sessionStorage.setItem("edudrive_temp_id", id);
    }
    return id;
  }

  function activeKey() {
    return currentConversationKey() || tempId();
  }

  function storageKey(key) {
    return PREFIX + key;
  }

  async function save(data) {
    const key = activeKey();
    return new Promise((resolve) => {
      chrome.storage.local.set({ [storageKey(key)]: data }, () => resolve(key));
    });
  }

  async function load() {
    const key = activeKey();
    return new Promise((resolve) => {
      chrome.storage.local.get([storageKey(key)], (res) => {
        resolve(res[storageKey(key)] || null);
      });
    });
  }

  // 임시 ID로 저장된 데이터를 실제 대화 key로 옮김
  async function migrateTempToKey(realKey) {
    const tid = sessionStorage.getItem("edudrive_temp_id");
    if (!tid || tid === realKey) return;
    return new Promise((resolve) => {
      chrome.storage.local.get([storageKey(tid)], (res) => {
        const data = res[storageKey(tid)];
        if (!data) return resolve();
        chrome.storage.local.set({ [storageKey(realKey)]: data }, () => {
          chrome.storage.local.remove([storageKey(tid)], () => {
            sessionStorage.removeItem("edudrive_temp_id");
            resolve();
          });
        });
      });
    });
  }

  return {
    currentConversationKey,
    activeKey,
    save,
    load,
    migrateTempToKey,
  };
})();

