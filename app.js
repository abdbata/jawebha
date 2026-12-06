/* جاوبها إذا بتقدر! — built on the original prototype (g17): same screens, characters, timer, scoring and sounds,
   now as a full page with saved data, detailed sound settings, subject management and CSV import / export. */
(() => {
'use strict';
const r = document.getElementById('g17');
const ar = n => Math.round(n).toLocaleString('ar-EG', { useGrouping: false });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Arabic counting: 1 بطاقة واحدة، 2 بطاقتان، 3–10 بطاقات، 11+ بطاقة
const cards = n => n === 1 ? 'بطاقة واحدة' : n === 2 ? 'بطاقتان' : n >= 3 && n <= 10 ? ar(n) + ' بطاقات' : ar(n) + ' بطاقة';
const qcount = n => n === 1 ? 'سؤال واحد' : n === 2 ? 'سؤالان' : n >= 3 && n <= 10 ? ar(n) + ' أسئلة' : ar(n) + ' سؤالًا';
const lines = n => n === 1 ? 'سطر واحد' : n === 2 ? 'سطران' : n >= 3 && n <= 10 ? ar(n) + ' أسطر' : ar(n) + ' سطرًا';
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---------- saved state (this browser) ----------
const KEY = 'jawebha:v1';
const SOUND_DEFAULTS = { master: true, clicks: true, ticks: true, correct: true, wrong: true, victory: true, alarm: true, volume: 0.85 };
let saved0 = {};
try { saved0 = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { saved0 = {}; }
let subjects = Array.isArray(saved0.subjects) && saved0.subjects.length ? saved0.subjects : JSON.parse(JSON.stringify(window.JAWEBHA_SUBJECTS));
let snd = Object.assign({}, SOUND_DEFAULTS, saved0.sound || {});
let keep = !!saved0.keep, saved = saved0.saved || null, name = saved0.name || '';
let parts = Array.isArray(saved0.parts) ? saved0.parts : [0, 0, 0, 0, 0, 0, 0, 0], colors = Array.isArray(saved0.colors) ? saved0.colors : [1, 0, 0, 0];
let guest = !!saved0.guest, bankV = Number(saved0.bankV) || 0;   // entered as a guest; version of the server's questions
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify({ subjects, sound: snd, keep, saved, name, parts, colors, guest, bankV })); } catch (e) { /* private mode: the game still works */ }
}

// ---------- who is playing: a guest (name only) or the admin (password) ----------
const API = (window.JAWEBHA_API || '').trim();   // config.js; empty = everything stays in this browser
const store = { get: (s, k) => { try { return s.getItem(k) || ''; } catch (e) { return ''; } }, set: (s, k, v) => { try { v ? s.setItem(k, v) : s.removeItem(k); } catch (e) { /* ignore */ } } };
let adminPw = store.get(localStorage, 'jawebha:admin'), adminUser = store.get(localStorage, 'jawebha:adminuser');
if (!adminUser) adminPw = '';   // an admin login from before usernames: log in again
const isAdmin = () => !!adminPw;
const loggedIn = () => isAdmin() || guest;
const ADMIN_PAGES = ['manage', 'newsub', 'editor', 'rename'];
let joinCode = (new URLSearchParams(location.search).get('join') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
let homeMsg = '', syncMsg = '', hostOnly = false;

let page = 'home', subject = 0, tab = 0, limit = Math.min(10, subjects[0] ? subjects[0].qs.length : 10), mode = 'solo';
let bankDirty = false;
let ac, bus, timer, raf, epoch = 0, q = 0, run = [], players = [], records = [], locked = false, pick = -1, start, edit = -1, notice = '';
const labels = ['الوجه', 'الشعر', 'الأنف', 'العين', 'الحواجب', 'الفم', 'القبعة', 'النظارة'];
const pal = [['#f4ddc3', '#d7b18d', '#be916b', '#a77958', '#80553c', '#53372b'], ['#34271e', '#63432d', '#a27b43', '#202628', '#914c30', '#9b998f'], ['#4b674b', '#4d6d87', '#914d3d', '#ac8a4e', '#68537a', '#44494c'], ['#4b674b', '#914d3d', '#34271e', '#ac8a4e', '#4d6d87', '#e5d2ad']];
const siteURL = () => location.origin + location.pathname;

// ---------- sound (Web Audio, starts on the first tap because browsers block autoplay) ----------
function unlock() {
  try {
    if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); bus = ac.createGain(); bus.connect(ac.destination); }
    bus.gain.value = snd.master ? snd.volume : 0;
    if (ac.state === 'suspended') ac.resume();
  } catch (e) { /* no audio on this device */ }
}
function tone(f, end, d, v, delay = 0) {
  if (!snd.master || !ac || !bus) return;
  try {
    const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(end, t + d);
    g.gain.setValueAtTime(.001, t); g.gain.linearRampToValueAtTime(v, t + .004); g.gain.exponentialRampToValueAtTime(.001, t + d);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + d + .01);
  } catch (e) { /* ignore */ }
}
const SOUNDS = {
  clicks: { label: 'صوت الكبسات', play: () => { tone(520, 410, .075, .12); tone(780, 620, .045, .035, .012); } },
  ticks: { label: 'صوت العدّاد', play: () => { for (let s = 0; s < 3; s++) { const n = s + 2; for (let j = 0; j < n; j++) tick(j === 0, s + j / n, true); } } },
  correct: { label: 'الإجابة الصحيحة', play: () => [523, 659, 784].forEach((f, i) => tone(f, f, .2, .14, i * .13)) },
  wrong: { label: 'الإجابة الخاطئة', play: () => tone(280, 190, .22, .13) },
  victory: { label: 'صوت الفوز', play: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, f, .22, .14, i * .14)); [523, 659, 784].forEach(f => tone(f, f, .7, .07, .62)); } },
  alarm: { label: 'تنبيه انتهاء الوقت', play: () => { tone(880, 880, .17, .17); tone(880, 880, .17, .17, .23); tone(660, 520, .35, .17, .46); } },
};
const sfx = k => { if (snd[k]) SOUNDS[k].play(); };
function tick(m, d = 0, force) { if (snd.ticks || force) tone(m ? 720 : 520, m ? 290 : 260, m ? .05 : .027, m ? .18 : .095, d); }

