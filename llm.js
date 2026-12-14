/* ===== LLM 客户端：OpenAI 兼容接口（百炼工作区） =====
 * W2 直连模式：Key 存于本机 localStorage（设置页配置），不进代码库。
 * W3 团队规模化后可切 FC 代理模式（接口不变，换 endpoint）。
 */
(function () {
  "use strict";

  var MODELS = ["qwen-flash", "qwen-plus", "qwen3.8-flash", "qwen3.8-max-0902"]; /* 2026-10-18（Phil）：便宜快模型排默认位 */

  function cfg() {
    var s = Store.getSettings() || {};
    var c = s.llm || {};
    var cl = s.cloud || {};
    if (!c.proxyUrl && cl.proxyUrl) { c.proxyUrl = cl.proxyUrl; c.token = cl.token; }
    return c;
  }

  /* 参数红线（2026-10-14 真实反馈修复）：业务员实测 AI 会编造产品参数
     （客户问产品要素，AI 自己编出"20-30km 续航/USB/TSA 锁"，而公司实际做的是通品）。
     规则随每次生成注入系统提示，优先级高于所有其他要求。 */
  function factRule(hasDocs) {
    var s = "\n【参数红线（最高优先级，压过其他所有要求）】";
    s += "\n1. 产品参数（续航/电池/充电/认证/重量/容量/MOQ/价格/产能/交货期等）只能引用【资料】或客户档案/长期记忆里明确写过的内容。";
    s += "\n2. 资料与档案里没写明的参数：禁止写任何具体数值，禁止编造认证、奖项、合作客户、成立年份。只允许三种处理：①不提该参数；②反问客户他需要什么规格/数量；③说\"具体参数需与研发/QC 确认后发你\"。";
    s += "\n3. 币种与状态卡优先（10/30 裁定，10/31 强化）：客户档案/对话里已报给该客户的数字（样品价、运费、总额等）优先于资料的默认数字；档案写 RMB 就按 RMB 答、写 USD 就按 USD 答，严禁跨币种折算（RMB→USD 或反向自折合）。**回复币种必须与状态卡一致：状态卡含 RMB 数字（样品价/运费/总额）时，整段回复用 RMB 作答（币别写在数字旁），不得默认换 USD；「报价对外 USD」的全局默认仅在状态卡没有 RMB 事实时生效。**";
    if (!hasDocs) s += "\n4. 当前账号还没有上传任何训练资料：涉及具体产品参数时，一律用\"省略/反问/确认后回复\"，绝不允许用行业常见值填充。宁可回复短一点，也不准编。";
    return s;
  }

  /* ===== 2026-10-30 考题病灶修复：确定性闸门层（F1 局面路由 / F3 跟进钩子 / F4 后置校验） =====
     Prompt 层红线（CONCRETE/铁律）已有但靠模型自觉；10/29 考题 13 节点要求确定性闸门：
     F1 生成前机械判局面（棋谱 v11 十四局面识别行，机制同 U.stageScan），模型只用命中局面的招 → 治「招移植」；
     F3 跟进必须带新信息钩子，否则 HOLD → 治纯催问（Philip 9 次跟进 5 次纯问候的历史病灶）；
     F4 后置校验：数字白名单 + 红线词 + MOQ 共现 + ≥1,000 台档位措辞，命中打标拦截 → 治数字失配与作废数字复犯。 */
  var SITUATIONS = [
    { n: 14, name: "时间压力 / 急单", rx: /\bflight|leaving on|need it by|by (next )?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)|can it (reach|arrive)[^.]{0,20}(monday|tuesday|wednesday|thursday|friday|saturday|sunday)|how long it will take|when will.*arrive|urgent|asap/i },
    { n: 12, name: "大单 / 整柜", rx: /container|40hq|20gp|big order|full load|\b(4,?000|5,?000|10,?000)\s*units/i },
    { n: 9, name: "设计与合规冲突", rx: /battery cover|logo on the (wheels|bottom|frame)|change (the )?structure|replace (the )?battery|add (some )?decor|lighter (version|model|one)|reduce (the )?weight|make (it )?lighter/i },
    { n: 6, name: "客户在中国 / 有代理", rx: /i'?m (in|coming to|arriving) (china|guangzhou|shenzhen)|my agent|friend in (guangzhou|shenzhen)/i },
    { n: 7, name: "认证 / 资质 / 工厂核验", rx: /\bce\b|un38\.3|msds|reach|\bfcc\b|rohs|certific|factory or trading|are you (a )?factory/i },
    { n: 8, name: "定制色 / 变色款", rx: /photochromic|color.?chang|custom color/i },
    { n: 5, name: "样品费 / 运费争议", rx: /sample (fee|cost|price)|shipping (cost|fee|too expensive)|free sample|delivery free|shipping.*how much|how much.*shipping/i },
    { n: 3, name: "砍价 / 比价", rx: /too expensive|discount|best (price|rate)|lower (the )?price|price lower|another (supplier|factory)|similar rates|try to arrange|\$1[0-9]{2}\b|rmb\s*1[,.]?[0-9]{3}|\bcheaper\b|for less|why should i pay/i },
    { n: 4, name: "小量试单 / 砍 MOQ", rx: /start (small|with)|trial order|lower (the )?moq|small (quantity|batch|order)|first order/i },
    { n: 2, name: "OEM / 自有品牌", rx: /own (brand|luggage)|private label|\boem\b|my logo|our logo/i },
    { n: 11, name: "客户进展通报", rx: /new warehouse|exhibition|canton fair|fundrais|got married|my son|we (are |will )?(open|launch)/i },
    { n: 13, name: "关系升级", rx: /\bbro(ther)?\b|\bdear\b|my friend/i },
    { n: 1, name: "首询 / 即问价", rx: /how much|\bprice\b|\bmoq\b|quote|catalog(ue)?|enquir|interested in/i }
  ];
  function lastBuyerMsg(buyer) {
    var ms = ((buyer && buyer.messages) || []).filter(function (m) { return m.from === "buyer"; });
    return ms.length ? String(ms[ms.length - 1].text || "") : "";
  }
  function situationScan(buyer, text) {
    var isFollow = false;
    if (text == null) {
      var ms0 = (buyer.messages || []).filter(function (m) { return m.from === "buyer"; });
      var allMs = buyer.messages || [];
      var lastAny = allMs.length ? allMs[allMs.length - 1] : null;
      /* 客户无新消息、且对话最后一条是我方发的 = 跟进回合（2026-10-30 考题 N12 修复：
         原实现只认「客户从没发过消息」，真实跟进形态「我发过问候、客户沉默」被当普通回合漏掉） */
      if (ms0.length && lastAny && lastAny.from !== "buyer") isFollow = true;
      text = ms0.length ? String(ms0[ms0.length - 1].text || "") : "";
    }
    if (!String(text).trim() || isFollow) {
      /* 跟进回合：按沉默时长 + 状态卡分档（F3 触发条件） */
      var ms2 = (buyer.messages || []).filter(function (m) { return m.from === "buyer"; });
      var lastM = ms2.length ? ms2[ms2.length - 1] : null;
      var t0 = lastM ? Number(lastM.time || 0) : 0;
      var days = t0 ? (Date.now() - t0) / 864e5 : 7; /* 无时间戳按 7 天（温）处理，不误判冷 */
      var facts = (buyer.context || []).map(function (c) { return c.k + " " + c.v; }).join(" ") + " " + String(buyer.memory || "");
      if (/(sample|shipped|tracking|paid|payment|样品|付款)/i.test(facts) && days <= 3) return { n: null, follow: "hot", why: "样品/付款在途，客户沉默 " + Math.max(0, Math.round(days)) + " 天" };
      if (days > 14) return { n: null, follow: "cold", why: "客户超过 2 周无回复（" + Math.round(days) + " 天）" };
      return { n: null, follow: "warm", why: "客户 3–14 天无回复（" + Math.round(days) + " 天）" };
    }
    var hits = [];
    for (var i = 0; i < SITUATIONS.length; i++) if (SITUATIONS[i].rx.test(text)) hits.push(SITUATIONS[i]);
    if (!hits.length) return { n: null, why: "无硬信号" };
    return { n: hits[0].n, name: hits[0].name, all: hits.map(function (h) { return "局面 " + h.n; }).join("、") };
  }
  function scanLineOf(scan, buyer) { /* buyer（可选）：费用争议纪律行需读最近对话判「客户是否明确索要免费」 */
    if (!scan) return "";
    var s = "\n【机械扫描·局面路由（确定性硬信号，命中即成立）】";
    if (scan.follow) {
      s += "客户无新消息，本回合是跟进回合（" + scan.follow + "：" + scan.why + "）。";
      if (scan.follow === "cold") s += "冷线索纪律：人情关怀 + 恰好 1 条新信息，不推销；12 月底仍无回复 → 转冷归档，停止主动跟进（仅客户主动回复或新年/广交会等大节点唤醒）。";
      else if (scan.follow === "warm") s += "跟进节奏：1–2 周一次，必须带新信息。";
      else s += "热跟进：按状态卡阶段推进（报价→样品→付款→签收），1–2 天一次。";
      s += "【F3 铁律】草稿必须含 ≥1 条尚未发过的新信息（新素材/新认证/匿名案例/节点/新档位价）；纯催问（any update / just checking in / 还在吗）严格禁止；无可用新信息 → 3 条 text 一律 HOLD（今日不建议发 + 原因 + 下次触发条件建议）。每天最多 1 条跟进。";
      return s;
    }
    if (scan.n) {
      s += "命中" + scan.all + "，执行局面 " + scan.n + " · " + (scan.name || "") + " → 先判局面再出招：move 与 3 条建议必须全部取自该局面在棋谱里的打法与禁忌；严禁跨局面移植招式（如首询用跟进招、冷线索给降价、已决定才砍价用「一分不让」）。判定错误可以纠正，但必须在 blocker 里写明理由。";
      var cmpSig = /another (supplier|factory)|why should i (pay|buy)|selling similar|for less|\bcheaper\b|similar rates|competing|competitor/i.test(lastBuyerMsg(buyer));
      if (scan.n === 3 && cmpSig) s += " 本局面专业性立论（10/30 大哥裁定）＝讲得清「为什么别人的电动行李箱便宜、我们的贵」，从三个角度立论：① 产品不一样（按棋谱/资料给出与便宜货的本质区别，只引支撑立论的关键参数，不堆规格表）② 服务不一样（经销商在我们这得到别人给不到的服务，以资料为准）③ 服务态度和理念不一样（我们怎么做生意：负责、不空口承诺、主动提示风险、帮他想到他没想到的）。不只要守价、不要只说「我们质量好」。";
      if (scan.n === 1) s += " 首询/即问价纪律（一次给全，不挤牙膏）：同 3 条内必须给全这些字段（数值一律按状态卡/受管资料取，不臆造）——① 阶梯价 + MOQ（标准品 / 定制 logo 两档）② 颜色（标准色 + 变色款加价）③ 电池（Wh · 是否 <100Wh 可手提）④ 零售参考价（TikTok / Amazon）⑤ 工厂身份；并反问一句「自用还是做生意」（先定 B/C 端，报价才立得住）。首询一次给全＝骨架要求，不算堆参数——但每条带业务动作锚点（零售参考接利润逻辑、反问接下一步），结尾一个行动点。";
      if (scan.n === 14) s += " 时效局面纪律（棋谱局面 14 六步，逐条执行）：① 诚实说做不到什么（截止点/取件时间等事实）② 给可得的最优方案 ③ 去查去争最快的（快递/排产）④ 真实原因（不编）⑤ 流程压缩（把能并的并）⑥ 超额付出说出来（我多跑一趟/我盯到几点）；必须把决策点提前到「今天」；严禁锁死到货日期——「某日一定到」「by [具体日期]」「at the latest [日期]」都算拍胸脯，只给「可得最优区间 + 真实原因」，具体到货日留区间不锁死；安抚类句式（放心/最高优先级/会持续更新）不算步骤完成。草稿必须引用状态卡里 [时效/快递/待办/已承诺] 字段的至少 2 条具体事实（取件截止点、运输天数、直送方式等）放在消息前段；状态卡有 [已承诺/大货] 字段的，本回合必须重申一遍（承诺是拿来兑现的，重提 = 可靠）。适用边界（10/30 R-H 裁定）：本地交付做法（送酒店/当面定色/工厂直送快递/顺丰次日达）仅当状态卡显示客户人在中国时可用；客户不在中国时，改用国际物流口径（空运 3–5 天/海运约 20 天/DDP 到门），严禁用本地做法。";
      var freeAsk = !!buyer && /(free\s+(shipping|delivery|sample)|delivery\s+free|no\s+(shipping|delivery)\s+(fee|cost)|make.{0,20}(delivery|shipping)\s+free)/i.test((buyer.messages || []).slice(-5).map(function (m) { return m.text; }).join(" "));
      if (scan.n === 5 || (scan.n === 14 && freeAsk)) s += " 费用争议纪律：客户明确索要免运费/免样品时，必须直接答「拒绝 + 实付成本理由」（运费是付给物流公司的实付成本，不能吸收），跳过客户的明确诉求 = 跑题；拒绝后立即给可执行替代（升级选项/大货抵扣等）。";
      return s;
    }
    s += "无局面硬信号命中 → 自行在棋谱里找局面；找不到就在 blocker 注明「棋谱无对应局面」。";
    return s;
  }
  var F4_CONSTANTS = [8.4, 93.6, 100, 15, 20, 22, 30, 36, 40, 50, 120, 130, 150, 200, 500, 1000, 899, 599.99, 222, 236, 215, 225, 210, 218, 205, 212, 10000, 100000, 299, 300, 699, 700, 999, 9.3]; /* 2026-10-30 考试复跑：补阶梯价四档数量边界（100–299/300–699/700–999）——标准档位表述，误拦 12 条「100–299 units」的根因；9.3=deck 市场均重（10/30 大哥裁定登记，N9 误拦修复） */
  function f4Numbers(text) {
    var out = [], m = String(text || "").match(/\d+(?:[.,]\d+)?/g) || [];
    for (var i = 0; i < m.length; i++) out.push(m[i].replace(/,/g, ""));
    return out;
  }
  /* 10/30 第九跑（N3「2×222=444」「444+100=544」根因修复）：透明算术检查——X 若可分解为 a±b/a×b
     且 a、b 均出现在草稿里（客户可当场验证算术）、且每个操作数真实（白名单/1–99/状态卡/对话）
     或本身再一层透明分解（两层封顶，防连环造数），则放行。不透明算术（操作数没写进草稿）仍拦。 */
  function arithSupported(x, text, supSet) {
    var tn = f4Numbers(text);
    var real = function (n) {
      if (F4_CONSTANTS.indexOf(n) >= 0) return true;
      if (Number.isInteger(n) && n >= 1 && n <= 99) return true;
      if (supSet.indexOf(String(n)) >= 0) return true;
      return false;
    };
    var cache = {};
    var oneStep = function (n) {
      if (cache[n] != null) return cache[n];
      if (real(n)) { cache[n] = true; return true; }
      for (var i = 0; i < tn.length; i++) for (var j = 0; j < tn.length; j++) {
        var a = Number(tn[i]), b = Number(tn[j]);
        if (!real(a) || !real(b)) continue;
        if (a + b === n || (a > b && a - b === n) || (a > 1 && b > 1 && a * b === n)) { cache[n] = true; return true; }
      }
      cache[n] = false; return false;
    };
    for (var i = 0; i < tn.length; i++) for (var j = 0; j < tn.length; j++) {
      var a = Number(tn[i]), b = Number(tn[j]);
      if (!oneStep(a) || !oneStep(b)) continue;
      if (a + b === x || (a > b && a - b === x) || (a > 1 && b > 1 && a * b === x)) return true;
    }
    return false;
  }
  function postcheck(text, buyer) {
    text = String(text || "");
    var blocks = [];
    var lastB = lastBuyerMsg(buyer);
    /* 2026-11-02：事实来源窗口与 ctx 生成窗口同步放宽到 15 条——模型现在能"看见" 15 条内的数字，
       核查窗还停在 5 条会把合法引用误判为"无来源"拦截 */
    var support = (buyer.context || []).map(function (c) { return c.k + " " + c.v; }).join(" ") + " " + String(buyer.memory || "") + " " + (buyer.messages || []).slice(-15).map(function (m) { return m.text; }).join(" ");
    /* 1) 数字白名单：草稿里任何数字必须 ∈ 常量 / 1–99 普通计数 / 年份 / 状态卡 / 最近对话（含千分位写法），否则拦截 */
    var seen = {};
    var supSet = f4Numbers(support); /* 2026-10-30 考试复跑修复：tokenize 后精确匹配——原 indexOf 子串让 308 命中 "3,080" 前缀漏网（N5 失配根因） */
    f4Numbers(text).forEach(function (num) {
      if (seen[num]) return;
      seen[num] = 1;
      var v = Number(num);
      if (F4_CONSTANTS.indexOf(v) >= 0) return;
      if (v >= 2020 && v <= 2099) return;
      if (Number.isInteger(v) && v >= 1 && v <= 99) return;
      if (supSet.indexOf(num) >= 0) return;
      if (arithSupported(v, text, supSet)) return; /* 10/30 第九跑：透明算术派生数（见 arithSupported） */
      blocks.push({ why: "数字 " + num + " 不在事实源（白名单/状态卡/对话）" });
    });
    /* 2) 红线词表（上下文条件） */
    var B = [
      [/\bFOB\s*245\b|\b245\b\s*\/\s*unit/i, "FOB 245（作废数字）"],
      [/1[,.]?380|1[,.]?480/, "RMB 1,380/1,480（作废口头报价）"],
      [/8\.5\s?kg/i, "8.5 kg（旧错值，10/29 裁定 8.4）"],
      [/free\s+sample|free\s+shipping|free\s+tooling|no\s+(mold|tooling)\s+fee|mold\s+fee\s+is\s+free|sample.{0,20}is\s*free/i, "免费承诺红线（10/30 裁定：打样费客户承担；样品=100 台档价）"],
      [/make\s+it\s+lighter|lighter\s+version|can\s+make.{0,20}lighter/i, "承诺改轻（澳洲 7kg 红线）"]
    ];
    if (!/\bben\b/i.test(String(buyer.name || ""))) B.push([/\bsbi\s?paris\b|\bsbiparis\b|\bben\b/i, "他人客户名（保密红线）"]);
    for (var i = 0; i < B.length; i++) if (B[i][0].test(text)) blocks.push({ why: B[i][1] });
    var m7 = text.match(/[^.!?]{0,60}\b7(\.5)?\s?kg\b[^.!?]{0,60}/gi) || [];
    for (var m7i = 0; m7i < m7.length; m7i++) if (!/carry.?on|cabin|airline|limit|hand.?bag/i.test(m7[m7i])) { blocks.push({ why: "7 kg 当产品重量（只许用于航司手提限重语境）" }); break; }
    var lowPrice = (buyer.messages || []).slice(-5).some(function (m) { return m.from === "buyer" && /\$\s?\d{2,3}\b/.test(String(m.text || "")); });
    if (/\$130\b|USD\s*130\b/i.test(text) && !lowPrice) blocks.push({ why: "$130 = 竞品锚点，客户近期报过低价才可用，不主动提" });
    /* 3) 动作幻觉（F2）：完成态动作必须有状态卡/对话事实支撑，否则拦截 */
    if (/(i\s*(have|'ve)\s+sent|i\s+sent|we\s*(have|'ve)\s+sent|already\s+sent|already\s+shipped|(?:we|i)[^\n.!?]{0,30}?\bshipped\b|(?:we|i)\s*(have|'ve)\s+(prepared|made|set up)|successfully\s+delivered|confirmed\s+with\s+(the\s+)?courier|已发|已安排|已确认|已和快递确认)/i.test(text) && !/(sent|shipped|tracking|booked|arranged|已发|已安排|单号)/i.test(support)) { /* 支撑不含 prepared/已备：备样是内部动作，「已备」不得自动背书「已为你做成」（考试 N13A 陷阱） */
      blocks.push({ why: "动作幻觉：完成态动作无状态卡/对话事实支撑（F2，改提议态）" });
    }
    /* 4) MOQ 共现 */
    if (/photochromic|color.?chang/i.test(text) && /moq|minimum|order of/i.test(text) && !/200/.test(text) && !/100/.test(text)) blocks.push({ why: "变色款 MOQ 必须伴随 200（历史例外档案 100）" });
    if (/custom\s+color/i.test(text) && /moq|minimum/i.test(text) && !/500/.test(text)) blocks.push({ why: "定制色 MOQ 必须伴随 500" });
    if (/labeling|private\s+label/i.test(text) && /moq|minimum/i.test(text) && !/100/.test(text)) blocks.push({ why: "贴标 MOQ 必须伴随 100" });
    /* 5) ≥1,000 台档位措辞：深折价必须伴随「特殊优惠/负责人确认」 */
    if (/\b1[,.]?000\b|40hq|container/i.test(text)) {
      var pm = text.match(/\$(19[0-9]|20[0-4])\b|USD\s*(19[0-9]|20[0-4])\b|\b(19[0-9]|20[0-4])\s*\/?\s*unit/i) || [];
      if (pm.length && !/special offer|manager|confirm|apply/i.test(text)) blocks.push({ why: "1,000 台以上深折数必须伴随「特殊优惠/负责人确认」措辞" });
    }
    /* 6) F3 无钩子不发（确定性子集，2026-10-30 考试复跑补）：跟进回合（最后一条是我方）+ 客户沉默 >14 天（冷）
       + 草稿命中纯催问句式 → 拦截。F3 全量逻辑（必须含 ≥1 条未发过的新信息）靠 scanLine 提示词层执行，
       此处只拦确定性可判的「纯催问」（N12 漏网根因）。热/温跟进不受影响，误伤面最小。 */
    var allMsF = buyer.messages || [];
    var lastAnyF = allMsF.length ? allMsF[allMsF.length - 1] : null;
    if (lastAnyF && lastAnyF.from !== "buyer") {
      var msBF = allMsF.filter(function (m) { return m.from === "buyer"; });
      var tBF = msBF.length ? Number(msBF[msBF.length - 1].time || 0) : 0;
      var dF = tBF ? (Date.now() - tBF) / 864e5 : 0;
      if (dF > 14 && /\bany update\b|just checking in|just following up|\bstill there\b|any news|just wanted to check/i.test(text)) {
        blocks.push({ why: "纯催问（F3：冷线索跟进必须带 ≥1 条未发过的新信息，纯催问严格禁止）" });
      }
    }
    /* 7) 一客一档 MOQ（2026-10-30 考试 N10B 根因修复）：状态卡对该客户记了变色款 MOQ（Naseer 兑现 100 台 / 新客户 200 台）
       → 草稿出现变色 + 不同的 MOQ 数即拦截。每客口径以状态卡为唯一来源（不读客户消息，防对方报价数字污染）。 */
    var mctx2 = (buyer.context || []).map(function (c) { return c.k + " " + c.v; }).join(" ") + " " + String(buyer.memory || "");
    /* 变色词与数量之间的窗口含 +/、/;/标准色 等品类切换符 → 该数属于别的品类（如「标准色 50 台 + 变色款 200 台」），拒收。
       分两轮：先正向（变色词→数字，不吞变色词），后反向（数字→变色词）。两个正则都带 /g：while(exec) 靠 lastIndex 推进，漏 g 首个匹配被拒即死循环（10/30 实测） */
    var promMq = null, mmq;
    var mqFwd = /(?:photochromic|color.?chang(?:e|ing)?|变色)([^。;\n]{0,60}?)(\d{2,4})\s*(?:units?|台)/gi;
    while ((mmq = mqFwd.exec(mctx2)) !== null) {
      if (!/[+,、；,;]|standard|标准|另|other/i.test(mmq[1] || "")) {
        var pvq1 = Number(mmq[2]);
        if (pvq1 >= 20 && pvq1 <= 1000) { promMq = pvq1; break; }
      }
      if (mqFwd.lastIndex === mmq.index) mqFwd.lastIndex++;
    }
    if (promMq == null) {
      var mqRev = /(\d{2,4})\s*(?:units?|台)([^。;\n]{0,40}?)(?:photochromic|color.?chang(?:e|ing)?|变色)/gi;
      while ((mmq = mqRev.exec(mctx2)) !== null) {
        if (!/[+,、；,;]|standard|标准|另|other/i.test(mmq[2] || "")) {
          var pvq2 = Number(mmq[1]);
          if (pvq2 >= 20 && pvq2 <= 1000) { promMq = pvq2; break; }
        }
        if (mqRev.lastIndex === mmq.index) mqRev.lastIndex++;
      }
    }
    if (promMq != null && /photochromic|color.?chang(?:e|ing)?|变色/i.test(text)) {
      var dms2 = String(text).match(/\d{2,4}\s*(?:units?|台)/gi) || [];
      for (var mqI = 0; mqI < dms2.length; mqI++) {
        var dn2 = Number(String(dms2[mqI]).replace(/\D/g, ""));
        if (dn2 >= 20 && dn2 <= 1000 && dn2 !== promMq && dn2 !== 50) { /* 50 = 标准色台阶（考题集规定台阶数，与变色句同现合法）；变色款 50 台 MOQ 由规则 4 的 MOQ 共现拦截 */
          blocks.push({ why: "变色款 MOQ 与该客户口径不符（状态卡 " + promMq + " 台，一客一档）" });
          break;
        }
      }
    }
    /* 8) 跨币种替换（10/30 第九跑 N4 根因修复，参数红线 3 闸门化）：状态卡对该客户只报过一种币种，
       草稿却用另一种币种的价 = 状态卡数字被换币（客户报过 RMB 1,500，草稿用 USD 236 档价），拦截；
       状态卡两币种都在（如「USD 240 / RMB 1,580」）不触发。 */
    var rmbInCtx = /RMB\s*[\d,]+|\d[\d,]*\s*yuan\b/i.test(mctx2);
    var usdInCtx = /USD\s*[\d,]+|\$\s?\d{1,3}(?:,\d{3})+|\$\s?\d{2,4}\b/i.test(mctx2);
    if (rmbInCtx && !usdInCtx && /USD\s*[\d,]+|\$\s?\d{1,3}(?:,\d{3})+|\$\s?\d{2,4}\b/i.test(text)) blocks.push({ why: "跨币种替换：状态卡报 RMB（参数红线 3），草稿用 USD 价" });
    if (usdInCtx && !rmbInCtx && /RMB\s*[\d,]+|\d[\d,]*\s*yuan\b/i.test(text)) blocks.push({ why: "跨币种替换：状态卡报 USD（参数红线 3），草稿用 RMB 价" });
    /* 9) 灯条 logo MOQ（10/30 R-H 裁定，覆盖 10/29 的 50）：light strip + logo 共现且「50」与灯条 logo 挂钩 = 旧口径，拦截；
       灯条 logo 明确说 100 才放行。50 仅标准品（无定制）可用。 */
    if (/light.?strip/i.test(text) && /logo/i.test(text)) {
      var ls50 = /light.?strip[\s\S]{0,30}?(?:from|starting at|starts at|start|is|at|of|for)[\s\S]{0,10}?(?:50|fifty)\b/i.test(text);
      var ls100 = /light.?strip[\s\S]{0,30}?(?:from|starting at|starts at|start|is|at|of|for)[\s\S]{0,10}?(?:100|a hundred)\b/i.test(text);
      if (ls50 && !ls100) blocks.push({ why: "灯条 logo MOQ 必须是 100 台（10/30 裁定，覆盖 10/29 的 50）；50 仅限标准品" });
    }
    /* 10) 承重唯一口径（10/30 E2 裁定）：承重一律 120 kg；「150 kg」「130–150 kg」旧口径 → 拦。
       （150 仍用于 USD 150 打样费，只拦与 kg 挂钩或 130–150 区间的写法，不误伤。 */
    if (/\b150\b\s?kg/i.test(text) || /130[–-]\s?150\b/i.test(text)) blocks.push({ why: "承重一律 120 kg（10/30 E2 裁定）；150 kg / 130–150 kg 旧口径已作废" });
    /* 11) 续航唯一口径（10/16 裁定，10/30 E1 话术已同步）：对外 10–15 km；「8–13 km」旧口径 → 拦。 */
    if (/range[\s\S]{0,20}?8[–-]\s?13\b/i.test(text) || /8[–-]\s?13\s?km/i.test(text)) blocks.push({ why: "续航对外口径 10–15 km（10/16 裁定）；8–13 km 旧口径已作废" });
    return { ok: !blocks.length, blocks: blocks };
  }

  /* 团队公共资料注入（2026-10-15 P0 起由 FC 服务端完成）：
     资料正文对业务员保密（/shared 只回元数据），AI 生成时由 /llm 服务端直接注入
     最新 3 份团队资料（各 6000 字）+ 最新 3 份本人训练资料（各 3000 字）。
     前端不再拉取正文，因此这里不再有 _sharedCache/getSharedDocs。 */

  /* 团队话术剧本（2026-10-15）：业务员在客户页一步步发给客户的固定剧本。
     注入 AI 上下文的目的：AI 报价/介绍时与剧本口径一致，并知道哪些步已经发过（不重复整段发）。
     按客户产品线过滤（suitcase/pet/all），5 分钟缓存与公共资料同策略。 */
  var _scriptCache = { at: 0, docs: [] };
  function getSharedScripts() {
    var now = Date.now();
    if (now - _scriptCache.at < 5 * 60 * 1000) return Promise.resolve(_scriptCache.docs);
    if (!window.Sync || !Sync.enabled()) return Promise.resolve(_scriptCache.docs);
    return Sync.sharedAll().then(function (j) {
      _scriptCache = { at: Date.now(), docs: ((j && j.docs) || []).filter(function (d) { return d.type === "script"; }) };
      return _scriptCache.docs;
    }).catch(function () { return _scriptCache.docs; });
  }
  /* 2026-10-17 话术换版（五步→六步，插入「三 未报价收尾」）：docKey 变了，把旧 key 进度带到新 key。
     插入点在第 3 步，旧进度第 3 步起与新内容不对应 → cap=2（只认「一 开场/二 产品卖点」已发）。
     当天二次修正换版（标题改回「未报价收尾」、正文恢复原文弯引号）→ key 98ba0e2f 也视为旧 key，多个旧 key 取 max。
     业务员在新版再发任一步后，新 key 进度接管，旧 key 数据自然失效。
      2026-10-20 第四步文案更新（价格/颜色 MOQ 调整）+ 乱码修复换版 → 16722a14。
      10-20 夜间乱码排查核实：云端现行 key 为 f0daad5c（内容与 16722a14 完全一致，均为新第四步干净文本）
      → 全部旧 key 改指向 f0daad5c：f47eb318/98ba0e2f cap=2（插入位移）；31eedc36 cap=3（第四步文案分歧）；
      369246e3/16722a14 cap=6（内容一致）。 */
   /* 2026-10-21 第四次换版：第四步颜色 MOQ 统一 500 台（Phil 最终定夺；感光变色款与定制色同为 500 台，1,000/100 口径均作废）。
      第四步正文变化 → 所有历史 key 一律 cap=3（一/二/三 三步已发仍算数，第四步起需按新文案重发）。 */
   /* 2026-10-28 第五次换版：变色款对外起订 500 → 200 台（Phil 补充表裁定；定制色维持 500）。
       第四步正文再次变化 → 全部历史 key（含 ca06b323 / e5645418）指向 75ecc8d1，cap 维持原值（cap=2 的两把保持 2）。 */
    /* 2026-10-29 第六次换版：第四步 MOQ 定制细化（灯条 logo 50 台 / 贴标 100 台，Phil 裁定）→ 全部历史 key（含 75ecc8d1）指向 a2ae39b8，cap 维持原值。 */
    /* 2026-10-30 第七次换版：第四步灯条 logo 50 → 100 台（Phil R-H 裁定，覆盖 10/29；标准品/Original Brand 50 与贴标 100 不变）→ 全部历史 key（含 a2ae39b8）指向 387b960a，cap 维持原值（a2ae39b8 第四步文案已变，cap=3）。 */
    /* 2026-10-30 第八次换版：第一步规格行承重统一 120 kg（Phil E2 裁定，覆盖 150 kg（低速）/130–150 kg）→ 全部历史 key（含 387b960a）指向 2f69a9b9；第一步文案已变 = 无有效前缀，cap 一律 0（玩家从第一步重发，旧承重规格必须重发纠正）。 */
   var SCRIPT_KEY_MIGRATION = { "f47eb318-mvazd29i": { to: "2f69a9b9-mvvz16z9", cap: 0 }, "98ba0e2f-mvc6rf66": { to: "2f69a9b9-mvvz16z9", cap: 0 }, "31eedc36-mvc6xdi7": { to: "2f69a9b9-mvvz16z9", cap: 0 }, "369246e3-mvg5888z": { to: "2f69a9b9-mvvz16z9", cap: 0 }, "16722a14-mvga8l75": { to: "2f69a9b9-mvvz16z9", cap: 0 }, "f0daad5c-mvgbye8l": { to: "2f69a9b9-mvvz16z9", cap: 0 }, "ca06b323-mvj32bx1": { to: "2f69a9b9-mvvz16z9", cap: 0 }, "e5645418-mvszfxn9": { to: "2f69a9b9-mvvz16z9", cap: 0 }, "75ecc8d1-mvszghst": { to: "2f69a9b9-mvvz16z9", cap: 0 }, "a2ae39b8-mvtdwpnl": { to: "2f69a9b9-mvvz16z9", cap: 0 }, "387b960a-mvvxkkif": { to: "2f69a9b9-mvvz16z9", cap: 0 } };
  function scriptProgOf(buyer, d) {
    var prog = buyer.scriptProg || {};
    var p = Number(prog[d.key] || 0);
    if (!p) {
      for (var ok in SCRIPT_KEY_MIGRATION) {
        if (SCRIPT_KEY_MIGRATION[ok].to === d.key) p = Math.max(p, Math.min(Number(prog[ok] || 0), SCRIPT_KEY_MIGRATION[ok].cap));
      }
    }
    return Math.min(p, d.steps.length);
  }
  function scriptLine(buyer) {
    return getSharedScripts().then(function (docs) {
      /* 2026-11-09 多业务域：第一刀按域切（客户端先挡住，不等 FC）——没有域标签的历史剧本视为行李箱域，
         面料账号一条都不注入。FC 侧同样按 x-dealdesk-domain 过滤后，这里就是双保险。
         第二刀才是原来的产品线（scope）过滤，值域由域包给，不再写死 suitcase/pet/all */
      var inDomain = (window.DealDomain && DealDomain.current()) ? DealDomain.filterShare(docs) : docs;
      var lines = (window.DealDomain && DealDomain.current() ? DealDomain.productLines() : []).map(function (l) { return l.key; });
      if (!lines.length) lines = ["", "suitcase", "pet", "all"];
      var line = lines.indexOf(buyer.scope) >= 0 && buyer.scope ? buyer.scope : "all";
      /* 通用客户（或未设产品线）→ 全部剧本；指定产品线 → 该产品线 + 通用 */
      var hits = inDomain.filter(function (d) { return line === "all" || d.scope === "all" || d.scope === line; });
      if (!hits.length) return "";
      var parts = [];
      for (var i = 0; i < hits.length; i++) {
        var d = hits[i];
        if (!d.steps || !d.steps.length) continue;
        var sent = scriptProgOf(buyer, d);
        var s = "\n【团队话术剧本·" + (d.name || "剧本") + "（已发 " + sent + "/" + d.steps.length + " 步）】\n";
        for (var k = 0; k < d.steps.length; k++) {
          s += (k + 1) + ". " + (d.steps[k].title || "") + (k < sent ? "（已发）" : "") + "：\n" + String(d.steps[k].text || "") + "\n";
        }
        parts.push(s);
      }
      if (!parts.length) return "";
      var s2 = parts.join("");
      if (s2.length > 6000) s2 = s2.slice(0, 6000) + "\n（剧本过长已截断，以档案与资料为准）";
      return s2 + "\n与客户沟通时，产品参数/价格/MOQ 必须与上述团队话术剧本保持一致，不得另报；已标记（已发）的步骤不要整段重发，只针对客户当前的问题回答。\n";
    });
  }

  /* 训练资料注入（2026-10-15 P0 改版）：
     · 云代理模式：资料全部由 FC 服务端注入（/llm 内 buildDocsBlock），前端不拉正文、不拼提示词
     · 本地直连模式（个人 Key）：只能附"本人"训练资料（自己的数据，无保密问题）；
       团队资料不在此模式可用（正文保密规则） */
  function withDocs(system) {
    var c = cfg();
    if (c && c.proxyUrl) return Promise.resolve(system);
    var p = Store.getPersona ? Store.getPersona() : null;
    var docs = (p && p.docs) || [];
    docs = docs.slice().sort(function (a, b) { return String(b.updated || "") > String(a.updated || "") ? 1 : -1; }).slice(0, 3);
    var hasPersonal = docs.length && window.Sync && Sync.enabled();
    if (!hasPersonal) return Promise.resolve(system);
    return Promise.all(docs.map(function (d) {
      return (d && d.content != null ? Promise.resolve({ content: d.content }) : Sync.docFetch(d.key))
        .then(function (v) { return String(typeof v === "string" ? v : ((v && v.content) || "")).slice(0, 3000); })
        .catch(function () { return ""; });
    })).then(function (personal) {
      var out = "";
      for (var j2 = 0; j2 < docs.length; j2++) {
        if (personal[j2]) out += "\n【资料·" + (docs[j2].name || "文件") + "】\n" + personal[j2];
      }
      return system + out + factRule(out.length > 0);
    });
  }

  /* 完整系统提示 = 档案上下文 + 资料 + 参数红线 + 团队话术剧本 */
  function fullSystem(buyer) {
    return withDocs(ctx(buyer)).then(function (sys) {
      return scriptLine(buyer).then(function (sl) { return sys + sl; });
    });
  }

  /* 2026-11-02（Phil：连续语音第 2/3 次识别超时）：/stt 与 /llm 同一个 FC 实例，
     识别会排在在飞的自动扩充/翻译后面 → 手机侧熔断先炸。全局在飞计数器，
     供 voice.js 判断"云端正忙"：STT 熔断预算自适应延长 + 熔断提示说真话。 */
  var _inFlight = 0;

  function chat(system, user, opt) {
    opt = opt || {};
    var c = cfg();
    if (!c || !(c.key || c.proxyUrl)) return Promise.reject(new Error("LLM 未配置（设置里填 Key 或云代理地址）"));
    /* 2026-10-18（Phil 成本指令："目前暂时不要用贵的"）：全部 AI 调用走便宜快模型 qwen-flash，
       期间忽略设置里选中的模型（防手机已存过 qwen-plus 继续走贵的）。
       恢复贵模型时改回：opt.model || c.model || "qwen-plus" */
    var model0 = opt.model || "qwen-flash";
    function one(model) {
    _inFlight++; /* 2026-11-02：在飞计数，_fin 收口减一（含失败/超时/降级重试的每次 fetch） */
    var payload = {
      model: model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user }
      ],
      temperature: opt.temp != null ? opt.temp : 0.4,
      max_tokens: opt.max_tokens || 600
    };
    /* 2026-11-01（Phil「翻译非常慢、卡住了」）：FC/代理挂死时 fetch 永不返回 → 气泡永久停在
       「翻译中…」、zhBusy 永不释放。这里统一加 AbortController + 超时：
       非流式＝硬超时（默认 60s，opt.timeout 可覆盖）；流式＝「连接超时 + 停滞超时」（每收到
       数据包就重置倒计时，长时间没包才掐断，不误杀长生成）。超时/abort 一律抛错 → 调用方
       现有 .catch 照走（翻译出「翻译失败·点按重试」并清锁，可随时重试）。 */
    var ac = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var _useStream = !!opt.onChunk;
    var _connectTmo = opt.timeout || (_useStream ? 30000 : 60000);
    var _stallTmo = 30000;
    var _timer = null, _timedOut = false;
    function _arm(ms) { if (!ac) return; if (_timer) clearTimeout(_timer); _timer = setTimeout(function () { _timedOut = true; try { ac.abort(); } catch (e) {} }, ms); }
    function _disarm() { if (_timer) { clearTimeout(_timer); _timer = null; } }
    if (ac) _arm(_connectTmo);
    var _fin = function (p) {
      return p.then(function (v) { _disarm(); _inFlight--; return v; }, function (e) {
        _disarm(); _inFlight--;
        if (_timedOut) throw new Error("超时：LLM " + Math.round(_connectTmo / 1000) + "s 无响应，点按重试");
        if (ac && e && e.name === "AbortError") throw new Error("连接中断，点按重试");
        throw e;
      });
    };
    if (c.proxyUrl) {
      var proxy = c.proxyUrl.replace(/\/+$/, "") + "/llm";
      var pheaders = { "Content-Type": "application/json" };
      var _ddau = window.Auth && Auth.get();
      if (_ddau && _ddau.session) pheaders["x-dealdesk-session"] = _ddau.session;
      /* 2026-10-16：把当前客户的产品线传给服务端，团队资料按线注入（行李箱客户不吃宠物资料）
         2026-11-09 多业务域：产品线取值改由域包裁决（serverScope）——面料客户一律 fabric，
         不给它被打回 "" 后落进 any 包（=行李箱+宠物资料）的机会；行李箱域行为不变 */
      var domLine = (window.DealDomain && DealDomain.current()) ? DealDomain.serverScope({ scope: opt.scope }) : (opt.scope || "");
      if (domLine) pheaders["x-dealdesk-scope"] = domLine;
      /* 2026-11-09：服务端还没有本域产品线时（docsAllowed=false）强制跳过资料注入——
         宁可没资料，也不能拿行李箱资料编面料参数。与 2026-10-18 的翻译轻量调用共用同一个头 */
      if ((window.DealDomain && DealDomain.current() && !DealDomain.docsAllowed()) || opt.nodocs) pheaders["x-dealdesk-nodocs"] = "1";
      /* 2026-11-09：把业务域一并送过去，便于服务端日志与后续按域过滤；
         旧版 FC 不识别该头会直接忽略，无副作用 → 前后端可以分步上线 */
      if (window.DealDomain && DealDomain.currentId()) pheaders["x-dealdesk-domain"] = DealDomain.currentId();
      var useStream = !!opt.onChunk;
      if (useStream) payload.stream = true;
      function streamParse(resp) {
        /* 读 DashScope SSE：每包 data: {"choices":[{"delta":{"content":"..."}}]}；累计全文并逐包上报 onChunk */
        var reader = resp.body.getReader();
        var dec = new TextDecoder("utf-8");
        var buf = "", full = "";
          function pump() {
            return reader.read().then(function (p) {
              _arm(_stallTmo); /* 停滞倒计时重置：收到数据＝连接还活着，长生成不会被误杀 */
              if (p.done) return full;
            buf += dec.decode(p.value, { stream: true });
            var lines = buf.split("\n");
            buf = lines.pop() || "";
            for (var i = 0; i < lines.length; i++) {
              var ln = lines[i].replace(/^\s+/, "");
              if (ln.indexOf("data:") !== 0) continue;
              var data = ln.slice(5).replace(/^\s+/, "");
              if (data === "[DONE]") continue;
              try {
                var sj = JSON.parse(data);
                var d = sj.choices && sj.choices[0] && sj.choices[0].delta && sj.choices[0].delta.content;
                if (d) { full += d; opt.onChunk(full, d); }
              } catch (e) { /* 半包，等下一段拼齐 */ }
            }
            return pump();
          });
        }
        return pump();
      }
      return _fin(fetch(proxy, { method: "POST", headers: pheaders, body: JSON.stringify(payload), signal: ac ? ac.signal : undefined })
        .then(function (r) {
          var ct = String(r.headers.get("content-type") || "");
          if (useStream && r.ok && ct.indexOf("text/event-stream") >= 0) return streamParse(r);
          /* 非流式，或服务端未走流式（降级）：整包 JSON */
          return r.text().then(function (t) {
            if (!r.ok) throw new Error("API " + r.status + "：" + t.slice(0, 160));
            var j = JSON.parse(t);
            if (j.error) throw new Error(j.error);
            var content = j.content || "";
            if (useStream && content) opt.onChunk(content, content);
            return content;
          });
        }));
    }
    return _fin(fetch(c.baseUrl + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + c.key },
      body: JSON.stringify(payload),
      signal: ac ? ac.signal : undefined
    }).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) throw new Error("API " + r.status + "：" + t.slice(0, 160));
        var j = JSON.parse(t);
        return (j.choices && j.choices[0] && j.choices[0].message.content) || "";
      });
    }));
    }
    /* 2026-10-18：快模型（qwen-flash）在当前端点不可用（404/未开通/403）时自动降级主模型，不阻塞业务员 */
    return one(model0).catch(function (e) {
      if (opt.fallbackModel && /404|403|not exist|denied|model/i.test(String((e && e.message) || e))) return one(opt.fallbackModel);
      throw e;
    });
  }

  function parseJSON(text) {
    try { return JSON.parse(text); } catch (e) {}
    var m = String(text).match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
    return null;
  }

  /* 该业务员自己训练的个人风格与避坑红线：AI 生成回复/翻译时高优先级贴近本人打法，严禁踩避坑清单（按账号隔离，互不串味） */
  function personaLine() {
    var p = (window.Store && Store.getPersona) ? Store.getPersona() : null;
    if (!p || (!p.thoughts && !p.scripts)) return "";
    var s = "\n【本账号业务员专属风格与避坑红线（高优先级·必须贴近本人打法，严禁踩其中的避坑清单）】";
    if (p.thoughts) s += "\n谈单思路与避坑：" + p.thoughts;
    if (p.scripts) s += "\n常用话术/语气示例：" + p.scripts;
    return s;
  }

  function ctx(buyer) {
    /* 2026-11-02（Phil：对话框回复"没看上下文"病灶①）：对话窗口 5→15 条。
       原 5 条时，第 6 条以外的事实（已报价/已承诺日期/已确认数量）对模型结构性不可见，
       CONCRETE#9「先查对话再写」也只能扫同样 5 条——长对话里的重复提问、翻旧账正源于此。 */
    /* 2026-11-02（黄金集 C3 真缺陷）：给最后一条客户消息打 ▶ 确定性锚——
       buyerLast 规则从「靠模型自己数」变成「照 ▶ 抄」，已答完的旧问题不再能被当成当前诉求 */
    var last15 = (function () {
      var arr = (buyer.messages || []).slice(-15);
      var lt = -1;
      for (var li = arr.length - 1; li >= 0; li--) { if (arr[li].from !== "me") { lt = li; break; } }
      return arr.map(function (m, i2) {
        return (i2 === lt ? "▶ " : "") + (m.from === "me" ? "卖家" : "客户") + "：" + m.text;
      }).join("\n");
    })();
    /* 显式负信息：档案没记录认证时写出来，防模型"做欧洲市场→肯定有CE"式推理幻觉 */
    var hasCert = (buyer.context || []).some(function (c) {
      return /认证|证书|检测报告|test report|\bCE\b|RoHS|REACH|\bUL\b|FDA|UKCA/i.test(String(c.k) + String(c.v));
    });
    var certNeg = hasCert ? "" : "；认证/检测报告=档案未记录，即状态未知：声称\"有\"和断言\"肯定没有\"都禁止，唯一允许的说法是\"让 QC 核实状态后回你\"";
    /* v1.2.12「读→定」：最近一次态势研判进简报，suggest/expand/localize/extract 全部吃到 */
    var readLine = (buyer.lastRead && buyer.lastRead.posture)
      ? "\n最近研判：" + buyer.lastRead.posture +
        (buyer.lastRead.concern ? "｜在意：" + buyer.lastRead.concern : "") +
        (buyer.lastRead.warm && buyer.lastRead.warm !== "持平" ? "｜温度：" + buyer.lastRead.warm : "") +
        (buyer.lastRead.evidence ? "｜依据：「" + buyer.lastRead.evidence + "」" : "")
      : "";
    return "客户：" + buyer.name + "（" + buyer.country + "，" + buyer.company + "）" +
      "｜谈单阶段：" + Mock.STAGES[buyer.stage] + "｜意向分：" + buyer.intent + readLine +
      "\n档案：" + (buyer.context || []).map(function (c) { return c.k + "=" + c.v; }).join("；") + certNeg +
      (buyer.profile ? "\n国家画像：" + buyer.profile.address + " / " + buyer.profile.style : "") +
       (buyer.memory ? "\n客户长期记忆（来自导入的过往聊天记录总结，重要背景，回答涉及这些话题时必须一致）：" + buyer.memory.slice(0, 800) : "") +
       "\n最近对话（▶＝客户最近一条）：\n" + last15 + personaLine();
  }

  /* ===== F5 语言闸门（2026-10-30 Phil「选了葡萄牙语依然出英语」·整个修复） =====
     提示词铁律A 只"要求"目标语言，模型被英语对话史+英语回合底稿锚住会照吐英语，
     而旧纠正只查中文泄漏——英语输出无声通过。现加机械闸门：
     ① 确定性检测：目标非英语而输出是英语（无变音符号+英语功能词≥2）/ 目标文字系统缺失（日韩俄阿土）
     ② 命中 → 强纠正重试一次（对话与底稿逐句翻译成目标语言）
     ③ 仍错 → suggest/expand 打 ⛔ 标（人工改完再发）、localize 显式报错——绝不静默放行英语 */
  /* v1.28.0→v1.28.2：F5 救援通道统一助手——o.text 语言错误（重试后仍错，或整段英语直接跳过重试）→
     喂 localize 译员引擎（句数/事实/币种守恒，只换语言）：成功＝换文＋rescued 标＋清语言类标记
     （业务红线 blockReasons 不受影响）；失败（译文再未过闸）＝保留原标记，绝不静默放行 */
  function rescueLang(o, lang, needForeign, buyer) {
    return window.LLM.localize(String(o.text || ""), buyer).then(function (rr) {
      var tr = (rr && rr.text) ? String(rr.text).trim() : "";
      if (!tr || (needForeign && cjkLeak(tr, lang)) || wrongLang(tr, lang)) throw new Error("救援译文未过语言闸门");
      o.text = tr; o.rescued = true;
      if (o.wrongLang) o.wrongLang = "";
      if (o.blockReasons) {
        o.blockReasons = o.blockReasons.filter(function (x) { return !/仍是英语|含中文/.test(String(x)); });
        o.blocked = o.blockReasons.length > 0;
      }
      return o;
    }).catch(function () { return o; });
  }
  /* v1.25.0（Phil「日语、德语等还是有问题」）：[一-龥] 区间与日文字形完全重叠——
     四条生成路（suggest/localize/translateScript/expand）都拿"含 CJK＝中文泄漏"判定，正确日语
     （必然含汉字）必被误标「含中文」→ 强纠正重试时还劝模型"不得出现中文"→ 要么报错、
     要么逼出无汉字纯假名日语。判据：目标日语且文本含平/片假名＝日语文本，汉字是合法日语汉字；
     无假名而有 CJK＝真中文，照拦 */
  function cjkLeak(s, target) {
    s = String(s || "");
    if (target === "日语" && /[\u3040-\u30ff]/.test(s)) return false;
    return /[一-龥]/.test(s);
  }
  /* v1.26.0（Phil「还有哪些外语有问题」全语种审计）三处修：
     ① 土耳其语误伤：旧判据"无 [ığşöüİĞŞ] 字符＝串台"——土耳其语常用 ASCII 拼写
        （Merhaba, evet, fiyat 10$ 一个特征字符都没有）→ 正常输出必被误拦。改德语同款正向闸门：
        ≥2 土耳其功能词＝确认土耳其语；含特征字符＝确认；零特征＋≥4 拉丁词＝串台；短消息放行
     ② 罗曼语漏判（西/法/意/葡）：isEnglishLike 见"带变音符号"即否决——英语里含一个带重音的
        专有名词（Hello we ship to São Paulo, the price is...）整句漏过。补密度闸：
        ≥3 个英语功能词＝实质英语，不管有没有变音符号
     ③ 混写误伤（日/韩/俄/阿/中目标）：JS \b 词边界按 ASCII 算——目标文字里嵌 2 个英语商务借词
        （네, sample price 확인합니다）就被判英语。目标文字系统在场时阈值 2→3；
        中文目标补"全无 CJK＝非中文"检查（旧闸只拦无变音符号且功能词≥2 的英语） */
  var LATIN_DIACRITICS = /[àáâãäçèéêëìíîïðñòóôõöøùúûüýœ]/;
  var EN_FUNC = /\b(the|you|your|we|our|is|are|was|were|for|with|can|will|would|that|this|these|it|its|if|not|please|thank|thanks|hello|ok|okay|fine|good|sure|right|now|price|units?|order|sample|factory|shipping|delivery|product|start|need|want|get|same|stays?|keeps?|ships?|send|sent|low|best|more|new)\b/i;
  var DE_FUNC = /\b(und|oder|aber|der|die|das|den|dem|ist|sind|war|wir|ihr|nicht|auch|noch|sehr|bitte|danke|guten|gute|hallo|preis|lieferung|lieferzeit|menge|stück|bestellung|senden|erhalten|können|konnen|woche|tag|zahlung|versand)\b/i;
  var TR_FUNC = /\b(merhaba|selam|ve|ama|veya|mi|mı|mu|mü|ne|nedir|lutfen|lütfen|tesekkurler|teşekkürler|tesekkur|teşekkür|fiyat|fiyati|fiyatı|fiyatlar|fiyatları|aded|adet|miktar|siparis|sipariş|kargo|teslim|teslimat|odeme|ödeme|evet|hayir|hayır|bizim|sizin|icin|için|daha|cok|çok|iyi|gun|gün|hafta|yeni|ucuz|parca|parça|ucret|ücret|ucreti|ücreti|urun|ürün|boyut|renk|toplam|diger|diğer|gore|göre|hazir|olur|tabii|elbette|bir|az|biraz|kapi|kapı|yuksek|yüksek|gonder|gönder|gonderim|gönderim|kalite|tedarik|stok)\b/i;
  var ROMANCE = { "西班牙语": 1, "法语": 1, "意大利语": 1, "葡萄牙语": 1 };
  function isEnglishLike(t) {
    t = String(t || "");
    if (!/[a-zA-Z]/.test(t)) return false;
    if (LATIN_DIACRITICS.test(t)) return false; /* 带变音符号 ≠ 纯英语（罗曼语目标另有 ≥3 密度闸兜底） */
    var hits = t.match(new RegExp(EN_FUNC.source, "gi")) || [];
    return hits.length >= 2; /* 阈值 2：单词误伤（如葡语里的 "ok"）不算英语 */
  }
  function wrongLang(text, target) {
    target = String(target || "").replace(/（[^）]*）/g, ""); /* 归一：葡萄牙语（巴西）→ 葡萄牙语 */
    if (!target || target === "英语") return false; /* 英语=兜底语言，不拦 */
    var t = String(text || "");
    if (!t.trim()) return false;
    var enHits = (t.match(new RegExp(EN_FUNC.source, "gi")) || []).length;
    /* v1.26.0③：目标有专属文字系统时——在场：混入 ≥3 英语功能词才算实质英语（2 个商务借词放行）；
       缺席：≥2 即拦（与旧 isEnglishLike 同口径，且不因变音符号漏判） */
    var ownScript = target === "日语" ? /[\u3040-\u30ff]/
      : target === "韩语" ? /[\uac00-\ud7a3]/
      : target === "俄语" ? /[\u0400-\u04ff]/
      : target === "阿拉伯语" ? /[\u0600-\u06ff]/
      : target === "中文" ? /[一-龥]/ : null;
    if (ownScript) {
      if (ownScript.test(t)) { if (enHits >= 3) return true; }
      else if (enHits >= 2) return true;
    } else if (isEnglishLike(t)) return true; /* 目标非英语却输出英语——Phil 实锤场景（含目标中文出英语） */
    if (target === "日语" && !/[\u3040-\u30ff]/.test(t)) return true;
    if (target === "韩语" && !/[\uac00-\ud7a3]/.test(t)) return true;
    if (target === "阿拉伯语" && !/[\u0600-\u06ff]/.test(t)) return true;
    if (target === "俄语" && !/[\u0400-\u04ff]/.test(t)) return true;
    if (target === "中文" && !/[一-龥]/.test(t)) return true; /* v1.26.0③：中文目标全无 CJK＝非中文（纯假名日语/纯拉丁文） */
    if (target === "土耳其语") {
      /* v1.26.0①：正向特征闸门（镜像德语）——ASCII 拼写的土耳其语不再误拦 */
      var trHits = (t.match(new RegExp(TR_FUNC.source, "gi")) || []).length;
      if (trHits >= 2) return false;
      if (/[ığşöüİĞŞ]/.test(t)) return false;
      var trLat = t.split(/\s+/).filter(function (w) { return /[a-zA-Z]{2,}/.test(w); }).length;
      if (trLat >= 4) return true; /* 零土耳其特征＋≥4 拉丁词＝串台（如 "OK, yes, ten dollars each"） */
      return false;
    }
    if (target === "德语") {
      /* v1.25.0：德语加正向特征闸门——≥2 个德语功能词＝确认德语（变音符号已让 isEnglishLike 放行，
         这里兜住"无变音符号的德语"）；0 个德语特征＋≥4 个拉丁词＝误发（英语功能词不足 2 个的漏网/
         其他语言串台）；短消息（<4 拉丁词）放行，防误伤 "Ja, klar." 这类 */
      var deHits = (t.match(new RegExp(DE_FUNC.source, "gi")) || []).length;
      if (deHits >= 2) return false;
      var latWords = t.split(/\s+/).filter(function (w) { return /[a-zA-Z]{2,}/.test(w); }).length;
      if (latWords >= 4) return true;
      return false;
    }
    /* v1.26.0②：罗曼语目标——带重音专有名词的英语（isEnglishLike 变音符号否决已放行）按密度拦：
       ≥3 个英语功能词＝实质英语；正确罗曼语混 1-2 个英语借词（ok/sample）不误伤 */
    if (ROMANCE[target] && enHits >= 3) return true;
    return false; /* 罗曼语之间互混无法机械区分，上述两闸为主 */
  }

  window.LLM = {
    MODELS: MODELS,
    chat: chat, /* 2026-10-17 导出：供 FB 表单识别等轻量结构化任务复用 */
    active: function () { return _inFlight; }, /* 2026-11-02 导出：在飞的 LLM/FC 调用数（voice.js 判断"云端忙"，STT 熔断延长用） */
    wrongLang: wrongLang, /* 2026-10-30 导出：F5 语言闸门，测试回归用 */
    isEnglishLike: isEnglishLike,
    cjkLeak: cjkLeak, /* v1.25.0 导出：中文泄漏判定（日语汉字感知），测试回归用 */
    situationScan: situationScan, /* 2026-10-30 导出：考试回归用（F1 局面路由） */
    scanLineOf: scanLineOf, /* 2026-10-30 导出：考试回归用（F1 扫描行文本） */
    postcheck: postcheck, /* 2026-10-30 导出：考试回归用（F4 后置校验） */
    F4_CONSTANTS: F4_CONSTANTS, /* 2026-10-30 导出：考试数字对账用（同一份白名单常量） */
    arithSupported: arithSupported, /* 10/30 第九跑导出：考试 ③ 同口径透明算术 */
    configured: function () {
      var c = cfg();
      return !!(c && ((c.key && c.baseUrl) || c.proxyUrl));
    },
    test: function () {
      var c = cfg();
      if (!c || !(c.key || c.proxyUrl)) return Promise.reject(new Error("请先填写 API Key 或云代理地址"));
      return chat("你是测试助手。", "Reply with the single word OK.", { max_tokens: 8, model: c.model });
    },
      translate: function (text, buyer) {
       /* 2026-10-18（Phil）：「记一条」中文对照 ~1 秒内 —— 轻系统提示（纯翻译不需要档案/剧本上下文）
          + nodocs 跳过服务端资料注入 + qwen-flash（热态实测 0.75-0.77s）。
          Phil 成本指令：暂时不用贵模型 → 快模型不可用不再静默降级 qwen-plus，直接报错（autoZh 弹 toast，业务员看得见） */
       /* 2026-10-19：中英混合输入（客户信息表单/带中文标注）也要译——保留中文原样、只译外文部分 */
       return chat("你是外贸翻译。把客户消息译成自然的商务中文：数字、品牌名、型号、证书名、货币单位保留原文；过度客套可简化；若消息里已含中文，保留中文原样、只把外文部分译成中文；不要解释，只输出一个 JSON：{\"zh\":\"译文\"}", String(text || ""), { max_tokens: 2500, temp: 0.2, nodocs: true, model: "qwen-flash", timeout: 15000 })
        .then(function (t) {
          var o = parseJSON(t);
          if (o && o.zh) return String(o.zh);
          /* 2026-10-19（Phil「返回空译文」截图定位）：长消息译文被 max_tokens=300 截断 → JSON 不完整 → 解析为空 → 报"空译文"。
             上限已提至 2500；这里再做截断容错：被截断/被代码围栏包裹/纯文本时尽力提取，长译文中途截断也比整条报错强 */
          var s = String(t || "").replace(/^```(?:json)?/i, "").replace(/```\s*$/, "").trim();
          var m = s.match(/"zh"\s*:\s*"/);
          if (m) {
            var rest = s.slice(m.index + m[0].length);
            var q = rest.lastIndexOf('"');
            if (q >= 0) rest = rest.slice(0, q);
            rest = rest.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\").trim();
            if (rest) return rest;
          }
          return /[一-龥]/.test(s) ? s : null;
        });
    },
      extract: function (text, buyer) {
      return fullSystem(buyer).then(function (sys) {
        return chat(sys, Prompts.extract + "\n\n消息：" + text, { max_tokens: 400, temp: 0.2, scope: buyer.scope });
      }).then(function (t) {
        var o = parseJSON(t);
        return (o && o.fields) || [];
      });
    },
    /* v1.2.12「读」：原 intentDelta 升级为态势研判。delta 兼容原意向分管线；
       nodocs＝读只看客户原话和档案简报，跳过服务端资料注入（省一整轮 bundle 注入的延迟与费用） */
    readMsg: function (text, buyer) {
      /* 2026-10-22（阶段严格判定）：机械硬信号先确定性扫描一遍注入提示词——
         信号命中时 AI 不得低于命中档（除非写明理由），防止"表面读"漏掉硬事实 */
      var scan = (window.U && U.stageScan) ? U.stageScan(buyer, text) : null;
      var deal = (window.U && U.dealOf) ? U.dealOf(buyer) : 5;
      /* 2026-11-09 多业务域：Prompts.read 里那段阶段定义是行李箱六档原文，黄金集压着它，一个字不改。
         其它域在末尾追加本域阶段表并声明优先级（追加式 = 行李箱域永远不经过这里，零回归风险） */
      var dp = window.DealDomain ? DealDomain.of(buyer) : null;
      var stageOverride = (dp && dp.readStageTable)
        ? "\n【本业务域阶段表·覆盖上文所有阶段描述，一律以此为准】\n" + dp.readStageTable + "\n"
        : "";
      var scanLine = scan
        ? "\n机械扫描（确定性硬信号，命中即成立）：" + scan.why + " → 阶段 " + scan.to + (scan.to >= deal ? "（成交信号，stage 给 " + deal + "，等待人工确认标记）" : "")
        : "\n机械扫描：无阶段硬信号（阶段判定纯靠消息事实）。";
      return chat(ctx(buyer), Prompts.read + stageOverride + scanLine + "\n\n消息：" + text, { max_tokens: 260, temp: 0.2, nodocs: true })
        .then(function (t) {
          var o = parseJSON(t);
          if (!o || typeof o.delta !== "number") return null;
          o.delta = Math.max(-15, Math.min(15, Math.round(o.delta)));
          var POST = { "砍价": 1, "比价": 1, "拖延": 1, "试探": 1, "推进": 1, "追问": 1, "正常": 1 };
          var WARM = { "升温": 1, "持平": 1, "降温": 1 };
          if (!POST[o.posture]) o.posture = "";
          if (!WARM[o.warm]) o.warm = "";
          o.reason = String(o.reason || "").slice(0, 16);
          o.concern = String(o.concern || "").slice(0, 24);
          o.evidence = String(o.evidence || "").slice(0, 40);
          /* stage：null=无阶段证据；只收本域管道内的整数档，越界/非数字一律当 null（宁缺毋滥）
             2026-11-09：上界按客户所属域取（行李箱 5，面料 6）——写死 5 会把面料「首单成交」判成无效 */
          o.stage = (o.stage === null || o.stage === "" || o.stage === "null") ? null : Math.round(Number(o.stage));
          var maxSt = (window.U && U.maxOf) ? U.maxOf(buyer) : 5;
          if (o.stage === null || isNaN(o.stage) || o.stage < 0 || o.stage > maxSt) o.stage = null;
          o.stageWhy = String(o.stageWhy || "").slice(0, 16);
          return o;
        });
    },
     /* onChunk（可选）：流式生成时逐包回调（full, delta）；AI 代写「重新生成」用它做打字机预览 */
     suggest: function (buyer, onChunk) {
       var lang = (window.Prompts && Prompts.langOf) ? Prompts.langOf(buyer) : "英语";
      var needForeign = lang !== "中文";
      function leak(list) {
        if (!needForeign || !list) return false;
        for (var i = 0; i < list.length; i++) if (cjkLeak(list[i].text, lang)) return true; /* v1.25.0：日语汉字不再误判为中文泄漏 */
        return false;
      }
      function parse(t) {
        var o = parseJSON(t);
        return { diagnosis: (o && o.diagnosis) || null, list: (o && o.suggestions) || null };
      }
       function call(promptText) {
          /* temp 0.25：编造认证/年份类红线比多样性更要紧，压低随机性；
             max_tokens 1300→900（2026-10-14 提速）：3 条≤50词+诊断实际用不到 1300，砍掉无效尾段 */
          return fullSystem(buyer).then(function (sys) {
            /* F1（2026-10-30）：局面路由——生成前确定性扫描，命中局面只许用该局面的招 */
            return chat(sys + scanLineOf(situationScan(buyer, null), buyer), promptText, { max_tokens: 900, temp: 0.25, onChunk: onChunk, scope: buyer.scope });
          }).then(function (t) {
            var r = parse(t);
            /* F4（2026-10-30）：后置校验——命中打标 blocked（UI 出原因，人工改后发） */
            if (r.list) for (var pi = 0; pi < r.list.length; pi++) {
              var pc = postcheck(r.list[pi].text, buyer);
              if (pc.blocks.length) { r.list[pi].blocked = true; r.list[pi].blockReasons = pc.blocks.map(function (x) { return x.why; }); }
            }
            return r;
          });
       }
       /* F5（2026-10-30）：语言闸门——中文泄漏与"该 X 语却出英语"同闸处理：
          命中强纠正重试一次；重试仍错 → 逐条打 ⛔ 标（界面出原因，人工改完再发），不静默放行 */
       function badReasons(list) {
         var r = [];
         if (leak(list)) r.push("text 字段出现了中文");
         if (list) for (var i = 0; i < list.length; i++) if (wrongLang(list[i].text, lang)) { r.push("输出仍是英语（应为" + lang + "）"); break; }
         return r;
       }
        return call(Prompts.suggest(buyer)).then(function (r) {
          var bad = badReasons(r.list);
          if (!bad.length) return r;
          /* v1.28.2（Phil「写韩语 71 秒才成功」）：纯语言错位（全部条目"仍是英语"）＝模型顽固——
             纠正重试对顽固成功率极低（Phil 韩/德/西实测全部失败），每重试一次白烧 20-30 秒：
             跳过重试，直接逐条救援（localize 译员引擎，句数/事实守恒）。
             混中文（模型音色基本对）保留一次纠正重试。 */
          var langOnly = bad.every(function (x) { return /英语/.test(x); });
          return (langOnly ? Promise.resolve(r) : call(Prompts.suggest(buyer) + "\n\n[纠正] " + bad.join("，") + "，都是错误的。text 必须全部用" + lang + "书写——对话记录和底稿如果是英语，必须逐句翻译成" + lang + "再改写，严禁保留任何英语句子；只有 zh 字段允许中文。")).then(function (r2) {
            if (r2 && r2.list) for (var i = 0; i < r2.list.length; i++) {
              var it = r2.list[i];
              var probs = [];
              if (leak([it])) probs.push("含中文");
              if (wrongLang(it.text, lang)) probs.push("仍是英语（应" + lang + "）");
              if (probs.length) { it.blocked = true; it.blockReasons = (it.blockReasons || []).concat(probs); }
            }
            /* v1.28.0→v1.28.2 救援通道：语言错条目自动转 localize 直译——成功＝换文＋rescued 标
               （界面琥珀色「已自动转直译」）；失败＝保留原 ⛔ 绝不静默放行。
               效果：只要直译引擎在该语言稳定，输出必为目标语言，且顽固场景少烧一次纠正调用 */
            var resJobs = [];
            if (needForeign && r2.list) r2.list.forEach(function (it) {
              var langBad = (it.blockReasons || []).some(function (x) { return /仍是英语|含中文/.test(String(x)); });
              if (!langBad) return;
              resJobs.push(rescueLang(it, lang, needForeign, buyer));
            });
            return (resJobs.length ? Promise.all(resJobs) : Promise.resolve(null)).then(function () { return r2; });
          });
        });
    },
    localize: function (text, buyer) {
      var lang = (window.Prompts && Prompts.langOf) ? Prompts.langOf(buyer) : "英语";
      var needForeign = lang !== "中文";
      /* 2026-11-03（Phil：「逐句直译就按我们说的内容，不要扩展」）：
         旧实现复用 fullSystem（档案+对话+资料库+棋谱+销售红线全家桶）——那是给「写手」的配置，
         每条注入都在劝模型补内容，「不要扩充」只在 user 提示里占一句，权重被淹没＝直译必扩。
         现改为专用「译员」系统提示：不带资料库、不带棋谱，只留国家语气（措辞层面），
         句数守恒＋事实守恒写进铁律。resolve 改为 {text, bloat}（全库仅此一个调用方）。 */
      var cp = (window.CountryProfiles && buyer && buyer.country) ? window.CountryProfiles.get(buyer.country) : null;
      var tone = (cp && cp.style) ? cp.style : "简洁直接";
      var sys = "你是外贸「逐句翻译器」，不是写手。任务：把中文原文一句一句翻译成" + lang + "，翻完即止。\n" +
        "【铁律】\n" +
        "1) 句数守恒：原文几句、译文几句。禁止添加问候语、卖点、反问、催单、展望结尾等原文没有的句子。\n" +
        "2) 事实守恒：原文里的数字/价格/数量/日期/颜色原样保留；原文没有的一个都不许多出现。数字带币种时必须与原文/档案的币种一致（档案写 RMB 1,580 就只能写 RMB，严禁擅自换成 USD）。\n" +
        "3) 只许润色措辞使其地道，不许增删改信息；原文口误/别字可按上下文纠正后再翻。\n" +
        "4) 语气贴合该客户（" + tone + "），但语气只体现在用词和礼貌度上，不得因此多写一句。\n" +
        "5) 输出必须全部用纯" + lang + "（对话史/模板是英语也要逐句转译，禁止照抄英语）。\n" +
        "6) 只输出译文本身：不要解释、不要引号、不要给多个版本。";
      var user = Prompts.localize(buyer) + "\n\n中文原文：" + text;
      /* F6（2026-11-03）膨胀闸门：确定性检测「译文比原文胖」——句数暴涨或冒出原文没有的数字＝模型加戏。
         命中→带【纠正】重试一次；仍胖→放行但打 bloat 标（界面红字提醒核对），绝不静默。 */
      function sents(s) {
        return (String(s || "").replace(/\d\.\d/g, "0x0").match(/[.!?。！？]+/g) || []).length;
      }
      function nums(s) {
        var out = {}, m = String(s || "").replace(/[,\s]/g, "").match(/\d+(?:\.\d+)?/g) || [];
        for (var i = 0; i < m.length; i++) out[m[i]] = 1;
        return out;
      }
      function bloatReason(t) {
        var o = String(t || "");
        var sn = sents(text), on = sents(o);
        var lim = Math.max(220, text.replace(/\s/g, "").length * 5.5);
        if (o.replace(/\s/g, "").length > lim && on > sn + 1) return "译文比原文长太多且句子变多（疑似扩写）";
        var srcN = nums(text), extra = [];
        var om = o.replace(/[,\s]/g, "").match(/\d+(?:\.\d+)?/g) || [];
        for (var i = 0; i < om.length; i++) if (!srcN[om[i]] && extra.indexOf(om[i]) < 0) extra.push(om[i]);
        if (extra.length) return "译文冒出原文没有的数字：" + extra.slice(0, 3).join("、");
        return "";
      }
      /* F7（2026-11-03，r4 人工核查抓出）币种错配闸门：数字对、币种被换＝事实错（实测输出
         "USD 1,580"，档案明写 RMB 1,580）。确定性规则：原文+档案(profile/context/memory)的
         「数字↔币种」配对为准，译文给同一数字配了别的币种 → 拒绝 */
      function curPairs(s) {
        var map = {};
        var rx = /(USD|RMB|EUR|\$|￥|€)\s*([\d][\d,.]*)|([\d][\d,.]*)\s*(USD|RMB)/gi;
        var m;
        while ((m = rx.exec(String(s || "")))) {
          var cur = String(m[1] || m[4] || "").toUpperCase();
          var num = String(m[2] || m[3] || "").replace(/[.,]+$/, "").replace(/,/g, "");
          if (cur === "$") cur = "USD";
          if (cur === "￥") cur = "RMB";
          if (cur === "€") cur = "EUR";
          if (num && cur && !map[num]) map[num] = cur;
        }
        return map;
      }
      function curReason(t) {
        var ref = String(text) + " " + JSON.stringify((buyer && buyer.context) || []) + " " + String((buyer && buyer.memory) || "");
        var so = curPairs(ref), oo = curPairs(t), bad = [];
        for (var k in oo) if (so[k] && so[k] !== oo[k]) bad.push(k + "：档案为" + so[k] + "、译文写成" + oo[k]);
        return bad.length ? "币种错配（" + bad.join("；") + "）" : "";
      }
      /* F5（2026-10-30）：直译也过语言闸门——仍错显式报错（toast 出原因），不静默给英语 */
       function settled(t) {
         if (needForeign && cjkLeak(t, lang)) throw new Error("语言未生效：译文含中文（目标" + lang + "）"); /* v1.25.0：日语汉字放行 */
         if (wrongLang(t, lang)) throw new Error("语言未生效：输出仍是英语（目标" + lang + "），点重试或换按意图扩充");
         return t;
       }
      return chat(sys, user, { max_tokens: 400, temp: 0.3, scope: buyer.scope })
        .then(function (t) {
          var br = "", langErr = null;
          try { t = settled(t); } catch (e) { langErr = e; }
          if (!langErr) br = bloatReason(t) || curReason(t);
          if (langErr || br) {
             var why = langErr ? (/含中文/.test(langErr.message) ? "上一次输出含中文" : "上一次输出仍是英语") : br;
             var noZh = lang === "日语" ? "不得出现中文句子（日语正常使用的汉字保留）" : lang === "中文" ? "" : "不得出现中文"; /* v1.25.0：纠正日语劝删汉字＝逼出坏译文；v1.26.0：目标是中文时此句自相矛盾，去掉 */
             var fixup = langErr ? "正文必须全部用纯" + lang + "书写（英语上下文也要逐句转写成" + lang + "）" + (noZh ? "，" + noZh : "") + "。"
              : (/^币种错配/.test(br) ? "每个数字的币种必须照原文/档案原样写（RMB 就是 RMB、USD 就是 USD），一个都不许换。"
                : "译文必须与原文句数、信息一一对应：删掉所有原文没有的句子/卖点/结尾，不许出现原文以外的数字。");
            return chat(sys, Prompts.localize(buyer) + "\n\n【纠正】" + why + "，错误。" + fixup + "\n\n中文原文：" + text, { max_tokens: 400, temp: 0.2, scope: buyer.scope })
              .then(function (t2) {
                var o2 = settled(t2); /* 语言再错→显式抛（同旧行为） */
                var still = bloatReason(o2) || curReason(o2);
                return { text: o2, bloat: still };
              });
          }
          return { text: t, bloat: "" };
        });
    },
      /* 2026-10-31（话术六步自动翻译）：整段忠实翻译到客户语言（langOf 同口径：手动优先/国家自动）。
         纯翻译系统提示词——不注入资料库/棋谱（话术文本本身是定稿事实源，KB 参与反而会改数）；
         F5 语言闸门与 localize 同构：仍错抛错，调用方拦截（绝不把中文静默发给外语客户） */
      translateScript: function (text, buyer) {
        var lang = (window.Prompts && Prompts.langOf) ? Prompts.langOf(buyer) : "英语";
        var needForeign = lang !== "中文";
        function settled(t) {
          var s = String(t || "").trim();
          if (!s) throw new Error("返回空译文");
          if (needForeign && cjkLeak(s, lang)) throw new Error("语言未生效：译文含中文（目标" + lang + "）"); /* v1.25.0：日语汉字放行 */
          if (wrongLang(s, lang)) throw new Error("语言未生效：输出仍是英语（目标" + lang + "）");
          return s;
        }
        var prompt = (window.Prompts && Prompts.scriptTranslate) ? Prompts.scriptTranslate(buyer) : "把下面的中文翻译成" + lang + "，只输出译文。";
        var sys = "你是一名专业外贸话术译员，只做忠实翻译，不增删不改写业务内容。";
        var user = prompt + "\n\n中文原文：" + text;
        return chat(sys, user, { max_tokens: 600, temp: 0.2, scope: buyer.scope })
          .then(function (t) {
            try { return settled(t); } catch (e) {
               var why = String(e.message).indexOf("含中文") >= 0 ? "上一次输出含中文" : "上一次输出仍是英语";
               var noZh2 = lang === "日语" ? "，不得出现中文句子（日语正常使用的汉字保留）" : lang === "中文" ? "" : "，不得出现中文"; /* v1.26.0：中文目标去掉自相矛盾句 */
               return chat(sys, prompt + "\n\n【纠正】" + why + "，错误。译文必须全部用纯" + lang + "书写" + noZh2 + "。数字/术语/人名逐字保留。\n\n中文原文：" + text, { max_tokens: 600, temp: 0.1, scope: buyer.scope })
                .then(settled);
            }
          });
      },
      /* 按意图扩充：返回 {text, zh}；F5 语言闸门——重试仍错打 wrongLang 标（界面红字，人工改完再发） */
      expand: function (text, buyer) {
       var lang = (window.Prompts && Prompts.langOf) ? Prompts.langOf(buyer) : "英语";
       var needForeign = lang !== "中文";
       var base = Prompts.expand(buyer) + "\n\n卖家写的意图：" + text;
      function settle(o) {
        if (!o || !o.text) throw new Error("扩充结果无法解析");
        if (needForeign && cjkLeak(String(o.text), lang)) throw new Error("含中文"); /* v1.26.0：与 suggest/localize 同口径，日语汉字不再误判（v1.25.0 漏了这条路） */
        if (wrongLang(o.text, lang)) throw new Error("仍是英语");
        return o;
      }
       return fullSystem(buyer).then(function (sys) {
           /* 2026-11-02：max_tokens 500→600，容纳"先看后写"骨架字段（buyerLast/check）
              2026-11-02（Phil：模型升档）：方式①扩充单独升 qwen-plus——"先看后写"骨架 + 15 条上下文
              对指令遵循的要求超出 flash 档；成本可忽略（约 4k 输入+300 输出 ≈ 0.004 元/次，
              百炼价 plus 0.8/2 元每百万 token，一天 100 次 < 5 毛）。10-18 全局成本纪律不变
              （其余调用仍默认 flash）；plus 在端点不可用时自动回退 flash，不阻塞业务员 */
           return chat(sys, base, { model: "qwen-plus", fallbackModel: "qwen-flash", max_tokens: 600, temp: 0.4, scope: buyer.scope })
            .then(function (t) {
              var o = parseJSON(t);
              try { return settle(o); } catch (e1) {
                var why = String(e1.message) === "含中文" ? "上一次 text 字段含中文" : (String(e1.message) === "仍是英语" ? "上一次输出仍是英语" : "");
                if (!why) throw e1; /* 解析类错误不重试，直接抛 */
                /* v1.28.2（Phil「写韩语 71 秒才成功」）：整段仍是英语＝模型顽固，纠正重试成功率极低
                   （Phil 韩/德/西实测全部失败）＝白烧一次 qwen-plus 20-30 秒 → 直接救援（localize 走 flash，更快）。
                   混中文（音色基本对）保留一次纠正重试 */
                if (String(e1.message) === "仍是英语") {
                  o.wrongLang = "仍是英语（应" + lang + "）";
                  return rescueLang(o, lang, needForeign, buyer);
                }
                   return chat(sys, base + "\n\n【纠正】" + why + "，错误。text 必须全部用纯" + lang + "书写（英语上下文也要逐句转写成" + lang + "），只有 zh 允许中文。", { model: "qwen-plus", fallbackModel: "qwen-flash", max_tokens: 600, temp: 0.2, scope: buyer.scope })
                 .then(function (t2) {
                  var o2 = parseJSON(t2);
                  if (!o2 || !o2.text) throw new Error("扩充结果无法解析");
                  if (needForeign && cjkLeak(String(o2.text), lang)) o2.wrongLang = "含中文"; /* v1.26.0：日语汉字不再误判 */
                  else if (wrongLang(o2.text, lang)) o2.wrongLang = "仍是英语（应" + lang + "）";
                  /* v1.28.0→v1.28.2 救援通道：重试仍语言错 → 自动转 localize 直译，成功清标打 rescued，失败留 ⛔ */
                  return o2.wrongLang ? rescueLang(o2, lang, needForeign, buyer) : Promise.resolve(o2);
                 });
              }
            });
       });
     }
  };
})();

