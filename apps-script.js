/**
 * جاوبها إذا بتقدر! — the game's server (shared questions + live rooms).
 *
 * This ONE file is used twice:
 *   1) In Google Apps Script (paste all of it into Code.gs): keeps the admin's questions in a
 *      Google Sheet that every player reads, and runs the live rooms (lobbies) joined by QR code.
 *   2) In the browser (index.html loads it): the same rules for the clock on each phone, and for
 *      "this device only" mode when config.js has no server link yet.
 *
 * Set-up: see SETUP.md. The admin's password is not written in this file (only its SHA-256
 * fingerprint); to change the admin, set Script properties ADMIN_USERNAME and ADMIN_PASSWORD.
 *
 * A question is [question, choice 1, choice 2, choice 3, index of the right choice (0-2)],
 * the same as in questions.js. A subject is { name, qs: [questions] }.
 */

var Jawebha = (function () {
  var COUNTDOWN_MS = 4000;    // "٣، ٢، ١" before the first question
  var FEEDBACK_MS = 3500;     // after the time: the right answer and «سريع مثل الحصان!» …
  var REVEAL_MS = 11000;      // … then the round's champion and the moving ranking, until the next question
  var GRACE_MS = 1500;        // an answer that arrives this late (slow network) still counts
  var LAG_S = 3;              // the phone's own timing is trusted up to 3 s earlier than the server's
  var MAX_PLAYERS = 60;       // a room lives in Apps Script's cache (100 KB per room)
  var MAX_QUESTIONS = 30;
  var CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I: easy to read aloud

  function clean(s, n) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n); }
  function randomId(n, chars) {
    chars = chars || "abcdefghijklmnopqrstuvwxyz0123456789";
    var s = "";
    for (var i = 0; i < n; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    return s;
  }
  function cleanQ(x) {
    if (!x || x.length < 5) return null;
    var q = [clean(x[0], 300), clean(x[1], 120), clean(x[2], 120), clean(x[3], 120), Number(x[4])];
    if (!q[0] || !q[1] || !q[2] || !q[3] || !(q[4] >= 0 && q[4] <= 2)) return null;
    return q;
  }
  function cleanBank(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (s) {
      var name = clean(s && s.name, 40);
      if (!name || seen[name]) return;
      seen[name] = 1;
      out.push({ name: name, qs: (s.qs || []).map(cleanQ).filter(Boolean) });
    });
    return out;
  }
  function cleanAvatar(a) {
    var n = function (v, max) { v = Math.floor(Number(v)); return v >= 0 && v <= max ? v : 0; };
    a = a || {};
    return { a: [0, 1, 2, 3, 4, 5, 6, 7].map(function (i) { return n((a.a || [])[i], 7); }), c: [0, 1, 2, 3].map(function (i) { return n((a.c || [])[i], 5); }) };
  }

  // ---- Time line of a game: stored qIndex, qStart, earlyAt; the rest follows from the clock ----
  function revealAt(g) { var t = g.qStart + g.seconds * 1000; return g.earlyAt && g.earlyAt < t ? g.earlyAt : t; }
  function advance(g, now) {   // g: { status, qIndex, qStart, earlyAt, seconds, total }
    while (g.status === "playing") {
      var end = revealAt(g) + REVEAL_MS;
      if (now < end) break;
      if (g.qIndex >= g.total - 1) { g.status = "finished"; g.endedAt = end; break; }
      g.qIndex++; g.qStart = end; g.earlyAt = 0;
    }
    return g;
  }
  function phase(g, now) {     // after advance(): what is on screen now, and until when
    if (g.status !== "playing") return { name: g.status, ends: 0 };
    if (now < g.qStart) return { name: "countdown", ends: g.qStart };
    var r = revealAt(g);
    if (now < r) return { name: "question", ends: r };
    if (now < r + FEEDBACK_MS) return { name: "feedback", ends: r + FEEDBACK_MS, next: r + REVEAL_MS };
    return { name: "round", ends: r + REVEAL_MS };
  }

  // ---- Rooms ----
  function timeline(L) { return { status: L.status, qIndex: L.qIndex, qStart: L.qStart, earlyAt: L.earlyAt || 0, seconds: L.seconds, total: L.questions.length }; }
  function settle(L, now) {
    var g = advance(timeline(L), now);
    L.status = g.status; L.qIndex = g.qIndex; L.qStart = g.qStart; L.earlyAt = g.earlyAt;
    return L;
  }
  function list(L) { return Object.keys(L.players).map(function (k) { return L.players[k]; }); }
  function ranked(L, withRound) {
    var out = [], rank = 0, prev = null;
    list(L).sort(function (a, b) { return b.score - a.score || a.joined - b.joined; }).forEach(function (p, i) {
      if (p.score !== prev) { rank = i + 1; prev = p.score; }
      var x = { id: p.id, name: p.name, av: p.av, score: p.score, rank: rank };
      if (p.left) x.left = 1;
      if (withRound) { var a = p.ans[L.qIndex]; x.r = a ? { c: a.c, ok: a.ok, pts: a.pts, t: a.t } : null; }
      out.push(x);
    });
    return out;
  }
  function view(L, now, who) {     // who: { playerId, secret, hostKey, since }
    var ph = phase(timeline(L), now);
    var shown = ph.name === "feedback" || ph.name === "round" || L.status === "finished";
    var me = who.playerId && L.players[who.playerId] && L.players[who.playerId].secret === who.secret ? L.players[who.playerId] : null;
    var players = ranked(L, shown && L.status !== "waiting");
    var out = {
      ok: true, now: now, code: L.code, title: L.title, subject: L.subject, status: L.status, round: L.round,
      seconds: L.seconds, total: L.questions.length, qIndex: L.qIndex, qStart: L.qStart, earlyAt: L.earlyAt || 0,
      hostName: L.hostName, hostId: L.hostPlayer || "", isHost: !!(who.hostKey && who.hostKey === L.hostKey),
      phase: ph.name, players: players, seq: L.seq || 0,
      feed: (L.feed || []).filter(function (f) { return f.n > Number(who.since || 0); })
    };
    if (me) out.me = { id: me.id, name: me.name, score: me.score };
    if (L.status !== "waiting") {
      var q = L.questions[L.qIndex], answered = 0;
      list(L).forEach(function (p) { if (p.ans[L.qIndex]) answered++; });
      out.answered = answered;
      out.active = list(L).filter(function (p) { return !p.left; }).length;
      if (ph.name !== "countdown") out.question = q.slice(0, 4);
      if (me && me.ans[L.qIndex]) out.mine = shown ? me.ans[L.qIndex] : { c: me.ans[L.qIndex].c, t: me.ans[L.qIndex].t };
      if (shown) {
        out.right = q[4];
        if (L.qIndex + 1 < L.questions.length) out.next = L.questions[L.qIndex + 1].slice(0, 4);
      }
    }
    return out;
  }
  function addPlayer(L, name, av, now) {
    if (list(L).filter(function (p) { return !p.left; }).length >= MAX_PLAYERS) throw new Error("الغرفة ممتلئة");
    var taken = {}; list(L).forEach(function (p) { taken[p.name] = 1; });
    var n = name, i = 2;
    while (taken[n]) n = name + " " + (i++);
    var id = randomId(8);
    while (L.players[id]) id = randomId(8);
    var p = { id: id, name: n, av: cleanAvatar(av), secret: randomId(16), score: 0, joined: now, ans: {} };
    L.players[id] = p;
    return p;
  }
  function roomQuestions(qs) {
    var out = (qs || []).map(cleanQ).filter(Boolean).slice(0, MAX_QUESTIONS);
    if (!out.length) throw new Error("لا توجد أسئلة لهذه المادة");
    return out;
  }

  // ---- Requests ----
  // env: { now(), password() -> admin password or "", adminUser() -> admin username or "", getBank() -> { subjects, v }, putBank(subjects) -> v,
  //        getLobby(code), putLobby(L), withLock(fn) }
  function handle(b, env) {
    try { return route(b || {}, env); }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }
  // The admin: the username and password set in Apps Script (Script properties ADMIN_USERNAME and
  // ADMIN_PASSWORD), or else the built-in ones, kept here only as a SHA-256 fingerprint.
  var ADMIN_USER = "عبدالرحمن";
  var ADMIN_HASH = "60320e744e6a7d7babec87fed9ea3f6f6ceebbde6890d7a24d50ff4884366b07";   // sha256("<username>:<password>")
  function sameName(a, b) { return String(a || "").replace(/\s+/g, "") === String(b || "").replace(/\s+/g, ""); }
  function requireAdmin(b, env) {
    var user = env.adminUser && env.adminUser() || ADMIN_USER, pw = env.password(), given = String(b.password || "");
    var ok = sameName(b.username, user) && (pw ? given === pw : sha256(user.replace(/\s+/g, "") + ":" + given) === ADMIN_HASH);
    if (!ok) throw new Error("اسم المستخدم أو كلمة السر غير صحيحة");
  }
  function sha256(s) {   // plain SHA-256 of a UTF-8 string, hex (works the same in Apps Script and the browser)
    var K = [], H = [], n = 2, i, j;
    for (var found = 0; found < 64; n++) {
      var prime = true; for (j = 2; j * j <= n; j++) if (n % j === 0) { prime = false; break; }
      if (!prime) continue;
      if (found < 8) H[found] = (Math.pow(n, 1 / 2) * 4294967296) | 0;
      K[found++] = (Math.pow(n, 1 / 3) * 4294967296) | 0;
    }
    var bytes = unescape(encodeURIComponent(s)), l = bytes.length, w = [];
    for (i = 0; i < l; i++) w[i >> 2] |= bytes.charCodeAt(i) << (24 - (i % 4) * 8);
    w[l >> 2] |= 0x80 << (24 - (l % 4) * 8);
    w[((l + 8) >> 6 << 4) + 15] = l * 8;
    var W = [];
    for (j = 0; j < w.length; j += 16) {
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        if (i < 16) W[i] = w[j + i] | 0;
        else { var x = W[i - 15], y = W[i - 2]; W[i] = (((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ (x >>> 3)) + W[i - 7] + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ (y >>> 10)) + W[i - 16]) | 0; }
        var t1 = (h + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
        var t2 = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H = [H[0] + a, H[1] + b, H[2] + c, H[3] + d, H[4] + e, H[5] + f, H[6] + g, H[7] + h].map(function (v) { return v | 0; });
    }
    return H.map(function (v) { return ("00000000" + (v >>> 0).toString(16)).slice(-8); }).join("");
  }
  function lobbyOrFail(env, code) {
    var L = env.getLobby(clean(code, 8).toUpperCase());
    if (!L) throw new Error("لا توجد غرفة بهذا الرمز (أو انتهت)");
    return L;
  }
  function member(L, b) {
    var p = L.players[b.playerId];
    if (!p || p.secret !== b.secret) throw new Error("لست في هذه الغرفة");
    return p;
  }

  function route(b, env) {
    var now = env.now();
    switch (b.action) {
      case "ping": return { ok: true, now: now, app: "jawebha" };
      case "login": requireAdmin(b, env); return { ok: true, now: now };
      case "bank": { var bank = env.getBank(); return { ok: true, now: now, subjects: bank.subjects, v: bank.v }; }
      case "saveBank": {
        requireAdmin(b, env);
        var subjects = cleanBank(b.subjects);
        return env.withLock(function () {
          var cur = env.getBank();
          if (!b.force && cur.v && Number(b.base) !== cur.v) return { ok: false, conflict: true, error: "عدّل مشرف آخر الأسئلة قبلك", subjects: cur.subjects, v: cur.v };
          return { ok: true, now: now, v: env.putBank(subjects) };
        });
      }

      case "create": {
        var hostName = clean(b.name, 24) || "المضيف";
        var qs = roomQuestions(b.questions);
        var seconds = Math.max(10, Math.min(60, Number(b.seconds) || 20));
        return env.withLock(function () {
          var code;
          do { code = randomId(5, CODE_CHARS); } while (env.getLobby(code));
          var L = {
            code: code, title: clean(b.title, 40) || "تحدّي مباشر", subject: clean(b.subject, 40), seconds: seconds,
            hostKey: randomId(20), hostName: hostName, hostPlayer: "", status: "waiting", round: 1, created: now,
            questions: qs, qIndex: 0, qStart: 0, earlyAt: 0, players: {}, feed: [], seq: 0
          };
          var res = { ok: true, now: now, code: code, hostKey: L.hostKey };
          if (b.play !== false) {
            var p = addPlayer(L, hostName, b.avatar, now);
            L.hostPlayer = p.id; res.playerId = p.id; res.secret = p.secret;
          }
          env.putLobby(L);
          return res;
        });
      }

      case "join": {
        var name = clean(b.name, 24);
        if (!name) throw new Error("اكتب اسمك أولًا");
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now);
          var old = b.playerId && L.players[b.playerId];
          if (old && old.secret === b.secret) {           // the same phone coming back
            old.left = false; old.av = cleanAvatar(b.avatar); env.putLobby(L);
            return { ok: true, now: now, code: L.code, playerId: old.id, secret: old.secret, name: old.name };
          }
          if (L.status === "finished") throw new Error("انتهى هذا التحدّي");
          var p = addPlayer(L, name, b.avatar, now);
          env.putLobby(L);
          return { ok: true, now: now, code: L.code, playerId: p.id, secret: p.secret, name: p.name };
        });
      }

      case "state": return view(settle(lobbyOrFail(env, b.code), now), now, b);

      case "start": {
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now);
          if (b.hostKey !== L.hostKey) throw new Error("المضيف فقط يبدأ اللعبة");
          if (L.status === "waiting") {
            if (!list(L).some(function (p) { return !p.left; })) throw new Error("انتظر حتى ينضم لاعب واحد على الأقل");
            L.status = "playing"; L.qIndex = 0; L.qStart = now + COUNTDOWN_MS; L.earlyAt = 0;
            env.putLobby(L);
          }
          return view(L, now, b);
        });
      }

      case "skip": {   // host: show the answer now, without waiting for the clock
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now);
          if (b.hostKey !== L.hostKey) throw new Error("للمضيف فقط");
          if (phase(timeline(L), now).name === "question") { L.earlyAt = now; env.putLobby(L); }
          return view(settle(L, now), now, b);
        });
      }

      case "again": {  // host: a new game in the same room, with the same players
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now);
          if (b.hostKey !== L.hostKey) throw new Error("للمضيف فقط");
          L.questions = roomQuestions(b.questions);
          L.status = "waiting"; L.round = (L.round || 1) + 1; L.qIndex = 0; L.qStart = 0; L.earlyAt = 0;
          list(L).forEach(function (p) { if (p.left) delete L.players[p.id]; else { p.score = 0; p.ans = {}; } });
          env.putLobby(L);
          return view(L, now, b);
        });
      }

      case "answer": {
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now), p = member(L, b);
          if (L.status !== "playing") throw new Error("اللعبة ليست قائمة الآن");
          var idx = Number(b.qIndex), t = timeline(L);
          if (idx !== L.qIndex) throw new Error("انتهى وقت هذا السؤال");
          if (now < L.qStart) throw new Error("لم يبدأ السؤال بعد");
          if (now > revealAt(t) + (L.earlyAt ? 0 : GRACE_MS)) throw new Error("انتهى الوقت");
          if (p.ans[idx]) return { ok: true, now: now };
          var q = L.questions[idx], c = Number(b.choice);
          if (!(c >= 0 && c <= 2)) throw new Error("اختيار غير صحيح");
          // Time used: the phone's own count (fair on a slow network), but never more than LAG_S
          // earlier than what the server saw, and never past the end.
          var server = Math.min(L.seconds, (now - L.qStart) / 1000), told = Number(b.t);
          var used = told >= 0 ? Math.min(server, Math.max(server - LAG_S, told)) : server;
          var ok = c === q[4];
          p.ans[idx] = { c: c, ok: ok, t: Math.round(used * 10) / 10, pts: ok ? Math.ceil((L.seconds - used) * 1000 / L.seconds) : 0 };
          p.score += p.ans[idx].pts;
          if (!list(L).some(function (x) { return !x.left && !x.ans[idx]; }) && !L.earlyAt) L.earlyAt = now;   // everyone answered
          env.putLobby(L);
          return { ok: true, now: now };
        });
      }

      case "react": {  // a face (0-7) or a short message, shown flying on everyone's screen
        return env.withLock(function () {
          var L = lobbyOrFail(env, b.code), p = member(L, b);
          if (p.lastReact && now - p.lastReact < 1200) return { ok: true };
          p.lastReact = now;
          var f = { n: (L.seq || 0) + 1, id: p.id, name: p.name };
          if (b.face >= 0 && b.face <= 7) f.f = Math.floor(b.face); else f.x = clean(b.text, 28);
          if (f.f == null && !f.x) return { ok: true };
          L.seq = f.n; L.feed = (L.feed || []).concat([f]).slice(-20);
          env.putLobby(L);
          return { ok: true };
        });
      }

      case "leave": {
        return env.withLock(function () {
          var L = settle(lobbyOrFail(env, b.code), now), p = L.players[b.playerId];
          if (p && p.secret === b.secret) { if (L.status === "waiting") delete L.players[p.id]; else p.left = true; env.putLobby(L); }
          return { ok: true };
        });
      }
    }
    throw new Error("طلب غير معروف");
  }

  return { sha256: sha256, handle: handle, advance: advance, phase: phase, cleanBank: cleanBank, randomId: randomId, FEEDBACK_MS: FEEDBACK_MS, REVEAL_MS: REVEAL_MS };
})();


