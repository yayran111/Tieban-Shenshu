// 考刻（对照选刻）：同一时辰内按八刻各排一次，把结果相同的刻并成一组，
// 列出每组的本命卦、兄弟个数条文，以及流年里涉及父母、兄弟姊妹、婚姻、子女的条文，
// 供使用者按自己的真实经历挑出对的那一组。
// 说明：本系统的数据表只区分「初刻生人 / 正刻生人」，一刻至六刻查不到详表，
// 所以同一时辰通常只得到 3–4 组不同结果，做不到「定分」。
// 依赖：js/tieban.js（window.calculateTieban）、js/db-data.js（window.TIEBAN_DB）
;(function (root) {
  'use strict';
  var G = (typeof window !== 'undefined') ? window
        : (typeof global !== 'undefined') ? global : root;

  var KE_NAMES = ["初刻", "一刻", "二刻", "三刻", "四刻", "五刻", "六刻", "正刻"];

  // 六亲相关断语的关键词（只用于把条文挑出来给人看，不参与计算）
  var LIUQIN_RE = /父|母|椿|萱|双亲|兄|弟|姊|妹|妻|夫|婚|娶|嫁|配偶|鸾|凤|生子|得子|添丁|弄璋|弄瓦|儿|子女|送终/;

  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function toMs(dt) { return Date.UTC(dt.year, dt.month - 1, dt.day, dt.hour, dt.minute); }
  function fromMs(ms) {
    var d = new Date(ms);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
             hour: d.getUTCHours(), minute: d.getUTCMinutes() };
  }
  function hm(dt) { return pad2(dt.hour) + ":" + pad2(dt.minute); }

  // 一个时辰内的分钟数（0–119）：奇数点为前一小时，偶数点为后一小时
  function minutesInShichen(dt) { return ((dt.hour + 1) % 2) * 60 + dt.minute; }

  // birthBj / queryBj：北京时间 {year,month,day,hour,minute}
  // offsetMin：出生地当时的 UTC 偏移（分钟），用来把每刻的起止换回当地时间显示
  function variants(birthBj, queryBj, gender, offsetMin) {
    var startMs = toMs(birthBj) - minutesInShichen(birthBj) * 60000;
    var toLocal = (offsetMin == null ? 480 : offsetMin) - 480; // 当地 − 北京 的分钟差
    var out = [];
    for (var k = 0; k < 8; k++) {
      var midMs = startMs + (k * 15 + 7) * 60000;
      var b = fromMs(midMs);
      var res = G.calculateTieban({ gender: gender, birth: b, query: queryBj });
      out.push({
        ke: KE_NAMES[k], index: k, birth: b,
        fromBj: fromMs(startMs + k * 15 * 60000), toBj: fromMs(startMs + (k + 1) * 15 * 60000),
        fromLocal: fromMs(startMs + (k * 15 + toLocal) * 60000),
        toLocal: fromMs(startMs + ((k + 1) * 15 + toLocal) * 60000),
        res: res
      });
    }
    return out;
  }

  function signature(res) {
    if (!res || !res.success) return "error";
    var r = res.result || {};
    var td = r.tbl_data || {};
    var ben = [];
    var dys = td.duanyus || {};
    Object.keys(dys).forEach(function (c) { dys[c].forEach(function (x) { ben.push(c + ":" + x.fortune); }); });
    var ln = (r.liunian || []).map(function (x) { return x.corrected_fortune || x.original_fortune || ""; });
    return [r.hex_name, ben.join(","), ln.join(",")].join("#");
  }

  function liuqinItems(res, birthYear) {
    var r = (res && res.result) || {};
    var items = [];
    (r.liunian || []).forEach(function (x) {
      var text = x.corrected_duanyu || x.original_duanyu || "";
      if (!text || text === "未找到断语" || !LIUQIN_RE.test(text)) return;
      items.push({ age: x.age, year: birthYear ? birthYear + x.age - 1 : "",
                   num: x.corrected_fortune || x.original_fortune, text: text });
    });
    return items;
  }

  // 「兄弟个数」偏移查到的条文里混有不讲人数的（如「虽有手足全，即如陌路人」、诗句），
  // 只保留明确讲兄弟人数的条文；条文库的兄弟与姊妹是分开的条文，这里不含姊妹。
  var BROTHER_COUNT_RE = /(兄弟|弟兄|兄妹)[一二三四五六七八九十两0-9]+人|无兄弟|独自一个/;
  function brothers(res) {
    var td = (res && res.result && res.result.tbl_data) || {};
    var list = (td.duanyus || {})["兄弟个数"] || [];
    return list.filter(function (x) {
      return x.duanyu && x.duanyu !== "未找到断语" && BROTHER_COUNT_RE.test(x.duanyu);
    }).map(function (x) { return { num: x.fortune, text: x.duanyu }; });
  }

  // 把八刻按结果分组；同组的刻排出的本命卦、本命条文和流年校正后条文都相同
  function groups(birthBj, queryBj, gender, offsetMin) {
    var vs = variants(birthBj, queryBj, gender, offsetMin);
    var gs = [];
    vs.forEach(function (v) {
      var sig = signature(v.res);
      var last = gs[gs.length - 1];
      if (last && last.sig === sig) { last.members.push(v); return; }
      gs.push({ sig: sig, members: [v] });
    });
    var birthYear = birthBj.year;
    var myKe = KE_NAMES[Math.floor(minutesInShichen(birthBj) / 15)];
    return gs.map(function (g) {
      var first = g.members[0], last = g.members[g.members.length - 1];
      var r = (first.res && first.res.result) || {};
      return {
        label: first.ke === last.ke ? first.ke : first.ke + "至" + last.ke,
        kes: g.members.map(function (m) { return m.ke; }),
        containsInput: g.members.some(function (m) { return m.ke === myKe; }),
        bjRange: hm(first.fromBj) + "–" + hm(last.toBj),
        localRange: hm(first.fromLocal) + "–" + hm(last.toLocal),
        hex: r.hex_name || "",
        hexKnown: !!r.tbl_data,
        brothers: brothers(first.res),
        liuqin: liuqinItems(first.res, birthYear),
        birth: first.birth,      // 选定这一组时用来排完整结果的出生时间（北京时间）
        res: first.res
      };
    });
  }

  // 父母生肖查号：在条文库 9000–10500 段里找写着这对父母生肖的条文（只作参考，接不到刻上）
  var ZODIAC = ["鼠", "牛", "虎", "兔", "龙", "蛇", "马", "羊", "猴", "鸡", "狗", "猪"];
  function norm(t) { return t.replace(/犬/g, "狗").replace(/([父母])未/g, "$1羊"); }
  function parentZodiac(father, mother) {
    var map = (G.TIEBAN_DB && G.TIEBAN_DB.FORTUNE_DUANYU_MAP) || {};
    var hits = [];
    for (var n = 9000; n <= 10500; n++) {
      var v = map[String(n)];
      if (!v) continue;
      var t = norm(v[0] || "");
      var ok;
      if (father === mother) {
        ok = new RegExp("父母(同|全|俱)?属?" + father).test(t) ||
             (t.indexOf("父" + father) >= 0 && t.indexOf("母" + mother) >= 0);
      } else {
        ok = new RegExp("父属?" + father + "，?母属?" + mother).test(t);
      }
      if (ok) hits.push({ num: n, text: v[0] });
    }
    return hits;
  }

  var api = { KE_NAMES: KE_NAMES, ZODIAC: ZODIAC, groups: groups, parentZodiac: parentZodiac };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  G.TiebanKaoke = api;
})(this);