// ---------- pieces of the page ----------
const b = (t, a, c = '', extra = '') => `<button data-a="${a}" class="${c}" ${extra}>${t}</button>`;
function gear() { return '<svg width="28" viewBox="0 0 40 40" aria-hidden="true"><path d="M16 3H24L26 9L32 7L37 14L33 20L37 26L32 33L26 31L24 37H16L14 31L8 33L3 26L7 20L3 14L8 7L14 9Z" fill="#b89b70" stroke="#795c39" stroke-width="2"/><circle cx="20" cy="20" r="7" fill="#f8eed8" stroke="#795c39" stroke-width="2"/></svg>'; }
const top = t => `<div class="row">${b('❯', 'home', 'round', 'aria-label="الرئيسية"')}<b>${t}</b>${b(gear(), 'settings', 'round', 'aria-label="الإعدادات"')}</div>`;
const who = p => `${esc(p.name)}${p.bot ? '<span class="bot">افتراضي</span>' : ''}`;
function avatar(a = parts, c = colors, size = 140) {
  const s = pal[0][c[0]], h = pal[1][c[1]], sh = pal[2][c[2]], hat = pal[3][c[3]];
  const hs = ['M35 64Q20 10 80 13Q140 10 125 64L108 38Q80 60 54 37Z', 'M35 65L29 32L47 15L63 25L80 8L95 25L115 13L132 35L124 65L100 40H55Z', 'M35 65Q18 20 45 20Q55 0 80 18Q110 0 122 22Q145 30 125 65L111 42Q80 58 48 42Z', 'M36 65Q25 12 80 12Q135 12 124 65L116 40H44Z', 'M35 70Q12 9 78 13Q148 10 125 78L113 48Q68 66 51 32Z', 'M40 60L32 38L46 22L59 29L76 9L89 24L112 15L128 38L121 62L100 42L60 43Z', 'M37 61Q30 20 80 18Q130 20 123 61L117 38Q80 27 43 38Z', ''];
  const hats = ['', `<path d="M33 43Q33 3 80 3Q127 3 127 43Z" fill="${hat}"/><ellipse cx="98" cy="44" rx="43" ry="7" fill="${hat}"/>`, `<path d="M33 46Q35 8 80 8Q125 8 127 46Z" fill="${hat}"/><rect x="30" y="37" width="100" height="15" rx="5" fill="${hat}"/>`, `<path d="M38 45L48 10H112L122 45Z" fill="${hat}"/><ellipse cx="80" cy="46" rx="65" ry="8" fill="${hat}"/>`, `<path d="M39 46Q25 10 80 8Q135 10 121 46Z" fill="#eee0c3"/><path d="M34 30Q80 38 126 30" stroke-width="7"/>`, `<path d="M46 43L51 8H109L114 43Z" fill="${hat}"/>`, `<path d="M33 43Q40 10 75 12Q113 4 130 35L117 46Z" fill="${hat}"/>`, `<path d="M31 40L48 22H112L129 40L80 55Z" fill="${hat}"/>`];
  return `<svg viewBox="0 0 160 160" width="${size}" role="img" aria-label="شخصية اللاعب"><circle cx="80" cy="80" r="70" fill="#d7bf97"/><g stroke="#49382b" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M16 153Q16 115 65 111H95Q144 115 144 153Z" fill="${sh}"/><path d="M65 104V120Q80 130 95 120V104" fill="${s}"/><ellipse cx="37" cy="77" rx="8" ry="12" fill="${s}"/><ellipse cx="123" cy="77" rx="8" ry="12" fill="${s}"/><rect x="${36 + a[0]}" y="29" width="${88 - a[0] * 2}" height="94" rx="${25 + a[0] * 3}" fill="${s}"/>${hs[a[1]] ? `<path d="${hs[a[1]]}" fill="${h}"/>` : ''}<path d="M48 64Q59 ${52 + a[4] * 2} 70 64M90 64Q101 ${52 + a[4] * 2} 112 64" fill="none" stroke-width="${2 + a[4] * .3}"/><ellipse cx="60" cy="76" rx="${10 - a[3] * .5}" ry="${4 + a[3] * .6}" fill="#fff"/><ellipse cx="100" cy="76" rx="${10 - a[3] * .5}" ry="${4 + a[3] * .6}" fill="#fff"/><circle cx="60" cy="76" r="4" fill="#49382b"/><circle cx="100" cy="76" r="4" fill="#49382b"/><path d="M80 76L${75 - a[2]} 90Q80 96 ${85 + a[2]} 91M66 100Q80 ${114 - a[5] * 3} 94 100" fill="none"/>${a[7] ? `<g fill="${a[7] === 3 ? '#594c40' : 'none'}" stroke-width="${2 + a[7] * .3}"><rect x="43" y="65" width="33" height="23" rx="${a[7] * 2}"/><rect x="84" y="65" width="33" height="23" rx="${a[7] * 2}"/><path d="M76 74H84"/></g>` : ''}${hats[a[6]]}</g></svg>`;
}
function icon(i) { const p = ['<ellipse cx="20" cy="20" rx="12" ry="16" fill="#d7b18d"/>', '<path d="M5 29V13Q20 -3 35 13V29L26 12L16 20L10 13Z" fill="#34271e"/>', '<path d="M23 5L12 28Q17 36 27 28" fill="none"/>', '<path d="M3 20Q20 1 37 20Q20 39 3 20Z" fill="#fff"/><circle cx="20" cy="20" r="7" fill="#63432d"/>', '<path d="M4 25Q20 8 36 25" fill="none" stroke-width="5"/>', '<path d="M4 14Q20 23 36 14Q20 39 4 14Z" fill="#a86b52"/>', '<path d="M4 27V18Q4 3 20 3Q36 3 36 27Z" fill="#50694c"/><path d="M20 27H39V33H20Z"/>', '<rect x="2" y="12" width="16" height="15" rx="4" fill="none"/><rect x="22" y="12" width="16" height="15" rx="4" fill="none"/><path d="M18 18H22"/>']; return `<svg viewBox="0 0 40 40" width="28" aria-hidden="true"><g stroke="#49382b" stroke-width="2.5">${p[i]}</g></svg>`; }
function book() { return '<svg viewBox="0 0 80 75" width="65" aria-hidden="true"><g fill="#c6a574" stroke="#795c39" stroke-width="2.5"><rect x="18" y="8" width="44" height="56" rx="5" transform="rotate(8 40 35)"/><rect x="9" y="12" width="44" height="56" rx="5" fill="#f5e5c6"/><path d="M18 25H44M18 35H44M18 45H36"/></g></svg>'; }
const words = ['معصّب!', 'أنا أسطورة!', 'يا سلام!', 'مش معقول!', 'سهلة!', 'يا خسارة!', 'تحدّاني!', 'ركّز!'];
function face(i, size = 30) { const eyes = ['<path d="M11 15L20 19M37 15L28 19"/>', '<path d="M10 16H21V23H10ZM27 16H38V23H27ZM21 19H27" fill="#493729"/>', '<path d="M12 21L16 15L20 21M28 21L32 15L36 21"/>', '<circle cx="16" cy="19" r="3"/><circle cx="32" cy="19" r="3"/>', '<path d="M12 18H20"/><circle cx="32" cy="19" r="2"/>', '<path d="M12 20Q16 13 20 20M28 20Q32 13 36 20"/>', '<path d="M11 14L21 18M37 14L27 18"/><circle cx="16" cy="21" r="2"/><circle cx="32" cy="21" r="2"/>', '<path d="M12 15H20M28 15H36"/><circle cx="16" cy="20" r="2"/><circle cx="32" cy="20" r="2"/>']; const mouths = ['<path d="M16 34Q24 25 32 34"/>', '<path d="M14 29Q24 40 34 29Z" fill="#fff6de"/>', '<path d="M13 28Q24 43 35 28Z" fill="#fff6de"/>', '<ellipse cx="24" cy="31" rx="5" ry="6"/>', '<path d="M17 31Q27 35 34 27"/>', '<path d="M16 34Q24 25 32 34"/><path d="M13 25L10 31" stroke="#7696a6" stroke-width="4"/>', '<path d="M14 29Q24 38 34 29Z" fill="#fff6de"/>', '<path d="M17 31H31"/>']; return `<svg width="${size}" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="${['#cf957b', '#d9b66b', '#e5cca1', '#b7c8a3', '#dfc394', '#c7b6a4', '#d5ad69', '#b4c09a'][i]}" stroke="#795c39" stroke-width="2"/><g stroke="#493729" stroke-width="2.4" fill="none" stroke-linecap="round">${eyes[i]}${mouths[i]}</g></svg>`; }
function chat() { return `<div id="chat17" style="padding:7px;margin:10px 0;border:1px solid #b49c77;border-radius:12px;background:#ecddc0"><div style="display:grid;grid-template-columns:repeat(8,1fr);gap:2px">${words.map((w, i) => `<button class="face" data-a="react:${i}" title="${w}" aria-label="${w}">${face(i)}</button>`).join('')}</div><div class="row"><input id="msg17" maxlength="28" placeholder="كلمة أو كلمتين..." style="padding:6px;font-size:12px">${b('إرسال', 'comment', 'tiny')}</div></div>`; }
function fly(el, html) { const a = el.getBoundingClientRect(), rr = r.getBoundingClientRect(), d = document.createElement('div'); d.className = 'fly'; d.style.left = Math.max(3, Math.min(rr.width - 95, a.left - rr.left)) + 'px'; d.style.top = a.top - rr.top + 'px'; d.innerHTML = html; r.appendChild(d); setTimeout(() => d.remove(), 4000); }
function toggle(t, k, v) { return `<div class="row" style="padding:12px 0;border-bottom:1px solid #d3bf9b"><b>${t}</b><button data-a="${k}" aria-pressed="${v}" style="width:68px;padding:5px;background:${v ? '#50694c' : '#b6a58a'};color:${v ? 'white' : '#493729'}">${v ? 'مفعّل' : 'مغلق'}</button></div>`; }
function stop() { clearInterval(timer); cancelAnimationFrame(raf); epoch++; }
const subjOptions = () => subjects.map((s, i) => `<option value="${i}" ${i === subject ? 'selected' : ''}>${esc(s.name)} · ${cards(s.qs.length)}</option>`).join('');

