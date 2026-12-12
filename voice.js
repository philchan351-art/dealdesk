/* ===== 语音输入组件：按一下开始聆听、再按一下结束 → 云端 /stt 识别 → 回调文字（各输入框复用，与买家页麦克风同一套链路） ===== */
(function () {
  "use strict";
  var MediaRec = window.MediaRecorder || window.webkitMediaRecorder;
  var MIME_PREF = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4", "audio/mp4;codecs=mp4a.40.2", "audio/aac"];
  var actx = null;
  /* 2026-10-18（Phil："点了 Allow 第二次还要 Allow"＋"以为是录音"）：
     ① 页面级"保温流"：在系统不持久记忆授权的环境（微信内置浏览器/无痕模式）里，
        每次 getUserMedia 都会弹系统框。改为首次按压取得流后保持（不立即停），
        20 秒内的后续按压直接复用 → 同一次进页最多弹 1 次；切后台/锁屏/离页立即释放。
     ② 10-16 死流教训照旧生效：只在 track live 时复用；复用到空录音立即丢弃保温流重新现取 */
  var warmStream = null, warmTimer = null, WARM_TTL = 20000;
  var warmUsers = 0;    /* 正在用保温流录音的数量（2026-10-19 点按模式：聆听可持续超过 20s，空闲计时不得掐断录音） */
  var activeRec = null; /* 正在录音的 MediaRecorder（切后台/离页先停它，绝不让麦克风指示标后台常亮） */
  function warmLive() {
    if (!warmStream) return false;
    try { var t = warmStream.getAudioTracks()[0]; return !!(t && t.readyState === "live"); } catch (e) { return false; }
  }
  function releaseWarm() {
    if (warmTimer) { clearTimeout(warmTimer); warmTimer = null; }
    if (warmUsers > 0) { refreshWarm(); return; }
    if (warmStream) { try { warmStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} warmStream = null; }
  }
  function refreshWarm() {
    if (warmTimer) clearTimeout(warmTimer);
    warmTimer = setTimeout(releaseWarm, WARM_TTL);
  }
  function acquireStream() {
    if (warmLive()) { refreshWarm(); return Promise.resolve(warmStream); }
    if (warmStream) releaseWarm(); /* 保温流已死（iOS 挂后台会杀流）：丢弃重新现取 */
    return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
      if (warmStream && warmStream !== s) { try { warmStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} }
      warmStream = s; refreshWarm();
      return s;
    });
  }
  try {
    /* 切后台/锁屏/离页：先停掉进行中的录音（走 onstop 正常收口），再强制释放保温流
       （warmUsers 守卫只防"页面内使用中"被 20s 空闲计时掐断；离页时直接清零强放——
       绝不让麦克风指示标在后台亮着） */
    window.addEventListener("pagehide", function () { try { if (activeRec) activeRec.stop(); } catch (e) {} warmUsers = 0; releaseWarm(); });
    document.addEventListener("visibilitychange", function () { if (document.hidden) { try { if (activeRec) activeRec.stop(); } catch (e) {} warmUsers = 0; releaseWarm(); } });
  } catch (e) {}
  function beep(freq, dur) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!actx) actx = new AC();
      if (actx.state === "suspended") actx.resume();
      var t0 = actx.currentTime;
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = "sine"; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(actx.destination);
      o.start(t0); o.stop(t0 + dur + 0.05);
    } catch (e) {}
  }
  function fmtOf(mime) {
    mime = String(mime || "").toLowerCase();
    if (mime.indexOf("mp4") >= 0 || mime.indexOf("aac") >= 0) return "m4a";
    if (mime.indexOf("mp3") >= 0 || mime.indexOf("mpeg") >= 0) return "mp3";
    if (mime.indexOf("wav") >= 0 || mime.indexOf("pcm") >= 0) return "wav";
    if (mime.indexOf("ogg") >= 0 || mime.indexOf("opus") >= 0) return "ogg";
    if (mime.indexOf("webm") >= 0) return "webm";
    return "m4a";
  }
  function b64(blob, cb) {
    var fr = new FileReader();
    fr.onload = function () { cb(String(fr.result || "").split(",")[1] || ""); };
    fr.onerror = function () { cb(""); };
    fr.readAsDataURL(blob);
  }

  /* ---- 麦克风权限状态 & "被禁止"常驻恢复面板（2026-10-16）----
     toast 6.5 秒就消失，业务员根本没看完就没了；面板常驻，
     去设置里改完回来点"测试"，形成闭环 */
   var deniedPanel = null;
   /* 2026-10-17「每次都要重新 Allow」根因修复：iOS 麦克风权限是网站级持久设置
      （设置→Safari→网站设置→麦克风）。反复弹窗 = ① 无痕模式（永不记忆）② 站点没设"总是允许"。
      首次授权成功后每天提醒一次去系统设置设"总是允许"，从根上消灭反复弹窗 */
    function noteGrant(repeat) {
      /* repeat=true：本会话刚授权过但系统又弹窗（= 环境不记忆授权，如微信/无痕）→ 给更准的诊断 */
      try {
        localStorage.setItem("dd_mic_ever_granted", String(Date.now()));
        var today = new Date().toDateString();
        if (localStorage.getItem("dd_mic_perm_hint") === today) return;
        localStorage.setItem("dd_mic_perm_hint", today);
        setTimeout(function () {
          if (repeat) {
            App.toast("系统没记住刚才的 Allow——多半用了隐私模式（Safari 地址栏紫色 Private / Chrome「私密标签页」，都不记授权），或该浏览器里没把本站设为允许。彻底解法：Chrome 点地址栏左侧 ⓘ→网站设置→麦克风→允许；Safari 去 设置→Safari→网站→麦克风→允许", 20000);
          } else {
            App.toast("麦克风已记住。若以后还反复弹 Allow：多半是隐私模式（不记授权）或浏览器里没设允许——Chrome：地址栏左侧 ⓘ→网站设置→麦克风→允许", 16000);
          }
        }, 1500);
      } catch (e) {}
    }
   function micState() {
    try {
      if (navigator.permissions && navigator.permissions.query) {
        return navigator.permissions.query({ name: "microphone" }).then(function (st) { return st.state; }).catch(function () { return "unknown"; });
      }
    } catch (e) {}
    return Promise.resolve("unknown");
  }
  function hideDeniedPanel() {
    if (deniedPanel) { deniedPanel.remove(); deniedPanel = null; }
  }
  function showDeniedPanel() {
    if (deniedPanel) return;
    var phone = document.querySelector(".phone");
    if (!phone) { App.toast("麦克风被禁止：Chrome 点地址栏左侧 ⓘ→网站设置→麦克风→允许；Safari 去 设置→Safari→网站→麦克风→允许", 10000); return; }
    var el = document.createElement("div");
    el.className = "mic-denied";
    /* 2026-10-18（Phil 主用 Chrome）：Chrome 与 Safari 的网站权限互不相通，按你用的浏览器走对应路径 */
    var gtStyle = "font-size:12px;font-weight:800;margin:9px 0 3px;color:var(--brand-deep,#9a6a10)";
    el.innerHTML =
      '<div class="md-head">🎤 麦克风被禁用 <button class="md-x" type="button">✕</button></div>' +
      '<div class="md-sub">这是浏览器层的设置，不是软件坏了。按你用的浏览器选一路：</div>' +
      '<div style="' + gtStyle + '">Chrome（你的常用浏览器）</div>' +
      '<ol class="md-steps">' +
      '<li>点地址栏<b>左侧的 ⓘ 图标</b>（有的版本显示成字母 a）</li>' +
      '<li>点 <b>「网站设置」</b>（或「网站权限」）</li>' +
      '<li>把 <b>麦克风</b> 拨成 <b>允许</b>（= 总是允许，以后永不再弹）</li>' +
      '</ol>' +
      '<div style="' + gtStyle + '">Safari</div>' +
      '<ol class="md-steps">' +
      '<li>桌面打开 <b>「设置」</b>（灰色齿轮）→ 滑到底点 <b>「Safari 浏览器」</b></li>' +
      '<li>再滑到「网站」区点 <b>「麦克风」</b>，把 <b>DealDesk</b> 拨成 <b>允许</b></li>' +
      '</ol>' +
      '<div class="md-sub">若<b>每次</b>都要重新点 Allow：先确认没开隐私模式——Safari 的无痕（地址栏紫色 Private）和 Chrome 的「私密标签页」都永不记忆授权。</div>' +
      '<button class="md-retry" type="button">✅ 我设置好了，点我测试</button>';
    phone.appendChild(el);
    deniedPanel = el;
    el.querySelector(".md-x").addEventListener("click", hideDeniedPanel);
     el.querySelector(".md-retry").addEventListener("click", function () {
       acquireStream().then(function (s) {
         noteGrant(false);
         hideDeniedPanel();
          App.toast("麦克风已恢复，按一下说话即可（本会话内无需再点 Allow）");
       }).catch(function () {
        App.toast("还没成功：确认改的是 dealdesk 这个网站的麦克风（列表里找带 dealdesk 的地址）", 5000);
      });
    });
  }

  /* 2026-10-17：移除 warmup（首次触摸自动申请麦克风）——Phil 反馈"重新进入软件一定会弹、还会自动打开录音，这是bug"。
     麦克风只在按下「按住说话」时申请；被点 Cancel 时走常驻恢复面板兜底 */

  /* attach(btnEl, targetEl, opts)：
     targetEl 是 <input> 或 <textarea>；识别出的文字默认追加到 target
     opts: { onResult(text, target), placeholder(默认"🎤 按一下说话"), busyText }
     2026-10-19（Phil：「调整为按一下就直接语音，再按一下结束这样的模式」）：
     "按住说话"改"点按开关"——第 1 下=开始聆听（按钮转绿+提示音），第 2 下=结束并转成文字；
     转文字期间再按无效；单次录入硬上限 60 秒（绿色按钮上实时倒计时，说话的人看得见进度）；
     保温流/权限恢复面板/只转写不存录音 全部沿用。 */
   /* 2026-10-26（Phil 要求：设立机制）——语音转化失败反馈铁律：
      任何失败出口必须给出「原因类别 + 人话 + 下一步动作」，禁止静默失败、禁止甩技术黑话 */
  /* 2026-11-02（Phil：连续语音第 2/3 次识别超时/识别不了）：/stt 与 /llm 同一个 FC 实例，
     识别会排在在飞的自动扩充/翻译后面 → 手机侧 41s 熔断先炸。两道加固：
     ① LLM 在飞时熔断预算自适应 +35s（见 sttUpload），把假超时变成多等一会儿；
     ② 熔断时若云端在忙，提示改说真话，不再甩锅「信号弱/语音太长」。 */
  var sttLlmBusy = 0; /* STT 开始时快照（sttFailReason 在模块作用域，拿不到 attach 闭包变量） */
  function llmBusy() { try { return (window.LLM && LLM.active) ? LLM.active() : 0; } catch (e) { return 0; } }
  function sttFailReason(err, j) {
    if (err) {
      if (err.name === "AbortError") {
        if (llmBusy() > 0 || sttLlmBusy > 0) return "⏳ 云端正忙（翻译/扩充正在跑），识别在排队——稍等几秒再按一下即可，不用换网";
        return "⏱ 识别超时：可能信号弱或语音太长。再按一下，说短一点，或换 Wi‑Fi 重试";
      }
      return "📡 网络异常，识别请求没送到云端（" + String(err.message || "未知错误").slice(0, 40) + "）。检查手机信号后再按一下";
    }
    var e = j && j.error ? String(j.error) : "";
    if (!e) return "🔇 没识别到内容。请靠近手机、说大声一点，再试一次";
    if (/无有效语音|为空|empty/i.test(e)) return "🔇 没识别到有效语音（可能没采到声音或背景太吵）。到安静处、靠近麦克风再试一次";
    if (/超时|耗时|timeout/i.test(e)) return "⏱ 云端识别超时/耗时过长（信号弱或语音太长）。再按一下说短一点，或换 Wi‑Fi 重试";
    if (/内部错误|响应异常|HTTP/i.test(e)) return "⚠ 云服务暂时异常（" + e.slice(0, 40) + "）。请过几分钟再试";
    return "⚠ 识别失败：" + e.slice(0, 60);
  }

  function attach(btn, target, opts) {
    opts = opts || {};
    /* 2026-10-18 文案（Phil："我只是想让系统听到我说话，把我的话翻译为文字，而不是录音"；
       10-18 二次反馈"怎么还有录音"→ 全部"录音"措辞清除，统一"聆听/语音转文字"口径） */
    var DEFAULT = opts.placeholder || "🎤 按一下说话 · 语音转文字";
    var LISTEN = "正在听… 再按一下结束";
    var busyText = opts.busyText || "听到了，正在转成文字…";
    var MAX_MS = 60000; /* 2026-10-19（Phil）：语音录入硬上限 60 秒，绿色按钮上实时倒计时让说话的人知道进度 */
    var rec = null, phase = "idle", pendingStop = false, graceStop = false, wasWarm = false, maxTimer = null, remain = 0;
    /* 2026-10-25（Phil：长语音后"第二次按，一点都没反应"）：开麦阶段（phase=starting）
       此前无超时——permissions.query/getUserMedia 卡住时按钮永久停在"正在开启麦克风…"，
       之后每次按键都落进 stopMic 分支被静默吞掉。加 12s 看门狗：超时自动复位并给出可操作提示 */
    var startSeq = 0, startWatch = null;
    function armStartWatch() {
      startSeq++;
      var tok = startSeq;
      if (startWatch) clearTimeout(startWatch);
      startWatch = setTimeout(function () {
        startWatch = null;
        if (phase === "starting") {
          resetUI();
          App.toast("麦克风没打开（系统授权框可能卡住了）。再按一下重试；若一直如此，检查浏览器的麦克风权限", 6000);
        }
      }, 12000);
      return tok;
    }
    function disarmStartWatch() { if (startWatch) { clearTimeout(startWatch); startWatch = null; } }
    /* 2026-10-25（Phil：识别速度还是很慢）：录音期间每 6 秒一片、后台并行送 /stt（并发 4）——
       松手时大部分文字已回来，只等最后 1~2 片。服务端零改动（每片就是一次普通 /stt 调用）。 */
    var partJobs = [], partInFlight = 0, partAborts = [], sttTick = null, sttWatchdog = null, sttAcRef = null, sttUserAbort = false, recFmt = "webm", fastMode = false, recCounter = 0;
    var lastVoiceValue = null; /* 2026-10-26（Phil：第二条语音没覆盖第一条）：记录上次语音写入后的完整内容，用于判断"用户动没动过" */
    function partPump() {
      for (var i = 0; i < partJobs.length; i++) {
        if (partInFlight >= 4) return;
        var P = partJobs[i];
        if (P.state !== "queued") continue;
        P.state = "sending"; partInFlight++;
        var pc = window.AbortController ? new AbortController() : null;
        partAborts.push(pc);
        var pT = setTimeout(function () { if (pc) { try { pc.abort(); } catch (e2) {} } }, 25000);
        b64(P.blob, function (pb) {
          if (P.state !== "sending") return; /* 已取消 */
          var s2 = Store.getSettings() || {};
          var cc = s2.llm || {}, cl = s2.cloud || {};
          if (!cc.proxyUrl && cl.proxyUrl) cc.proxyUrl = cl.proxyUrl;
          var au = window.Auth && Auth.get();
          if (!cc.proxyUrl || !au || !au.session) {
            /* 未配置/未登录：整段路径会给可见提示，片这里静默失败（触发整段兜底） */
            P.state = "failed"; clearTimeout(pT); partInFlight = Math.max(0, partInFlight - 1); partPump();
            return;
          }
          var pd = {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-dealdesk-session": au.session },
            body: JSON.stringify({ audio: pb, format: recFmt })
          };
          if (pc) pd.signal = pc.signal;
          fetch(String(cc.proxyUrl).replace(/\/+$/, "") + "/stt", pd)
            .then(function (r2) { return r2.json(); })
            .then(function (j2) {
              /* 2026-10-25（Phil：长语音只记录前几秒）：错误响应（解不开/限流/故障）必须计失败——
                 此前当"静音空"处理，拼接会把只有前几秒的文字当成全文交出去 */
              P.state = (j2 && j2.error) ? "failed" : ((j2 && j2.text) ? "done" : "empty");
              P.text = (j2 && j2.text) || "";
            })
            .catch(function () { if (P.state === "sending") P.state = "failed"; })
            .then(function () {
              clearTimeout(pT);
              partInFlight = Math.max(0, partInFlight - 1);
              partPump();
            });
        });
      }
    }
    function killParts() {
      partAborts.forEach(function (pc) { if (pc) { try { pc.abort(); } catch (e2) {} } });
      partAborts = [];
      partJobs.forEach(function (P) { if (P.state === "queued" || P.state === "sending") P.state = "failed"; });
      partInFlight = 0;
    }
    function setLabel(t) { if (btn) btn.textContent = t; }
    function setCls(on, which) {
      if (!btn) return;
      btn.classList.remove("rec", "busy");
      if (on) btn.classList.add(which || "rec");
    }
    function stopCountdown() { if (maxTimer) { clearInterval(maxTimer); maxTimer = null; } }
    function startCountdown() {
      stopCountdown();
      remain = MAX_MS / 1000;
      setLabel(LISTEN + " · " + remain + "s");
      maxTimer = setInterval(function () {
        remain--;
        if (remain <= 0) { stopCountdown(); if (phase === "listening") stopMic(); return; }
        if (phase === "listening") setLabel(LISTEN + " · " + remain + "s");
      }, 1000);
    }
    function resetUI() { stopCountdown(); phase = "idle"; setCls(false); setLabel(DEFAULT); killParts(); if (sttTick) { clearInterval(sttTick); sttTick = null; } if (sttWatchdog) { clearTimeout(sttWatchdog); sttWatchdog = null; } sttAcRef = null; }
    function stopStream() {
      if (rec && rec.stream) {
        if (rec.stream === warmStream) return; /* 保温流由页面级统一管理（TTL/切后台释放），每次录完不停——停了下次又要弹授权 */
        try { rec.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      }
    }
    function stopMic() {
      /* 第 2 下=结束。录音还没真正开始就按（典型：权限弹窗还没关）→ 标记为"被中断"，
         开始后立刻停；空录音的提示要说明原因，免得用户以为软件坏了 */
      if (rec && rec.state === "recording") { try { rec.stop(); } catch (e) {} }
      else { graceStop = true; pendingStop = true; }
    }
    /* 2026-10-19（Phil「语音转文字慢」实测定位）：云端识别本身 <1s（15-45s 音频 server 680-850ms），
       慢的是 FC 实例闲置(>60s)后冷启动 + 手机上传。第 1 下点按开麦的瞬间先打一个免鉴权 /healthz
       ——用户说话的这 3-60 秒里实例必然预热完成，第 2 下的 STT 请求直接命中热实例。 */
    function prewarm() {
      try {
        var s = Store.getSettings() || {};
        var c = s.llm || {}, cl = s.cloud || {};
        if (!c.proxyUrl && cl.proxyUrl) c.proxyUrl = cl.proxyUrl;
        if (c.proxyUrl) fetch(String(c.proxyUrl).replace(/\/+$/, "") + "/healthz", { method: "GET" }).catch(function () {});
      } catch (e) {}
    }
    function startMic() {
      if (!MediaRec) { App.toast("此浏览器用不了麦克风，请直接打字"); return; }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { App.toast("当前环境不支持麦克风（试试 Safari/Chrome）"); return; }
      prewarm();
      phase = "starting";
      pendingStop = false;
      graceStop = false;
      wasWarm = warmLive();
      var startTok = armStartWatch();
      var myRecId = ++recCounter; /* 本轮录音编号：异步预检回来时若已开始新一轮录音，旧流程作废 */
      partJobs = []; partInFlight = 0; partAborts = []; /* 每次录音前清空上一次的切片任务 */
      setCls(true, "rec"); setLabel("正在开启麦克风…");
      micState().then(function (st) {
        if (st === "denied") { resetUI(); showDeniedPanel(); return; }
        var repeat = false;
        try { repeat = st === "prompt" && !!localStorage.getItem("dd_mic_ever_granted"); } catch (e) {}
        beep(880, 0.12);
        acquireStream().then(function (stream) {
          if (startSeq !== startTok) return; /* 已有新一轮点按接手（看门狗复位后用户重按），这条迟到结果作废 */
          if (phase !== "starting") { releaseWarm(); return; } /* 看门狗已复位：丢弃迟开的流，别让麦克风指示标漏亮 */
          disarmStartWatch();
          noteGrant(repeat);
           var mime = "";
           for (var i = 0; i < MIME_PREF.length; i++) {
             if (MediaRec.isTypeSupported && MediaRec.isTypeSupported(MIME_PREF[i])) { mime = MIME_PREF[i]; break; }
           }
           recFmt = fmtOf(mime); /* 后台切片与整段必须同一容器格式 */
          var chunks = [], recT0 = 0;
          /* 2026-10-20（Phil「15 秒语音等 10 秒以上」）：实测热实例识别仅 1.2-1.4s、冷启动也只 +1.2s，
             大头是手机上传——默认 AAC 码率下 15s 音频 b64 后约 200KB，上行 200kbps 就要 8s。
             压到 32kbps 单声道（语音识别足够，模型内部还会重采样）→ 上传量约 1/3。
             个别内核不认 audioBitsPerSecond 时回退无参构造 */
          try {
            rec = mime ? new MediaRec(stream, { mimeType: mime, audioBitsPerSecond: 32000 }) : new MediaRec(stream, { audioBitsPerSecond: 32000 });
          } catch (err) {
            try { rec = mime ? new MediaRec(stream, { mimeType: mime }) : new MediaRec(stream); }
            catch (err2) { stopStream(); resetUI(); App.toast("没听清你的声音：" + err2.message); return; }
          }
           /* 2026-10-25（Phil：长语音只记录前几秒）：webm 的 timeslice 切片里只有第一片带文件头，
             后续片单独解码会失败（云端报错/幻觉）。修：把第一片头部的头（到第一个 Cluster 之前）
             拼到每片前面，让每片可独立解码。chunks[] 保持原始片不动（整段兜底用）。 */
          var webmHeader = null, partSeq = 0;
          function webmPartBlob(evData, isFirst) {
            if (recFmt !== "webm") return evData;
            if (isFirst) {
              var fr = new FileReader();
              fr.onload = function () {
                var u8 = new Uint8Array(fr.result);
                for (var k = 0; k + 4 < u8.length; k++) {
                  if (u8[k] === 0x1F && u8[k + 1] === 0x43 && u8[k + 2] === 0xB6 && u8[k + 3] === 0x75) {
                    webmHeader = u8.slice(0, k);
                    break;
                  }
                }
              };
              fr.readAsArrayBuffer(evData);
              return evData;
            }
            return webmHeader ? new Blob([webmHeader, evData]) : evData;
          }
           rec.ondataavailable = function (ev) {
             if (!ev.data || !ev.data.size) return;
             chunks.push(ev.data);
             /* 2026-10-26：录音中顺手提取 webm 文件头（异步、无网络）——
                长语音自动分段时用：第二半段前补头即可独立解码、不重复内容 */
             if (recFmt === "webm" && !webmHeader && partSeq === 0) {
               partSeq = 1;
               var fr = new FileReader();
               fr.onload = function () {
                 var u8 = new Uint8Array(fr.result);
                 for (var k = 0; k + 4 < u8.length; k++) {
                   if (u8[k] === 0x1F && u8[k + 1] === 0x43 && u8[k + 2] === 0xB6 && u8[k + 3] === 0x75) { webmHeader = u8.slice(0, k); break; }
                 }
               };
               fr.readAsArrayBuffer(ev.data);
             }
           };
          rec.onstop = function () {
            stopCountdown();
            if (activeRec === rec) activeRec = null;
            if (rec.stream === warmStream && warmUsers > 0) warmUsers--; /* 离页已强清零时兜底，避免负数 */
            var blob = new Blob(chunks, { type: (rec && rec.mimeType) || mime || "audio/mp4" });
            var fmt = fmtOf((rec && rec.mimeType) || mime);
            stopStream();
            beep(520, 0.12);
            if (!blob.size) {
              if (wasWarm && !graceStop) releaseWarm(); /* 保温流录出空录音 = 流已死（10-16 同款）：丢弃，下次点按重新现取 */
              resetUI();
              /* 2026-10-20（Phil「生成不出来」）：点按模式下空录音主因是"两下点得太近"（旧按住模式的肌肉记忆），
                 提示按这个口径说；授权弹窗打断同样表现为空录音，建议相同（再按一次） */
              App.toast(graceStop ? "这次停得有点快，还没收到声音——按一下开始，说完再按一下" : "没听到声音，再按一下说一次", 4000);
              return;
            }
            function deliverText(t) {
              if (opts.onResult) opts.onResult(t, target);
              else if (target && "value" in target) {
                var v = target.value || "";
                /* 2026-10-26（Phil：第二条语音没覆盖第一条）：
                   框里内容 = 上次语音刚写入且用户没动过 → 覆盖（重说一次 = 换新结果）；
                   用户改过 / 框里本来有手敲内容 → 追加（不毁掉已有文字，1.7.2 原行为） */
                if (lastVoiceValue !== null && v === lastVoiceValue) target.value = t;
                else target.value = v ? v.replace(/\s+$/, "") + " " + t : t;
                lastVoiceValue = target.value;
                /* 2026-10-18（Phil「语音转化的文字，AI 没有自动扩充」）：程序改 value 不触发 input 事件
                   → 买家页「停笔 2 秒自动扩充」监听器永远不启动。补发 input 事件，与手敲完全同一条链路 */
                target.dispatchEvent(new Event("input", { bubbles: true }));
              }
            }
            /* 2026-10-26（两次实测的发现）：
               ① 模型对无语音音频会幻觉出假文字（纯音 → 3 段不同乱码）→ 上传前本地测音量，没声音根本不上传；
               ② omni 对 >~60s 音频会截断（3 分钟实测只回开头两句）→ 长语音自动切两半顺序上传、拼接文字。
               probe={peak,dur}；peak<0 = 预检跳过（解码失败），dur=0 = 不做分段 */
            function startSttFlow(probe) {
              if (recCounter !== myRecId) return; /* 用户已开始新一轮录音，这条旧流程作废 */
              if (probe && probe.peak >= 0 && probe.peak < 0.01) {
                resetUI();
                App.toast("🔇 没有采到声音（音量太低或麦克风没工作）。靠近手机再按一下说一次", 6000);
                return;
              }
              phase = "stt"; sttLlmBusy = llmBusy(); setCls(true, "busy"); setLabel(busyText);
              /* 2026-10-25（Phil：长语音没有任何反馈）：转写中每秒显示已耗时 + 当前阶段 */
              var sttT0 = Date.now();
              var sttStage = "正在转成文字";
              sttTick = setInterval(function () {
                if (phase !== "stt") return;
                /* 2026-11-02：云端有翻译/扩充在跑时明示"稍忙"，业务员知道是在排队不是卡死 */
                setLabel(sttStage + "… " + Math.round((Date.now() - sttT0) / 1000) + "s" + (llmBusy() > 0 ? " · 云端稍忙" : ""));
              }, 1000);
              /* 2026-11-01（接口改造铁律：失败必须给反馈）：整条 STT 流程的兜底看门狗。
                 任何漏掉 resetUI 的静默 bail（异步 b64 回调里 phase 已变、用户取消后残留的 in-flight 等），
                 到点强制 resetUI + toast，绝不让按钮卡在「转成文字」没下文。
                 110s > 单次 sttBudget 上限(90s) + 余量；正常流程在 resetUI 里已取消看门狗，不会误报。 */
              sttWatchdog = setTimeout(function () {
                if (phase === "stt") { resetUI(); App.toast("⏱ 识别没完成（网络太慢或语音太长）。再按一下，说短一点重试", 6000); }
              }, 110000);
              function sttUpload(bX, stage, onJ, onErr) {
                sttStage = stage;
                b64(bX, function (b64v) {
                  if (phase !== "stt") return;
                  var s2 = Store.getSettings() || {};
                  var c = s2.llm || {}, cl = s2.cloud || {};
                  if (!c.proxyUrl && cl.proxyUrl) c.proxyUrl = cl.proxyUrl;
                  if (!c.proxyUrl) { resetUI(); App.toast("先在设置里配置云代理地址"); return; }
                  var au = window.Auth && Auth.get();
                  if (!au || !au.session) { resetUI(); App.toast("请先登录后再使用语音"); return; }
                  var p = { method: "POST", headers: { "Content-Type": "application/json", "x-dealdesk-session": au.session }, body: JSON.stringify({ audio: b64v, format: fmt }) };
                  var ac = (window.AbortController ? new AbortController() : null);
                  if (ac) {
                    if (!Array.isArray(sttAcRef)) sttAcRef = [];
                    sttAcRef.push(ac);
                  }
                  sttUserAbort = false;
                   /* 熔断预算随分段大小：40s 底 + 每 40KB 加 1s（2 分钟音频 ≈ 480KB → 52s），不超 90s。
                      2026-11-02：云端有 LLM 在飞（翻译/扩充占着 FC 单通道）时 +35s——
                      识别在排队不是坏了，把假超时变成多等一会儿；仍低于 110s 兜底看门狗 */
                   var sttBudget = Math.min(90000, 40000 + Math.floor(bX.size / 40000) * 1000 + (llmBusy() > 0 ? 35000 : 0));
                  var sttTimer = ac ? setTimeout(function () { ac.abort(); }, sttBudget) : null;
                  function unarmStt() {
                    if (sttTimer) { clearTimeout(sttTimer); sttTimer = null; }
                    if (Array.isArray(sttAcRef) && ac) {
                      var idx = sttAcRef.indexOf(ac);
                      if (idx >= 0) sttAcRef.splice(idx, 1);
                    }
                  }
                  fetch(String(c.proxyUrl).replace(/\/+$/, "") + "/stt", ac ? Object.assign(p, { signal: ac.signal }) : p)
                    .then(function (r) {
                      /* 2026-10-26（Phil 要求的反馈机制）：网关 502/504 返回非 JSON 时也翻译成人话原因 */
                      return r.json().catch(function () { return { error: "云服务响应异常（HTTP " + r.status + "），请稍后重试" }; });
                    })
                    .then(function (j) { unarmStt(); if (sttUserAbort) return; onJ(j); })
                    .catch(function (err) { unarmStt(); if (sttUserAbort) return; onErr(err); });
                });
              }
              /* 2026-11-01：warnLong=整段送了长音频(未分段，omni 可能截断)→ 交付后提示"可能不全"，消除静默截断 */
              function finishFull(warnLong) {
                sttUpload(blob, "整段识别中", function (j) {
                  resetUI();
                  if (j && j.text) { deliverText(j.text); if (warnLong) App.toast("这段较长，云端可能只识别到开头部分——如文字不全，请分段再录一次", 6000); }
                  else App.toast(sttFailReason(null, j), 6000);
                }, function (err) {
                  resetUI();
                  App.toast(sttFailReason(err, null), 6000);
                });
              }
              /* ② 长语音自动分段：webm 且 >50s → 两半「并行」上传（每半 ~30s，在 omni 可靠区间内），文字按段序拼接。
                 2026-11-01（Phil：长语音识别时间过长 + 失败没反馈）：
                   a) 原两半「串行」(第 2 半嵌在第 1 半成功回调里) → 墙上时间 ≈ 两半相加(实测 80s+)；改「并行」≈ 单半。
                   b) 分段原来要求 chunks.length>=6，但 rec.start() 无 timeslice 时切片数不固定，长音频常凑不够 →
                      不分段 → 整段送 omni 被截断成开头两句且无提示。已恢复 rec.start(2000)，切片数稳定，条件放宽为 >=4 并均衡切半。 */
              if (probe && probe.dur > 50 && recFmt === "webm" && chunks.length >= 4) {
                var half = Math.ceil(chunks.length / 2);
                var bA = new Blob(chunks.slice(0, half), { type: blob.type });
                /* 第二半段前补文件头（只补头不带音频）→ 独立解码且不重复内容；头没提取到时退化为补整个第一片（开头多 ~1s，可接受） */
                var bB = new Blob((webmHeader ? [webmHeader] : [chunks[0]]).concat(chunks.slice(half)), { type: blob.type });
                /* 两半并行：各一次 /stt 同时发，等两半都结算后按段序拼接（先第 1 段再第 2 段） */
                var stDone = 0, stSettled = false, tA = "", tB = "", errA = null, errB = null, jErrA = null, jErrB = null;
                function stSettle() {
                  stDone++;
                  if (stDone < 2 || stSettled) return;
                  stSettled = true;
                  if (sttUserAbort) return; /* 用户中途取消：点击处理器已 resetUI + toast「已停止」，这里不重复 */
                  resetUI();
                  if (tA && tB) { deliverText(tA + " " + tB); return; }
                  if (tA || tB) { deliverText((tA + " " + tB).trim()); App.toast("只识别到一部分——再按一下补说缺失的部分", 6000); return; }
                  var firstErr = errA || errB;
                  if (firstErr) { App.toast(sttFailReason(firstErr, null) + "（也可以说短一点再试）", 6000); return; }
                  var firstJErr = jErrA || jErrB;
                  App.toast(sttFailReason(null, firstJErr ? { error: firstJErr } : null) + "（也可以说短一点再试）", 6000);
                }
                sttUpload(bA, "长语音·分段识别中", function (jA) { tA = (jA && jA.text) || ""; jErrA = (jA && jA.error) || null; stSettle(); }, function (eA) { errA = eA; stSettle(); });
                sttUpload(bB, "长语音·分段识别中", function (jB) { tB = (jB && jB.text) || ""; jErrB = (jB && jB.error) || null; stSettle(); }, function (eB) { errB = eB; stSettle(); });
              } else {
                finishFull(probe && probe.dur > 50);
              }
            }
            /* 立即切到转写态，避免 decodeAudioData 期间按钮假死在倒计时画面 */
            phase = "stt"; setCls(true, "busy"); setLabel("处理音频中…");
            /* 预检：本地解码一次，两用——测峰值（①静音幻觉拦截）+ 测时长（②长语音分段）。
               解码失败或超时（3s 熔断）跳过预检，按原样整段发送，不挡功能 */
            (function () {
              var AC = window.AudioContext || window.webkitAudioContext;
              if (!AC) { startSttFlow({ peak: -1, dur: 0 }); return; }
              var actx = new AC();
              var done = false;
              var decTimeout = setTimeout(function () {
                if (done) return;
                done = true;
                try { actx.close(); } catch (e2) {}
                startSttFlow({ peak: -1, dur: 0 });
              }, 3000);
              blob.arrayBuffer().then(function (ab) { return actx.decodeAudioData(ab); })
                .then(function (aud) {
                  if (done) return;
                  done = true; clearTimeout(decTimeout);
                  var ch = aud.getChannelData(0), peak = 0;
                  for (var i = 0; i < ch.length; i += 64) { var a = Math.abs(ch[i]); if (a > peak) peak = a; }
                  try { actx.close(); } catch (e2) {}
                  startSttFlow({ peak: peak, dur: aud.duration });
                })
                .catch(function () {
                  if (done) return;
                  done = true; clearTimeout(decTimeout);
                  try { actx.close(); } catch (e2) {}
                  startSttFlow({ peak: -1, dur: 0 });
                });
            })();
          };
          rec.onerror = function () {
            stopCountdown();
            if (activeRec === rec) activeRec = null;
            if (rec.stream === warmStream && warmUsers > 0) warmUsers--;
            stopStream(); resetUI();
            App.toast("聆听被打断，再试一次");
          };
          try {
            recT0 = Date.now();
            if (recFmt === "webm") rec.start(2000); else rec.start(); /* 2026-10-26 曾去掉 timeslice(整段识别用)；2026-11-01 恢复 2s timeslice：
               整段 blob 仍是全部切片拼接(输出不变)，但切片数稳定——长语音「两半并行」分段依赖稳定切片数，
               无 timeslice 时 50-60s 常凑不够片 → 不分段 → omni 截断成开头且无提示(Phil 报"识别失败没反馈")。
               这只影响 ondataavailable 切片粒度；fastMode(录音中并行上传) 仍停用(partPump 无入口调用)。 */
            activeRec = rec;
            if (rec.stream === warmStream) { warmUsers++; refreshWarm(); }
            if (pendingStop) { pendingStop = false; try { rec.stop(); } catch (err2) {} return; }
            phase = "listening";
            setCls(true, "rec");
            startCountdown();
          } catch (err) {
            stopStream(); resetUI();
            App.toast("没听清你的声音：" + err.message);
          }
        }).catch(function (err) {
          if (startSeq !== startTok) return; /* 新一轮点按已接手，这条迟到的错误不覆盖新状态 */
          resetUI();
          if (/NotAllowed|Permission|Security/i.test(String(err.message || err.name))) showDeniedPanel();
          else App.toast("打不开麦克风：" + err.message);
        });
      });
    }
    if (!btn) return { setBusy: function () {} };
    btn.type = "button";
    btn.textContent = DEFAULT;
    setLabel(!MediaRec ? "🎤 此浏览器不支持" : DEFAULT);
    btn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    btn.addEventListener("dragstart", function (e) { e.preventDefault(); });
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      if (phase === "stt") {
        /* 2026-10-25：转文字中再按 = 取消。修 1.7.2 的作用域 bug（acRef/userAbort 声明在录音闭包里，
           点击处理器根本看不到，一按就 ReferenceError 白屏静默）→ 统一用 attach 层的 sttAcRef/sttUserAbort */
        sttUserAbort = true;
        killParts();
        if (Array.isArray(sttAcRef)) {
          sttAcRef.forEach(function (c) { try { c.abort(); } catch (e2) {} });
          sttAcRef = [];
        } else if (sttAcRef) {
          try { sttAcRef.abort(); } catch (e2) {}
        }
        resetUI();
        App.toast("已停止，再按一下说一次", 2500);
        return;
      }
      if (phase === "starting" || phase === "listening") { stopMic(); return; } /* 第 2 下 = 结束 */
      startMic(); /* 第 1 下 = 开始 */
    });
    return {
      setBusy: function (on) { if (on) { phase = "stt"; setCls(true, "busy"); setLabel(busyText); } else resetUI(); }
    };
  }
  window.Voice = { attach: attach, showDeniedPanel: showDeniedPanel, noteGrant: noteGrant };
})();
