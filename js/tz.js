// 时区换算：把出生地/求测地的「当地钟表时间」换算成北京时间（固定 UTC+8）再排盘。
// 依赖浏览器自带的 Intl 时区数据库（含各地历史夏令时，包括美国、香港，以及中国 1986–1991 年夏令时）。
// 输出始终是固定 UTC+8 的「北京标准时间」：在中国大陆夏令时期间出生、选「中国大陆」时，会自动减去夏令时的 1 小时。
;(function (root) {
  'use strict';
  var G = (typeof window !== 'undefined') ? window
        : (typeof global !== 'undefined') ? global : root;

  var BEIJING_OFFSET_MIN = 8 * 60;

  // 常用时区（IANA 名称）。"local" 表示本机时区。
  var ZONES = [
    ["Asia/Shanghai", "中国大陆（北京时间）"],
    ["Asia/Hong_Kong", "香港"],
    ["Asia/Taipei", "台湾"],
    ["Asia/Macau", "澳门"],
    ["Asia/Singapore", "新加坡"],
    ["Asia/Kuala_Lumpur", "马来西亚"],
    ["Asia/Tokyo", "日本"],
    ["Asia/Seoul", "韩国"],
    ["America/New_York", "美国东部（纽约、新泽西、波士顿、佛罗里达大部）"],
    ["America/Chicago", "美国中部（芝加哥、休斯顿、达拉斯）"],
    ["America/Denver", "美国山地（丹佛、盐湖城）"],
    ["America/Phoenix", "美国亚利桑那（凤凰城，无夏令时）"],
    ["America/Los_Angeles", "美国西部（洛杉矶、旧金山、西雅图）"],
    ["America/Anchorage", "美国阿拉斯加"],
    ["Pacific/Honolulu", "美国夏威夷"],
    ["America/Toronto", "加拿大东部（多伦多、蒙特利尔）"],
    ["America/Vancouver", "加拿大西部（温哥华）"],
    ["Europe/London", "英国（伦敦）"],
    ["Europe/Paris", "欧洲中部（巴黎、柏林、罗马）"],
    ["Australia/Sydney", "澳大利亚东部（悉尼、墨尔本）"],
    ["Pacific/Auckland", "新西兰"]
  ];

  function localZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"; }
    catch (e) { return "Asia/Shanghai"; }
  }

  var fmtCache = {};
  function getFmt(zone) {
    if (!fmtCache[zone]) {
      fmtCache[zone] = new Intl.DateTimeFormat("en-US", {
        timeZone: zone, hourCycle: "h23",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit"
      });
    }
    return fmtCache[zone];
  }

  // 该时区在某一 UTC 时刻的偏移（分钟，东正西负）
  function offsetAt(zone, utcMs) {
    var parts = getFmt(zone).formatToParts(new Date(utcMs));
    var v = {};
    parts.forEach(function (p) { v[p.type] = p.value; });
    var h = parseInt(v.hour, 10) % 24;
    var wall = Date.UTC(parseInt(v.year, 10), parseInt(v.month, 10) - 1, parseInt(v.day, 10),
                        h, parseInt(v.minute, 10), parseInt(v.second, 10));
    var t = Math.floor(utcMs / 1000) * 1000;
    return Math.round((wall - t) / 60000);
  }

  // 该年的标准时偏移（取一年中较小的偏移），用于判断是否夏令时
  function standardOffset(zone, year) {
    var jan = offsetAt(zone, Date.UTC(year, 0, 15, 12));
    var jul = offsetAt(zone, Date.UTC(year, 6, 15, 12));
    return Math.min(jan, jul);
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function fmtOffset(min) {
    var sign = min >= 0 ? "+" : "−";
    var a = Math.abs(min);
    return "UTC" + sign + Math.floor(a / 60) + (a % 60 ? ":" + pad2(a % 60) : "");
  }

  // 当地钟表时间 → UTC。处理夏令时切换：
  //   不存在的时间（拨快那一小时内）→ 按切换前的偏移换算，flag="nonexistent"
  //   重复的时间（拨慢那一小时内）→ 取较早的一次（仍在夏令时），flag="ambiguous"
  function wallToUtc(zone, y, mo, d, h, mi) {
    var guess = Date.UTC(y, mo - 1, d, h, mi, 0);
    var oA = offsetAt(zone, guess - 36 * 3600000);
    var oB = offsetAt(zone, guess + 36 * 3600000);
    var oC = offsetAt(zone, guess);
    var cands = [];
    [oA, oC, oB].forEach(function (o) {
      if (cands.some(function (c) { return c.offset === o; })) return;
      var u = guess - o * 60000;
      if (offsetAt(zone, u) === o) cands.push({ utc: u, offset: o });
    });
    if (cands.length === 0) {
      return { utc: guess - oA * 60000, offset: oA, flag: "nonexistent" };
    }
    cands.sort(function (a, b) { return a.utc - b.utc; });
    return { utc: cands[0].utc, offset: cands[0].offset, flag: cands.length > 1 ? "ambiguous" : "" };
  }

  // 主函数：dt = {year,month,day,hour,minute}（当地时间），zone = IANA 名称
  // 返回 { beijing:{year,month,day,hour,minute}, offset, isDst, flag, note }
  function toBeijing(dt, zone) {
    if (!zone || zone === "local") zone = localZone();
    var r = wallToUtc(zone, dt.year, dt.month, dt.day, dt.hour, dt.minute);
    var b = new Date(r.utc + BEIJING_OFFSET_MIN * 60000);
    var bj = {
      year: b.getUTCFullYear(), month: b.getUTCMonth() + 1, day: b.getUTCDate(),
      hour: b.getUTCHours(), minute: b.getUTCMinutes()
    };
    var isDst = r.offset > standardOffset(zone, dt.year);
    var note = "当地 " + fmtOffset(r.offset) + (isDst ? "，夏令时" : "");
    if (r.flag === "nonexistent") note += "；这个时间在夏令时拨快时被跳过，已按拨快前的时间换算，请核对";
    if (r.flag === "ambiguous") note += "；这个时间在夏令时结束时出现两次，已按第一次（夏令时）换算，请核对";
    return { beijing: bj, offset: r.offset, isDst: isDst, flag: r.flag, zone: zone, note: note };
  }

  function fmtDT(dt) {
    return dt.year + "-" + pad2(dt.month) + "-" + pad2(dt.day) + " " + pad2(dt.hour) + ":" + pad2(dt.minute);
  }

  function zoneLabel(zone) {
    for (var i = 0; i < ZONES.length; i++) if (ZONES[i][0] === zone) return ZONES[i][1];
    return zone;
  }

  var api = {
    ZONES: ZONES, localZone: localZone, offsetAt: offsetAt, wallToUtc: wallToUtc,
    toBeijing: toBeijing, fmtDT: fmtDT, fmtOffset: fmtOffset, zoneLabel: zoneLabel
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  G.TiebanTZ = api;
})(this);
