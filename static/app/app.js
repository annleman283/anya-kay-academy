/* KEY MASTER web app. Vanilla JS, hash router. */
(function () {
'use strict';
const $app = document.getElementById('app');
const TK = 'km_token';
const APP = '/app/';
let ME = null, THEORY = null, STAGE = null, installEvt = null;

/* ---------- helpers ---------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ROMAN = ['', 'I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII','XIII','XIV','XV'];
const MONTHS = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const fdate = iso => { if (!iso) return ''; const d = new Date(iso.length <= 10 ? iso + 'T12:00:00' : iso.replace(' ', 'T') + 'Z'); return d.getDate() + ' ' + MONTHS[d.getMonth()]; };
const plural = (n, a, b, c) => { n = Math.abs(n) % 100; const n1 = n % 10; return n > 10 && n < 20 ? c : n1 > 1 && n1 < 5 ? b : n1 === 1 ? a : c; };
const ICON = {
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  les: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M10 9.5v5l4.5-2.5z"/>',
  work: '<rect x="3.5" y="6" width="17" height="13" rx="2"/><circle cx="12" cy="12.5" r="3.5"/><path d="M8.5 6l1.5-2h4l1.5 2"/>',
  q: '<path d="M4 5h16v11H9l-5 4z"/>',
  adm: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-4 3-6 7-6s7 2 7 6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  check: '<path d="M3 8.5l3.2 3L13 5"/>',
  lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/>',
  play: '<path d="M4 2.5v11l9-5.5z"/>',
  clock: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 20h4"/>',
  down: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  share: '<path d="M12 3v12M7.5 7.5L12 3l4.5 4.5M5 12v8h14v-8"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
};
const svg = (k, vb) => `<svg viewBox="${vb || (['check','lock','play','clock'].includes(k) ? '0 0 16 16' : '0 0 24 24')}">${ICON[k]}</svg>`;

async function api(path, opt = {}) {
  const h = Object.assign({}, opt.headers || {});
  const t = localStorage.getItem(TK); if (t) h['X-KM-Token'] = t;
  let body = opt.body;
  if (body && !(body instanceof Blob) && typeof body !== 'string') { body = JSON.stringify(body); h['Content-Type'] = 'application/json'; }
  let r; try { r = await fetch(path, { method: opt.method || (body ? 'POST' : 'GET'), headers: h, body }); } catch (e) { throw new Error(navigator.onLine === false ? 'Нет интернета. Проверьте связь и попробуйте ещё раз' : 'Нет связи с сервером. Попробуйте ещё раз'); }
  let d = {}; try { d = await r.json(); } catch (e) {}
  if (r.status === 401 && path.startsWith('/api/km/') && path !== '/api/km/login') { localStorage.removeItem(TK); ME = null; go('#/login'); throw new Error('auth'); }
  if (!r.ok || d.error) throw new Error(d.error || 'Ошибка соединения');
  return d;
}
function toast(msg, ms) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms || 2600); }
function go(h) { if (location.hash === h) route(); else location.hash = h; }
function sheet(html, onMount) {
  const v = document.createElement('div'); v.className = 'veil';
  v.innerHTML = `<div class="sheet">${html}</div>`;
  v.addEventListener('click', e => { if (e.target === v || e.target.closest('[data-close]')) v.remove(); });
  document.body.appendChild(v); if (onMount) onMount(v.querySelector('.sheet'), () => v.remove());
  return v;
}
function lightbox(src) { const l = document.createElement('div'); l.className = 'lightbox'; l.innerHTML = `<img src="${esc(src)}">`; l.onclick = () => l.remove(); document.body.appendChild(l); }
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function compressImage(file, max = 1600) {
  if (!file.type.startsWith('image/')) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(res => c.toBlob(b => res(b || file), 'image/jpeg', .86));
  } catch (e) { return file; }
}
async function upload(blob, name, admin) {
  return api(admin ? '/api/km/admin/upload' : '/api/km/upload', { method: 'POST', body: blob, headers: { 'X-File-Name': encodeURIComponent(name), 'Content-Type': blob.type || 'application/octet-stream' } });
}

/* ---------- chrome ---------- */
function navItems() {
  const items = [['#/', 'home', 'Мой путь'], ['#/lessons', 'les', 'Уроки'], ['#/tasks', 'doc', 'Домашки'], ['#/ask', 'q', 'Вопрос']];
  if (ME && ME.is_admin) items.push(['#/admin', 'adm', 'Кабинет']);
  return items;
}
function badgeFor(href) {
  if (!ME) return 0;
  if (href === '#/tasks') return ME.unseen_reviews || 0;
  if (href === '#/admin') return ME.admin_queue || 0;
  return 0;
}
function shell(active, inner, opts = {}) {
  const nav = navItems();
  const side = `<aside class="side"><a href="#/" class="mk"><img src="/app/img/key.png" alt="">KEY<span>MASTER</span></a>
   <nav style="margin-top:46px">${nav.map(([h, i, t]) => `<a class="ni ${active === h ? 'on' : ''}" href="${h}">${svg(i)}${t === 'Вопрос' ? 'Вопрос Ане' : t}${badgeFor(h) ? `<span class="badge">${badgeFor(h)}</span>` : ''}</a>`).join('')}</nav>
   <div style="margin-top:auto">${ME ? sideProgress() : ''}</div></aside>`;
  const tab = opts.noTab ? '' : `<nav class="tab">${nav.map(([h, i, t]) => `<a class="${active === h ? 'on' : ''}" href="${h}">${svg(i)}${t}${badgeFor(h) ? `<span class="badge">${badgeFor(h)}</span>` : ''}</a>`).join('')}</nav>`;
  $app.innerHTML = `<div class="shell">${side}<main class="main ${opts.narrow ? 'narrow' : ''}">${inner}</main>${tab}</div>`;
  guardVideo();
  window.scrollTo(0, 0);
}
function sideProgress() {
  const d = ME.day, R = ME.reqs;
  const line = d && d >= 1 ? `Домашки: сдано ${R.done} из ${R.total}` : ME.account.start_date ? `Стажировка с ${fdate(ME.account.start_date)}` : 'Теория';
  const pct = d && d >= 1 ? (R.total ? Math.round(R.done / R.total * 100) : 0) : (ME.theory.total ? Math.round(ME.theory.done / ME.theory.total * 100) : 0);
  return `<div class="lbl">Ваш путь</div><div class="keys" data-keys style="gap:8px;cursor:pointer" title="Три ключа">${ME.keys.map(k => `<div class="k ${k.state}" style="height:50px" title="${esc(k.name)}"><img src="/app/img/key.png" style="height:12px" alt=""></div>`).join('')}</div>
   <div class="small" style="margin-top:12px;color:var(--text)">${line}</div><div class="bar" style="margin-top:10px"><i style="width:${pct}%"></i></div>
   <a href="#/me" style="display:flex;align-items:center;gap:12px;margin-top:26px"><div class="ava">${esc((ME.account.name || 'K')[0])}</div><div style="font:500 14px Manrope">${esc(ME.account.name)}<div class="small">Профиль и настройки</div></div></a>`;
}
const topbar = (back) => `<div class="topbar">${back ? `<a class="back" href="${back}" aria-label="Назад">${svg('back')}</a>` : `<div class="mk hide-d"><img src="/app/img/key.png" alt="">KEY<span>MASTER</span></div>`}<a href="#/me" class="ava hide-d">${esc(((ME && ME.account.name) || 'K')[0])}</a></div>`;
const keysHtml = () => `<div class="keys">${ME.keys.map(k => `<div class="k ${k.state}"><img src="/app/img/key.png" alt=""><span>${esc(k.name)}</span></div>`).join('')}</div>`;
const stRow = st => st === 'done' ? `<div class="st done">${svg('check')}</div>` : st === 'locked' ? `<div class="st lock">${svg('lock')}</div>` : `<div class="st play">${svg('play')}</div>`;

/* ---------- auth ---------- */
async function loadMe() { ME = await api('/api/km/me'); return ME; }
function viewLogin(msg) {
  $app.innerHTML = `<div class="login"><div class="ghost" style="font-size:280px;left:-14px;top:90px">KEY</div>
   <div class="top"><img src="/app/img/key.png" alt=""><div class="wm">KEY</div><div class="wm2">MASTER</div></div>
   <div class="pic"><img class="anya" src="/app/img/anya-hat.webp" alt=""></div>
   <form class="bottom" id="lf" autocomplete="on">
    <div class="tag-line">The key is you</div>
    <div class="p" style="text-align:center;margin:2px 0 20px">Академия востребованных lash-мастеров</div>
    <input class="field" name="email" type="email" inputmode="email" autocomplete="email" placeholder="Ваша почта" required>
    <input class="field" name="code" type="password" autocomplete="current-password" placeholder="Код входа от Ани" required>
    <div class="err" id="le">${esc(msg || '')}</div>
    <button class="btn" type="submit">Войти</button>
    <div class="small" style="text-align:center;margin-top:14px">Нет кода? Напишите Ане, она пришлёт ссылку для входа</div>
   </form></div>`;
  document.getElementById('lf').onsubmit = async e => {
    e.preventDefault(); const f = e.target, b = f.querySelector('button'); b.disabled = true;
    try { const r = await api('/api/km/login', { body: { email: f.email.value, code: f.code.value } }); localStorage.setItem(TK, r.token); await loadMe(); go('#/'); }
    catch (er) { document.getElementById('le').textContent = er.message; b.disabled = false; }
  };
}

/* ---------- home ---------- */
function greeting() { const h = new Date().getHours(); return h < 5 ? 'Доброй ночи,' : h < 12 ? 'Доброе утро,' : h < 18 ? 'Добрый день,' : 'Добрый вечер,'; }
async function viewHome() {
  await loadMe();
  if (!STAGE) STAGE = ME.stage;
  const first = (ME.account.name || '').split(' ')[0];
  let body = '';
  if (STAGE === 'internship') body = homeInternship();
  else if (STAGE === 'practice') body = homePractice();
  else body = await homeTheory();
  shell('#/', `${topbar()}
   <div class="ghost hide-m" style="font-size:190px;left:430px;top:60px">${STAGE === 'theory' ? 'Теория' : STAGE === 'practice' ? 'Практика' : 'Стажировка'}</div>
   <div class="hide-m hero-port"><img src="/app/img/anya-hat.webp" alt=""></div>
   <div class="hero"><div class="hello"><div class="scrp">${greeting()}</div><div class="caps">${esc(first)}</div>
    <div class="p hide-m" style="margin-top:14px">${homeLine()}</div></div>
   ${STAGE !== ME.stage ? `<button class="pill ghostp" data-st="${ME.stage}" style="margin-top:16px">← ${ME.stage === 'internship' ? 'К стажировке' : ME.stage === 'practice' ? 'К практике' : 'К теории'}</button>` : ''}
   </div>
   <div style="position:relative;z-index:1">${body}${pushBanner()}${installBanner()}</div>`);
  $app.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { STAGE = b.dataset.st; viewHome(); });
  bindHome();
  const full = ME.keys.filter(k => k.state === 'full').length;
  const lastFull = ME.keys.map(k => k.state).lastIndexOf('full');
  if (!ME.is_admin && full > (ME.keys_seen || 0) && lastFull >= 0 && !document.querySelector('.kc')) keyCeremony(lastFull);
}
function homeLine() {
  if (ME.day && ME.day >= 1) return ME.reqs.complete ? 'Все домашки приняты. Вы KEY MASTER.' : `Домашние задания: сдано ${ME.reqs.done} из ${ME.reqs.total}.`;
  if (ME.account.start_date) return `Стажировка начнётся ${fdate(ME.account.start_date)}.<br>Пока проходите теорию и готовьтесь к практике.`;
  return 'Начнём с теории: короткие уроки и тесты.<br>Проходите в своём темпе.';
}
/* ---------- notifications: push on this phone + e-mail (Аня 2026-12-11) ---------- */
const pushCan = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushOn = () => pushCan() && Notification.permission === 'granted' && localStorage.getItem('km_push') === '1';
const u8 = b64 => { const p = '='.repeat((4 - b64.length % 4) % 4), r = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
async function enablePush(quiet) {
  if (!pushCan()) { if (!quiet) toast(isIOS() && !isStandalone() ? 'На iPhone сначала добавьте приложение на экран «Домой» и откройте его оттуда' : 'Этот браузер не умеет показывать уведомления', 4500); return false; }
  try {
    const k = await api('/api/km/push/key'); if (!k.key) { if (!quiet) toast('Уведомления пока не подключены на сервере', 4500); return false; }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm !== 'granted') { if (!quiet) toast('Уведомления запрещены. Их можно разрешить в настройках телефона', 4500); return false; }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await Promise.race([reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(k.key) }), new Promise((_, no) => setTimeout(() => no(new Error('нет ответа, попробуйте ещё раз')), 20000))]);
    await api('/api/km/push/subscribe', { body: sub.toJSON() });
    localStorage.setItem('km_push', '1'); if (!quiet) toast('Уведомления включены');
    return true;
  } catch (e) { if (!quiet) toast('Не получилось включить: ' + e.message, 4500); return false; }
}
async function disablePush() {
  try { const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(); if (sub) { await api('/api/km/push/unsubscribe', { body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); } } catch (e) {}
  localStorage.removeItem('km_push');
}
function pushBanner() {
  if (pushOn() || localStorage.getItem('km_push_hide') || (pushCan() && Notification.permission === 'denied')) return '';
  if (!pushCan()) return '';   // iPhone in Safari: the «Домой» banner explains the way
  return `<div class="card notice" style="margin-top:12px"><div class="ic">${svg('bell')}</div>
   <div class="grow"><div style="font:600 14px Manrope">${ME && ME.is_admin ? 'Узнавайте о новых работах сразу' : 'Узнавайте об ответе Ани сразу'}</div><div class="small">Включите уведомления на этом телефоне</div>
   <div style="display:flex;gap:14px;margin-top:8px"><button class="link" data-push-on>Включить</button><button class="link" data-push-hide style="opacity:.6">Не сейчас</button></div></div></div>`;
}
document.addEventListener('click', async e => {
  const on = e.target.closest('[data-push-on]'), hide = e.target.closest('[data-push-hide]');
  if (on) { e.preventDefault(); if (await enablePush()) route(); }
  if (hide) { e.preventDefault(); localStorage.setItem('km_push_hide', '1'); const c = hide.closest('.notice'); if (c) c.remove(); }
});
// a phone that already allowed notifications re-links itself after a new login
window.addEventListener('load', () => setTimeout(() => { if (localStorage.getItem(TK) && pushCan() && Notification.permission === 'granted') enablePush(true); }, 2500));

function installBanner() {
  if (isStandalone() || localStorage.getItem('km_inst_hide')) return '';
  return `<button class="card notice hide-d" id="inst" style="width:100%;text-align:left;margin-top:12px"><div class="ic">${svg('share')}</div>
   <div class="grow"><div style="font:600 14px Manrope">Добавьте на экран «Домой»</div><div class="small">${isIOS() ? 'Так приложение откроется с иконкой и сможет присылать уведомления' : 'Приложение откроется с иконкой, как обычное'}</div></div></button>`;
}
function homeInternship() {
  const t = ME.today, L = t.lesson;
  const Lb = L ? ME.blocks.find(b => b.id === L.block_id) : null;
  const today = `<div class="acc today">${L ? `<img class="ph" src="${esc(cov(Lb || {}))}" alt="">` : ''}
     <div class="grow"><div class="lbl">Сегодня${L && L.duration_min ? ' · урок · ' + L.duration_min + ' мин' : ''}</div>
      <div class="caps" style="font-size:21px;margin-top:6px">${L ? esc(L.title) : 'Практика'}</div>
      <button class="tk" data-daily="bundles"><span class="ck ${t.bundles ? 'ok' : ''}"></span>10 минут пучков</button>
      ${L ? `<a class="tk" href="#/lesson/${L.id}"><span class="ck"></span>Посмотреть урок</a>` : ''}
      ${L ? `<a class="pill" style="margin-top:12px" href="#/lesson/${L.id}">Смотреть урок</a>` : ''}</div></div>`;
  const week = `<a class="btn" href="#/report" style="margin:12px 0">Сдать работу</a>`;
  const rv = ME.last_review;
  const dr = ME.drills[0];
  const review = rv ? `<div class="card" style="padding:18px 20px"><a href="#/work/${rv.id}" style="display:block"><div class="lbl">Аня проверила вашу работу ${!rv.seen_at ? '<span class="badge" style="margin-left:6px">новое</span>' : ''}</div>
     ${rv.review_voice ? `<div style="display:flex;align-items:center;gap:12px;margin-top:14px"><div class="pbtn"></div>${waveHtml()}</div>` : ''}
     <div style="font:500 15px Manrope;margin-top:14px">${rv.kind === 'task' ? 'Домашка' : rv.kind === 'wear' ? 'Носка' : rv.kind === 'client' ? 'Клиентка' : 'Работа'}${rv.effect || rv.volume ? ' · ' + esc(rv.effect || rv.volume) : ''}${rv.verdict ? ` <span class="chip ${rv.verdict === 'redo' ? 'dark' : ''}">${rv.verdict === 'redo' ? 'доделать' : 'принято'}</span>` : ''}</div>
     <div class="small" style="margin-top:4px">${esc(reviewSummary(rv))}</div></a>
     ${dr ? `<a class="drow" href="#/lesson/${dr.id}"><img src="img/c-trenazhery.jpg" alt=""><div class="grow"><div class="lbl">Тренажёр для вас</div><div style="font:500 15px Manrope;margin-top:3px">${esc(dr.title)}</div></div>${stRow('open')}</a>` : ''}</div>` : '';
  const drill = !rv && dr ? `<a class="drill" href="#/lesson/${ME.drills[0].id}" style="margin-top:12px"><img src="/app/img/c-trenazhery.jpg" alt=""><div class="in"><div class="lbl">Для вас открыт тренажёр</div>
      <div class="caps">${esc(ME.drills[0].title)}</div><div class="p" style="margin-top:4px">Аня отметила это в вашей работе</div><span class="pill" style="margin-top:auto;align-self:flex-start">Начать</span></div></a>` : '';
  return `${progHtml()}
   <div class="sec desk2"><div>${today}${week}</div><div>${review}${drill}</div></div>`;
}
const reviewSummary = rv => {
  const ag = (rv.review_tags || []).filter(t => t.verdict !== 'added').map(t => t.tag), ad = (rv.review_tags || []).filter(t => t.verdict === 'added').map(t => t.tag);
  const parts = []; if (ag.length) parts.push(ag.join(' и ') + ': согласна'); if (ad.length) parts.push((parts.length ? 'Добавила ' : 'Аня добавила ') + ad.join(', ').toLowerCase());
  return parts.join('. ') || (rv.review_text || '').slice(0, 90) || 'Аня посмотрела вашу работу';
};
function waveHtml(n = 30, played = 0) { const h = [8,14,22,12,26,18,10,24,16,28,12,20,9,18,24,14,8,22,16,11,19,26,13,9,15,21,10,17,23,12]; return `<div class="wave">${h.slice(0, n).map((v, i) => `<i style="height:${v}px;opacity:${i < played ? 1 : .35}"></i>`).join('')}</div>`; }
function coversHtml() {
  return `<div class="covers">${ME.blocks.map(b => `<a class="cv" href="#/block/${b.id}"><img src="${esc(cov(b))}" alt="" loading="lazy">
    ${!b.open ? `<div class="lock">${svg('lock')}</div>` : ''}<div class="n"><div class="caps">${esc(b.title)}${b.subtitle && b.title.length < 9 && b.subtitle.length < 12 ? '<br>' + esc(b.subtitle) : ''}</div>
    <div class="lbl">${b.kind === 'drills' ? 'по вашим ошибкам' : b.done && b.done === b.lessons.length ? 'пройдено' : b.done ? b.done + ' из ' + b.lessons.length : b.lessons.length + ' ' + plural(b.lessons.length, 'урок', 'урока', 'уроков')}</div></div></a>`).join('')}</div>`;
}
function homePractice() {
  const ev = ME.schedule || [];
  return `<div class="sec"><span class="lbl">Мой график</span>${ev.length ? ev.map(e => `<div class="card row" style="cursor:default"><div class="num" style="width:auto;font-size:26px;min-width:44px">${new Date(e.event_date + 'T12:00').getDate()}</div>
     <div class="tt">${esc(e.title)}<small>${fdate(e.event_date)}${e.event_time ? ' · ' + esc(e.event_time) : ''}${e.notes ? ' · ' + esc(e.notes) : ''}</small></div></div>`).join('') : '<div class="card" style="padding:18px"><div class="p">Аня добавит сюда даты практики.</div></div>'}</div>
   <div class="sec"><div class="acc" style="padding:20px"><div class="lbl">Где проходит практика</div>
    <div class="caps" style="font-size:22px;margin-top:8px">al. Prymasa Tysiąclecia 46</div>
    <div class="p" style="margin-top:6px">Варшава · кабинет 205B, 2 этаж</div>
    <a class="pill" style="margin-top:14px" target="_blank" rel="noopener" href="https://maps.google.com/?q=al.+Prymasa+Tysi%C4%85clecia+46,+Warszawa">Открыть карту</a></div></div>
   <div class="sec card" style="padding:18px"><div class="lbl">Курс</div><div class="p" style="margin-top:8px">${esc(courseLabel())}${ME.day >= 1 ? ' · пройдено' : ''}</div></div>
   ${ME.account.start_date ? `<div class="sec card" style="padding:18px"><div class="lbl">Стажировка</div><div class="p" style="margin-top:8px">${ME.day >= 1 ? 'Стажировка идёт. Домашки: сдано ' + ME.reqs.done + ' из ' + ME.reqs.total + '.' : 'Начнётся ' + fdate(ME.account.start_date) + '. В этот день откроются первые уроки и домашки.'}</div></div>` : ''}`;
}
async function homeTheory() {
  THEORY = await api('/api/bootstrap');
  const ls = THEORY.lessons || [], pr = THEORY.progress || {};
  const cur = ls.find(l => l.state === 'current');
  return `<div class="path"><div><div class="lbl">Теория</div><div class="small" style="margin-top:6px">${pr.completed || 0} из ${pr.total || 0} уроков</div></div>
     <div class="daynum"><b>${pr.percent || 0}</b><span> %</span></div></div>
   <div class="bar" style="margin-top:12px"><i style="width:${pr.percent || 0}%"></i></div>
   ${cur ? `<div class="sec"><a class="acc today" href="#/theory/${cur.id}" style="padding:18px 20px;display:block"><div class="lbl">Следующий урок</div>
     <div class="caps" style="font-size:24px;margin-top:8px">${esc(theoryTitle(cur))}</div><div class="p" style="margin-top:6px">Видео, материалы и тест</div><span class="pill" style="margin-top:14px">Продолжить</span></a></div>` : ''}
   <div class="sec"><span class="lbl">Уроки теории</span>${ls.map(l => `<a class="row ${l.state === 'current' ? 'cur' : ''} ${l.state === 'locked' ? 'dim' : ''}" href="${l.state === 'locked' ? 'javascript:void 0' : '#/theory/' + l.id}" ${l.state === 'locked' ? 'data-locked' : ''}>
     <div class="num">${l.display_num ? ROMAN[l.display_num] || l.display_num : '0'}</div><div class="tt">${esc(theoryTitle(l))}<small>${l.state === 'done' ? 'Пройден' : l.state === 'current' ? 'Сейчас' : 'Откроется после теста'}</small></div>${stRow(l.state === 'current' ? 'open' : l.state)}</a>`).join('')}
    <a class="row" href="#/final"><div class="num">✦</div><div class="tt">Итоговый тест<small>${pr.final_passed ? 'Сдан' : '24 вопроса · проходной балл 70%'}</small></div>${stRow(pr.final_passed ? 'done' : 'open')}</a></div>
   ${ME.stage === 'theory' && (ME.schedule || []).length ? `<div class="sec"><button class="row" data-st="practice" style="width:100%;text-align:left"><div class="num">✦</div><div class="tt">Практика<small>Даты и адрес</small></div>${stRow('open')}</button></div>` : ''}`;
}
const theoryTitle = l => String(l.title || '').replace(/^Урок\s*\d+\.\s*/, '');
function bindHome() {
  $app.querySelectorAll('[data-daily]').forEach(b => b.onclick = async () => {
    const on = !b.querySelector('.ck').classList.contains('ok'); b.querySelector('.ck').classList.toggle('ok', on);
    try { await api('/api/km/daily', { body: { item: b.dataset.daily, done: on } }); if (on) toast('Отлично, пучки на сегодня есть'); } catch (e) { toast(e.message); }
  });
  $app.querySelectorAll('[data-locked]').forEach(a => a.onclick = e => { e.preventDefault(); toast('Сначала пройдите тест предыдущего урока'); });
  const gb = document.getElementById('goalb');
  if (gb) gb.onclick = () => sheet(`<div class="lbl">Стажировка</div><div class="caps" style="font-size:30px;margin-top:10px">Ваша цель</div>
     <div class="p" style="margin:12px 0 14px">Чего вы хотите добиться за стажировку? В конце сравним, что получилось.</div>
     <textarea class="field" id="goal" placeholder="Например: ускориться на 30 минут и сделать первые 10 моделей"></textarea><button class="btn" id="goals">Сохранить</button>`, (el, close) => {
     el.querySelector('#goals').onclick = async () => { const v = el.querySelector('#goal').value.trim(); if (!v) return toast('Напишите свою цель'); await api('/api/km/goal', { body: { goal: v } }); close(); toast('Цель сохранена'); viewHome(); };
   });

  const ib = document.getElementById('inst'); if (ib) ib.onclick = showInstall;
}
const KC_TXT = [['Ключ «Теория»', 'Теория пройдена.<br>Впереди практика с Аней'], ['Ключ «Практика»', '__COURSE__ позади.<br>Впереди стажировка'],
  ['Ключ «Стажировка»', 'Все домашки сданы.<br>Теперь вы KEY MASTER']];
const KC_STOP = 3.6; // the moment the key is fully assembled
function keyCeremony(i) {
  const [title, line0] = KC_TXT[i] || KC_TXT[0];
  const line = line0.replace('__COURSE__', (courseLabel().split(' · ')[1] || 'Практика').replace(/^./, c => c.toUpperCase()));
  const el = document.createElement('div'); el.className = 'kc';
  el.innerHTML = `<video playsinline preload="auto" src="img/key-ceremony.mp4"></video>
   <div class="kc-start"><img src="img/key.png" alt=""><div class="lbl">Аня приготовила для вас</div><div class="caps">Новый ключ</div><button class="pill" id="kcgo">Открыть</button></div>
   <div class="kc-end"><div class="lbl">Этап пройден</div><div class="caps">${title}</div><div class="p">${line}</div>
    <div class="mk4">${ME.keys.map((k, j) => `<i class="${j <= i ? 'full' : k.state}${j === i ? ' now' : ''}"><img src="img/key.png" alt=""></i>`).join('')}</div>
    <button class="pill" id="kcok">Дальше</button></div>`;
  document.body.appendChild(el);
  const v = el.querySelector('video'), end = () => el.classList.add('end');
  let stopped = false;
  const freeze = () => { if (stopped) return; stopped = true; v.pause(); setTimeout(end, 250); };
  const watch = () => { if (stopped) return; if (v.currentTime >= KC_STOP) freeze(); else if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(watch); else requestAnimationFrame(watch); };
  v.addEventListener('play', watch); v.addEventListener('timeupdate', () => { if (v.currentTime >= KC_STOP) freeze(); });
  v.addEventListener('ended', freeze); v.addEventListener('error', end);
  el.querySelector('#kcgo').onclick = () => { el.classList.add('play'); const p = v.play(); if (p && p.catch) p.catch(end); };
  el.querySelector('#kcok').onclick = async () => {
    el.classList.add('out'); setTimeout(() => el.remove(), 500);
    ME.keys_seen = ME.keys.filter(k => k.state === 'full').length;
    try { await api('/api/km/keyseen', { body: { n: ME.keys_seen } }); } catch (e) {}
  };
}
function progHtml() {
  const n = ME.keys.filter(k => k.state === 'full').length, R = ME.reqs;
  return `<button class="card prog hide-d" data-keys><div class="top"><div><div class="lbl">${R.complete ? 'Сертификат' : 'Домашние задания'}</div><div class="daynum" style="margin-top:8px"><b>${R.done}</b><span> из ${R.total} сдано</span></div></div>
    <div class="mk4">${ME.keys.map(k => `<i class="${k.state}"><img src="img/key.png" alt=""></i>`).join('')}</div></div>
    <div class="bar" style="margin-top:14px"><i style="width:${R.total ? Math.round(R.done / R.total * 100) : 0}%"></i></div>
    <div class="small" style="margin-top:10px">${R.complete ? 'Все домашки приняты' : R.days_left != null && R.days_left < 0 ? 'Срок закончился ' + fdate(R.end_date) + '. Присылайте, Аня посмотрит, когда будет время.' : 'Для сертификата сдайте все' + (R.end_date ? ' до ' + fdate(R.end_date) : '') + (R.days_left != null && R.days_left <= 14 ? ' · осталось ' + R.days_left + ' ' + plural(R.days_left, 'день', 'дня', 'дней') : '')}</div></button>`;
}
const courseLabel = () => ME.reqs ? ME.reqs.course_label : '';
document.addEventListener('click', e => { if (ME && e.target.closest('[data-keys]')) showKeys(); });
function showKeys() {
  const txt = ['Теория: уроки и тесты до курса', 'Практика с Аней: ' + courseLabel().replace(' практики', ''), 'Стажировка: все домашки приняты, сертификат KEY MASTER'];
  sheet(`<div class="lbl">Ваш путь</div><div class="caps" style="font-size:30px;margin-top:10px">Три ключа</div>
   <div style="margin-top:18px">${ME.keys.map((k, i) => `<div class="card hint" style="margin-bottom:8px"><div class="kk ${k.state}"><img src="img/key.png" alt=""></div><div class="p">${txt[i]}<div class="small">${k.state === 'full' ? 'Получен' : k.state === 'half' ? 'В процессе' : 'Впереди'}</div></div></div>`).join('')}</div>
   <button class="btn ghostb" data-close style="margin-top:10px">Понятно</button>`);
}
function showInstall() {
  const ios = isIOS();
  sheet(`<div class="lbl">Иконка на телефоне</div><div class="caps" style="font-size:30px;margin-top:10px">На экран «Домой»</div>
   <div style="margin-top:18px">${(ios ? [
     'Откройте эту страницу в Safari.', 'Нажмите «Поделиться» внизу экрана: квадрат со стрелкой вверх.', 'Пролистайте и выберите «На экран “Домой”».', 'Нажмите «Добавить». Иконка с ключом появится на экране.']
    : ['Откройте эту страницу в Chrome.', 'Нажмите меню ⋮ в правом верхнем углу.', 'Выберите «Добавить на главный экран» или «Установить приложение».', 'Подтвердите. Иконка с ключом появится на экране.']
    ).map((s, i) => `<div class="card hint" style="margin-bottom:8px"><div class="n">${i + 1}</div><div class="p">${s}</div></div>`).join('')}</div>
   ${installEvt ? '<button class="btn" id="doinst" style="margin-top:10px">Установить сейчас</button>' : ''}
   <button class="btn ghostb" data-close style="margin-top:10px" id="insthide">Понятно</button>`, (el, close) => {
    const d = el.querySelector('#doinst'); if (d) d.onclick = async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; close(); };
    el.querySelector('#insthide').onclick = () => { localStorage.setItem('km_inst_hide', '1'); close(); route(); };
  });
}