// ---------- screens ----------
function render() {
  stop();
  if (page === 'live') { liveDraw(true); return; }
  if (ADMIN_PAGES.includes(page) && !isAdmin()) page = 'home';
  if (page !== 'login' && !loggedIn()) page = 'login';
  const S = subjects[subject] || { name: '', qs: [] };
  if (page === 'login') r.innerHTML = `<div class="paper" style="transform:rotate(-3deg);border:3px double #967b52;margin:22px 9px 26px"><h1 style="font-size:clamp(32px,8vw,44px);margin:8px">جاوبها<br>إذا بتقدر!</h1><small>تحدّي الذكاء والسرعة</small></div>${joinCode ? `<div class="note" style="text-align:center">اكتب اسمك وستدخل مباشرة إلى الغرفة <b dir="ltr">${esc(joinCode)}</b></div>` : ''}<div class="paper stack"><h2 style="margin:4px">ادخل كضيف</h2><input id="gname17" placeholder="اسمك (يظهر للاعبين)" value="${esc(name)}" maxlength="24" autocomplete="nickname" aria-label="اسمك"><small id="gerr17" class="err"></small>${b(joinCode ? 'ادخل الغرفة' : 'متابعة كضيف', 'guest', 'green')}</div><div class="paper stack"><h2 style="margin:4px">دخول المشرف</h2><small>المشرف يضيف الأسئلة والأجوبة لكل اللاعبين.</small><input id="auser17" placeholder="اسم المستخدم" autocomplete="username" aria-label="اسم مستخدم المشرف"><input id="apw17" type="password" placeholder="كلمة السر" autocomplete="current-password" aria-label="كلمة سر المشرف"><small id="aerr17" class="err"></small>${b('دخول المشرف', 'adminlogin')}</div>${API ? '' : `<div class="note">وضع هذا الجهاز: لم يُضبط خادم اللعبة بعد (config.js)، فالأسئلة والغرف تعمل في هذا المتصفح فقط.</div>`}`;

  if (page === 'joincode') r.innerHTML = top('انضم إلى غرفة') + `<div class="paper stack"><h2>تحدٍّ مباشر مع أصحابك</h2><small>امسح رمز QR من شاشة المضيف بكاميرا هاتفك، أو اكتب رمز الغرفة:</small><input id="code17" maxlength="5" autocomplete="off" autocapitalize="characters" placeholder="• • • • •" style="text-align:center;letter-spacing:8px;font-size:26px;font-weight:bold;direction:ltr;text-transform:uppercase" aria-label="رمز الغرفة"><small id="error17" class="err"></small>${b('انضم', 'joinroom', 'green')}</div>${b('رجوع', 'home')}`;
  if (page === 'home') r.innerHTML = `<div class="row">${b(avatar(parts, colors, 34), 'avatar', 'round', 'aria-label="شخصيتي"')}<b>لعبة التحدّي</b>${b(gear(), 'settings', 'round', 'aria-label="الإعدادات"')}</div><div class="paper" style="transform:rotate(-3deg);border:3px double #967b52;margin:25px 9px 28px"><h1 style="font-size:clamp(32px,8vw,44px);margin:8px">جاوبها<br>إذا بتقدر!</h1><small>تحدّي الذكاء والسرعة</small></div><div class="grid">${subjects.map((s, i) => b(book() + `<b>${esc(s.name)}</b><small>${cards(s.qs.length)}</small>`, 'subject:' + i, 'tile')).join('')}${isAdmin() ? b('<span style="font-size:40px;color:#50694c">＋</span><b>إضافة مادة</b>', 'newsub', 'tile') : ''}</div><div class="stack" style="margin-top:17px">${b('إنشاء لعبة جديدة', 'avatar', 'green')}${b('انضم إلى غرفة', 'joincode')}${isAdmin() ? b('إدارة الأسئلة', 'manage') : ''}${b('تخصيص شخصيتي', 'avatar')}${b('طريقة اللعب', 'help')}</div><p style="text-align:center"><small>${isAdmin() ? 'دخلت كمشرف' : 'دخلت كضيف'}${name ? ' · ' + esc(name) : ''} · </small>${b('خروج', 'logout', 'tiny')}</p>`;
  if (page === 'home' && homeMsg) { r.insertAdjacentHTML('afterbegin', `<div class="note err" style="text-align:center">${esc(homeMsg)}</div>`); homeMsg = ''; }

  if (page === 'settings') r.innerHTML = top('الإعدادات') + `<div class="paper">${avatar(parts, colors, 85)}<h2>شخصيتي</h2>${toggle('تثبيت الشخصية', 'keep', keep)}</div><div class="paper"><h2>إعدادات الصوت</h2>${toggle('الصوت العام', 'master', snd.master)}<p>مستوى الصوت <b id="vol17">${Math.round(snd.volume * 100)}%</b></p><input type="range" id="slider17" min="0" max="100" value="${snd.volume * 100}" style="accent-color:#50694c" aria-label="مستوى الصوت">${Object.entries(SOUNDS).map(([k, v]) => `<div class="sound-row"><b>${v.label}</b><button data-a="snd:${k}" aria-pressed="${snd[k]}" style="width:68px;padding:5px;background:${snd[k] ? '#50694c' : '#b6a58a'};color:${snd[k] ? 'white' : '#493729'}">${snd[k] ? 'مفعّل' : 'مغلق'}</button>${b('تجربة', 'test:' + k, 'tiny')}</div>`).join('')}<p id="audio17"><small>${snd.master ? 'اضغط «تجربة» لسماع كل صوت' : 'الصوت العام مغلق'}</small></p></div><div class="stack">${b('حفظ الإعدادات', 'home', 'green')}${isAdmin() ? b('إرجاع الأسئلة الأصلية', 'resetq') : ''}${b('تسجيل الخروج', 'logout')}</div>`;

  if (page === 'exit') r.innerHTML = top('الخروج') + `<div class="paper stack"><h2>بدك تطلع من اللعبة؟</h2>${b('نعم، خروج', 'home', 'green')}${b('إلغاء', 'settings')}</div>`;

  if (page === 'avatar') r.innerHTML = top('تخصيص شخصيتي') + `<div class="paper">${avatar(parts, colors, 185)}<input id="name17" placeholder="اسم اللاعب" value="${esc(name)}" maxlength="24" aria-label="اسم اللاعب"><div style="display:grid;grid-template-columns:repeat(8,1fr);gap:3px;margin:14px 0">${labels.map((l, i) => `<button data-a="tab:${i}" title="${l}" aria-label="${l}" class="${tab === i ? 'active' : ''}" style="padding:2px">${icon(i)}</button>`).join('')}</div><b>${labels[tab]}</b><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:10px 0 18px">${Array.from({ length: 8 }, (_, i) => { const a = [...parts]; a[tab] = i; return `<button data-a="part:${i}" class="${parts[tab] === i ? 'active' : ''}" style="padding:1px">${avatar(a, colors, 70)}</button>`; }).join('')}</div>${['لون البشرة', 'لون الشعر', 'لون الملابس', 'لون القبعة'].map((l, j) => `<div style="text-align:right"><b>${l}</b></div><div class="palette">${pal[j].map((c, i) => `<button data-a="color:${j}:${i}" aria-label="${l} ${i + 1}" style="background:${c};border:3px solid ${colors[j] === i ? '#50694c' : '#ad936c'}"></button>`).join('')}</div>`).join('')}<div class="stack">${b('شخصية عشوائية', 'random')}${b('حفظ الشخصية والمتابعة', 'lobby', 'green')}</div></div>`;

  if (page === 'lobby') r.innerHTML = top('غرفة التحدّي') + `<div class="paper">${avatar()}<h2>${esc(name || 'أنت')}</h2><select id="lobbysub17" style="width:100%" aria-label="المادة">${subjOptions()}</select><p>عدد البطاقات</p><div class="row" style="justify-content:center;margin:12px">${[...new Set([5, 10, 20].map(n => Math.min(n, S.qs.length)))].filter(n => n > 0).map(n => b(ar(n), 'limit:' + n, limit === n ? 'active' : '')).join('')}</div><div class="stack">${b('تدريب لحالي', 'mode:solo', mode === 'solo' ? 'active' : '')}${b('تحدّي مع ٣ لاعبين افتراضيين', 'mode:bot', mode === 'bot' ? 'active' : '')}${mode === 'bot' ? '<div class="note">اللاعبون الافتراضيون للتدريب فقط، يجاوبون تلقائيًا وليسوا أشخاصًا حقيقيين.</div>' : ''}${b('تحدٍّ مباشر مع أصحابي (رمز QR)', 'mode:live', mode === 'live' ? 'active' : '')}${mode === 'live' ? `<div class="note">تفتح غرفة لها رمز QR: من يمسحه بهاتفه يدخل الغرفة فورًا، وتتنافسون على نفس الأسئلة في الوقت نفسه.</div><button data-a="hostonly" aria-pressed="${hostOnly}" class="${hostOnly ? 'active' : ''}">${hostOnly ? '☑' : '☐'} أنا المضيف فقط (شاشة عرض، لا ألعب)</button>` : ''}<small id="error17" class="err"></small>${b(mode === 'live' ? 'افتح الغرفة' : 'ابدأ اللعبة', 'start', 'green')}</div></div>`;


  if (page === 'newsub') r.innerHTML = top('إضافة مادة') + `<div class="paper stack"><input id="subname17" placeholder="اسم المادة الجديدة" maxlength="40"><small id="error17" class="err"></small>${b('إضافة المادة وحفظها', 'savesub', 'green')}</div>`;

  if (page === 'manage') r.innerHTML = top('إدارة الأسئلة') + `<div class="paper"><select id="sub17" style="width:100%" aria-label="المادة">${subjOptions()}</select><p>${esc(notice)}</p><div class="note">${API ? `الأسئلة محفوظة على الخادم ويراها كل اللاعبين. <b id="sync17">${esc(syncMsg)}</b>` : 'وضع هذا الجهاز: الأسئلة محفوظة في هذا المتصفح فقط حتى يُضبط الخادم (config.js).'}</div><div class="stack">${b('＋ إضافة سؤال', 'addq', 'green')}<div class="row">${b('استيراد CSV', 'importcsv', '', 'style="flex:1"')}${b('تصدير CSV', 'exportcsv', '', 'style="flex:1"')}</div><input type="file" id="csv17" accept=".csv,text/csv" hidden><small>ملف CSV: السؤال، الخيار ١، الخيار ٢، الخيار ٣، رقم الإجابة الصحيحة (١–٣). يفتح ويُحفظ من Excel.</small><div class="row">${b('إعادة تسمية المادة', 'renamesub', '', 'style="flex:1"')}${b('حذف المادة', 'delsub', 'danger', 'style="flex:1"')}</div>${b('＋ إضافة مادة', 'newsub')}${b('العب هذه المادة', 'lobby')}</div>${S.qs.map((x, i) => `<div class="q-item"><b>${ar(i + 1)}. ${esc(x[0])}</b><div><small>الصحيح: ${esc(x[x[4] + 1])}</small></div><div style="margin-top:6px">${b('تعديل', 'editq:' + i, 'tiny')} ${b('حذف', 'delq:' + i, 'tiny')}</div></div>`).join('') || '<p><small>لا توجد أسئلة في هذه المادة بعد.</small></p>'}</div>`;

  if (page === 'rename') r.innerHTML = top('إعادة تسمية المادة') + `<div class="paper stack"><input id="subname17" value="${esc(S.name)}" maxlength="40"><small id="error17" class="err"></small>${b('حفظ الاسم', 'saverename', 'green')}${b('إلغاء', 'manage')}</div>`;

  if (page === 'editor') { const x = edit < 0 ? ['', '', '', '', 0] : S.qs[edit]; r.innerHTML = top('تحرير السؤال') + `<div class="paper stack">${[0, 1, 2, 3].map(i => `<input id="e17${i}" placeholder="${i ? 'الخيار ' + ar(i) : 'السؤال'}" value="${esc(x[i])}">`).join('')}<select id="correct17" aria-label="الإجابة الصحيحة">${[0, 1, 2].map(i => `<option value="${i}" ${i === x[4] ? 'selected' : ''}>الإجابة الصحيحة ${ar(i + 1)}</option>`).join('')}</select><small id="error17" class="err"></small>${b('حفظ السؤال', 'saveq', 'green')}${b('إلغاء', 'manage')}</div>`; }

  if (page === 'help') r.innerHTML = top('طريقة اللعب') + `<div class="paper help"><h2>كيف ألعب؟</h2><ol><li>اختر مادة من الصفحة الرئيسية.</li><li>صمّم شخصيتك: الوجه، الشعر، الأنف، العين، الحواجب، الفم، القبعة، النظارة، والألوان. أو اضغط «شخصية عشوائية».</li><li>في غرفة التحدّي اختر عدد البطاقات (٥ أو ١٠ أو ٢٠)، والعب لوحدك أو مع ٣ لاعبين افتراضيين، أو افتح «تحدٍّ مباشر» لأصحابك.</li><li>التحدّي المباشر: تظهر للمضيف شاشة فيها رمز QR ورمز من ٥ أحرف. من يمسح الرمز بكاميرا هاتفه يدخل الغرفة مباشرة (يكتب اسمه أول مرة فقط)، أو يضغط «انضم إلى غرفة» ويكتب الرمز. يبدأ المضيف، وكل الأسئلة للجميع في الوقت نفسه.</li><li>لكل سؤال ٣ خيارات و٢٠ ثانية. كل ثانية متبقية تساوي ٥٠ نقطة إذا جاوبت صح، والإجابة الخطأ أو انتهاء الوقت = ٠.</li><li>بعد كل سؤال يظهر بطل الجولة والترتيب العام، وفي النهاية منصة الأبطال ومراجعة أخطائك.</li></ol><h2>الأصوات</h2><ul><li>الأصوات تعمل بعد أول ضغطة على الشاشة (هذا شرط المتصفحات).</li><li>العدّاد: كبستان كل ثانية في أول ١٠ ثوانٍ، ثم ٣، ثم ٤ في آخر ٥ ثوانٍ، وتنبيه عند انتهاء الوقت.</li><li>من ⚙ الإعدادات: الصوت العام ومستواه، وتشغيل أو إطفاء كل صوت لوحده مع زر «تجربة».</li></ul><h2>الدخول والأسئلة</h2><ul><li>ادخل كضيف باسمك فقط، أو كمشرف بكلمة السر.</li><li>المشرف فقط يرى «إدارة الأسئلة»: يضيف مادة أو سؤالًا، يعدّل أو يحذف، ويستورد أو يصدّر بملف CSV يفتح في Excel. ما يحفظه المشرف يصل لكل اللاعبين.</li><li>شخصيتك وإعداداتك محفوظة على هذا الجهاز وهذا المتصفح.</li></ul></div>${b('الرئيسية', 'home', 'green')}`;
}

