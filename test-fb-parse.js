/* FB 表单识别冒烟测试（2026-10-17）：用真实样例 George Singh 验证规则路径与 LLM 路径 */
var assert = require("assert");
global.window = {};
var cp = require("fs").readFileSync(__dirname + "/country-profiles.js", "utf8");
eval(cp);
global.CountryProfiles = window.CountryProfiles;
require("./buyer-sheet.js");
var BS = window.BuyerSheet;

var GEORGE = [
  "Hello! I filled out your form and would like to know more about your business.",
  "Country: AU",
  "Full name: George  Singh",
  "Is this inquiry for your business or for personal use?: My business (wholesale purchase)",
  "What is your estimated first order quantity?: Less 50 units",
  "Company name: jam builders",
  "When do you plan to place your first order?: In 3+ months",
  "Phone number: 0439 467 498",
  "Email: calia25@hotmail.com",
  "Which best describes your business?: Brand / Manufacturer",
  "WhatsApp number: +61439467498"
].join("\n");

BS.parseForm(GEORGE).then(function (r) {
  assert.equal(r.f.name, "George Singh", "name 应为 George Singh，实为 " + r.f.name);
  assert.equal(r.f.country, "澳大利亚", "AU 应映射为 澳大利亚，实为 " + r.f.country);
  assert.equal(r.f.company, "jam builders", "company");
  assert.equal(r.f.wa, "+61439467498", "wa 优先取 WhatsApp 号，实为 " + r.f.wa);
  assert.equal(r.f.phone, "0439 467 498", "phone");
  assert.equal(r.f.email, "calia25@hotmail.com", "email");
  assert.equal(r.f.qty, "Less 50 units", "qty");
  var ctxK = r.ctx.map(function (c) { return c.k + "=" + c.v; });
  assert.ok(ctxK.some(function (s) { return s.indexOf("首单计划=In 3+ months") >= 0; }), "首单计划缺失: " + ctxK.join("; "));
  assert.ok(ctxK.some(function (s) { return s.indexOf("业务类型=Brand / Manufacturer") >= 0; }), "业务类型缺失: " + ctxK.join("; "));
  assert.ok(ctxK.some(function (s) { return s.indexOf("采购类型=My business") >= 0; }), "采购类型缺失: " + ctxK.join("; "));
  assert.ok(ctxK.some(function (s) { return s.indexOf("邮箱=calia25@hotmail.com") >= 0; }), "邮箱要点缺失: " + ctxK.join("; "));
  console.log("T1 规则路径(George 真实表单) PASS");

  /* T2：CSV 两行（FB 导出常见格式） */
  var csv = "Full Name,Phone Number,WhatsApp number,Country,Product of Interest\nJohn Smith,+1 555 1234,+1 555 1234,US,School backpacks";
  return BS.parseForm(csv).then(function (r2) {
    assert.equal(r2.f.name, "John Smith", "csv name");
    assert.equal(r2.f.wa, "+1 555 1234", "csv wa");
    assert.equal(r2.f.country, "美国", "csv US→美国，实为 " + r2.f.country);
    assert.equal(r2.f.product, "School backpacks", "csv product");
    console.log("T2 规则路径(CSV) PASS");
  });
}).then(function () {
  /* T3：LLM 路径（stub 模型返回 JSON，验证映射/国家归一/多语言） */
  var llmStub = {
    chat: function (sys, usr) {
      return Promise.resolve('```json\n{"name":"María López","country":"Mexico","company":"","wa":"+52 55 1234 5678","phone":"","product":"Pet grooming tools","qty":"200","email":"maria@example.com","budget":"","extra":[{"k":"首单计划","v":"这个月内"}]}\n```');
    },
    configured: function () { return true; }
  };
  window.LLM = llmStub;
  global.LLM = llmStub;
  return BS.parseForm("任意西班牙语表单…").then(function (r3) {
    assert.equal(r3.f.name, "María López", "llm name");
    assert.equal(r3.f.country, "墨西哥", "Mexico→墨西哥，实为 " + r3.f.country);
    assert.equal(r3.f.wa, "+52 55 1234 5678", "llm wa");
    assert.ok(r3.ctx.some(function (c) { return c.k === "首单计划" && c.v === "这个月内"; }), "llm extra 透传");
    assert.ok(r3.ctx.some(function (c) { return c.k === "邮箱"; }), "llm 邮箱要点");
    assert.ok(/AI 识别/.test(r3.via), "via 标记");
    console.log("T3 LLM 路径(多语言+代码块剥离) PASS");

    /* T4：LLM 失败 → 自动降级规则路径 */
    llmStub.chat = function () { return Promise.reject(new Error("cloud down")); };
    return BS.parseForm(GEORGE).then(function (r4) {
      assert.equal(r4.f.name, "George Singh", "降级后 name 仍在");
      assert.ok(/规则识别/.test(r4.via), "via 应标注降级: " + r4.via);
      console.log("T4 LLM 失败降级规则 PASS");
    });
  });
}).then(function () {
  /* T5/T6：v1.24.0 无标签短行（Phil 实测格式「harry，美国，英语，+1932132483439，需求200台」）→ 强制规则路径 */
  delete window.LLM;
  delete global.LLM;
  var compact = "harry, 美国, 英语, +1932132483439, 需求200台";
  return BS.parseForm(compact).then(function (r5) {
    assert.equal(r5.f.name, "harry", "compact name: " + r5.f.name);
    assert.equal(r5.f.country, "美国", "compact country: " + r5.f.country);
    assert.equal(r5.f.lang, "英语", "compact lang: " + r5.f.lang);
    assert.equal(r5.f.wa, "+1932132483439", "compact wa: " + r5.f.wa);
    assert.equal(r5.f.qty, "200", "compact qty: " + r5.f.qty);
    console.log("T5 规则路径(无标签短行·半角逗号) PASS");
    return BS.parseForm(compact.replace(/,/g, "，")).then(function (r6) {
      assert.equal(r6.f.name, "harry", "全角 name");
      assert.equal(r6.f.country, "美国", "全角 country");
      assert.equal(r6.f.lang, "英语", "全角 lang");
      assert.equal(r6.f.wa, "+1932132483439", "全角 wa");
      assert.equal(r6.f.qty, "200", "全角 qty");
      console.log("T6 规则路径(无标签短行·全角逗号) PASS");
    return BS.parseForm("marco, 墨西哥, italiano, +52 55 1234 5678, 需求500件").then(function (r7) {
      assert.equal(r7.f.lang, "意大利语", "v1.27.0 别名表补意大利语（italiano）: " + r7.f.lang);
      assert.equal(r7.f.country, "墨西哥", "T7 country");
      assert.equal(r7.f.name, "marco", "T7 name");
      console.log("T7 规则路径(意大利语别名·v1.27.0) PASS");
    });
    });
  });
}).then(function () {
  /* T8：v1.28.3 phone 标签 + 空格分组号码 → wa 回填（Phil 实测 WhatsApp 联系资料页 +231 77 771 1184） */
  return BS.parseForm("name: Oumar\nphone: +231 77 771 1184").then(function (r8) {
    assert.equal(r8.f.name, "Oumar", "T8 name: " + r8.f.name);
    assert.equal(r8.f.wa, "+231 77 771 1184", "T8 phone 标签分组号码回填 wa: " + r8.f.wa);
    console.log("T8 规则路径(phone 标签分组号码→wa) PASS");

    /* T9：分组号码裸行（资料页形态，文本含冒号走标签分支）→ findPhonePlus 兜底 */
    return BS.parseForm("Contact info: profile\n+231 77 771 1184\n~oumaru9kannéh").then(function (r9) {
      assert.equal(r9.f.wa, "+231 77 771 1184", "T9 裸行分组号码兜底: " + r9.f.wa);
      console.log("T9 规则路径(分组号码裸行兜底) PASS");

      /* T10：无空格 + 号码回归 + number/号码 标签 */
      return BS.parseForm("name: x\nnumber: +231777711184").then(function (r10) {
        assert.equal(r10.f.wa, "+231777711184", "T10 number 标签+无空格号码: " + r10.f.wa);
        console.log("T10 规则路径(number 标签·无空格回归) PASS");

        /* T11：v1.28.4 WhatsApp 资料页整页形态（FC 补丁后模型按资料页分支收录：电话+用户名）
           Phil 实测「号码识别出来了，文字识别不出来」——用户名是资料页上唯一姓名类文字，须映射进 name */
        return BS.parseForm("电话: +231 77 771 1184\n用户名: ~oumaru9kannéh").then(function (r11) {
          assert.equal(r11.f.wa, "+231 77 771 1184", "T11 wa: " + r11.f.wa);
          assert.equal(r11.f.name, "~oumaru9kannéh", "T11 用户名→name: " + r11.f.name);
          console.log("T11 规则路径(资料页·用户名映射姓名) PASS");
        });
      });
    });
  });
}).then(function () {
  console.log("ALL PASS");
}).catch(function (e) {
  console.error("FAIL:", e.message);
  process.exit(1);
});