/* ---------- lessons ---------- */
async function viewLessons() {
  await loadMe();
  shell('#/lessons', `${topbar()}<div class="hello"><div class="scrp">Все уроки</div><div class="caps">Стажировка</div></div>
   ${!ME.day || ME.day < 1 ? `<div class="card" style="padding:16px 18px;margin-top:18px"><div class="p">${ME.account.start_date ? 'Уроки начнут открываться ' + fdate(ME.account.start_date) + '.' : 'Уроки откроются, когда начнётся ваша стажировка.'} Тренажёры доступны уже сейчас.</div></div>` : ''}
   ${lessonGroups()}
   <div class="sec"><a class="row xrow" href="#/"><img class="xph" src="/app/img/c-teoriya.jpg" alt="" loading="lazy"><div class="tt">Теория до курса<small>Уроки и тесты предподготовки</small></div><span class="chev">›</span></a></div>`);
  $app.querySelector('.row[href="#/"]').onclick = () => { STAGE = 'theory'; };
}
function lessonGroups() {
  // Аня 2026-12-11: «Блоки» numbered in program order; Бонусы and Тренажёры are extras, shown apart at the bottom
  const extra = ME.blocks.filter(b => b.kind === 'bonus').concat(ME.blocks.filter(b => b.kind === 'drills'));
  const main = ME.blocks.filter(b => !extra.includes(b));
  const card = (b, n) => {
    const lock = !b.open;
    return `<a class="cv" href="#/block/${b.id}"><img src="${esc(cov(b))}" alt="" loading="lazy">${lock ? `<div class="lock">${svg('lock')}</div>` : ''}
     <div class="n"><div class="lbl" style="opacity:.8">Блок ${n}</div><div class="caps">${esc(b.title)}</div><div class="lbl">${lock ? 'Откроется после домашек' : b.done === b.lessons.length ? 'Пройдено' : b.done + ' из ' + b.lessons.length}</div></div></a>`;
  };
  const ex = b => `<a class="row xrow" href="#/block/${b.id}"><img class="xph" src="${esc(cov(b))}" alt="" loading="lazy">
     <div class="tt">${esc(b.title)}<small>${esc(b.subtitle || (b.kind === 'drills' ? 'Практикуйтесь, когда нужно' : 'Шаблоны и памятки'))}</small></div><span class="chev">›</span></a>`;
  return `${main.length ? `<div class="sec"><span class="lbl">Блоки</span><div class="blocks-grid" style="margin-top:12px">${main.map((b, i) => card(b, i + 1)).join('')}</div></div>` : ''}
   ${extra.length ? `<div class="sec"><span class="lbl">Дополнительно</span><div class="small" style="margin:6px 0 12px">Не уроки, а помощь в работе: открывайте, когда нужно.</div>${extra.map(ex).join('')}</div>` : ''}`;
}
async function viewBlock(id) {
  await loadMe();
  const b = ME.blocks.find(x => x.id === +id); if (!b) return go('#/lessons');
  let files = '';
  if (b.kind === 'bonus') {
    const ls = await Promise.all(b.lessons.map(l => api('/api/km/lesson/' + l.id).catch(() => null)));
    const ext = u => ((u || '').split('?')[0].split('.').pop() || 'file').slice(0, 4).toUpperCase();
    files = ls.filter(Boolean).map(L => `<div class="sec">${ls.length > 1 ? `<span class="lbl">${esc(L.title)}</span>` : ''}${matsHtml(L.materials, m => m.locked ? `<div class="card doc dim"><div class="ic" data-ext="${esc(ext(m.url || ''))}"></div><div class="grow"><div style="font:500 14.5px Manrope">${esc(m.caption)}</div><div class="small" style="font-size:11.5px">${esc(m.lock_note)}</div></div><div class="st lock">${svg('lock')}</div></div>` : docCard(m.href, m.caption, m.note, ext(m.href), false))}</div>`).join('');
  }
  shell('#/lessons', `${topbar('#/lessons')}
   <div class="bcov"><img src="${esc(cov(b))}" alt=""><div class="t"><div class="lbl">${b.kind === 'bonus' ? 'Бонусы' : 'Блок ' + String(b.order_num).padStart(2, '0')}</div><div class="caps">${esc(b.title)}</div>${b.subtitle && b.kind !== 'drills' ? `<div class="small">${esc(b.subtitle)}</div>` : ''}</div></div>
   ${b.description ? `<div class="p" style="margin-top:14px">${esc(b.description)}</div>` : ''}
   ${b.kind === 'bonus' ? files : `<div style="display:flex;justify-content:space-between;align-items:center;margin:18px 4px 12px"><div class="small">${b.lessons.length} ${plural(b.lessons.length, 'урок', 'урока', 'уроков')}${b.minutes ? ' · ' + b.minutes + ' минут' : ''}</div>
    ${b.kind !== 'drills' ? `<div class="lbl">${b.done} / ${b.lessons.length}</div>` : ''}</div>
   ${b.lessons.map((l, i) => lessonRow(l, i)).join('')}`}`, { narrow: true });
  $app.querySelectorAll('[data-locked]').forEach(a => a.onclick = e => { e.preventDefault(); toast('Урок откроется ' + a.dataset.locked); });
}
function lessonRow(l, i, href) {
  const cur = l.state === 'open' && !l.drill_tag;
  const sub = l.state === 'locked' ? 'Откроется ' + (l.lock_reason || 'позже')
    : l.drill_tag ? (l.for_you ? 'Аня открыла для вас' : 'Тренажёр') : [l.state === 'done' ? (l.task ? 'домашка сдана' : 'пройден') : l.task ? 'есть домашка' : '', l.duration_min ? l.duration_min + ' мин' : ''].filter(Boolean).join(' · ');
  return `<a class="row ${cur ? 'cur' : ''} ${l.state === 'locked' ? 'dim' : ''}" href="${l.state === 'locked' ? 'javascript:void 0' : href || '#/lesson/' + l.id}" ${l.state === 'locked' ? `data-locked="${esc(l.lock_reason || 'позже')}"` : ''}>
   <div class="num">${ROMAN[i + 1] || i + 1}</div><div class="tt">${esc(l.title)}<small>${esc(sub)}</small></div>${l.for_you ? '<span class="chip dark">для вас</span>' : stRow(l.state)}</a>`;
}
function konHtml(t) {
  // конспект: "## заголовок", "• пункт", "> вывод", остальное абзацы
  return String(t || '').split(/\n{2,}/).map(p => {
    p = p.trim(); if (!p) return '';
    if (p.startsWith('## ')) return `<h3>${esc(p.slice(3))}</h3>`;
    if (p.startsWith('> ')) return `<div class="kon-q">${esc(p.slice(2))}</div>`;
    if (/^[•\-] /m.test(p)) return `<ul>${p.split('\n').map(x => x.replace(/^[•\-]\s*/, '')).map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    return `<p>${esc(p)}</p>`;
  }).join('');
}
async function viewLesson(id, q) {
  await loadMe();
  let L; try { L = await api('/api/km/lesson/' + id); } catch (e) { toast(e.message); return go('#/lessons'); }
  const vid = L.youtube_id ? ytFrame(L.youtube_id)
    : L.video_src ? `<video id="vv" src="${esc(L.video_src)}" controls playsinline preload="metadata" controlslist="nodownload" disablepictureinpicture></video>`
    : `<div class="soon"><img src="/app/img/key.png" style="height:22px" alt=""><div class="caps">Видео скоро появится</div><div class="small" style="color:var(--ivl)">${L.task ? 'Домашку уже можно делать' : 'А пока можно прочитать конспект ниже'}</div></div>`;
  const ext = u => ((u || '').split('?')[0].split('.').pop() || 'file').slice(0, 4).toUpperCase();
  const st = { files: [] };
  const hwId = 'hwa';
  const draw = () => {
    const keepT = (document.getElementById('hwt') || {}).value;
    shell('#/lessons', `${topbar('#/block/' + L.block_id)}
     <div class="small hide-m" style="margin-bottom:18px">Стажировка › ${esc(L.block.title)} › <b style="color:var(--bd);font-weight:500">Урок ${ROMAN[L.order_num] || L.order_num}</b></div>
     <div class="lesson-grid"><div>
      <div class="video" style="margin-top:12px">${vid}</div>
      <div class="lbl" style="margin-top:20px">${esc(L.block.title)} · урок ${ROMAN[L.order_num] || L.order_num}</div><div class="caps" style="font-size:32px;margin-top:10px">${esc(L.title)}</div>
      ${L.task ? hwCard(L, st, hwId) : ''}
      ${/цена на старте/i.test(L.title) ? `<div class="sec">${CALC_CARD()}</div>` : ''}
      ${L.materials.length ? `<div class="sec"><span class="lbl">Материалы к уроку</span>${matsHtml(L.materials, m => docCard(m.href, m.caption, m.note, ext(m.href), true))}</div>` : ''}
      ${L.konspekt ? `<details class="sec kond"><summary class="card"><div class="grow"><div style="font:500 15px Manrope">Конспект урока</div><div class="small">Главное из урока, если захотите повторить</div></div><span class="chev">›</span></summary><div class="kon">${konHtml(L.konspekt)}</div></details>` : ''}
      ${nextLessonBtn(L)}</div>
      <div class="hide-m"><span class="lbl" style="display:block;margin-bottom:12px">${esc(L.block.title)}</span>
       ${L.siblings.map((s2, i) => lessonRow(s2, i).replace('class="row ', s2.id === L.id ? 'class="row cur ' : 'class="row ')).join('')}</div></div>`);
    const t = document.getElementById('hwt'); if (t && keepT != null) t.value = keepT;
    $app.querySelectorAll('[data-locked]').forEach(a => a.onclick = e => { e.preventDefault(); toast('Урок откроется ' + a.dataset.locked); });
    bindAttach(st, hwId, draw);
    const sb = document.getElementById('hws');
    if (sb) sb.onclick = async () => {
      const txt = (document.getElementById('hwt').value || '').trim();
      if (!filesReady(st)) return toast('Подождите, файлы ещё загружаются');
      if (!txt && !st.files.length) return toast('Напишите ответ или прикрепите файл');
      sb.disabled = true;
      try {
        const r = await api('/api/km/submit', { body: { kind: 'task', lesson_id: L.id, self_note: txt, photos: st.files.map(f => f.fid).filter(Boolean) } });
        toast(r.status === 'auto' ? 'Домашка засчитана. Следующий урок открыт' : 'Домашка отправлена. Следующий урок открыт', 3500);
        clearDraft('hwt'); L = await api('/api/km/lesson/' + id); await loadMe(); st.files = []; draw();
      } catch (er) { toast(er.message); sb.disabled = false; }
    };
    if (q && q.get && q.get('hw')) { const h = document.getElementById('hw'); if (h) h.scrollIntoView({ block: 'start' }); q = null; }
  };
  draw();
  if (!L.task && !L.watched) api('/api/km/progress', { body: { lesson_id: L.id, watched: true } }).then(loadMe).catch(() => {});  // lesson without homework: opening it is enough
  const v = document.getElementById('vv');
  if (v) {
    v.addEventListener('loadedmetadata', () => { if (L.position_sec && L.position_sec < v.duration - 5) v.currentTime = L.position_sec; }, { once: true });
    let last = 0;
    v.addEventListener('timeupdate', () => {
      const t = Math.floor(v.currentTime); if (Math.abs(t - last) < 10) return; last = t;
      api('/api/km/progress', { body: { lesson_id: L.id, position_sec: t, watched: v.duration && t / v.duration > .9 } }).catch(() => {});
    });
  }
}
function hwCard(L, st, hwId) {
  const s = L.my_submissions || [], last = s[0];
  const open = !last || last.verdict === 'redo';
  return `<div class="acc task hw" id="hw" style="margin-top:18px"><div class="lbl">Домашка${L.task_required ? '' : ' · по желанию'}</div>
   <div class="p" style="margin:10px 0 14px;color:#FFF6EE;font-size:16px">${esc(L.task)}</div>
   ${last && last.verdict === 'redo' ? `<a class="small" href="#/work/${last.id}" style="display:block;margin-bottom:12px;color:#EADBCF;text-decoration:underline">Аня вернула на доработку: открыть комментарий</a>` : ''}
   ${open ? `<textarea class="field" id="hwt" placeholder="Ваш ответ"></textarea>${attachHtml(st, hwId)}<button class="btn iv" id="hws" style="margin-top:14px">Сдать домашку</button>`
    : `<a class="hw-done" href="#/work/${last.id}"><span class="ck ok"></span><div><b>${last.verdict === 'accepted' ? (last.status === 'auto' ? 'Домашка засчитана' : 'Домашка принята') : 'Домашка сдана, Аня проверит'}</b><small>${esc((last.self_note || '').slice(0, 90))}</small></div></a>`}</div>`;
}
function nextLessonBtn(L) {
  const all = ME.blocks.filter(b => b.kind !== 'drills').flatMap(b => b.lessons);
  const i = all.findIndex(x => x.id === L.id);
  const nx = i >= 0 ? all.slice(i + 1).find(x => x.state !== 'locked') : null;
  if (!nx && L.task && !(L.my_submissions || []).length) return `<div class="small" style="margin-top:22px;text-align:center">Следующий урок откроется, когда сдадите домашку</div>`;
  return nx ? `<a class="btn ghostb" href="#/lesson/${nx.id}" style="margin-top:22px;letter-spacing:.06em;white-space:normal;line-height:1.35;height:auto;padding:14px 18px">Далее: ${esc(nx.title)}&nbsp;→</a>`
    : `<a class="btn ghostb" href="#/lessons" style="margin-top:22px">Все уроки</a>`;
}
function taskCard(L) {
  const s = L.my_submissions || [];
  return `<div class="acc task" style="margin-top:16px"><div class="lbl">Домашка${L.task_required ? '' : ' · по желанию'}</div>
   <div class="p" style="margin:10px 0 16px;color:#FFF6EE;font-size:15px">${esc(L.task)}</div>
   ${s.length ? `<a class="small" href="#/work/${s[0].id}" style="display:block;margin-bottom:12px;color:#EADBCF">${s[0].verdict === 'redo' ? 'Аня вернула на доработку: открыть комментарий' : s[0].verdict === 'accepted' ? '✓ Домашка засчитана' : '✓ Отправлено, Аня проверит во вторник или пятницу'}</a>` : ''}
   ${!s.length || s[0].verdict === 'redo' ? `<a class="btn iv" href="#/report?lesson=${L.id}">${s.length ? 'Сдать заново' : 'Сдать домашку'}</a>` : ''}</div>`;
}

/* ---------- theory ---------- */
/* ---------- lesson video protection (Аня 2026-12-11) ----------
   The student's e-mail floats faintly over the player and moves every ~25 s, so a screen recording shows whose copy it is.
   YouTube's own fullscreen (which would drop the overlay) is off; our button puts player + mark fullscreen together.
   The title strip and the YouTube logo are covered so the student can't jump to youtube.com without the mark. */
const ytFrame = id => `<iframe src="https://www.youtube-nocookie.com/embed/${esc(id)}?rel=0&modestbranding=1&playsinline=1&iv_load_policy=3" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
function guardVideo() {
  // Аня 2026-12-11: the e-mail watermark got in the way, removed. Only the title strip stays covered so the video can't be opened on youtube.com.
  const box = document.querySelector('.video'); if (!box || box.querySelector('.vblk')) return;
  const media = box.querySelector('iframe,video'); if (!media) return;
  if (media.tagName === 'IFRAME') box.insertAdjacentHTML('beforeend', '<div class="vblk vtop"></div>');
  else { media.oncontextmenu = e => e.preventDefault(); media.setAttribute('controlslist', 'nodownload'); }
}
/* material card: tap = open, round button = save to the phone.
   Аня 2026-12-11: in the home-screen app iPhone opens a PDF with no toolbar, so saving goes through the share sheet («Сохранить в Файлы»). */
function docCard(url, caption, note, ext, stamp, full) {
  const open = stamp ? docHref(url) : url;
  const fn = docName(full || caption, ext);
  const href = isPdf(open, ext) ? viewerHref(open, full || caption, stamp ? docHref(url, 1) : url, fn) : open;
  const tgt = href === open ? ' target="_blank" rel="noopener"' : '';
  return `<div class="card doc"><a class="ic" href="${esc(href)}"${tgt} data-ext="${esc(ext)}"></a>
   <a class="grow" href="${esc(href)}"${tgt}><div style="font:500 14.5px Manrope">${esc(caption)}</div>${note ? `<div class="small">${esc(note)}</div>` : ''}</a>
   <button class="dlb" type="button" data-dl="${esc(stamp ? docHref(url, 1) : url)}" data-fn="${esc(fn)}" aria-label="Скачать">${svg('down')}</button></div>`;
}
const docName = (caption, ext) => (String(caption || 'material').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'material') + (/^[A-Z0-9]{2,4}$/.test(ext || '') ? '.' + ext.toLowerCase() : '');
const isPdf = (u, ext) => /\.pdf(\?|$)/i.test(u || '') || ext === 'PDF';
const viewerHref = (u, t, dl, fn) => '#/doc?' + new URLSearchParams({ u, t: t || 'Документ', dl: dl || u, fn: fn || '' }).toString();
/* Аня 2026-12-12: one card per document that exists in several languages; tap → choose the language */
const LANG_RE = /\s*(?:·\s*(русский|українська|polski)|\((RU|UA|PL)\))\s*$/i;
const LANG_NAME = { 'русский': 'Русский', ru: 'Русский', 'українська': 'Українська', ua: 'Українська', polski: 'Polski', pl: 'Polski' };
const LANG_BASE = { 'анкета': 'Анкета клиентки', 'ankieta': 'Анкета клиентки', 'памятка': 'Памятка по уходу', "пам'ятка": 'Памятка по уходу', 'zalecenia': 'Памятка по уходу' };
function matsHtml(mats, single) {
  const out = []; let grp = null;
  const flush = () => { if (!grp) return; out.push(grp.items.length > 1 ? langCard(grp) : single(grp.items[0].m)); grp = null; };
  mats.forEach(m => {
    const lm = (m.caption || '').match(LANG_RE);
    if (!lm) { flush(); out.push(single(m)); return; }
    const lang = LANG_NAME[(lm[1] || lm[2]).toLowerCase()];
    const base = m.caption.replace(LANG_RE, '').trim();
    const key = LANG_BASE[base.split(/\s+/)[0].toLowerCase()] || base;
    if (grp && (grp.key !== key || grp.items.some(i => i.lang === lang))) flush();
    if (!grp) grp = { key, title: lang === 'Русский' ? base : key, items: [] };
    if (lang === 'Русский') grp.title = base;
    grp.items.push({ lang, m });
  });
  flush();
  return out.join('');
}
let LANG_GROUPS = [];
function langCard(g) {
  const locked = g.items.find(i => i.m.locked);
  if (locked) return `<div class="card doc dim"><div class="ic" data-ext="PDF"></div><div class="grow"><div style="font:500 14.5px Manrope">${esc(g.title)}</div><div class="small" style="font-size:11.5px">${esc(locked.m.lock_note || '')}</div></div><div class="st lock">${svg('lock')}</div></div>`;
  const id = LANG_GROUPS.push(g) - 1;
  return `<button type="button" class="card doc langc" data-lg="${id}"><div class="ic" data-ext="PDF"></div><div class="grow"><div style="font:500 14.5px Manrope">${esc(g.title)}</div><div class="small">${g.items.map(i => esc(i.lang)).join(' · ')}</div></div><span class="chev">›</span></button>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-lg]'); if (!b) return;
  const g = LANG_GROUPS[+b.dataset.lg]; if (!g) return;
  const ext = u => ((u || '').split('?')[0].split('.').pop() || 'file').slice(0, 4).toUpperCase();
  sheet(`<div class="lbl">Выберите язык</div><div class="caps" style="font-size:24px;margin:8px 0 16px">${esc(g.title)}</div>
    ${g.items.map(i => docCard(i.m.href, i.lang, '', ext(i.m.href), false, i.m.caption)).join('')}
    <button class="btn ghostb" data-close style="margin-top:14px">Закрыть</button>`, (el, close) => el.querySelectorAll('a').forEach(a => a.addEventListener('click', close)));
});
/* in-app PDF viewer: inside the installed app a PDF link opened full-screen with no way back (Аня 2026-12-12) */
let PDFJS = null;
async function viewDoc(q) {
  if (!ME) await loadMe();
  const u = q.get('u') || '', t = q.get('t') || 'Документ';
  if (!/^\/(?!\/)/.test(u)) return go('#/');
  const back = () => { if (history.length > 1) history.back(); else go('#/'); };
  shell('', `<div class="docbar"><button type="button" class="back" id="dback" aria-label="Назад">${svg('back')}</button><div class="dt">${esc(t)}</div>
    <button class="dlb" type="button" data-dl="${esc(q.get('dl') || u)}" data-fn="${esc(q.get('fn') || t + '.pdf')}" aria-label="Скачать">${svg('down')}</button></div>
    <div id="pages" class="pdfpages"><div class="spin"></div></div>`, { noTab: true });
  document.getElementById('dback').onclick = back;
  const box = document.getElementById('pages');
  try {
    if (!PDFJS) { PDFJS = await import('/app/pdfjs/pdf.min.js'); PDFJS.GlobalWorkerOptions.workerSrc = '/app/pdfjs/pdf.worker.min.js'; }
    const r = await fetch(u, { credentials: 'same-origin' }); if (!r.ok) throw new Error('Файл не открылся');
    const pdf = await PDFJS.getDocument({ data: new Uint8Array(await r.arrayBuffer()) }).promise;
    if (!document.body.contains(box)) return;
    box.innerHTML = '';
    const W = box.clientWidth || 360, dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const vp0 = page.getViewport({ scale: 1 }), sc = W / vp0.width, vp = page.getViewport({ scale: sc * dpr });
      const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      c.style.width = '100%'; c.style.aspectRatio = vp.width + ' / ' + vp.height;
      box.appendChild(c);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      if (!document.body.contains(box)) return;
    }
  } catch (er) {
    box.innerHTML = `<div class="card" style="padding:18px"><div class="p">${esc(er.message || 'Не получилось открыть файл')}</div><a class="btn sm" style="margin-top:12px" href="${esc(u)}" target="_blank" rel="noopener">Открыть отдельно</a></div>`;
  }
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-dl]'); if (!b) return;
  e.preventDefault(); if (b.dataset.busy) return; b.dataset.busy = 1; b.classList.add('busy');
  try {
    const r = await fetch(b.dataset.dl, { credentials: 'same-origin' }); if (!r.ok) throw new Error('Файл не загрузился, попробуйте ещё раз');
    const blob = await r.blob(); let fn = b.dataset.fn;
    if (!/\.[a-z0-9]{2,4}$/i.test(fn)) fn += blob.type === 'application/pdf' ? '.pdf' : '';
    const file = new File([blob], fn, { type: blob.type || 'application/octet-stream' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (er) { /* closed the sheet */ } }
    else { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = fn; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); toast('Файл сохранён в «Загрузки»'); }
  } catch (er) { toast(er.message || 'Не получилось скачать'); }
  delete b.dataset.busy; b.classList.remove('busy');
});
/* lesson PDFs open through the server, which stamps the student's e-mail on every page (Аня 2026-12-11) */
// Аня 2026-12-11: no watermark on PDFs after all; theory files download through their own download link
const docHref = (u, dl) => (dl && /^\/api\/material\/\d+\/view$/.test(u || '')) ? u.replace(/view$/, 'download') : u;
async function viewTheory(id) {
  await loadMe();
  let L; try { L = await api('/api/lesson/' + id); } catch (e) { toast(e.message); return go('#/'); }
  const vid = L.youtube_id ? ytFrame(L.youtube_id)
    : L.direct_video_url ? `<video src="${esc(L.direct_video_url)}" controls playsinline preload="metadata" controlslist="nodownload" disablepictureinpicture></video>` : `<div class="soon"><div class="caps">Видео скоро появится</div></div>`;
  STAGE = 'theory';
  shell('#/', `${topbar('#/')}
   <div class="lesson-grid"><div><div class="video" style="margin-top:12px">${vid}</div>
    <div class="lbl" style="margin-top:20px">Теория · урок ${L.display_num}</div><div class="caps" style="font-size:32px;margin-top:10px">${esc(theoryTitle(L))}</div>
    ${L.description ? `<div class="kon" style="font-size:15px">${esc(L.description)}</div>` : ''}</div>
    <div>${L.materials && L.materials.length ? `<div class="sec"><span class="lbl">Материалы</span>${L.materials.map(m => docCard(m.view_url, m.caption || 'Материал', '', (m.file_type || 'doc').slice(0, 4).toUpperCase(), true)).join('')}</div>` : ''}
    <div class="sec acc task"><div class="lbl">${L.questions.length ? 'Тест' : 'Урок'}</div><div class="p" style="margin:10px 0 16px;color:#FFF6EE">${L.questions.length ? L.questions.length + ' ' + plural(L.questions.length, 'вопрос', 'вопроса', 'вопросов') + '. Чтобы открылся следующий урок, ответьте на все правильно.' : 'Посмотрите видео и переходите дальше.'}</div>
     <button class="btn iv" id="qs">${L.questions.length ? 'Начать тест' : 'Урок пройден'}</button></div></div></div>`);
  document.getElementById('qs').onclick = async () => {
    if (!L.questions.length) { await api('/api/lesson/complete', { body: { lesson_id: L.id } }); toast('Готово, следующий урок открыт'); return go('#/'); }
    runQuiz(L.questions, async answers => {
      const r = await api('/api/quiz/submit', { body: { lesson_id: L.id, answers } });
      return { ok: r.passed, text: r.passed ? 'Тест пройден. Следующий урок открыт.' : `Правильно ${r.score} из ${r.total}. Посмотрите урок ещё раз и попробуйте снова.`, score: r.score, total: r.total, answers: r.answers, retry: () => viewTheory(L.id) };
    }, '/api/quiz/check');
  };
}
function runQuiz(qs, finish, checkUrl) {
  // Аня 2026-12-11: after every answer she sees right/wrong + the correct option, presses «Дальше»;
  // at the end a result page with the score and every mistake (not a sheet: route() would close it).
  let i = 0; const answers = {};
  const step = () => {
    const q = qs[i];
    sheet(`<div class="lbl">Вопрос ${i + 1} из ${qs.length}</div><div class="bar" style="margin:10px 0 18px"><i style="width:${(i) / qs.length * 100}%"></i></div>
     ${q.photo_url ? `<img src="${esc(q.photo_url)}" style="border-radius:16px;margin-bottom:14px" alt="">` : ''}
     <div style="font:500 17px/1.45 Manrope;color:var(--ink);margin-bottom:16px">${esc(q.question_text)}</div>
     ${q.options.map((o, k) => `<button class="card q-opt" data-k="${k}">${esc(o)}</button>`).join('')}<div id="qx"></div>`, (el, close) => {
      el.parentNode.addEventListener('click', e => { if (e.target === el.parentNode) e.stopImmediatePropagation(); }, true); // no closing by tapping outside mid-test
      el.querySelectorAll('[data-k]').forEach(b => b.onclick = async () => {
        if (el.dataset.done) return; el.dataset.done = 1;
        const txt = q.options[+b.dataset.k]; answers[q.id] = txt;
        try {
          const r = await api(checkUrl, { body: { question_id: q.id, answer_text: txt } });
          b.classList.add(r.correct ? 'ok' : 'bad');
          if (!r.correct) el.querySelectorAll('[data-k]').forEach(x => { if (x.textContent === r.correct_text) x.classList.add('ok'); });
          el.querySelector('#qx').innerHTML = `<div class="small" style="margin:6px 0 14px;font-weight:500;color:${r.correct ? '#2E6B3F' : 'var(--bd)'}">${r.correct ? 'Верно' : 'Неверно. Правильный ответ отмечен зелёным.'}</div>${r.explanation ? `<div class="small" style="margin:0 0 14px">${esc(r.explanation)}</div>` : ''}<button class="btn" id="nx">${i + 1 < qs.length ? 'Дальше' : 'Завершить'}</button>`;
          el.querySelector('#nx').onclick = () => { close(); next(); };
        } catch (e) { el.dataset.done = ''; toast(e.message); }
      });
    });
  };
  const next = async () => {
    i++; if (i < qs.length) return step();
    let r; try { r = await finish(answers); } catch (e) { return toast(e.message); }
    const wrong = (r.answers || []).filter(a => !a.is_correct);
    shell('#/', `${topbar('#/')}<div style="text-align:center;margin-top:10px"><img src="/app/img/key.png" style="height:26px;margin:0 auto" alt="">
      <div class="caps" style="font-size:34px;margin-top:16px">${r.ok ? 'Тест сдан' : 'Пока не сдан'}</div>
      <div class="daynum" style="margin:14px 0"><b>${r.score}</b><span> / ${r.total}</span></div><div class="p">${esc(r.text)}</div></div>
      ${wrong.length ? `<div class="sec"><span class="lbl">Ошибки · ${wrong.length}</span>${wrong.map(a => `<div class="card" style="padding:16px 18px;margin-bottom:10px">
        <div style="font:500 15px/1.45 Manrope;color:var(--ink)">${esc(a.question_text)}</div>
        <div class="small" style="margin-top:8px;color:var(--bd)">Ваш ответ: ${esc(a.chosen_text)}</div>
        <div class="small" style="margin-top:4px;color:#2E6B3F">Правильно: ${esc(a.correct_text)}</div></div>`).join('')}</div>` : ''}
      <div class="sec">${r.ok ? '' : '<button class="btn" id="again">Пройти ещё раз</button>'}<a class="btn ${r.ok ? '' : 'ghostb'}" href="#/" style="margin-top:10px">На главную</a></div>`, { narrow: true });
    const ag = document.getElementById('again'); if (ag) ag.onclick = () => r.retry();
    STAGE = 'theory'; loadMe().catch(() => {});
  };
  step();
}
async function viewFinal() {
  await loadMe();
  shell('#/', `${topbar('#/')}<div class="hello"><div class="scrp">итоговый</div><div class="caps">Тест по теории</div></div>
   <div class="card" style="padding:20px;margin-top:20px"><div class="p">24 вопроса по всей теории. Проходной балл 70%, пересдавать можно сколько угодно.</div>
   <button class="btn" id="fs" style="margin-top:18px">Начать</button></div>`, { narrow: true });
  document.getElementById('fs').onclick = async () => {
    const d = await api('/api/final/start');
    runQuiz(d.questions, async answers => {
      const r = await api('/api/final/submit', { body: { answers } });
      return { ok: r.passed, score: r.score, total: r.total, answers: r.answers, retry: () => viewFinal(),
        text: r.passed ? `Тест сдан на ${r.percent}%. Ключ «Теория» ваш.` : `${r.percent}%, а нужно 70%. Повторите темы: ${(r.weak_topics || []).map(w => w.title).join(', ')}.` };
    }, '/api/final/check');
  };
}

/* ---------- drafts: text she typed survives a closed app or a failed upload ---------- */
const DRAFT_IDS = ['hwt', 'nt', 'qt'];
const dkey = id => 'km_draft:' + location.hash + ':' + id;
const clearDraft = id => { try { localStorage.removeItem(dkey(id)); } catch (e) {} };
document.addEventListener('input', e => { if (DRAFT_IDS.includes(e.target.id)) try { localStorage.setItem(dkey(e.target.id), e.target.value); } catch (er) {} });
new MutationObserver(() => DRAFT_IDS.forEach(id => {
  const t = document.getElementById(id); if (!t || t.dataset.dr) return; t.dataset.dr = 1;
  let v = null; try { v = localStorage.getItem(dkey(id)); } catch (e) {}
  if (v && !t.value) { t.value = v; t.dispatchEvent(new Event('input', { bubbles: true })); }
})).observe($app, { childList: true, subtree: true });

/* ---------- attachments: photo, video, voice ---------- */
const fileKind = u => { const x = String(u || '').split('?')[0]; return /voice[^/]*$/i.test(x) || /\.(m4a|mp3|ogg|wav|aac)$/i.test(x) ? 'audio' : /\.(mp4|mov|m4v|webm|3gp)$/i.test(x) ? 'video' : 'image'; };
function mediaHtml(urls) {
  const im = urls.filter(u => fileKind(u) === 'image'), vd = urls.filter(u => fileKind(u) === 'video'), au = urls.filter(u => fileKind(u) === 'audio');
  return `${im.length ? `<div class="photos">${im.map(u => `<img src="${esc(u)}" data-lb alt="">`).join('')}</div>` : ''}
   ${vd.map(u => `<video class="att-v" src="${esc(u)}" controls playsinline preload="metadata"></video>`).join('')}
   ${au.map(u => `<audio class="att-a" src="${esc(u)}" controls preload="metadata"></audio>`).join('')}`;
}
let REC = null;
function attachHtml(st, id) {
  return `<div class="att" id="${id}"><div class="tiles">${st.files.map((f, i) => `<div class="tile ${f.loading ? 'load' : ''} ${f.kind}">${f.kind === 'image' ? `<img src="${esc(f.preview)}" alt="">` : `<div class="ic">${f.kind === 'video' ? '▶' : '♪'}</div><span>${f.kind === 'video' ? 'Видео' : 'Голосовое'}</span>`}<button class="x" data-rm="${i}">×</button></div>`).join('')}</div>
   <div class="att-b"><label class="pill ghostp">Фото или видео<input type="file" accept="image/*,video/*" multiple hidden data-add></label>
    <button class="pill ghostp ${REC && REC.box === id ? 'rec' : ''}" data-rec>${REC && REC.box === id ? '■ Остановить' : '● Голосовое'}</button></div></div>`;
}
function bindAttach(st, id, redraw) {
  const box = document.getElementById(id); if (!box) return;
  box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { st.files.splice(+b.dataset.rm, 1); redraw(); });
  const add = box.querySelector('[data-add]');
  add.onchange = async () => {
    for (const f of Array.from(add.files).slice(0, 12 - st.files.length)) {
      const vid = (f.type || '').startsWith('video');
      if (vid && f.size > 100 * 1024 * 1024) { toast('Видео больше 100 МБ, укоротите его'); continue; }
      const it = { preview: URL.createObjectURL(f), loading: true, kind: vid ? 'video' : 'image' }; st.files.push(it); redraw();
      try { const r = vid ? await upload(f, f.name || 'video.mp4') : await upload(await compressImage(f), 'photo.jpg'); it.fid = r.file_id; it.loading = false; }
      catch (e) { st.files.splice(st.files.indexOf(it), 1); toast('Файл не загрузился: ' + e.message); }
      redraw();
    }
  };
  box.querySelector('[data-rec]').onclick = async () => {
    if (REC && REC.box === id) { REC.rec.stop(); return; }
    if (REC) return toast('Сначала остановите запись');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined), chunks = [];
      REC = { rec, box: id };
      rec.ondataavailable = e => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop()); REC = null;
        const type = rec.mimeType || mime || 'audio/webm', blob = new Blob(chunks, { type });
        const it = { preview: '', loading: true, kind: 'audio' }; st.files.push(it); redraw();
        try { const r = await upload(blob, 'voice.' + (type.includes('mp4') ? 'm4a' : 'webm')); it.fid = r.file_id; it.loading = false; } catch (e) { st.files.splice(st.files.indexOf(it), 1); toast(e.message); }
        redraw();
      };
      rec.start(); redraw();
    } catch (e) { toast('Нет доступа к микрофону'); }
  };
}
const filesReady = st => !st.files.some(f => f.loading);

/* ---------- works & report ---------- */
const STATUS = { done: ['принято', 'ok'], pending: ['на проверке', ''], redo: ['доделать', 'dark'], todo: ['не сдана', 'soft'], locked: ['', ''] };
const KIND = { work: 'Наращивание', task: 'Домашка', wear: 'Носка', question: 'Вопрос', client: 'Клиентка', final: 'Итоговая работа' };
const hwHref = it => it.status === 'locked' ? '' : it.status === 'redo' && it.sub_id ? '#/work/' + it.sub_id
  : (it.status === 'done' || it.status === 'pending') && it.sub_id && it.kind !== 'task' ? '#/work/' + it.sub_id
  : it.kind === 'task' ? '#/lesson/' + it.lesson_id + '?hw=1' : it.kind === 'volume' ? '#/report?effect=' + encodeURIComponent(it.effect)
  : it.kind === 'speed' ? '#/report?effect=' + encodeURIComponent(it.key === 'speed_classic' ? 'Классика' : '2D')
  : it.kind === 'wear' ? '#/report?kind=wear' : it.kind === 'client' ? '#/report?kind=client' : it.kind === 'final' ? '#/report?kind=final' : '#/report';
function reqRow(it, n) {
  const st = STATUS[it.status] || ['', ''], href = hwHref(it);
  const sub = it.status === 'locked' ? 'Откроется ' + (it.note || 'позже') : it.status === 'redo' ? 'Аня вернула: откройте комментарий' : it.kind === 'task' ? it.task : it.note;
  return `<a class="row req ${it.status}" ${href ? `href="${href}"` : `data-lockmsg="${esc(sub)}"`}>
    <div class="st ${it.status === 'done' ? 'done' : it.status === 'locked' ? 'lock' : it.status === 'redo' ? 'redo' : 'todo'}">${it.status === 'done' ? svg('check') : it.status === 'locked' ? svg('lock') : it.status === 'redo' ? svg('back') : `<b>${n}</b>`}</div>
    <div class="tt">${esc(it.title)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>${st[0] ? `<span class="chip ${st[1]}">${st[0]}</span>` : ''}</a>`;
}
function nextReq(R) {
  const all = R.sections.flatMap(sec => sec.items);
  return all.find(x => x.status === 'redo') || all.find(x => x.status === 'todo') || null;
}
async function viewTasks() {
  await loadMe();
  const R = ME.reqs;
  const pct = R.total ? Math.round(R.done / R.total * 100) : 0;
  const ended = R.days_left != null && R.days_left < 0;
  const nx = nextReq(R);
  const locked = R.sections.flatMap(x => x.items).filter(x => x.status === 'locked').length;
  let n = 0;
  shell('#/tasks', `${topbar()}<div class="hello"><div class="scrp">Мои</div><div class="caps">Домашки</div></div>
   <div class="card cert ${R.complete ? 'ok' : ''}" style="margin-top:14px"><div class="top"><div><div class="lbl">${R.complete ? 'Сертификат KEY MASTER' : 'Домашние задания'}</div>
     <div class="daynum" style="margin-top:8px"><b>${R.done}</b><span> из ${R.total} сдано</span></div></div><div class="pc">${pct}%</div></div>
     <div class="bar" style="margin-top:14px"><i style="width:${pct}%"></i></div>
     <div class="small" style="margin-top:10px">${R.complete ? 'Всё принято' + (R.certificate_at ? ' ' + fdate(R.certificate_at) : '') + '. Аня пришлёт сертификат.' : ended ? 'Срок закончился ' + fdate(R.end_date) + '. Присылайте, Аня посмотрит, когда будет время.' : 'Для сертификата сдайте все домашки' + (R.end_date ? ' до ' + fdate(R.end_date) : '') + (R.days_left != null && R.days_left <= 14 ? ' · осталось ' + R.days_left + ' ' + plural(R.days_left, 'день', 'дня', 'дней') : '')}</div></div>
   ${nx ? `<a class="acc next" href="${hwHref(nx)}"><div class="lbl">${nx.status === 'redo' ? 'Аня вернула на доработку' : 'Следующая домашка'}</div><div class="caps">${esc(nx.title)}</div>
     <span class="btn iv">${nx.status === 'redo' ? 'Открыть комментарий' : 'Сдать'}</span></a>` : ''}
   ${R.sections.filter(sec => sec.items.some(it => it.status !== 'locked')).map(sec => `<div class="sec"><div class="sech"><span class="lbl">${esc(sec.title)}</span><span class="lbl">${sec.items.filter(x => x.status === 'done').length} / ${sec.items.length}</span></div>
     ${sec.items.filter(it => it.status !== 'locked').map(it => reqRow(it, ++n)).join('')}</div>`).join('')}
   ${locked ? `<div class="card" style="padding:16px 18px;margin-top:6px"><div class="p">Ещё ${locked} ${plural(locked, 'домашка откроется', 'домашки откроются', 'домашек откроются')} вместе со следующими уроками.</div></div>` : ''}`);
  $app.querySelectorAll('[data-lockmsg]').forEach(a => a.onclick = e => { e.preventDefault(); toast(a.dataset.lockmsg); });
}
async function viewReport(q) {
  await loadMe();
  const lessonId = q.get('lesson');
  if (lessonId) return go('#/lesson/' + lessonId + '?hw=1');  // lesson homework is handed in right inside the lesson
  const L = null;
  let kind = q.get('kind') || 'work';
  const effects = ME.reqs.sections.flatMap(x => x.items).filter(x => x.kind === 'volume').map(x => x.effect);
  const st = { files: [], tags: [], effect: q.get('effect') || '', mannequin: false };
  const draw = () => {
    shell('#/tasks', `${topbar(L ? '#/lesson/' + L.id : '#/tasks')}
     <div style="position:relative">
     <div class="lbl" style="margin-top:14px">${kind === 'task' ? 'Домашка к уроку' : 'Отчёт'}</div>
     <div class="caps" style="font-size:34px;margin-top:10px">${kind === 'final' ? 'Итоговая работа' : kind === 'wear' ? 'Отчёт о носке' : kind === 'client' ? 'Платная клиентка' : 'Наращивание'}</div>
     ${kind === 'final' ? `<div class="card" style="padding:14px 16px;margin-top:14px"><div class="p">${esc(((ME.reqs.sections.find(x => x.key === 'final') || { items: [] }).items.find(x => x.kind === 'final') || {}).note || '')}</div></div>`
      : `<div class="seg" style="margin-top:14px">${[['work', 'Наращивание'], ['wear', 'Носка'], ['client', 'Клиентка']].map(([k, t]) => `<button data-kind="${k}" class="${kind === k ? 'on' : ''}">${t}</button>`).join('')}</div>`}
     ${kind === 'work' ? `<div class="sec"><span class="lbl">Какой объём</span><div class="tags">${effects.map(v => `<button class="tg ${st.effect === v ? 'on' : ''}" data-eff="${esc(v)}">${esc(v)}</button>`).join('')}</div>
       <label class="mnq"><input type="checkbox" id="mq" ${st.mannequin ? 'checked' : ''}><span>На манекене<small>Если моделей нет, работа на манекене тоже засчитывается</small></span></label></div>` : ''}
     <div class="sec"><span class="lbl">Фото, видео, голосовое</span>${attachHtml(st, 'ra')}
      <details class="small" style="margin-top:10px"><summary style="cursor:pointer;color:var(--bd)">Как снять работу, чтобы Аня всё увидела</summary>
       <div style="margin-top:8px;line-height:1.6">Хорошее освещение, без фильтров. Каждый глаз крупно. Всё лицо целиком. Оба глаза сверху: клиентка смотрит вниз, чтобы было видно со стороны мастера.${kind === 'wear' ? ' Для носки: фото на коррекции, до расчёсывания и после.' : ''}</div></details></div>
     <div class="sec"><span class="lbl">${kind === 'task' ? 'Комментарий' : kind === 'wear' ? 'Сколько носятся и что заметили' : kind === 'client' ? 'Какая процедура и как всё прошло' : kind === 'final' ? 'Ваш прогресс: что изменилось' : 'Опишите работу: сколько ушло времени и какие ошибки, по-вашему, здесь есть'}</span><textarea class="field" id="nt" placeholder="${kind === 'work' ? 'Например: 2D, 3:20. Во внутреннем уголке большой отступ, на левом глазу ушло направление' : kind === 'final' ? 'Например: первая работа 4 часа, сейчас 2:50. Направление ровное, склеек нет, отступ одинаковый' : ''}"></textarea></div>
     <button class="btn" id="send" style="margin-top:6px">Отправить Ане</button>
     <div class="small" style="text-align:center;margin-top:12px">Аня проверяет домашки по вторникам и пятницам</div></div>`, { narrow: true });
    bindAttach(st, 'ra', draw);
    const mq = document.getElementById('mq'); if (mq) mq.onchange = () => { st.mannequin = mq.checked; };
    const nt = document.getElementById('nt'); nt.value = st.note || ''; nt.oninput = () => st.note = nt.value;
    $app.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => { kind = b.dataset.kind; draw(); });
    $app.querySelectorAll('[data-eff]').forEach(b => b.onclick = () => { st.effect = st.effect === b.dataset.eff ? '' : b.dataset.eff; draw(); });
    document.getElementById('send').onclick = async e => {
      if (!filesReady(st)) return toast('Подождите, файлы ещё загружаются');
      if (!st.files.length) return toast('Добавьте фото или видео работы');
      if (kind === 'work' && !st.effect) return toast('Выберите, какой объём сдаёте');
      if (kind === 'work' && !(st.note || '').trim()) return toast('Опишите работу: время и ошибки, которые видите');
      const btn = e.target; btn.disabled = true;
      try {
        const r = await api('/api/km/submit', { body: { kind, lesson_id: L ? L.id : null, effect: kind === 'work' ? st.effect : '', volume: st.effect, mannequin: st.mannequin, photos: st.files.map(p => p.fid).filter(Boolean), self_tags: st.tags, self_note: st.note || '' } });
        toast(r.status === 'auto' ? 'Домашка засчитана' : 'Отправлено. Аня проверит во вторник или пятницу', 3500); clearDraft('nt'); go('#/work/' + r.id);
      } catch (er) { toast(er.message); btn.disabled = false; }
    };
  };
  draw();
}
async function viewWork(id) {
  await loadMe();
  const w = await api('/api/km/work/' + id);
  const kindName = KIND;
  const tags = w.review_tags || [];
  const back = w.kind === 'question' ? '#/ask' : '#/tasks';
  shell(back, `${topbar(back)}
   <div class="lbl" style="margin-top:14px">${kindName[w.kind]} № ${w.number}${w.effect || w.volume ? ' · ' + esc(w.effect || w.volume) : ''}${w.mannequin ? ' · на манекене' : ''}</div>
   <div class="caps" style="font-size:32px;margin-top:10px">${w.verdict === 'redo' ? 'На доработку' : w.verdict === 'accepted' && w.status !== 'reviewed' ? 'Засчитано' : w.verdict === 'accepted' ? 'Принято' : w.status === 'reviewed' ? 'Ответ Ани' : w.kind === 'question' ? 'Ваш вопрос' : 'Ваш отчёт'}</div>
   ${w.verdict === 'redo' ? `<a class="btn" style="margin-top:14px" href="${w.kind === 'task' ? '#/lesson/' + w.lesson_id + '?hw=1' : w.kind === 'work' ? '#/report?effect=' + encodeURIComponent(w.effect || '') : '#/report?kind=' + w.kind}">Сдать заново</a>` : ''}
   ${w.lesson_title ? `<div class="scrp" style="font-size:24px;margin-top:-4px">${esc(w.lesson_title)}</div>` : ''}
   <div class="desk2" style="margin-top:16px"><div>
   ${w.status === 'reviewed' ? `${w.voice_url ? voicePlayer(w.voice_url) : ''}
     ${w.review_text ? `<div class="card" style="padding:16px 18px;margin-top:12px"><div class="p" style="white-space:pre-line">${esc(w.review_text)}</div></div>` : ''}
     ${tags.length ? `<div class="sec"><span class="lbl">Разбор</span>${tags.map((t, i) => `<div class="card mark"><div class="num">${ROMAN[i + 1]}</div><div class="grow" style="font:500 14px Manrope">${esc(t.tag)}${t.verdict === 'added' ? '<div class="small">Аня добавила</div>' : ''}</div>${t.verdict !== 'added' ? '<div class="small">согласна</div>' : ''}</div>`).join('')}</div>` : ''}
     ${(w.drills || []).map(d => `<a class="drill" href="#/lesson/${d.id}" style="margin-top:12px"><img src="/app/img/c-trenazhery.jpg" alt=""><div class="in"><div class="lbl">Для вас открыт тренажёр</div><div class="caps">${esc(d.title)}</div><div class="p" style="margin-top:4px">10 минут в день</div><span class="pill" style="margin-top:auto;align-self:flex-start">Начать</span></div></a>`).join('')}`
    : w.status === 'auto' ? `<div class="card" style="padding:16px 18px"><div class="p">Домашка засчитана. Если Аня захочет что-то поправить, вы увидите здесь её комментарий.</div></div>`
    : `<div class="card" style="padding:16px 18px"><div class="p">Аня посмотрит ${w.kind === 'question' ? 'вопрос' : 'работу'} во вторник или пятницу. Когда придёт ответ, здесь появится разбор.</div></div>`}
   </div><div>
   ${w.photo_urls.length ? `<div class="sec"><span class="lbl">Что я прислала</span>${mediaHtml(w.photo_urls)}</div>` : ''}
   ${w.self_tags.length ? `<div class="sec"><span class="lbl">Ваш разбор</span><div class="tags">${w.self_tags.map(t => `<span class="tg on">${esc(t)}</span>`).join('')}</div></div>` : ''}
   ${w.self_note ? `<div class="sec card" style="padding:14px 16px"><div class="p" style="white-space:pre-line">${esc(w.self_note)}</div></div>` : ''}
   </div></div>`, { narrow: true });
  $app.querySelectorAll('[data-lb]').forEach(i => i.onclick = () => lightbox(i.src));
  bindVoice();
}
function voicePlayer(url) {
  return `<div class="acc rec" data-voice="${esc(url)}" style="margin-top:4px"><div style="width:44px;height:44px;border-radius:22px;overflow:hidden;flex:none;border:1px solid rgba(244,236,228,.3)"><img src="/app/img/anya-cut4.webp" style="width:100%;height:170%;object-fit:cover;object-position:50% 0" alt=""></div>
   <button class="pbtn"></button>${waveHtml(26)}<span class="small vt">0:00</span></div>`;
}
function bindVoice() {
  $app.querySelectorAll('[data-voice]').forEach(v => {
    const a = new Audio(v.dataset.voice); a.preload = 'metadata'; const b = v.querySelector('.pbtn'), bars = v.querySelectorAll('.wave i'), t = v.querySelector('.vt');
    const fmt = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
    a.onloadedmetadata = () => { if (isFinite(a.duration)) t.textContent = fmt(a.duration); };
    a.ontimeupdate = () => { const p = a.duration ? a.currentTime / a.duration : 0; bars.forEach((x, i) => x.style.opacity = i / bars.length <= p ? 1 : .35); t.textContent = fmt(a.currentTime); };
    a.onended = () => b.classList.remove('pl');
    b.onclick = () => { if (a.paused) { a.play(); b.classList.add('pl'); } else { a.pause(); b.classList.remove('pl'); } };
  });
}

/* ---------- ask ---------- */
async function viewAsk() {
  await loadMe();
  const ws = (await api('/api/km/works')).filter(w => w.kind === 'question');
  const st = { files: [] };
  shell('#/ask', `${topbar()}<div class="hello"><div class="scrp">вопрос</div><div class="caps">Ане</div></div>
   <div class="card" style="padding:18px;margin-top:18px"><div class="p" style="margin-bottom:12px">Застряли посреди работы или сомневаетесь? Напишите или запишите голосовое. Аня отвечает по вторникам и пятницам, текстом или голосовым.</div>
    <textarea class="field" id="qt" placeholder="Ваш вопрос"></textarea>
    <div id="qatt"></div><button class="btn sm" id="qs" style="margin-top:12px">Отправить</button></div>
   ${ws.length ? `<div class="sec"><span class="lbl">Мои вопросы</span>${ws.map(w => `<a class="row ${w.status === 'reviewed' && !w.seen_at ? 'cur' : ''}" href="#/work/${w.id}"><div class="tt">${esc(w.self_note.slice(0, 80))}<small>${fdate(w.created_at)}</small></div>${w.status === 'reviewed' ? (w.seen_at ? `<div class="st done">${svg('check')}</div>` : '<span class="chip dark">ответ</span>') : '<span class="chip">ждёт</span>'}</a>`).join('')}</div>` : ''}`, { narrow: true });
  const drawAtt = () => { document.getElementById('qatt').innerHTML = attachHtml(st, 'qa'); bindAttach(st, 'qa', drawAtt); };
  drawAtt();
  document.getElementById('qs').onclick = async e => {
    const t = document.getElementById('qt').value.trim(); if (!t && !st.files.some(f => f.kind === 'audio')) return toast('Напишите вопрос или запишите голосовое');
    if (!filesReady(st)) return toast('Подождите, файлы ещё загружаются');
    e.target.disabled = true;
    try { await api('/api/km/submit', { body: { kind: 'question', self_note: t || 'Голосовое сообщение', photos: st.files.map(f => f.fid).filter(Boolean) } }); clearDraft('qt'); toast('Вопрос отправлен'); viewAsk(); } catch (er) { toast(er.message); e.target.disabled = false; }
  };
}

/* ---------- me ---------- */
const CALC_CARD = () => `<a class="card calcc" href="/app/calc.html"><div class="grow"><div class="lbl">Калькулятор мастера</div><div class="p" style="margin-top:6px">Себестоимость одной процедуры и учёт денег за месяц</div></div><span class="chev">›</span></a>`;
const zl = n => (Math.round((+n || 0) * 100) / 100).toLocaleString('ru-RU') + ' зл';
async function viewMe() {
  await loadMe();
  const a = ME.account;
  shell('', `${topbar('#/')}<div class="hello"><div class="scrp">профиль</div><div class="caps">${esc(a.name)}</div></div>
   <div class="sec">${keysHtml()}</div>
   <div class="sec card" style="padding:18px"><div class="lbl">Почта</div><div class="p" style="margin-top:6px">${esc(a.email || '—')}</div>
    ${a.start_date ? `<div class="lbl" style="margin-top:16px">Старт стажировки</div><div class="p" style="margin-top:6px">${fdate(a.start_date)}</div>` : ''}</div>
   <div class="sec">${CALC_CARD()}</div>
   <div class="sec card" style="padding:18px"><div class="lbl">Моя цель на стажировку</div><textarea class="field" id="goal" style="margin-top:10px">${esc(a.goal || '')}</textarea><button class="btn sm" id="gs">Сохранить</button></div>
   <div class="sec card" style="padding:18px" id="ntf"><div class="lbl">Уведомления</div><div class="small" style="margin-top:8px">Загружаю…</div></div>
   ${!isStandalone() ? '<button class="btn ghostb sec" id="ins">Добавить на экран «Домой»</button>' : ''}
   <button class="btn ghostb sec" id="lo">Выйти</button>`, { narrow: true });
  const ntf = document.getElementById('ntf');
  const drawN = async () => {
    let k = {}; try { k = await api('/api/km/push/key'); } catch (e) {}
    const on = pushOn();
    ntf.innerHTML = `<div class="lbl">Уведомления</div>
     <label class="nrow"><span class="grow"><span class="p">На этом телефоне</span><small class="small">${on ? 'Включены' : !pushCan() ? (isIOS() && !isStandalone() ? 'На iPhone работают, когда приложение добавлено на экран «Домой»' : 'Этот браузер их не поддерживает') : Notification.permission === 'denied' ? 'Запрещены в настройках телефона' : 'Выключены'}</small></span>
      <input type="checkbox" class="sw" id="npush" ${on ? 'checked' : ''} ${pushCan() && Notification.permission !== 'denied' ? '' : 'disabled'}></label>
     <label class="nrow"><span class="grow"><span class="p">Письма на почту</span><small class="small">${esc(k.email || a.email || 'почта не указана')}</small></span>
      <input type="checkbox" class="sw" id="nmail" ${k.notify_mail !== 0 ? 'checked' : ''}></label>
     ${on ? '<button class="link" id="ntest" style="margin-top:12px">Прислать проверочное</button>' : ''}`;
    document.getElementById('npush').onchange = async e => { if (e.target.checked) await enablePush(); else { await disablePush(); toast('Уведомления выключены'); } drawN(); };
    document.getElementById('nmail').onchange = async e => { await api('/api/km/notify/settings', { body: { mail: e.target.checked } }); toast(e.target.checked ? 'Письма включены' : 'Письма выключены'); };
    const nt = document.getElementById('ntest'); if (nt) nt.onclick = async () => { await api('/api/km/notify/test', { body: {} }); toast('Отправили. Должно прийти через пару секунд'); };
  };
  drawN();
  document.getElementById('gs').onclick = async () => { await api('/api/km/goal', { body: { goal: document.getElementById('goal').value } }); toast('Сохранено'); };
  const ins = document.getElementById('ins'); if (ins) ins.onclick = () => { localStorage.removeItem('km_inst_hide'); showInstall(); };
  document.getElementById('lo').onclick = async () => { await disablePush(); try { await api('/api/km/logout', { body: {} }); } catch (e) {} localStorage.removeItem(TK); ME = null; go('#/login'); };
}

/* ---------- admin ---------- */
let ATAB = 'queue';
async function viewAdmin() {
  await loadMe(); if (!ME.is_admin) return go('#/');
  const tabs = [['queue', 'Проверка' + (ME.admin_queue ? ' · ' + ME.admin_queue : '')], ['students', 'Ученицы'], ['content', 'Уроки']];
  shell('#/admin', `${topbar()}<div class="hello"><div class="scrp">кабинет</div><div class="caps">Ани</div></div>
   ${pushBanner()}<div class="seg">${tabs.map(([k, t]) => `<button data-at="${k}" class="${ATAB === k ? 'on' : ''}">${t}</button>`).join('')}</div><div id="ab"><div class="spin"></div></div>`);
  $app.querySelectorAll('[data-at]').forEach(b => b.onclick = () => { ATAB = b.dataset.at; viewAdmin(); });
  const box = document.getElementById('ab');
  if (ATAB === 'queue') {
    const q = await api('/api/km/admin/queue');
    const isQ = w => w.kind === 'question';
    const works = q.new.filter(w => !isQ(w)), qs = q.new.filter(isQ);
    const draw = () => {
      const list = QTAB === 'q' ? qs : works;
      const by = {}; list.forEach(w => (by[w.student_name] = by[w.student_name] || []).push(w));
      const recent = q.done.filter(w => QTAB === 'q' ? isQ(w) : !isQ(w));
      box.innerHTML = `<div class="seg sm2" style="margin-top:14px">${[['w', 'Работы и домашки' + (works.length ? ' · ' + works.length : '')], ['q', 'Вопросы' + (qs.length ? ' · ' + qs.length : '')]].map(([k, t]) => `<button data-qt="${k}" class="${QTAB === k ? 'on' : ''}">${t}</button>`).join('')}</div>
       ${list.length ? Object.entries(by).map(([nm, ws]) => `<div class="sec"><div class="sech"><span class="lbl">${esc(nm)}</span><span class="lbl">ждут ${ws.length}</span></div>${ws.map(admItem).join('')}</div>`).join('')
         : `<div class="sec"><div class="card" style="padding:18px"><div class="p">${QTAB === 'q' ? 'Новых вопросов нет.' : 'Всё проверено.'}</div></div></div>`}
       ${QTAB === 'w' && q.auto && q.auto.length ? `<details class="sec hist"><summary class="lbl">Засчитаны сами&nbsp;·&nbsp;${q.auto.length}</summary><div class="small" style="margin:8px 4px">Письменные домашки засчитываются сразу. Откройте, если хотите вернуть на доработку.</div>${q.auto.map(admItem).join('')}</details>` : ''}
       ${recent.length ? `<details class="sec hist"><summary class="lbl">Недавно ${QTAB === 'q' ? 'отвечены' : 'проверены'}&nbsp;·&nbsp;${recent.length}</summary>${recent.map(admItem).join('')}</details>` : ''}`;
      box.querySelectorAll('[data-qt]').forEach(b => b.onclick = () => { QTAB = b.dataset.qt; draw(); });
    };
    draw();
  } else if (ATAB === 'students') {
    const st = await api('/api/km/admin/students');
    const act = st.filter(s => !s.archived), arch = st.filter(s => s.archived);
    const scored = act.map(s => [s, attention(s)]).sort((x, y) => (y[1].length ? 1 : 0) - (x[1].length ? 1 : 0) || (y[0].waiting || 0) - (x[0].waiting || 0));
    const row_ = (s, why) => `<a class="row" href="#/admin/student/${s.id}"><div class="ava" style="flex:none">${esc(s.name[0] || '?')}</div>
      <div class="tt">${esc(s.name)}<small>${(s.course || 'vip').toUpperCase()} · ${stageText(s)}${s.last_seen ? ' · была ' + fdate(s.last_seen) : ' · ещё не входила'}</small>
      ${why && why.length ? `<small style="color:var(--bd);font-weight:500">${why.map(esc).join(' · ')}</small>` : ''}</div>
      ${s.waiting ? `<span class="badge">${s.waiting}</span>` : ''}</a>`;
    const need = scored.filter(x => x[1].length), rest = scored.filter(x => !x[1].length);
    box.innerHTML = `<div class="sec"><a class="btn" href="#/admin/student/new">Добавить ученицу</a></div>
     ${need.length ? `<div class="sec"><span class="lbl">Нужно внимание</span>${need.map(([s, w]) => row_(s, w)).join('')}</div>` : ''}
     <div class="sec">${need.length ? '<span class="lbl">Все остальные</span>' : ''}${rest.map(([s]) => row_(s)).join('') || (need.length ? '' : '<div class="card" style="padding:18px"><div class="p">Пока никого. Добавьте первую ученицу.</div></div>')}</div>
     ${arch.length ? `<details class="sec hist"><summary class="lbl">Архив · ${arch.length}</summary>${arch.map(s => row_(s)).join('')}</details>` : ''}`;
  } else {
    const bl = await api('/api/km/admin/content');
    box.innerHTML = `<div class="small" style="margin:14px 4px 0">Стрелками меняете порядок. Нажмите на блок или урок, чтобы изменить.</div>
     ${bl.map(b => `<div class="sec"><div class="card brow ${b.published ? '' : 'dim'}"><img src="${esc(cov(b))}" alt=""><a class="grow" href="#/admin/block/${b.id}"><div style="font:500 15px Manrope;color:var(--bd)">${esc(b.title)}</div><div class="small">${esc(b.subtitle || '')}${b.published ? '' : ' · скрыт'} · изменить</div></a>${arrows('block', b.id)}</div>
      ${b.lessons.map((l, i) => `<div class="row ${l.published ? '' : 'dim'}"><div class="num">${ROMAN[i + 1] || i + 1}</div><a class="tt" href="#/admin/lesson/${l.id}">${esc(l.title)}<small>${l.drill_tag ? 'Тренажёр · ' + esc(l.drill_tag) : l.task ? 'с домашкой' : 'без домашки'}${l.video_url || l.video_file ? ' · видео есть' : ' · без видео'}${l.materials.length ? ' · файлов ' + l.materials.length : ''}${l.published ? '' : ' · скрыт'}</small></a>${arrows('lesson', l.id)}</div>`).join('')}
      <a class="link" href="#/admin/lesson/new?block=${b.id}">+ Урок в блок «${esc(b.title)}»</a></div>`).join('')}
     <div class="sec"><a class="btn ghostb" href="#/admin/block/new">+ Новый блок</a></div>`;
    box.querySelectorAll('[data-mv]').forEach(b => b.onclick = async () => { const [what, id, dir] = b.dataset.mv.split(':'); await api('/api/km/admin/move', { body: { what, id: +id, dir } }); viewAdmin(); });
  }
}
let QTAB = 'w';
const arrows = (what, id) => `<span class="arw"><button data-mv="${what}:${id}:up" aria-label="Выше">↑</button><button data-mv="${what}:${id}:down" aria-label="Ниже">↓</button></span>`;
const cov = b => b.cover_src || APP + (b.cover || 'img/c-kafe.jpg');
function admItem(w) {
  const im = w.photo_urls.find(u => fileKind(u) === 'image');
  return `<a class="row" href="#/admin/work/${w.id}">${im ? `<img src="${esc(im)}" style="width:52px;height:52px;border-radius:12px;object-fit:cover;flex:none" alt="">` : `<div class="num">${w.kind === 'question' ? '?' : '✎'}</div>`}
   <div class="tt">${esc(w.student_name || '')}${w.student_name ? ' · ' : ''}${KIND[w.kind]}${w.effect || w.volume ? ' · ' + esc(w.effect || w.volume) : ''}${w.mannequin ? ' · манекен' : ''}<small>${fdate(w.created_at)}${w.lesson_title ? ' · ' + esc(w.lesson_title) : ''}${w.self_note ? ' · ' + esc(w.self_note.slice(0, 60)) : ''}</small></div>
   ${w.status === 'new' ? `<div class="st play">${svg('play')}</div>` : w.verdict === 'redo' ? '<span class="chip dark">доделать</span>' : `<div class="st done">${svg('check')}</div>`}</a>`;
}
function stageText(s) {
  if (s.day && s.day >= 1) return 'стажировка, день ' + s.day + ' · сдано ' + s.req.done + ' из ' + s.req.total;
  if (s.start_date) return 'практика, стажировка с ' + fdate(s.start_date);
  return 'теория ' + s.theory.done + ' из ' + s.theory.total;
}
function attention(s) {
  const out = [], since = s.last_seen ? Math.floor((Date.now() - new Date(s.last_seen.replace(' ', 'T') + 'Z')) / 864e5) : null;
  if (s.waiting) out.push('ждёт проверки: ' + s.waiting);
  const redo = (s.req.sections || []).flatMap(x => x.items).filter(x => x.status === 'redo').length;
  if (redo) out.push('на доработке: ' + redo);
  if (s.day >= 1 && (since === null || since >= 5)) out.push(since === null ? 'не заходила' : 'не заходит ' + since + ' дн.');
  if (s.day >= 1 && !s.req.complete && s.req.days_left != null && s.req.days_left <= 14) out.push(s.req.days_left < 0 ? 'срок закончился' : 'до конца срока ' + s.req.days_left + ' дн.');
  return out;
}
async function viewAdminWork(id) {
  await loadMe();
  const w = await api('/api/km/work/' + id);
  const tags = {}; (w.review_tags || []).forEach(t => tags[t.tag] = t.verdict);
  let PH = []; try { PH = await api('/api/km/admin/phrases'); } catch (e) {}
  let voice = w.review_voice || '', rec = null, chunks = [], t0 = 0, timer = null;
  const kindName = KIND;
  const draw = () => {
    shell('#/admin', `${topbar('#/admin')}
     <div class="lbl" style="margin-top:14px">${esc((w.student || {}).name || '')}${w.student_day ? ' · день ' + w.student_day : ''} · ${kindName[w.kind]} № ${w.number}</div>
     <div class="caps" style="font-size:30px;margin-top:10px">${w.kind === 'question' ? 'Вопрос' : 'Проверка'}${w.effect || w.volume ? ' · ' + esc(w.effect || w.volume) : ''}</div>
     ${w.mannequin ? '<div class="small">На манекене</div>' : ''}${w.status === 'auto' ? '<div class="small">Засчитано автоматически. Можно вернуть на доработку.</div>' : ''}${w.verdict ? `<div class="small">Сейчас: ${w.verdict === 'redo' ? 'на доработке' : 'принято'}</div>` : ''}
     ${w.lesson_title ? `<div class="scrp" style="font-size:22px;margin-top:-4px">${esc(w.lesson_title)}</div>` : ''}
     <div class="desk2" style="margin-top:12px"><div>
      ${w.photo_urls.length ? mediaHtml(w.photo_urls) : ''}
      ${w.self_note ? `<div class="card" style="padding:14px 16px;margin-top:12px"><div class="lbl">${w.kind === 'question' ? 'Вопрос' : 'Её разбор'}</div><div class="p" style="margin-top:6px;white-space:pre-line">${esc(w.self_note)}</div></div>` : ''}
      ${(w.self_tags || []).length ? `<div class="small" style="margin-top:10px">Отметила сама: ${esc(w.self_tags.join(', '))}</div>` : ''}
     </div><div>
      ${w.kind !== 'question' ? `<div class="sec" style="margin-top:0"><span class="lbl">Ошибки</span><div class="small" style="margin-bottom:10px">Отметьте, что видите. По каждой ошибке ученице откроется тренажёр.</div>
       <div class="tags">${ME.tags.map(t => `<button class="tg ${tags[t] ? 'on' : ''}" data-tag="${t}">${t}</button>`).join('')}</div></div>` : ''}
      <div class="sec"><span class="lbl">Голосовое</span>
       <div class="card rec ${rec ? 'on' : ''}"><button class="dot" id="rb">${svg(rec ? 'stop' : 'mic')}</button><div class="grow small" id="rt">${rec ? 'Запись… нажмите, чтобы остановить' : voice ? 'Голосовое записано' : 'Нажмите и говорите'}</div>${voice && !rec ? '<button class="link" id="rd">Удалить</button>' : ''}</div>
       ${voice && !rec ? `<audio controls src="/api/km/media/${esc(voice.slice(8))}" style="margin-top:10px"></audio>` : ''}</div>
      <div class="sec"><span class="lbl">Текст</span><textarea class="field" id="rtx" placeholder="Коротко, что получилось и что тренировать">${esc(w.review_text || '')}</textarea>
       <div class="phr">${PH.map((p, i) => `<span class="ph1"><button class="tg" data-ph="${i}">${esc(p)}</button><button class="phx" data-phx="${i}" aria-label="Убрать">×</button></span>`).join('')}</div>
       <button class="link" id="phs" style="margin-top:8px">Сохранить текст как готовую фразу</button></div>
      ${w.kind === 'question' ? `<button class="btn" id="rs" data-v="">${w.status === 'reviewed' ? 'Обновить ответ' : 'Ответить'}</button>`
       : `${w.kind === 'work' && ['Классика', '2D', '3D'].includes(w.effect) && !w.mannequin ? `<label class="speedok"><input type="checkbox" id="spd" ${w.speed_ok ? 'checked' : ''}><span class="p">Время в норме (${w.effect === 'Классика' ? 'классика до 3:00' : 'объём до 3:30'})<small class="small" style="display:block">Засчитается скорость, если нажмёте «Принято»</small></span></label>` : ''}
          <div class="row2" style="margin-top:14px"><button class="btn" id="rs" data-v="accepted">Принято</button><button class="btn ghostb" id="rr" data-v="redo">На доработку</button></div>
          <div class="small" style="margin-top:8px">«На доработку»: ученица увидит ваш комментарий и сдаст заново. В зачёт идёт только принятое.</div>`}
     </div></div>`, { narrow: true });
    $app.querySelectorAll('[data-lb]').forEach(i => i.onclick = () => lightbox(i.src));
    $app.querySelectorAll('[data-tag]').forEach(b => b.onclick = () => { const t = b.dataset.tag; if (tags[t]) delete tags[t]; else tags[t] = 'added'; keepText(); draw(); });
    $app.querySelectorAll('[data-ph]').forEach(b => b.onclick = () => { const t = document.getElementById('rtx'); const p = PH[+b.dataset.ph]; t.value = t.value.trim() ? t.value.trim() + (/[.!?]$/.test(t.value.trim()) ? ' ' : '. ') + p : p; t.focus(); });
    const savePH = async () => { keepText(); await api('/api/km/admin/phrases', { body: { phrases: PH } }); draw(); };
    $app.querySelectorAll('[data-phx]').forEach(b => b.onclick = () => { if (!confirm('Убрать эту фразу из готовых?')) return; PH.splice(+b.dataset.phx, 1); savePH(); });
    document.getElementById('phs').onclick = () => { const v = document.getElementById('rtx').value.trim(); if (!v) return toast('Сначала напишите текст'); if (PH.includes(v)) return toast('Такая фраза уже есть'); PH.push(v); savePH().then(() => toast('Фраза сохранена')); };
    const rd = document.getElementById('rd'); if (rd) rd.onclick = () => { voice = ''; keepText(); draw(); };
    document.getElementById('rb').onclick = async () => {
      if (rec) { rec.stop(); return; }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
        rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); chunks = []; keepText();
        rec.ondataavailable = e => e.data.size && chunks.push(e.data);
        rec.onstop = async () => {
          stream.getTracks().forEach(t => t.stop()); clearInterval(timer);
          const type = rec.mimeType || mime || 'audio/webm'; const blob = new Blob(chunks, { type }); rec = null;
          document.getElementById('rt').textContent = 'Сохраняю…';
          try { const r = await upload(blob, 'voice.' + (type.includes('mp4') ? 'm4a' : 'webm'), true); voice = r.file_id; } catch (e) { toast(e.message); }
          keepText(); draw();
        };
        rec.start(); t0 = Date.now(); draw();
        timer = setInterval(() => { const el = document.getElementById('rt'); if (el) el.textContent = 'Запись ' + Math.floor((Date.now() - t0) / 60000) + ':' + String(Math.floor((Date.now() - t0) / 1000) % 60).padStart(2, '0') + ' · нажмите, чтобы остановить'; }, 500);
      } catch (e) { toast('Нет доступа к микрофону'); }
    };
    const send = async e => {
      if (rec) return toast('Сначала остановите запись');
      keepText(); const v = e.target.dataset.v; const spd = document.getElementById('spd'); if (spd) w.speed_ok = spd.checked ? 1 : 0;
      if (v === 'redo' && !(w.review_text || '').trim() && !voice) return toast('Напишите или наговорите, что исправить');
      e.target.disabled = true;
      try {
        await api('/api/km/admin/review', { body: { id: w.id, verdict: v || null, speed_ok: !!w.speed_ok, text: w.review_text || '', voice, tags: Object.entries(tags).map(([tag, verdict]) => ({ tag, verdict })) } });
        toast(v === 'redo' ? 'Вернули на доработку' : v === 'accepted' ? 'Принято' : 'Ответ отправлен'); go('#/admin');
      } catch (er) { toast(er.message); e.target.disabled = false; }
    };
    document.getElementById('rs').onclick = send; const rr = document.getElementById('rr'); if (rr) rr.onclick = send;
  };
  const keepText = () => { const t = document.getElementById('rtx'); if (t) w.review_text = t.value; const sp = document.getElementById('spd'); if (sp) w.speed_ok = sp.checked ? 1 : 0; };
  draw();
}
let STAB = 'lessons';
async function viewAdminStudent(id) {
  await loadMe();
  if (id === 'new') STAB = 'data';
  const D = id === 'new' ? null : await api('/api/km/admin/student/' + id);
  const s = D ? D.account : { name: '', email: '', start_date: '', note: '', course: 'vip' };
  const R = D ? D.reqs : null;
  const link = s.invite_token ? (/\.up\.railway\.app$/.test(location.hostname) ? 'https://academy.anyakay.pl' : location.origin) + '/app/?invite=' + s.invite_token : '';
  const pct = R && R.total ? Math.round(R.done / R.total * 100) : 0;
  const stage = !D ? '' : s.stage === 'internship' ? 'Стажировка · день ' + s.day + ' из 60' : s.stage === 'practice' ? 'Практика · стажировка с ' + fdate(s.start_date) : 'Теория · ' + s.theory.done + ' из ' + s.theory.total + ' уроков';
  const HW = { done: 'домашка принята', pending: 'домашка на проверке', redo: 'домашка на доработке', todo: 'домашка не сдана' };
  const lessonLine = l => {
    const st = l.state === 'done' ? ['done', 'check', 'пройден'] : l.state === 'open' ? ['play', 'play', 'открыт'] : ['lock', 'lock', 'закрыт'];
    const bits = [st[2], l.hw ? HW[l.hw] : '', l.watched ? 'видео просмотрено' : l.position_sec ? 'видео до ' + Math.floor(l.position_sec / 60) + ' мин' : ''].filter(Boolean);
    return `<div class="row ${l.state === 'locked' ? 'dim' : ''}"><div class="st ${st[0]}">${svg(st[1])}</div>
      <${l.hw_id ? `a href="#/admin/work/${l.hw_id}"` : 'div'} class="tt">${esc(l.title)}<small>${esc(bits.join(' · '))}${l.access !== 'auto' ? ` · <b style="color:var(--bd);font-weight:600">${l.access === 'open' ? 'открыли вручную' : 'закрыли вручную'}</b>` : ''}</small></${l.hw_id ? 'a' : 'div'}>
      <select class="acs ${esc(l.access || 'auto')}" data-acc="${l.id}" aria-label="Доступ">${[['auto', 'По порядку'], ['open', 'Открыть'], ['closed', 'Закрыть']].map(([k, t]) => `<option value="${k}" ${l.access === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
  };
  const tabs = [['lessons', 'Уроки'], ['hw', 'Домашки'], ['q', 'Вопросы' + (D && D.questions.length ? ' · ' + D.questions.length : '')], ['data', 'Данные']];
  const body = !D || STAB === 'data' ? '' : STAB === 'lessons'
    ? `<div class="small" style="margin:12px 4px 0">«По порядку»: урок откроется, когда она сдаст предыдущую домашку. «Открыть» и «Закрыть» работают только для этой ученицы.</div>
       ${D.blocks.map(b => `<div class="sec"><div class="sech"><span class="lbl">${esc(b.title)}</span><span class="lbl">${b.lessons.filter(l => l.state === 'done').length} / ${b.lessons.length}</span></div>${b.lessons.map(lessonLine).join('')}</div>`).join('')}
       ${D.drills.length ? `<div class="sec"><span class="lbl">Тренажёры, которые вы ей открыли</span>${D.drills.map(d => `<div class="row"><div class="tt">${esc(d.title)}<small>${fdate(d.created_at)}</small></div></div>`).join('')}</div>` : ''}`
    : STAB === 'hw'
    ? R.sections.map(sec => `<div class="sec"><div class="sech"><span class="lbl">${esc(sec.title)}</span><span class="lbl">${sec.items.filter(x => x.status === 'done').length} / ${sec.items.length}</span></div>
       ${sec.items.map(it => { const stt = STATUS[it.status] || ['', '']; return `<${it.sub_id ? `a href="#/admin/work/${it.sub_id}"` : 'div'} class="row req ${it.status}"><div class="st ${it.status === 'done' ? 'done' : it.status === 'locked' ? 'lock' : it.status === 'redo' ? 'redo' : 'todo'}">${it.status === 'done' ? svg('check') : it.status === 'locked' ? svg('lock') : it.status === 'redo' ? svg('back') : ''}</div>
        <div class="tt">${esc(it.title)}${it.note && it.status !== 'locked' ? `<small>${esc(it.note)}</small>` : ''}</div>${stt[0] ? `<span class="chip ${stt[1]}">${it.status === 'pending' ? 'проверить' : stt[0]}</span>` : '<span class="chip soft">закрыта</span>'}</${it.sub_id ? 'a' : 'div'}>`; }).join('')}</div>`).join('')
      + (D.works.length ? `<details class="sec hist"><summary class="lbl">Всё, что она присылала · ${D.works.length}</summary>${D.works.map(admItem).join('')}</details>` : '')
    : D.questions.length ? `<div class="sec">${D.questions.map(admItem).join('')}</div>` : '<div class="sec"><div class="card" style="padding:18px"><div class="p">Вопросов пока не было.</div></div></div>';
  shell('#/admin', `${topbar('#/admin')}<div class="hello"><div class="scrp">${id === 'new' ? 'новая' : 'ученица'}</div><div class="caps">${esc(s.name || 'Ученица')}</div></div>
   ${D ? `<div class="card" style="padding:18px;margin-top:14px"><div class="sech"><span class="lbl">${esc(R.course_label)}</span><span class="lbl">${s.last_seen ? 'была ' + fdate(s.last_seen) : 'ещё не входила'}</span></div>
     <div style="font:500 16px Manrope;color:var(--bd);margin-top:10px">${esc(stage)}</div>
     <div class="kk-row">${s.keys.map(k => `<span class="kk2 ${k.state}"><img src="${APP}img/key.png" alt="">${esc(k.name)}</span>`).join('')}</div>
     ${s.start_date ? `<div class="daynum" style="margin-top:12px"><b>${R.done}</b><span> из ${R.total} домашек принято</span></div><div class="bar" style="margin-top:10px"><i style="width:${pct}%"></i></div>
     <div class="small" style="margin-top:8px">${R.complete ? 'Всё принято, сертификат можно выдавать' : 'Сдать до ' + fdate(R.end_date) + (s.extend_days ? ' (продлено на ' + s.extend_days + ' дн.)' : '')}</div>` : ''}
     ${s.goal ? `<div class="small" style="margin-top:10px"><b style="color:var(--bd);font-weight:500">Цель:</b> ${esc(s.goal)}</div>` : ''}
     ${D.tools ? (() => { const c = D.tools, m = D.tools; return `<div class="small" style="margin-top:10px"><b style="color:var(--bd);font-weight:500">Калькулятор:</b> ${c.cost != null ? `себестоимость ${esc(c.volume || '')} ${zl(c.cost)}${c.price ? ', цена ' + zl(c.price) : ''}` : 'себестоимость не считала'}${m.entries ? ` · чистыми ${zl(m.net)} (пришло ${zl(m.in)}, ушло ${zl(m.out)})` : ''} · обновлено ${fdate(D.tools.updated_at)}</div>`; })() : ''}</div>
    <div class="seg" style="margin-top:16px">${tabs.map(([k, t]) => `<button data-st="${k}" class="${STAB === k ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}
   ${body}
   ${!D || STAB === 'data' ? `<form id="sf" class="sec">
    <div class="form-row"><label class="lbl">Имя и фамилия</label><input class="field sm" name="name" value="${esc(s.name)}" required></div>
    <div class="form-row"><label class="lbl">Почта</label><input class="field sm" name="email" type="email" value="${esc(s.email || '')}"></div>
    <div class="form-row"><label class="lbl">Курс</label><div class="seg" style="margin-top:6px">${[['basic', 'BASIC · 3 дня'], ['vip', 'VIP · 6 дней']].map(([k, t]) => `<button type="button" data-course="${k}" class="${(s.course || 'vip') === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <div class="form-row"><label class="lbl">Старт стажировки (первый день после практики)</label><input class="field sm" name="start_date" type="date" value="${esc(s.start_date || '')}"></div>
    ${id === 'new' ? `<div class="form-row"><label class="lbl">Telegram ID (если проходила теорию в Телеграме)</label><input class="field sm" name="tg_user_id" inputmode="numeric" placeholder="необязательно"></div>` : ''}
    <div class="form-row"><label class="lbl">Заметка для себя</label><textarea class="field" name="note">${esc(s.note || '')}</textarea></div>
    <button class="btn">${id === 'new' ? 'Добавить' : 'Сохранить'}</button></form>
   ${link ? `<div class="sec"><span class="lbl">Вход для ученицы</span>
     <div class="card copy"><div class="grow">${esc(link)}</div><button class="link" data-copy="${esc(link)}">Копировать</button></div>
     <div class="small" style="margin:8px 4px 0">Отправьте ссылку ученице: она откроет её и сразу войдёт. Ссылка срабатывает один раз, потом здесь появится новая. С другого устройства вход по почте и коду: <b style="color:var(--bd)">${esc(s.login_code)}</b></div>
     <button class="btn ghostb sm" id="nc" style="margin-top:12px">Новый код и ссылка</button></div>
    <div class="sec card" style="padding:16px 18px"><label style="display:flex;gap:12px;align-items:center"><input type="checkbox" id="th" ${s.theory_done ? 'checked' : ''}><span class="p">Теория пройдена (ключ «Теория»)</span></label></div>
    ${R && s.start_date ? '<button class="btn ghostb sm sec" id="ext">Продлить срок</button>' : ''}
    <div class="sec row2"><button class="btn ghostb sm" id="arc">${s.archived ? 'Вернуть из архива' : 'В архив'}</button><button class="btn ghostb sm" id="del">Удалить ученицу</button></div>` : ''}` : ''}`, { narrow: true });
  $app.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { STAB = b.dataset.st; viewAdminStudent(id); });
  $app.querySelectorAll('[data-acc]').forEach(sel => sel.onchange = async () => { await api('/api/km/admin/student/access', { body: { id: s.id, lesson_id: +sel.dataset.acc, mode: sel.value } }); toast(sel.value === 'open' ? 'Урок открыт для неё' : sel.value === 'closed' ? 'Урок закрыт для неё' : 'Урок снова по порядку'); viewAdminStudent(id); });
  $app.querySelectorAll('[data-course]').forEach(b => b.onclick = () => { s.course = b.dataset.course; $app.querySelectorAll('[data-course]').forEach(x => x.classList.toggle('on', x === b)); });
  const ex = document.getElementById('ext'); if (ex) ex.onclick = () => sheet(`<div class="lbl">Стажировка</div><div class="caps" style="font-size:30px;margin-top:10px">Продлить срок</div>
     <div class="p" style="margin:12px 0 16px">Сейчас сдать до ${fdate(R.end_date)}. На сколько продлить?</div>
     ${[[7, 'На 1 неделю'], [14, 'На 2 недели'], [30, 'На месяц']].map(([d, t]) => `<button class="btn ghostb" data-d="${d}" style="margin-bottom:8px">${t}</button>`).join('')}
     ${s.extend_days ? '<button class="link" data-d="-7" style="margin-top:8px">Убрать неделю продления</button>' : ''}`, (el, close) => {
     el.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => { await api('/api/km/admin/student/extend', { body: { id: s.id, days: +b.dataset.d } }); close(); toast('Срок изменён'); viewAdminStudent(id); });
   });
  const sf = document.getElementById('sf');
  if (sf) sf.onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    try {
      const r = await api('/api/km/admin/student/save', { body: { id: id === 'new' ? 0 : +id, course: s.course || 'vip', name: f.name.value, email: f.email.value, start_date: f.start_date.value, note: f.note.value, tg_user_id: f.tg_user_id ? f.tg_user_id.value : '' } });
      toast('Сохранено'); if (id === 'new') { STAB = 'data'; go('#/admin/student/' + r.id); } else viewAdminStudent(r.id);
    } catch (er) { toast(er.message); }
  };
  $app.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Ссылка скопирована'); } catch (e) { toast('Не получилось скопировать'); } });
  const th = document.getElementById('th'); if (th) th.onchange = () => api('/api/km/admin/student/flags', { body: { id: s.id, theory_done: th.checked } }).then(() => toast('Сохранено'));
  const arc = document.getElementById('arc'); if (arc) arc.onclick = async () => { await api('/api/km/admin/student/flags', { body: { id: s.id, archived: !s.archived } }); toast(s.archived ? 'Вернули из архива' : 'Перенесли в архив'); ATAB = 'students'; go('#/admin'); };
  const del = document.getElementById('del'); if (del) del.onclick = async () => { if (!confirm('Удалить ученицу и все её работы? Это нельзя отменить.')) return; await api('/api/km/admin/student/delete', { body: { id: s.id } }); toast('Ученица удалена'); ATAB = 'students'; go('#/admin'); };
  const nc = document.getElementById('nc'); if (nc) nc.onclick = async () => { if (!confirm('Старая ссылка и код перестанут работать. Продолжить?')) return; await api('/api/km/admin/student/flags', { body: { id: s.id, new_code: true } }); viewAdminStudent(s.id); };
}
async function viewAdminBlock(id) {
  await loadMe();
  const bl = await api('/api/km/admin/content');
  const b = bl.find(x => x.id === +id) || { id: 0, title: '', subtitle: '', description: '', cover: '', published: 1, lessons: [] };
  const st = { cover: b.cover, src: b.id ? cov(b) : '' };
  const draw = () => {
    shell('#/admin', `${topbar('#/admin')}<div class="hello"><div class="scrp">блок</div><div class="caps" style="font-size:32px">${esc(b.title || 'Новый блок')}</div></div>
     <form id="bf" class="sec">
      <div class="form-row"><label class="lbl">Обложка</label>${st.src ? `<img src="${esc(st.src)}" class="bprev" alt="">` : ''}
       <label class="pill ghostp" style="display:inline-flex;cursor:pointer">${st.src ? 'Заменить картинку' : 'Загрузить картинку'}<input type="file" accept="image/*" id="bc" hidden></label><div class="small" id="bcs" style="margin-top:6px">Лучше вертикальная, главное в верхней части.</div></div>
      <div class="form-row"><label class="lbl">Название</label><input class="field sm" name="title" value="${esc(b.title)}" required></div>
      <div class="form-row"><label class="lbl">Подпись под названием</label><input class="field sm" name="subtitle" value="${esc(b.subtitle || '')}"></div>
      <div class="form-row"><label class="lbl">Описание на странице блока</label><textarea class="field" name="description">${esc(b.description || '')}</textarea></div>
      <div class="form-row"><label style="display:flex;gap:10px;align-items:center"><input type="checkbox" name="published" ${b.published ? 'checked' : ''}><span class="p">Показывать ученицам</span></label></div>
      <button class="btn">Сохранить блок</button></form>
     ${b.id ? `<div class="sec"><span class="lbl">Уроки в блоке: ${b.lessons.length}</span><a class="link" href="#/admin/lesson/new?block=${b.id}" style="display:block;margin-top:8px">+ Добавить урок</a></div>
      <button class="btn ghostb sec" id="bd">Удалить блок${b.lessons.length ? ' вместе с уроками' : ''}</button>` : ''}`, { narrow: true });
    document.getElementById('bc').onchange = async e => {
      const file = e.target.files[0]; if (!file) return; document.getElementById('bcs').textContent = 'Загружаю…';
      try { const r = await upload(await compressImage(file), 'cover.jpg', true); st.cover = r.file_id; st.src = r.url || URL.createObjectURL(file); keep(); draw(); toast('Картинка загружена, сохраните блок'); } catch (er) { document.getElementById('bcs').textContent = er.message; }
    };
    const f = document.getElementById('bf');
    const keep = () => { b.title = f.title.value; b.subtitle = f.subtitle.value; b.description = f.description.value; b.published = f.published.checked ? 1 : 0; };
    f.onsubmit = async e => {
      e.preventDefault(); keep();
      try { const r = await api('/api/km/admin/block/save', { body: { id: b.id, title: b.title, subtitle: b.subtitle, description: b.description, cover: st.cover || '', order_num: b.order_num || 0, published: !!b.published } }); toast('Блок сохранён'); ATAB = 'content'; if (!b.id) go('#/admin'); else go('#/admin'); } catch (er) { toast(er.message); }
    };
    const bd = document.getElementById('bd'); if (bd) bd.onclick = async () => { if (!confirm(b.lessons.length ? 'Удалить блок и все его уроки? Это нельзя отменить.' : 'Удалить блок?')) return; await api('/api/km/admin/block/delete', { body: { id: b.id } }); ATAB = 'content'; go('#/admin'); };
  };
  draw();
}
async function viewAdminLesson(id, q) {
  await loadMe();
  const bl = await api('/api/km/admin/content');
  let l = null; bl.forEach(b => b.lessons.forEach(x => { if (x.id === +id) l = x; }));
  if (!l) l = { id: 0, block_id: +(q.get('block') || bl[0].id), title: '', subtitle: '', unlock_day: 1, order_num: ((bl.find(b => b.id === +(q.get('block'))) || bl[0]).lessons.length + 1), published: 1, task_required: 1, materials: [] };
  shell('#/admin', `${topbar('#/admin')}<div class="hello"><div class="scrp">урок</div><div class="caps" style="font-size:32px">${esc(l.title || 'Новый урок')}</div></div>
   <form id="lf" class="sec">
    <div class="form-row"><label class="lbl">Блок</label><select class="field sm" name="block_id">${bl.map(b => `<option value="${b.id}" ${b.id === l.block_id ? 'selected' : ''}>${esc(b.title)} ${esc(b.subtitle || '')}</option>`).join('')}</select></div>
    <div class="row2"><div class="form-row grow"><label class="lbl">Название</label><input class="field sm" name="title" value="${esc(l.title)}" required></div><div class="form-row" style="width:90px"><label class="lbl">№</label><input class="field sm" name="order_num" inputmode="numeric" value="${esc(l.order_num)}"></div></div>
    <div class="form-row"><label class="lbl">Подзаголовок</label><input class="field sm" name="subtitle" value="${esc(l.subtitle || '')}"></div>
    <input type="hidden" name="unlock_day" value="${esc(l.unlock_day || 1)}"><div class="row2"><div class="form-row grow"><label class="lbl">Минут</label><input class="field sm" name="duration_min" inputmode="numeric" value="${esc(l.duration_min || '')}"></div></div>
    <div class="form-row"><label class="lbl">Видео: ссылка YouTube</label><input class="field sm" name="video_url" value="${esc(l.video_url || '')}" placeholder="https://youtu.be/…"></div>
    <div class="form-row"><label class="lbl">Или загрузить видеофайл</label><input type="file" accept="video/*" id="vf"><div class="small" id="vfs">${l.video_file ? 'Файл загружен' : ''}</div><input type="hidden" name="video_file" value="${esc(l.video_file || '')}"></div>
    <div class="form-row"><label class="lbl">Задание</label><textarea class="field" name="task">${esc(l.task || '')}</textarea></div>
    <div class="form-row"><label style="display:flex;gap:10px;align-items:center"><input type="checkbox" name="task_required" ${l.task_required ? 'checked' : ''}><span class="p">Задание обязательное</span></label>
     <label style="display:flex;gap:10px;align-items:center;margin-top:10px"><input type="checkbox" name="task_check" ${l.task_check ? 'checked' : ''}><span class="p">Проверяю сама (иначе засчитывается сразу после отправки)</span></label></div>
    <div class="form-row"><label class="lbl">Тренажёр для ошибки</label><select class="field sm" name="drill_tag"><option value="">Нет, обычный урок</option>${ME.tags.map(t => `<option ${l.drill_tag === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="form-row"><label class="lbl">Конспект</label><div class="small" style="margin-bottom:8px">«## Заголовок» с новой строки, «• пункт» для списка, «> вывод» для главной мысли.</div><textarea class="field" name="konspekt" style="min-height:220px">${esc(l.konspekt || '')}</textarea>
     <button type="button" class="link" id="kp" style="margin-top:8px">Как увидит ученица</button></div>
    <div class="form-row"><label style="display:flex;gap:10px;align-items:center"><input type="checkbox" name="published" ${l.published ? 'checked' : ''}><span class="p">Показывать ученицам</span></label></div>
    <button class="btn">Сохранить урок</button></form>
   ${l.id ? `<div class="sec"><span class="lbl">Материалы</span><div class="small" style="margin-bottom:10px">Нажмите на название, чтобы изменить подпись. Стрелки меняют порядок.</div>${l.materials.map(m => `<div class="card doc"><div class="ic" data-ext="${esc(((m.url || m.file_id || '').split('.').pop() || '').slice(0, 4).toUpperCase())}"></div><button class="grow tt0" data-em="${m.id}">${esc(m.caption)}${m.note ? `<small>${esc(m.note)}</small>` : ''}</button>${arrows('material', m.id)}</div>`).join('')}
     <div class="card" style="padding:14px"><input class="field sm" id="mc" placeholder="Название материала"><input class="field sm" id="mu" placeholder="Ссылка (или выберите файл ниже)"><input type="file" id="mf"><button class="btn sm" id="ma" style="margin-top:10px">Добавить материал</button></div></div>
     <button class="btn ghostb sec" id="ld">Удалить урок</button>` : ''}`, { narrow: true });
  const f = document.getElementById('lf');
  document.getElementById('kp').onclick = () => sheet(`<div class="lbl">Конспект</div><div class="caps" style="font-size:24px;margin:6px 0 14px">${esc(f.title.value)}</div><div class="kon">${konHtml(f.konspekt.value) || '<div class="small">Конспект пока пустой</div>'}</div>`);
  document.getElementById('vf').onchange = async e => {
    const file = e.target.files[0]; if (!file) return; const s = document.getElementById('vfs'); s.textContent = 'Загружаю… не закрывайте страницу';
    try { const r = await upload(file, file.name, true); f.video_file.value = r.file_id; s.textContent = 'Видео загружено, не забудьте сохранить урок'; } catch (er) { s.textContent = er.message; }
  };
  f.onsubmit = async e => {
    e.preventDefault();
    const body = { id: l.id, block_id: f.block_id.value, title: f.title.value, order_num: f.order_num.value, subtitle: f.subtitle.value, unlock_day: f.unlock_day.value, duration_min: f.duration_min.value,
      video_url: f.video_url.value, video_file: f.video_file.value, task: f.task.value, task_required: f.task_required.checked, task_check: f.task_check.checked, drill_tag: f.drill_tag.value, konspekt: f.konspekt.value, published: f.published.checked };
    try { const r = await api('/api/km/admin/lesson/save', { body }); toast('Урок сохранён'); if (!l.id) go('#/admin/lesson/' + r.id); } catch (er) { toast(er.message); }
  };
  if (l.id) {
    document.getElementById('ma').onclick = async () => {
      const cap = document.getElementById('mc').value.trim(), url = document.getElementById('mu').value.trim(), file = document.getElementById('mf').files[0];
      if (!cap) return toast('Напишите название'); let fid = '';
      if (file) { try { fid = (await upload(file, file.name, true)).file_id; } catch (er) { return toast(er.message); } }
      if (!fid && !url) return toast('Добавьте ссылку или файл');
      await api('/api/km/admin/material/save', { body: { lesson_id: l.id, caption: cap, url, file_id: fid, order_num: l.materials.length + 1 } }); toast('Материал добавлен'); viewAdminLesson(l.id, q);
    };
    $app.querySelectorAll('[data-em]').forEach(b => b.onclick = () => {
      const m = l.materials.find(x => x.id === +b.dataset.em);
      sheet(`<div class="caps" style="font-size:24px">Материал</div>
       <div class="form-row"><label class="lbl">Название</label><input class="field sm" id="ec" value="${esc(m.caption)}"></div>
       <div class="form-row"><label class="lbl">Пояснение (по желанию)</label><input class="field sm" id="en" value="${esc(m.note || '')}" placeholder="Например: распечатать и дать клиентке"></div>
       <button class="btn" id="es">Сохранить</button><button class="btn ghostb" id="ex" style="margin-top:10px">Удалить материал</button>`, (el, close) => {
        el.querySelector('#es').onclick = async () => { await api('/api/km/admin/material/save', { body: { ...m, caption: el.querySelector('#ec').value, note: el.querySelector('#en').value } }); close(); toast('Сохранено'); viewAdminLesson(l.id, q); };
        el.querySelector('#ex').onclick = async () => { if (!confirm('Удалить материал?')) return; await api('/api/km/admin/material/delete', { body: { id: m.id } }); close(); viewAdminLesson(l.id, q); };
      });
    });
    $app.querySelectorAll('[data-mv]').forEach(b => b.onclick = async () => { const [what, id, dir] = b.dataset.mv.split(':'); await api('/api/km/admin/move', { body: { what, id: +id, dir } }); viewAdminLesson(l.id, q); });
    document.getElementById('ld').onclick = async () => { if (!confirm('Удалить урок совсем? Сданные к нему домашки пропадут из списков. Если урок просто не нужен сейчас, лучше снимите галочку «Показывать ученицам».')) return; await api('/api/km/admin/lesson/delete', { body: { id: l.id } }); ATAB = 'content'; go('#/admin'); };
  }
}

/* ---------- router ---------- */
async function route() {
  document.querySelectorAll('.veil').forEach(v => v.remove()); LANG_GROUPS = [];
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const q = new URLSearchParams(qs || '');
  if (!localStorage.getItem(TK)) return viewLogin();
  if (path === '/login') { localStorage.removeItem(TK); return viewLogin(); }
  const m = (re) => path.match(re);
  try {
    let x;
    if (path === '/' || path === '') return await viewHome();
    if (path === '/lessons') return await viewLessons();
    if ((x = m(/^\/block\/(\d+)$/))) return await viewBlock(x[1]);
    if ((x = m(/^\/lesson\/(\d+)$/))) return await viewLesson(x[1], q);
    if ((x = m(/^\/theory\/(\d+)$/))) return await viewTheory(x[1]);
    if (path === '/final') return await viewFinal();
    if (path === '/works' || path === '/tasks') return await viewTasks();
    if (path === '/report') return await viewReport(q);
    if ((x = m(/^\/work\/(\d+)$/))) return await viewWork(x[1]);
    if (path === '/ask') return await viewAsk();
    if (path === '/me') return await viewMe();
    if (path === '/doc') return await viewDoc(q);
    if (path === '/admin') return await viewAdmin();
    if ((x = m(/^\/admin\/work\/(\d+)$/))) return await viewAdminWork(x[1]);
    if ((x = m(/^\/admin\/student\/(new|\d+)$/))) return await viewAdminStudent(x[1]);
    if ((x = m(/^\/admin\/lesson\/(new|\d+)$/))) return await viewAdminLesson(x[1], q);
    if ((x = m(/^\/admin\/block\/(new|\d+)$/))) return await viewAdminBlock(x[1]);
    go('#/');
  } catch (e) {
    if (e.message === 'auth') return;
    $app.innerHTML = `<main class="main"><div class="card empty" style="margin-top:40px"><div class="caps" style="font-size:26px">Не получилось загрузить</div><div class="p" style="margin:10px 0 18px">${esc(e.message)}</div><button class="btn" onclick="location.reload()">Попробовать снова</button></div></main>`;
  }
}

async function boot() {
  const u = new URL(location.href), inv = u.searchParams.get('invite');
  if (inv) {
    try { const r = await api('/api/km/login', { body: { invite: inv } }); localStorage.setItem(TK, r.token); }
    catch (e) { history.replaceState(null, '', '/app/'); return viewLogin(e.message); }
    history.replaceState(null, '', '/app/#/');
  }
  window.addEventListener('hashchange', route);
  route();
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch(() => {}));
boot();
})();