function clock() { return `<svg viewBox="0 0 320 240" width="165" aria-hidden="true"><rect x="145" y="10" width="30" height="22" rx="4" fill="#ae8d5c" stroke="#725636" stroke-width="3"/><path d="M219 46L232 30L244 40L231 56Z" fill="#ae8d5c" stroke="#725636" stroke-width="3"/><circle cx="160" cy="127" r="90" fill="#c4a578" stroke="#795c39" stroke-width="5"/><circle cx="160" cy="127" r="76" fill="#f8eed8" stroke="#50694c" stroke-width="8" stroke-dasharray="5 10" id="ring17"/><text x="160" y="138" text-anchor="middle" font-size="55" font-weight="bold" fill="#493729" id="sec17">٢٠</text><text x="160" y="161" text-anchor="middle" font-size="14" fill="#493729" id="unit17">ثانية</text><g id="arrow17" fill="#b83c30" style="display:none"><path d="M54 65L83 94L75 98L65 85L68 106L59 111Z"/><path d="M266 65L237 94L245 98L255 85L252 106L261 111Z"/></g></svg>`; }
function speed(t, ok) { return !ok ? [5, 'بتعوّضها بالجولة الجاية!'] : t <= 2 ? [0, 'أسطورة السرعة!'] : t <= 5 ? [1, 'سريع مثل الحصان!'] : t <= 10 ? [2, 'سرعة ممتازة!'] : t <= 15 ? [3, 'سرعة متوسطة'] : t <= 18 ? [4, 'بدك تسرّع شوي!'] : [4, 'باللحظة الأخيرة!']; }
function art(i) { if (i === 5) return face(5, 75); const p = ['<path d="M58 4L23 48H45L31 85L78 33H53L68 4Z" fill="#d9b14f"/><path d="M7 25H25M4 38H16M64 66H84" fill="none"/>', '<path d="M19 80Q35 62 30 43L40 20L43 5L54 17L67 9L69 29L85 45L76 59L60 50L51 67L69 80Z" fill="#caa16a"/><path d="M40 20Q19 29 23 56L14 68M47 30L40 44M67 38L72 40" fill="none"/><circle cx="61" cy="31" r="3" fill="#493729"/>', '<path d="M8 49Q22 30 52 34L65 18L84 38L69 53L49 48L27 62Z" fill="#c8ad79"/><path d="M5 28H32M3 38H20M12 72H44" fill="none"/>', '<circle cx="45" cy="45" r="32" fill="#e5d0a8"/><path d="M23 52A23 23 0 0 1 67 52M45 45L57 28" fill="none" stroke-width="5"/>', '<ellipse cx="40" cy="47" rx="28" ry="22" fill="#a7b58c"/><path d="M16 44L40 26L64 44L52 64H28Z" fill="#c3a779"/><circle cx="77" cy="48" r="11" fill="#b5c09a"/><circle cx="80" cy="45" r="2"/><path d="M25 65L18 76M54 65L62 76"/>']; return `<svg width="78" viewBox="0 0 90 90" aria-hidden="true"><g stroke="#795c39" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${p[i]}</g></svg>`; }

