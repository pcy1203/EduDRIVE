/* =============================================================
 * prompts.js — 프롬프트 파일 로드 + 치환
 * prompts/*.txt 를 fetch 하고 ${key} 자리표시자를 채운다.
 * ============================================================= */

window.Prompts = (() => {
  const cache = {};

  async function load(name) {
    if (cache[name]) return cache[name];
    const url = chrome.runtime.getURL(`prompts/${name}.txt`);
    const res = await fetch(url);
    const text = await res.text();
    cache[name] = text;
    return text;
  }

  // ${key} 형태의 자리표시자를 vars 객체 값으로 치환
  function fill(template, vars) {
    return template.replace(/\$\{(\w+)\}/g, (m, key) =>
      key in vars ? vars[key] : m
    );
  }

  async function render(name, vars) {
    const tpl = await load(name);
    return fill(tpl, vars || {});
  }

  return { load, fill, render };
})();