// ======================= Google Apps Script part (not used in the browser) =================

var SHEET = "questions";
var COLS = ["المادة", "السؤال", "الخيار ١", "الخيار ٢", "الخيار ٣", "رقم الإجابة الصحيحة (١-٣)"];

// Run once from the Apps Script editor (choose "setup", press Run): creates the questions sheet.
// It stays empty until the admin saves questions from the game (the game's built-in questions are
// uploaded with the first save), or until you fill it here: one row per question.
function setup() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
  if (sh.getLastRow() === 0) sh.appendRow(COLS);
  sh.setFrozenRows(1); sh.setRightToLeft(true);
}

function doGet() { return json_({ ok: true, app: "jawebha" }); }
function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: "bad request" }); }
  return json_(Jawebha.handle(body, gasEnv_()));
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function digits_(s) { return String(s).replace(/[٠-٩]/g, function (d) { return "٠١٢٣٤٥٦٧٨٩".indexOf(d); }); }

function gasEnv_() {
  var cache = CacheService.getScriptCache(), props = PropertiesService.getScriptProperties();
  function sheet() {
    var sh = SpreadsheetApp.getActive().getSheetByName(SHEET);
    if (!sh) throw new Error("Run setup() first");
    return sh;
  }
  function version() { return Number(props.getProperty("BANK_V") || 0); }
  return {
    now: function () { return Date.now(); },
    password: function () { return props.getProperty("ADMIN_PASSWORD") || ""; },
    adminUser: function () { return props.getProperty("ADMIN_USERNAME") || ""; },
    getBank: function () {
      var v = version(), hit = cache.get("bank:" + v);
      if (hit) return { subjects: JSON.parse(hit), v: v };
      var sh = sheet(), n = sh.getLastRow() - 1, at = {}, subjects = [];
      (n > 0 ? sh.getRange(2, 1, n, COLS.length).getDisplayValues() : []).forEach(function (r) {
        var name = String(r[0]).trim();
        if (!name) return;
        if (!(name in at)) { at[name] = subjects.length; subjects.push({ name: name, qs: [] }); }
        if (String(r[1]).trim()) subjects[at[name]].qs.push([r[1], r[2], r[3], r[4], Number(digits_(r[5])) - 1]);
      });
      subjects = Jawebha.cleanBank(subjects);
      try { cache.put("bank:" + v, JSON.stringify(subjects), 21600); } catch (e) { /* too big for the cache: read the sheet each time */ }
      return { subjects: subjects, v: v };
    },
    putBank: function (subjects) {
      var rows = [];
      subjects.forEach(function (s) {
        if (!s.qs.length) rows.push([s.name, "", "", "", "", ""]);   // an empty subject keeps its name
        s.qs.forEach(function (q) { rows.push([s.name, q[0], q[1], q[2], q[3], q[4] + 1]); });
      });
      var sh = sheet();
      if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, COLS.length).clearContent();
      if (rows.length) sh.getRange(2, 1, rows.length, COLS.length).setNumberFormat("@").setValues(rows);
      var v = Date.now();
      props.setProperty("BANK_V", String(v));
      return v;
    },
    getLobby: function (code) { var s = cache.get("L:" + code); return s ? JSON.parse(s) : null; },
    putLobby: function (L) {   // a room lives 6 hours
      try { cache.put("L:" + L.code, JSON.stringify(L), 21600); }
      catch (e) { throw new Error("الغرفة كبيرة جدًا: قلّل عدد الأسئلة أو اللاعبين"); }
    },
    withLock: function (fn) {
      var lock = LockService.getScriptLock();
      lock.waitLock(15000);
      try { return fn(); } finally { lock.releaseLock(); }
    }
  };
}

// Editing the sheet by hand: the game picks the change up at once.
function onEdit(e) {
  if (e && e.range.getSheet().getName() === SHEET) PropertiesService.getScriptProperties().setProperty("BANK_V", String(Date.now()));
}
