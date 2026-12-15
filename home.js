/* ===== 页面：首页 · 数据看板 ===== */
(function () {
  "use strict";
  window.Screens = window.Screens || {};

  /* ===== ② 风格自动学习：原话配对（raw=业务员自己写的中文意图，text=实际发给客户的英文）攒够后，
     一键让 AI 从中提炼「谈单思路 + 常用话术」存进 persona（云端按账号隔离），
     之后所有 AI 生成自动贴近本人风格；结果在 设置→我的思路与话术 里可看可改 ===== */
  var AUTO_MARK = "【AI 自动学习";
  var MANUAL_MARK = "【本人补充】";
  var MIN_LEARN = 15;
  var LEARN_CNT_KEY = "dd_learn_cnt_v1";

  /* v1.33.0 全量 AI 学习闭环：收集方式①原话配对 + 方式②采纳/确认/记我发 + 负样本弃稿（✕没发 / 👎） */
  function collectLearningData() {
    var expandPairs = [], adopted = [], rejected = [];
    var seenExp = {}, seenAd = {}, seenRej = {};
    U.visibleBuyers().forEach(function (b) {
      (b.aiEvents || []).forEach(function (e) {
        if (!e) return;
        var txt = String(e.text || "").trim();
        if (e.t === "sent" && e.raw && txt) {
          var k1 = String(e.raw).trim() + "||" + txt;
          if (!seenExp[k1]) { seenExp[k1] = 1; seenAd[txt] = 1; expandPairs.push({ raw: String(e.raw).trim(), text: txt }); }
        } else if ((e.t === "sent" && e.src === "ai" && txt) || (e.t === "confirmed" && txt) || (e.t === "reply" && e.via === "quicklog-me" && txt)) {
          if (!seenAd[txt]) { seenAd[txt] = 1; adopted.push({ text: txt, zh: String(e.zh || "").trim() }); }
        } else if (e.t === "rejected" && txt) {
          if (!seenRej[txt]) { seenRej[txt] = 1; rejected.push({ text: txt, zh: String(e.zh || "").trim() }); }
        }
      });
    });
    expandPairs = expandPairs.slice(-40);
    adopted = adopted.slice(-40);
    rejected = rejected.slice(-30);
    var pos = expandPairs.length + adopted.length;
    var neg = rejected.length;
    return { expandPairs: expandPairs, adopted: adopted, rejected: rejected, pos: pos, neg: neg, total: pos + neg };
  }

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
    var d = collectLearningData();
    if (d.total < MIN_LEARN) { App.toast("还差 " + (MIN_LEARN - d.total) + " 条实战反馈（发消息或点👎避坑都算）才够学习门槛"); return; }
    btn.disabled = true;
    btn.textContent = "深度学习中…（约 12 秒）";
    var blocks = [];
    if (d.expandPairs.length) {
      blocks.push("【一、业务员中文意图 → 实际发送（核心偏好）】\n" + d.expandPairs.map(function (e, i) {
        return (i + 1) + ". 意图：" + e.raw.slice(0, 100) + "\n   实发：" + e.text.slice(0, 200);
      }).join("\n"));
    }
    if (d.adopted.length) {
      blocks.push("【二、业务员采纳或亲手发出的回复（认可的表达风格）】\n" + d.adopted.map(function (e, i) {
        return (i + 1) + ". " + e.text.slice(0, 200);
      }).join("\n"));
    }
    if (d.rejected.length) {
      blocks.push("【三、业务员明确弃用的回复（负样本·绝对不喜欢/不要这样写）】\n" + d.rejected.map(function (e, i) {
        return (i + 1) + ". " + e.text.slice(0, 200);
      }).join("\n"));
    }
    LLM.chat(
      "你是顶级 B2B 外贸业务员风格分析师。下面是一位业务员的真实聊天样本（含他采纳发出的正样本，以及他明确弃用的负样本）。请提炼他的专属谈单风格与避坑红线，供 AI 以后严格模仿他的打法。只输出严格 JSON：{\"thoughts\":\"...\",\"scripts\":\"...\",\"avoid\":\"...\"}。要求：1) thoughts（300 字以内）：写他的谈单节奏、推进习惯、偏好句长与语气；2) scripts（600 字以内）：从正样本里摘取他真实常用的开头、报价、跟进、逼单句式，贴近原文，严禁编造；3) avoid（250 字以内）：从负样本反推他讨厌的写法、雷区词或冗余套话（逐条用短句写出「禁止…」），没有负样本时返回空字符串。",
      blocks.join("\n\n"),
      { max_tokens: 1400, temp: 0.3 }
    ).then(function (t) {
      var o = parseObj(t);
      if (!o || (!o.thoughts && !o.scripts && !o.avoid)) throw new Error("学习结果无法解析");
      var p = Store.getPersona();
      var date = new Date().toLocaleDateString("zh-CN");
      var avoidTxt = String(o.avoid || "").trim();
      var autoT = AUTO_MARK + " · " + date + " · 正" + d.pos + "/负" + d.neg + "】\n" +
        String(o.thoughts || "").trim() +
        (avoidTxt ? "\n\n【避坑清单·业务员曾弃用，严禁再犯】\n" + avoidTxt : "");
      var autoS = AUTO_MARK + " · " + date + "】\n" + String(o.scripts || "").trim();
      var manualT = mergeOld(p.thoughts), manualS = mergeOld(p.scripts);
      var newT = autoT + (manualT ? "\n\n" + MANUAL_MARK + "\n" + manualT : "");
      var newS = autoS + (manualS ? "\n\n" + MANUAL_MARK + "\n" + manualS : "");
      Store.savePersona(newT.slice(0, 4000), newS.slice(0, 6000));
      try { localStorage.setItem(LEARN_CNT_KEY, String(d.total)); } catch (e2) {}
      App.toast("AI 大脑已进化（融合 " + d.pos + " 条采纳 + " + d.neg + " 条避坑）· 设置里随时可微调");
      App.refresh();
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = "✦ 开始全量风格学习";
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
      /* AI 全量学习进度（v1.33.0）：方式① + 方式②采纳 + 负样本避坑全部计入，满 15 条可学，新增 ≥10 条自动提醒升级 */
      var lData = collectLearningData();
      var lastLearnCnt = 0;
      try { lastLearnCnt = parseInt(localStorage.getItem(LEARN_CNT_KEY) || "0", 10) || 0; } catch (e3) {}
      var newSince = Math.max(0, lData.total - lastLearnCnt);
      var pNow = (window.Store && Store.getPersona) ? Store.getPersona() : null;
      var trained = !!(pNow && pNow.updated && String(pNow.thoughts || "").indexOf(AUTO_MARK) >= 0);
      var llmOn = !!(window.LLM && LLM.configured());
      var bannerBase = '<div style="margin:0 16px 12px;padding:10px 12px;border-radius:10px;background:#EAF5F0;border:1px solid #CDE7DC;color:#0F5138;font-size:13px;line-height:1.5">';
       var learnHtml;
       if (!llmOn) {
         learnHtml = bannerBase + "<b>AI 全量学习</b> · 先在「设置 → 智能引擎」配置 AI，聊单发消息/点👎避坑即可自动攒样本</div>";
       } else if (lData.total < MIN_LEARN) {
         learnHtml = bannerBase + "<b>AI 全量学习</b> · 已攒 <b>" + lData.total + "</b>/" + MIN_LEARN + " 条（采纳 " + lData.pos + " · 避坑 " + lData.neg + "）· 方式①/②发消息或点建议卡 👎 都自动计入</div>";
       } else {
         var needUpgrade = trained && newSince >= 10;
         var btnLabel = needUpgrade
           ? ("✦ 新增 " + newSince + " 条反馈 · 点此进化 AI")
           : (trained ? "↻ 重新提炼风格与避坑" : "✦ 开始全量风格学习");
         var btnBg = needUpgrade ? "#C77F1B" : "#0E5E4A";
         learnHtml = bannerBase + "<b>AI 全量学习</b> · " +
           (trained ? "已学会你的风格与避坑（累计 <b>" + lData.pos + "</b> 采纳 + <b>" + lData.neg + "</b> 避坑）" : "已攒够 <b>" + lData.total + "</b> 条实战样本（采纳 " + lData.pos + " · 避坑 " + lData.neg + "）") +
           '<div style="margin-top:6px"><button type="button" data-act="start-learn" style="background:' + btnBg + ';color:#fff;border:0;border-radius:999px;padding:6px 14px;font-size:12.5px;font-weight:700;cursor:pointer">' + btnLabel +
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
                 '<span>成 <b>' + (m.wonAmt > 0 ? ("$" + Math.round(m.wonAmt).toLocaleString("en-US")) : m.wonMonth) + '</b></span>' +
                 (m.aiToday != null ? '<span>AI <b>' + m.aiToday + '/' + (m.aiMonth || 0) + '</b></span>' : ''));
            return '<div class="tm-row' + (m.disabled ? ' tm-dis' : '') + '">' +
              '<div class="tm-who"><b>' + escHtml(m.name) + '</b>' +
              (m.role === "admin" ? '<span class="tm-tag">管</span>' : '') +
              (m.disabled ? '<span class="tm-tag tm-tag-dis">停用</span>' : '') + '</div>' +
              '<div class="tm-nums">' + meta + '</div></div>';
          }).join("") || '<div class="empty" style="padding:10px 0">暂无团队成员数据</div>';
          var aiLine = (!isBasic && t && t.aiToday != null)
            ? '<div class="tm-note">AI 用量（今日/本月）：全员 <b>' + t.aiToday + '</b> / <b>' + (t.aiMonth || 0) + '</b> 次' + (data.dailyLimit ? (' · 单人日上限 ' + data.dailyLimit + ' 次') : '') + '</div>'
            : '';
          var note = isBasic ? '<div class="tm-note">当前显示基础成员数；服务端更新后将自动展示待回复、逾期跟进与跨账号撞单预警</div>' : aiLine;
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
