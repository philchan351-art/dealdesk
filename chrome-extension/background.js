/* ===== 谈单舱 WhatsApp 只读侧边栏：Service Worker =====
 * 安全原则：
 * 1. 不注入常驻 content script，页面加载零改动；
 * 2. 仅在用户主动点击「读取当前对话」时，对当前激活的 WhatsApp Web 标签页做一次性只读 DOM 读取；
 * 3. 绝不模拟点击、绝不自动填写或自动发送任何消息（100% 人工复制粘贴发送）。
 */
"use strict";

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(function () {});

/* 一次性只读读取函数（在目标 WhatsApp Web 标签页上下文执行，仅读可见 DOM） */
function readWhatsAppDomReadOnly() {
  try {
    var main = document.querySelector("#main");
    if (!main) {
      return { ok: false, error: "未检测到已打开的聊天窗口，请先在左侧点开一位客户的对话" };
    }

    /* 1. 提取当前对话标题（客户名或手机号） */
    var header = main.querySelector("header");
    var contact = "";
    if (header) {
      var titleEl = header.querySelector('span[dir="auto"][title]') ||
        header.querySelector('span[dir="auto"]') ||
        header.querySelector("h2") ||
        header.querySelector("[data-testid='conversation-info-header-chat-title']");
      if (titleEl) contact = (titleEl.getAttribute("title") || titleEl.textContent || "").trim();
    }

    /* 2. 提取可见消息气泡（只读，最多取最近 16 条） */
    var nodes = Array.from(main.querySelectorAll("div.message-in, div.message-out"));
    if (!nodes.length) {
      nodes = Array.from(main.querySelectorAll("[data-pre-plain-text]")).map(function (el) {
        return el.closest("[role='row']") || el.parentElement;
      }).filter(Boolean);
    }

    var msgs = [];
    var seen = new Set();
    nodes.slice(-24).forEach(function (node) {
      if (!node || seen.has(node)) return;
      seen.add(node);
      var isOut = node.classList.contains("message-out") || !!node.querySelector(".message-out");
      var isIn = node.classList.contains("message-in") || !!node.querySelector(".message-in");
      var from = isOut ? "me" : (isIn ? "buyer" : "buyer");

      var preEl = node.querySelector("[data-pre-plain-text]");
      var pre = preEl ? (preEl.getAttribute("data-pre-plain-text") || "") : "";
      var timeMatch = pre.match(/\[([^\]]+)\]/);
      var time = timeMatch ? timeMatch[1] : "";

      var textParts = [];
      var spans = node.querySelectorAll("span.selectable-text span, span.selectable-text");
      if (spans.length) {
        var used = new Set();
        spans.forEach(function (sp) {
          /* 避免父子 span 重复抓取 */
          if (sp.querySelector("span.selectable-text")) return;
          var t = (sp.innerText || sp.textContent || "").trim();
          if (t && !used.has(t)) { used.add(t); textParts.push(t); }
        });
      }
      var text = textParts.join("\n").trim();
      if (!text) return;
      msgs.push({ from: from, time: time, text: text.slice(0, 800) });
    });

    if (!msgs.length) {
      return { ok: false, error: "当前窗口里没有读到文字消息（可能全是图片或尚未加载完成）" };
    }

    return {
      ok: true,
      contact: contact || "未命名联系人",
      messages: msgs.slice(-16)
    };
  } catch (e) {
    return { ok: false, error: "读取失败：" + String((e && e.message) || e) };
  }
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || msg.type !== "READ_WA_CHAT") return;
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    var tab = tabs && tabs[0];
    if (!tab || !tab.id) {
      sendResponse({ ok: false, error: "找不到当前活动标签页" });
      return;
    }
    var url = String(tab.url || "");
    if (url.indexOf("https://web.whatsapp.com") !== 0) {
      sendResponse({ ok: false, error: "请先切到 WhatsApp Web（web.whatsapp.com）标签页并点开客户对话" });
      return;
    }
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readWhatsAppDomReadOnly
    }, function (results) {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: "无法读取页面：" + chrome.runtime.lastError.message });
        return;
      }
      var res = results && results[0] && results[0].result;
      sendResponse(res || { ok: false, error: "未获取到对话内容" });
    });
  });
  return true; /* 异步 sendResponse */
});