// ---------- one question ----------
function play() {
  stop(); page = 'play'; locked = false; pick = -1;
  players.forEach((p, i) => { p.old = p.total; p.round = 0; p.done = false; p.time = i ? 2 + Math.random() * 17 : 20; p.correct = i ? Math.random() > .22 : false; });
  const x = run[q], beats = []; let bi = 0;
  for (let s = 0; s < 20; s++) { const n = s < 10 ? 2 : s < 15 ? 3 : 4; for (let j = 0; j < n; j++) beats.push([s + j / n, j === 0]); }
  r.innerHTML = top('السؤال ' + ar(q + 1) + ' من ' + ar(run.length)) + `<div style="display:flex;gap:3px;margin:12px 0">${run.map((_, i) => `<i style="flex:1;height:6px;border-radius:4px;background:${i < q ? '#50694c' : i === q ? '#ac8a4e' : '#bfa987'}"></i>`).join('')}</div><div class="paper"><div class="row">${avatar(parts, colors, 43)}<b>${esc(name || 'أنت')}</b><small>${ar(players[0].total)} نقطة</small></div><div class="row" style="justify-content:space-around">${clock()}<div><small>النقاط المتاحة</small><div id="pts17" style="font-size:36px;font-weight:bold;color:#50694c">١٠٠٠</div></div></div><div style="height:7px;background:#d3be98;border-radius:5px;overflow:hidden"><div id="bar17" style="height:100%;background:#50694c;width:100%"></div></div></div><div class="paper" style="font-size:19px;font-weight:bold">${esc(x[0])}</div><div class="stack" id="ans17">${x.slice(1, 4).map((v, i) => b(esc(v), 'answer:' + i)).join('')}</div><div id="feedback17"></div>${chat()}`;
  start = performance.now();
  timer = setInterval(() => {
    const e = (performance.now() - start) / 1000, left = Math.max(0, 20 - e), c = left <= 5 ? '#b83c30' : left <= 10 ? '#b58a13' : '#50694c';
    while (bi < beats.length && beats[bi][0] <= e) { const z = beats[bi++]; if (e - z[0] < .15) tick(z[1]); }
    const $ = id => r.querySelector(id); if (!$('#sec17')) return;
    $('#sec17').textContent = ar(Math.ceil(left)); $('#pts17').textContent = ar(left * 50); $('#pts17').style.color = c;
    $('#ring17').setAttribute('stroke', c); $('#bar17').style.width = left * 5 + '%'; $('#bar17').style.background = c;
    const a = $('#arrow17'); a.style.display = left <= 5 && left > 0 ? '' : 'none'; a.classList.toggle('flash', left <= 5 && left > 0);
    players.slice(1).forEach(p => { if (e >= p.time && !p.done) { p.done = true; p.round = p.correct ? Math.ceil((20 - p.time) * 50) : 0; } });
    const count = $('#count17'); if (count) count.textContent = ar(players.filter(p => p.done).length) + ' / ' + ar(players.length);
    if (left <= 0) {
      sfx('alarm'); $('#sec17').textContent = 'انتهى'; $('#sec17').setAttribute('font-size', '34'); $('#unit17').textContent = '';
      if (!locked) { locked = true; players[0].done = true; markAnswers(-1); showSpeed(false, 20); }
      players.forEach(p => p.done = true); finishSoon();
    } else if (players.every(p => p.done)) finishSoon();
  }, 20);
}
function markAnswers(i) {   // green for the right answer, red for a wrong pick
  const right = run[q][4];
  r.querySelectorAll('#ans17 button').forEach((x, j) => { x.disabled = true; if (j === right) { x.style.background = '#d5e2c6'; x.style.borderColor = '#50694c'; } if (j === i && i !== right) { x.style.background = '#f2d2c8'; x.style.borderColor = '#b83c30'; } });
}
function showSpeed(ok, t) {
  const s = speed(t, ok);
  r.querySelector('#feedback17').innerHTML = `<div class="paper">${art(s[0])}<h2 style="margin:5px">${s[1]}</h2><small>${t.toFixed(1)} ثانية</small><p>+${ar(players[0].round)} نقطة</p>${ok ? '' : `<small>الإجابة الصحيحة: <b>${esc(run[q][run[q][4] + 1])}</b></small><br>`}${players.length > 1 ? `<small>بانتظار اللاعبين <b id="count17">${ar(players.filter(p => p.done).length)} / ${ar(players.length)}</b></small>` : ''}<div class="stack" style="margin-top:10px">${b('متابعة', 'continue', 'green')}</div></div>`;
}
function answer(i) {
  if (locked || page !== 'play') return;
  locked = true; pick = i; const p = players[0]; p.done = true; p.time = Math.min(20, (performance.now() - start) / 1000);
  p.correct = i === run[q][4]; p.round = p.correct ? Math.ceil((20 - p.time) * 50) : 0;
  markAnswers(i); showSpeed(p.correct, p.time); sfx(p.correct ? 'correct' : 'wrong');
  if (players.length === 1) finishSoon(true);
}
function finishSoon(waitForButton) {    // solo: the player presses «متابعة»; with others: move on 2.4 s after everyone is done
  clearInterval(timer); if (page !== 'play') return;
  page = 'waiting'; if (waitForButton) return;
  const id = epoch; setTimeout(() => { if (id === epoch && page === 'waiting') finish(); }, 2400);
}
function finish() {
  stop(); page = 'round'; players.forEach(p => { p.total = p.old + p.round; }); records.push({ x: run[q], pick });
  const champ = players.slice().sort((a, c) => c.round - a.round || a.time - c.time)[0];
  r.innerHTML = top('انتهت الجولة ' + ar(q + 1) + ' من ' + ar(run.length)) + `<div class="paper"><small>بطل الجولة</small>${champ.round ? `<div>${avatar(champ.a, champ.c, 80)}</div><h2 style="margin:5px">${who(champ)}</h2><b>+${ar(champ.round)} نقطة</b>` : '<h2>لا يوجد فائز</h2>'}</div><div class="paper"><h2>الترتيب العام</h2><div style="position:relative;height:${players.length * 65}px">${players.map((p, i) => `<div id="rank17${i}" class="rank"><b id="pos17${i}"></b>${avatar(p.a, p.c, 43)}<b style="flex:1;text-align:right">${who(p)}</b><div><b id="score17${i}">${ar(p.old)}</b><div id="gain17${i}" style="font-size:12px;color:#50694c">+٠</div></div></div>`).join('')}</div></div><small>الإجابة الصحيحة: ${esc(run[q][run[q][4] + 1])}</small>${chat()}<div class="stack">${b(q === run.length - 1 ? 'منصة التتويج' : 'الجولة التالية', 'next', 'green')}</div>`;
  const t0 = performance.now(); let last = -1;
  function frame(t) {
    if (page !== 'round') return;
    const f = Math.min(1, Math.max(0, (t - t0 - 650) / 3200));
    const scores = players.map((p, i) => ({ i, v: p.old + Math.round(p.round * f) })).sort((a, c) => c.v - a.v);
    scores.forEach((s, j) => { const p = players[s.i]; r.querySelector('#rank17' + s.i).style.transform = `translateY(${j * 65}px)`; r.querySelector('#pos17' + s.i).textContent = ar(j + 1); r.querySelector('#score17' + s.i).textContent = ar(s.v); r.querySelector('#gain17' + s.i).textContent = '+' + ar(s.v - p.old); });
    if (last !== -1 && last !== scores[0].i && snd.correct) tone(660, 850, .12, .12);
    last = scores[0].i; if (f < 1) raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
}
function result() {
  stop(); page = 'result'; sfx('victory');
  const sorted = players.slice().sort((a, c) => c.total - a.total);
  r.innerHTML = top('منصة الأبطال') + `<div class="paper"><h2>أبطال التحدّي</h2><div style="display:flex;align-items:flex-end;gap:5px;margin-top:25px">${[1, 0, 2].map(i => { const p = sorted[i]; return `<div style="width:33%;text-align:center;overflow-wrap:anywhere">${i === 0 && p && p.total ? '<svg width="40" viewBox="0 0 60 40" aria-hidden="true"><path d="M5 6L18 20L30 3L42 20L55 6L49 34H11Z" fill="#d8b45f" stroke="#8f6c34" stroke-width="3"/></svg>' : ''}${p ? avatar(p.a, p.c, i === 0 ? 95 : 72) + `<div><b>${who(p)}</b></div><small>${ar(p.total)} نقطة</small>` : '—'}<div style="height:${[105, 75, 52][i]}px;background:${['#d8b45f', '#c9c5b5', '#b98d62'][i]};border:2px solid #9f8050;border-radius:8px 8px 0 0;display:grid;place-items:center;font-size:32px;font-weight:bold">${ar(i + 1)}</div></div>`; }).join('')}</div></div><div class="paper">${sorted.map((p, i) => `<div class="row" style="padding:8px;border-bottom:1px solid #d3bf9b"><b>${ar(i + 1)}</b>${avatar(p.a, p.c, 38)}<b>${who(p)}</b><b>${ar(p.total)}</b></div>`).join('')}</div>${chat()}<div class="stack">${b('مراجعة أخطائي', 'review')}${b('العب مرة ثانية', 'start', 'green')}${b('الرئيسية', 'home')}</div>`;
}

// ---------- CSV import / export (UTF-8 with BOM so Excel shows Arabic correctly) ----------
function parseCSV(text) {
  const rows = []; let row = [], cell = '', inQ = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += ch; }
    else if (ch === '"') inQ = true;
    else if (ch === ',' || ch === ';' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(x => x.some(c => c.trim()));
}
const arDigits = s => String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
function importCSV(text) {
  let added = 0, skipped = 0;
  for (const row of parseCSV(text)) {
    const [qq, a1, a2, a3, k] = row.map(x => (x || '').trim()); const n = parseInt(arDigits(k), 10);
    if (!qq || !a1 || !a2 || !a3 || !(n >= 1 && n <= 3)) { skipped++; continue; }
    subjects[subject].qs.push([qq, a1, a2, a3, n - 1]); added++;
  }
  return { added, skipped };
}
function exportCSV() {
  const S = subjects[subject], cell = v => '"' + String(v).replace(/"/g, '""') + '"';
  const lines = [['السؤال', 'الخيار ١', 'الخيار ٢', 'الخيار ٣', 'رقم الإجابة الصحيحة'].map(cell).join(',')].concat(S.qs.map(x => [x[0], x[1], x[2], x[3], x[4] + 1].map(cell).join(',')));
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = (S.name || 'أسئلة') + '.csv'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

// ---------- talking to the server (apps-script.js); without one, the same rules run in this browser ----------
const localEnv = {
  now: () => Date.now(),
  password: () => '',          // the built-in admin (apps-script.js)
  adminUser: () => '',
  getBank: () => ({ subjects, v: 0 }),
  putBank: () => 0,
  getLobby: code => { try { const t = localStorage.getItem('jawebha:L:' + code); return t ? JSON.parse(t) : null; } catch (e) { return null; } },
  putLobby: L => localStorage.setItem('jawebha:L:' + L.code, JSON.stringify(L)),
  withLock: fn => fn()
};
let clockOffset = 0, bestRtt = Infinity, rttAt = 0;   // the server's clock = Date.now() + clockOffset
async function api(body) {
  let res;
  if (!API) res = JSON.parse(JSON.stringify(window.Jawebha.handle(JSON.parse(JSON.stringify(body)), localEnv)));
  else {
    const t0 = Date.now();
    let resp;
    try { resp = await fetch(API, { method: 'POST', body: JSON.stringify(body) }); res = await resp.json(); }   // text/plain: no CORS pre-flight
    catch (e) { throw new Error('تعذّر الاتصال بالخادم، تأكد من الإنترنت'); }
    const t1 = Date.now(), rtt = t1 - t0;
    if (res && res.now && (rtt <= bestRtt || t1 - rttAt > 60000)) { bestRtt = rtt; rttAt = t1; clockOffset = res.now - (t0 + t1) / 2; }
  }
  if (!res || !res.ok) { const err = new Error((res && res.error) || 'تعذّر الاتصال'); err.res = res; throw err; }
  return res;
}
const serverNow = () => Date.now() + clockOffset;
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
async function busy(el, fn, errId) {
  const e0 = errId && r.querySelector('#' + errId); if (e0) e0.textContent = '';
  if (el) el.disabled = true;
  try { await fn(); } catch (e) { const e1 = errId && r.querySelector('#' + errId); if (e1) e1.textContent = e.message; else alert(e.message); }
  finally { if (el && el.isConnected) el.disabled = false; }
}

// ---------- the shared questions: the server's copy; the admin's changes go to it ----------
async function loadBank() {
  try {
    const res = await api({ action: 'bank' });
    if (res.subjects.length) { subjects = res.subjects; if (subject >= subjects.length) subject = 0; limit = Math.min(limit || 10, subjects[subject].qs.length); }
    bankV = res.v; persist();
    if (['home', 'manage', 'lobby'].includes(page)) render();
    return res;
  } catch (e) { return null; }   // offline: keep the copy saved in this browser
}
let pushChain = Promise.resolve();
function setSync(m) { syncMsg = m; const el = r.querySelector('#sync17'); if (el) el.textContent = m; }
function pushBank() {
  if (!API || !isAdmin()) return pushChain;
  setSync('جارٍ الحفظ على الخادم…');
  pushChain = pushChain.then(async () => {
    try {
      const res = await api({ action: 'saveBank', username: adminUser, password: adminPw, subjects, base: bankV });
      bankV = res.v; persist(); setSync('✓ تم الحفظ على الخادم');
    } catch (e) {
      if (e.res && e.res.conflict) {
        subjects = e.res.subjects; bankV = e.res.v; subject = 0; persist();
        notice = 'عدّل مشرف آخر الأسئلة في الوقت نفسه، فحُمّلت النسخة الأحدث. أعد تعديلك.';
        if (page === 'manage') render();
      }
      setSync('لم يُحفظ على الخادم: ' + e.message);
    }
  });
  return pushChain;
}

// ---------- login ----------
async function guestLogin(el) {
  const inp = r.querySelector('#gname17'), n = inp.value.replace(/\s+/g, ' ').trim();
  if (!n) { r.querySelector('#gerr17').textContent = 'اكتب اسمك أولًا'; inp.focus(); return; }
  if (n !== name || !parts.some(Boolean)) { parts = parts.map(() => Math.floor(Math.random() * 8)); colors = colors.map(() => Math.floor(Math.random() * 6)); }   // a new guest gets a character of their own
  name = n; guest = true; persist();
  if (joinCode) await busy(el, () => joinRoom(joinCode), 'gerr17');
  else { page = 'home'; render(); }
}
async function adminLogin(el) {
  const user = r.querySelector('#auser17').value.trim(), pw = r.querySelector('#apw17').value;
  if (!user || !pw) { r.querySelector('#aerr17').textContent = 'اكتب اسم المستخدم وكلمة السر'; return; }
  await busy(el, async () => {
    await api({ action: 'login', username: user, password: pw });
    adminPw = pw; adminUser = user; store.set(localStorage, 'jawebha:admin', pw); store.set(localStorage, 'jawebha:adminuser', user);
    if (!name || name === 'المشرف') name = user;
    persist();
    if (API) { const bank = await loadBank(); if (bank && !bank.subjects.length) pushBank(); }   // first admin login: upload the built-in questions
    if (joinCode) await joinRoom(joinCode); else { page = 'home'; render(); }
  }, 'aerr17');
}
function logout() {
  if (room) leaveRoom(false, '', true);
  adminPw = ''; adminUser = ''; store.set(localStorage, 'jawebha:admin', ''); store.set(localStorage, 'jawebha:adminuser', ''); guest = false; persist();
  page = 'login'; render();
}

// ---------- live rooms ----------
let room = null;
try { room = JSON.parse(sessionStorage.getItem('jawebha:room')) || null; } catch (e) { room = null; }
function saveRoom(v) { room = v; store.set(sessionStorage, 'jawebha:room', v ? JSON.stringify(v) : ''); }
let st = null, livePoll = 0, liveTimer = 0, liveKey = '', mineNow = {}, liveRecs = {}, feedSeen = 0, netOk = true, beats = [], beatAt = 0, said = {};
const me = () => ({ a: [...parts], c: [...colors] });
const joinURL = code => siteURL().replace(/index\.html$/, '') + '?join=' + code;
const qrMemo = {};
function qrSvg(text) {
  if (!qrMemo[text]) { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); qrMemo[text] = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); }
  return qrMemo[text];
}

async function createRoom(el) {
  await busy(el, async () => {
    const S = subjects[subject];
    const res = await api({ action: 'create', name: name || 'المضيف', avatar: me(), subject: S.name, title: S.name, questions: run, play: !hostOnly });
    saveRoom({ code: res.code, playerId: res.playerId, secret: res.secret, hostKey: res.hostKey });
    enterRoom();
  }, 'error17');
}
async function joinRoom(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) throw new Error('اكتب رمز الغرفة');
  const old = room && room.code === code ? room : {};
  const res = await api({ action: 'join', code, name: name || 'لاعب', avatar: me(), playerId: old.playerId, secret: old.secret });
  saveRoom({ code: res.code, playerId: res.playerId, secret: res.secret, hostKey: old.hostKey });
  joinCode = '';
  enterRoom();
}
function enterRoom() {
  if (!room) return;
  stop(); page = 'live'; st = null; liveKey = ''; mineNow = {}; liveRecs = {}; said = {}; feedSeen = 0;
  if (location.search) history.replaceState(null, '', location.pathname);   // a reload resumes the room, not the QR link
  liveDraw(true);
  const my = ++livePoll;
  (async () => {
    while (my === livePoll) {
      await liveRefresh(my);
      await sleep(!API ? 400 : st && st.status === 'playing' ? 1000 : 2000);
    }
  })();
  clearInterval(liveTimer); liveTimer = setInterval(liveTick, 50);
}
async function liveRefresh(my) {
  if (!room) return;
  try {
    const res = await api({ action: 'state', code: room.code, playerId: room.playerId, secret: room.secret, hostKey: room.hostKey, since: feedSeen });
    if (my !== livePoll) return;
    const first = !st; st = res; netOk = true;
    if (first) feedSeen = res.seq; else showFeed(res.feed);
    liveDraw();
  } catch (e) {
    if (my !== livePoll) return;
    netOk = false;
    if (/لا توجد غرفة|لست في هذه الغرفة/.test(e.message)) leaveRoom(true, e.message);
  }
}
function leaveRoom(silent, msg, quiet) {
  livePoll++; clearInterval(liveTimer); stop();
  if (room && room.playerId && !silent) api({ action: 'leave', code: room.code, playerId: room.playerId, secret: room.secret }).catch(() => {});
  saveRoom(null); st = null;
  if (quiet) return;
  page = 'home'; homeMsg = msg || ''; render();
}
async function hostDo(action, el, extra) {
  await busy(el, async () => {
    st = await api(Object.assign({ action, code: room.code, hostKey: room.hostKey, playerId: room.playerId, secret: room.secret, since: feedSeen }, extra || {}));
    showFeed(st.feed);
    if (action === 'again') { mineNow = {}; liveRecs = {}; said = {}; }
    liveDraw(true);
  }, 'lerr17');
}
async function liveAnswer(i) {
  const v = lv();
  if (!v || v.ph.name !== 'question' || v.mine || !st.me) return;
  const qi = v.g.qIndex, t = Math.max(0, (v.t - v.g.qStart) / 1000);
  mineNow[qi] = { c: i, t: Math.round(t * 10) / 10 };
  liveDraw();
  try { await api({ action: 'answer', code: room.code, playerId: room.playerId, secret: room.secret, qIndex: qi, choice: i, t }); }
  catch (e) { delete mineNow[qi]; liveDraw(true); const x = r.querySelector('#lerr17'); if (x) x.textContent = e.message; }
  liveRefresh(livePoll);
}
function sendReact(what) {
  if (page !== 'live' || !room || !room.playerId) return;
  api(Object.assign({ action: 'react', code: room.code, playerId: room.playerId, secret: room.secret }, what)).catch(() => {});
}
const faceBubble = i => face(i, 48) + `<div style="font-size:12px;font-weight:bold;background:#f8eed8;border:1px solid #b49c77;border-radius:9px;padding:4px">${words[i]}</div>`;
const textBubble = t => `<div style="background:#f8eed8;border:2px solid #a88b60;border-radius:12px;padding:7px;max-width:95px;overflow-wrap:anywhere">${esc(t)}</div>`;
function showFeed(feed) {
  for (const f of feed || []) {
    if (f.n <= feedSeen) continue;
    feedSeen = f.n;
    if (room && f.id === room.playerId) continue;   // my own: already flew when I pressed it
    const from = r.querySelector('#chat17') || r, rr = r.getBoundingClientRect(), a = from.getBoundingClientRect();
    const d = document.createElement('div'); d.className = 'fly';
    d.style.left = Math.max(3, Math.random() * (rr.width - 100)) + 'px'; d.style.top = Math.max(40, a.top - rr.top - 20) + 'px';
    d.innerHTML = (f.f != null ? faceBubble(f.f) : textBubble(f.x)) + `<small style="display:block;font-weight:bold">${esc(f.name)}</small>`;
    r.appendChild(d); setTimeout(() => d.remove(), 4000);
  }
}

