/* ===== 谈单舱 WhatsApp 只读侧边栏：主逻辑 ===== */
(function () {
  "use strict";

  var DEFAULT_PROXY = "https://dealdes-clnhfkexse.cn-hangzhou.fcapp.run";
  var state = {
    auth: null,
    proxyUrl: DEFAULT_PROXY,
    contact: "",
    messages: [],
    busy: false
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  var toastT = null;
  function toast(msg, ms) {
    var el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(function () { el.hidden = true; }, ms || 2200);
  }

  function saveStorage(obj) {
    return new Promise(function (resolve) { chrome.storage.local.set(obj, resolve); });
  }
  function loadStorage(keys) {
    return new Promise(function (resolve) { chrome.storage.local.get(keys, resolve); });
  }

  function baseUrl() {
    return String(state.proxyUrl || DEFAULT_PROXY).replace(/\/+$/, "");
  }

  function callLlm(messages, opt) {
    opt = opt || {};
    if (!state.auth || !state.auth.session) return Promise.reject(new Error("请先登录"));
    var ctrl = new AbortController();
    var tmr = setTimeout(function () { ctrl.abort(); }, opt.timeoutMs || 45000);
    var headers = {
      "Content-Type": "application/json",
      "x-dealdesk-session": state.auth.session,
      "x-dealdesk-scope": $("selScope").value || "suitcase"
    };
    if (opt.noDocs) headers["x-dealdesk-nodocs"] = "1";
    return fetch(baseUrl() + "/llm", {
      method: "POST",
      headers: headers,
      body: JSON.stringify({
        model: opt.model || "qwen-plus",
        messages: messages,
        temperature: opt.temperature != null ? opt.temperature : 0.4,
        max_tokens: opt.maxTokens || 900,
        stream: false
      }),
      signal: ctrl.signal
    }).then(function (r) {
      return r.json().catch(function () { throw new Error("服务端返回异常（HTTP " + r.status + "）"); }).then(function (j) {
        if (r.status === 401) {
          handleSessionExpired();
          throw new Error((j && j.error) || "会话失效，请重新登录");
        }
        if (!r.ok || (j && j.error)) throw new Error((j && j.error) || ("HTTP " + r.status));
        return String(j.content || "");
      });
    }).catch(function (e) {
      if (e && e.name === "AbortError") throw new Error("请求超时，请重试");
      throw e;
    }).finally(function () { clearTimeout(tmr); });
  }

  function handleSessionExpired() {
    state.auth = null;
    saveStorage({ ddAuth: null });
    renderView();
  }

  function renderView() {
    var logged = !!(state.auth && state.auth.session);
    $("viewLogin").hidden = logged;
    $("viewMain").hidden = !logged;
    $("btnLogout").hidden = !logged;
    if (logged) {
      $("contactMeta").textContent = state.contact
        ? ("当前客户：" + state.contact + " · 已读 " + state.messages.length + " 条")
        : ("已登录：" + (state.auth.name || "") + " · 点上方按钮读取当前 WhatsApp 对话");
    }
  }

  function renderMsgs() {
    var sec = $("secMsgs"), list = $("msgList");
    if (!state.messages.length) { sec.hidden = true; return; }
    sec.hidden = false;
    $("msgCount").textContent = String(state.messages.length);
    list.innerHTML = state.messages.map(function (m) {
      return '<div class="m ' + (m.from === "me" ? "m-out" : "m-in") + '">' +
        '<div class="m-who">' + (m.from === "me" ? "我方" : "客户") + (m.time ? " · " + esc(m.time) : "") + "</div>" +
        esc(m.text) + "</div>";
    }).join("");
    list.scrollTop = list.scrollHeight;
  }

  function formatConvo() {
    return state.messages.map(function (m) {
      return (m.from === "me" ? "卖家" : "客户") + "：" + m.text;
    }).join("\n");
  }

  function copyText(t) {
    navigator.clipboard.writeText(t).then(function () {
      toast("已复制 · 请在左侧 WhatsApp 输入框 Ctrl+V 人工发送");
    }).catch(function () {
      toast("复制失败，请手动选中文字复制");
    });
  }

  function renderOutputs(title, items) {
    $("secOut").hidden = false;
    $("outTitle").textContent = title;
    $("outStatus").textContent = items.length + " 条";
    var list = $("outList");
    list.innerHTML = items.map(function (it, idx) {
      return '<div class="sugg">' +
        '<div class="sugg-top"><span class="sugg-style">' + esc(it.style || ("方案 " + (idx + 1))) + '</span>' +
        '<button class="btn-copy" type="button" data-copy="' + idx + '">📋 复制去发送</button></div>' +
        '<div class="sugg-text">' + esc(it.text || "") + "</div>" +
        (it.zh ? '<div class="sugg-zh">中文对照：' + esc(it.zh) + "</div>" : "") +
        "</div>";
    }).join("");
    list.querySelectorAll("[data-copy]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var it = items[Number(btn.dataset.copy)];
        if (it && it.text) copyText(it.text);
      });
    });
  }

  function parseJsonBlock(raw) {
    var t = String(raw || "").trim().replace(/^```json\s*/i, "").replace(/```\s*$/, "");
    try { return JSON.parse(t); } catch (e) {}
    var a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e2) {} }
    return null;
  }

  function doReadChat() {
    var btn = $("btnRead");
    btn.disabled = true; btn.textContent = "读取中…";
    chrome.runtime.sendMessage({ type: "READ_WA_CHAT" }, function (res) {
      btn.disabled = false; btn.textContent = "🔄 读取当前 WhatsApp 对话";
      if (!res || !res.ok) {
        toast((res && res.error) || "读取失败", 3500);
        return;
      }
      state.contact = res.contact || "";
      state.messages = res.messages || [];
      $("zhBox").hidden = true;
      renderView();
      renderMsgs();
      toast("已读取「" + state.contact + "」最近 " + state.messages.length + " 条消息");
    });
  }

  function doTranslate() {
    var buyerMsgs = state.messages.filter(function (m) { return m.from === "buyer"; }).slice(-4);
    if (!buyerMsgs.length) { toast("没有找到客户发来的消息"); return; }
    var btn = $("btnTranslate");
    btn.disabled = true; btn.textContent = "翻译中…";
    var text = buyerMsgs.map(function (m) { return m.text; }).join("\n---\n");
    callLlm([
      { role: "system", content: "你是外贸翻译助手。把客户发来的外语消息准确翻译成自然简洁的中文，保留所有数字、型号、币种和专有名词；只输出译文，不要多余解释。" },
      { role: "user", content: text }
    ], { noDocs: true, maxTokens: 600, temperature: 0.2 })
      .then(function (zh) {
        var box = $("zhBox");
        box.textContent = "中文翻译：\n" + zh.trim();
        box.hidden = false;
      })
      .catch(function (e) { toast("翻译失败：" + e.message, 3500); })
      .finally(function () { btn.disabled = false; btn.textContent = "🌐 翻译客户最新消息"; });
  }

  function doSuggest() {
    if (!state.messages.length) { toast("请先点上方「读取当前 WhatsApp 对话」"); return; }
    var lang = $("selLang").value || "英语";
    var btn = $("btnSuggest");
    btn.disabled = true; btn.textContent = "AI 思考中…";
    callLlm([
      { role: "system", content: "你是资深 B2B 外贸谈单参谋。结合下方团队资料与客户聊天记录，严格用【" + lang + "】给出 3 条不同策略的 WhatsApp 回复建议（简洁自然、像真人业务员，绝不编造资料中不存在的参数/价格）。只输出严格 JSON：{\"suggestions\":[{\"style\":\"策略名\",\"text\":\"目标语言回复\",\"zh\":\"中文意思\"}]}" },
      { role: "user", content: "客户：" + state.contact + "\n目标语言：" + lang + "\n最近对话：\n" + formatConvo() }
    ], { maxTokens: 1100, temperature: 0.4 })
      .then(function (raw) {
        var j = parseJsonBlock(raw);
        var arr = (j && Array.isArray(j.suggestions) && j.suggestions.length)
          ? j.suggestions.slice(0, 3)
          : [{ style: "AI 建议", text: raw.trim(), zh: "" }];
        renderOutputs("✦ AI 参谋建议（" + lang + "）", arr);
      })
      .catch(function (e) { toast("生成失败：" + e.message, 3500); })
      .finally(function () { btn.disabled = false; btn.textContent = "✦ AI 参谋出 3 条建议"; });
  }

  function doExpand() {
    var intent = $("inpIntent").value.trim();
    if (!intent) { toast("先输入一句你想回复的中文意思"); return; }
    var lang = $("selLang").value || "英语";
    var btn = $("btnExpand");
    btn.disabled = true; btn.textContent = "扩充中…";
    var convoNote = state.messages.length ? ("\n\n当前对话背景（供衔接）：\n" + formatConvo()) : "";
    callLlm([
      { role: "system", content: "你是资深 B2B 外贸业务员。把业务员的中文意图改写成地道、专业、自然的【" + lang + "】WhatsApp 消息（严格保留所有数字、价格、MOQ 和参数，不编造事实）。只输出严格 JSON：{\"text\":\"目标语言消息\",\"zh\":\"中文核对\"}" },
      { role: "user", content: "业务员中文意图：" + intent + convoNote }
    ], { maxTokens: 700, temperature: 0.3 })
      .then(function (raw) {
        var j = parseJsonBlock(raw);
        var item = (j && j.text)
          ? { style: "专业扩充 · " + lang, text: j.text, zh: j.zh || intent }
          : { style: "专业扩充 · " + lang, text: raw.trim(), zh: intent };
        renderOutputs("✍️ 中文意图扩充结果", [item]);
      })
      .catch(function (e) { toast("扩充失败：" + e.message, 3500); })
      .finally(function () { btn.disabled = false; btn.textContent = "✨ 扩充并翻译"; });
  }

  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("inpName").value.trim();
    var pass = $("inpPass").value;
    var proxy = $("inpProxy").value.trim() || DEFAULT_PROXY;
    $("loginErr").textContent = "";
    if (!name || !pass) { $("loginErr").textContent = "请填写账号和密码"; return; }
    state.proxyUrl = proxy;
    var btn = $("btnLogin");
    btn.disabled = true; btn.textContent = "登录中…";
    fetch(baseUrl() + "/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name, password: pass, mode: "login" })
    }).then(function (r) {
      return r.json().catch(function () { throw new Error("HTTP " + r.status); }).then(function (j) {
        if (!r.ok || (j && j.error)) throw new Error((j && j.error) || "登录失败");
        return j;
      });
    }).then(function (j) {
      state.auth = { key: j.key, name: j.name || name, role: j.role || "rep", session: j.session };
      return saveStorage({ ddAuth: state.auth, ddProxy: state.proxyUrl });
    }).then(function () {
      renderView();
      toast("登录成功");
    }).catch(function (err) {
      $("loginErr").textContent = String((err && err.message) || err);
    }).finally(function () {
      btn.disabled = false; btn.textContent = "登录";
    });
  });

  $("btnLogout").addEventListener("click", function () {
    var sess = state.auth && state.auth.session;
    if (sess) {
      fetch(baseUrl() + "/logout", { method: "POST", headers: { "x-dealdesk-session": sess } }).catch(function () {});
    }
    state.auth = null;
    state.contact = "";
    state.messages = [];
    saveStorage({ ddAuth: null }).then(renderView);
  });

  $("btnRead").addEventListener("click", doReadChat);
  $("btnTranslate").addEventListener("click", doTranslate);
  $("btnSuggest").addEventListener("click", doSuggest);
  $("btnExpand").addEventListener("click", doExpand);
  $("selScope").addEventListener("change", function () { saveStorage({ ddScope: $("selScope").value }); });
  $("selLang").addEventListener("change", function () { saveStorage({ ddLang: $("selLang").value }); });

  loadStorage(["ddAuth", "ddProxy", "ddScope", "ddLang"]).then(function (res) {
    if (res.ddAuth && res.ddAuth.session) state.auth = res.ddAuth;
    if (res.ddProxy) { state.proxyUrl = res.ddProxy; $("inpProxy").value = res.ddProxy; }
    if (res.ddScope) $("selScope").value = res.ddScope;
    if (res.ddLang) $("selLang").value = res.ddLang;
    renderView();
  });
})();
