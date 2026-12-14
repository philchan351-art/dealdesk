/* ===== 页面：首页 · 数据看板 ===== */
(function () {
  "use strict";
  window.Screens = window.Screens || {};

  /* ===== ② 风格自动学习：原话配对（raw=业务员自己写的中文意图，text=实际发给客户的英文）攒够后，
     一键让 AI 从中提炼「谈单思路 + 常用话术」存进 persona（云端按账号隔离），
     之后所有 AI 生成自动贴近本人风格；结果在 设置→我的思路与话术 里可看可改 ===== */
  var AUTO_MARK = "【AI 自动学习";
  var MANUAL_MARK = "【本人补充】";

  function collectPairs() {
    var pairs = [], seen = {};
    U.visibleBuyers().forEach(function (b) {
      (b.aiEvents || []).forEach(function (e) {
        if (e.t !== "sent" || !e.raw) return;
        var k = String(e.raw) + "" + String(e.text || "");
        if (seen[k]) return;
        seen[k] = 1;
        pairs.push(e);
      });
    });
    return pairs.slice(-60);
  }

  function parseObj(t) {
    try { return JSON.parse(t); } catch (e) {}
    var m = String(t).match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
    return null;
  }

  /* 合并旧 persona：剥掉上一轮的自动学习块，只保留手写部分拼在后面 */
  function mergeOld(old) {
    old = String(old || "");
    var iSup = old.indexOf(MANUAL_MARK);
    var iAuto = old.indexOf(AUTO_MARK);
    if (iSup >= 0) return old.slice(iSup + MANUAL_MARK.length).trim();
    if (iAuto >= 0) return "";
    return old.trim();
  }

  function runLearn(btn) {
    var pairs = collectPairs();
    if (pairs.length < 30) { App.toast("还差 " + (30 - pairs.length) + " 条原话配对才够学习门槛"); return; }
    btn.disabled = true;
    btn.textContent = "学习中…（约 10 秒）";
    var lines = pairs.map(function (e, i) {
      return (i + 1) + ". 我的原话（中文意图）：" + String(e.raw).slice(0, 120) + "\n   实际发给客户：" + String(e.text || "").slice(0, 220);
    }).join("\n");
    LLM.chat(
      "你是外贸业务员风格分析师。下面是一批真实记录，每条=「我的原话」（业务员自己写的中文意图）+「实际发给客户」（最终被业务员接受并发出的英文消息）。请提炼这位业务员的谈单思路和他真实常用的话术，供 AI 以后模仿他的风格。只输出严格 JSON：{\"thoughts\":\"...\",\"scripts\":\"...\"}。要求：thoughts 300 字以内，写他的谈单节奏与习惯（先做什么、后做什么、怎么推进）；scripts 600 字以内，从「实际发给客户」里摘取他常用的开头、报价、催单、跟进句式，贴近原文，禁止编造他没出现过的说法。",
      lines,
      { max_tokens: 1200, temp: 0.3 }
    ).then(function (t) {
      var o = parseObj(t);
      if (!o || (!o.thoughts && !o.scripts)) throw new Error("学习结果无法解析");
      var p = Store.getPersona();
      var date = new Date().toLocaleDateString("zh-CN");
      var autoT = AUTO_MARK + " · " + date + "】\n" + String(o.thoughts || "").trim();
      var autoS = AUTO_MARK + " · " + date + "】\n" + String(o.scripts || "").trim();
      var manualT = mergeOld(p.thoughts), manualS = mergeOld(p.scripts);
      var newT = autoT + (manualT ? "\n\n" + MANUAL_MARK + "\n" + manualT : "");
      var newS = autoS + (manualS ? "\n\n" + MANUAL_MARK + "\n" + manualS : "");
      Store.savePersona(newT.slice(0, 4000), newS.slice(0, 6000));
      App.toast("已学会你的风格 · 以后 AI 都按你的方式说话（设置里可改）");
      App.refresh();
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = "✦ 开始风格自动学习";
      App.toast("学习失败：" + String((err && err.message) || err).slice(0, 40));
    });
  }

  window.Screens.home = {
    title: "谈单看板",

    render: function () {
      /* 2026-10-14：下线全部示例数字（Mock.kpis / Mock.week）——看板指标一律由真实客户数据实时计算 */
      /* 2026-11-09 多业务域：看板只算本域客户与本域跟进（面料业务员看不到行李箱数字） */
      var buyers = U.visibleBuyers(), followups = (window.Store && Store.domainFollowups) ? Store.domainFollowups() : Mock.followups;
      var DEAL = Mock.DEAL_STAGE, QS = Mock.QUOTE_STAGE, NS = Mock.NEGOTIATION_STAGE;
      var now = new Date(), DAY = 86400000;
      /* 2026-10-22（阶段判定严格化）："进行中"= 未成交且未流失——已标结果的客户不再混进管道/待回复 */
      var open = buyers.filter(function (b) { return b.stage < DEAL && !b.outcome; });
      var neg = open.filter(function (b) { return b.stage === NS; }).length;
      var qte = open.filter(function (b) { return b.stage === QS; }).length;
      var waiting = open.filter(function (b) {
        var ms = b.messages || [];
        return ms.length && ms[ms.length - 1].from === "buyer";
      }).length;
      var ym = now.getFullYear() + "-" + (now.getMonth() < 9 ? "0" : "") + (now.getMonth() + 1);
      var wonMonth = buyers.filter(function (b) {
        return b.outcome && b.outcome.status === "won" && String(b.outcome.at || "").indexOf(ym) === 0;
      });
      var wonAmt = wonMonth.reduce(function (s, b) { return s + (Number(b.amount) || 0); }, 0);
      var labels = [], values = [], weekIds = {};
      for (var i = 6; i >= 0; i--) {
        var d = new Date(now.getTime() - i * DAY);
        labels.push((d.getMonth() + 1) + "/" + d.getDate());
        var s0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        values.push(0);
        buyers.forEach(function (b) {
          var t = Date.parse(b.updatedAt || "");
          if (t >= s0 && t < s0 + DAY) { values[6 - i]++; weekIds[b.id] = 1; }
        });
      }
      var weekN = Object.keys(weekIds).length;
      var W = { labels: labels, values: values, todayIdx: 6 };
      var K = [
        { label: "客户总数", value: buyers.length, sub: weekN + " 位本周有动态" },
        { label: "待我回复", value: waiting, sub: waiting ? "点一下看这些客户 ›" : "都已跟到位，赞", act: "goto-waiting" },
        { label: "进行中谈单", value: open.length, sub: neg + " 笔谈判 · " + qte + " 笔报价" },
        { label: "本月成交", value: wonMonth.length, sub: wonAmt > 0 ? "金额 $" + wonAmt.toLocaleString() : "成交后在客户页标记" }
      ];

      var dist = [
        { label: "A · 高意向 (80+)", color: "#128A5F", value: buyers.filter(function (b) { return U.grade(b.intent) === "A"; }).length },
        { label: "B · 中意向 (55+)", color: "#C77F1B", value: buyers.filter(function (b) { return U.grade(b.intent) === "B"; }).length },
        { label: "C · 低意向", color: "#8A968F", value: buyers.filter(function (b) { return U.grade(b.intent) === "C"; }).length }
      ];

      /* 2026-10-22（Phil）：按有效天数（dueDate 逐日滚动）判断"今天/逾期"，静态 dueIn 不再参与 */
      var due = followups
        .filter(function (f) { return U.followDays(f) <= 0 && !f.done && Mock.getBuyer(f.buyerId); })
        .sort(function (a, b) { return U.followDays(a) - U.followDays(b); })
        .slice(0, 3);

      var overdueCnt = followups.filter(function (f) { return U.followDays(f) < 0 && !f.done && Mock.getBuyer(f.buyerId); }).length;

      var kpiHtml = K.map(function (k) {
        return '<div class="card kpi' + (k.act ? " kpi-tap" : "") + '"' + (k.act ? ' data-act="' + k.act + '"' : "") + ">" +
          '<div class="kpi-label">' + k.label + "</div>" +
          '<div class="kpi-value" data-count="' + k.value + '" data-prefix="' + (k.prefix || "") + '" data-suffix="' + (k.suffix || "") + '">0</div>' +
          (k.delta ? '<div class="kpi-delta up">' + k.delta + "</div>" : '<div class="kpi-delta sub">' + (k.sub || "") + "</div>") +
          "</div>";
      }).join("");

      var dueHtml = due.map(function (f) {
        var b = Mock.getBuyer(f.buyerId);
        return '<div class="row-item" data-id="' + b.id + '">' + U.avatar(b) +
          '<div class="row-main"><b>' + escHtml(f.action) + '</b><div class="row-sub">' + escHtml(b.name) + " · " + Mock.STAGES[b.stage] + "</div></div>" +
          U.dueBadge(U.followDays(f)) + "</div>";
      }).join("") || '<div class="empty">太棒了，暂无逾期或今日跟进</div>';

      var now = new Date();
      var hour = now.getHours();
      var greet = hour < 11 ? "早上好" : hour < 13 ? "中午好" : hour < 18 ? "下午好" : "晚上好";
      var dStr = (now.getMonth() + 1) + "月" + now.getDate() + "日 " + ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][now.getDay()];
      var myName = (Store.getSettings() || {}).name || "Cherry";
      /* AI 学习进度：统计本账号真实消息里的原话配对（sent 且带 raw），用于提示离 ②/④ 的门槛还差多少 */
      var learned = U.visibleBuyers().reduce(function (s, b) { return s + (b.aiEvents || []).filter(function (e) { return e.t === "sent" && e.raw; }).length; }, 0);
      var pNow = (window.Store && Store.getPersona) ? Store.getPersona() : null;
      var trained = !!(pNow && pNow.updated && String(pNow.thoughts || "").indexOf(AUTO_MARK) >= 0);
      var llmOn = !!(window.LLM && LLM.configured());
      var bannerBase = '<div style="margin:0 16px 12px;padding:10px 12px;border-radius:10px;background:#EAF5F0;border:1px solid #CDE7DC;color:#0F5138;font-size:13px;line-height:1.5">';
       var learnHtml;
       /* 2026-10-18（B6）：一行说清状态，长说明收进设置页 */
       if (!llmOn) {
         learnHtml = bannerBase + "<b>AI 学习</b> · 先在「设置 → 智能引擎」配置 AI，再攒原话配对学你的风格</div>";
       } else if (learned < 30) {
         learnHtml = bannerBase + "<b>AI 学习</b> · 原话配对 <b>" + learned + "</b>/30 · 攒法：写中文意图 → AI 扩充 → 发送（详见设置）</div>";
       } else {
         var btnLabel = trained ? "再学一次（用新消息刷新）" : "✦ 开始风格自动学习";
         learnHtml = bannerBase + "<b>AI 学习</b> · " + (trained ? "已学会你的风格（累计 <b>" + learned + "</b> 对）" : "已攒够 <b>" + learned + "</b> 对") +
           '<div style="margin-top:6px"><button type="button" data-act="start-learn" style="background:#0E5E4A;color:#fff;border:0;border-radius:999px;padding:6px 14px;font-size:12.5px;font-weight:700">' + btnLabel +
           '</button></div></div>';
       }
      var isAdmin = !!(window.Auth && Auth.get() && Auth.get().role === "admin");
      return UI.topbar(greet + "，" + escHtml(myName), dStr + " · " + due.length + " 笔跟进待处理，其中 " + overdueCnt + " 笔已逾期", UI.bell + UI.gear) +
        '<div class="kpis stagger">' + kpiHtml + "</div>" +
        learnHtml +
        (isAdmin ? '<div id="teamOverviewBox"></div>' : "") +
         '<div class="home-row stagger">' +
         (buyers.length
           ? '<div class="card chart-card"><div class="chart-head"><b>近 7 日活跃客户</b><span>合计 ' + U.sum(W.values) + " 人次</span></div>" +
             U.barChart(W.values, W.labels, W.todayIdx) + "</div>"
           : '<div class="card chart-card"><div class="chart-head"><b>还没有客户</b></div><div class="empty" style="padding:18px 0">去「买家」页点 ＋ 新增第一位客户；<br>或在客户详情里「导入过往聊天」，AI 自动建档</div></div>') +
        '<div class="card donut-card"><div class="chart-head"><b>意向分布</b></div>' +
           U.donut(dist) +
           /* 2026-10-22（Phil：「意向分布是谁，哪个客户」）：点某档 → 买家页对应 A/B/C 筛选，直接看名单 */
           '<div class="legend">' + dist.map(function (d) {
             return "<div class='lg-tap' data-grade='" + d.label.charAt(0) + "' title='点一下看这批客户'><i style='background:" + d.color + "'></i>" + d.label + "<b>" + d.value + "</b><span class='lg-go'>›</span></div>";
           }).join("") + "</div>" +
        "</div>" +
        "</div>" +
         '<div class="sec-title"><h2>今日待跟进</h2><span class="sec-more" data-act="goto-followup">全部跟进 ›</span></div>' +
        '<div class="stagger">' + dueHtml + "</div>";
    },

    init: function (param, root) {
      var skipAnim = !!(window.DDNav && window.DDNav.same);
      if (skipAnim) {
        root.querySelectorAll(".stagger").forEach(function (el) { el.classList.remove("stagger"); });
      }
      root.querySelectorAll("[data-count]").forEach(function (el) {
        var val = Number(el.dataset.count) || 0;
        if (skipAnim) {
          el.textContent = (el.dataset.prefix || "") + val.toLocaleString("en-US") + (el.dataset.suffix || "");
        } else {
          U.countUp(el, val, { prefix: el.dataset.prefix || "", suffix: el.dataset.suffix || "" });
        }
      });
      root.querySelectorAll(".row-item[data-id]").forEach(function (el) {
        el.addEventListener("click", function () { App.go("buyer", el.dataset.id); });
      });
      root.querySelectorAll('[data-act="goto-followup"]').forEach(function (el) {
        el.addEventListener("click", function () { App.go("followup"); });
      });
      /* 2026-10-21（Phil）：「待我回复」卡片 → 买家列表「待回复」筛选（同一口径） */
      var wtap = root.querySelector('.kpi-tap[data-act="goto-waiting"]');
      if (wtap) wtap.addEventListener("click", function () { App.go("buyers", "waiting"); });
      /* 2026-10-22（Phil）：意向分布图例 → 买家页 A/B/C 筛选，看清"这一档都是谁" */
      root.querySelectorAll(".lg-tap").forEach(function (el) {
        el.addEventListener("click", function () { App.go("buyers", el.dataset.grade); });
      });
      var learnBtn = root.querySelector('[data-act="start-learn"]');
      if (learnBtn) learnBtn.addEventListener("click", function () { runLearn(learnBtn); });
      var gear = root.querySelector('[data-act="settings"]');
      if (gear) gear.addEventListener("click", function () { App.go("settings"); });

      /* v1.31.0：老板团队总览看板（仅管理员可见；自动适配服务端新版 /admin/team-summary，未部署时平滑降级到 /admin/users） */
      var teamBox = root.querySelector("#teamOverviewBox");
      if (teamBox && window.Sync && Sync.enabled()) {
        function renderTeam(data, isBasic) {
          if (!teamBox.isConnected) return;
          var members = (data && data.members) || [];
          var t = (data && data.totals) || null;
          var conflicts = (data && data.conflicts) || [];
          var head = '<div class="tm-head"><span class="tm-title">👑 老板团队总览（' + members.length + ' 人）</span>' +
            '<button type="button" class="tm-ref" data-act="tm-refresh">↻ 刷新</button></div>';
          var kpiRow = t ? (
            '<div class="tm-kpis">' +
            '<div class="tm-k"><b>' + t.buyers + '</b><span>团队客户</span></div>' +
            '<div class="tm-k' + (t.waiting > 0 ? ' tm-hot' : '') + '"><b>' + t.waiting + '</b><span>待回复</span></div>' +
            '<div class="tm-k' + (t.overdue > 0 ? ' tm-warn' : '') + '"><b>' + t.overdue + '</b><span>已逾期</span></div>' +
            '<div class="tm-k"><b>' + (t.wonAmt > 0 ? ("$" + Math.round(t.wonAmt).toLocaleString("en-US")) : (t.wonMonth + " 单")) + '</b><span>本月成交</span></div>' +
            '</div>'
          ) : "";
          var confHtml = conflicts.length ? (
            '<div class="tm-conf"><b>⚠ 跨账号撞单预警（' + conflicts.length + ' 个重复号码）</b>' +
            conflicts.slice(0, 5).map(function (c) {
              return '<div class="tm-conf-row">' + escHtml(c.wa) + '：' +
                c.hits.map(function (h) { return escHtml(h.rep + "（" + h.name + "）"); }).join(" / ") + '</div>';
            }).join("") + '</div>'
          ) : "";
          var rows = members.map(function (m) {
            var meta = isBasic
              ? ('<span>客户 <b>' + (m.buyers || 0) + '</b></span>')
              : ('<span>客 <b>' + m.buyers + '</b></span>' +
                 '<span class="' + (m.waiting > 0 ? 'tm-b-hot' : '') + '">待回 <b>' + m.waiting + '</b></span>' +
                 '<span class="' + (m.overdue > 0 ? 'tm-b-warn' : '') + '">逾期 <b>' + m.overdue + '</b></span>' +
                 '<span>成 <b>' + (m.wonAmt > 0 ? ("$" + Math.round(m.wonAmt).toLocaleString("en-US")) : m.wonMonth) + '</b></span>');
            return '<div class="tm-row' + (m.disabled ? ' tm-dis' : '') + '">' +
              '<div class="tm-who"><b>' + escHtml(m.name) + '</b>' +
              (m.role === "admin" ? '<span class="tm-tag">管</span>' : '') +
              (m.disabled ? '<span class="tm-tag tm-tag-dis">停用</span>' : '') + '</div>' +
              '<div class="tm-nums">' + meta + '</div></div>';
          }).join("") || '<div class="empty" style="padding:10px 0">暂无团队成员数据</div>';
          var note = isBasic ? '<div class="tm-note">当前显示基础成员数；服务端更新后将自动展示待回复、逾期跟进与跨账号撞单预警</div>' : '';
          teamBox.innerHTML = '<div class="card tm-card">' + head + kpiRow + confHtml + '<div class="tm-list">' + rows + '</div>' + note + '</div>';
          var rbtn = teamBox.querySelector('[data-act="tm-refresh"]');
          if (rbtn) rbtn.addEventListener("click", function () { loadTeam(true); });
        }
        function loadTeam(forceToast) {
          teamBox.innerHTML = '<div class="card tm-card"><div class="tm-head"><span class="tm-title">👑 老板团队总览</span><span class="tm-note" style="margin:0">加载中…</span></div></div>';
          Sync.adminTeamSummary().then(function (j) {
            renderTeam(j, false);
            if (forceToast) App.toast("团队总览已刷新");
          }).catch(function () {
            Sync.adminUsers().then(function (u) {
              var list = (u && u.users) || [];
              renderTeam({ members: list }, true);
              if (forceToast) App.toast("团队名单已刷新");
            }).catch(function () {
              if (teamBox.isConnected) teamBox.innerHTML = "";
            });
          });
        }
        loadTeam(false);
      }
    }
  };
})();