// What is on screen now: follows the clock between two answers from the server.
function lv() {
  if (!st) return null;
  const t = serverNow();
  const g = window.Jawebha.advance({ status: st.status, qIndex: st.qIndex, qStart: st.qStart, earlyAt: st.earlyAt, seconds: st.seconds, total: st.total }, t);
  const ph = window.Jawebha.phase(g, t), same = g.qIndex === st.qIndex;
  return {
    t, g, ph, same,
    question: same ? st.question : g.qIndex === st.qIndex + 1 ? st.next : null,
    right: same && st.right != null ? st.right : null,
    mine: (same && st.mine) || mineNow[g.qIndex] || null
  };
}
function screenKey(v) {
  if (!v) return 'load';
  const k = st.round + '|' + v.g.qIndex + '|';
  if (v.g.status === 'waiting') return 'w|' + st.round + '|' + st.isHost + '|' + st.players.map(p => p.id + p.name + p.av.a.join('') + p.av.c.join('')).join(',');
  if (v.g.status === 'finished') return 'e|' + st.round + '|' + st.status;
  if (v.ph.name === 'countdown') return 'c|' + k;
  if (v.ph.name === 'question') return 'q|' + k + !!v.question + '|' + (v.mine ? v.mine.c : '-');
  return v.ph.name[0] + '|' + k + (v.right != null);
}
function liveDraw(force) {
  if (page !== 'live') return;
  const v = lv(), key = screenKey(v);
  if (key === liveKey && !force) return;
  liveKey = key; cancelAnimationFrame(raf);
  if (!v) r.innerHTML = liveTop('غرفة مباشرة') + '<div class="paper">جارٍ الاتصال بالغرفة…</div>';
  else if (v.g.status === 'waiting') r.innerHTML = waitingHtml();
  else if (v.g.status === 'finished') r.innerHTML = st.status === 'finished' ? finalHtml() : liveTop('منصة الأبطال') + '<div class="paper">جارٍ حساب النتيجة…</div>';
  else if (v.ph.name === 'countdown') r.innerHTML = liveTop(st.title) + `<div class="paper"><small>${v.g.qIndex === 0 ? 'استعدّ! التحدّي يبدأ بعد' : 'السؤال التالي بعد'}</small><div id="cd17" style="font-size:96px;font-weight:bold;color:#50694c;line-height:1.3"></div><small>${qcount(st.total)} · ${ar(st.seconds)} ثانية لكل سؤال</small></div>`;
  else if (v.ph.name === 'question') questionScreen(v);
  else if (v.ph.name === 'feedback') feedbackScreen(v);
  else roundScreen(v);
  liveTick();
}
const liveTop = t => `<div class="row">${b('❯', 'liveleave', 'round', 'aria-label="الخروج من الغرفة"')}<b>${esc(t)}</b><span class="row" style="gap:6px"><i id="net17" title="الاتصال" style="width:9px;height:9px;border-radius:50%;background:${netOk ? '#50694c' : '#b4513f'}"></i>${b(snd.master ? '🔊' : '🔇', 'master', 'round', 'aria-label="الصوت"')}</span></div>`;
const progress = v => `<div style="display:flex;gap:3px;margin:12px 0">${Array.from({ length: st.total }, (_, i) => `<i style="flex:1;height:6px;border-radius:4px;background:${i < v.g.qIndex ? '#50694c' : i === v.g.qIndex ? '#ac8a4e' : '#bfa987'}"></i>`).join('')}</div>`;
const mePaper = v => st.me ? `<div class="row">${avatar(parts, colors, 43)}<b>${esc(st.me.name)}</b><small>${ar(st.me.score)} نقطة</small></div>` : `<div class="row"><b>شاشة العرض</b><small>${ar(st.players.length)} لاعب</small></div>`;
function answersHtml(v, mode) {    // mode: play | locked | marked
  return `<div class="stack" id="ans17">${v.question.slice(1, 4).map((c, i) => {
    let style = '';
    if (mode === 'locked' && v.mine && v.mine.c === i) style = 'background:#ecd9a8;border-color:#ac8a4e';
    if (mode === 'marked' && i === v.right) style = 'background:#d5e2c6;border-color:#50694c';
    if (mode === 'marked' && v.mine && v.mine.c === i && i !== v.right) style = 'background:#f2d2c8;border-color:#b83c30';
    return mode === 'play' ? b(esc(c), 'lans:' + i) : `<button disabled style="${style}">${esc(c)}</button>`;
  }).join('')}</div>`;
}
function waitingHtml() {
  const url = joinURL(st.code), people = st.players.filter(p => !p.left);
  return liveTop(st.title) + `<div class="paper"><small>امسح الرمز بكاميرا الهاتف للانضمام</small><div class="qr17">${qrSvg(url)}</div><div class="code17">${esc(st.code)}</div><small>أو افتح اللعبة ← «انضم إلى غرفة» واكتب الرمز</small><input readonly value="${esc(url)}" aria-label="رابط الغرفة" style="direction:ltr;font-size:13px;margin-top:8px"><div class="row" style="margin-top:8px">${b('مشاركة عبر واتساب', 'lwa', '', 'style="flex:1"')}${b('نسخ الرابط', 'lcopy', '', 'style="flex:1"')}</div><small id="copied17"></small>${API ? '' : '<div class="note">وضع هذا الجهاز: لم يُضبط الخادم بعد (config.js)، فالغرفة تعمل في هذا المتصفح فقط (جرّبها بعدة نوافذ).</div>'}</div>
  <div class="paper"><h2 style="margin:4px">اللاعبون (${ar(people.length)})</h2>${people.map(p => `<div class="row" style="padding:6px 0;border-bottom:1px solid #d3bf9b">${avatar(p.av.a, p.av.c, 43)}<b style="flex:1;text-align:right">${esc(p.name)}${p.id === st.hostId ? '<span class="bot">المضيف</span>' : ''}${st.me && p.id === st.me.id ? '<span class="bot">أنت</span>' : ''}</b></div>`).join('') || '<p><small>لم ينضم أحد بعد…</small></p>'}<p><small>${esc(st.subject)} · ${qcount(st.total)} · ${ar(st.seconds)} ثانية لكل سؤال${st.round > 1 ? ' · الجولة ' + ar(st.round) : ''}</small></p></div>
  <div class="stack">${st.isHost ? b('ابدأ التحدّي', 'lstart', 'green', people.length ? '' : 'disabled') : `<div class="paper"><b>أنت في الغرفة</b><br><small>بانتظار المضيف (${esc(st.hostName)}) ليبدأ…</small></div>`}<small id="lerr17" class="err"></small></div>${st.me ? chat() : ''}`;
}
function questionScreen(v) {
  if (!v.question) { r.innerHTML = liveTop('السؤال ' + ar(v.g.qIndex + 1) + ' من ' + ar(st.total)) + '<div class="paper">…</div>'; return; }
  const sec = st.seconds, played = st.me && v.mine;
  beats = []; for (let s0 = 0; s0 < sec; s0++) { const left = sec - s0, n = left > 10 ? 2 : left > 5 ? 3 : 4; for (let j = 0; j < n; j++) beats.push([s0 + j / n, j === 0]); }
  const e0 = (serverNow() - v.g.qStart) / 1000; beatAt = beats.findIndex(x => x[0] > e0); if (beatAt < 0) beatAt = beats.length;
  r.innerHTML = liveTop('السؤال ' + ar(v.g.qIndex + 1) + ' من ' + ar(st.total)) + progress(v) + `<div class="paper">${mePaper(v)}<div class="row" style="justify-content:space-around">${clock()}<div><small>${played ? 'أجبت بعد' : 'النقاط المتاحة'}</small><div id="pts17" style="font-size:36px;font-weight:bold;color:#50694c">${played ? ar(v.mine.t) + ' ث' : '١٠٠٠'}</div></div></div><div style="height:7px;background:#d3be98;border-radius:5px;overflow:hidden"><div id="bar17" style="height:100%;background:#50694c;width:100%"></div></div></div><div class="paper" style="font-size:19px;font-weight:bold">${esc(v.question[0])}</div>${answersHtml(v, st.me && !v.mine ? 'play' : 'locked')}<div class="paper">${played ? '<h2 style="margin:4px">تم تسجيل إجابتك</h2>' : ''}<small>أجاب <b id="count17"></b></small>${st.isHost ? `<div style="margin-top:8px">${b('أظهر الإجابة الآن', 'lskip', 'tiny')}</div>` : ''}<small id="lerr17" class="err"></small></div>${st.me ? chat() : ''}`;
}
function feedbackScreen(v) {
  const head = liveTop('السؤال ' + ar(v.g.qIndex + 1) + ' من ' + ar(st.total)) + progress(v);
  if (!v.question || v.right == null) { r.innerHTML = head + `<div class="paper"><h2>انتهى الوقت!</h2><small>جارٍ إظهار الإجابة…</small></div>`; return; }
  const q = v.question, mine = st.mine, fullTime = !st.earlyAt || st.earlyAt >= st.qStart + st.seconds * 1000;
  let paper;
  if (st.me) {
    const ok = !!(mine && mine.ok), t = mine ? mine.t : st.seconds, sp = speed(t, ok);
    paper = `<div class="paper">${art(sp[0])}<h2 style="margin:5px">${mine ? sp[1] : 'ما لحقت تجاوب!'}</h2>${mine ? `<small>${t.toFixed(1)} ثانية</small>` : ''}<p>+${ar(mine ? mine.pts : 0)} نقطة</p>${ok ? '' : `<small>الإجابة الصحيحة: <b>${esc(q[v.right + 1])}</b></small>`}</div>`;
    if (!said['fb' + liveKey]) { said['fb' + liveKey] = 1; if (fullTime) sfx('alarm'); setTimeout(() => sfx(ok ? 'correct' : 'wrong'), fullTime ? 650 : 0); }
  } else {
    const right = st.players.filter(p => p.r && p.r.ok).length;
    paper = `<div class="paper"><small>الإجابة الصحيحة</small><h2 style="margin:5px">${esc(q[v.right + 1])}</h2><small>أجاب صح ${ar(right)} من ${ar(st.players.length)}</small></div>`;
    if (!said['fb' + liveKey]) { said['fb' + liveKey] = 1; if (fullTime) sfx('alarm'); }
  }
  liveRecs[v.g.qIndex] = { x: q.concat([v.right]), pick: mine ? mine.c : -1 };
  r.innerHTML = head + `<div class="paper" style="font-size:19px;font-weight:bold">${esc(q[0])}</div>${answersHtml(v, 'marked')}${paper}${st.me ? chat() : ''}`;
}
function roundScreen(v) {
  const head = liveTop('انتهت الجولة ' + ar(v.g.qIndex + 1) + ' من ' + ar(st.total));
  if (v.right == null) { r.innerHTML = head + '<div class="paper">…</div>'; return; }
  const list = st.players.filter(p => !p.left || (p.r && p.r.pts)).map(p => ({ id: p.id, name: p.name, av: p.av, gain: p.r ? p.r.pts : 0, t: p.r ? p.r.t : 99, old: p.score - (p.r ? p.r.pts : 0) }));
  const champ = list.slice().sort((a, c) => c.gain - a.gain || a.t - c.t)[0];
  let shown = list.slice().sort((a, c) => c.old + c.gain - a.old - a.gain).slice(0, 10);
  const mine = st.me && list.find(p => p.id === st.me.id); if (mine && !shown.includes(mine)) shown.push(mine);
  const last = v.g.qIndex >= st.total - 1;
  r.innerHTML = head + `<div class="paper"><small>بطل الجولة</small>${champ && champ.gain ? `<div>${avatar(champ.av.a, champ.av.c, 80)}</div><h2 style="margin:5px">${esc(champ.name)}</h2><b>+${ar(champ.gain)} نقطة</b>` : '<h2>لا يوجد فائز</h2>'}</div><div class="paper"><h2>الترتيب العام</h2><div style="position:relative;height:${shown.length * 65}px">${shown.map((p, i) => `<div id="rank17${i}" class="rank" style="${st.me && p.id === st.me.id ? 'background:#e9e3c9' : ''}"><b id="pos17${i}"></b>${avatar(p.av.a, p.av.c, 43)}<b style="flex:1;text-align:right">${esc(p.name)}</b><div><b id="score17${i}">${ar(p.old)}</b><div id="gain17${i}" style="font-size:12px;color:#50694c">+٠</div></div></div>`).join('')}</div></div><small>الإجابة الصحيحة: ${esc(v.question[v.right + 1])}</small><p><small>${last ? 'منصة الأبطال' : 'السؤال التالي'} بعد <b id="next17"></b> ث</small></p>${st.me ? chat() : ''}`;
  const t0 = performance.now(); let lead = -1;
  const order = list.slice().sort((a, c) => c.old - a.old);   // ranks among everyone, before and while the points count up
  function frame(t) {
    if (page !== 'live' || !r.querySelector('#rank170')) return;
    const f = Math.min(1, Math.max(0, (t - t0 - 650) / 3200));
    const all = order.map(p => ({ p, v: p.old + Math.round(p.gain * f) })).sort((a, c) => c.v - a.v);
    const pos = shown.map(p => all.findIndex(x => x.p === p));
    const slots = pos.map((x, i) => ({ i, x })).sort((a, c) => a.x - c.x);
    slots.forEach((s, j) => { const p = shown[s.i], el = r.querySelector('#rank17' + s.i); if (!el) return; el.style.transform = `translateY(${j * 65}px)`; r.querySelector('#pos17' + s.i).textContent = ar(s.x + 1); r.querySelector('#score17' + s.i).textContent = ar(all[s.x].v); r.querySelector('#gain17' + s.i).textContent = '+' + ar(all[s.x].v - p.old); });
    if (lead !== -1 && lead !== all[0].p.id && snd.correct) tone(660, 850, .12, .12);
    lead = all[0].p.id; if (f < 1) raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
}
function finalHtml() {
  const sorted = st.players;
  if (!said['win' + st.round]) { said['win' + st.round] = 1; sfx('victory'); }
  const mine = st.me && sorted.find(p => p.id === st.me.id);
  return liveTop('منصة الأبطال') + `<div class="paper"><h2>أبطال التحدّي</h2><div style="display:flex;align-items:flex-end;gap:5px;margin-top:25px">${[1, 0, 2].map(i => { const p = sorted[i]; return `<div style="width:33%;text-align:center;overflow-wrap:anywhere">${i === 0 && p && p.score ? '<svg width="40" viewBox="0 0 60 40" aria-hidden="true"><path d="M5 6L18 20L30 3L42 20L55 6L49 34H11Z" fill="#d8b45f" stroke="#8f6c34" stroke-width="3"/></svg>' : ''}${p ? avatar(p.av.a, p.av.c, i === 0 ? 95 : 72) + `<div><b>${esc(p.name)}</b></div><small>${ar(p.score)} نقطة</small>` : '—'}<div style="height:${[105, 75, 52][i]}px;background:${['#d8b45f', '#c9c5b5', '#b98d62'][i]};border:2px solid #9f8050;border-radius:8px 8px 0 0;display:grid;place-items:center;font-size:32px;font-weight:bold">${ar(i + 1)}</div></div>`; }).join('')}</div></div>${mine ? `<div class="paper"><h2 style="margin:4px">${mine.rank === 1 ? 'مبروك! أنت البطل 🏆' : 'ترتيبك ' + ar(mine.rank) + ' من ' + ar(sorted.length)}</h2><small>${ar(mine.score)} نقطة</small></div>` : ''}<div class="paper">${sorted.map(p => `<div class="row" style="padding:8px;border-bottom:1px solid #d3bf9b;${st.me && p.id === st.me.id ? 'background:#e9e3c9' : ''}"><b>${ar(p.rank)}</b>${avatar(p.av.a, p.av.c, 38)}<b>${esc(p.name)}</b><b>${ar(p.score)}</b></div>`).join('')}</div>${st.me ? chat() : ''}<div class="stack">${st.me ? b('مراجعة أخطائي', 'lreview') : ''}${st.isHost ? b('جولة جديدة بنفس اللاعبين', 'lagain', 'green') : '<small>إذا بدأ المضيف جولة جديدة ستنتقل إليها تلقائيًا.</small>'}<small id="lerr17" class="err"></small>${b('الرئيسية', 'lhome')}</div>`;
}
function liveTick() {
  if (page !== 'live' || !st) return;
  const v = lv();
  if (screenKey(v) !== liveKey) { liveDraw(); return; }
  const $ = s => r.querySelector(s);
  const net = $('#net17'); if (net) net.style.background = netOk ? '#50694c' : '#b4513f';
  if (v.ph.name === 'countdown' && $('#cd17')) $('#cd17').textContent = ar(Math.max(1, Math.ceil((v.ph.ends - v.t) / 1000)));
  if (v.ph.name === 'question' && $('#sec17')) {
    const e = (v.t - v.g.qStart) / 1000, left = Math.max(0, (v.ph.ends - v.t) / 1000), sec = st.seconds;
    const c = left <= 5 ? '#b83c30' : left <= 10 ? '#b58a13' : '#50694c';
    while (beatAt < beats.length && beats[beatAt][0] <= e) { const z = beats[beatAt++]; if (e - z[0] < .15) tick(z[1]); }
    $('#sec17').textContent = ar(Math.ceil(left));
    if (!v.mine) { $('#pts17').textContent = ar(left * 1000 / sec); $('#pts17').style.color = c; }
    $('#ring17').setAttribute('stroke', c); $('#bar17').style.width = (left / sec * 100) + '%'; $('#bar17').style.background = c;
    const a = $('#arrow17'); a.style.display = left <= 5 && left > 0 ? '' : 'none'; a.classList.toggle('flash', left <= 5 && left > 0);
    const n = $('#count17'); if (n) n.textContent = ar(v.same ? st.answered || 0 : 0) + ' من ' + ar(st.active || st.players.length);
  }
  if ((v.ph.name === 'feedback' || v.ph.name === 'round') && $('#next17')) $('#next17').textContent = ar(Math.max(0, Math.ceil(((v.ph.next || v.ph.ends) - v.t) / 1000)));
}
function review() {
  stop(); page = 'review';
  const wrongs = records.filter(z => z.pick !== z.x[4]);
  r.innerHTML = top('مراجعة أخطائي') + `<div class="paper">${wrongs.map(z => `<p>${esc(z.x[0])}<br>${z.pick >= 0 ? `<small>إجابتك: ${esc(z.x[z.pick + 1])}</small><br>` : '<small>انتهى الوقت</small><br>'}<b>${esc(z.x[z.x[4] + 1])}</b></p>`).join('<hr>') || 'كل إجاباتك صحيحة!'}</div>${b('الرئيسية', 'home', 'green')}`;
}
function onLiveClick(a, v, el) {   // true = handled here
  if (a === 'guest') { guestLogin(el); return true; }
  if (a === 'adminlogin') { adminLogin(el); return true; }
  if (a === 'logout') { logout(); return true; }
  if (a === 'joinroom') { busy(el, () => joinRoom(r.querySelector('#code17').value), 'error17'); return true; }
  if (page !== 'live') return false;
  if (a === 'lans') { liveAnswer(+v); return true; }
  if (a === 'lstart' || a === 'lskip') { hostDo(a.slice(1), el); return true; }
  if (a === 'lagain') {
    const S = subjects.find(x => x.name === st.subject) || subjects[subject];
    hostDo('again', el, { questions: shuffle(S ? S.qs : []).slice(0, st.total) }); return true;
  }
  if (a === 'lwa') { window.open('https://wa.me/?text=' + encodeURIComponent(`تعال تحدّاني في «جاوبها إذا بتقدر!» — رمز الغرفة ${st.code}\n${joinURL(st.code)}`), '_blank'); return true; }
  if (a === 'lcopy') { const url = joinURL(st.code), done = ok => { const c = r.querySelector('#copied17'); if (c) c.textContent = ok ? 'تم نسخ الرابط' : 'انسخ الرابط من الخانة أعلاه'; }; (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => done(true), () => done(false)); return true; }
  if (a === 'lreview') { records = Object.keys(liveRecs).sort((x, y) => x - y).map(k => liveRecs[k]); leaveRoom(false, '', true); review(); return true; }
  if (a === 'lhome') { leaveRoom(); return true; }
  if (a === 'liveleave') {
    if (st && st.status !== 'finished' && !confirm(st.isHost && !st.me ? 'إغلاق شاشة الغرفة؟' : 'الخروج من الغرفة؟')) return true;
    leaveRoom(); return true;
  }
  return false;
}

// ---------- events ----------
r.addEventListener('input', e => {
  if (e.target.id === 'name17') { name = e.target.value; persist(); }
  if (e.target.id === 'slider17') { snd.volume = +e.target.value / 100; if (bus) bus.gain.value = snd.master ? snd.volume : 0; r.querySelector('#vol17').textContent = Math.round(snd.volume * 100) + '%'; persist(); }
});
r.addEventListener('change', e => {
  if (['sub17', 'lobbysub17'].includes(e.target.id)) { subject = +e.target.value; limit = Math.min(10, subjects[subject].qs.length); notice = ''; render(); }
  if (e.target.id === 'csv17' && e.target.files[0]) {
    const f = e.target.files[0]; f.text().then(t => { const res = importCSV(t); persist(); pushBank(); notice = `تم استيراد ${qcount(res.added)}` + (res.skipped ? `، وتُرك ${lines(res.skipped)} (بيانات ناقصة)` : ''); render(); }).catch(() => { notice = 'تعذّرت قراءة الملف'; render(); });
  }
});
r.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  unlock(); const [a, v, z] = el.dataset.a.split(':');
  if (el.disabled) return;
  if (a === 'master') { snd.master = !snd.master; unlock(); if (snd.master) sfx('clicks'); persist(); render(); return; }
  if (a === 'snd') { snd[v] = !snd[v]; if (snd[v]) SOUNDS[v].play(); persist(); render(); return; }
  if (a !== 'answer' && a !== 'lans') sfx('clicks');
  if (onLiveClick(a, v, el)) return;
  if (a === 'test') { SOUNDS[v].play(); const n = r.querySelector('#audio17'); if (n) n.textContent = !snd.master ? 'فعّل الصوت العام أولًا' : ac ? `تم تشغيل: ${SOUNDS[v].label}` : 'الصوت غير مدعوم في هذا المتصفح'; return; }
  if (a === 'react') { fly(el, faceBubble(+v)); sendReact({ face: +v }); return; }
  if (a === 'comment') { const inp = r.querySelector('#msg17'); if (inp.value.trim()) { fly(el, textBubble(inp.value.trim())); sendReact({ text: inp.value.trim() }); inp.value = ''; } return; }
  if (a === 'answer') { answer(+v); return; }
  if (a === 'continue') { if (players.every(p => p.done)) finish(); return; }
  if (a === 'share') { window.open('https://wa.me/?text=' + encodeURIComponent('تحدّاني في «جاوبها إذا بتقدر!» ' + siteURL()), '_blank'); return; }
  if (a === 'copylink') { const done = ok => { const c = r.querySelector('#copied17'); if (c) c.textContent = ok ? 'تم نسخ الرابط' : 'انسخ الرابط من الخانة أعلاه'; }; (navigator.clipboard ? navigator.clipboard.writeText(siteURL()) : Promise.reject()).then(() => done(true), () => done(false)); return; }
  if (a === 'importcsv') { r.querySelector('#csv17').click(); return; }
  if (a === 'exportcsv') { if (subjects[subject].qs.length) exportCSV(); else { notice = 'لا توجد أسئلة للتصدير'; render(); } return; }
  if (a === 'start') {
    run = shuffle(subjects[subject].qs).slice(0, limit || 10);
    if (!run.length) { if (isAdmin()) { page = 'manage'; notice = 'أضف سؤالًا للمادة أولًا'; } else { page = 'home'; homeMsg = 'لا توجد أسئلة في هذه المادة بعد'; } render(); return; }
    if (mode === 'live') { createRoom(el); return; }
    q = 0; records = []; players = [{ name: name || 'أنت', a: [...parts], c: [...colors], total: 0 }];
    if (mode === 'bot') ['ليث', 'عمر', 'يزن'].forEach((n, i) => players.push({ name: n, bot: true, a: [i, 2 + i, 1, i, 2, 0, i, i + 1], c: [i + 1, i, i + 1, i], total: 0 }));
    play(); return;
  }
  if (a === 'next') { q++; if (q < run.length) play(); else result(); return; }
  if (a === 'review') { review(); return; }
  if (a === 'keep') { keep = !keep; saved = keep ? { parts: [...parts], colors: [...colors], name } : null; }
  else if (a === 'subject') { subject = +v; limit = Math.min(10, subjects[subject].qs.length); notice = ''; if (!limit) { if (isAdmin()) { page = 'manage'; notice = 'أضف سؤالًا للمادة أولًا'; } else homeMsg = 'لا توجد أسئلة في هذه المادة بعد'; } else if (keep && saved) { parts = [...saved.parts]; colors = [...saved.colors]; name = saved.name; page = 'lobby'; } else page = 'avatar'; }
  else if (a === 'tab') tab = +v; else if (a === 'part') parts[tab] = +v; else if (a === 'color') colors[+v] = +z;
  else if (a === 'random') { parts = parts.map(() => Math.floor(Math.random() * 8)); colors = colors.map(() => Math.floor(Math.random() * 6)); }
  else if (a === 'limit') limit = +v; else if (a === 'mode') mode = v; else if (a === 'hostonly') hostOnly = !hostOnly;
  else if (a === 'savesub') { const n = r.querySelector('#subname17').value.trim(); if (!n || subjects.some(s => s.name === n)) { r.querySelector('#error17').textContent = n ? 'المادة موجودة مسبقًا' : 'اكتب اسم المادة أولًا'; return; } subjects.push({ name: n, qs: [] }); subject = subjects.length - 1; notice = 'تمت إضافة المادة'; bankDirty = true; page = 'manage'; }
  else if (a === 'renamesub') page = 'rename';
  else if (a === 'saverename') { const n = r.querySelector('#subname17').value.trim(); if (!n || subjects.some((s, i) => s.name === n && i !== subject)) { r.querySelector('#error17').textContent = n ? 'يوجد مادة بهذا الاسم' : 'اكتب اسم المادة'; return; } subjects[subject].name = n; notice = 'تم حفظ الاسم'; bankDirty = true; page = 'manage'; }
  else if (a === 'delsub') { if (!confirm(`حذف مادة «${subjects[subject].name}» وكل أسئلتها؟`)) return; subjects.splice(subject, 1); subject = 0; notice = 'تم حذف المادة'; bankDirty = true; page = subjects.length ? 'manage' : 'newsub'; }
  else if (a === 'addq') { edit = -1; page = 'editor'; } else if (a === 'editq') { edit = +v; page = 'editor'; }
  else if (a === 'delq') { if (!confirm('حذف هذا السؤال؟')) return; subjects[subject].qs.splice(+v, 1); notice = 'تم حذف السؤال'; bankDirty = true; }
  else if (a === 'saveq') { const x = [0, 1, 2, 3].map(i => r.querySelector('#e17' + i).value.trim()); if (x.some(w => !w)) { r.querySelector('#error17').textContent = 'اكتب السؤال والخيارات الثلاثة'; return; } x.push(+r.querySelector('#correct17').value); if (edit < 0) subjects[subject].qs.push(x); else subjects[subject].qs[edit] = x; limit = Math.min(10, subjects[subject].qs.length); notice = 'تم حفظ السؤال'; bankDirty = true; page = 'manage'; }
  else if (a === 'resetq') { if (!confirm('إرجاع المواد والأسئلة الأصلية؟ ستُحذف الأسئلة التي أضفتها.')) return; subjects = JSON.parse(JSON.stringify(window.JAWEBHA_SUBJECTS)); subject = 0; notice = 'تم إرجاع الأسئلة الأصلية'; bankDirty = true; page = 'manage'; }
  else { page = a; if (a === 'lobby' && keep) saved = { parts: [...parts], colors: [...colors], name }; }
  persist(); render();
  if (bankDirty) { bankDirty = false; pushBank(); }
});
r.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const go = { gname17: 'guest', auser17: 'adminlogin', apw17: 'adminlogin', code17: 'joinroom', msg17: 'comment' }[e.target.id];
  if (go) { const btn = r.querySelector(`[data-a="${go}"]`); if (btn) btn.click(); }
});
r.addEventListener('input', e => { if (e.target.id === 'code17') e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
window.addEventListener('storage', e => { if (!API && e.key && e.key.startsWith('jawebha:L:') && room) liveRefresh(livePoll); });

// ---------- start ----------
if (API) loadBank();
if (joinCode && room && room.code === joinCode) enterRoom();              // scanned the same room again
else if (joinCode && loggedIn()) {                                          // scanned a QR: straight into the room
  r.innerHTML = '<div class="paper">جارٍ الدخول إلى الغرفة…</div>';
  joinRoom(joinCode).catch(e => { joinCode = ''; page = 'home'; homeMsg = e.message; render(); });
} else if (joinCode) { page = 'login'; render(); }                         // scanned a QR: the name first
else if (room) enterRoom();                                                 // page reloaded during a game
else { page = loggedIn() ? 'home' : 'login'; render(); }
})();
