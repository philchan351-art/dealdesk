/* ===== 页面：买家详情（WhatsApp 过渡模式 / 中文对照 / 国家沟通画像 / 本地化对比 / 编号选项触达） ===== */
(function () {
  "use strict";
  window.Screens = window.Screens || {};

  var WA_ICON = '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-8.6 15L2 22l5.2-1.4A10 10 0 1 0 12 2Zm5.5 14.1c-.2.7-1.3 1.3-1.9 1.4-.5.1-1.1.1-1.8-.1-.4-.1-1-.3-1.7-.6-3-1.3-4.9-4.3-5.1-4.5-.1-.2-1.2-1.6-1.2-3s.7-2.1 1-2.4c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5s.8 1.9.8 2c.1.1.1.3 0 .5l-.4.6c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1.1 2.2 1.4 2.5 1.5.3.1.5.1.6-.1l.8-.9c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.1.1.5-.1 1.1Z"/></svg>';

  function waLink(num, text) {
    var digits = String(num || "").replace(/\D/g, "");
    if (!digits) return "";
    return "https://wa.me/" + digits + (text ? "?text=" + encodeURIComponent(text) : "");
  }

  function savedAt(ts) {
    if (!ts) return "";
    var d = new Date(ts);
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return p(d.getHours()) + ":" + p(d.getMinutes());
  }

  /* ===== P1：谈单诊断 / 成交流失标记 / 行为埋点 ===== */
  var LOSE_REASONS = ["价格", "MOQ", "交期", "无响应", "选了别家", "其他"];
  var BD_VER = (window.APP_VERSION && APP_VERSION.v) || "?"; /* 版本角标：单一事实源 = version.js（2026-10-19 版本号体系），便于一眼确认手机跑的是哪版 */
  var zhBusy = {};
  var _chatPos = { id: null, top: 0, atBottom: true }; /* 2026-10-18（Phil「页面自己跳上跳下」）：聊天滚动位置跨重渲染记忆 */ // 防重入：同一文本正在翻译时不重复发起
  var _bdGen = 0;      /* 2026-10-18：init 代际号——被新一轮渲染取代后，遗留的 rAF 回调不得再执行（旧渲染的滚动会把新画面拽乱） */
  var scriptCache = { key: "", ts: 0, j: null }; /* 2026-10-18（A7）：话术数据 60s 缓存——同页刷新不重复请求 */
  var scriptFold = {}; /* v1.30.0：新客话术折叠状态（按买家 id 记忆） */
  var photoFold = {};  /* v1.30.0：产品照片折叠状态（按买家 id 记忆） */
  var pendingFuBar = null; /* v1.30.0：点完「✓ 已发」后弹出的 1 秒顺手排跟进条 */
  /* 2026-10-31（Phil「新客话术要按照语言自动翻译」）：话术译文缓存——键=话术key+步+语言+正文哈希
     （换版/改数字/换客户名自动失效），首次 2-5s 翻译，之后重发同一步秒出 */
  var scriptTrans = {};
  (function () { try { scriptTrans = JSON.parse(localStorage.getItem("dd_script_trans_v1") || "{}") || {}; } catch (e) { scriptTrans = {}; } })();
  function scriptTransSave() {
    try {
      var ks = Object.keys(scriptTrans);
      if (ks.length > 200) { /* 防膨胀：超 200 条只留最近 100 条 */
        ks.sort(function (a, c) { return (scriptTrans[a].at || 0) - (scriptTrans[c].at || 0); });
        for (var q = 0; q < ks.length - 100; q++) delete scriptTrans[ks[q]];
      }
      localStorage.setItem("dd_script_trans_v1", JSON.stringify(scriptTrans));
    } catch (e) {}
  }
  /* 2026-10-21（Phil「要很久才出来」）：登录进主界面时预取一次话术元数据（5KB、~150ms），
     让"第一次进客户页"也能从本地缓存秒出，不用等网络 */
  window.DDSharedPrefetch = function () {
    try {
      if (!window.Sync || !Sync.enabled || !Sync.enabled() || !Sync.sharedMeta) return;
      Sync.sharedMeta().then(function (j) {
        if (j && j.docs && j.docs.length) {
          var domId = (window.DealDomain && DealDomain.currentId && DealDomain.currentId()) || "e-scooter";
          try { localStorage.setItem("dd_scripts_cache_v2:" + domId, JSON.stringify({ ts: Date.now(), docs: j.docs })); } catch (e) {}
        }
      }).catch(function () {});
    } catch (e) {}
    /* 2026-10-21（Phil「照片要很久才出来」）：预取照片清单 + 预热 14 张缩略图（共约 186KB）——
       进客户页时清单走本地缓存、缩略图直接命中 HTTP 缓存 */
    try {
      fetch("photos.json?v=4").then(function (r) { return r.json(); }).then(function (man) {
        try { localStorage.setItem("dd_photos_cache_v1", JSON.stringify({ ts: Date.now(), data: man })); } catch (e) {}
        try {
          var base = (man && man.suitcase && man.suitcase.base) || "photos/";
          ((man && man.suitcase && man.suitcase.groups) || []).forEach(function (g) {
            (g.photos || []).forEach(function (ph) {
              var im = new Image();
              im.src = base + (ph.thumb || ("thumbs/" + ph.file)) + "?v=4";
            });
          });
        } catch (e2) {}
      }).catch(function () {});
    } catch (e) {}
  };
  var photoCache = { ts: 0, data: null };        /* 2026-10-18（A7）：photos.json 60s 缓存 */
  var photoSel = {};                             /* 2026-10-18（A7）：照片选中状态按客户存模块级，同页刷新不清空 */

  /* P2：底线校验——文本里出现低于底线的价格时软提示（不拦截，人来拍板） */
  function limitWarn(b, text) {
    var L = b && b.limit;
    if (!L || !L.price) return "";
    var nums = String(text || "").match(/\d+(?:\.\d+)?/g) || [];
    for (var i = 0; i < nums.length; i++) {
      var n = parseFloat(nums[i]);
      if (n >= L.price * 0.3 && n < L.price) return "含低于你底线 $" + L.price + " 的价格";
    }
    return "";
  }

  /* P2：风险单——48h 无新消息或意向连续降级 → 红色提醒卡 + 建议策略 */
  function riskOf(b) {
    if (b.outcome) return null;
    var now = Date.now();
    /* P0：updatedAt 统一 ISO 字符串后，旧式 now - updatedAt（数值相减）会得到 NaN，必须 new Date() 解析 */
    var silent = b.updatedAt && (now - new Date(b.updatedAt).getTime()) > 48 * 3600 * 1000;
    var log = b.intentLog || [];
    var drops = 0;
    for (var i = log.length - 1; i >= 0; i--) { if (log[i].d < 0) drops++; else break; }
    if (!silent && drops < 2) return null;
    var reasons = [];
    if (silent) reasons.push("48 小时无新消息");
    if (drops >= 2) reasons.push("意向连续下降 " + drops + " 次");
    var strat = drops >= 2
      ? "别再推价格，先发一条低回复门槛的轻量消息（确认是否收到资料 / 问近期安排）重新破冰"
      : "发一条单问题消息试探回应（问产品细节或档期），不谈价格";
    return { reasons: reasons.join("，"), strat: strat };
  }

  /* 2026-10-18（B2）：成交/流失是低频动作，从两个大按钮收成小胶囊，不再占满一行 */
  function outcomeHtml(b) {
    if (b.outcome) {
      var won = b.outcome.status === "won";
      return '<div class="outcome-row" style="margin:10px 16px 0">' +
        '<span class="outcome-chip ' + (won ? "won" : "lost") + '">' + (won ? "✓ 已成交" : "✗ 已流失" + (b.outcome.reason ? " · " + escHtml(b.outcome.reason) : "")) + "</span>" +
        '<button class="oc-clear" data-act="oc-clear">清除标记</button>' +
        (won ? '<button class="oc-mini oc-mini-star" data-act="distill-won" type="button">⭐ 提炼金句</button>' : "") +
        '<button class="oc-mini oc-mini-pi" data-act="open-pi" type="button">📄 报价单/PI</button></div>';
    }
    return '<div class="outcome-row" style="margin:10px 16px 0">' +
      '<button class="oc-mini" data-act="oc-won">✓ 成交</button>' +
      '<button class="oc-mini oc-mini-lost" data-act="oc-lost">✗ 流失</button>' +
      '<button class="oc-mini oc-mini-pi" data-act="open-pi" type="button">📄 报价单/PI</button></div>';
  }

  /* 埋点：记录谈单行为事件（学习层原料），每个买家保留最近 200 条 */
  function AIevt(b, t, extra) {
    if (!b) return;
    if (!b.aiEvents) b.aiEvents = [];
    var e = { t: t, at: new Date().toISOString() };
    if (extra) for (var k in extra) e[k] = extra[k];
    b.aiEvents.push(e);
    if (b.aiEvents.length > 200) b.aiEvents = b.aiEvents.slice(-200);
  }

  function copyText(t) {
    function done() { App.toast("已复制 · 打开和客户的 WhatsApp 对话，粘贴发送即可"); }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = t; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.focus(); ta.select();
      try { document.execCommand("copy"); done(); }
      catch (e) { App.toast("复制失败，请长按文字手动复制"); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(done).catch(fallback);
    } else { fallback(); }
  }

  /* 2026-11-09 多业务域：域守卫 + docs_driven 未验证水印。
     行李箱域守卫与现网 limitWarn 并行不干扰（现网那套看 b.limit，域守卫看事实与规格）；
     HTML 由域运行时统一生成，两个出口（AI 底稿卡 / 手动待发确认卡）共用，不会一头有一头没有 */
  function domainNotes(b, t, cls) {
    if (!window.DealDomain || !DealDomain.current()) return "";
    try { return DealDomain.draftNotes(null, b, t, cls || "sugg-warn").html; }
    catch (e) { console.warn && console.warn("[域守卫]", e); return ""; } /* 守卫异常不能把客户页打死 */
  }

  function suggCard(s, b) {
    var t = String(s.text || "");
    var w = limitWarn(b, t);
    /* P0 XSS：AI 文案/风格全部转义后再入 HTML（属性内 getAttribute 会自动还原实体） */
    return '<div class="sugg">' +
      '<div class="sugg-top"><span class="sugg-style">' + escHtml(s.style) + "</span>" +
      '<div class="sugg-btns">' +
      '<button class="sugg-use" data-text="' + escHtml(t) + '" data-zh="' + escHtml(s.zh || "") + '">发到 WhatsApp</button>' +
      '<button class="sugg-copy" data-ctext="' + escHtml(t) + '">复制</button>' +
      '<button type="button" class="sugg-bad" data-btext="' + escHtml(t) + '" data-bzh="' + escHtml(s.zh || "") + '" title="这条不好用 · 记入负样本让 AI 避坑">👎</button>' +
      "</div></div>" +
      '<div class="sugg-text">' + escHtml(t) + "</div>" +
      (w ? '<div class="sugg-warn">⚠ ' + escHtml(w) + " · 超出你设的底线，需你本人确认</div>" : "") +
      (s.blocked ? '<div class="sugg-warn" style="color:#b91c1c">⛔ 后置校验：' + escHtml((s.blockReasons || []).join("；")) + " — 触碰红线，改完再发</div>" : "") +
      /* v1.28.0 救援通道标记：原生成语言错误→已自动转逐句直译（琥珀色，区别于 ⛔ 红） */
      (s.rescued ? '<div class="sugg-warn" style="color:#9a7b1f">🔁 原生成语言错误，已自动转' + escHtml((window.Prompts && Prompts.langOf) ? Prompts.langOf(b) : "") + '逐句直译 · 内容与数字未变，核对后发送</div>' : "") +
      domainNotes(b, t) +
      (s.zh ? '<div class="sugg-zh">中文：' + escHtml(s.zh) + "</div>" : "") +
      "</div>";
  }

  function bubble(m, idx) {
    /* P0 XSS：客户消息/译文/标签/时间全部来自外部数据，必须转义（存储型注入的主入口） */
    var zh = m.zh ? '<div class="zh-line' + (m.zh === "翻译中…" ? " zh-busy" : "") + '">' + escHtml(m.zh) + "</div>"
      : (m.zhFail ? '<div class="zh-line zh-fail" data-act="zh-retry" data-idx="' + idx + '">翻译失败 · 点按重试 ↻</div>' : "");
    var txt = m.text ? escHtml(m.text) : "";
    var tag = m.tag ? '<div class="imp-tag">' + escHtml(m.tag) + "</div>" : "";
    var time = escHtml(m.time || "");
    /* 附图（2026-10-17）：base64 字母表无引号，属性内拼接安全；格式白名单防脏数据 */
    var imgsHtml = (m.imgs || []).map(function (im) {
      if (!im || !im.d) return "";
      var fmt = String(im.f || "jpeg").replace(/[^a-z0-9]/gi, "") || "jpeg";
      var b64 = String(im.d).replace(/[^A-Za-z0-9+/=]/g, "");
      if (!b64) return "";
      return '<img class="msg-img" src="data:image/' + fmt + ';base64,' + b64 + '" loading="lazy" alt="图片"/>';
    }).join("");
    if (imgsHtml) {
      if (!m.text) imgsHtml += '<div class="zh-line zh-skip">图片消息不自动翻译 · 把文字复制进「记一句」即可翻</div>'; /* 2026-10-19（Phil「还是翻译不出来」）：纯图片消息不再静默无反馈 */
      imgsHtml = '<div class="msg-imgs">' + imgsHtml + "</div>";
    }
    if (m.from === "me") {
      var isH = m.status === "handed";
      var handed = isH
        ? '<div class="handed-bar"><span class="handed-tag">已预填到 WhatsApp · 还没发送</span>' +
          '<button class="h-y" data-act="h-y" data-idx="' + idx + '">✓ 已发</button>' +
          '<button class="h-n" data-act="h-n" data-idx="' + idx + '">✕ 没发</button></div>'
        : "";
       var meta = time + " " + (isH ? '<span class="h-wait">待确认</span>' : "✓✓") +
         ' <span class="m-del" data-act="m-del" data-idx="' + idx + '" title="删除这条记录">✕</span>';
       return '<div class="msg msg-me" data-idx="' + idx + '"><div class="bubble">' + txt + imgsHtml + zh + handed + tag + "</div>" +
         '<div class="msg-meta">' + meta + "</div></div>";
    }
    return '<div class="msg msg-buyer"><div class="bubble">' + txt + imgsHtml + zh + tag + "</div>" +
      '<div class="msg-meta">' + time + "</div></div>";
  }

  function remindHtml(b) {
    var fu = U.getFollowupByBuyer(b.id);
    if (!fu || fu.done) return "";
    return '<div class="remind"><b>' + U.dueLabel(U.followDays(fu)).text + '</b><span>' + escHtml(fu.action) +
      '</span><button class="rbt" data-act="fu">去跟进</button></div>';
  }

  function profileHtml(b) {
    if (!b.profile) return "";
    return '<div class="card ctx-card profile-card">' +
      '<div class="ctx-head"><span class="ctx-title">对方国家沟通画像</span><span class="ctx-hint">本地化引擎自动应用</span></div>' +
       '<div class="profile-rows">' +
       '<div class="prow"><span>称呼</span><b>' + escHtml(b.profile.address) + "</b></div>" +
       '<div class="prow"><span>风格</span><b>' + escHtml(b.profile.style) + "</b></div>" +
       '<div class="prow"><span>提示</span><b>' + escHtml(b.profile.tip) + "</b></div>" +
       "</div></div>";
  }

  function compareHtml(b) {
    if (!b.compare) return "";
    return '<div class="d-sec-title" style="margin-left:16px;margin-right:16px">直译 vs 地道 · 本地化对比</div>' +
      '<div class="card cmp-card" style="margin:0 16px 12px">' +
       '<div class="cmp-intent">中文意图：' + escHtml(b.compare.intent) + "</div>" +
       '<div class="cmp-col bad"><div class="cmp-tag">直译 · 普通翻译软件</div><p>' + escHtml(b.compare.literal) + "</p></div>" +
       '<div class="cmp-col good"><div class="cmp-tag">本地化改写 · 谈单舱</div><p>' + escHtml(b.compare.local) + "</p></div>" +
        '<div class="cmp-notes">' + (b.compare.notes || []).map(function (n) { return "<div>· " + escHtml(n) + "</div>"; }).join("") + "</div>" +
      "</div>";
  }

  /* 2026-10-18（Phil）：语言选择收成一个紧凑框，与「回复客户」标题同一行；说明小字全部去掉 */
  function langCard(b) {
    var LANGS = CountryProfiles.langs();
    var opts = '<option value="">自动 · 按国家（' + escHtml(b.country || "未知") + "）</option>" +
      LANGS.map(function (l) { return '<option value="' + l + '"' + (b.msgLang === l ? " selected" : "") + ">" + l + "</option>"; }).join("");
    return '<div class="reply-row">' +
      '<div class="d-sec-title" style="margin:0">回复客户</div>' +
      '<span class="lang-globe">🌐</span>' +
      '<select id="langSel" class="lang-mini" title="回复语言（默认按国家自动）">' + opts + "</select></div>";
  }

  window.Screens["buyer-detail"] = {
    title: "买家详情 · WhatsApp 过渡模式",

    render: function (param) {
      var b = Mock.getBuyer(param);
      if (!b) return '<div class="empty">未找到该买家</div>';

      var g = U.grade(b.intent);
      var sugg = (b.aiSuggests && b.aiSuggests.items && b.aiSuggests.items.length) ? b.aiSuggests.items : (Mock.suggestions[b.id] || []);

        var suggHtml = sugg.map(function (s) { return suggCard(s, b); }).join("");
       if (!suggHtml) suggHtml = '<div class="set-note" style="padding:2px 0">还没有建议。已配置 AI 时，点上方「✦ 生成 3 条」，AI 会结合全部历史对话代写（中外语对照）。</div>';

      var ctx = (b.context || []);
      var ctxHtml = ctx.length
        ? '<div class="card ctx-card">' +
          '<div class="ctx-head"><span class="ctx-title">已自动沉淀</span>' +
          '<span class="ctx-hint">沟通中自动提取 · 永不重复问客户</span></div>' +
          '<div class="ctx-grid">' + ctx.map(function (c) {
            return '<div class="ctx-item"><span class="ctx-k">' + escHtml(c.k) + '</span><span class="ctx-v">' + escHtml(c.v) + "</span></div>";
          }).join("") + "</div></div>"
        : "";

      var memoryHtml = b.memory
        ? '<div class="card mem-card"><div class="ctx-head"><span class="ctx-title">🧠 AI 长期记忆</span><span class="ctx-hint">过往聊天导入 · 自动影响 AI 回复</span></div><div class="mem-text">' + escHtml(b.memory) + "</div></div>"
        : "";

      var importHtml =
        '<div id="importPanel" class="import-panel" style="display:none">' +
        '<div class="set-note" style="margin:0 0 8px">粘贴过往聊天文字，或传 WhatsApp 截图 / 文字文件 / 视频（图最多 8 张、单张原图≤20MB，自动压缩；文件 1 个，视频 1 个≤4MB）。AI 会：逐条还原进上方对话 + 沉淀档案要点 + 生成长期记忆。只存在你自己的账号里。</div>' +
        '<textarea class="set-inp" id="importText" style="min-height:70px;padding:9px;font-family:inherit;line-height:1.5" placeholder="粘贴聊天文字（格式随意，如：客户：500台什么价 / 我们：FOB 32美元…）"></textarea>' +
        '<div class="import-row"><button class="set-btn-inline" data-act="pick-img">📷 图片</button><button class="set-btn-inline" data-act="pick-file">📄 文件</button><button class="set-btn-inline" data-act="pick-video">🎬 视频</button></div>' +
        '<input type="file" id="importImgs" accept="image/*" multiple style="display:none"/>' +
        '<input type="file" id="importFile" accept=".txt,.md,.csv,.json" style="display:none"/>' +
        '<input type="file" id="importVideo" accept="video/*" style="display:none"/>' +
        '<div class="set-note" id="importPickInfo" style="margin:6px 0"></div>' +
        '<div class="set-actions"><button class="tr-btn" data-act="do-import" id="importGo" style="flex:1">AI 分析并导入</button></div>' +
        '<div class="set-note" id="importStatus" style="margin-top:8px"></div>' +
        "</div>";

      var msgHtml = b.messages.map(function (m, i) { return bubble(m, i); }).join("");
       /* 2026-10-22（「客户进不去了」）：老数据可能只有 options 没有 items，缺字段不能让 render 抛异常 */
       var optHtml = b.options && b.options.items
         ? '<div class="wacard"><div class="wa-opt-label">编号选项触达 · 客户回一个数字即可，自动识别并沉淀</div>' +
          b.options.items.map(function (it, i) {
            return '<button class="wa-opt" data-oi="' + i + '">' + escHtml(it.t) + "</button>";
          }).join("") + "</div>"
        : "";

       return '<div class="topbar">' +
         '<div class="tb-back" data-act="back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></div>' +
          '<div class="tb-title"><h1>' + escHtml(b.name) + '</h1><div class="tb-sub">' + escHtml(b.wa ? U.waDisplay(b.wa) : "未填 WhatsApp") + " · " + escHtml(b.country) + " · " + escHtml(b.lastActive) + " 活跃</div></div>" +
          '<button class="wa-jump edit-prof" data-act="edit-prof" title="修改姓名/WhatsApp 号码等基础信息">✎ 编辑</button>' +
          '<button class="wa-jump" data-act="jump">' + WA_ICON + "<span>直达对话</span></button>" +
         "</div>" +
         '<div class="detail-body">' +
         '<div class="card d-info">' + U.avatar(b, true) +
         '<div><div class="d-name">' + escHtml(b.name) + "</div>" +
          '<div class="d-sub">' + escHtml(b.product) + " · " + escHtml(b.qty) + " · " + U.quoteLabel(b) + "</div>" +
          '<div class="d-tags">' + (b.tags || []).map(function (t) { return '<span class="tag">' + escHtml(t) + "</span>"; }).join("") + "</div></div>" +
         '<div class="d-ring">' + U.intentRing(b.intent) + "<small>意向评分</small></div>" +
         "</div>" +
          outcomeHtml(b) +
          /* 2026-10-22（Phil：阶段判定不能"表面"）：阶段卡 = 进度条 + 最近一次留痕 + 手动调阶段（六档芯片） */
           '<div class="card tracker st-card" style="margin-top:10px">' + U.stageTracker(b.stage) +
            (function () {
              /* 2026-10-22（浏览器真机复现的崩溃点）：旧写法下标里裸读 b.stageLog.length，
                 没有 stageLog 字段的客户（新建客户、从未推进过阶段的客户）render 直接抛异常 → 点不进客户 */
              var _sl = b.stageLog || [];
              var lg = _sl.length ? _sl[_sl.length - 1] : null;
              return lg ? '<div class="st-log">阶段留痕：' + Mock.STAGES[lg.from] + " → " + Mock.STAGES[lg.to] + (lg.why ? " · " + escHtml(lg.why) : "") + " · " + String(lg.at).slice(5, 10) + "</div>" : "";
            })() +
            (b.outcome ? "" : '<div class="st-adj" data-act="st-adj">调整阶段 ▾</div><div class="st-chips" style="display:none">' + Mock.STAGES.map(function (s, i) { return '<button type="button" class="st-chip' + (i === b.stage ? " active" : "") + '" data-si="' + i + '">' + s + "</button>"; }).join("") + "</div>") +
           "</div>" +
           /* 成交信号卡：机械/AI 检测到付款/PI 硬证据 → 醒目提示，一键确认才算成交（Phil 口径：成交=人工终裁） */
           (function () {
             if (!b.closeSignal || b.outcome) return "";
             return '<div class="card close-signal" style="margin:10px 16px 0"><b>💰 检测到成交信号</b><span>' + escHtml(b.closeSignal.why) + (b.closeSignal.evidence ? ' · 证据："' + escHtml(b.closeSignal.evidence) + '"' : "") + '</span><div class="cs-actions"><button class="cs-won" data-act="cs-won">✓ 确认成交（计入本月成交）</button><button class="cs-no" data-act="cs-no">还没成 · 忽略</button></div></div>';
           })() +
           (function () {
             var rk = riskOf(b);
              return rk ? '<div class="card risk-card" style="margin:10px 16px 0"><b>⚠ 谈单遇冷</b><span>' + escHtml(rk.reasons) + '</span><div class="risk-strat">建议策略：' + escHtml(rk.strat) + "</div></div>" : "";
           })() +
          /* 2026-10-14 真实反馈：没喂产品资料时 AI 会编参数，用醒目横幅引导去上传训练资料 */
          (function () {
            var p = (window.Store && Store.getPersona) ? Store.getPersona() : null;
            var hasDocs = !!(p && (p.docs || []).length);
            /* 2026-10-18（B10）：两行长横幅收成单行小条，一句话讲清后果和去处 */
            return hasDocs ? "" : '<div class="set-note" style="margin:10px 16px 0;padding:8px 12px;border-radius:10px;background:#FFF7E8;border:1px solid #FFD591;font-size:12px;color:#8a6d1a">⚠ 还没喂产品资料，AI 可能"编"参数 · 到「设置 → AI 训练资料」上传即可</div>';
          })() +
           '<div id="scriptCard"></div>' +
           '<div id="photoCard"></div>' +
            '<div class="d-sec-title" style="margin-top:14px;margin-left:16px;margin-right:16px">WhatsApp 对话记录 · 过渡模式</div>' +
          '<div class="wa-chat">' +
          '<div class="wa-head">' + WA_ICON +
          '<div class="wa-hmid"><b>' + escHtml(b.name) + "</b><span>" + escHtml(b.wa ? U.waDisplay(b.wa) : "未填 WhatsApp") + "</span></div>" +
         '<button class="wa-lang" data-act="import" style="margin-right:6px">＋ 导入</button>' +
         '<button class="wa-lang active" data-act="lang">中文对照</button>' +
         '<span class="zh-ver">v' + BD_VER + '</span>' +
         "</div>" +
        importHtml +
        '<button class="wa-qpaste" data-act="quick-paste" type="button">📋 粘贴刚复制的客户消息 · 秒翻中文 + 出招</button>' +
        (function () {
          var hc = (b.messages || []).filter(function (m) { return m.from === "me" && m.status === "handed"; }).length;
          if (!hc) return "";
          return '<div class="handed-top" id="handedTopBar">' +
            '<span>📤 有 <b>' + hc + '</b> 条已预填到 WhatsApp，发出去了吗？</span>' +
            '<button type="button" class="ht-btn" data-act="confirm-all-sent">✓ 一键已发</button></div>';
        })() +
        '<div class="wa-msgs zh-on" id="waMsgs">' + msgHtml + "</div>" +
        (pendingFuBar && pendingFuBar.buyerId === b.id && (Date.now() - pendingFuBar.ts < 90000)
          ? '<div class="fu-quickbar" id="fuQuickBar">' +
            '<span class="fu-qb-txt">🔔 已发送 · 顺手排个跟进？</span>' +
            '<div class="fu-qb-btns">' +
            '<button type="button" class="fu-qb-btn" data-fu-d="1">明天</button>' +
            '<button type="button" class="fu-qb-btn fu-qb-hot" data-fu-d="3">3 天后</button>' +
            '<button type="button" class="fu-qb-btn" data-fu-d="7">1 周后</button>' +
            '<button type="button" class="fu-qb-skip" data-fu-d="-1">跳过</button>' +
            '</div></div>'
          : "") +
        optHtml +
        '<div class="wa-logrow"><button class="log-img-btn" data-act="log-img" type="button" title="附图（最多 3 张）">📷</button>' +
        '<textarea id="logBuyer" rows="3" placeholder="记一句 / 发图（客户说的·你发的，可多行写完整，如：已报价 EXW 222）"></textarea>' +
        '<button class="log-btn" data-act="log-buyer">记客户</button>' +
        '<button class="log-btn log-btn-me" data-act="log-me">记我发</button></div>' +
        '<input type="file" id="logImgs" accept="image/*" multiple style="display:none"/>' +
        '<div id="logImgPrev" class="log-img-prev" style="display:none"></div>' +
        "</div>" +
         "</div>" +
            /* 2026-10-18（Phil 精简三指令）：语言框并入标题行；方式①意图框变大+写完自动扩充（无按钮）；
               方式②一行标题「AI 代写 · 语言」+重新生成按钮；谈单诊断行/已存时间/说明小字全删 */
            langCard(b) +
            (function () {
              var rt = "b";
              try { rt = localStorage.getItem("dd_reply_tab_v1") || "b"; } catch (e) {}
              if (rt !== "a" && rt !== "b") rt = "b";
              return '<div class="reply-tabs" id="replyTabs">' +
                '<button type="button" class="rtab' + (rt === "b" ? " on" : "") + '" data-rt="b">② AI 代写 3 条</button>' +
                '<button type="button" class="rtab' + (rt === "a" ? " on" : "") + '" data-rt="a">① 自己写中文扩充</button>' +
                '</div>' +
                '<div class="mode-card mode-a" id="modeBoxA" style="margin:0 16px 10px' + (rt === "a" ? "" : ";display:none") + '">' +
                '<div class="mode-head"><span class="mode-badge a">①</span>' +
                '<div class="mode-tt"><b>自己写中文 · AI 自动扩充</b></div>' +
                '<div class="mt-row mt-row-inline"><button class="mt-btn active" data-mt="expand">按意图扩充</button><button class="mt-btn" data-mt="direct">逐句直译</button></div></div>' +
                '<textarea id="msgInput" rows="3" placeholder="写大概意图（写完自动扩充），或按住下面🎤说话"></textarea>' +
                '<button class="mic-btn" id="micBtn" type="button">🎤 按一下说话</button>' +
                '<div class="mic-note">语音→文字 · 只转写、不存任何录音</div>' +
                '<div id="pendWrap"></div>' +
                "</div>" +
                '<div class="mode-card mode-b" id="modeBoxB" style="margin:0 16px 10px' + (rt === "b" ? "" : ";display:none") + '">' +
                '<div class="mode-head"><span class="mode-badge b">②</span>' +
                '<span class="mode-b-tt">AI 代写 · <b id="suggLang">' + escHtml((window.Prompts && Prompts.langOf) ? Prompts.langOf(b) : "英语") + "</b></span>" +
                '<button class="regen" data-act="regen">' + (b.aiSuggests ? "✦ 重新生成" : "✦ 生成 3 条") + "</button></div>" +
                '<div id="suggWrap">' + suggHtml + "</div>" +
                "</div>";
            })() +
         remindHtml(b) +
         (function () {
           var extra = profileHtml(b) + ctxHtml + memoryHtml + compareHtml(b);
           if (!extra) return "";
           var cntTxt = (ctx.length ? ("已沉淀 " + ctx.length + " 项") : "查看背景");
           return '<details class="fold-extra"><summary class="fold-extra-hd"><span>📂 客户沉淀档案 · 长期记忆 · 国家画像</span><b>' + cntTxt + ' ▾</b></summary><div class="fold-extra-body">' + extra + '</div></details>';
         })() +
         "</div>";
     },

     init: function (param, root) {
       var b = Mock.getBuyer(param);
       if (!b) return;
       var myGen = ++_bdGen; /* 代际号：后续重渲染会使本 init 的遗留 rAF 失效 */

       var back = root.querySelector('[data-act="back"]');
      if (back) back.addEventListener("click", function () { App.go("buyers"); });
      var fuBtn = root.querySelector('[data-act="fu"]');
      if (fuBtn) fuBtn.addEventListener("click", function () { App.go("followup", "new/" + b.id); });

      /* v1.36.0：方式①/② 二选一页签切换（记住上次偏好，手机省半屏高度） */
      var rTabs = root.querySelector("#replyTabs");
      if (rTabs) rTabs.addEventListener("click", function (e) {
        var btn = e.target && e.target.closest ? e.target.closest("[data-rt]") : null;
        if (!btn) return;
        var rt = btn.getAttribute("data-rt");
        try { localStorage.setItem("dd_reply_tab_v1", rt); } catch (e2) {}
        rTabs.querySelectorAll(".rtab").forEach(function (x) { x.classList.toggle("on", x.getAttribute("data-rt") === rt); });
        var boxA = root.querySelector("#modeBoxA");
        var boxB = root.querySelector("#modeBoxB");
        if (boxA) boxA.style.display = rt === "a" ? "" : "none";
        if (boxB) boxB.style.display = rt === "b" ? "" : "none";
      });

      /* v1.36.0：切回 App 防忘点「✓ 一键已发」快捷确认条 */
      var confAllBtn = root.querySelector('[data-act="confirm-all-sent"]');
      if (confAllBtn) confAllBtn.addEventListener("click", function () {
        var n = 0;
        (b.messages || []).forEach(function (m) {
          if (m && m.from === "me" && m.status === "handed") {
            m.status = "sent";
            m.sentAt = new Date().toISOString();
            AIevt(b, "confirmed", { text: m.text, stage: b.stage });
            n++;
          }
        });
        if (n > 0) {
          pendingFuBar = { buyerId: b.id, ts: Date.now() };
          if (window.Store) Store.commit();
          App.toast("✓ 已确认 " + n + " 条消息已发送（已计入 AI 学习）");
          App.refresh();
        }
      });

      var langSel = root.querySelector("#langSel");
        /* 成交 / 流失标记（学习层的结果标签）
           2026-10-22（Phil：实际成交要被判出来）：成交与 stage 联动——
           标成交 ⇒ stage→5（留痕、记 prevStage 可回退）；清标记 ⇒ 回到 prevStage */
         function markWon(via) {
           if (b.outcome) return;
           /* 2026-10-23：数据写入收口到 Store.markWon（与列表一键 ✓ 同一入口），这里只管埋点与界面 */
           Store.markWon(b.id, via);
           AIevt(b, "outcome", { status: "won", via: via || "manual" });
           if (window.Store) Store.commit();
           App.toast("已记录成交 · 计入本月成交");
           App.refresh();
         }
        var ocWon = root.querySelector('[data-act="oc-won"]');
        if (ocWon) ocWon.addEventListener("click", function () {
          if (!confirm("标记为已成交？（标错可点\"清除标记\"）")) return;
          markWon("manual");
        });
        /* 成交信号卡：一键确认 / 忽略 */
        var csWon = root.querySelector('[data-act="cs-won"]');
        if (csWon) csWon.addEventListener("click", function () {
          if (!confirm("确认标记为已成交？（计入本月成交，标错可点\"清除标记\"）")) return;
          markWon("signal");
        });
        var csNo = root.querySelector('[data-act="cs-no"]');
        if (csNo) csNo.addEventListener("click", function () {
          b.closeSignal = null;
          if (window.Store) Store.commit();
          App.toast("已忽略（之后再有成交信号会重新提醒）");
          App.refresh();
        });
       var ocLost = root.querySelector('[data-act="oc-lost"]');
       if (ocLost) ocLost.addEventListener("click", function () {
         var row = root.querySelector(".outcome-row");
         if (!row) return;
         row.innerHTML = '<span class="oc-ask">流失原因（周报统计用）：</span>' +
           LOSE_REASONS.map(function (r) { return '<button class="oc-reason" data-r="' + r + '">' + r + "</button>"; }).join("") +
           '<button class="oc-clear" data-act="oc-cancel">取消</button>';
         row.querySelectorAll(".oc-reason").forEach(function (btn) {
           btn.addEventListener("click", function () {
             b.outcome = { status: "lost", reason: btn.dataset.r, at: new Date().toISOString() };
             AIevt(b, "outcome", { status: "lost", reason: btn.dataset.r });
             if (window.Store) Store.commit();
             App.toast("已记录流失 · " + btn.dataset.r);
             App.refresh();
           });
         });
         var cx = row.querySelector('[data-act="oc-cancel"]');
         if (cx) cx.addEventListener("click", function () { App.refresh(); });
       });
        var ocClear = root.querySelector('[data-act="oc-clear"]');
        if (ocClear) ocClear.addEventListener("click", function () {
          /* 清除"已成交"：stage 回到标记前的档位（留痕），客户重新回到进行中管道 */
          /* 成交档与"退回到哪一档"都按域取：面料 7 段管道成交=6，退回上一档=5（大货报价） */
          var deal = U.dealOf(b);
          if (b.outcome && b.outcome.status === "won" && b.stage >= deal) {
            var prevSt = b.stage;
            var back = (typeof b.outcome.prevStage === "number") ? b.outcome.prevStage : deal - 1;
            b.stage = Math.min(back, deal - 1);
            b.stageLog = b.stageLog || [];
            b.stageLog.push({ from: prevSt, to: b.stage, at: new Date().toISOString(), why: "清除成交标记", src: "manual" });
            AIevt(b, "stage", { to: Mock.STAGES[b.stage] });
          }
          b.outcome = null;
          b.closeSignal = null;
          if (window.Store) Store.commit();
          App.refresh();
        });
        /* 手动调阶段：进度条上「调整阶段 ▾」→ 六档芯片，任意方向，留痕"手动调整" */
        var stAdj = root.querySelector('[data-act="st-adj"]');
        if (stAdj) stAdj.addEventListener("click", function (e) {
          e.stopPropagation();
          var chips = root.querySelector(".st-chips");
          if (chips) chips.style.display = chips.style.display === "none" ? "" : "none";
        });
        root.querySelectorAll(".st-chip").forEach(function (ch) {
          ch.addEventListener("click", function () {
            var to = Number(ch.dataset.si);
            if (b.outcome) { App.toast("已成交/流失客户：先清除标记再调阶段"); return; }
            if (to === b.stage) {
              var chips2 = root.querySelector(".st-chips");
              if (chips2) chips2.style.display = "none";
              return;
            }
            if (window.U && U.applyStage) {
              if (to > b.stage) U.applyStage(b, to, "手动调整", "manual");
              else {
                var f5 = b.stage;
                b.stage = to;
                b.stageLog = b.stageLog || [];
                b.stageLog.push({ from: f5, to: to, at: new Date().toISOString(), why: "手动调回", src: "manual" });
              }
            } else {
              b.stage = to;
            }
            AIevt(b, "stage", { to: Mock.STAGES[b.stage] });
            if (window.Store) Store.commit();
            App.toast("阶段已设为：" + Mock.STAGES[b.stage]);
            App.refresh();
          });
        });

       if (langSel) langSel.addEventListener("change", function () {
         if (langSel.value) b.msgLang = langSel.value; else delete b.msgLang;
         if (window.Store) Store.commit();
          var tag = root.querySelector("#suggLang");
          if (tag) tag.textContent = (window.Prompts && Prompts.langOf) ? Prompts.langOf(b) : "英语";
           App.toast(langSel.value ? "已设为" + langSel.value + " · AI 将按此语言生成/翻译" : "已恢复按国家自动选择");
        });

      /* 2026-10-17：价格底线卡按 Phil 要求整体移除（暂时用不到）。
         提示词层「铁律C」保留——历史客户若已存过底线值，AI 仍会遵守，作为安全网。 */

      /* 编辑档案：复用新增弹层，预填当前值（2026-10-14 现场需求：姓名/号码等信息可改） */
      var editProf = root.querySelector('[data-act="edit-prof"]');
      if (editProf) editProf.addEventListener("click", function () {
        if (window.BuyerSheet) BuyerSheet.open(b.id);
      });
      var jump = root.querySelector('[data-act="jump"]');
      if (jump) jump.addEventListener("click", function () {
         if (!b.wa) { App.toast("该买家暂无 WhatsApp 号码，先点右上角「✎ 编辑」补全"); return; }
        var ju = waLink(b.wa);
        if (!ju) { App.toast("号码格式不正确，请在档案里补全国际号码（含国家码）"); return; }
        /* 2026-10-22（Phil「客户进不去了」，Chrome 复核）：window.open(_blank) 在 Chrome（尤其安卓）
           默认开后台新标签——屏幕不动，看起来像死按钮。统一改当前窗口导航：可见跳转，返回键回客户页 */
        location.href = ju;
        App.toast("正在打开 WhatsApp → " + b.name);
      });

      var langBtn = root.querySelector('[data-act="lang"]');
      if (langBtn) langBtn.addEventListener("click", function () {
        var wa = root.querySelector(".wa-msgs");
        wa.classList.toggle("zh-on");
        langBtn.classList.toggle("active");
        App.toast(langBtn.classList.contains("active") ? "已开启中文对照" : "已关闭中文对照");
      });

      /* 客户回复速记：保持虚拟对话与真实 WhatsApp 一致 */
      var logIn = root.querySelector("#logBuyer");
      var logBtn = root.querySelector('[data-act="log-buyer"]');
        /* 客户发外语 → 自动补中文对照（译文存进消息里，下次不用再翻）
           2026-10-18（Phil 反馈「依然没看到翻译」）：全程状态可见——
           ① 气泡里立即显示「翻译中…」占位（功能跑没跑，一眼可见）
           ② 失败弹 toast 说原因 + 气泡留「点按重试」标记，不再有任何静默路径
           ③ 失败清 zhBusy 锁，同一条随时可重试 */
        function autoZh(text) {
          /* 2026-10-19（Phil「还是翻译不出来」）：只跳过"纯中文"；中英混合（客户信息表单/带中文标注的消息）也译——
             翻译 SYS 已支持"保留中文、只译外文"。纯中文 = 有中文且外文字母 <10 个 */
          if (!text) return;
          if (/[一-龥]/.test(text) && (text.match(/[A-Za-z]/g) || []).length < 10) return;
          if (!window.LLM || !LLM.configured()) return;
          if (zhBusy[text]) return;
          var target = null;
          for (var i0 = b.messages.length - 1; i0 >= 0; i0--) {
            var m0 = b.messages[i0];
            if (m0.text === text && (!m0.zh || m0.zh === "翻译中…" || m0.zhFail)) { target = m0; break; }
          }
          if (!target) return; /* 锁必须在确认目标之后才加，否则找不到的文本会被永久锁死 */
          zhBusy[text] = 1;
          target.zh = "翻译中…"; target.zhFail = false;
          if (!patchBubble(target)) App.refresh(); /* 占位：只换这一个气泡，不整页重绘 */
          startZh(target);
        }
        /* 2026-10-18（Phil：进客户页"页面不断往上拉+跳动闪烁，十几秒才稳定"）：
           翻译完成/失败只"外科手术"替换对应那一个气泡（重绘前旧逻辑每次都整页
           innerHTML 重建，外层 .screen 还被 smooth 滚回顶部——一次进页最多触发
           6 条补翻译 = 6 次全量重渲染，这就是抖动的全部来源） */
        function patchBubble(m) {
          var wa = root.querySelector("#waMsgs");
          if (!wa) return false;
          var idx = b.messages.indexOf(m);
          if (idx < 0) return false;
          var node = wa.children[idx];
          if (!node) return false;
          var div = document.createElement("div");
          div.innerHTML = bubble(m, idx);
          try { wa.replaceChild(div.firstChild, node); } catch (e) { return false; }
          return true;
        }
         function startZh(m) {
           /* 2026-10-19（Phil「翻译老失败」）：网络瞬断类失败（Load failed 等）先自动重试 1 次再报错——
              翻译是幂等调用，重试无副作用；系统性失败仍走红字+toast */
           function attempt(retries) {
             return LLM.translate(m.text, b).catch(function (e) {
               if (retries > 0) return new Promise(function (res) { setTimeout(function () { res(attempt(retries - 1)); }, 800); });
               throw e;
             });
           }
            return attempt(1).then(function (zh) {
             zh = String(zh || "").trim();
             if (!zh) throw new Error("返回空译文");
            m.zh = zh; m.zhFail = false;
            if (window.Store) Store.commit();
            if (!patchBubble(m)) App.refresh();
          }).catch(function (e) {
            m.zh = ""; m.zhFail = true;
            App.toast("自动翻译失败：" + String((e && e.message) || e).slice(0, 40), 3500);
            if (!patchBubble(m)) App.refresh();
          }).then(function () { zhBusy[m.text] = 0; });
        }

       /* P2：意向信号——客户回复后 AI 静默默估升降并留一句依据（列表点徽章查看）
          v1.2.12「读」：同步存态势研判到 b.lastRead，生成链路（代写/扩充/直译）自动吃到 */
       var _bdMarker = root.querySelector("#waMsgs") || root.firstElementChild;
       function _bdAlive() { return !_bdMarker || _bdMarker.isConnected; }
       function judgeIntent(t) {
         if (!window.LLM || !LLM.configured() || !window.Store) return;
         LLM.readMsg(t, b).then(function (o) {
           if (!o) return;
           if (o.delta) {
             AIevt(b, "intent", { delta: o.delta, reason: o.reason || "" });
             Store.bumpIntent(b.id, o.delta, o.reason || "客户消息信号");
           }
           if (o.posture) {
             b.lastRead = { posture: o.posture, concern: o.concern || "", warm: o.warm || "", evidence: o.evidence || "", at: new Date().toISOString() };
             Store.commit();
           }
           /* 2026-10-22 阶段严格判定：速记路径（记客户/记我发）同样吃 AI 阶段层——
              机械硬信号已在 addMessage 应用，这里与机械取高、单调推进；5 只挂成交信号卡 */
            if (o.stage !== null && o.stage > b.stage && !b.outcome) {
              if (o.stage >= U.dealOf(b)) {
               if (!b.closeSignal) { b.closeSignal = { at: new Date().toISOString(), why: o.stageWhy || "AI 判成交信号", evidence: String(t || "").slice(0, 80), src: "ai" }; Store.commit(); }
             } else if (U.applyStage(b, o.stage, o.stageWhy || "AI 阶段研判", "ai", t)) {
               Store.commit();
             }
           }
           if (!_bdAlive()) return;
           var ae = document.activeElement;
           var typing = ae && (ae.tagName === "TEXTAREA" || ae.tagName === "INPUT") && root.contains(ae) && String(ae.value || "").trim();
           if (!typing) App.refresh();
         }).catch(function () {});
       }
       /* 记一条附图（2026-10-17）：FB 表单截图 / 产品图 / 聊天截图直接记进对话，图随消息一起存、云端同步 */
       var logImgs = []; /* 待记录压缩图 [{d: base64, f: "jpeg"}]，单条最多 3 张 */
       var logImgPrev = root.querySelector("#logImgPrev");
       function logPrevRender() {
         if (!logImgPrev) return;
         if (!logImgs.length) { logImgPrev.style.display = "none"; logImgPrev.innerHTML = ""; return; }
         logImgPrev.style.display = "";
         logImgPrev.innerHTML = logImgs.map(function (im, i) {
           var fmt = String(im.f || "jpeg").replace(/[^a-z0-9]/gi, "") || "jpeg";
           var b64 = String(im.d || "").replace(/[^A-Za-z0-9+/=]/g, "");
           return '<div class="log-prev-it"><img src="data:image/' + fmt + ';base64,' + b64 + '" alt=""/>' +
             '<button class="log-prev-x" data-li="' + i + '" type="button" title="移除这张">✕</button></div>';
         }).join("");
         logImgPrev.querySelectorAll(".log-prev-x").forEach(function (x) {
           x.addEventListener("click", function () { logImgs.splice(+x.getAttribute("data-li"), 1); logPrevRender(); });
         });
       }
       function logImgsBytes() {
         var s = 0;
         logImgs.forEach(function (x) { s += x.d.length; });
         return s;
       }
       function buyerImgsBytes() {
         var s = 0;
         b.messages.forEach(function (m) { (m.imgs || []).forEach(function (im) { s += im.d.length; }); });
         return s;
       }
       function addLogImgs(files) {
         var fs = Array.prototype.slice.call(files || []);
         if (!fs.length) return;
         if (logImgs.length + fs.length > 3) { App.toast("一条最多 3 张，超出的请分条记"); fs = fs.slice(0, Math.max(0, 3 - logImgs.length)); }
         fs.forEach(function (f) {
           if (f.size > 20 * 1048576) { App.toast("「" + f.name + "」太大（单张 ≤20MB）"); return; }
           compressImage(f, function (b64) {
             if (!b64) { App.toast("图片读取失败"); return; }
             if (b64.length > 8 * 1024 * 1024) { App.toast("「" + f.name + "」压缩后仍太大，请裁剪后重选"); return; }
             /* 防云端 data.json 膨胀：单个客户图片总量（含历史记录）≤8MB base64 */
             if (buyerImgsBytes() + logImgsBytes() + b64.length > 8 * 1024 * 1024) {
               App.toast("该客户已存图片较多（上限 8MB），可删掉旧记录里的图再传"); return;
             }
             logImgs.push({ d: b64, f: "jpeg" });
             logPrevRender();
           }, 1280, 0.78);
         });
       }
       var logImgIn = root.querySelector("#logImgs");
       var logImgBtn = root.querySelector('[data-act="log-img"]');
       if (logImgBtn && logImgIn) {
         logImgBtn.addEventListener("click", function () { logImgIn.click(); });
         logImgIn.addEventListener("change", function (e) { addLogImgs(e.target.files); e.target.value = ""; });
       }
         /* 2026-10-18（阶段一 · 反应采集）：我方消息确认「已发」后计时，客户下一条记录到达时记下响应时长（ms）。
            纯后台数据，界面无任何显示、不影响现有流程——L5 小样本学习与信任账本的原料。
            基线口径：最近 N 条已盖 sentAt 的我方消息中，有 reactionMs 的比例=回应率，其均值=平均响应时长 */
          function recordReaction() {
            var ms = b.messages;
            for (var i = ms.length - 2; i >= 0; i--) { /* 从倒数第二条起扫：末尾正是刚记的客户消息 */
              var m = ms[i];
              if (m.from === "buyer") return false; /* 先碰到更早的客户消息 = 该待发项在采集期内无回应，保持原样计入未回 */
              if (m.from === "me" && m.sentAt && !m.reactedAt) {
                m.reactedAt = new Date().toISOString();
                m.reactionMs = Date.now() - new Date(m.sentAt).getTime();
                AIevt(b, "buyer_reaction", { ms: m.reactionMs });
                return true; /* 2026-10-23：只有真的改动了数据才需要调用方补一次落盘 */
              }
            }
            return false;
          }
          function doLogBuyer() {
            var t = logIn && logIn.value.trim();
            if (!t && !logImgs.length) { App.toast("先写客户说的内容，或点 📷 附图"); return; }
            AIevt(b, "reply", { via: "quicklog", text: t });
            /* 2026-10-23：统一走 Store.addMessage——机械阶段扫描对"记客户"同样生效
               （此前直接 push 进消息数组，绕过了扫描：客户说"已付定金"阶段也不动） */
            Store.addMessage(b.id, t, null, { from: "buyer", imgs: logImgs.length ? logImgs.slice() : null });
            if (recordReaction()) Store.commit(); /* 只有反应计时真改动了旧消息才补落盘，避免重复云推送 */
            logImgs = []; logPrevRender();
            App.refresh();
            if (t) { autoZh(t); judgeIntent(t); }
          }
         /* 2026-10-14 现场反馈：业务员在 WhatsApp 自己报了价，但记录里只有客户那句"多少钱"，
            看板就一直显示"他在等你的回复/待报价"。记我发 = 手动补记我方消息，最新一条变我方 → 状态立即翻成"你已回"
            2026-10-23：报价状态改按证据判（已报价/未报价）；记我发同步过阶段扫描——记"已报价 EXW 222"阶段立即进报价档 */
         function doLogMe() {
             var t = logIn && logIn.value.trim();
             if (!t && !logImgs.length) { App.toast("先写你发的内容，或点 📷 附图"); return; }
             AIevt(b, "reply", { via: "quicklog-me", text: t });
             /* 2026-10-18（阶段一）：手动补记=已发出，直接盖发送时间戳。
                2026-10-23：统一走 Store.addMessage（from="me"）——"记我发"从此也触发阶段扫描：
                记「已报价 EXW 222」阶段立即进报价档并留痕（此前绕路直推数组，阶段纹丝不动） */
             Store.addMessage(b.id, t, null, { from: "me", sentAt: new Date().toISOString(), imgs: logImgs.length ? logImgs.slice() : null });
            logImgs = []; logPrevRender();
            App.refresh();
            if (t) autoZh(t); /* 2026-10-18（Phil）：我方发的英文也即时补中文对照，与加载时补翻口径一致 */
          }
       var logMeBtn = root.querySelector('[data-act="log-me"]');
       if (logBtn) logBtn.addEventListener("click", doLogBuyer);
       if (logMeBtn) logMeBtn.addEventListener("click", doLogMe);
       /* 手机端「一键粘贴客户消息 · 秒翻中文 + 出招」：读剪贴板 → 自动拆条去重 → 入档 + 翻译 + 自动出 3 条建议 */
       var qPasteBtn = root.querySelector('[data-act="quick-paste"]');
       if (qPasteBtn) qPasteBtn.addEventListener("click", function () {
         function handlePastedText(raw) {
           raw = String(raw || "").trim();
           if (!raw) { App.toast("剪贴板是空的，先在 WhatsApp 复制客户消息"); return; }
           /* 兼容 WhatsApp 复制带时间戳格式：[10/21, 03:03] Name: 消息 或纯文本 */
           var lines = raw.split(/\r?\n/);
           var parsed = [];
           var waRe = /^\[[^\]]{3,30}\]\s*([^:：]{1,40})[:：]\s*(.+)$/;
           var hasWaFmt = lines.some(function (ln) { return waRe.test(ln.trim()); });
           if (hasWaFmt) {
             lines.forEach(function (ln) {
               var s = ln.trim();
               if (!s) return;
               var m = waRe.exec(s);
               if (m) parsed.push(m[2].trim());
               else if (parsed.length) parsed[parsed.length - 1] += "\n" + s;
               else parsed.push(s);
             });
           } else {
             parsed.push(raw);
           }
           /* 增量去重：对比最近 12 条消息，已存过的不重复入档 */
           var recent = (b.messages || []).slice(-12).map(function (m) {
             return String(m.text || "").replace(/\s+/g, " ").trim().toLowerCase();
           });
           var fresh = parsed.filter(function (t) {
             var norm = t.replace(/\s+/g, " ").trim().toLowerCase();
             return norm && recent.indexOf(norm) < 0;
           });
           if (!fresh.length) {
             App.toast("这条消息已经记录过了，正在直接为你生成建议");
             var rg0 = root.querySelector('[data-act="regen"]');
             if (rg0 && !rg0.disabled && window.LLM && LLM.configured()) rg0.click();
             return;
           }
           fresh.forEach(function (t) {
             AIevt(b, "reply", { via: "quickpaste", text: t });
             Store.addMessage(b.id, t, null, { from: "buyer" });
           });
           if (recordReaction()) Store.commit();
           window._ddAutoRegenId = b.id;
           App.refresh();
           fresh.forEach(function (t) { autoZh(t); });
           judgeIntent(fresh.join("\n"));
           App.toast("已入档 " + fresh.length + " 条新消息 · 正在翻译并生成回复");
         }
         if (navigator.clipboard && navigator.clipboard.readText) {
           navigator.clipboard.readText().then(handlePastedText).catch(function () {
             if (logIn) { logIn.focus(); logIn.scrollIntoView({ behavior: "smooth", block: "center" }); }
             App.toast("系统限制直接读剪贴板：请在下方框里长按粘贴，再点「记客户」", 3500);
           });
         } else {
           if (logIn) { logIn.focus(); logIn.scrollIntoView({ behavior: "smooth", block: "center" }); }
           App.toast("请在下方框里长按粘贴，再点「记客户」", 3000);
         }
       });
       if (window._ddAutoRegenId === b.id) {
         window._ddAutoRegenId = null;
         setTimeout(function () {
           if (!_bdAlive()) return;
           var rgAuto = root.querySelector('[data-act="regen"]');
           if (rgAuto && !rgAuto.disabled && window.LLM && LLM.configured()) rgAuto.click();
         }, 120);
       }
       /* 2026-10-17：记一句改多行框后——Enter 提交（保持快记习惯），Shift+Enter 换行（写完整信息） */
      if (logIn) logIn.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); doLogBuyer(); } });

         /* 页面加载时：给最近缺中文对照的外语消息自动补翻译（客户和我发的都算，最多 6 条，不刷屏）。
            「翻译中…」视为缺失（防极端时序下占位被存进云端后卡死）；zhFail 不自动重翻（持续失败会刷屏），靠气泡里点按重试
            2026-10-18（Phil：进客户页抖动闪烁）：占位一次性批量写入（逐气泡替换、零整页重渲染），
            再并行发起翻译——旧逻辑每条触发一次整页重渲染，进页最多连环重绘 6 次 */
         if (window.LLM && LLM.configured()) {
           /* 2026-10-19：与 autoZh 同口径——只跳过"纯中文"，中英混合也补翻（SYS 已处理"保留中文、只译外文"） */
          var missZh = b.messages.filter(function (m) { return (!m.zh || m.zh === "翻译中…") && !m.zhFail && m.text && !(/[一-龥]/.test(m.text) && (m.text.match(/[A-Za-z]/g) || []).length < 10); }).slice(-6);
           var toStart = [];
           missZh.forEach(function (m) {
             if (zhBusy[m.text]) return;
             zhBusy[m.text] = 1;
             m.zh = "翻译中…"; m.zhFail = false;
             toStart.push(m);
           });
            toStart.forEach(function (m) { patchBubble(m); });
            /* 2026-11-01（Phil「翻译非常慢」）：原 6 条并行打 FC，FC 慢时互相争抢、越并发越慢。
               改 ≤3 并行（一条完成后接下一条）；占位已上面批量写好，UI 无感。 */
            (function runPool(items, limit) {
              var i = 0;
              function next() {
                if (i >= items.length) return;
                startZh(items[i++]).then(next, next);
              }
              for (var k = 0; k < Math.min(limit, items.length); k++) next();
            })(toStart, 3);
          }

       /* 交接确认：✓ 已发 / ✕ 没发 / 任意我方记录可删
          2026-10-18：改事件委托——补翻译现在是气泡级替换 DOM，逐元素绑定会随旧节点丢失 */
       var waMsgsEl = root.querySelector("#waMsgs");
       if (waMsgsEl) waMsgsEl.addEventListener("click", function (e) {
         var el = e.target && e.target.closest ? e.target.closest('[data-act="h-y"],[data-act="h-n"],[data-act="m-del"]') : null;
         if (!el) return;
         var idx = +el.getAttribute("data-idx");
          if (el.getAttribute("data-act") === "h-y") {
            if (b.messages[idx]) { b.messages[idx].status = "sent"; b.messages[idx].sentAt = new Date().toISOString(); /* 2026-10-18（阶段一）：确认已发=反应计时起点 */ AIevt(b, "confirmed", { text: b.messages[idx].text, stage: b.stage }); }
            pendingFuBar = { buyerId: b.id, ts: Date.now() };
          } else {
           /* 埋点：「✕ 没发」＝建议被弃用的负样本，必须先留痕再删；「删除记录」属数据清理，不记 */
           if (el.getAttribute("data-act") === "h-n" && b.messages[idx]) {
             AIevt(b, "rejected", { src: "ai", text: b.messages[idx].text, zh: b.messages[idx].zh, stage: b.stage });
           }
           b.messages.splice(idx, 1);
         }
         if (window.Store) Store.commit();
         App.refresh();
       });

       /* v1.30.0：点完「✓ 已发」后的 1 秒顺手排跟进条 */
       var fuQb = root.querySelector("#fuQuickBar");
       if (fuQb) fuQb.addEventListener("click", function (e) {
         var btn = e.target && e.target.closest ? e.target.closest("[data-fu-d]") : null;
         if (!btn) return;
         var d = parseInt(btn.getAttribute("data-fu-d"), 10);
         pendingFuBar = null;
         if (d >= 0 && window.Store && Store.addFollowup) {
           var actTxt = (b.stage >= Mock.QUOTE_STAGE) ? "跟进报价与下单意向" : "跟进客户回复";
           Store.addFollowup(b.id, actTxt, d);
           App.toast("已排跟进：" + actTxt + "（" + U.dueLabel(d).text + "）");
           App.refresh();
         } else {
           fuQb.remove();
         }
       });

       /* v1.34.0：成交案例一键提炼为个人金句 / 团队共享案例（把销冠经验反哺给 AI） */
       var distillBtn = root.querySelector('[data-act="distill-won"]');
       if (distillBtn) distillBtn.addEventListener("click", function () {
         if (!window.LLM || !LLM.configured()) { App.toast("请先在「设置 → 智能引擎」配置 AI"); return; }
         var msgs = (b.messages || []).slice(-30);
         if (msgs.length < 2) { App.toast("这个客户对话记录太少，至少需要 2 条对话才能提炼"); return; }
         distillBtn.disabled = true;
         var origTxt = distillBtn.textContent;
         distillBtn.textContent = "提炼中…";
         var convoTxt = msgs.map(function (m) {
           return (m.from === "me" ? "卖家" : "客户") + "：" + String(m.text || "").slice(0, 260);
         }).join("\n");
         LLM.chat(
           "你是 B2B 外贸销冠复盘专家。下面是一单真实成交客户的完整聊天记录。请提炼本单的成交关键打法与可复用英文金句，供团队 AI 后续学习。只输出严格 JSON：{\"title\":\"12字内案例标题\",\"summary\":\"本单成交关键打法与破局点（120字内）\",\"quotes\":[\"英文原话 — 中文适用场景（3到5条，必须源自卖家真实发出的句子）\"]}。",
           "客户：" + b.name + "（" + (b.country || "未知") + "，产品：" + (b.product || "") + "，数量：" + (b.qty || "") + "）\n\n" + convoTxt,
           { max_tokens: 1000, temp: 0.3 }
         ).then(function (raw) {
           distillBtn.disabled = false;
           distillBtn.textContent = origTxt;
           var o = null;
           try { o = JSON.parse(raw); } catch (e) {}
           if (!o) { var m = String(raw || "").match(/\{[\s\S]*\}/); if (m) { try { o = JSON.parse(m[0]); } catch (e2) {} } }
           if (!o || (!o.summary && !(o.quotes && o.quotes.length))) throw new Error("提炼结果解析失败");
           var oldM = document.getElementById("distillModalBd");
           if (oldM) oldM.remove();
           var quotes = Array.isArray(o.quotes) ? o.quotes : [];
           var isAdmin = !!(window.Auth && Auth.get() && Auth.get().role === "admin");
           var bd = document.createElement("div");
           bd.id = "distillModalBd";
           bd.className = "sheet-bd";
           bd.innerHTML =
             '<div class="sheet pi-sheet">' +
             '<div class="sl-head"><b>⭐ 成交案例提炼 · ' + escHtml(o.title || b.name) + '</b><button type="button" class="sl-x" data-ds="x">✕</button></div>' +
             '<div class="ds-box"><div class="ds-lbl">成交打法要点</div><div class="ds-txt">' + escHtml(o.summary || "") + '</div></div>' +
             '<div class="ds-box"><div class="ds-lbl">可复用成交金句</div>' +
             quotes.map(function (q) { return '<div class="ds-q">• ' + escHtml(q) + '</div>'; }).join("") +
             '</div>' +
             '<div class="pi-actions">' +
             '<button type="button" class="pi-btn-wa" data-ds="save-me">💾 存入我的话术库</button>' +
             (isAdmin && window.Sync && Sync.enabled() && Sync.sharedUpload ? '<button type="button" class="pi-btn-pdf" data-ds="save-team">🏆 沉淀给全团队 AI</button>' : '<button type="button" class="pi-btn-pdf" data-ds="copy">📋 复制案例</button>') +
             '</div></div>';
           document.body.appendChild(bd);
           var fullDoc = "【成交案例 · " + (o.title || b.name) + "（" + (b.country || "") + "）】\n打法要点：" + (o.summary || "") + "\n\n成交金句：\n" + quotes.map(function (q, i) { return (i + 1) + ". " + q; }).join("\n");
           bd.querySelector('[data-ds="x"]').addEventListener("click", function () { bd.remove(); });
           bd.addEventListener("click", function (e) { if (e.target === bd) bd.remove(); });
           bd.querySelector('[data-ds="save-me"]').addEventListener("click", function () {
             var p = Store.getPersona();
             var addT = "\n\n【成交复盘 · " + (o.title || b.name) + "】\n" + (o.summary || "");
             var addS = "\n\n【成交金句 · " + (o.title || b.name) + "】\n" + quotes.join("\n");
             Store.savePersona((String(p.thoughts || "") + addT).slice(0, 4000), (String(p.scripts || "") + addS).slice(0, 6000));
             bd.remove();
             App.toast("已存入你的个人话术库 · 以后 AI 会自动参考这单打法");
           });
           var teamBtn = bd.querySelector('[data-ds="save-team"]');
           if (teamBtn) teamBtn.addEventListener("click", function () {
             teamBtn.disabled = true;
             teamBtn.textContent = "上传中…";
             var sc = (window.DealDomain && DealDomain.serverScope) ? (DealDomain.serverScope(b.scope) || "all") : (b.scope || "all");
             var docName = "成交案例-" + (o.title || b.name) + ".txt";
             Sync.sharedUpload(docName, fullDoc, null, sc).then(function () {
               bd.remove();
               App.toast("已沉淀为团队共享案例 · 全团队 AI 立即学会这单打法");
             }).catch(function (err) {
               teamBtn.disabled = false;
               teamBtn.textContent = "🏆 沉淀给全团队 AI";
               App.toast("上传失败：" + String((err && err.message) || err).slice(0, 40));
             });
           });
           var cpBtn = bd.querySelector('[data-ds="copy"]');
           if (cpBtn) cpBtn.addEventListener("click", function () {
             copyText(fullDoc);
             bd.remove();
           });
         }).catch(function (err) {
           distillBtn.disabled = false;
           distillBtn.textContent = origTxt;
           App.toast("提炼失败：" + String((err && err.message) || err).slice(0, 40));
         });
       });

       /* v1.30.0：一键生成正式英文报价单 / PI（支持直接复制发 WhatsApp 或导出正式 PDF） */
       var openPiBtn = root.querySelector('[data-act="open-pi"]');
       if (openPiBtn) openPiBtn.addEventListener("click", function () {
         var oldPi = document.getElementById("piModalBd");
         if (oldPi) oldPi.remove();
         var nowD = new Date();
         var ymd = nowD.getFullYear() + String(nowD.getMonth() + 1).padStart(2, "0") + String(nowD.getDate()).padStart(2, "0");
         var piNo = "PI-" + ymd + "-" + String(nowD.getTime()).slice(-4);
         var isFab = !!(window.DealDomain && DealDomain.currentId && DealDomain.currentId() === "functional-fabric");
         var stS = (window.Store && Store.getSettings) ? (Store.getSettings() || {}) : {};
         var seller = stS.name || (window.Auth && Auth.get() && Auth.get().name) || "Sales Team";
         var defProd = (b.product && b.product !== "待确认") ? b.product : (isFab ? "Functional Fabric (Custom Spec)" : "TITAN-X Electric Rideable Suitcase");
         var defQty = (b.qty && b.qty !== "待确认") ? b.qty : (isFab ? "1000 meters" : "100 pcs");
         var numQty = parseFloat(String(defQty).replace(/,/g, "")) || 100;
         var defPrice = (Number(b.amount) > 0 && numQty > 0) ? (Math.round((Number(b.amount) / numQty) * 100) / 100) : (isFab ? "" : "222");
         var bd = document.createElement("div");
         bd.id = "piModalBd";
         bd.className = "sheet-bd";
         bd.innerHTML =
           '<div class="sheet pi-sheet">' +
           '<div class="sl-head"><b>📄 正式英文报价单 / PI</b><button type="button" class="sl-x" data-pi="x">✕</button></div>' +
           '<div class="pi-form">' +
           '<div class="pi-row2"><label>单号<input id="piNo" class="set-inp" value="' + escHtml(piNo) + '"/></label>' +
           '<label>贸易条款<select id="piTerm" class="set-inp"><option value="EXW">EXW</option><option value="FOB">FOB</option><option value="CIF">CIF</option><option value="DDP">DDP</option></select></label></div>' +
           '<label>客户 / 公司<input id="piBuyer" class="set-inp" value="' + escHtml(b.name + (b.company && b.company !== "待确认" ? " / " + b.company : "") + (b.country ? " (" + b.country + ")" : "")) + '"/></label>' +
           '<label>产品型号 / 规格<input id="piProd" class="set-inp" value="' + escHtml(defProd) + '"/></label>' +
           '<div class="pi-row2"><label>数量<input id="piQty" class="set-inp" value="' + escHtml(defQty) + '"/></label>' +
           '<label>单价 (USD)<input id="piPrice" class="set-inp" type="number" step="0.01" placeholder="如 222" value="' + escHtml(String(defPrice)) + '"/></label></div>' +
           '<div class="pi-row2"><label>交期<input id="piLead" class="set-inp" value="15-20 working days"/></label>' +
           '<label>有效期<input id="piValid" class="set-inp" value="15 days"/></label></div>' +
           '<label>付款条款<input id="piPay" class="set-inp" value="30% T/T deposit, 70% balance before shipment"/></label>' +
           '<label>备注（可选）<input id="piNote" class="set-inp" placeholder="如：Custom logo included / OEM carton"/></label>' +
           '</div>' +
           '<div class="pi-total" id="piTotal">总计：请填写单价</div>' +
           '<div class="pi-actions">' +
           '<button type="button" class="pi-btn-wa" data-pi="copy-wa">📋 复制英文发 WhatsApp</button>' +
           '<button type="button" class="pi-btn-pdf" data-pi="pdf">🖼 生成高清报价图 / 分享</button>' +
           '</div>' +
           '<div id="piImgPreview" style="margin-top:10px;text-align:center;display:none"></div>' +
           '</div>';
         document.body.appendChild(bd);
         function gv(id) { var el = bd.querySelector("#" + id); return el ? el.value.trim() : ""; }
         function calcTotal() {
           var q = parseFloat(gv("piQty").replace(/,/g, "")) || 0;
           var p = parseFloat(gv("piPrice")) || 0;
           var tot = q > 0 && p > 0 ? Math.round(q * p * 100) / 100 : 0;
           var el = bd.querySelector("#piTotal");
           if (el) el.textContent = tot > 0 ? ("总金额：USD $" + tot.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : "总金额：填写单价后自动计算";
           return { q: q, p: p, tot: tot };
         }
         calcTotal();
         bd.querySelector("#piQty").addEventListener("input", calcTotal);
         bd.querySelector("#piPrice").addEventListener("input", calcTotal);
         function buildText() {
           var c = calcTotal();
           var totStr = c.tot > 0 ? ("USD $" + c.tot.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : "TBD";
           var pStr = c.p > 0 ? ("USD $" + c.p) : "TBD";
           var lines = [
             "PROFORMA INVOICE / QUOTATION",
             "No.: " + gv("piNo") + " | Date: " + nowD.toISOString().slice(0, 10),
             "Buyer: " + gv("piBuyer"),
             "--------------------------------",
             "Product: " + gv("piProd"),
             "Quantity: " + gv("piQty"),
             "Unit Price (" + gv("piTerm") + "): " + pStr,
             "Total Amount: " + totStr,
             "--------------------------------",
             "Lead Time: " + gv("piLead"),
             "Payment: " + gv("piPay"),
             "Validity: " + gv("piValid")
           ];
           if (gv("piNote")) lines.push("Remarks: " + gv("piNote"));
           lines.push("Prepared by: " + seller);
           return lines.join("\n");
         }
         bd.querySelector('[data-pi="x"]').addEventListener("click", function () { bd.remove(); });
         bd.addEventListener("click", function (e) { if (e.target === bd) bd.remove(); });
         bd.querySelector('[data-pi="copy-wa"]').addEventListener("click", function () {
           var txt = buildText();
           if (navigator.clipboard && navigator.clipboard.writeText) {
             navigator.clipboard.writeText(txt).then(function () {
               App.toast("已复制英文报价单 · 可直接粘贴到 WhatsApp 发送");
             }).catch(function () { App.toast("请手动复制"); });
           } else {
             var ta = document.createElement("textarea");
             ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
             document.body.appendChild(ta); ta.select();
             try { document.execCommand("copy"); App.toast("已复制英文报价单 · 可直接粘贴到 WhatsApp 发送"); } catch (e2) {}
             ta.remove();
           }
           var link = waLink(b.wa, txt);
           if (link) { bd.remove(); location.href = link; }
         });
         bd.querySelector('[data-pi="pdf"]').addEventListener("click", function () {
           var c = calcTotal();
           var totStr = c.tot > 0 ? ("USD $" + c.tot.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : "TBD";
           var pStr = c.p > 0 ? ("USD $" + c.p) : "TBD";
           var cv = document.createElement("canvas");
           cv.width = 1200; cv.height = 1520;
           var ctx2 = cv.getContext("2d");
           ctx2.fillStyle = "#FFFFFF";
           ctx2.fillRect(0, 0, 1200, 1520);
           ctx2.fillStyle = "#1E2A24";
           ctx2.fillRect(0, 0, 1200, 180);
           ctx2.fillStyle = "#EFB530";
           ctx2.fillRect(0, 180, 1200, 8);
           ctx2.fillStyle = "#FFFFFF";
           ctx2.font = "bold 44px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
           ctx2.fillText("PROFORMA INVOICE / QUOTATION", 64, 96);
           ctx2.fillStyle = "#D4DDD8";
           ctx2.font = "24px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
           ctx2.fillText("PI No.: " + gv("piNo") + "   |   Date: " + nowD.toISOString().slice(0, 10) + "   |   Prepared by: " + seller, 64, 146);
           function drawWrap(txt, x, y, maxW, lh) {
             var words = String(txt || "").split(/\s+/), line = "", cy = y;
             for (var wi = 0; wi < words.length; wi++) {
               var test = line ? (line + " " + words[wi]) : words[wi];
               if (ctx2.measureText(test).width > maxW && line) { ctx2.fillText(line, x, cy); line = words[wi]; cy += lh; }
               else line = test;
             }
             if (line) { ctx2.fillText(line, x, cy); cy += lh; }
             return cy;
           }
           ctx2.fillStyle = "#5B645F";
           ctx2.font = "bold 24px -apple-system, sans-serif";
           ctx2.fillText("TO BUYER", 64, 248);
           ctx2.fillStyle = "#1A1A1A";
           ctx2.font = "bold 30px -apple-system, sans-serif";
           var yPos = drawWrap(gv("piBuyer"), 64, 290, 1070, 40);
           if (b.wa) {
             ctx2.fillStyle = "#4A5550";
             ctx2.font = "24px -apple-system, sans-serif";
             ctx2.fillText("WhatsApp: " + b.wa, 64, yPos + 6);
             yPos += 44;
           }
           var ty = Math.max(yPos + 30, 390);
           ctx2.fillStyle = "#F7F4EC";
           ctx2.fillRect(64, ty, 1072, 68);
           ctx2.strokeStyle = "#DCD4C0";
           ctx2.lineWidth = 2;
           ctx2.strokeRect(64, ty, 1072, 68);
           ctx2.fillStyle = "#3A311E";
           ctx2.font = "bold 24px -apple-system, sans-serif";
           ctx2.fillText("Product / Specification", 84, ty + 43);
           ctx2.fillText("Quantity", 560, ty + 43);
           ctx2.fillText("Unit (" + gv("piTerm") + ")", 745, ty + 43);
           ctx2.fillText("Amount", 945, ty + 43);
           var ry = ty + 68;
           ctx2.strokeRect(64, ry, 1072, 180);
           ctx2.fillStyle = "#1A1A1A";
           ctx2.font = "25px -apple-system, sans-serif";
           drawWrap(gv("piProd"), 84, ry + 50, 450, 36);
           ctx2.fillText(gv("piQty"), 560, ry + 50);
           ctx2.fillText(pStr, 745, ry + 50);
           ctx2.font = "bold 26px -apple-system, sans-serif";
           ctx2.fillText(totStr, 945, ry + 50);
           var totY = ry + 245;
           ctx2.fillStyle = "#128A5F";
           ctx2.font = "bold 36px -apple-system, sans-serif";
           ctx2.textAlign = "right";
           ctx2.fillText("TOTAL (" + gv("piTerm") + "):  " + totStr, 1136, totY);
           ctx2.textAlign = "left";
           var tmY = totY + 60;
           ctx2.fillStyle = "#FAF8F3";
           ctx2.fillRect(64, tmY, 1072, 330);
           ctx2.strokeStyle = "#E8DFC8";
           ctx2.strokeRect(64, tmY, 1072, 330);
           ctx2.fillStyle = "#2B1B04";
           ctx2.font = "bold 26px -apple-system, sans-serif";
           ctx2.fillText("TERMS & CONDITIONS", 92, tmY + 52);
           ctx2.fillStyle = "#333333";
           ctx2.font = "24px -apple-system, sans-serif";
           var cy2 = tmY + 100;
           cy2 = drawWrap("• Trade Term: " + gv("piTerm"), 92, cy2, 1010, 38) + 6;
           cy2 = drawWrap("• Lead Time: " + gv("piLead"), 92, cy2, 1010, 38) + 6;
           cy2 = drawWrap("• Payment: " + gv("piPay"), 92, cy2, 1010, 38) + 6;
           cy2 = drawWrap("• Validity: " + gv("piValid"), 92, cy2, 1010, 38) + 6;
           if (gv("piNote")) drawWrap("• Remarks: " + gv("piNote"), 92, cy2, 1010, 38);
           ctx2.fillStyle = "#88918C";
           ctx2.font = "22px -apple-system, sans-serif";
           ctx2.fillText("Thank you for your business! Please confirm this PI to proceed.", 64, 1455);
           var fname = (gv("piNo") || "Quotation").replace(/[^a-zA-Z0-9_-]/g, "_") + ".png";
           var dataUrl = cv.toDataURL("image/png");
           var prev = bd.querySelector("#piImgPreview");
           if (prev) {
             prev.style.display = "";
             prev.innerHTML =
               '<div class="set-note" style="margin-bottom:6px;color:#128A5F">✓ 高清报价图已生成（长按图片可保存，或点下方直接下载）</div>' +
               '<img src="' + dataUrl + '" style="width:100%;border-radius:10px;border:1px solid #E2D9C5"/>' +
               '<a href="' + dataUrl + '" download="' + escHtml(fname) + '" class="pi-btn-pdf" style="display:inline-block;margin-top:8px;text-decoration:none">⬇ 下载高清报价图 (.png)</a>';
           }
           if (cv.toBlob) {
             cv.toBlob(function (bl) {
               if (!bl) return;
               var file = new File([bl], fname, { type: "image/png" });
               if (navigator.canShare && navigator.canShare({ files: [file] })) {
                 navigator.share({ files: [file], title: gv("piNo") }).catch(function () {});
               }
             }, "image/png");
           }
         });
       });

      function scrollDown() {
        var wa = root.querySelector(".wa-msgs");
        wa.scrollTop = wa.scrollHeight;
        var chat = root.querySelector(".wa-chat");
        if (chat && chat.scrollIntoView) chat.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }

       /* 2026-10-18（Phil「我什么都没动，页面自己跳上跳下，很不稳定」）：
          根因 = 任何后台事件（翻译完成/意向完成/同步）都整页重渲染，旧逻辑每次都无条件跳日志底部
          → 用户正在读历史消息时，画面被反复拽到底部。新规则（模块级 _chatPos 跨重渲染共享）：
          · 切到别的买家 / 首次打开页面 → 跳最新消息，并把对话区带入视野
          · 同一买家的后台重渲染 → 恢复重渲染前的滚动位置；只有本来就在底部才吸底 */
       var waTrack = root.querySelector(".wa-msgs");
       if (waTrack) waTrack.addEventListener("scroll", function () {
         _chatPos.top = waTrack.scrollTop;
         _chatPos.atBottom = waTrack.scrollTop + waTrack.clientHeight >= waTrack.scrollHeight - 60;
       }, { passive: true });
        var buyerChanged = (_chatPos.id !== b.id);
        if (buyerChanged) { _chatPos.top = 0; _chatPos.atBottom = true; }
        _chatPos.id = b.id;
        /* 2026-10-18（Phil：进客户页"往上拉+跳动闪烁"）：以 nav() 的 sameScreen 为准——
           进入页面（列表→详情、客户→客户）→ 定位对话区并跳最新消息；
           同页刷新（翻译完成等）→ 位置原样保持，绝不拽动外层滚动 */
        var firstView = !!(window.DDNav && !window.DDNav.same);
        function placeChat() {
          if (myGen !== _bdGen) return; /* 本代渲染已被更新：遗留的 rAF 不得再滚动（旧渲染的回调会把新画面拽乱） */
          var wa = root.querySelector(".wa-msgs");
          if (!wa) return;
          if (firstView || _chatPos.atBottom) wa.scrollTop = wa.scrollHeight;
          else wa.scrollTop = Math.min(_chatPos.top, Math.max(0, wa.scrollHeight - wa.clientHeight));
          if (firstView) {
            var chat = root.querySelector(".wa-chat");
            if (chat && chat.scrollIntoView) chat.scrollIntoView({ behavior: "auto", block: "nearest" });
          }
        }
        requestAnimationFrame(function () { requestAnimationFrame(placeChat); });
       /* 记录里的图片加载完后容器高度变化 → 按同一规则重新定位（不再强制跳底） */
       Array.prototype.forEach.call(root.querySelectorAll(".wa-msgs img"), function (im) {
         if (!im.complete) {
           im.addEventListener("load", placeChat, { once: true });
           im.addEventListener("error", placeChat, { once: true });
         }
       });

       var input = root.querySelector("#msgInput");
       var msgs = root.querySelector("#waMsgs");

       /* 记录里的图片点开放大（2026-10-17），点任意处关闭 */
       var imgView = null;
       function closeImgView() { if (imgView) { imgView.remove(); imgView = null; } }
        /* 2026-10-18：气泡里「翻译失败 · 点按重试」→ 对那条消息重翻 */
        if (msgs) msgs.addEventListener("click", function (e) {
          var rz = e.target && e.target.closest ? e.target.closest('[data-act="zh-retry"]') : null;
          if (!rz) return;
          var rm = b.messages[+rz.getAttribute("data-idx")];
          if (rm && rm.text) autoZh(rm.text);
        });
        if (msgs) msgs.addEventListener("click", function (e) {
          var im = e.target && e.target.closest ? e.target.closest(".msg-img") : null;
          if (!im) return;
         closeImgView();
         var el = document.createElement("div");
         el.className = "img-view";
         var imgEl = document.createElement("img");
         imgEl.src = im.src;
         imgEl.alt = "";
         var hintEl = document.createElement("div");
         hintEl.className = "iv-hint";
         hintEl.textContent = "点任意处关闭";
         el.appendChild(imgEl);
         el.appendChild(hintEl);
         el.addEventListener("click", closeImgView);
         (document.querySelector(".phone") || root).appendChild(el);
         imgView = el;
       });

       function push(msg) {
        /* 2026-10-23：统一走 Store.addMessage（noSave：调用方的 commit 一次性落盘）——
           发 WhatsApp / 编号选项路径的阶段扫描不再被绕过 */
        if (window.Store && Store.addMessage) {
          Store.addMessage(b.id, msg.text, msg.zh, { from: msg.from, time: msg.time, status: msg.status, sentAt: msg.sentAt, imgs: msg.imgs, noSave: true });
        } else {
          b.messages.push(msg);
        }
        if (window.Store) Store.commit();
        var div = document.createElement("div");
        div.innerHTML = bubble(msg, b.messages.length - 1);
        msgs.appendChild(div.firstChild);
        scrollDown();
      }

      /* ===== 过往聊天导入：文字/图片/视频/文件 → 云端 /import 逐份分析 → 预览 → 写入档案（长期记忆） ===== */
      var importPanel = root.querySelector("#importPanel");
      var importStatus = root.querySelector("#importStatus");
      var importPickInfo = root.querySelector("#importPickInfo");
      var importJobs = [];
      var impConvo = [], impFields = {}, impSummaries = [];
      function refreshPickInfo() {
        importPickInfo.textContent = importJobs.length
          ? "已选：" + importJobs.map(function (j) { return (j.kind === "image" ? "图" : j.kind === "video" ? "视频" : "文件") + " " + (j.name || ""); }).join("；")
          : "";
      }
      function b64Of(file, cb) {
        var fr = new FileReader();
        fr.onload = function () { cb(String(fr.result || "").split(",")[1] || ""); };
        fr.onerror = function () { cb(""); };
        fr.readAsDataURL(file);
      }
       /* 图片本地压缩：默认最长边 ≤1600px、JPEG ~82%（导入 OCR 场景）；记一条附图传 1280/0.78 进一步控体积。
          上传体积和视觉模型推理时间大幅下降，聊天截图 OCR 清晰度不受影响；加载/编码失败自动回退原始 base64 */
       function compressImage(file, cb, maxDim, q) {
         maxDim = maxDim || 1600; q = q || 0.82;
         var url = URL.createObjectURL(file);
         var img = new Image();
         function fall() { try { URL.revokeObjectURL(url); } catch (e) {} b64Of(file, function (b) { cb(b, (file.type || "").split("/")[1] || "jpg"); }); }
         img.onload = function () {
           try {
             var MAX = maxDim, w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
             var scale = Math.min(1, MAX / Math.max(w, h));
             var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
             var cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
             cv.getContext("2d").drawImage(img, 0, 0, cw, ch);
             var out = cv.toDataURL("image/jpeg", q).split(",")[1] || "";
            URL.revokeObjectURL(url);
            if (out) { cb(out, "jpg"); return; }
          } catch (e) { /* 编码失败，落到原始 base64 */ }
          fall();
        };
        img.onerror = fall;
        img.src = url;
      }
       function pushFileJob(kind, file, maxBytes) {
         if (!file) return;
         /* 2026-10-14 现场反馈修复：原逻辑按"压缩前原图大小"卡 2MB——iPhone 聊天截图 PNG 普遍 2-4MB，
            含产品图的页面必被拒（这就是"后面两页传不上去"的根因）。
            现在：原图只卡 20MB 安全上限，真正的大小校验放到压缩之后（压完一般只有几百 KB） */
         var rawCap = kind === "image" ? 20 * 1048576 : maxBytes;
         if (file.size > rawCap) { App.toast("「" + file.name + "」太大（≤" + Math.round(rawCap / 1048576) + "MB）"); return; }
         function finish(b64, fmt) {
           if (!b64) { App.toast("文件读取失败"); return; }
           if (b64.length > 8 * 1024 * 1024) { App.toast("「" + file.name + "」压缩后仍太大，请裁剪页面范围后重截"); return; }
           importJobs.push({ kind: kind, data: b64, name: file.name, format: fmt || ((file.type || "").split("/")[1] || "") });
           refreshPickInfo();
         }
         if (kind === "image") compressImage(file, finish);
         else b64Of(file, function (b64) { finish(b64); });
       }
      root.querySelector('[data-act="import"]').addEventListener("click", function () {
        importPanel.style.display = importPanel.style.display === "none" ? "block" : "none";
      });
      root.querySelector('[data-act="pick-img"]').addEventListener("click", function () { root.querySelector("#importImgs").click(); });
      root.querySelector('[data-act="pick-file"]').addEventListener("click", function () { root.querySelector("#importFile").click(); });
      root.querySelector('[data-act="pick-video"]').addEventListener("click", function () { root.querySelector("#importVideo").click(); });
      root.querySelector("#importImgs").addEventListener("change", function (e) {
        var fs = Array.prototype.slice.call(e.target.files || []);
        e.target.value = "";
         if (fs.length > 8) { App.toast("一次最多 8 张，请按时间顺序选；再多请分两次导入"); fs = fs.slice(0, 8); }
        fs.forEach(function (f) { pushFileJob("image", f, 2 * 1048576); });
      });
      root.querySelector("#importFile").addEventListener("change", function (e) {
        var f = e.target.files && e.target.files[0];
        e.target.value = "";
        if (!f) return;
        if (!/\.(txt|md|csv|json)$/i.test(f.name)) { App.toast("只支持 .txt/.md/.csv/.json 文件"); return; }
        pushFileJob("file", f, 3 * 1048576);
      });
      root.querySelector("#importVideo").addEventListener("change", function (e) {
        var f = e.target.files && e.target.files[0];
        e.target.value = "";
        pushFileJob("video", f, 4 * 1048576);
      });
      root.querySelector('[data-act="do-import"]').addEventListener("click", function () {
        var txt = root.querySelector("#importText").value.trim();
        var jobs = importJobs.slice();
        if (txt) jobs.unshift({ kind: "text", data: txt, name: "粘贴文字", format: "" });
        if (!jobs.length) { App.toast("先粘贴聊天文字，或选择图片/文件/视频"); return; }
        var st = Store.getSettings() || {}, c = st.llm || {}, cl = st.cloud || {};
        if (!c.proxyUrl && cl.proxyUrl) c.proxyUrl = cl.proxyUrl;
        var impAu = window.Auth && Auth.get();
        if (!c.proxyUrl || !impAu || !impAu.session) { App.toast("请先登录（设置里配置云代理地址）"); return; }
        var go = root.querySelector("#importGo");
        go.disabled = true;
        impConvo = []; impFields = {}; impSummaries = [];
        /* 多份材料并行分析（原来串行，2 张图 = 2 倍时间）；结果仍按选择顺序合并，保证对话还原不乱序 */
        var total = jobs.length, done = 0;
        importStatus.textContent = "AI 分析中（0/" + total + "）";
        var results = jobs.map(function (j) {
          var label = j.kind === "text" ? "文字" : (j.kind === "video" ? "视频" : j.kind === "image" ? "图片" : "文件");
          function tick() {
            done++;
            importStatus.textContent = "AI 分析中（" + done + "/" + total + "）· 完成 " + label + " " + (j.name || "") + (done < total ? "，其余并行进行中…" : "");
          }
          return fetch(String(c.proxyUrl).replace(/\/+$/, "") + "/import", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-dealdesk-session": impAu.session },
            body: JSON.stringify({ kind: j.kind, data: j.data, name: j.name, format: j.format })
          }).then(function (r) { return r.json(); }).then(function (res) {
            tick();
            if (res.error) return { err: res.error };
            return { ok: true, convo: res.convo || [], fields: res.fields || [], summary: res.summary || "" };
          }).catch(function (e) { tick(); return { err: String(e.message || e) }; });
        });
        Promise.all(results).then(function (outs) {
          go.disabled = false;
          var errs = [];
          outs.forEach(function (o) {
            if (!o) return;
            if (o.err) { errs.push(o.err); return; }
            o.convo.forEach(function (l) { if (l && l.text) impConvo.push({ from: l.from, text: l.text, time: l.time || undefined }); });
            o.fields.forEach(function (f) { if (f && f.k && f.v) impFields[f.k] = f.v; });
            if (o.summary) impSummaries.push(o.summary);
          });
           /* 2026-10-14：部分失败必须显式告知（原来只要有一份成功就静默吞掉错误，用户以为 4 页全导入了） */
           var errLine = errs.length
             ? '<div style="color:#e5484d;margin-top:4px">⚠ ' + errs.length + ' 份材料分析失败：' + escHtml(errs.join("；").slice(0, 150)) + "（失败的截图可单独再传一次）</div>"
             : "";
           if (!impConvo.length && !impSummaries.length) {
             importStatus.textContent = "分析失败：" + (errs.join("；").slice(0, 120) || "没识别到内容，换更清晰的截图或补点文字再试");
             return;
           }
           importStatus.innerHTML =
              '<b style="color:var(--brand-deep)">分析完成，确认存进「' + escHtml(b.name) + "」的档案？</b><br>" +
             "对话还原 " + impConvo.length + " 条" + (Object.keys(impFields).length ? " · 档案要点 " + Object.keys(impFields).length + " 项" : "") + errLine +
            (impSummaries.length ? '<br><span class="mem-text">' + escHtml(impSummaries.join("；").slice(0, 220)) + "…</span>" : "") +
            '<div class="import-row" style="margin-top:8px"><button class="tr-btn" data-act="commit-import" style="flex:1">存入档案（长期记忆）</button><button class="set-btn-inline" data-act="abort-import">取消</button></div>';
        });
      });
      importStatus.addEventListener("click", function (e) {
        var t = e.target && e.target.closest ? e.target.closest("[data-act]") : null;
        if (!t) return;
        var act = t.getAttribute("data-act");
        if (act === "abort-import") { importStatus.innerHTML = ""; }
        if (act === "commit-import") {
          Store.importIntoBuyer(b.id, impConvo, impSummaries.join("；"), Object.keys(impFields).map(function (k) { return { k: k, v: impFields[k] }; }));
          App.toast("已导入：对话 " + impConvo.length + " 条，长期记忆已更新");
          App.refresh();
        }
      });
      /* 直达 WhatsApp（建议卡 / 非中文输入） */
      function openWa(finalText, zh, note) {
        if (!b.wa) { App.toast("该买家暂无 WhatsApp 号码，先点右上角「✎ 编辑」补全"); return false; }
        var su = waLink(b.wa, finalText);
        if (!su) { App.toast("号码格式不正确，无法打开 WhatsApp"); return false; }
        push({ from: "me", text: finalText, time: "刚刚", status: "handed", zh: zh || undefined });
        input.value = "";
        /* 2026-10-22（Phil「客户进不去了」）：push 已 commit；当前窗口导航（Chrome 下 window.open 是后台新标签像死按钮） */
        location.href = su;
        App.toast(note || "已预填到 WhatsApp · 还没发送！你发送后回来点「✓ 已发」，没发/改了点「✕ 没发」");
        return true;
      }
       function sendWa(text, zh) {
         if (!text) return;
         openWa(text, zh);
       }

       /* ===== 2026-10-15 新客话术播放器：按客户产品线取团队剧本，业务员按顺序一步步发 =====
          - 署名自动替换为当前发送人（谁发署谁的名）
          - 进度记在 b.scriptProg（docKey → 已发步数），客户以后忘了参数可随时「重发」某步
          - 只预填到 WhatsApp，实际发送由业务员确认（与「发到 WhatsApp」同一模式） */
         (function loadScriptCard() {
           var box = root.querySelector("#scriptCard");
           if (!box || b.outcome) return;
            var line = b.scope || "all";
             /* 2026-10-21（Phil「要很久才出来 / 退出再进又消失」）：先把本地缓存【同步】画出来，再后台静默刷新——
                永不空窗、永不闪没；连缓存都没有时先渲染"加载中"骨架，也绝不留白 */
             function sigOf(docs) { return (docs || []).map(function (d) { return String(d.key || d.name || "") + ":" + ((d.steps || []).length); }).join("|"); }
             var cachedNow = readCache();
             var cacheSig = cachedNow ? sigOf(cachedNow.docs) : "";
             var shown = false;
             if (cachedNow) { try { onShared({ docs: cachedNow.docs }); shown = true; } catch (e) {} }
             if (!shown) { box.innerHTML = '<div class="card ctx-card" style="margin:12px 16px 0"><div class="ctx-head"><span class="ctx-title">📜 新客话术</span><span class="ctx-hint">加载中…</span></div></div>'; }
             /* 2026-10-18（A7）：60s 缓存——同页刷新（记一笔/确认已发等）不重复请求云端 */
             if (scriptCache.j && scriptCache.key === line && Date.now() - scriptCache.ts < 60000) {
               if (!shown) { try { onShared(scriptCache.j); shown = true; } catch (e) {} }
               return;
             }
            /* 2026-10-21（Phil「新客话术有时有有时没有」）：四条兜底保证"一定有"——
               ① 本地持久缓存（拉过一次就能离线显示）② 拉取失败自动读缓存
               ③ 该产品线没有专属剧本时回退显示全部剧本（带提示）
               ④ 连缓存都没有 → 显示占位卡 + 重试按钮，绝不再静默消失 */
            /* 缓存必须按域分键：共用一个 key 时，同一台设备先看行李箱客户再看面料客户，
               本地缓存会把行李箱剧本先渲染出来（网络没回来就已经显示错了） */
            function cacheKey() {
              var d = (window.DealDomain && DealDomain.currentId && DealDomain.currentId()) || "e-scooter";
              return "dd_scripts_cache_v2:" + d;
            }
            function readCache() { try { var raw = localStorage.getItem(cacheKey()); if (!raw) return null; var o = JSON.parse ? JSON.parse(raw) : null; return (o && o.docs && o.docs.length) ? o : null; } catch (e) { return null; } }
            function writeCache(j) { try { localStorage.setItem(cacheKey(), JSON.stringify({ ts: Date.now(), docs: (j && j.docs) || [] })); } catch (e) {} }
            /* 本域还没有话术时的说明卡（面料域就是这个状态）：说清为什么没有、要什么才有 */
            function renderNoScript() {
              var dn = (window.DealDomain && DealDomain.current()) ? DealDomain.current().name : "本业务线";
              box.innerHTML = '<div class="card ctx-card" style="margin:12px 16px 0">' +
                '<div class="ctx-head"><span class="ctx-title">📜 新客话术</span><span class="ctx-hint">尚未建立</span></div>' +
                '<div class="sp-hint">「' + escHtml(dn) + '」还没有自己的剧本。' +
                '本业务线的话术从 0 开始建：管理员到「设置 → 团队资料 → 话术剧本」上传一套，产品线选本线即可；' +
                '在建立之前这里不会显示其它业务线的剧本——念错了比没有更误事。</div></div>';
            }
            function renderEmpty() {
              box.innerHTML = '<div class="card ctx-card" style="margin:12px 16px 0">' +
                '<div class="ctx-head"><span class="ctx-title">📜 新客话术</span><span class="ctx-hint">没加载到</span></div>' +
                '<div class="sp-hint">⚠ 没拉到团队剧本（网络或登录状态问题）——点下面重试。若一直加载不到，请管理员到「设置 → 团队资料」确认剧本还在。</div>' +
                '<button type="button" class="sp-sendone" data-act="sp-retry">↻ 重新加载话术</button></div>';
              var rt = box.querySelector('[data-act="sp-retry"]');
              if (rt) rt.addEventListener("click", function () { scriptCache = { key: "", ts: 0, j: null }; load(); });
            }
            function useCacheOrEmpty() {
              var c = readCache();
              if (c) { onShared({ docs: c.docs }); return; }
              renderEmpty();
            }
            function load() {
              if (!window.Sync || !Sync.enabled() || !Sync.sharedMeta) { if (!shown) useCacheOrEmpty(); return; }
              Sync.sharedMeta().then(function (j) {
                if (j && j.docs && j.docs.length) {
                  writeCache(j);
                  scriptCache = { key: line, ts: Date.now(), j: j };
                  /* 内容与已显示的一致就不重画——避免"闪一下"的观感 */
                  if (!shown || sigOf(j.docs) !== cacheSig) { onShared(j); shown = true; }
                } else if (!shown) useCacheOrEmpty();
              }).catch(function () { if (!shown) useCacheOrEmpty(); });
            }
          function onShared(j) {
            if (!j) return;
           /* 产品线=通用（或未设）→ 看全部剧本；指定产品线 → 该产品线 + 通用
              2026-11-09 多业务域：先按域切一刀再按产品线切，回退范围只到"本域全部"为止。
              此前面料客户没有专属剧本时，会把《新客话术·六步（Titan X）》整套借过来——
              那比没话术更糟：业务员照着念就是在对面料客户讲电池容量和航空合规 */
            var sel = (window.DealDomain && DealDomain.current() && DealDomain.selectScripts)
              ? DealDomain.selectScripts((j && j.docs) || [], line)
              : null;
            var scripts, scopeFallback = false;
            if (sel) {
              scripts = sel.scripts;
              scopeFallback = sel.fallback;
              /* 本域一套剧本都没有 → 明确说"还没有"，不借用、不空白、不报错 */
              if (sel.noneInDomain) { renderNoScript(); return; }
            } else {
              var allScripts = ((j && j.docs) || []).filter(function (d) {
                return d.type === "script" && d.steps && d.steps.length;
              });
              scripts = allScripts.filter(function (d) {
                return line === "all" || d.scope === "all" || d.scope === line;
              });
              if (!scripts.length && allScripts.length) { scripts = allScripts.slice(); scopeFallback = true; }
            }
            if (!scripts.length) { renderEmpty(); return; }
           var st0 = (window.Store && Store.getSettings) ? (Store.getSettings() || {}) : {};
           var au0 = window.Auth && Auth.get();
           var myName = st0.name || (au0 && au0.name) || "";
           var cf = String(b.name || "").trim().split(/\s+/)[0] || "";
               /* 2026-10-17 话术换版（五步→六步，插入「三 未报价收尾」）：旧 key 进度带进新 key，
                  cap=2 —— 插入点在第 3 步，旧的第 3 步起都是没发过的新内容，✓ 只保留到新第 2 步。
                  当天二次修正换版（标题改回 Phil 指定「未报价收尾」、正文恢复原文弯引号）→ key 98ba0e2f 也视为旧 key，
                  多个旧 key 取 max（不 break），业务员在新版再发任一步后新 key 进度接管。
                  2026-10-28 修复：此表一直停在 10/17 旧映射（目标 31eedc36 已失效）——10/19–10/21 剧本换版
                  （16722a14/f0daad5c → 5c1906c4 → 80d486f0 → ca06b323）迁移全部落空，客户播放器「x/6」被重置为 0。
                  现与 llm.js SCRIPT_KEY_MIGRATION 对齐：9 个历史 key → a2ae39b8（10/29 MOQ 细化换版；此前 10/28 变色款 200 台 → 75ecc8d1）；
                  f47eb318/98ba0e2f cap=2（插入位移），其余 cap=3（第四步文案变，已发一/二/三 步仍算数） */
               var PROG_MIGRATION = { "f47eb318-mvazd29i": { to: "a2ae39b8-mvtdwpnl", cap: 2 }, "98ba0e2f-mvc6rf66": { to: "a2ae39b8-mvtdwpnl", cap: 2 }, "31eedc36-mvc6xdi7": { to: "a2ae39b8-mvtdwpnl", cap: 3 }, "369246e3-mvg5888z": { to: "a2ae39b8-mvtdwpnl", cap: 3 }, "16722a14-mvga8l75": { to: "a2ae39b8-mvtdwpnl", cap: 3 }, "f0daad5c-mvgbye8l": { to: "a2ae39b8-mvtdwpnl", cap: 3 }, "ca06b323-mvj32bx1": { to: "a2ae39b8-mvtdwpnl", cap: 3 }, "e5645418-mvszfxn9": { to: "a2ae39b8-mvtdwpnl", cap: 3 }, "75ecc8d1-mvszghst": { to: "a2ae39b8-mvtdwpnl", cap: 3 } };
             function progOf(d) {
               var prog = b.scriptProg || {};
               var p = Number(prog[d.key] || 0);
               if (!p) {
                 for (var ok in PROG_MIGRATION) {
                   if (PROG_MIGRATION[ok].to === d.key) p = Math.max(p, Math.min(Number(prog[ok] || 0), PROG_MIGRATION[ok].cap));
                 }
               }
               return Math.min(p, d.steps.length);
             }
            /* 2026-10-17 布局（Phil）：每步一行+每步一个发送按钮太占地方 →
               步骤改成横排芯片（每行 3 个，6 步两排刚好），点选一段，底部只有一个「发到 WhatsApp」按钮。
               默认选中第一个未发步骤；发完刷新后自动停在下一段 */
            var sel = null; /* {si: 剧本下标, i: 步骤下标} */
             function renderCard() {
               var total = 0, sent = 0;
               scripts.forEach(function (d) {
                 total += d.steps.length;
                 sent += progOf(d);
               });
              var isNew = (b.messages || []).length < 2;
              if (!sel) {
                for (var a = 0; a < scripts.length && !sel; a++) {
                  var s0 = progOf(scripts[a]);
                  if (s0 < scripts[a].steps.length) sel = { si: a, i: s0 };
                }
              }
              var selSt = sel ? scripts[sel.si] && scripts[sel.si].steps[sel.i] : null;
              /* 2026-10-20（v1.2.7，Phil）：只有一套话术时名称原来不显示（只在多套并存时分行标注）
                 → 单一话术的完整名称直接进卡头，随时可见是哪套剧本 */
              var singleName = (scripts.length === 1 && scripts[0].name) ? scripts[0].name : "新客话术";
              if (scriptFold[b.id] === undefined) {
                /* v1.30.0：话术已全发完，或老客户（已有 ≥4 条消息）默认收起，省手机滑动；点标题随时展开 */
                scriptFold[b.id] = (total > 0 && sent >= total) || (b.messages || []).length >= 4;
              }
              var folded = !!scriptFold[b.id];
              var html = '<div class="card ctx-card' + (folded ? ' card-folded' : '') + '" style="margin:12px 16px 0">' +
                '<div class="ctx-head ctx-toggle" data-act="sp-fold"><span class="ctx-title">📜 ' + escHtml(singleName) + '（' + sent + "/" + total + '）</span>' +
                '<span class="fold-pill">' + (folded ? "展开 ▾" : "收起 ▴") + '</span></div>' +
                 (folded ? "" : (isNew ? '<div class="sp-hint">💡 新客户首谈：按编号顺序一段段发（客户回一段你再发下一段）。署名自动换成你的名字；客户以后问参数，选中对应那步再发即可。</div>' : "")) +
                 (folded ? "" : (scopeFallback ? '<div class="sp-hint">ℹ 该产品线暂无专属剧本，下面是现有剧本，可直接使用（需要专属版本请管理员上传并把产品线设为该线或「通用」）。</div>' : "")) +
                '<div class="sp-body"' + (folded ? ' style="display:none"' : '') + '>';
                scripts.forEach(function (d, si) {
                  var snt = progOf(d);
                 if (scripts.length > 1) html += '<div class="sp-setname">' + escHtml(d.name || "话术 " + (si + 1)) + "</div>";
                  html += '<div class="sp-grid">';
                  d.steps.forEach(function (st, i) {
                    var done = i < snt;
                    var isSel = sel && sel.si === si && sel.i === i;
                    /* 芯片里只放短名：剥掉标题里的中文序号前缀（「三 未报价收尾」→「未报价收尾」），序号用左侧徽章 */
                    var nm = String(st.title || ("第 " + (i + 1) + " 步")).replace(/^[一二三四五六七八九十]+\s*/, "");
                    html += '<button type="button" class="sp-chip' + (done ? " done" : "") + (isSel ? " sel" : "") + '" data-si="' + si + '" data-i="' + i + '">' +
                      '<span class="sp-no">' + (i + 1) + '</span>' +
                      '<span class="sp-name">' + escHtml(nm) + '</span>' +
                      (done ? '<span class="sp-ck">✓</span>' : "") +
                      "</button>";
                  });
                  html += "</div>";
                });
                html += '<button type="button" class="sp-sendone" data-act="sp-send">' +
                  (selSt ? "📤 发到 WhatsApp · 第 " + (sel.i + 1) + " 段" : "📤 发到 WhatsApp") +
                  "</button></div></div>";
               box.innerHTML = html;
               var spFoldEl = box.querySelector('[data-act="sp-fold"]');
               if (spFoldEl) spFoldEl.addEventListener("click", function () {
                 scriptFold[b.id] = !scriptFold[b.id];
                 renderCard();
               });
               box.querySelectorAll(".sp-chip").forEach(function (ch) {
                ch.addEventListener("click", function () {
                  sel = { si: +ch.getAttribute("data-si"), i: +ch.getAttribute("data-i") };
                  renderCard();
                });
              });
               var sendBtn = box.querySelector('[data-act="sp-send"]');
               if (sendBtn) sendBtn.addEventListener("click", function () {
                   if (!sel) return;
                   var si = sel.si, i = sel.i;
                   var d = scripts[si], st = d && d.steps[i];
                   if (!st) return;
                   if (!b.wa) { App.toast("这个客户还没有 WhatsApp 号码，先用上方「编辑」补录再发"); return; }
                   var zh = (window.DocExtract && DocExtract.fillVars) ? DocExtract.fillVars(st.text, cf, myName) : String(st.text || "");
                   function doSend(sendText, zhMirror) {
                     var su = waLink(b.wa, sendText);
                     if (!su) { App.toast("号码格式不对，打不开 WhatsApp，请检查档案里的号码"); return; }
                     /* 2026-10-23：统一走 Store.addMessage（noSave，下方 commit 一次性落盘）——话术步进也过阶段扫描；
                        2026-10-31：发译文时 scanText=中文原文（已报价/EXW 等信号词只存在于中文，扫译文会漏判），
                        zh=中文镜像（时间线上译文下挂原文，业务员随时可对） */
                     Store.addMessage(b.id, sendText, zhMirror, { from: "me", status: "handed", noSave: true, scanText: zh });
                     AIevt(b, "script", { doc: d.key, step: i, title: st.title || "" });
                     b.scriptProg = b.scriptProg || {};
                     b.scriptProg[d.key] = Math.max(Number(b.scriptProg[d.key] || 0), i + 1);
                     if (window.Store) Store.commit();
                     /* 2026-10-22（Phil「客户进不去了」）：commit 已先行；当前窗口导航（Chrome 下 window.open 是后台新标签像死按钮） */
                     location.href = su;
                     App.toast("已打开第 " + (i + 1) + " 步 · 还没发送！发完回来点「✓ 已发」");
                     App.refresh();
                   }
                   /* 2026-10-31（Phil「话术要按语言自动翻译」）：目标语言非中文 → 自动翻译再预填 WhatsApp
                      （语言口径与 AI 回复同源：手动选择优先 / 国家自动）；中文客户或 LLM 未配置走原文 */
                    var lang = (window.Prompts && Prompts.langOf) ? Prompts.langOf(b) : "中文";
                    /* 2026-11-02（Phil「英语就不用翻译了，直接发，其他语言可以翻译」）：英语客户整个跳过话术翻译 LLM——
                       首次 2-5s + FC 排队（11-02 连续语音同源的慢点）从根上切掉，发送即时。
                       护栏：仅当正文非中文（定稿话术即英语）才直发；正文含中文则照旧走翻译路径，绝不把中文静默发给英语客户。 */
                    if (lang === "英语" && !/[一-龥]/.test(zh)) { doSend(zh, null); return; }
                    if (lang === "中文" || !(window.LLM && LLM.translateScript && LLM.configured && LLM.configured())) { doSend(zh, null); return; }
                   var ck = d.key + ":" + i + ":" + lang + ":" + (window.U && U.textHash ? U.textHash(zh) : zh.length);
                   if (scriptTrans[ck] && scriptTrans[ck].t) { doSend(scriptTrans[ck].t, zh); return; }
                   sendBtn.disabled = true;
                   var oldLabel = sendBtn.textContent;
                   sendBtn.textContent = "🌐 正在翻译成" + lang + "…";
                   LLM.translateScript(zh, b).then(function (tr) {
                     scriptTrans[ck] = { t: tr, at: Date.now() };
                     scriptTransSave();
                     doSend(tr, zh);
                   }).catch(function (e) {
                     sendBtn.disabled = false;
                     sendBtn.textContent = oldLabel;
                     App.toast("话术翻译没成功：" + String((e && e.message) || e).slice(0, 30) + "——再点一次重试；或用下方「逐句直译」手动翻", 4000);
                   });
                 });
            }
            renderCard();
          }
            load();
        })();

        /* ===== 2026-10-18 产品照片库改版（Phil 三指令）：
           ① 换成 WA 版整体照 4 张（photos/wa/，旧 Titan X 12 张已删）
           ② 缩略图一排 4 张，尽量省空间
           ③ 发送直达当前客户：openWa 把「照片链接」预填进本客户的 WhatsApp 对话框，
              不用再选客户；保留「分享原图」走 iOS 分享面板（发原生图片/其他 App） */
        (function loadPhotoCard() {
          var box = root.querySelector("#photoCard");
          if (!box || b.outcome || b.scope === "pet") return;
          var pageBase = location.href.split("#")[0].replace(/[^/]*$/, "");
      function onManifest(man) {
                /* 2026-11-09 多业务域：产品照片是 Titan 行李箱素材库，属行李箱域资产。
                   闸门放在这里而不是 fetch 处——fetch、60s 内存缓存、localStorage 兜底三条路径
                   都会汇到 onManifest，只堵 fetch 的话旧缓存照样把照片渲染出来。 */
                if (window.DealDomain && DealDomain.current() && !DealDomain.photoLibrary()) { box.innerHTML = ""; return; }
                var data = man && man.suitcase;
            if (!data || !data.groups || !data.groups.length) { box.innerHTML = ""; return; }
            var flat = [];
             data.groups.forEach(function (g) {
               (g.photos || []).forEach(function (p) {
                 /* 2026-10-21（Phil「照片要很久才出来」）：网格用小缩略图（360px/约13KB），发送仍取原图 */
                 flat.push({
                   label: p.label,
                   file: (data.base || "photos/") + p.file,
                   thumb: (data.base || "photos/") + (p.thumb || ("thumbs/" + p.file)),
                   g: g.title
                 });
               });
             });
            if (!flat.length) { box.innerHTML = ""; return; }
            /* 2026-10-18 v2（Phil）：多选 + 右上角「全选」+ 醒目圈框——
               sel 为索引集合，点照片切换选中，全选框一次框定全部，可一次发给本客户 */
            var sel = photoSel[b.id] || (photoSel[b.id] = {}); /* 2026-10-18（A7）：选中状态跨同页刷新保留 */
            function selItems() {
              var out = [];
              flat.forEach(function (it, n) { if (sel[n]) out.push(it); });
              return out;
            }
            function absUrl(it) { return pageBase + it.file; }
            function renderCard() {
              var cnt = selItems().length;
              var allOn = cnt === flat.length && cnt > 0;
              if (photoFold[b.id] === undefined) {
                /* v1.30.0：已有对话的客户默认收起产品照片，需要发图时点标题 1 秒展开 */
                photoFold[b.id] = (b.messages || []).length >= 1;
              }
              var pFolded = !!photoFold[b.id];
              var html = '<div class="card ctx-card' + (pFolded ? ' card-folded' : '') + '" style="margin:12px 16px 0">' +
                '<div class="ctx-head ctx-toggle" data-act="ph-fold"><span class="ctx-title">📷 ' + escHtml(data.name || "产品照片") + '（' + flat.length + ' 张）</span>' +
                '<span class="ph-head-r">' +
                '<label class="ph-all"' + (pFolded ? ' style="display:none"' : '') + '><input type="checkbox" data-act="ph-all"' + (allOn ? " checked" : "") + "/> 全选</label>" +
                '<span class="fold-pill">' + (pFolded ? "展开 ▾" : "收起 ▴") + '</span></span></div>' +
                '<div class="sp-body"' + (pFolded ? ' style="display:none"' : '') + '>';
              html += '<div class="ph-grid">';
              /* 2026-10-18（A3）：恢复每组小标题（多选改版拍平后两组混在一起分不清）；标题占满整行 */
              var lastG = null;
              flat.forEach(function (it, n) {
                if (data.groups.length > 1 && it.g !== lastG) { html += '<div class="ph-gtitle ph-gtitle-row">' + escHtml(it.g) + '</div>'; lastG = it.g; }
                html += '<button type="button" class="ph-chip' + (sel[n] ? " sel" : "") + '" data-n="' + n + '">' +
                   '<img src="' + it.thumb + '?v=4" loading="lazy" decoding="async" alt=""/>' +
                  '<span class="ph-lb">' + escHtml(it.label) + "</span></button>";
              });
              html += "</div>" +
                '<div class="ph-note">主按钮发<b>原生照片</b>（客户直接看到图）：弹出分享面板后在 WhatsApp 里点一下本客户即发；不想选人可用下方链接方式</div>' +
                '<button type="button" class="ph-sendone" data-act="ph-send">' +
                (cnt ? "📷 发给本客户 · " + cnt + " 张（原生照片）" : "📷 发给本客户（先点照片选中，可多选）") + "</button>" +
                '<button type="button" class="ph-share" data-act="ph-share">发图片链接（免选客户）</button></div></div>';
              box.innerHTML = html;
              var phFoldEl = box.querySelector('[data-act="ph-fold"]');
              if (phFoldEl) phFoldEl.addEventListener("click", function (e) {
                if (e.target && e.target.closest && e.target.closest(".ph-all")) return;
                photoFold[b.id] = !photoFold[b.id];
                renderCard();
              });
              box.querySelectorAll(".ph-chip").forEach(function (ch) {
                ch.addEventListener("click", function () {
                  var n = +ch.getAttribute("data-n");
                  if (sel[n]) delete sel[n]; else sel[n] = true;
                  renderCard();
                });
              });
              box.querySelector('[data-act="ph-all"]').addEventListener("change", function (e) {
                photoSel[b.id] = {}; sel = photoSel[b.id];
                if (e.target.checked) flat.forEach(function (it, n) { sel[n] = true; });
                renderCard();
              });
              /* 2026-10-18 v3（Phil："你发过去的是链接，全部改成照片，客户能直接看到照片"）：
                 主按钮=原生照片（iOS 分享面板，选 WhatsApp 后点一下本客户）；
                 次按钮=图片链接预填（免选客户，但客户看到的是链接） */
              box.querySelector('[data-act="ph-send"]').addEventListener("click", function () {
                var items = selItems();
                if (!items.length) { App.toast("先点照片选中（或点右上角「全选」）"); return; }
                Promise.all(items.map(function (it) {
                  return fetch(it.file + "?v=3").then(function (r) { return r.blob(); }).then(function (bl) {
                    return new File([bl], "WA-" + it.label + ".jpg", { type: "image/jpeg" });
                  });
                })).then(function (files) {
                  if (navigator.canShare && navigator.canShare({ files: files })) {
                    navigator.share({ files: files, title: items.length === 1 ? items[0].label : "产品照片 ×" + items.length }).then(function () {
                      /* 2026-10-18（A4）：原生分享是"已分享"，不是"预填 WhatsApp"——不带待确认按钮 */
                      Store.addMessage(b.id, "📷 已分享照片×" + items.length, null, { from: "me", status: "sent", noSave: true }); /* 2026-10-23：统一走扫描入口 */
                      AIevt(b, "photo", { n: items.length, via: "native-share" });
                      if (window.Store) Store.commit();
                      App.refresh();
                    }).catch(function (e) { if (String((e && e.name) || e) !== "AbortError") App.toast("分享面板没打开，可改用「发图片链接」"); });
                  } else App.toast("这台设备不支持照片分享，请点「发图片链接」");
                }).catch(function () { App.toast("照片没加载出来，请点「发图片链接」"); });
              });
              box.querySelector('[data-act="ph-share"]').addEventListener("click", function () {
                var items = selItems();
                if (!items.length) { App.toast("先点照片选中（或点右上角「全选」）"); return; }
                if (!b.wa) { App.toast("该买家暂无 WhatsApp 号码，先点右上角「✎ 编辑」补全"); return; }
                var msg = items.length === 1
                  ? "📷 " + items[0].label + "\n" + absUrl(items[0])
                  : "📷 产品照片 ×" + items.length + "\n" + items.map(function (it, i) { return (i + 1) + ". " + it.label + " " + absUrl(it); }).join("\n");
                if (openWa(msg, "发了照片链接×" + items.length + "：" + items.map(function (it) { return it.label; }).join("、"))) {
                  AIevt(b, "photo", { n: items.length, via: "wa-link" });
                }
              });
            }
            renderCard();
          }
           /* 2026-10-21（Phil「照片也要很久才出来」）：先本地缓存同步出卡（零等待），再后台刷新；
              连缓存都没有时先出「加载中」骨架，绝不留白；失败自动读缓存 */
           function readPCache() { try { var raw = localStorage.getItem("dd_photos_cache_v1"); if (!raw) return null; var o = JSON.parse(raw); return (o && o.data) ? o : null; } catch (e) { return null; } }
           function writePCache(man) { try { localStorage.setItem("dd_photos_cache_v1", JSON.stringify({ ts: Date.now(), data: man })); } catch (e) {} }
           var pc = readPCache();
           var shownPhoto = false;
           if (pc) { try { onManifest(pc.data); shownPhoto = true; } catch (e) {} }
           if (!shownPhoto) { box.innerHTML = '<div class="card ctx-card" style="margin:12px 16px 0"><div class="ctx-head"><span class="ctx-title">📷 产品照片</span><span class="ctx-hint">加载中…</span></div></div>'; }
           /* 2026-10-18（A7）：60s 缓存——同页刷新不重复请求 photos.json */
           if (photoCache.data && Date.now() - photoCache.ts < 60000) { if (!shownPhoto) onManifest(photoCache.data); return; }
           fetch("photos.json?v=4").then(function (r) { return r.json(); }).then(function (man) {
             photoCache = { ts: Date.now(), data: man };
             writePCache(man);
             onManifest(man);
           }).catch(function () {
             if (shownPhoto) return;
             var pc2 = readPCache();
             if (pc2) { try { onManifest(pc2.data); return; } catch (e) {} }
             box.innerHTML = '<div class="card ctx-card" style="margin:12px 16px 0"><div class="ctx-head"><span class="ctx-title">📷 产品照片</span><span class="ctx-hint">没加载到 · 下拉刷新试试</span></div></div>';
           });
        })();

       /* ① 写大概意图 → AI 按意图扩充（或逐句直译）→ 对话区展示对照 → 再手动跳 WhatsApp */
       var mtMode = "expand"; // expand=按意图扩充 / direct=逐句直译
       var pending = null; // { raw, zh, en, mode, lang, loading }
       function pendingHtml() {
         var loading = pending.loading;
         var isExp = pending.mode === "expand";
          return '<div class="pending">' +
            '<div class="pending-head"><span class="pending-tag">' + (loading ? (isExp ? "AI 正在按意图扩充…" : "AI 正在翻译…") : (isExp ? "① 已扩充 · 确认后发送" : "① 已翻译 · 确认后发送")) + '</span><span class="pending-lang">→ ' + escHtml(pending.lang) + "</span></div>" +
            (loading
              ? '<div class="pending-text pending-loading">' + (isExp ? "正在把你的意图补成一条完整消息…" : "正在把中文改写为符合客户习惯的表达…") + "</div>"
               : (pending.look ? '<div class="pending-look" style="font-size:12px;color:#7d8a6d;padding:2px 0 0;line-height:1.5">👁 它看到了：' + escHtml(pending.look) + "</div>" : "") +
                  (pending.brain ? '<div class="pending-brain" style="font-size:12px;color:#8a7f6d;padding:' + (pending.look ? "0" : "2px") + ' 0 6px;line-height:1.5">🧠 ' + escHtml(pending.brain) + "</div>" : "") +
                 '<div class="pending-text">' + escHtml(pending.en) + "</div>" +
                  (pending.wrongLang ? '<div class="pending-warn">⛔ 语言未生效：' + escHtml(pending.wrongLang) + " · 点「不满意 · 再来一条」重试，或手动改完再发</div>" : "") +
                  (pending.rescuedNote ? '<div class="pending-warn" style="color:#9a7b1f">🔁 ' + escHtml(pending.rescuedNote) + "</div>" : "") +
                  (pending.bloat ? '<div class="pending-warn">📏 ' + escHtml(pending.bloat) + ' · 可能加了原文没有的内容，逐句核对后再发；想完整表达就换「按意图扩充」</div>' : "") +
                  (limitWarn(b, pending.en) ? '<div class="pending-warn">⚠ ' + escHtml(limitWarn(b, pending.en)) + " · 超出你设的底线，需你本人确认后发送</div>" : "") +
                  /* 发送前最后一道：域守卫 + 未验证水印（与 AI 底稿卡同源，见 domainNotes） */
                  domainNotes(b, pending.en, "pending-warn") +
                '<div class="pending-zh">' + (isExp ? "这条消息的意思：" : "你写的中文：") + escHtml(pending.zh) + "</div>" +
               '<div class="pending-btns">' +
               '<button class="p-send" data-act="p-send">发到 WhatsApp</button>' +
               '<button class="p-re" data-act="p-re">不满意 · 再来一条</button>' +
               '<button class="p-x" data-act="p-x">取消</button>' +
               "</div>") +
           "</div>";
       }
       function bindPending() {
         var box = root.querySelector("#pendWrap .pending");
         if (!box) return;
         var s = box.querySelector('[data-act="p-send"]');
         if (s) s.addEventListener("click", function () {
            /* 埋点：raw↔text 配对——业务员自己写的中文原话 vs AI 输出，是个体化风格学习的唯一证据 */
            AIevt(b, "sent", { src: pending.mode === "expand" ? "expand" : "translate", raw: pending.raw, zh: pending.zh, text: pending.en, stage: b.stage });
           if (window.Store) Store.commit();
           if (openWa(pending.en, pending.zh)) { pending = null; renderPending(); }
         });
          var r = box.querySelector('[data-act="p-re"]');
          if (r) r.addEventListener("click", function () { AIevt(b, "regen", { raw: pending.raw, mode: pending.mode, stage: b.stage }); translate(pending.raw); });
          var x = box.querySelector('[data-act="p-x"]');
          if (x) x.addEventListener("click", function () { pending = null; renderPending(); });
       }
      function renderPending() {
        var wrap = root.querySelector("#pendWrap");
        if (!wrap) return;
        wrap.innerHTML = pending ? pendingHtml() : "";
        bindPending();
        if (pending) {
          var el = root.querySelector(".mode-a");
          if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
       /* ① 模式切换：按意图扩充 / 逐句直译 */
       root.querySelectorAll("[data-mt]").forEach(function (btn) {
         btn.addEventListener("click", function () {
           mtMode = btn.getAttribute("data-mt");
           root.querySelectorAll("[data-mt]").forEach(function (x) { x.classList.remove("active"); });
           btn.classList.add("active");

         });
       });

       function translate(t) {
         t = String(t || "").trim();
         if (!t) return;
         if (!window.LLM || !LLM.configured()) { App.toast("请先在设置里配置 AI（智能引擎）"); return; }
         var isExp = mtMode === "expand";
          pending = { raw: t, zh: t, en: "", mode: mtMode, lang: (window.Prompts && Prompts.langOf) ? Prompts.langOf(b) : "英语", wrongLang: "", loading: true };
         renderPending();
          var call = isExp
            ? LLM.expand(t, b)
            : LLM.localize(t, b).then(function (r0) { return typeof r0 === "string" ? { text: r0, zh: t, bloat: "" } : { text: r0.text, zh: t, bloat: String(r0.bloat || "") }; });
         call.then(function (o) {
           var en = String(o.text || "").trim();
           if (!en) throw new Error("结果为空");
             pending.loading = false;
             pending.en = en;
             pending.zh = isExp ? (String(o.zh || "").trim() || t) : t;
              pending.brain = isExp ? String(o.brain || "").trim() : "";
              /* 2026-11-02：「先看后写」骨架字段上卡——吴总一眼核对模型到底看没看上下文（诉求抓错/漏了已给事实） */
              pending.look = isExp ? [o.buyerLast, o.check].map(function (x) { x = String(x || "").trim(); return (x && x !== "无") ? x : ""; }).filter(Boolean).join("｜") : "";
               pending.wrongLang = o.wrongLang ? String(o.wrongLang) : ""; /* F5 语言闸门：重试仍错 → 红字提示，改完再发 */
               pending.rescuedNote = o.rescued ? "原生成语言错误，已自动转" + ((window.Prompts && Prompts.langOf) ? Prompts.langOf(b) : "") + "逐句直译 · 内容与数字未变，核对后发送" : ""; /* v1.28.0 救援通道标记 */
              pending.bloat = isExp ? "" : String(o.bloat || ""); /* F6 膨胀闸门：重试仍胖 → 红字核对提示（Phil 11-03 直译不许扩写） */
            renderPending();
           App.toast(isExp ? "已按你的意图扩充 · 检查满意再点\"发到 WhatsApp\"" : "已翻译 · 检查一下，满意再点\"发到 WhatsApp\"");
         }).catch(function (e) {
           pending = null;
           renderPending();
           App.toast((isExp ? "扩充" : "翻译") + "失败，请重试：" + e.message);
         });
       }
      function doTranslate() {
        var t = input.value.trim();
        if (!t) { App.toast("先在方式①里写一句中文，AI 翻给你看；或去方式②挑一条 AI 代写的"); return; }
        if (!/[一-龥]/.test(t)) { AIevt(b, "sent", { src: "manual", raw: t, text: t, stage: b.stage }); if (window.Store) Store.commit(); sendWa(t); autoZh(t); return; }
        if (!b.wa) { App.toast("该买家暂无 WhatsApp 号码，先点右上角「✎ 编辑」补全"); return; }
        translate(t);
      }

      function suggIndex(container, el) {
        var cards = container.querySelectorAll(".sugg");
        for (var i = 0; i < cards.length; i++) if (cards[i].contains(el)) return i;
        return 0;
      }
      function bindSugg(container) {
        container.querySelectorAll(".sugg-use").forEach(function (btn) {
          btn.addEventListener("click", function () {
            AIevt(b, "sent", { src: "ai", i: suggIndex(container, btn), text: btn.dataset.text, zh: btn.dataset.zh, stage: b.stage });
            if (window.Store) Store.commit();
            sendWa(btn.dataset.text, btn.dataset.zh);
          });
        });
        container.querySelectorAll(".sugg-copy").forEach(function (btn) {
          btn.addEventListener("click", function () {
            AIevt(b, "copy", { i: suggIndex(container, btn), text: btn.dataset.ctext });
            if (window.Store) Store.commit();
            copyText(btn.dataset.ctext);
          });
        });
        container.querySelectorAll(".sugg-bad").forEach(function (btn) {
          btn.addEventListener("click", function () {
            if (btn.disabled) return;
            AIevt(b, "rejected", { src: "ai-card", i: suggIndex(container, btn), text: btn.dataset.btext, zh: btn.dataset.bzh, stage: b.stage });
            if (window.Store) Store.commit();
            btn.disabled = true;
            btn.textContent = "已避坑";
            var card = btn.closest(".sugg");
            if (card) card.classList.add("sugg-rejected");
            App.toast("已记入负样本 · 下次 AI 学习会自动避开这种写法");
          });
        });
      }
      bindSugg(root);

      var regen = root.querySelector('[data-act="regen"]');
      if (regen) regen.addEventListener("click", function () {
        if (!window.LLM || !LLM.configured()) { App.toast("请先在设置里配置 LLM"); return; }
         var wrap = root.querySelector("#suggWrap");
         regen.disabled = true;
         /* 2026-10-14 提速体验：流式打字机预览——AI 边写边显示，不再是干等 20 秒的静止状态 */
         var t0 = Date.now();
         wrap.innerHTML = '<div class="empty" style="padding:14px 0"><div id="regenTimer" style="margin-bottom:6px;color:var(--brand-deep)"><b>AI 正在结合档案、资料与对话写…</b> 0 秒</div><div id="regenLive" class="mem-text" style="max-height:190px;overflow:hidden"></div></div>';
         var timer = setInterval(function () {
           var te = wrap.querySelector("#regenTimer");
           if (te) te.innerHTML = "<b>AI 正在结合档案、资料与对话写…</b> " + Math.floor((Date.now() - t0) / 1000) + " 秒";
         }, 1000);
         LLM.suggest(b, function (full) {
           var lv = wrap.querySelector("#regenLive");
           if (lv) lv.textContent = String(full || "").length > 2200 ? "…" + String(full).slice(-2200) : String(full || "");
         }).then(function (res) {
           clearInterval(timer);
           var list = res && res.list;
          if (!list || !list.length) throw new Error("返回为空");
          var items = list.slice(0, 3);
          var lang = (window.Prompts && Prompts.langOf) ? Prompts.langOf(b) : "英语";
          b.aiSuggests = { lang: lang, at: new Date().toISOString(), items: items };
          if (res.diagnosis && (res.diagnosis.nextGoal || res.diagnosis.blocker || res.diagnosis.move)) {
            b.aiDiag = { at: new Date().toISOString(), nextGoal: res.diagnosis.nextGoal || "", blocker: res.diagnosis.blocker || "", move: res.diagnosis.move || "" };
          }
          AIevt(b, "gen", { stage: Mock.STAGES[b.stage], goal: b.aiDiag ? b.aiDiag.nextGoal : "", texts: items.map(function (s) { return s.text; }) });
           if (window.Store) Store.commit();
            /* v1.2.12「定」可视化：一行大脑解读（姿态→出招→下一步），收起式，点开展开依据 */
            var bb = [];
            if (b.lastRead && b.lastRead.posture) bb.push("他的姿态：" + b.lastRead.posture + (b.lastRead.concern ? " · 在意：" + b.lastRead.concern : ""));
            if (res.diagnosis && res.diagnosis.move) bb.push("这轮出招：" + res.diagnosis.move);
            if (res.diagnosis && res.diagnosis.nextGoal) bb.push("下一步：" + res.diagnosis.nextGoal + (res.diagnosis.blocker && res.diagnosis.blocker !== "无" ? " · 卡点：" + res.diagnosis.blocker : ""));
            var brainHtml = bb.length
              ? '<details style="margin:0 0 8px"><summary style="font-size:12px;color:#8a7f6d;cursor:pointer">🧠 ' + escHtml(bb[0] || "大脑解读") + '</summary><div style="font-size:12px;color:#6b6257;padding:4px 0 2px 14px">' + escHtml(bb.slice(1).join(" ｜ ")) + (b.lastRead && b.lastRead.evidence ? "<br>依据：「" + escHtml(b.lastRead.evidence) + "」" : "") + "</div></details>"
              : "";
            wrap.innerHTML = brainHtml + items.map(function (s) { return suggCard(s, b); }).join("");
           bindSugg(wrap);
           /* 2026-10-18：诊断行与"已存"角标已按 Phil 要求删除（UI 精简），不再回填 */
           if (regen) regen.textContent = "✦ 重新生成";
           var leaked = lang !== "中文" && items.some(function (s) { return (window.LLM && LLM.cjkLeak) ? LLM.cjkLeak(s.text || "", lang) : /[一-龥]/.test(s.text || ""); }); /* v1.25.0：日语汉字不再误报"AI 仍输出了中文" */
          App.toast(leaked ? "注意：AI 仍输出了中文，建议在设置里换成更强模型后重试" : "已生成并保存 · 含谈单诊断");
        }).catch(function (e) {
          if (!_bdAlive()) return;
          App.toast("生成失败：" + e.message);
          App.refresh();
        }).finally(function () { clearInterval(timer); if (regen) regen.disabled = false; });
      });
       /* 2026-10-18（Phil）：「AI 扩充」按钮删除——写完停笔 2 秒自动扩充/直译。
          意图框已是多行 textarea：Enter 换行不再触发提交；上一次还在生成中则不打断 */
        var autoT = null;
        function armAuto(t) {
          autoT = setTimeout(function () {
            if (!_bdAlive()) return;
            if (pending && pending.loading) {
              if (t && /[一-龥]/.test(t)) armAuto(t);
              return;
            }
            /* 仅中文意图自动扩充/直译，避免输入外语停顿 2 秒未经确认误跳 WhatsApp */
            if (input.value.trim() === t && /[一-龥]/.test(t)) doTranslate();
          }, 2000);
        }
        input.addEventListener("input", function () {
          if (autoT) clearTimeout(autoT);
          var t = input.value.trim();
          if (!t) return;
          armAuto(t);
        });

         /* 2026-10-18（A1）：🎤 按住说话统一用修好的 Voice 组件——保温流（每次进页最多弹 1 次 Allow）、
            "按住说话 · 语音转文字"文案、松手后"已停录音"、被禁常驻指引面板、授权弹窗打断诊断。
            本页原有一套独立旧实现（每次按压现取麦克风、"松手结束/识别中…"看着像录音键），已整体移除 */
         var micBtn = root.querySelector("#micBtn");
         if (micBtn && input && window.Voice) {
           Voice.attach(micBtn, input);
         }

      /* 编号选项：客户回数字 → 自动识别 → 上下文沉淀 → 阶段/意向自动推进 */
      root.querySelectorAll(".wa-opt").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var oi = Number(btn.dataset.oi);
          var opt = b.options.items[oi];
          if (!opt) return;
          root.querySelectorAll(".wa-opt").forEach(function (o) { o.classList.add("used"); });
          btn.classList.add("used");
          push({ from: "me", text: b.options.text + "：" + opt.t, time: "刚刚" });
          if (!opt.reply || b._optReplied) return;
          b._optReplied = true;
            setTimeout(function () {
              push({ from: "buyer", text: opt.reply, time: "刚刚" });
              if (window.Store) Store.bumpIntent(b.id, 2, "回答编号选项");
             /* 2026-10-22：原来的盲目 stage++（答什么都升一档）→ 有硬信号证据才推进 */
             var prevStage = b.stage;
             var sig2 = (window.U && U.stageScan) ? U.stageScan(b, opt.reply) : null;
             if (sig2 && sig2.to < U.dealOf(b)) U.applyStage(b, sig2.to, sig2.why, "rule", opt.reply);
             if (b.stage !== prevStage) AIevt(b, "stage", { to: Mock.STAGES[b.stage] });
            AIevt(b, "reply", { via: "option", text: opt.reply });
            autoZh(opt.reply);
            b.context = b.context || [];
            b.context.push({ k: "决策", v: opt.t.replace(/^\d+ · /, "") });
            if (window.Store) Store.commit();
            App.toast("已识别客户应答 → " + opt.note + "（意向/阶段已自动更新）");
            App.go("buyer", b.id);
          }, 1200);
        });
      });

      /* 进页面停在顶部：先看到客户名字/号码和 WhatsApp 对话框 */
    }
  };
})();
