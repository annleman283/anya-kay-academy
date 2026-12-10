/* KEY MASTER web app. Vanilla JS, hash router. */
(function () {
'use strict';
const $app = document.getElementById('app');
const TK = 'km_token';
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
  share: '<path d="M12 3v12M7.5 7.5L12 3l4.5 4.5M5 12v8h14v-8"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
};
const svg = (k, vb) => `<svg viewBox="${vb || (['check','lock','play','clock'].includes(k) ? '0 0 16 16' : '0 0 24 24')}">${ICON[k]}</svg>`;

async function api(path, opt = {}) {
  const h = Object.assign({}, opt.headers || {});
  const t = localStorage.getItem(TK); if (t) h['X-KM-Token'] = t;
  let body = opt.body;
  if (body && !(body instanceof Blob) && typeof body !== 'string') { body = JSON.stringify(body); h['Content-Type'] = 'application/json'; }
  const r = await fetch(path, { method: opt.method || (body ? 'POST' : 'GET'), headers: h, body });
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
  const items = [['#/', 'home', 'Мой путь'], ['#/lessons', 'les', 'Уроки'], ['#/tasks', 'doc', 'Задания'], ['#/ask', 'q', 'Вопрос']];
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
  window.scrollTo(0, 0);
}
function sideProgress() {
  const d = ME.day, P = ME.program_days;
  const line = d && d >= 1 ? `Стажировка · день ${Math.min(d, P)} из ${P}` : ME.account.start_date ? `Стажировка с ${fdate(ME.account.start_date)}` : 'Теория';
  const pct = d && d >= 1 ? Math.min(100, Math.round(d / P * 100)) : (ME.theory.total ? Math.round(ME.theory.done / ME.theory.total * 100) : 0);
  return `<div class="lbl">Ваш путь</div><div class="keys" data-keys style="gap:8px;cursor:pointer" title="Четыре ключа">${ME.keys.map(k => `<div class="k ${k.state}" style="height:50px" title="${esc(k.name)}"><img src="/app/img/key.png" style="height:12px" alt=""></div>`).join('')}</div>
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
   <div class="pic"><img class="anya" src="/app/img/anya-cut8.webp" alt=""></div>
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
   <img class="hide-m hero-cut" src="/app/img/anya-cut8.webp" alt="">
   <div class="hero"><div class="hello"><div class="scrp">${greeting()}</div><div class="caps">${esc(first)}</div>
    <div class="p hide-m" style="margin-top:14px">${homeLine()}</div></div>
   ${STAGE !== ME.stage ? `<button class="pill ghostp" data-st="${ME.stage}" style="margin-top:16px">← ${ME.stage === 'internship' ? 'К стажировке' : ME.stage === 'practice' ? 'К практике' : 'К теории'}</button>` : ''}
   </div>
   <div style="position:relative;z-index:1">${body}${installBanner()}</div>`);
  $app.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { STAGE = b.dataset.st; viewHome(); });
  bindHome();
  const full = ME.keys.filter(k => k.state === 'full').length;
  const lastFull = ME.keys.map(k => k.state).lastIndexOf('full');
  if (full > (ME.keys_seen || 0) && lastFull >= 0 && !document.querySelector('.kc')) keyCeremony(lastFull);
}
function homeLine() {
  if (ME.day && ME.day >= 1) return `Стажировка, неделя ${ME.week} из ${ME.weeks}.<br>${ME.reqs.complete ? 'Все задания приняты. Вы KEY MASTER.' : 'До сертификата: ' + ME.reqs.done + ' из ' + ME.reqs.total + ' заданий.'}`;
  if (ME.account.start_date) return `Стажировка начнётся ${fdate(ME.account.start_date)}.<br>Пока проходите теорию и готовьтесь к практике.`;
  return 'Начнём с теории: короткие уроки и тесты.<br>Проходите в своём темпе.';
}
function installBanner() {
  if (isStandalone() || localStorage.getItem('km_inst_hide')) return '';
  return `<button class="card notice hide-d" id="inst" style="width:100%;text-align:left;margin-top:12px"><div class="ic">${svg('share')}</div>
   <div class="grow"><div style="font:600 14px Manrope">Добавьте на экран «Домой»</div><div class="small">Приложение откроется с иконкой, как обычное</div></div></button>`;
}
function homeInternship() {
  const t = ME.today, L = t.lesson;
  const coverOf = L ? (ME.blocks.find(b => b.id === L.block_id) || {}).cover : '';
  let goal = '';
  if (!ME.account.goal) goal = `<button class="card row" id="goalb" style="width:100%;text-align:left;margin-top:12px"><div class="num">✦</div><div class="tt">Ваша цель на стажировку<small>Одна строка. В конце сравним</small></div>${stRow('open')}</button>`;
  const today = `<div class="acc today">${L ? `<img class="ph" src="/app/${esc(coverOf || 'img/c-kafe.jpg')}" alt="">` : ''}
     <div class="grow"><div class="lbl">Сегодня${L && L.duration_min ? ' · урок · ' + L.duration_min + ' мин' : ''}</div>
      <div class="caps" style="font-size:21px;margin-top:6px">${L ? esc(L.title) : 'Практика'}</div>
      <button class="tk" data-daily="bundles"><span class="ck ${t.bundles ? 'ok' : ''}"></span>10 минут пучков</button>
      ${L ? `<a class="tk" href="#/lesson/${L.id}"><span class="ck"></span>Посмотреть урок</a>` : ''}
      <a class="pill" style="margin-top:12px" href="${L ? '#/lesson/' + L.id : '#/report'}">${L ? 'Смотреть урок' : 'Начать работу'}</a></div></div>`;
  const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'], tIso = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const week = `<div class="card wk"><div class="top"><div><div class="lbl">Работы на этой неделе</div>
      <div class="daynum" style="margin-top:8px"><b>${ME.week_works}</b><span> из ${ME.week_target}</span></div></div><a class="pill dk" href="#/report">Начать работу</a></div>
     <div class="days">${(ME.week_days || []).map((x, i) => `<div class="dd ${x.work ? 'w' : x.bundles ? 'b' : ''} ${x.date === tIso ? 'now' : ''} ${x.date > tIso ? 'fut' : ''}"><i></i><span>${WD[i]}</span></div>`).join('')}</div>
     <div class="small" style="margin-top:10px">Круг: работа · точка: пучки</div></div>`;
  const rv = ME.last_review;
  const dr = ME.drills[0];
  const review = rv ? `<div class="card" style="padding:18px 20px"><a href="#/work/${rv.id}" style="display:block"><div class="lbl">Аня проверила вашу работу ${!rv.seen_at ? '<span class="badge" style="margin-left:6px">новое</span>' : ''}</div>
     ${rv.review_voice ? `<div style="display:flex;align-items:center;gap:12px;margin-top:14px"><div class="pbtn"></div>${waveHtml()}</div>` : ''}
     <div style="font:500 15px Manrope;margin-top:14px">${rv.kind === 'task' ? 'Задание' : rv.kind === 'wear' ? 'Носка' : rv.kind === 'client' ? 'Клиентка' : 'Работа'}${rv.effect || rv.volume ? ' · ' + esc(rv.effect || rv.volume) : ''}${rv.verdict ? ` <span class="chip ${rv.verdict === 'redo' ? 'dark' : ''}">${rv.verdict === 'redo' ? 'доделать' : 'принято'}</span>` : ''}</div>
     <div class="small" style="margin-top:4px">${esc(reviewSummary(rv))}</div></a>
     ${dr ? `<a class="drow" href="#/lesson/${dr.id}"><img src="img/c-trenazhery.jpg" alt=""><div class="grow"><div class="lbl">Тренажёр для вас</div><div style="font:500 15px Manrope;margin-top:3px">${esc(dr.title)}</div></div>${stRow('open')}</a>` : ''}</div>` : '';
  const drill = !rv && dr ? `<a class="drill" href="#/lesson/${ME.drills[0].id}" style="margin-top:12px"><img src="/app/img/c-trenazhery.jpg" alt=""><div class="in"><div class="lbl">Для вас открыт тренажёр</div>
      <div class="caps">${esc(ME.drills[0].title)}</div><div class="p" style="margin-top:4px">Аня отметила это в вашей работе</div><span class="pill" style="margin-top:auto;align-self:flex-start">Начать</span></div></a>` : '';
  return `${progHtml()}
   <div class="sec desk2"><div>${today}${week}${goal}</div><div>${review}${drill}</div></div>`;
}
const reviewSummary = rv => {
  const ag = (rv.review_tags || []).filter(t => t.verdict !== 'added').map(t => t.tag), ad = (rv.review_tags || []).filter(t => t.verdict === 'added').map(t => t.tag);
  const parts = []; if (ag.length) parts.push(ag.join(' и ') + ': согласна'); if (ad.length) parts.push((parts.length ? 'Добавила ' : 'Аня добавила ') + ad.join(', ').toLowerCase());
  return parts.join('. ') || (rv.review_text || '').slice(0, 90) || 'Аня посмотрела вашу работу';
};
function waveHtml(n = 30, played = 0) { const h = [8,14,22,12,26,18,10,24,16,28,12,20,9,18,24,14,8,22,16,11,19,26,13,9,15,21,10,17,23,12]; return `<div class="wave">${h.slice(0, n).map((v, i) => `<i style="height:${v}px;opacity:${i < played ? 1 : .35}"></i>`).join('')}</div>`; }
function coversHtml() {
  return `<div class="covers">${ME.blocks.map(b => `<a class="cv" href="#/block/${b.id}"><img src="/app/${esc(b.cover || 'img/c-kafe.jpg')}" alt="" loading="lazy">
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
   ${ME.account.start_date ? `<div class="sec card" style="padding:18px"><div class="lbl">Стажировка</div><div class="p" style="margin-top:8px">${ME.day >= 1 ? 'Идёт неделя ' + ME.week + ' из ' + ME.weeks + '.' : 'Начнётся ' + fdate(ME.account.start_date) + '. В этот день откроются первые уроки и задания.'}</div></div>` : ''}`;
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
  ['Ключ «Стажировка»', 'Стажировка пройдена.<br>Остался последний ключ'], ['Ключ Master', 'Все задания сданы.<br>Теперь вы KEY MASTER']];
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
  v.addEventListener('timeupdate', () => { if (v.currentTime > 6.2) end(); });
  v.addEventListener('ended', end); v.addEventListener('error', end);
  el.querySelector('#kcgo').onclick = () => { el.classList.add('play'); const p = v.play(); if (p && p.catch) p.catch(end); };
  el.querySelector('#kcok').onclick = async () => {
    el.classList.add('out'); setTimeout(() => el.remove(), 500);
    ME.keys_seen = ME.keys.filter(k => k.state === 'full').length;
    try { await api('/api/km/keyseen', { body: { n: ME.keys_seen } }); } catch (e) {}
  };
}
function progHtml() {
  const n = ME.keys.filter(k => k.state === 'full').length, R = ME.reqs;
  return `<button class="card prog hide-d" data-keys><div class="top"><div><div class="lbl">Неделя</div><div class="daynum" style="margin-top:8px"><b>${ME.week}</b><span> из ${ME.weeks}</span></div></div>
    <div class="mk4">${ME.keys.map(k => `<i class="${k.state}"><img src="img/key.png" alt=""></i>`).join('')}</div></div>
    <div class="bar" style="margin-top:14px"><i style="width:${R.total ? Math.round(R.done / R.total * 100) : 0}%"></i></div>
    <div class="small" style="margin-top:10px">${R.complete ? 'Все задания приняты' : `Задания: ${R.done} из ${R.total}${R.days_left != null && R.days_left >= 0 ? ' · сдать до ' + fdate(R.end_date) : ''}`} · ${n} ${plural(n, 'ключ', 'ключа', 'ключей')} из четырёх</div></button>`;
}
const courseLabel = () => ME.reqs ? ME.reqs.course_label : '';
document.addEventListener('click', e => { if (ME && e.target.closest('[data-keys]')) showKeys(); });
function showKeys() {
  const txt = ['Теория: уроки и тесты до курса', 'Практика с Аней: ' + courseLabel().replace(' практики', ''), 'Стажировка: все уроки и задания к ним', 'Master: все работы приняты, сертификат KEY MASTER'];
  sheet(`<div class="lbl">Ваш путь</div><div class="caps" style="font-size:30px;margin-top:10px">Четыре ключа</div>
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
   <div class="sec"><a class="row" href="#/"><div class="num">✦</div><div class="tt">Теория до курса<small>Уроки и тесты предподготовки</small></div><div class="st play">${svg('play')}</div></a></div>`);
  $app.querySelector('.row[href="#/"]').onclick = () => { STAGE = 'theory'; };
}
function lessonGroups() {
  const first = b => b.lessons.filter(l => l.unlock_date).map(l => l.unlock_date).sort()[0];
  const bonus = ME.blocks.filter(b => /бонус/i.test(b.title));
  const rest = ME.blocks.filter(b => !bonus.includes(b));
  const open = rest.filter(b => b.open), soon = rest.filter(b => !b.open);
  const card = (b, lock) => `<a class="cv" href="#/block/${b.id}"><img src="/app/${esc(b.cover || 'img/c-kafe.jpg')}" alt="" loading="lazy">${lock ? `<div class="lock">${svg('lock')}</div>` : ''}
     <div class="n"><div class="caps">${esc(b.title)}</div><div class="lbl">${lock ? (first(b) ? 'Откроется ' + fdate(first(b)) : 'Откроется позже') : b.kind === 'drills' ? esc(b.subtitle || '') : b.done === b.lessons.length ? 'Пройдено' : b.done + ' из ' + b.lessons.length}</div></div></a>`;
  return `${open.length ? `<div class="sec"><span class="lbl">Открыто сейчас</span><div class="blocks-grid" style="margin-top:12px">${open.map(b => card(b)).join('')}</div></div>` : ''}
   ${soon.length ? `<div class="sec"><span class="lbl">Скоро</span><div class="blocks-grid sm" style="margin-top:12px">${soon.map(b => card(b, true)).join('')}</div></div>` : ''}
   ${bonus.length ? `<div class="sec"><span class="lbl">Бонусы</span><div class="blocks-grid sm" style="margin-top:12px">${bonus.map(b => card(b)).join('')}</div></div>` : ''}`;
}
async function viewBlock(id) {
  await loadMe();
  const b = ME.blocks.find(x => x.id === +id); if (!b) return go('#/lessons');
  const cut = { 'Сервис': 'anya-cut.webp', 'Мышление': 'anya-cut4.webp', 'Финал': 'anya-cut8.webp' }[b.title];
  shell('#/lessons', `${topbar('#/lessons')}
   <div class="bhero"><div class="ghost" style="font-size:${b.title.length > 7 ? 110 : 150}px;left:-6px;top:120px">${esc(b.title)}</div>
    ${cut ? `<img class="anya" src="/app/img/${cut}" alt="">` : `<img class="cov" src="/app/${esc(b.cover)}" alt="">`}
    <div class="t"><div class="lbl">Блок ${String(b.order_num).padStart(2, '0')}</div><div class="caps" style="margin-top:10px">${esc(b.title)}</div>${b.subtitle ? `<div class="scrp">${esc(b.subtitle)}</div>` : ''}</div></div>
   ${b.description ? `<div class="p" style="margin-top:14px">${esc(b.description)}</div>` : ''}
   <div style="display:flex;justify-content:space-between;align-items:center;margin:18px 4px 12px"><div class="small">${b.lessons.length} ${plural(b.lessons.length, 'урок', 'урока', 'уроков')}${b.minutes ? ' · ' + b.minutes + ' минут' : ''}</div>
    ${b.kind !== 'drills' ? `<div class="lbl">${b.done} / ${b.lessons.length}</div>` : ''}</div>
   ${b.lessons.map((l, i) => lessonRow(l, i)).join('')}`, { narrow: true });
  $app.querySelectorAll('[data-locked]').forEach(a => a.onclick = e => { e.preventDefault(); toast('Урок откроется ' + a.dataset.locked); });
}
function lessonRow(l, i, href) {
  const cur = l.state === 'open' && !l.drill_tag;
  const sub = l.state === 'locked' ? (l.unlock_date ? 'Откроется ' + fdate(l.unlock_date) : 'Откроется после старта стажировки')
    : l.drill_tag ? (l.for_you ? 'Аня открыла для вас' : 'Тренажёр') : [l.subtitle, l.duration_min ? l.duration_min + ' мин' : ''].filter(Boolean).join(' · ');
  return `<a class="row ${cur ? 'cur' : ''} ${l.state === 'locked' ? 'dim' : ''}" href="${l.state === 'locked' ? 'javascript:void 0' : href || '#/lesson/' + l.id}" ${l.state === 'locked' ? `data-locked="${esc(l.unlock_date ? fdate(l.unlock_date) : 'после старта')}"` : ''}>
   <div class="num">${ROMAN[i + 1] || i + 1}</div><div class="tt">${esc(l.title)}<small>${esc(sub)}</small></div>${l.for_you ? '<span class="chip dark">для вас</span>' : stRow(l.state)}</a>`;
}
async function viewLesson(id, tab) {
  await loadMe();
  let L; try { L = await api('/api/km/lesson/' + id); } catch (e) { toast(e.message); return go('#/lessons'); }
  tab = tab || (L.konspekt ? 'kon' : L.materials.length ? 'mat' : 'task');
  const vid = L.youtube_id ? `<iframe src="https://www.youtube-nocookie.com/embed/${esc(L.youtube_id)}?rel=0&modestbranding=1&playsinline=1" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`
    : L.video_src ? `<video id="vv" src="${esc(L.video_src)}" controls playsinline preload="metadata"></video>`
    : `<div class="soon"><img src="/app/img/key.png" style="height:22px" alt=""><div class="caps">Видео скоро появится</div><div class="small" style="color:var(--ivl)">${L.konspekt ? 'А пока можно прочитать конспект ниже' : 'Задание уже можно выполнять'}</div></div>`;
  const tabs = [['kon', 'Конспект', !!L.konspekt], ['mat', 'Материалы', L.materials.length > 0], ['task', 'Задание', !!L.task]].filter(x => x[2]);
  const ext = u => ((u || '').split('?')[0].split('.').pop() || 'file').slice(0, 4).toUpperCase();
  const longK = (L.konspekt || '').length > 1400;
  const pane = tab === 'kon' ? `<div class="kon" id="kon">${esc(longK ? L.konspekt.slice(0, L.konspekt.indexOf('\n\n', 900) > 0 ? L.konspekt.indexOf('\n\n', 900) : 1200) : L.konspekt)}</div>${longK ? '<button class="btn ghostb sm" id="konall" style="margin-top:14px">Читать полностью</button>' : ''}`
    : tab === 'mat' ? `<div style="margin-top:16px">${L.materials.map(m => `<a class="card doc" href="${esc(m.href)}" target="_blank" rel="noopener"><div class="ic" data-ext="${ext(m.href)}"></div><div class="grow"><div style="font:500 14.5px Manrope">${esc(m.caption)}</div>${m.note ? `<div class="small">${esc(m.note)}</div>` : ''}</div></a>`).join('')}</div>`
    : taskCard(L);
  const side = `<div><span class="lbl" style="display:block;margin-bottom:12px">${esc(L.block.title)} ${esc(L.block.subtitle || '')}</span>
     ${L.siblings.map((s, i) => lessonRow(Object.assign({}, s, { state: s.id === L.id ? 'open' : s.state }), i).replace('class="row ', s.id === L.id ? 'class="row cur ' : 'class="row ')).join('')}
     <div class="hide-m" style="margin-top:16px">${L.task && tab !== 'task' ? taskCard(L) : ''}</div></div>`;
  shell('#/lessons', `${topbar('#/block/' + L.block_id)}
   <div class="small hide-m" style="margin-bottom:18px">Стажировка › ${esc(L.block.title)} › <b style="color:var(--bd);font-weight:500">Урок ${ROMAN[L.order_num] || L.order_num}</b></div>
   <div class="lesson-grid"><div>
    <div class="video" style="margin-top:12px">${vid}</div>
    <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin-top:20px;flex-wrap:wrap">
     <div><div class="lbl">${esc(L.block.title)} · урок ${ROMAN[L.order_num] || L.order_num}</div><div class="caps" style="font-size:34px;margin-top:10px">${esc(L.title)}</div>${L.subtitle ? `<div class="scrp" style="font-size:26px;margin-top:-4px">${esc(L.subtitle)}</div>` : ''}</div>
     <button class="btn sm ${L.watched ? 'ghostb' : ''}" id="wd">${L.watched ? '✓ Просмотрено' : 'Отметить просмотренным'}</button></div>
    ${tabs.length ? `<div class="tabs2">${tabs.map(([k, t]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}
    ${pane}${nextLessonBtn(L)}</div><div class="hide-m">${side}</div></div>`);
  $app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => viewLesson(id, b.dataset.tab));
  const ka = document.getElementById('konall'); if (ka) ka.onclick = () => { document.getElementById('kon').textContent = L.konspekt; ka.remove(); };
  $app.querySelectorAll('[data-locked]').forEach(a => a.onclick = e => { e.preventDefault(); toast('Урок откроется ' + a.dataset.locked); });
  document.getElementById('wd').onclick = async () => { await api('/api/km/progress', { body: { lesson_id: L.id, watched: true } }); toast('Урок отмечен'); viewLesson(id, tab); };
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
function nextLessonBtn(L) {
  const all = ME.blocks.filter(b => b.kind !== 'drills').flatMap(b => b.lessons);
  const i = all.findIndex(x => x.id === L.id);
  const nx = i >= 0 ? all.slice(i + 1).find(x => x.state !== 'locked') : null;
  return nx ? `<a class="btn ghostb" href="#/lesson/${nx.id}" style="margin-top:22px;letter-spacing:.06em;white-space:normal;line-height:1.35;height:auto;padding:14px 18px">Далее: ${esc(nx.title)}&nbsp;→</a>`
    : `<a class="btn ghostb" href="#/lessons" style="margin-top:22px">Все уроки</a>`;
}
function taskCard(L) {
  const s = L.my_submissions || [];
  return `<div class="acc task" style="margin-top:16px"><div class="lbl">Задание${L.task_required ? '' : ' · по желанию'}</div>
   <div class="p" style="margin:10px 0 16px;color:#FFF6EE;font-size:15px">${esc(L.task)}</div>
   ${s.length ? `<a class="small" href="#/work/${s[0].id}" style="display:block;margin-bottom:12px;color:#EADBCF">${s[0].verdict === 'redo' ? 'Аня вернула на доработку: открыть комментарий' : s[0].verdict === 'accepted' ? '✓ Задание засчитано' : '✓ Отправлено, Аня проверит во вторник или пятницу'}</a>` : ''}
   ${!s.length || s[0].verdict === 'redo' ? `<a class="btn iv" href="#/report?lesson=${L.id}">${s.length ? 'Сдать заново' : 'Сдать задание'}</a>` : ''}</div>`;
}

/* ---------- theory ---------- */
async function viewTheory(id) {
  await loadMe();
  let L; try { L = await api('/api/lesson/' + id); } catch (e) { toast(e.message); return go('#/'); }
  const vid = L.youtube_id ? `<iframe src="https://www.youtube-nocookie.com/embed/${esc(L.youtube_id)}?rel=0&modestbranding=1&playsinline=1" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`
    : L.direct_video_url ? `<video src="${esc(L.direct_video_url)}" controls playsinline preload="metadata"></video>` : `<div class="soon"><div class="caps">Видео скоро появится</div></div>`;
  STAGE = 'theory';
  shell('#/', `${topbar('#/')}
   <div class="lesson-grid"><div><div class="video" style="margin-top:12px">${vid}</div>
    <div class="lbl" style="margin-top:20px">Теория · урок ${L.display_num}</div><div class="caps" style="font-size:32px;margin-top:10px">${esc(theoryTitle(L))}</div>
    ${L.description ? `<div class="kon" style="font-size:15px">${esc(L.description)}</div>` : ''}</div>
    <div>${L.materials && L.materials.length ? `<div class="sec"><span class="lbl">Материалы</span>${L.materials.map(m => `<a class="card doc" href="${esc(m.view_url)}" target="_blank" rel="noopener"><div class="ic" data-ext="${esc((m.file_type || 'doc').slice(0, 4).toUpperCase())}"></div><div class="grow" style="font:500 14.5px Manrope">${esc(m.caption || 'Материал')}</div></a>`).join('')}</div>` : ''}
    <div class="sec acc task"><div class="lbl">${L.questions.length ? 'Тест' : 'Урок'}</div><div class="p" style="margin:10px 0 16px;color:#FFF6EE">${L.questions.length ? L.questions.length + ' ' + plural(L.questions.length, 'вопрос', 'вопроса', 'вопросов') + '. Чтобы открылся следующий урок, ответьте на все правильно.' : 'Посмотрите видео и переходите дальше.'}</div>
     <button class="btn iv" id="qs">${L.questions.length ? 'Начать тест' : 'Урок пройден'}</button></div></div></div>`, { narrow: true });
  document.getElementById('qs').onclick = async () => {
    if (!L.questions.length) { await api('/api/lesson/complete', { body: { lesson_id: L.id } }); toast('Готово, следующий урок открыт'); return go('#/'); }
    runQuiz(L.questions, async answers => {
      const r = await api('/api/quiz/submit', { body: { lesson_id: L.id, answers } });
      return { ok: r.passed, text: r.passed ? 'Тест пройден. Следующий урок открыт.' : `Правильно ${r.score} из ${r.total}. Посмотрите урок ещё раз и попробуйте снова.`, score: r.score, total: r.total };
    }, true);
  };
}
function runQuiz(qs, finish, check) {
  let i = 0; const answers = {};
  const step = () => {
    const q = qs[i];
    sheet(`<div class="lbl">Вопрос ${i + 1} из ${qs.length}</div><div class="bar" style="margin:10px 0 18px"><i style="width:${(i) / qs.length * 100}%"></i></div>
     ${q.photo_url ? `<img src="${esc(q.photo_url)}" style="border-radius:16px;margin-bottom:14px" alt="">` : ''}
     <div style="font:500 17px/1.45 Manrope;color:var(--ink);margin-bottom:16px">${esc(q.question_text)}</div>
     ${q.options.map((o, k) => `<button class="card q-opt" data-k="${k}">${esc(o)}</button>`).join('')}<div id="qx"></div>`, (el, close) => {
      el.querySelectorAll('[data-k]').forEach(b => b.onclick = async () => {
        if (el.dataset.done) return; el.dataset.done = 1;
        const txt = q.options[+b.dataset.k]; answers[q.id] = txt;
        if (check) {
          try {
            const r = await api('/api/quiz/check', { body: { question_id: q.id, answer_text: txt } });
            b.classList.add(r.correct ? 'ok' : 'bad');
            if (!r.correct) el.querySelectorAll('[data-k]').forEach(x => { if (x.textContent === r.correct_text) x.classList.add('ok'); });
            el.querySelector('#qx').innerHTML = `${r.explanation ? `<div class="small" style="margin:6px 0 14px">${esc(r.explanation)}</div>` : ''}<button class="btn" id="nx">${i + 1 < qs.length ? 'Дальше' : 'Завершить'}</button>`;
            el.querySelector('#nx').onclick = () => { close(); next(); };
          } catch (e) { toast(e.message); }
        } else { close(); next(); }
      });
    });
  };
  const next = async () => {
    i++; if (i < qs.length) return step();
    const r = await finish(answers);
    sheet(`<div style="text-align:center"><img src="/app/img/key.png" style="height:26px;margin:0 auto" alt=""><div class="caps" style="font-size:34px;margin-top:16px">${r.ok ? 'Готово' : 'Почти'}</div>
     <div class="daynum" style="margin:14px 0"><b>${r.score}</b><span> / ${r.total}</span></div><div class="p">${esc(r.text)}</div>
     <button class="btn" data-close style="margin-top:20px">${r.ok ? 'Дальше' : 'Понятно'}</button></div>`);
    STAGE = 'theory'; go('#/');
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
      return { ok: r.passed, score: r.score, total: r.total, text: r.passed ? `Тест сдан на ${r.percent}%. Ключ «Теория» ваш.` : `${r.percent}%. Повторите темы: ${(r.weak_topics || []).map(w => w.title).join(', ')}.` };
    }, false);
  };
}

/* ---------- works & report ---------- */
const STATUS = { done: ['принято', 'ok'], pending: ['на проверке', ''], redo: ['доделать', 'dark'], todo: ['', ''], locked: ['', ''] };
const KIND = { work: 'Работа', task: 'Задание', wear: 'Носка', question: 'Вопрос', client: 'Клиентка' };
function reqRow(it, sec) {
  const st = STATUS[it.status] || ['', ''];
  const href = it.status === 'locked' ? '' : it.status === 'done' || it.status === 'pending' ? (it.sub_id ? '#/work/' + it.sub_id : '')
    : sec === 'effects' ? '#/report?effect=' + encodeURIComponent(it.title) : sec === 'tasks' ? '#/lesson/' + it.lesson_id
    : it.key === 'wear' ? '#/report?kind=wear' : it.key === 'client' ? '#/report?kind=client' : '#/report';
  const sub = it.status === 'locked' ? (it.note ? 'Откроется ' + fdate(it.note) : 'Откроется позже') : it.status === 'redo' ? 'Аня вернула: откройте комментарий и сдайте заново' : (sec === 'tasks' ? '' : it.note);
  return `<a class="row req ${it.status}" ${href ? `href="${href}"` : ''}>
    <div class="st ${it.status === 'done' ? 'done' : it.status === 'locked' ? 'lock' : it.status === 'redo' ? 'redo' : 'todo'}">${svg(it.status === 'done' ? 'check' : it.status === 'locked' ? 'lock' : it.status === 'redo' ? 'back' : 'play')}</div>
    <div class="tt">${esc(it.title)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>${st[0] ? `<span class="chip ${st[1]}">${st[0]}</span>` : ''}</a>`;
}
async function viewTasks() {
  await loadMe();
  const R = ME.reqs, ws = await api('/api/km/works');
  const list = ws.filter(w => w.kind !== 'question');
  const pct = R.total ? Math.round(R.done / R.total * 100) : 0;
  const ended = R.days_left != null && R.days_left < 0;
  shell('#/tasks', `${topbar()}<div class="hello"><div class="scrp">Мои</div><div class="caps">Задания</div></div>
   <div class="card cert ${R.complete ? 'ok' : ''}"><div class="top"><div><div class="lbl">${R.complete ? 'Сертификат KEY MASTER' : 'До сертификата'}</div>
     <div class="daynum" style="margin-top:8px"><b>${R.done}</b><span> из ${R.total}</span></div></div><div class="pc">${pct}%</div></div>
     <div class="bar" style="margin-top:14px"><i style="width:${pct}%"></i></div>
     <div class="small" style="margin-top:10px">${R.complete ? 'Все задания приняты' + (R.certificate_at ? ' ' + fdate(R.certificate_at) : '') + '. Аня пришлёт сертификат.' : ended ? 'Стажировка закончилась ' + fdate(R.end_date) + '. Работы можно присылать, Аня посмотрит, когда будет время.' : R.end_date ? 'Сдать до ' + fdate(R.end_date) + ', осталось ' + R.days_left + ' ' + plural(R.days_left, 'день', 'дня', 'дней') : ''}</div></div>
   <div class="row2" style="margin-top:14px"><a class="btn" href="#/report">Сдать работу</a></div>
   ${R.sections.map(sec => { const d = sec.items.filter(x => x.status === 'done').length, lk = sec.items.filter(x => x.status === 'locked');
     return `<div class="sec"><div class="sech"><span class="lbl">${esc(sec.title)}</span><span class="lbl">${d} / ${sec.items.length}</span></div>${sec.items.filter(x => x.status !== 'locked').map(it => reqRow(it, sec.key)).join('')}
      ${lk.length ? `<details class="hist"><summary class="row req locked"><div class="st lock">${svg('lock')}</div><div class="tt">Ещё ${lk.length} ${plural(lk.length, 'задание откроется', 'задания откроются', 'заданий откроются')} позже<small>Нажмите, чтобы посмотреть</small></div></summary>${lk.map(it => reqRow(it, sec.key)).join('')}</details>` : ''}</div>`; }).join('')}
   ${list.length ? `<details class="sec hist"><summary class="lbl">Все отправленные · ${list.length}</summary>${list.map(w => `<a class="row" href="#/work/${w.id}">
     ${w.photo_urls[0] ? `<img src="${esc(w.photo_urls[0])}" style="width:48px;height:48px;border-radius:12px;object-fit:cover;flex:none" alt="">` : `<div class="num">${ROMAN[w.number] || w.number}</div>`}
     <div class="tt">${KIND[w.kind]}${w.effect || w.volume ? ' · ' + esc(w.effect || w.volume) : ''}${w.lesson_title ? ' · ' + esc(w.lesson_title) : ''}<small>${fdate(w.created_at)}${w.work_time ? ' · ' + esc(w.work_time) : ''}${w.mannequin ? ' · манекен' : ''}</small></div>
     ${w.verdict === 'redo' ? '<span class="chip dark">доделать</span>' : w.verdict === 'accepted' ? '<span class="chip ok">принято</span>' : w.status === 'reviewed' ? '<span class="chip">ответ</span>' : '<span class="chip">на проверке</span>'}</a>`).join('')}</details>` : ''}`);
}
const fmtT = sec => { sec = Math.max(0, Math.floor(sec)); return Math.floor(sec / 3600) + ':' + String(Math.floor(sec % 3600 / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0'); };
const TIMER_K = 'km_timer';
const timerGet = () => { try { return JSON.parse(localStorage.getItem(TIMER_K) || 'null'); } catch (e) { return null; } };
const timerSet = t => { if (t) localStorage.setItem(TIMER_K, JSON.stringify(t)); else localStorage.removeItem(TIMER_K); };
const timerSec = t => !t ? 0 : ((t.paused_at || Date.now()) - t.start - (t.paused || 0)) / 1000;
async function viewReport(q) {
  await loadMe();
  const lessonId = q.get('lesson');
  let L = null; if (lessonId) { try { L = await api('/api/km/lesson/' + lessonId); } catch (e) {} }
  let kind = L ? 'task' : (q.get('kind') || 'work');
  const effects = (ME.reqs.sections.find(x => x.key === 'effects') || { items: [] }).items.map(x => x.title);
  const st = { photos: [], tags: [], effect: q.get('effect') || '', mannequin: false, manual: false };
  let tick = null;
  const draw = () => {
    clearInterval(tick);
    const T = timerGet(), sec = timerSec(T);
    const timerHtml = `<div class="acc timer ${T && !T.paused_at ? 'run' : ''}"><div class="lbl">Секундомер</div>
       ${st.manual ? `<div class="row2" style="align-items:center;margin-top:10px"><input class="field sm" id="wt" inputmode="numeric" placeholder="2:45" maxlength="5" style="max-width:120px;margin:0"><span class="small" style="color:#E0D2CB">часы:минуты</span></div>`
        : `<div class="tm" id="tm">${fmtT(sec)}</div>
       <div class="row2">${!T ? '<button class="pill" id="t_go">Старт</button>' : T.paused_at ? '<button class="pill" id="t_go">Продолжить</button><button class="pill ghostp iv" id="t_rs">Сбросить</button>' : '<button class="pill" id="t_pa">Пауза</button>'}</div>
       <div class="small" style="color:#E0D2CB;margin-top:10px">${!T ? 'Нажмите, когда начинаете наращивание. Можно закрыть приложение, время продолжит идти.' : T.paused_at ? 'На паузе. Перерыв в время не входит.' : 'Идёт. После работы нажмите «Пауза» и отправьте отчёт.'}</div>`}
       <button class="link iv" id="t_man" style="margin-top:12px">${st.manual ? 'Вернуть секундомер' : 'Вписать время вручную'}</button></div>`;
    shell('#/tasks', `${topbar(L ? '#/lesson/' + L.id : '#/tasks')}
     <div style="position:relative">
     <div class="lbl" style="margin-top:14px">${kind === 'task' ? 'Задание к уроку' : 'Отчёт'}</div>
     <div class="caps" style="font-size:34px;margin-top:10px">${kind === 'task' ? esc(L.title) : kind === 'wear' ? 'Отчёт о носке' : kind === 'client' ? 'Платная клиентка' : 'Отчёт о работе'}</div>
     <div class="scrp" style="font-size:24px;margin-top:-4px">${kind === 'task' ? 'Покажите, что получилось' : kind === 'client' ? 'Поздравляю с первой!' : 'Сначала разберите сами'}</div>
     ${!L ? `<div class="seg" style="margin-top:14px">${[['work', 'Работа'], ['wear', 'Носка'], ['client', 'Клиентка']].map(([k, t]) => `<button data-kind="${k}" class="${kind === k ? 'on' : ''}">${t}</button>`).join('')}</div>` : `<div class="card" style="padding:14px 16px;margin-top:14px"><div class="p">${esc(L.task)}</div></div>`}
     ${kind === 'work' ? `<div class="sec">${timerHtml}</div>
      <div class="sec"><span class="lbl">Что сдаёте</span><div class="tags">${effects.concat('Другое').map(v => `<button class="tg ${st.effect === v ? 'on' : ''}" data-eff="${esc(v)}">${esc(v)}</button>`).join('')}</div>
       <label class="mnq"><input type="checkbox" id="mq" ${st.mannequin ? 'checked' : ''}><span>На манекене<small>Если моделей нет, работа на манекене тоже засчитывается</small></span></label></div>` : ''}
     <div class="sec"><span class="lbl">Фото</span><div class="tiles">${st.photos.map((p, i) => `<div class="tile ${p.loading ? 'load' : ''}"><img src="${esc(p.preview)}" alt=""><button class="x" data-rm="${i}">×</button></div>`).join('')}
      ${st.photos.length < 6 ? `<label class="tile add"><b>+</b>Фото<input type="file" accept="image/*" multiple hidden id="ph"></label>` : ''}</div>
      ${kind !== 'task' ? `<details class="small" style="margin-top:10px"><summary style="cursor:pointer;color:var(--bd)">Как снять работу, чтобы Аня всё увидела</summary>
       <div style="margin-top:8px;line-height:1.6">Дневной свет, без фильтров. Три фото: каждый глаз прямо крупно, оба глаза сверху (клиентка смотрит вниз), сбоку для изгиба.${kind === 'wear' ? ' Для носки: фото на коррекции, до расчёсывания и после.' : ''}</div></details>` : ''}</div>
     ${kind === 'work' ? `<div class="sec"><span class="lbl">Что вижу сама</span><div class="tags">${ME.tags.map(t => `<button class="tg ${st.tags.includes(t) ? 'on' : ''}" data-tag="${t}">${t}</button>`).join('')}</div></div>` : ''}
     <div class="sec"><span class="lbl">${kind === 'task' ? 'Комментарий' : kind === 'wear' ? 'Сколько носятся и что заметили' : kind === 'client' ? 'Какая процедура и как всё прошло' : 'Что хочу улучшить'}</span><textarea class="field" id="nt" placeholder="${kind === 'work' ? 'Например: во внутреннем уголке отступ больше, чем нужно' : ''}"></textarea></div>
     <button class="btn" id="send" style="margin-top:6px">Отправить Ане</button>
     <div class="small" style="text-align:center;margin-top:12px">${kind === 'task' && L && !L.task_check ? 'Задание засчитается сразу после отправки' : 'Аня проверяет работы по вторникам и пятницам'}</div></div>`, { narrow: true });
    const tm = document.getElementById('tm');
    if (tm && T && !T.paused_at) tick = setInterval(() => { const el = document.getElementById('tm'); if (!el) return clearInterval(tick); el.textContent = fmtT(timerSec(timerGet())); }, 1000);
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    on('t_go', () => { const t = timerGet(); if (!t) timerSet({ start: Date.now(), paused: 0 }); else { t.paused += Date.now() - t.paused_at; delete t.paused_at; timerSet(t); } draw(); });
    on('t_pa', () => { const t = timerGet(); if (t) { t.paused_at = Date.now(); timerSet(t); } draw(); });
    on('t_rs', () => { if (confirm('Сбросить время?')) { timerSet(null); draw(); } });
    on('t_man', () => { st.manual = !st.manual; draw(); });
    const wt = document.getElementById('wt'); if (wt) { wt.value = st.time || ''; wt.oninput = () => { let v = wt.value.replace(/\D/g, '').slice(0, 3); st.time = v.length > 1 ? v[0] + ':' + v.slice(1) : v; wt.value = st.time; }; }
    const mq = document.getElementById('mq'); if (mq) mq.onchange = () => { st.mannequin = mq.checked; };
    const nt = document.getElementById('nt'); nt.value = st.note || ''; nt.oninput = () => st.note = nt.value;
    $app.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => { kind = b.dataset.kind; draw(); });
    $app.querySelectorAll('[data-eff]').forEach(b => b.onclick = () => { st.effect = st.effect === b.dataset.eff ? '' : b.dataset.eff; draw(); });
    $app.querySelectorAll('[data-tag]').forEach(b => b.onclick = () => { const t = b.dataset.tag; st.tags = st.tags.includes(t) ? st.tags.filter(x => x !== t) : st.tags.concat(t); draw(); });
    $app.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { st.photos.splice(+b.dataset.rm, 1); draw(); });
    const ph = document.getElementById('ph');
    if (ph) ph.onchange = async () => {
      const files = Array.from(ph.files).slice(0, 6 - st.photos.length);
      for (const f of files) {
        const item = { preview: URL.createObjectURL(f), loading: true }; st.photos.push(item); draw();
        try { const b = await compressImage(f); const r = await upload(b, 'photo.jpg'); item.fid = r.file_id; item.loading = false; }
        catch (e) { st.photos.splice(st.photos.indexOf(item), 1); toast('Фото не загрузилось: ' + e.message); }
        draw();
      }
    };
    document.getElementById('send').onclick = async e => {
      if (st.photos.some(p => p.loading)) return toast('Подождите, фото ещё загружаются');
      if (kind === 'work' && !st.effect) return toast('Выберите, какой объём или эффект сдаёте');
      const T2 = timerGet(); const tsec = kind === 'work' && !st.manual && T2 ? Math.round(timerSec(T2)) : 0;
      const btn = e.target; btn.disabled = true;
      try {
        const r = await api('/api/km/submit', { body: { kind, lesson_id: L ? L.id : null, effect: kind === 'work' && st.effect !== 'Другое' ? st.effect : '', volume: st.effect, mannequin: st.mannequin,
          timer_sec: tsec, time_manual: kind === 'work' && st.manual && !!st.time, work_time: st.manual ? st.time || '' : '', photos: st.photos.map(p => p.fid).filter(Boolean), self_tags: st.tags, self_note: st.note || '' } });
        if (kind === 'work') timerSet(null);
        clearInterval(tick);
        toast(r.status === 'auto' ? 'Задание засчитано' : 'Отправлено. Аня проверит во вторник или пятницу', 3500); go('#/work/' + r.id);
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
   ${w.verdict === 'redo' ? `<a class="btn" style="margin-top:14px" href="${w.kind === 'task' ? '#/report?lesson=' + w.lesson_id : w.kind === 'work' ? '#/report?effect=' + encodeURIComponent(w.effect || '') : '#/report?kind=' + w.kind}">Сдать заново</a>` : ''}
   ${w.lesson_title ? `<div class="scrp" style="font-size:24px;margin-top:-4px">${esc(w.lesson_title)}</div>` : ''}
   <div class="desk2" style="margin-top:16px"><div>
   ${w.status === 'reviewed' ? `${w.voice_url ? voicePlayer(w.voice_url) : ''}
     ${w.review_text ? `<div class="card" style="padding:16px 18px;margin-top:12px"><div class="p" style="white-space:pre-line">${esc(w.review_text)}</div></div>` : ''}
     ${tags.length ? `<div class="sec"><span class="lbl">Разбор</span>${tags.map((t, i) => `<div class="card mark"><div class="num">${ROMAN[i + 1]}</div><div class="grow" style="font:500 14px Manrope">${esc(t.tag)}${t.verdict === 'added' ? '<div class="small">Аня добавила</div>' : ''}</div>${t.verdict !== 'added' ? '<div class="small">согласна</div>' : ''}</div>`).join('')}</div>` : ''}
     ${(w.drills || []).map(d => `<a class="drill" href="#/lesson/${d.id}" style="margin-top:12px"><img src="/app/img/c-trenazhery.jpg" alt=""><div class="in"><div class="lbl">Для вас открыт тренажёр</div><div class="caps">${esc(d.title)}</div><div class="p" style="margin-top:4px">10 минут в день</div><span class="pill" style="margin-top:auto;align-self:flex-start">Начать</span></div></a>`).join('')}`
    : w.status === 'auto' ? `<div class="card" style="padding:16px 18px"><div class="p">Задание засчитано. Если Аня захочет что-то поправить, вы увидите здесь её комментарий.</div></div>`
    : `<div class="card" style="padding:16px 18px"><div class="p">Аня посмотрит ${w.kind === 'question' ? 'вопрос' : 'работу'} во вторник или пятницу. Когда придёт ответ, здесь появится разбор.</div></div>`}
   </div><div>
   ${w.photo_urls.length ? `<div class="sec"><span class="lbl">Фото</span><div class="photos">${w.photo_urls.map(u => `<img src="${esc(u)}" data-lb alt="">`).join('')}</div></div>` : ''}
   ${w.work_time || w.self_tags.length ? `<div class="sec"><span class="lbl">Ваш разбор</span><div class="tags">${w.work_time ? `<span class="tg">${svg('clock')}&nbsp;${esc(w.work_time)}</span>` : ''}${w.self_tags.map(t => `<span class="tg on">${esc(t)}</span>`).join('')}</div></div>` : ''}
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
  let photo = null;
  shell('#/ask', `${topbar()}<div class="hello"><div class="scrp">вопрос</div><div class="caps">Ане</div></div>
   <div class="card" style="padding:18px;margin-top:18px"><div class="p" style="margin-bottom:12px">Застряли посреди работы или сомневаетесь? Напишите. Аня отвечает по вторникам и пятницам, текстом или голосовым.</div>
    <textarea class="field" id="qt" placeholder="Ваш вопрос"></textarea>
    <div class="row2" style="align-items:center"><label class="link" style="cursor:pointer">+ Фото<input type="file" accept="image/*" hidden id="qp"></label><span class="small grow" id="qpn"></span><button class="btn sm" id="qs">Отправить</button></div></div>
   ${ws.length ? `<div class="sec"><span class="lbl">Мои вопросы</span>${ws.map(w => `<a class="row ${w.status === 'reviewed' && !w.seen_at ? 'cur' : ''}" href="#/work/${w.id}"><div class="tt">${esc(w.self_note.slice(0, 80))}<small>${fdate(w.created_at)}</small></div>${w.status === 'reviewed' ? (w.seen_at ? `<div class="st done">${svg('check')}</div>` : '<span class="chip dark">ответ</span>') : '<span class="chip">ждёт</span>'}</a>`).join('')}</div>` : ''}`, { narrow: true });
  document.getElementById('qp').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; document.getElementById('qpn').textContent = 'Загружаю…';
    try { const r = await upload(await compressImage(f), 'photo.jpg'); photo = r.file_id; document.getElementById('qpn').textContent = 'Фото добавлено'; } catch (er) { document.getElementById('qpn').textContent = er.message; }
  };
  document.getElementById('qs').onclick = async e => {
    const t = document.getElementById('qt').value.trim(); if (!t) return toast('Напишите вопрос');
    e.target.disabled = true;
    try { await api('/api/km/submit', { body: { kind: 'question', self_note: t, photos: photo ? [photo] : [] } }); toast('Вопрос отправлен'); viewAsk(); } catch (er) { toast(er.message); e.target.disabled = false; }
  };
}

/* ---------- me ---------- */
async function viewMe() {
  await loadMe();
  const a = ME.account;
  shell('', `${topbar('#/')}<div class="hello"><div class="scrp">профиль</div><div class="caps">${esc(a.name)}</div></div>
   <div class="sec">${keysHtml()}</div>
   <div class="sec card" style="padding:18px"><div class="lbl">Почта</div><div class="p" style="margin-top:6px">${esc(a.email || '—')}</div>
    ${a.start_date ? `<div class="lbl" style="margin-top:16px">Старт стажировки</div><div class="p" style="margin-top:6px">${fdate(a.start_date)}</div>` : ''}</div>
   <div class="sec card" style="padding:18px"><div class="lbl">Моя цель на стажировку</div><textarea class="field" id="goal" style="margin-top:10px">${esc(a.goal || '')}</textarea><button class="btn sm" id="gs">Сохранить</button></div>
   ${!isStandalone() ? '<button class="btn ghostb sec" id="ins">Добавить на экран «Домой»</button>' : ''}
   <button class="btn ghostb sec" id="lo">Выйти</button>`, { narrow: true });
  document.getElementById('gs').onclick = async () => { await api('/api/km/goal', { body: { goal: document.getElementById('goal').value } }); toast('Сохранено'); };
  const ins = document.getElementById('ins'); if (ins) ins.onclick = () => { localStorage.removeItem('km_inst_hide'); showInstall(); };
  document.getElementById('lo').onclick = async () => { try { await api('/api/km/logout', { body: {} }); } catch (e) {} localStorage.removeItem(TK); ME = null; go('#/login'); };
}

/* ---------- admin ---------- */
let ATAB = 'queue';
async function viewAdmin() {
  await loadMe(); if (!ME.is_admin) return go('#/');
  const tabs = [['queue', 'Проверка' + (ME.admin_queue ? ' · ' + ME.admin_queue : '')], ['students', 'Ученицы'], ['content', 'Уроки']];
  shell('#/admin', `${topbar()}<div class="hello"><div class="scrp">кабинет</div><div class="caps">Ани</div></div>
   <div class="seg">${tabs.map(([k, t]) => `<button data-at="${k}" class="${ATAB === k ? 'on' : ''}">${t}</button>`).join('')}</div><div id="ab"><div class="spin"></div></div>`);
  $app.querySelectorAll('[data-at]').forEach(b => b.onclick = () => { ATAB = b.dataset.at; viewAdmin(); });
  const box = document.getElementById('ab');
  const kindName = KIND;
  if (ATAB === 'queue') {
    const q = await api('/api/km/admin/queue');
    const item = w => `<a class="row" href="#/admin/work/${w.id}">${w.photo_urls[0] ? `<img src="${esc(w.photo_urls[0])}" style="width:52px;height:52px;border-radius:12px;object-fit:cover;flex:none" alt="">` : `<div class="num">?</div>`}
      <div class="tt">${esc(w.student_name)} · ${kindName[w.kind]}${w.effect || w.volume ? ' · ' + esc(w.effect || w.volume) : ''}${w.mannequin ? ' · манекен' : ''}<small>${fdate(w.created_at)}${w.lesson_title ? ' · ' + esc(w.lesson_title) : ''}${w.self_tags.length ? ' · ' + esc(w.self_tags.join(', ')) : ''}${w.kind === 'question' ? ' · ' + esc(w.self_note.slice(0, 60)) : ''}</small></div>
      ${w.status === 'new' ? `<div class="st play">${svg('play')}</div>` : w.verdict === 'redo' ? '<span class="chip dark">доделать</span>' : `<div class="st done">${svg('check')}</div>`}</a>`;
    box.innerHTML = `<div class="sec"><span class="lbl">Ждут проверки</span>${q.new.length ? q.new.map(item).join('') : '<div class="card" style="padding:18px"><div class="p">Всё проверено.</div></div>'}</div>
      ${q.auto && q.auto.length ? `<details class="sec hist"><summary class="lbl">Засчитаны сами&nbsp;·&nbsp;${q.auto.length}</summary><div class="small" style="margin:8px 4px">Это письменные задания. Откройте, если хотите что-то поправить: можно вернуть на доработку.</div>${q.auto.map(item).join('')}</details>` : ''}
      ${q.done.length ? `<div class="sec"><span class="lbl">Недавно проверены</span>${q.done.map(item).join('')}</div>` : ''}`;
  } else if (ATAB === 'students') {
    const st = await api('/api/km/admin/students');
    box.innerHTML = `<div class="sec"><a class="btn" href="#/admin/student/new">Добавить ученицу</a></div>
     <div class="sec">${st.map(s => `<a class="row" href="#/admin/student/${s.id}"><div class="ava" style="flex:none">${esc(s.name[0] || '?')}</div>
      <div class="tt">${esc(s.name)}<small>${(s.course || 'vip').toUpperCase()} · ${s.day && s.day >= 1 ? 'неделя ' + s.week + ' · задания ' + s.req.done + '/' + s.req.total : s.start_date ? 'старт ' + fdate(s.start_date) : 'теория ' + s.theory.done + '/' + s.theory.total}${s.last_seen ? ' · была ' + fdate(s.last_seen) : ' · ещё не входила'}</small></div>
      ${s.waiting ? `<span class="badge">${s.waiting}</span>` : ''}${s.master_awarded ? '<span class="chip dark">master</span>' : ''}</a>`).join('') || '<div class="card" style="padding:18px"><div class="p">Пока никого. Добавьте первую ученицу.</div></div>'}</div>`;
  } else {
    const bl = await api('/api/km/admin/content');
    box.innerHTML = bl.map(b => `<div class="sec"><span class="lbl">${esc(b.title)} ${esc(b.subtitle || '')}</span>
      ${b.lessons.map((l, i) => `<a class="row ${l.published ? '' : 'dim'}" href="#/admin/lesson/${l.id}"><div class="num">${ROMAN[i + 1] || i + 1}</div><div class="tt">${esc(l.title)}<small>${l.drill_tag ? 'Тренажёр · ' + esc(l.drill_tag) : 'День ' + l.unlock_day}${l.video_url || l.video_file ? ' · видео есть' : ' · без видео'}${l.konspekt ? ' · конспект' : ''}${l.published ? '' : ' · скрыт'}</small></div>
       <div class="st ${l.video_url || l.video_file ? 'done' : 'wait'}">${svg(l.video_url || l.video_file ? 'check' : 'play')}</div></a>`).join('')}
      <a class="link" href="#/admin/lesson/new?block=${b.id}">+ Урок в блок</a></div>`).join('');
  }
}
async function viewAdminWork(id) {
  await loadMe();
  const w = await api('/api/km/work/' + id);
  const tags = {}; (w.review_tags || []).forEach(t => tags[t.tag] = t.verdict);
  if (w.status === 'new') (w.self_tags || []).forEach(t => tags[t] = 'agree');
  let voice = w.review_voice || '', rec = null, chunks = [], t0 = 0, timer = null;
  const kindName = KIND;
  const draw = () => {
    shell('#/admin', `${topbar('#/admin')}
     <div class="lbl" style="margin-top:14px">${esc((w.student || {}).name || '')}${w.student_day ? ' · день ' + w.student_day : ''} · ${kindName[w.kind]} № ${w.number}</div>
     <div class="caps" style="font-size:30px;margin-top:10px">${w.kind === 'question' ? 'Вопрос' : 'Проверка'}${w.effect || w.volume ? ' · ' + esc(w.effect || w.volume) : ''}</div>
     ${w.mannequin ? '<div class="small">На манекене</div>' : ''}${w.status === 'auto' ? '<div class="small">Засчитано автоматически. Можно вернуть на доработку.</div>' : ''}${w.verdict ? `<div class="small">Сейчас: ${w.verdict === 'redo' ? 'на доработке' : 'принято'}</div>` : ''}
     ${w.lesson_title ? `<div class="scrp" style="font-size:22px;margin-top:-4px">${esc(w.lesson_title)}</div>` : ''}
     <div class="desk2" style="margin-top:12px"><div>
      ${w.photo_urls.length ? `<div class="photos">${w.photo_urls.map(u => `<img src="${esc(u)}" data-lb alt="">`).join('')}</div>` : ''}
      ${w.work_time ? `<div class="tags" style="margin-top:12px"><span class="tg">${svg('clock')}&nbsp;${esc(w.work_time)}${w.time_manual ? ' · вписано вручную' : w.timer_sec ? ' · секундомер' : ''}</span></div>` : ''}
      ${w.self_note ? `<div class="card" style="padding:14px 16px;margin-top:12px"><div class="lbl">${w.kind === 'question' ? 'Вопрос' : 'Её разбор'}</div><div class="p" style="margin-top:6px;white-space:pre-line">${esc(w.self_note)}</div></div>` : ''}
      ${(w.self_tags || []).length ? `<div class="small" style="margin-top:10px">Отметила сама: ${esc(w.self_tags.join(', '))}</div>` : ''}
     </div><div>
      ${w.kind !== 'question' ? `<div class="sec" style="margin-top:0"><span class="lbl">Ошибки</span><div class="small" style="margin-bottom:10px">Нажмите один раз: «согласна». Ещё раз: «добавила». Ещё раз: убрать. По каждой ошибке ученице откроется тренажёр.</div>
       <div class="tags">${ME.tags.map(t => `<button class="tg ${tags[t] === 'agree' ? 'on' : tags[t] === 'added' ? 'on add' : ''}" data-tag="${t}">${t}${tags[t] === 'added' ? ' · добавила' : tags[t] === 'agree' ? ' · согласна' : ''}</button>`).join('')}</div></div>` : ''}
      <div class="sec"><span class="lbl">Голосовое</span>
       <div class="card rec ${rec ? 'on' : ''}"><button class="dot" id="rb">${svg(rec ? 'stop' : 'mic')}</button><div class="grow small" id="rt">${rec ? 'Запись… нажмите, чтобы остановить' : voice ? 'Голосовое записано' : 'Нажмите и говорите'}</div>${voice && !rec ? '<button class="link" id="rd">Удалить</button>' : ''}</div>
       ${voice && !rec ? `<audio controls src="/api/km/media/${esc(voice.slice(8))}" style="margin-top:10px"></audio>` : ''}</div>
      <div class="sec"><span class="lbl">Текст</span><textarea class="field" id="rtx" placeholder="Коротко, что получилось и что тренировать">${esc(w.review_text || '')}</textarea></div>
      ${w.kind === 'question' ? `<button class="btn" id="rs" data-v="">${w.status === 'reviewed' ? 'Обновить ответ' : 'Ответить'}</button>`
       : `<div class="row2"><button class="btn" id="rs" data-v="accepted">Принято</button><button class="btn ghostb" id="rr" data-v="redo">На доработку</button></div>
          <div class="small" style="margin-top:8px">«На доработку»: ученица увидит ваш комментарий и сдаст заново. В зачёт идёт только принятое.</div>`}
     </div></div>`, { narrow: true });
    $app.querySelectorAll('[data-lb]').forEach(i => i.onclick = () => lightbox(i.src));
    $app.querySelectorAll('[data-tag]').forEach(b => b.onclick = () => { const t = b.dataset.tag; tags[t] = !tags[t] ? 'agree' : tags[t] === 'agree' ? 'added' : undefined; if (!tags[t]) delete tags[t]; keepText(); draw(); });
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
      keepText(); const v = e.target.dataset.v;
      if (v === 'redo' && !(w.review_text || '').trim() && !voice) return toast('Напишите или наговорите, что исправить');
      e.target.disabled = true;
      try {
        await api('/api/km/admin/review', { body: { id: w.id, verdict: v || null, text: w.review_text || '', voice, tags: Object.entries(tags).map(([tag, verdict]) => ({ tag, verdict })) } });
        toast(v === 'redo' ? 'Вернули на доработку' : v === 'accepted' ? 'Принято' : 'Ответ отправлен'); go('#/admin');
      } catch (er) { toast(er.message); e.target.disabled = false; }
    };
    document.getElementById('rs').onclick = send; const rr = document.getElementById('rr'); if (rr) rr.onclick = send;
  };
  const keepText = () => { const t = document.getElementById('rtx'); if (t) w.review_text = t.value; };
  draw();
}
async function viewAdminStudent(id) {
  await loadMe();
  const list = id === 'new' ? [] : await api('/api/km/admin/students');
  const s = list.find(x => x.id === +id) || { name: '', email: '', start_date: '', note: '' };
  const link = s.invite_token ? location.origin + '/app/?invite=' + s.invite_token : '';
  shell('#/admin', `${topbar('#/admin')}<div class="hello"><div class="scrp">${id === 'new' ? 'новая' : 'ученица'}</div><div class="caps">${esc(s.name || 'Ученица')}</div></div>
   <form id="sf" class="sec">
    <div class="form-row"><label class="lbl">Имя и фамилия</label><input class="field sm" name="name" value="${esc(s.name)}" required></div>
    <div class="form-row"><label class="lbl">Почта</label><input class="field sm" name="email" type="email" value="${esc(s.email || '')}"></div>
    <div class="form-row"><label class="lbl">Курс</label><div class="seg" style="margin-top:6px">${[['basic', 'BASIC · 3 дня'], ['vip', 'VIP · 6 дней']].map(([k, t]) => `<button type="button" data-course="${k}" class="${(s.course || 'vip') === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <div class="form-row"><label class="lbl">Старт стажировки (первый день после практики)</label><input class="field sm" name="start_date" type="date" value="${esc(s.start_date || '')}"></div>
    ${id === 'new' ? `<div class="form-row"><label class="lbl">Telegram ID (если проходила теорию в Телеграме)</label><input class="field sm" name="tg_user_id" inputmode="numeric" placeholder="необязательно"></div>` : ''}
    <div class="form-row"><label class="lbl">Заметка для себя</label><textarea class="field" name="note">${esc(s.note || '')}</textarea></div>
    <button class="btn">${id === 'new' ? 'Добавить' : 'Сохранить'}</button></form>
   ${link ? `<div class="sec"><span class="lbl">Вход для ученицы</span>
     <div class="card copy"><div class="grow">${esc(link)}</div><button class="link" data-copy="${esc(link)}">Копировать</button></div>
     <div class="small" style="margin:8px 4px 0">Отправьте ссылку ученице: она откроет её и сразу войдёт. Или вход по почте и коду: <b style="color:var(--bd)">${esc(s.login_code)}</b></div>
     <button class="btn ghostb sm" id="nc" style="margin-top:12px">Новый код и ссылка</button></div>
    <div class="sec card" style="padding:16px 18px"><label style="display:flex;gap:12px;align-items:center"><input type="checkbox" id="th" ${s.theory_done ? 'checked' : ''}><span class="p">Теория пройдена (ключ «Теория»)</span></label>
     <label style="display:flex;gap:12px;align-items:center;margin-top:12px"><input type="checkbox" id="ms" ${s.master_awarded ? 'checked' : ''}><span class="p">Статус KEY MASTER выдан (четвёртый ключ)</span></label></div>
    ${s.goal ? `<div class="sec card" style="padding:16px 18px"><div class="lbl">Её цель</div><div class="p" style="margin-top:6px">${esc(s.goal)}</div></div>` : ''}
    ${s.req && s.start_date ? `<div class="sec card" style="padding:16px 18px"><div class="sech"><span class="lbl">Задания</span><span class="lbl">${s.req.done} / ${s.req.total}</span></div>
      <div class="bar" style="margin-top:12px"><i style="width:${s.req.total ? Math.round(s.req.done / s.req.total * 100) : 0}%"></i></div>
      <div class="small" style="margin-top:10px">${s.req.complete ? 'Всё принято, сертификат можно выдавать' : 'Сдать до ' + fdate(s.req.end_date) + (s.extend_days ? ' (продлено на ' + s.extend_days + ' дн.)' : '')}</div>
      ${s.req.sections.map(sec => `<div class="small" style="margin-top:8px"><b style="color:var(--bd);font-weight:500">${esc(sec.title)}:</b> ${sec.items.filter(x => x.status === 'done').length} из ${sec.items.length}${sec.items.filter(x => x.status === 'redo').length ? ' · на доработке ' + sec.items.filter(x => x.status === 'redo').length : ''}</div>`).join('')}
      <button class="btn ghostb sm" id="ext" style="margin-top:14px">Продлить срок</button></div>` : ''}` : ''}`, { narrow: true });
  $app.querySelectorAll('[data-course]').forEach(b => b.onclick = () => { s.course = b.dataset.course; $app.querySelectorAll('[data-course]').forEach(x => x.classList.toggle('on', x === b)); });
  const ex = document.getElementById('ext'); if (ex) ex.onclick = () => sheet(`<div class="lbl">Стажировка</div><div class="caps" style="font-size:30px;margin-top:10px">Продлить срок</div>
     <div class="p" style="margin:12px 0 16px">Сейчас сдать до ${fdate(s.req.end_date)}. На сколько продлить?</div>
     ${[[7, 'На 1 неделю'], [14, 'На 2 недели'], [30, 'На месяц']].map(([d, t]) => `<button class="btn ghostb" data-d="${d}" style="margin-bottom:8px">${t}</button>`).join('')}
     ${s.extend_days ? '<button class="link" data-d="-7" style="margin-top:8px">Убрать неделю продления</button>' : ''}`, (el, close) => {
     el.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => { await api('/api/km/admin/student/extend', { body: { id: s.id, days: +b.dataset.d } }); close(); toast('Срок изменён'); viewAdminStudent(id); });
   });
  document.getElementById('sf').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    try {
      const r = await api('/api/km/admin/student/save', { body: { id: id === 'new' ? 0 : +id, course: s.course || 'vip', name: f.name.value, email: f.email.value, start_date: f.start_date.value, note: f.note.value, tg_user_id: f.tg_user_id ? f.tg_user_id.value : '' } });
      toast('Сохранено'); go('#/admin/student/' + r.id); if (id !== 'new') viewAdminStudent(r.id);
    } catch (er) { toast(er.message); }
  };
  $app.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Ссылка скопирована'); } catch (e) { toast('Не получилось скопировать'); } });
  const flag = (el, k) => { if (el) el.onchange = () => api('/api/km/admin/student/flags', { body: { id: s.id, [k]: el.checked } }).then(() => toast('Сохранено')); };
  flag(document.getElementById('th'), 'theory_done'); flag(document.getElementById('ms'), 'master_awarded');
  const nc = document.getElementById('nc'); if (nc) nc.onclick = async () => { if (!confirm('Старая ссылка и код перестанут работать. Продолжить?')) return; await api('/api/km/admin/student/flags', { body: { id: s.id, new_code: true } }); viewAdminStudent(s.id); };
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
    <div class="row2"><div class="form-row grow"><label class="lbl">Открыть на день</label><input class="field sm" name="unlock_day" inputmode="numeric" value="${esc(l.unlock_day)}"></div><div class="form-row grow"><label class="lbl">Минут</label><input class="field sm" name="duration_min" inputmode="numeric" value="${esc(l.duration_min || '')}"></div></div>
    <div class="form-row"><label class="lbl">Видео: ссылка YouTube</label><input class="field sm" name="video_url" value="${esc(l.video_url || '')}" placeholder="https://youtu.be/…"></div>
    <div class="form-row"><label class="lbl">Или загрузить видеофайл</label><input type="file" accept="video/*" id="vf"><div class="small" id="vfs">${l.video_file ? 'Файл загружен' : ''}</div><input type="hidden" name="video_file" value="${esc(l.video_file || '')}"></div>
    <div class="form-row"><label class="lbl">Задание</label><textarea class="field" name="task">${esc(l.task || '')}</textarea></div>
    <div class="form-row"><label style="display:flex;gap:10px;align-items:center"><input type="checkbox" name="task_required" ${l.task_required ? 'checked' : ''}><span class="p">Задание обязательное</span></label>
     <label style="display:flex;gap:10px;align-items:center;margin-top:10px"><input type="checkbox" name="task_check" ${l.task_check ? 'checked' : ''}><span class="p">Проверяю сама (иначе засчитывается сразу после отправки)</span></label></div>
    <div class="form-row"><label class="lbl">Тренажёр для ошибки</label><select class="field sm" name="drill_tag"><option value="">Нет, обычный урок</option>${ME.tags.map(t => `<option ${l.drill_tag === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="form-row"><label class="lbl">Конспект</label><textarea class="field" name="konspekt" style="min-height:220px">${esc(l.konspekt || '')}</textarea></div>
    <div class="form-row"><label style="display:flex;gap:10px;align-items:center"><input type="checkbox" name="published" ${l.published ? 'checked' : ''}><span class="p">Показывать ученицам</span></label></div>
    <button class="btn">Сохранить урок</button></form>
   ${l.id ? `<div class="sec"><span class="lbl">Материалы</span>${l.materials.map(m => `<div class="card doc"><div class="ic" data-ext="${esc(((m.url || m.file_id || '').split('.').pop() || '').slice(0, 4).toUpperCase())}"></div><div class="grow" style="font:500 14px Manrope">${esc(m.caption)}</div><button class="link" data-dm="${m.id}">Удалить</button></div>`).join('')}
     <div class="card" style="padding:14px"><input class="field sm" id="mc" placeholder="Название материала"><input class="field sm" id="mu" placeholder="Ссылка (или выберите файл ниже)"><input type="file" id="mf"><button class="btn sm" id="ma" style="margin-top:10px">Добавить материал</button></div></div>
     <button class="btn ghostb sec" id="ld">Удалить урок</button>` : ''}`, { narrow: true });
  const f = document.getElementById('lf');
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
    $app.querySelectorAll('[data-dm]').forEach(b => b.onclick = async () => { await api('/api/km/admin/material/delete', { body: { id: +b.dataset.dm } }); viewAdminLesson(l.id, q); });
    document.getElementById('ld').onclick = async () => { if (!confirm('Удалить урок совсем?')) return; await api('/api/km/admin/lesson/delete', { body: { id: l.id } }); ATAB = 'content'; go('#/admin'); };
  }
}

/* ---------- router ---------- */
async function route() {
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
    if ((x = m(/^\/lesson\/(\d+)$/))) return await viewLesson(x[1]);
    if ((x = m(/^\/theory\/(\d+)$/))) return await viewTheory(x[1]);
    if (path === '/final') return await viewFinal();
    if (path === '/works' || path === '/tasks') return await viewTasks();
    if (path === '/report') return await viewReport(q);
    if ((x = m(/^\/work\/(\d+)$/))) return await viewWork(x[1]);
    if (path === '/ask') return await viewAsk();
    if (path === '/me') return await viewMe();
    if (path === '/admin') return await viewAdmin();
    if ((x = m(/^\/admin\/work\/(\d+)$/))) return await viewAdminWork(x[1]);
    if ((x = m(/^\/admin\/student\/(new|\d+)$/))) return await viewAdminStudent(x[1]);
    if ((x = m(/^\/admin\/lesson\/(new|\d+)$/))) return await viewAdminLesson(x[1], q);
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
