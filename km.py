"""KEY MASTER web app (PWA) backend: email/invite login, стажировка (internship)
blocks with day-based unlock, work reports, Аня's reviews with error tags -> drills.

Mounted into academy_server.H via km.handle_get / km.handle_post.
Existing Telegram Mini App endpoints keep working; a KEY MASTER session token
(header X-KM-Token) resolves to the same academy user id, so the theory
endpoints (/api/bootstrap, /api/lesson, /api/quiz/*, /api/final/*) work in the
web app too.
"""
import datetime as dt, hashlib, hmac, json, mimetypes, os, re, secrets, sqlite3, time, urllib.parse, uuid
from pathlib import Path

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo('Europe/Warsaw')
except Exception:  # pragma: no cover
    TZ = None

try:
    import km_notify as N   # push + e-mail; app keeps working without it
except Exception as _e:  # pragma: no cover
    N = None
    print('KEY MASTER notifications off:', _e)

BASE = Path(__file__).parent
DB_PATH = os.getenv('DB_PATH', str(BASE / 'lessons.db'))
MEDIA_DIR = Path(os.getenv('MEDIA_DIR', str(BASE / 'runtime_media')))
STATIC_ROOT = BASE / 'static'
ADMIN_IDS = [int(x) for x in os.getenv('ADMIN_IDS', '').replace(' ', '').split(',') if x]
ADMIN_EMAILS = {x.strip().lower() for x in os.getenv('KM_ADMIN_EMAILS', '').split(',') if x.strip()}
ADMIN_CODE = os.getenv('KM_ADMIN_CODE', '')
PROGRAM_DAYS = int(os.getenv('KM_PROGRAM_DAYS', '60'))   # Стажировка: 2 months to hand in all homework
WEEKS = 8
# Стажировка checks volumes only, no effects (Аня 2026-12-11)
EFFECTS_BASIC = ['Классика', '2D', '3D']
EFFECTS = {'basic': EFFECTS_BASIC, 'vip': EFFECTS_BASIC + ['4D', '5D']}
COURSE_LABEL = {'basic': 'BASIC · 3 дня практики', 'vip': 'VIP · 6 дней практики'}
SPEED = [('speed_classic', 'Классика за 3:00', ['Классика'], 180), ('speed_volume', 'Объём 2D или 3D за 3:30', ['2D', '3D'], 210)]
WEEK_WORKS = 2
FINAL_TASK = 'Одна работа, которой вы гордитесь: фото и время. Сравните её с первой работой после практики и перечислите, что конкретно изменилось: время, направление, отступ, склейки, аккуратность.'
EMAIL_UID_BASE = 9_000_000_000_000  # synthetic academy user ids for students without Telegram

mimetypes.add_type('application/manifest+json', '.webmanifest')
mimetypes.add_type('image/webp', '.webp')
mimetypes.add_type('audio/mp4', '.m4a')
mimetypes.add_type('audio/webm', '.webm')

TAGS = ['Отступ', 'Направление', 'Склейки', 'Скорость', 'Заполняемость']
_fails = {}


def conn():
    c = sqlite3.connect(DB_PATH, timeout=20)
    c.row_factory = sqlite3.Row
    return c


def rows(sql, a=()):
    with conn() as c:
        return [dict(x) for x in c.execute(sql, a).fetchall()]


def row(sql, a=()):
    with conn() as c:
        x = c.execute(sql, a).fetchone()
        return dict(x) if x else None


MEDIA = '/api/km/media/'
MAX_DEVICES = 2


def serve_media(h, name):
    """Uploaded files with HTTP Range support (iPhone Safari needs it for audio and video)."""
    fp = MEDIA_DIR / Path(urllib.parse.unquote(name)).name
    if not fp.exists():
        h.j({'error': 'Файл не найден'}, 404); return
    size = fp.stat().st_size
    ctype = mimetypes.guess_type(fp.name)[0] or 'application/octet-stream'
    start, end = 0, size - 1
    rng = h.headers.get('Range', '')
    m = re.match(r'bytes=(\d*)-(\d*)', rng)
    if m and (m.group(1) or m.group(2)):
        if m.group(1):
            start = int(m.group(1)); end = int(m.group(2)) if m.group(2) else size - 1
        else:
            start = max(0, size - int(m.group(2)))
        end = min(end, size - 1)
        if start > end:
            h.send_response(416); h.send_header('Content-Range', f'bytes */{size}'); h.end_headers(); return
        h.send_response(206); h.send_header('Content-Range', f'bytes {start}-{end}/{size}')
    else:
        h.send_response(200)
    h.send_header('Content-Type', ctype); h.send_header('Accept-Ranges', 'bytes')
    h.send_header('Content-Length', str(end - start + 1)); h.send_header('Cache-Control', 'private,max-age=86400')
    h.end_headers()
    with fp.open('rb') as f:
        f.seek(start); left = end - start + 1
        while left > 0:
            chunk = f.read(min(1024 * 1024, left))
            if not chunk:
                break
            try:
                h.wfile.write(chunk)
            except (BrokenPipeError, ConnectionResetError):
                return
            left -= len(chunk)


def today():
    return (dt.datetime.now(TZ) if TZ else dt.datetime.now()).date()


def ensure_tables():
    with conn() as c:
        c.executescript('''
CREATE TABLE IF NOT EXISTS km_accounts(id INTEGER PRIMARY KEY AUTOINCREMENT,email TEXT UNIQUE,name TEXT NOT NULL DEFAULT '',
 tg_user_id INTEGER,uid INTEGER UNIQUE,start_date TEXT,role TEXT NOT NULL DEFAULT 'student',login_code TEXT,invite_token TEXT UNIQUE,
 goal TEXT,master_awarded INTEGER NOT NULL DEFAULT 0,theory_done INTEGER NOT NULL DEFAULT 0,note TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,last_seen TEXT);
CREATE TABLE IF NOT EXISTS km_sessions(token TEXT PRIMARY KEY,account_id INTEGER NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS km_blocks(id INTEGER PRIMARY KEY AUTOINCREMENT,order_num INTEGER NOT NULL,title TEXT NOT NULL,subtitle TEXT,
 cover TEXT,description TEXT,kind TEXT NOT NULL DEFAULT 'normal',published INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS km_lessons(id INTEGER PRIMARY KEY AUTOINCREMENT,block_id INTEGER NOT NULL,order_num INTEGER NOT NULL,title TEXT NOT NULL,
 subtitle TEXT,duration_min INTEGER,video_url TEXT,video_file TEXT,konspekt TEXT,task TEXT,task_required INTEGER NOT NULL DEFAULT 1,
 unlock_day INTEGER NOT NULL DEFAULT 1,drill_tag TEXT,published INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS km_materials(id INTEGER PRIMARY KEY AUTOINCREMENT,lesson_id INTEGER NOT NULL,caption TEXT NOT NULL,file_id TEXT,url TEXT,
 note TEXT,order_num INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS km_progress(account_id INTEGER NOT NULL,lesson_id INTEGER NOT NULL,position_sec INTEGER DEFAULT 0,watched INTEGER DEFAULT 0,
 updated_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(account_id,lesson_id));
CREATE TABLE IF NOT EXISTS km_daily(account_id INTEGER NOT NULL,day TEXT NOT NULL,item TEXT NOT NULL,PRIMARY KEY(account_id,day,item));
CREATE TABLE IF NOT EXISTS km_submissions(id INTEGER PRIMARY KEY AUTOINCREMENT,account_id INTEGER NOT NULL,kind TEXT NOT NULL DEFAULT 'work',
 lesson_id INTEGER,volume TEXT,work_time TEXT,photos TEXT,self_tags TEXT,self_note TEXT,status TEXT NOT NULL DEFAULT 'new',
 review_text TEXT,review_voice TEXT,review_tags TEXT,reviewed_at TEXT,seen_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS km_kv(k TEXT PRIMARY KEY,v TEXT);
CREATE TABLE IF NOT EXISTS km_tools(account_id INTEGER PRIMARY KEY,calc TEXT,money TEXT,summary TEXT,updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS km_push(endpoint TEXT PRIMARY KEY,account_id INTEGER NOT NULL,p256dh TEXT NOT NULL,auth TEXT NOT NULL,ua TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS km_lesson_access(account_id INTEGER NOT NULL,lesson_id INTEGER NOT NULL,mode TEXT NOT NULL,PRIMARY KEY(account_id,lesson_id));
CREATE TABLE IF NOT EXISTS km_drill_unlocks(account_id INTEGER NOT NULL,lesson_id INTEGER NOT NULL,submission_id INTEGER,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(account_id,lesson_id));
''')
        for table, col, ddl in (('km_accounts', 'keys_seen', 'INTEGER NOT NULL DEFAULT 0'), ('km_accounts', 'course', "TEXT NOT NULL DEFAULT 'vip'"),
                                ('km_accounts', 'extend_days', 'INTEGER NOT NULL DEFAULT 0'), ('km_accounts', 'certificate_at', 'TEXT'),
                                ('km_lessons', 'task_check', 'INTEGER NOT NULL DEFAULT 0'),
                                ('km_submissions', 'effect', 'TEXT'), ('km_submissions', 'mannequin', 'INTEGER NOT NULL DEFAULT 0'),
                                ('km_submissions', 'timer_sec', 'INTEGER'), ('km_submissions', 'time_manual', 'INTEGER NOT NULL DEFAULT 0'),
                                ('km_submissions', 'verdict', 'TEXT'), ('km_submissions', 'speed_ok', 'INTEGER NOT NULL DEFAULT 0'),
                                ('km_accounts', 'archived', 'INTEGER NOT NULL DEFAULT 0'),
                                ('km_accounts', 'notify_mail', 'INTEGER NOT NULL DEFAULT 1')):
            if col not in {r[1] for r in c.execute(f'PRAGMA table_info({table})').fetchall()}:
                c.execute(f'ALTER TABLE {table} ADD COLUMN {col} {ddl}')
        if not c.execute('SELECT COUNT(*) n FROM km_blocks').fetchone()['n']:
            seed(c)
        if not c.execute("SELECT 1 FROM km_kv WHERE k='mig_20261211_blocks'").fetchone():
            _mig_blocks_20261211(c)
            c.execute("INSERT OR REPLACE INTO km_kv(k,v) VALUES('mig_20261211_blocks','1')")
        if not c.execute("SELECT 1 FROM km_kv WHERE k='mig_20261211_videos'").fetchone():
            for t, u in LESSON_VIDEOS_20261211:   # Аня sent the finished lesson videos 2026-12-11
                c.execute('UPDATE km_lessons SET video_url=? WHERE title=?', (u, t))
            c.execute("INSERT OR REPLACE INTO km_kv(k,v) VALUES('mig_20261211_videos','1')")
        if not c.execute("SELECT 1 FROM km_kv WHERE k='mig_20261211_video9'").fetchone():
            c.execute("UPDATE km_lessons SET video_url='https://youtu.be/2ItUFgWR7Kc' WHERE title='Рассылки'")
            c.execute("INSERT OR REPLACE INTO km_kv(k,v) VALUES('mig_20261211_video9','1')")
    _start_daily()


LESSON_VIDEOS_20261211 = [('Почему дома получается хуже', 'https://youtu.be/aTQ9IJJyVSE'), ('Как не бросить', 'https://youtu.be/J3uXa0JLM2w'), ('Цели и время', 'https://youtu.be/7DpQn1T6zu8'), ('Где практиковаться', 'https://youtu.be/v6NT-vjNXoY'), ('Модели', 'https://youtu.be/LLDl6nJAVEg'), ('Консультация', 'https://youtu.be/Vv9q8_AyZ-o'), ('Сложные клиентки', 'https://youtu.be/2ZCVTVU2imY'), ('Коррекция', 'https://youtu.be/-icby27CcYs'), ('Рассылки', 'https://youtu.be/2ItUFgWR7Kc')]


def _mig_blocks_20261211(c):
    """Аня 2026-12-11: hide «Страх начать», move «Цена на старте» into Старт,
    blocks in order Мышление, Старт, Сервис, Скорость, Профиль, …, Документы и налоги; Бонусы and Тренажёры go last."""
    c.execute("UPDATE km_lessons SET published=0 WHERE title='Страх начать'")
    st = c.execute("SELECT id FROM km_blocks WHERE title='Старт'").fetchone()
    if st:
        n = c.execute('SELECT COALESCE(MAX(order_num),0)+1 n FROM km_lessons WHERE block_id=?', (st['id'],)).fetchone()['n']
        c.execute("UPDATE km_lessons SET block_id=?,order_num=? WHERE title='Цена на старте' AND block_id<>?", (st['id'], n, st['id']))
    want = ['Мышление', 'Старт', 'Сервис', 'Скорость', 'Профиль']
    bl = c.execute('SELECT id,title,kind,order_num FROM km_blocks ORDER BY order_num,id').fetchall()
    first = [b for t in want for b in bl if b['title'] == t and b['kind'] not in ('bonus', 'drills')]
    docs = [b for b in bl if b['title'] == 'Документы и налоги']
    tail = [b for b in bl if b['kind'] == 'bonus'] + [b for b in bl if b['kind'] == 'drills']
    mid = [b for b in bl if b not in first and b not in docs and b not in tail]
    final = [b for b in mid if 'конце' in (b['title'] or '').lower()]
    mid = [b for b in mid if b not in final]
    for i, b in enumerate(first + mid + docs + final + tail, 1):
        c.execute('UPDATE km_blocks SET order_num=? WHERE id=?', (i, b['id']))


# ---------------------------------------------------------------- seed content
def _reading(name):
    """Конспект for a lesson: the written summary in km_content/konspekty/ (Аня 2026-12-11: a real summary, not her words);
    falls back to the reading text (teleprompter) without the title line and slide markers."""
    k = BASE / 'km_content' / 'konspekty' / (name.split(' - ')[0] + '.md')
    if k.exists():
        return k.read_text(encoding='utf-8').strip()
    p = BASE / 'km_content' / name
    if not p.exists():
        return ''
    t = p.read_text(encoding='utf-8')
    t = re.sub(r'^.*\n', '', t, count=1)
    t = re.sub(r'\n?—\s*СЛАЙД\s*\d+\s*—\n?', '\n', t)
    return re.sub(r'\n{3,}', '\n\n', t).strip()


def seed(c):
    data = json.loads((BASE / 'km_content' / 'program.json').read_text(encoding='utf-8'))
    for bi, b in enumerate(data['blocks'], 1):
        bid = c.execute('INSERT INTO km_blocks(order_num,title,subtitle,cover,description,kind) VALUES(?,?,?,?,?,?)',
                        (bi, b['title'], b.get('subtitle', ''), b.get('cover', ''), b.get('description', ''), b.get('kind', 'normal'))).lastrowid
        for li, l in enumerate(b['lessons'], 1):
            lid = c.execute('''INSERT INTO km_lessons(block_id,order_num,title,subtitle,duration_min,video_url,konspekt,task,task_required,unlock_day,drill_tag,task_check)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?)''', (bid, li, l['title'], l.get('subtitle', ''), l.get('duration'), l.get('video_url', ''),
                                                  _reading(l['reading']) if l.get('reading') else l.get('konspekt', ''), l.get('task', ''),
                                                  int(l.get('required', 1)), int(l.get('day', 1)), l.get('drill_tag'), int(l.get('check', 0)))).lastrowid
            for mi, m in enumerate(l.get('materials', []), 1):
                c.execute('INSERT INTO km_materials(lesson_id,caption,url,note,order_num) VALUES(?,?,?,?,?)',
                          (lid, m['caption'], m.get('url', ''), m.get('note', ''), mi))


# ---------------------------------------------------------------- accounts
def new_uid(c):
    n = c.execute('SELECT COALESCE(MAX(uid),?) m FROM km_accounts WHERE uid>=?', (EMAIL_UID_BASE, EMAIL_UID_BASE)).fetchone()['m']
    return int(n) + 1


def code6():
    return f'{secrets.randbelow(900000) + 100000}'


def account_by_token(tok):
    if not tok:
        return None
    return row('SELECT a.* FROM km_sessions s JOIN km_accounts a ON a.id=s.account_id WHERE s.token=?', (tok,))


def uid_for_token(tok):
    try:
        a = account_by_token(tok)
    except sqlite3.Error:
        a = None
    return (int(a['uid']), a) if a else (0, None)


def new_session(aid):
    tok = secrets.token_urlsafe(32)
    with conn() as c:
        c.execute('INSERT INTO km_sessions(token,account_id) VALUES(?,?)', (tok, aid))
        c.execute('UPDATE km_accounts SET last_seen=CURRENT_TIMESTAMP WHERE id=?', (aid,))
        r = c.execute('SELECT role FROM km_accounts WHERE id=?', (aid,)).fetchone()
        if r and r[0] != 'admin':  # Аня 2026-12-11: a student stays signed in on at most 2 devices
            c.execute('''DELETE FROM km_sessions WHERE account_id=? AND rowid NOT IN
                         (SELECT rowid FROM km_sessions WHERE account_id=? ORDER BY rowid DESC LIMIT ?)''', (aid, aid, MAX_DEVICES))
    return tok


def ensure_student_row(c, uid, name):
    c.execute('INSERT OR IGNORE INTO students(user_id,username,full_name) VALUES(?,?,?)', (uid, '', name))


def is_admin(a):
    return bool(a and (a['role'] == 'admin' or (a.get('tg_user_id') and int(a['tg_user_id']) in ADMIN_IDS)))


def program_day(a):
    if a and not a.get('start_date') and is_admin(a):
        return 1   # Аня 2026-12-11: her own login shows the Стажировка as a student sees it on day 1
    if not a or not a.get('start_date'):
        return None
    try:
        s = dt.date.fromisoformat(a['start_date'])
    except ValueError:
        return None
    return (today() - s).days + 1


def theory_state(a):
    """Theory progress from the existing academy tables."""
    uid = int(a['uid'])
    ls = rows('''SELECT l.id,l.order_num FROM lessons l LEFT JOIN academy_lesson_settings s ON s.lesson_id=l.id
                 WHERE COALESCE(s.published,1)=1 AND l.order_num>1''')
    passed = {x['lesson_id'] for x in rows('SELECT DISTINCT lesson_id FROM attempts WHERE user_id=? AND passed=1', (uid,))}
    st = row('SELECT current_lesson_order FROM students WHERE user_id=?', (uid,)) or {}
    cur = int(st.get('current_lesson_order') or 1)
    done = sum(1 for l in ls if l['id'] in passed or int(l['order_num']) < cur)
    final = bool(row('SELECT id FROM academy_final_attempts WHERE user_id=? AND passed=1', (uid,)))
    return {'done': done, 'total': len(ls), 'final_passed': final, 'complete': bool(a.get('theory_done')) or final}


def keys_for(a, day, req=None):
    th = theory_state(a)
    req = req or requirements(a)
    k2 = day is not None and day >= 1
    k1 = th['complete'] or k2  # on internship theory and practice are done
    master = req['complete'] or bool(a.get('master_awarded'))
    # three keys: Теория, Практика, Стажировка (Аня 2026-12-11)
    k3 = 'full' if master else ('half' if k2 else 'off')
    return [{'name': 'Теория', 'state': 'full' if k1 else ('half' if th['done'] else 'off')},
            {'name': 'Практика', 'state': 'full' if k2 else 'off'},
            {'name': 'Стажировка', 'state': k3}]


def end_date(a):
    if not a.get('start_date'):
        return None
    return dt.date.fromisoformat(a['start_date']) + dt.timedelta(days=PROGRAM_DAYS - 1 + int(a.get('extend_days') or 0))


def _status(subs):
    """subs: newest first, all for one requirement."""
    if any(x.get('verdict') == 'accepted' for x in subs):
        return 'done', next(x for x in subs if x.get('verdict') == 'accepted')['id']
    if not subs:
        return 'todo', None
    x = subs[0]
    return ('redo' if x.get('verdict') == 'redo' else 'pending'), x['id']


def requirements(a):
    """Everything that must be accepted for the KEY MASTER certificate."""
    end = end_date(a)
    subs = rows('SELECT id,kind,lesson_id,effect,mannequin,timer_sec,speed_ok,status,verdict,created_at FROM km_submissions WHERE account_id=? ORDER BY id DESC', (a['id'],))
    if end:
        subs = [x for x in subs if (x['created_at'] or '')[:10] <= end.isoformat()]
    course = a.get('course') if a.get('course') in EFFECTS else 'vip'
    item = lambda key, title, st, sid, note='', kind='task': {'key': key, 'title': title, 'status': st, 'sub_id': sid, 'note': note, 'kind': kind}
    eff = []
    for e in EFFECTS[course]:
        st, sid = _status([x for x in subs if x['kind'] == 'work' and x['effect'] == e])
        eff.append(item('effect:' + e, 'Наращивание: ' + e, st, sid, 'на манекене' if sid and any(x['id'] == sid and x['mannequin'] for x in subs) else '', 'volume'))
        eff[-1]['effect'] = e
    # no stopwatch: the student writes her time in the description, Аня ticks «время в норме» when accepting
    speed = []
    for key, title, effs, mx in SPEED:
        ok = [x for x in subs if x['kind'] == 'work' and x['effect'] in effs and not x['mannequin'] and x['verdict'] == 'accepted' and x['speed_ok']]
        speed.append(item(key, 'Скорость: ' + title, 'done' if ok else 'todo', ok[0]['id'] if ok else None, 'время пишете в отчёте, Аня отметит', 'speed'))
    wear = [x for x in subs if x['kind'] == 'wear']
    nw = sum(1 for x in wear if x['verdict'] == 'accepted')
    rest = [x for x in wear if x['verdict'] != 'accepted']
    wst, wsid = ('done', None) if nw >= 2 else _status(rest)
    wear_it = item('wear', 'Носка: 2 отчёта', wst, wsid, f'{min(nw, 2)} из 2', 'wear')
    client_it = item('client', 'Первая платная клиентка', *_status([x for x in subs if x['kind'] == 'client']), '', 'client')
    final_it = item('final', 'Итоговая работа', *_status([x for x in subs if x['kind'] == 'final']), FINAL_TASK, 'final')
    states = lesson_states(a)
    sections, tasks = [], []
    blocks = rows("SELECT id,title,subtitle,kind FROM km_blocks WHERE published=1 AND kind NOT IN ('drills','bonus') ORDER BY order_num")
    for b in blocks:
        its = []
        for l in rows("SELECT id,title,task,task_required,order_num FROM km_lessons WHERE block_id=? AND published=1 AND drill_tag IS NULL ORDER BY order_num", (b['id'],)):
            lst = states.get(l['id'], ('locked', None))
            if l['task'] and l['task_required']:
                st, sid = _status([x for x in subs if x['kind'] == 'task' and x['lesson_id'] == l['id']])
                if st == 'todo' and lst[0] == 'locked':
                    st = 'locked'
                it = item('task:%d' % l['id'], l['title'], st, sid, lock_reason(lst) if st == 'locked' else '', 'task')
                it['lesson_id'] = l['id']; it['task'] = l['task']
                its.append(it); tasks.append(it)
            if l['title'] == 'Модели':   # «отработайте все объёмы с обучения» is the homework of this lesson
                for e in eff:
                    e['lesson_id'] = l['id']
                    if e['status'] == 'todo' and lst[0] == 'locked':
                        e['status'] = 'locked'
                its += eff
        if b['title'].startswith('Скорость'):
            its += speed
        if b['title'].startswith('Сервис'):
            its += [wear_it, client_it]
        if its:
            sections.append({'key': 'b%d' % b['id'], 'title': b['title'], 'items': its})
    placed = {id(x) for sec in sections for x in sec['items']}
    extra = [x for x in eff + speed + [wear_it, client_it] if id(x) not in placed]
    sections.append({'key': 'final', 'title': 'В конце стажировки', 'items': extra + [final_it]})
    allit = [x for sec in sections for x in sec['items']]
    done = sum(1 for x in allit if x['status'] == 'done')
    out = {'sections': sections, 'done': done, 'total': len(allit), 'complete': bool(allit) and done == len(allit),
           'tasks_complete': bool(tasks) and all(x['status'] == 'done' for x in tasks),
           'end_date': end.isoformat() if end else None, 'days_left': (end - today()).days if end else None,
           'certificate_at': a.get('certificate_at'), 'course': course, 'course_label': COURSE_LABEL[course]}
    if out['complete'] and not a.get('certificate_at') and a.get('id'):
        with conn() as c:
            c.execute('UPDATE km_accounts SET certificate_at=? WHERE id=?', (today().isoformat(), a['id']))
        out['certificate_at'] = today().isoformat()
    return out


def lesson_states(a):
    """Lessons open one after another: the next one opens when the homework of the previous one is handed in
    (Аня 2026-12-11: «не от дней, а от заданий»). Drills and bonus files are always open.
    Returns {lesson_id: (state, title of the lesson whose homework is still missing)}."""
    day = program_day(a)
    started = day is not None and day >= 1
    ls = rows('''SELECT l.id,l.title,l.task,l.task_required,l.drill_tag,b.kind FROM km_lessons l JOIN km_blocks b ON b.id=l.block_id
                 WHERE l.published=1 AND b.published=1 ORDER BY b.order_num,l.order_num''')
    handed = {x['lesson_id'] for x in rows("SELECT DISTINCT lesson_id FROM km_submissions WHERE account_id=? AND kind='task' AND lesson_id IS NOT NULL", (a['id'],))}
    watched = {x['lesson_id'] for x in rows('SELECT lesson_id FROM km_progress WHERE account_id=? AND watched=1', (a['id'],))}
    access = {x['lesson_id']: x['mode'] for x in rows('SELECT lesson_id,mode FROM km_lesson_access WHERE account_id=?', (a['id'],))}
    out, blocker, first_lock = {}, None, True
    for l in ls:
        ov = access.get(l['id'])   # Аня can open or close any lesson for one student by hand
        if is_admin(a):   # Аня sees every lesson open
            ov = 'open'
        if ov == 'closed':
            out[l['id']] = ('locked', '#closed'); continue
        if ov == 'open':
            ht = bool(l['task']) and l['task_required']
            out[l['id']] = ('done' if (l['id'] in handed if ht else l['id'] in watched) else 'open', None); continue
        if l['drill_tag'] or l['kind'] in ('drills', 'bonus'):
            out[l['id']] = ('open', None); continue
        has_task = bool(l['task']) and l['task_required']
        if started and has_task and l['id'] in handed:   # already handed in stays done, even if Аня reorders lessons later
            out[l['id']] = ('done', None); continue
        if not started or blocker:
            out[l['id']] = ('locked', blocker if first_lock else '…'); first_lock = False; continue
        done = l['id'] in handed if has_task else l['id'] in watched
        out[l['id']] = ('done' if done else 'open', None)
        if has_task and not done:
            blocker = l['title']
    return out


def lesson_state(l, a, day, watched, unlocked_drills, states=None):
    st = (states or lesson_states(a)).get(l['id'], ('locked', None))
    return st[0]


def unlock_date(a, l):
    return None  # lessons no longer open by date


def lock_reason(st):
    if st[1] == '#closed':
        return 'когда Аня откроет'
    if st[1] == '…':
        return 'по порядку, после предыдущих уроков'
    return ('после домашки «%s»' % st[1]) if st[1] else 'после старта стажировки'


def cover_src(cover):
    """Block cover: a file shipped with the app (img/...) or a picture Аня uploaded in her cabinet (runtime:...)."""
    c = cover or 'img/c-kafe.jpg'
    return (MEDIA + urllib.parse.quote(Path(c[8:]).name)) if c.startswith('runtime:') else '/app/' + c


def lessons_view(a):
    day = program_day(a)
    watched = {x['lesson_id'] for x in rows('SELECT lesson_id FROM km_progress WHERE account_id=? AND watched=1', (a['id'],))}
    drills = {x['lesson_id'] for x in rows('SELECT lesson_id FROM km_drill_unlocks WHERE account_id=?', (a['id'],))}
    blocks = rows('SELECT * FROM km_blocks WHERE published=1 ORDER BY order_num')
    ls = rows('SELECT id,block_id,order_num,title,subtitle,duration_min,unlock_day,drill_tag,task,task_required FROM km_lessons WHERE published=1 ORDER BY block_id,order_num')
    states = lesson_states(a)
    for l in ls:
        st = states.get(l['id'], ('locked', None))
        l['state'] = st[0]
        l['unlock_date'] = None
        l['lock_reason'] = lock_reason(st) if st[0] == 'locked' else ''
        l['for_you'] = l['id'] in drills
    for b in blocks:
        b['cover_src'] = cover_src(b.get('cover'))
        b['lessons'] = [l for l in ls if l['block_id'] == b['id']]
        b['done'] = sum(1 for l in b['lessons'] if l['state'] == 'done')
        b['open'] = sum(1 for l in b['lessons'] if l['state'] != 'locked')
        b['minutes'] = sum(int(l['duration_min'] or 0) for l in b['lessons'])
    return day, blocks, ls


def me(a):
    day, blocks, ls = lessons_view(a)
    t = today().isoformat()
    daily = {x['item'] for x in rows('SELECT item FROM km_daily WHERE account_id=? AND day=?', (a['id'], t))}
    nxt = next((l for l in ls if l['state'] == 'open' and not l['drill_tag']), None)
    sub_today = row("SELECT id FROM km_submissions WHERE account_id=? AND kind='work' AND date(created_at)=date('now')", (a['id'],))
    last_review = row("SELECT id,kind,volume,effect,verdict,review_text,review_voice,review_tags,reviewed_at,seen_at FROM km_submissions WHERE account_id=? AND status='reviewed' ORDER BY reviewed_at DESC LIMIT 1", (a['id'],))
    if last_review:
        last_review['review_tags'] = json.loads(last_review['review_tags'] or '[]')
    unseen = row("SELECT COUNT(*) n FROM km_submissions WHERE account_id=? AND status='reviewed' AND seen_at IS NULL", (a['id'],))['n']
    drills = rows('''SELECT l.id,l.title,l.drill_tag FROM km_drill_unlocks d JOIN km_lessons l ON l.id=d.lesson_id
                     WHERE d.account_id=? ORDER BY d.created_at DESC''', (a['id'],))
    started = day is not None and day >= 1
    req = requirements(a)
    mon = today() - dt.timedelta(days=today().weekday())
    wk = [mon + dt.timedelta(days=i) for i in range(7)]
    bund = {x['day'] for x in rows("SELECT day FROM km_daily WHERE account_id=? AND item='bundles' AND day>=?", (a['id'], mon.isoformat()))}
    wsubs = rows("SELECT date(created_at) d FROM km_submissions WHERE account_id=? AND kind IN ('work','client') AND date(created_at)>=?", (a['id'], mon.isoformat()))
    wdays = {x['d'] for x in wsubs}
    out = {
        'account': {k: a.get(k) for k in ('id', 'name', 'email', 'start_date', 'goal', 'master_awarded', 'course')},
        'is_admin': is_admin(a), 'day': day, 'program_days': PROGRAM_DAYS,
        'stage': 'internship' if started else ('practice' if a.get('start_date') else 'theory'),
        'week': min(WEEKS, (day - 1) // 7 + 1) if started else 0, 'weeks': WEEKS, 'reqs': req,
        'week_works': len(wsubs), 'week_target': WEEK_WORKS,
        'week_days': [{'date': d.isoformat(), 'bundles': d.isoformat() in bund, 'work': d.isoformat() in wdays} for d in wk],
        'keys': keys_for(a, day, req), 'keys_seen': a.get('keys_seen') or 0, 'theory': theory_state(a),
        'today': {'lesson': nxt, 'bundles': 'bundles' in daily, 'report': bool(sub_today)},
        'blocks': blocks, 'last_review': last_review, 'unseen_reviews': unseen, 'drills': drills, 'tags': TAGS,
        'schedule': rows('SELECT * FROM academy_schedule WHERE user_id=? ORDER BY event_date,event_time,order_num,id', (int(a['uid']),)),
    }
    if is_admin(a):
        out['admin_queue'] = row("SELECT COUNT(*) n FROM km_submissions WHERE status='new'")['n']
    return out


def _lock_bonus(mats, states):
    """Аня 2026-12-11: a bonus file opens together with the lesson it belongs to.
    A file that is also attached to a normal lesson stays locked (no link) until that lesson opens."""
    nb = [x['id'] for x in rows("SELECT id FROM km_blocks WHERE published=1 AND kind NOT IN ('bonus','drills') ORDER BY order_num")]
    for m in mats:
        key = m.get('url') or m.get('file_id') or ''
        if not key:
            continue
        hosts = rows('''SELECT l.id,l.title,b.id bid,b.title btitle FROM km_materials m JOIN km_lessons l ON l.id=m.lesson_id
                        JOIN km_blocks b ON b.id=l.block_id WHERE (m.url=? OR m.file_id=?) AND l.published=1 AND b.published=1
                        AND b.kind NOT IN ('bonus','drills') ORDER BY b.order_num,l.order_num''', (key, key))
        if not hosts or any(states.get(h['id'], ('locked',))[0] != 'locked' for h in hosts):
            continue
        h = hosts[0]
        n = nb.index(h['bid']) + 1 if h['bid'] in nb else ''
        m['href'] = ''
        m['locked'] = True
        m['lock_note'] = f"Откроется вместе с уроком «{h['title']}», блок {n} «{h['btitle']}»"


def lesson_detail(a, lid):
    l = row('SELECT * FROM km_lessons WHERE id=? AND published=1', (lid,))
    if not l:
        return None, 'Урок не найден'
    day = program_day(a)
    states = lesson_states(a)
    if not is_admin(a) and states.get(lid, ('locked',))[0] == 'locked':
        return None, 'Урок откроется ' + lock_reason(states.get(lid, ('locked', None)))
    b = row('SELECT id,title,subtitle,order_num FROM km_blocks WHERE id=?', (l['block_id'],))
    l['block'] = b
    l['materials'] = rows('SELECT * FROM km_materials WHERE lesson_id=? ORDER BY order_num', (lid,))
    for m in l['materials']:
        fid = m.get('file_id') or ''
        m['href'] = m.get('url') or ((MEDIA + urllib.parse.quote(Path(fid[8:]).name)) if fid.startswith('runtime:') else '')
    if not is_admin(a) and row("SELECT kind FROM km_blocks WHERE id=?", (l['block_id'],))['kind'] == 'bonus':
        _lock_bonus(l['materials'], states)
    vf = l.get('video_file') or ''
    l['video_src'] = (MEDIA + urllib.parse.quote(Path(vf[8:]).name)) if vf.startswith('runtime:') else ''
    m = re.search(r'(?:youtu\.be/|v=|embed/|shorts/)([A-Za-z0-9_-]{6,})', l.get('video_url') or '')
    l['youtube_id'] = m.group(1) if m else ''
    p = row('SELECT * FROM km_progress WHERE account_id=? AND lesson_id=?', (a['id'], lid)) or {}
    l['position_sec'] = p.get('position_sec', 0)
    l['watched'] = bool(p.get('watched'))
    l['siblings'] = [dict(x, state=states.get(x['id'], ('locked', None))[0]) for x in
                     rows('SELECT id,order_num,title,duration_min,unlock_day,drill_tag FROM km_lessons WHERE block_id=? AND published=1 ORDER BY order_num', (l['block_id'],))]
    watched = {x['lesson_id'] for x in rows('SELECT lesson_id FROM km_progress WHERE account_id=? AND watched=1', (a['id'],))}
    for s in l['siblings']:
        s['unlock_date'] = None
        s['lock_reason'] = lock_reason(states.get(s['id'], ('locked', None))) if s['state'] == 'locked' else ''
    l['my_submissions'] = rows("SELECT id,status,verdict,created_at,self_note FROM km_submissions WHERE account_id=? AND lesson_id=? ORDER BY id DESC", (a['id'], lid))
    return l, ''


def submission_out(s):
    s = dict(s)
    for k in ('photos', 'self_tags', 'review_tags'):
        s[k] = json.loads(s.get(k) or '[]')
    s['photo_urls'] = [MEDIA + urllib.parse.quote(Path(p[8:]).name) for p in s['photos'] if str(p).startswith('runtime:')]
    rv = s.get('review_voice') or ''
    s['voice_url'] = (MEDIA + urllib.parse.quote(Path(rv[8:]).name)) if rv.startswith('runtime:') else ''
    if s.get('lesson_id'):
        l = row('SELECT title FROM km_lessons WHERE id=?', (s['lesson_id'],))
        s['lesson_title'] = (l or {}).get('title', '')
    s['number'] = row('SELECT COUNT(*) n FROM km_submissions WHERE account_id=? AND kind=? AND id<=?', (s['account_id'], s['kind'], s['id']))['n']
    return s


def save_upload(handler, kind):
    name = Path(urllib.parse.unquote(handler.headers.get('X-File-Name', 'file.bin'))).name
    length = int(handler.headers.get('Content-Length', '0') or 0)
    limit = (300 if kind == 'admin' else 100) * 1024 * 1024  # students may attach short videos
    if length <= 0:
        return None, 'Пустой файл'
    if length > limit:
        return None, 'Файл слишком большой'
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    safe = uuid.uuid4().hex + '_' + re.sub(r'[^A-Za-z0-9._-]+', '_', name)[-60:]
    fp = MEDIA_DIR / safe
    left = length
    with fp.open('wb') as out:
        while left > 0:
            chunk = handler.rfile.read(min(1024 * 1024, left))
            if not chunk:
                break
            out.write(chunk)
            left -= len(chunk)
    if left:
        fp.unlink(missing_ok=True)
        return None, 'Загрузка оборвалась'
    return 'runtime:' + safe, ''


DEFAULT_PHRASES = ['Очень аккуратно, так держать!', 'Проверь направление во внешнем уголке.', 'Отступ местами большой, смотри внутренний уголок.',
                   'Есть склейки, прочёсывай после каждого участка.', 'Сделай ещё одну работу этим объёмом и пришли.']


def student_detail(sid):
    """Everything Аня may want to see about one student (2026-12-11: «всё, что может быть, я должна видеть»)."""
    a = row("SELECT * FROM km_accounts WHERE id=? AND role='student'", (sid,))
    if not a:
        return None
    day, blocks, ls = lessons_view(a)
    prog = {x['lesson_id']: x for x in rows('SELECT * FROM km_progress WHERE account_id=?', (sid,))}
    access = {x['lesson_id']: x['mode'] for x in rows('SELECT lesson_id,mode FROM km_lesson_access WHERE account_id=?', (sid,))}
    subs = rows('SELECT * FROM km_submissions WHERE account_id=? ORDER BY id DESC', (sid,))
    for b in blocks:
        for l in b['lessons']:
            p = prog.get(l['id']) or {}
            l['watched'] = bool(p.get('watched')); l['position_sec'] = p.get('position_sec') or 0
            l['access'] = access.get(l['id'], 'auto')
            hw = [x for x in subs if x['kind'] == 'task' and x['lesson_id'] == l['id']]
            l['hw'] = _status(hw)[0] if hw else ('todo' if l.get('task') else None)
            l['hw_id'] = hw[0]['id'] if hw else None
    req = requirements(a)
    a['day'] = day
    a['theory'] = theory_state(a)
    a['keys'] = keys_for(a, day, req)
    a['stage'] = 'internship' if day is not None and day >= 1 else ('practice' if a.get('start_date') else 'theory')
    return {'account': a, 'blocks': blocks, 'reqs': req, 'works': [submission_out(x) for x in subs if x['kind'] != 'question'],
            'questions': [submission_out(x) for x in subs if x['kind'] == 'question'],
            'drills': rows('''SELECT l.id,l.title,l.drill_tag,d.created_at FROM km_drill_unlocks d JOIN km_lessons l ON l.id=d.lesson_id WHERE d.account_id=? ORDER BY d.created_at DESC''', (sid,))}


def _move(c, table, rid, direction, group_col):
    """Swap order_num with the neighbour above/below inside the same block/lesson."""
    r = c.execute(f'SELECT * FROM {table} WHERE id=?', (rid,)).fetchone()
    if not r:
        return
    where, args = (f'{group_col}=? AND ', [r[group_col]]) if group_col else ('', [])
    items = [dict(x) for x in c.execute(f'SELECT id,order_num FROM {table} WHERE {where}1=1 ORDER BY order_num,id', args).fetchall()]
    for i, x in enumerate(items):
        c.execute(f'UPDATE {table} SET order_num=? WHERE id=?', (i + 1, x['id']))
    i = next(i for i, x in enumerate(items) if x['id'] == rid)
    j = i - 1 if direction == 'up' else i + 1
    if 0 <= j < len(items):
        c.execute(f'UPDATE {table} SET order_num=? WHERE id=?', (j + 1, items[i]['id']))
        c.execute(f'UPDATE {table} SET order_num=? WHERE id=?', (i + 1, items[j]['id']))


# ---------------------------------------------------------------- notifications (Аня 2026-12-11: письма и пуш)
KIND_NAME = {'work': 'работа', 'task': 'домашка', 'wear': 'носка', 'question': 'вопрос', 'client': 'клиентка', 'final': 'итоговая работа'}


def _vapid():
    r = row("SELECT v FROM km_kv WHERE k='vapid_pem'")
    if r:
        return r['v']
    with conn() as c:
        c.execute("INSERT OR IGNORE INTO km_kv(k,v) VALUES('vapid_pem',?)", (N.new_vapid_pem(),))
    return row("SELECT v FROM km_kv WHERE k='vapid_pem'")['v']


def notify(aid, title, text, url, button='Открыть', mail=True):
    """Push to every device of this account and, if she allows, an e-mail. Runs in the background."""
    if not N:
        return
    a = row('SELECT id,email,notify_mail,archived FROM km_accounts WHERE id=?', (aid,))
    if not a:
        return
    subs = rows('SELECT * FROM km_push WHERE account_id=?', (aid,))
    link = '/app/' + url

    def run():
        if subs:
            pem, subj = _vapid(), 'mailto:' + (N.SMTP_USER or 'hello@anyakay.pl')
            for s in subs:
                st = N.send_push(s, {'title': title, 'body': text, 'url': link}, pem, subj)
                if st in (403, 404, 410):
                    with conn() as c:
                        c.execute('DELETE FROM km_push WHERE endpoint=?', (s['endpoint'],))
        if mail and a.get('notify_mail', 1) and a.get('email'):
            N.send_mail(a['email'], title, title, text, link, button)
    N.later(run)


def notify_admins(title, text, url):
    ids = {x['id'] for x in rows("SELECT id FROM km_accounts WHERE role='admin'")}
    if ADMIN_EMAILS:
        ids |= {x['id'] for x in rows('SELECT id FROM km_accounts WHERE email IN (%s)' % ','.join('?' * len(ADMIN_EMAILS)), tuple(ADMIN_EMAILS))}
    for i in ids:
        notify(i, title, text, url, 'Проверить')


def _short(t, n=140):
    t = ' '.join(str(t or '').split())
    return t if len(t) <= n else t[:n - 1].rsplit(' ', 1)[0] + '…'


_daily_started = False


def _start_daily():
    """Once a day after 10:00 Warsaw: start of стажировка, deadline reminders, a nudge after a week away."""
    global _daily_started
    if _daily_started or not N:
        return
    _daily_started = True

    def loop():
        while True:
            try:
                now = dt.datetime.now(TZ) if TZ else dt.datetime.now()
                key = 'daily_run'
                last = row('SELECT v FROM km_kv WHERE k=?', (key,))
                if now.hour >= 10 and (not last or last['v'] != now.date().isoformat()):
                    with conn() as c:
                        c.execute('INSERT OR REPLACE INTO km_kv(k,v) VALUES(?,?)', (key, now.date().isoformat()))
                    daily_reminders()
            except Exception as e:
                print('km daily error', repr(e))
            time.sleep(1800)
    import threading
    threading.Thread(target=loop, daemon=True).start()


def daily_reminders():
    for a in rows("SELECT * FROM km_accounts WHERE role='student' AND archived=0 AND start_date IS NOT NULL"):
        day = program_day(a)
        if day is None or day < 1:
            continue
        r = requirements(a)
        if r['complete']:
            continue
        left = r['days_left']
        if day == 1:
            notify(a['id'], 'Стажировка началась', 'Первые уроки уже открыты. Начните с первого урока и сдайте к нему домашку.', '#/', 'Начать')
        elif left in (14, 7, 3, 1):
            notify(a['id'], f'До конца стажировки {left} {"день" if left == 1 else "дня" if left in (3,) else "дней"}',
                   f'Сдано {r["done"]} из {r["total"]}. Для сертификата нужно сдать все домашки до {dt.date.fromisoformat(r["end_date"]).strftime("%d.%m")}.', '#/tasks', 'Мои домашки')
        elif left is not None and left >= 0 and a.get('last_seen'):
            try:
                seen = dt.datetime.fromisoformat(a['last_seen']).date()
            except ValueError:
                continue
            away = (today() - seen).days
            if away >= 7 and away % 7 == 0:
                notify(a['id'], 'Вас давно не было в KEY MASTER', f'Сдано {r["done"]} из {r["total"]}. Следующая домашка ждёт вас, это займёт немного времени.', '#/tasks', 'Продолжить')


# ---------------------------------------------------------------- HTTP glue
def _safe(fn, h, *a):
    """Any unexpected error becomes a clear JSON answer instead of a dropped connection."""
    if not str(a[0]).startswith('/api/km/'):
        return False
    try:
        return fn(h, *a)
    except (KeyError, ValueError, TypeError) as e:
        print('km bad request', a[0], repr(e))
        try:
            h.j({'error': 'Неверный запрос'}, 400)
        except Exception:
            pass
        return True
    except Exception as e:
        import traceback; traceback.print_exc()
        try:
            h.j({'error': 'Что-то пошло не так. Попробуйте ещё раз через минуту.'}, 500)
        except Exception:
            pass
        return True


def _token(h):
    return h.headers.get('X-KM-Token', '')


def _acc(h):
    a = account_by_token(_token(h))
    if a:
        with conn() as c:
            c.execute('UPDATE km_accounts SET last_seen=CURRENT_TIMESTAMP WHERE id=?', (a['id'],))
    return a


def _doc_secret():
    r = row("SELECT v FROM km_kv WHERE k='doc_secret'")
    if r:
        return r['v']
    with conn() as c:
        c.execute("INSERT OR IGNORE INTO km_kv(k,v) VALUES('doc_secret',?)", (secrets.token_hex(32),))
    return row("SELECT v FROM km_kv WHERE k='doc_secret'")['v']


def doc_key(a):
    exp = int(time.time()) + 14 * 86400
    msg = f"{a['id']}.{exp}"
    return msg + '.' + hmac.new(_doc_secret().encode(), msg.encode(), 'sha256').hexdigest()[:32]


def _doc_account(k):
    try:
        aid, exp, sig = str(k).split('.')
        ok = hmac.compare_digest(sig, hmac.new(_doc_secret().encode(), f'{aid}.{exp}'.encode(), 'sha256').hexdigest()[:32])
        return row('SELECT * FROM km_accounts WHERE id=?', (int(aid),)) if ok and int(exp) > time.time() else None
    except (ValueError, TypeError):
        return None


def _doc_file(u):
    """Local file behind a material link the app shows, or None."""
    u = urllib.parse.urlparse(u).path
    if u.startswith(MEDIA):
        return MEDIA_DIR / Path(urllib.parse.unquote(u[len(MEDIA):])).name
    m = re.match(r'^/api/material/(\d+)/(?:view|download)$', u)
    if m:
        mat = row('SELECT file_id FROM lesson_materials WHERE id=?', (int(m.group(1)),))
        fid = (mat or {}).get('file_id') or ''
        if fid.startswith('runtime:'):
            return MEDIA_DIR / Path(fid[8:]).name
        if fid.startswith('local:'):
            f = row('SELECT stored_name FROM academy_local_files WHERE key=?', (fid[6:],))
            if f:
                return STATIC_ROOT / 'materials' / Path(f['stored_name']).name
    return None


def serve_doc(h, query):
    """PDF material with the student's e-mail stamped on every page (Аня 2026-12-11: copy protection)."""
    q = urllib.parse.parse_qs(query or '')
    u = (q.get('u') or [''])[0]
    a = _doc_account((q.get('k') or [''])[0])
    if not a:
        h.send_response(302); h.send_header('Location', '/app/#/login'); h.end_headers(); return
    dl = (q.get('dl') or [''])[0] == '1'
    if dl and re.match(r'^/api/material/\d+/view$', u):
        u = u[:-4] + 'download'
    fp = _doc_file(u)
    if not fp or not fp.exists() or fp.suffix.lower() != '.pdf' or not N:
        h.send_response(302); h.send_header('Location', u if (u.startswith('/') and not u.startswith('//') and '\\' not in u) else '/app/'); h.end_headers(); return
    try:
        data = N.stamp_pdf(fp.read_bytes(), a.get('email') or a.get('name') or '')
    except Exception:
        data = fp.read_bytes()
    h.send_response(200); h.send_header('Content-Type', 'application/pdf')
    h.send_header('Content-Disposition', ('attachment' if dl else 'inline') + "; filename*=UTF-8''" + urllib.parse.quote(fp.name))
    h.send_header('Cache-Control', 'private,no-store'); h.send_header('Content-Length', str(len(data))); h.end_headers()
    h.wfile.write(data)


def handle_get(h, path, query):
    return _safe(_handle_get, h, path, query)


def _handle_get(h, path, query):
    if not path.startswith('/api/km/'):
        return False
    if path.startswith(MEDIA):
        serve_media(h, path[len(MEDIA):]); return True
    ensure_tables()
    if path == '/api/km/doc':
        serve_doc(h, query); return True
    a = _acc(h)
    if not a:
        h.j({'error': 'auth'}, 401); return True
    if path == '/api/km/tools':   # «Калькулятор мастера» (Аня 2026-12-11): stored per student, any device
        r = row('SELECT calc,money FROM km_tools WHERE account_id=?', (a['id'],)) or {}
        h.j({'calc': json.loads(r.get('calc') or '{}'), 'money': json.loads(r.get('money') or '[]')}); return True
    if path == '/api/km/me':
        h.j(dict(me(a), doc_key=doc_key(a), wm=(a.get('email') or a.get('name') or ''))); return True
    if path == '/api/km/push/key':
        h.j({'key': N.vapid_public(_vapid()) if N else '', 'mail_ready': bool(N and N.mail_ready()), 'notify_mail': a.get('notify_mail', 1),
             'email': a.get('email') or '', 'devices': row('SELECT COUNT(*) n FROM km_push WHERE account_id=?', (a['id'],))['n']}); return True
    m = re.match(r'^/api/km/lesson/(\d+)$', path)
    if m:
        l, err = lesson_detail(a, int(m.group(1)))
        h.j(l if l else {'error': err}, 200 if l else 404); return True
    if path == '/api/km/works':
        h.j([submission_out(s) for s in rows('SELECT * FROM km_submissions WHERE account_id=? ORDER BY created_at DESC', (a['id'],))]); return True
    m = re.match(r'^/api/km/work/(\d+)$', path)
    if m:
        s = row('SELECT * FROM km_submissions WHERE id=?', (int(m.group(1)),))
        if not s or (s['account_id'] != a['id'] and not is_admin(a)):
            h.j({'error': 'Не найдено'}, 404); return True
        if s['account_id'] == a['id'] and s['status'] == 'reviewed' and not s['seen_at']:
            with conn() as c:
                c.execute('UPDATE km_submissions SET seen_at=CURRENT_TIMESTAMP WHERE id=?', (s['id'],))
        out = submission_out(s)
        out['drills'] = rows('''SELECT l.id,l.title,l.drill_tag FROM km_drill_unlocks d JOIN km_lessons l ON l.id=d.lesson_id WHERE d.submission_id=?''', (s['id'],))
        if is_admin(a):
            st = row('SELECT id,name,start_date FROM km_accounts WHERE id=?', (s['account_id'],))
            out['student'] = st
            out['student_day'] = program_day(st) if st else None
        h.j(out); return True
    if not is_admin(a):
        h.j({'error': 'Нет доступа'}, 403); return True
    # ---- admin
    if path == '/api/km/admin/queue':
        qs = rows("SELECT s.*,a.name student_name FROM km_submissions s JOIN km_accounts a ON a.id=s.account_id WHERE s.status='new' ORDER BY s.created_at")
        done = rows("SELECT s.*,a.name student_name FROM km_submissions s JOIN km_accounts a ON a.id=s.account_id WHERE s.status='reviewed' ORDER BY s.reviewed_at DESC LIMIT 30")
        auto = rows("SELECT s.*,a.name student_name FROM km_submissions s JOIN km_accounts a ON a.id=s.account_id WHERE s.status='auto' ORDER BY s.created_at DESC LIMIT 30")
        h.j({'new': [dict(submission_out(x), student_name=x['student_name']) for x in qs],
             'auto': [dict(submission_out(x), student_name=x['student_name']) for x in auto],
             'done': [dict(submission_out(x), student_name=x['student_name']) for x in done]}); return True
    if path == '/api/km/admin/students':
        st = rows("SELECT * FROM km_accounts WHERE role='student' ORDER BY COALESCE(start_date,'9999') DESC,name")
        for s in st:
            s['day'] = program_day(s)
            s['works'] = row("SELECT COUNT(*) n FROM km_submissions WHERE account_id=? AND kind='work'", (s['id'],))['n']
            s['waiting'] = row("SELECT COUNT(*) n FROM km_submissions WHERE account_id=? AND status='new'", (s['id'],))['n']
            s['theory'] = theory_state(s)
            r = requirements(s)
            s['req'] = {'done': r['done'], 'total': r['total'], 'complete': r['complete'], 'end_date': r['end_date'],
                        'days_left': r['days_left'], 'sections': r['sections'], 'course_label': r['course_label']}
            s['week'] = min(WEEKS, (s['day'] - 1) // 7 + 1) if s['day'] and s['day'] >= 1 else 0
        h.j(st); return True
    m = re.match(r'^/api/km/admin/student/(\d+)$', path)
    if m:
        d = student_detail(int(m.group(1)))
        if d:
            t = row('SELECT summary,updated_at FROM km_tools WHERE account_id=?', (int(m.group(1)),))
            d['tools'] = dict(json.loads(t['summary'] or '{}'), updated_at=t['updated_at']) if t and t.get('summary') else None
        h.j(d or {'error': 'Не найдено'}); return True
    if path == '/api/km/admin/phrases':
        r = row("SELECT v FROM km_kv WHERE k='phrases'")
        h.j(json.loads(r['v']) if r else DEFAULT_PHRASES); return True
    if path == '/api/km/admin/content':
        bl = rows('SELECT * FROM km_blocks ORDER BY order_num')
        for b in bl:
            b['cover_src'] = cover_src(b.get('cover'))
            b['lessons'] = rows('SELECT * FROM km_lessons WHERE block_id=? ORDER BY order_num', (b['id'],))
            for l in b['lessons']:
                l['materials'] = rows('SELECT * FROM km_materials WHERE lesson_id=? ORDER BY order_num', (l['id'],))
        h.j(bl); return True
    h.j({'error': 'not_found'}, 404); return True


def handle_post(h, path):
    return _safe(_handle_post, h, path)


def _handle_post(h, path):
    if not path.startswith('/api/km/'):
        return False
    ensure_tables()
    if path == '/api/km/login':
        return _login(h)
    a = _acc(h)
    if not a:
        h.j({'error': 'auth'}, 401); return True
    aid = a['id']
    if path == '/api/km/tools':
        d = h.body()
        cur = row('SELECT * FROM km_tools WHERE account_id=?', (aid,)) or {}
        vals = {}
        for k in ('calc', 'money', 'summary'):
            v = json.dumps(d[k], ensure_ascii=False) if k in d else cur.get(k)
            if v and len(v) > 300000:
                h.j({'error': 'Слишком много записей'}, 400); return True
            vals[k] = v
        with conn() as c:
            c.execute('''INSERT INTO km_tools(account_id,calc,money,summary,updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP)
                         ON CONFLICT(account_id) DO UPDATE SET calc=excluded.calc,money=excluded.money,summary=excluded.summary,updated_at=CURRENT_TIMESTAMP''',
                      (aid, vals['calc'], vals['money'], vals['summary']))
        h.j({'ok': True}); return True
    if path in ('/api/km/upload', '/api/km/admin/upload'):
        if path.endswith('admin/upload') and not is_admin(a):
            h.j({'error': 'Нет доступа'}, 403); return True
        fid, err = save_upload(h, 'admin' if 'admin' in path else 'student')
        h.j({'ok': True, 'file_id': fid, 'url': MEDIA + fid[8:]} if fid else {'error': err}, 200 if fid else 400); return True
    d = h.body()
    if path == '/api/km/logout':
        with conn() as c:
            c.execute('DELETE FROM km_sessions WHERE token=?', (_token(h),))
        h.j({'ok': True}); return True
    if path == '/api/km/progress':
        lid = int(d['lesson_id'])
        with conn() as c:
            c.execute('''INSERT INTO km_progress(account_id,lesson_id,position_sec,watched) VALUES(?,?,?,?)
                ON CONFLICT(account_id,lesson_id) DO UPDATE SET position_sec=excluded.position_sec,
                watched=MAX(watched,excluded.watched),updated_at=CURRENT_TIMESTAMP''', (aid, lid, int(d.get('position_sec') or 0), 1 if d.get('watched') else 0))
        h.j({'ok': True}); return True
    if path == '/api/km/daily':
        t = today().isoformat(); item = str(d.get('item', 'bundles'))[:20]
        with conn() as c:
            if d.get('done'):
                c.execute('INSERT OR IGNORE INTO km_daily(account_id,day,item) VALUES(?,?,?)', (aid, t, item))
            else:
                c.execute('DELETE FROM km_daily WHERE account_id=? AND day=? AND item=?', (aid, t, item))
        h.j({'ok': True}); return True
    if path == '/api/km/keyseen':
        n = max(0, min(4, int(d.get('n') or 0)))
        with conn() as c:
            c.execute('UPDATE km_accounts SET keys_seen=? WHERE id=?', (n, aid))
        h.j({'ok': True}); return True
    if path == '/api/km/goal':
        with conn() as c:
            c.execute('UPDATE km_accounts SET goal=? WHERE id=?', (str(d.get('goal', ''))[:2000], aid))
        h.j({'ok': True}); return True
    if path == '/api/km/push/subscribe':
        ep, keys = str(d.get('endpoint') or ''), d.get('keys') or {}
        if not ep.startswith('https://') or not keys.get('p256dh') or not keys.get('auth'):
            h.j({'error': 'Неверная подписка'}, 400); return True
        with conn() as c:
            c.execute('INSERT OR REPLACE INTO km_push(endpoint,account_id,p256dh,auth,ua) VALUES(?,?,?,?,?)',
                      (ep[:1000], aid, str(keys['p256dh'])[:200], str(keys['auth'])[:100], str(h.headers.get('User-Agent', ''))[:200]))
        h.j({'ok': True}); return True
    if path == '/api/km/push/unsubscribe':
        with conn() as c:
            c.execute('DELETE FROM km_push WHERE endpoint=? AND account_id=?', (str(d.get('endpoint') or ''), aid))
        h.j({'ok': True}); return True
    if path == '/api/km/notify/settings':
        with conn() as c:
            c.execute('UPDATE km_accounts SET notify_mail=? WHERE id=?', (1 if d.get('mail') else 0, aid))
        h.j({'ok': True}); return True
    if path == '/api/km/notify/test':
        notify(aid, 'Уведомления работают', 'Так будут приходить ответы Ани и напоминания.', '#/me')
        h.j({'ok': True}); return True
    if path == '/api/km/submit':
        kind = d.get('kind') if d.get('kind') in ('work', 'task', 'wear', 'question', 'client', 'final') else 'work'
        photos = [p for p in (d.get('photos') or []) if str(p).startswith('runtime:')][:12]  # photos, videos and voice notes
        note = str(d.get('self_note', '')).strip()[:4000]
        if kind in ('work', 'wear', 'client', 'final') and not photos:
            h.j({'error': 'Добавьте хотя бы одно фото'}, 400); return True
        if kind == 'task' and not photos and not note:
            h.j({'error': 'Напишите ответ или прикрепите файл'}, 400); return True
        if kind == 'question' and not note:
            h.j({'error': 'Напишите вопрос'}, 400); return True
        tags = [t for t in (d.get('self_tags') or []) if t in TAGS]
        lid = int(d['lesson_id']) if d.get('lesson_id') else None
        if kind == 'task':
            if not lid or not row('SELECT id FROM km_lessons WHERE id=? AND published=1', (lid,)):
                h.j({'error': 'Урок не найден'}, 404); return True
            st = lesson_states(a).get(lid, ('locked', None))
            if st[0] == 'locked' and not is_admin(a):
                h.j({'error': 'Урок откроется ' + lock_reason(st)}, 403); return True
        effect = str(d.get('effect') or '').strip()[:40]
        try:
            tsec = max(0, min(12 * 3600, int(d.get('timer_sec') or 0))) or None
        except (TypeError, ValueError):
            tsec = None
        wtime = f'{tsec // 3600}:{tsec % 3600 // 60:02d}' if tsec else str(d.get('work_time', ''))[:20]
        status, verdict = 'new', None
        if kind == 'task' and lid:
            l = row('SELECT task_check FROM km_lessons WHERE id=?', (lid,))
            if l and not l['task_check']:
                status, verdict = 'auto', 'accepted'   # written task: counted at once, Аня may still send it back
        with conn() as c:
            sid = c.execute('''INSERT INTO km_submissions(account_id,kind,lesson_id,volume,work_time,photos,self_tags,self_note,effect,mannequin,timer_sec,time_manual,status,verdict)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)''', (aid, kind, lid, effect or str(d.get('volume', ''))[:40], wtime, json.dumps(photos),
                                                       json.dumps(tags, ensure_ascii=False), note, effect or None, 1 if d.get('mannequin') else 0,
                                                       tsec, 1 if d.get('time_manual') else 0, status, verdict)).lastrowid
        if status == 'new':
            notify_admins(f'{a["name"]}: {KIND_NAME.get(kind, "работа")}' + (f' · {effect}' if effect else ''),
                          _short(note) or 'Фото без описания', f'#/admin/work/{sid}')
        h.j({'ok': True, 'id': sid, 'status': status}); return True
    if not is_admin(a):
        h.j({'error': 'Нет доступа'}, 403); return True
    return _admin_post(h, path, d, a)


def _login(h):
    d = h.body()
    if d.get('invite'):
        acc = row('SELECT * FROM km_accounts WHERE invite_token=?', (str(d['invite']),))
        if not acc:
            h.j({'error': 'Ссылка недействительна. Напишите Ане, она пришлёт новую.'}, 400); return True
        tok = new_session(acc['id'])
        if acc.get('role') != 'admin':  # invite link works once; Аня sees a fresh one in the student card
            with conn() as c:
                c.execute('UPDATE km_accounts SET invite_token=? WHERE id=?', (secrets.token_urlsafe(18), acc['id']))
        h.j({'ok': True, 'token': tok}); return True
    email = str(d.get('email', '')).strip().lower()
    code = re.sub(r'\D', '', str(d.get('code', ''))) if not (email in ADMIN_EMAILS) else str(d.get('code', '')).strip()
    now = time.time()
    f = [t for t in _fails.get(email, []) if now - t < 900]
    if len(f) >= 6:
        h.j({'error': 'Слишком много попыток. Попробуйте через 15 минут.'}, 429); return True
    if email in ADMIN_EMAILS and ADMIN_CODE and hmac.compare_digest(code, ADMIN_CODE):
        acc = row('SELECT * FROM km_accounts WHERE email=?', (email,))
        if not acc:
            with conn() as c:
                uid = ADMIN_IDS[0] if ADMIN_IDS else new_uid(c)
                c.execute("INSERT INTO km_accounts(email,name,tg_user_id,uid,role) VALUES(?,?,?,?,'admin')",
                          (email, 'Аня', ADMIN_IDS[0] if ADMIN_IDS else None, uid))
            acc = row('SELECT * FROM km_accounts WHERE email=?', (email,))
        h.j({'ok': True, 'token': new_session(acc['id'])}); return True
    acc = row('SELECT * FROM km_accounts WHERE email=?', (email,)) if email else None
    if not acc or not acc.get('login_code') or not hmac.compare_digest(code, acc['login_code']):
        _fails[email] = f + [now]
        h.j({'error': 'Почта или код не подходят. Код вам пришлёт Аня.'}, 400); return True
    h.j({'ok': True, 'token': new_session(acc['id'])}); return True


def _admin_post(h, path, d, a):
    if path == '/api/km/admin/review':
        sid = int(d['id'])
        s = row('SELECT * FROM km_submissions WHERE id=?', (sid,))
        if not s:
            h.j({'error': 'Не найдено'}, 404); return True
        tags = [{'tag': t['tag'], 'verdict': t.get('verdict', 'agree')} for t in (d.get('tags') or []) if t.get('tag') in TAGS]
        voice = str(d.get('voice') or '')
        verdict = d.get('verdict') if d.get('verdict') in ('accepted', 'redo') else None
        if s['kind'] == 'question':
            verdict = None
        speed_ok = 1 if verdict == 'accepted' and s['kind'] == 'work' and d.get('speed_ok') else 0
        with conn() as c:
            c.execute('''UPDATE km_submissions SET status='reviewed',verdict=?,review_text=?,review_voice=?,review_tags=?,speed_ok=?,reviewed_at=CURRENT_TIMESTAMP,seen_at=NULL
                WHERE id=?''', (verdict, str(d.get('text', ''))[:6000], voice if voice.startswith('runtime:') else '', json.dumps(tags, ensure_ascii=False), speed_ok, sid))
            for t in tags:
                for l in c.execute('SELECT id FROM km_lessons WHERE drill_tag=? AND published=1', (t['tag'],)).fetchall():
                    c.execute('INSERT OR IGNORE INTO km_drill_unlocks(account_id,lesson_id,submission_id) VALUES(?,?,?)', (s['account_id'], l['id'], sid))
        title = ('Аня ответила на ваш вопрос' if s['kind'] == 'question' else 'Аня приняла работу' if verdict == 'accepted'
                 else 'Аня вернула работу на доработку' if verdict == 'redo' else 'Аня оставила разбор')
        text = _short(d.get('text')) or ('Аня записала голосовое. Откройте, чтобы послушать.' if voice else 'Откройте, чтобы посмотреть.')
        if tags:
            text = text.rstrip() + ('' if text.rstrip()[-1:] in '.!?…' else '.') + ' Открыт тренажёр: ' + ', '.join(t['tag'] for t in tags) + '.'
        notify(s['account_id'], title, text, f'#/work/{sid}', 'Посмотреть')
        h.j({'ok': True}); return True
    if path == '/api/km/admin/student/save':
        sid = int(d.get('id') or 0)
        name = ' '.join(str(d.get('name', '')).split())
        email = str(d.get('email', '')).strip().lower() or None
        start = str(d.get('start_date') or '').strip() or None
        tg = int(d['tg_user_id']) if str(d.get('tg_user_id') or '').strip().isdigit() else None
        course = d.get('course') if d.get('course') in EFFECTS else 'vip'
        if not name:
            h.j({'error': 'Введите имя'}, 400); return True
        if start:
            try:
                dt.date.fromisoformat(start)
            except ValueError:
                h.j({'error': 'Дата старта в формате ГГГГ-ММ-ДД'}, 400); return True
        try:
            with conn() as c:
                if sid:
                    c.execute('UPDATE km_accounts SET name=?,email=?,start_date=?,note=?,course=? WHERE id=?', (name, email, start, str(d.get('note', '')), course, sid))
                    if tg:
                        c.execute('UPDATE km_accounts SET tg_user_id=? WHERE id=? AND tg_user_id IS NULL', (tg, sid))
                else:
                    uid = tg or new_uid(c)
                    if c.execute('SELECT id FROM km_accounts WHERE uid=?', (uid,)).fetchone():
                        h.j({'error': 'Эта ученица уже есть в списке'}, 400); return True
                    sid = c.execute('''INSERT INTO km_accounts(email,name,tg_user_id,uid,start_date,login_code,invite_token,note,course)
                        VALUES(?,?,?,?,?,?,?,?,?)''', (email, name, tg, uid, start, code6(), secrets.token_urlsafe(18), str(d.get('note', '')), course)).lastrowid
                    ensure_student_row(c, uid, name)
        except sqlite3.IntegrityError:
            h.j({'error': 'Такая почта уже есть у другой ученицы'}, 400); return True
        h.j({'ok': True, 'id': sid}); return True
    if path == '/api/km/admin/student/flags':
        sid = int(d['id'])
        with conn() as c:
            for k in ('master_awarded', 'theory_done', 'archived'):
                if k in d:
                    c.execute(f'UPDATE km_accounts SET {k}=? WHERE id=?', (1 if d[k] else 0, sid))
            if d.get('new_code'):
                c.execute('UPDATE km_accounts SET login_code=?,invite_token=? WHERE id=?', (code6(), secrets.token_urlsafe(18), sid))
                c.execute('DELETE FROM km_sessions WHERE account_id=?', (sid,))
        h.j({'ok': True}); return True
    if path == '/api/km/admin/student/extend':
        days = int(d.get('days') or 0)
        if days not in (-30, -14, -7, 7, 14, 30):
            h.j({'error': 'Неверный срок'}, 400); return True
        with conn() as c:
            c.execute('UPDATE km_accounts SET extend_days=MAX(0,extend_days+?) WHERE id=?', (days, int(d['id'])))
        h.j({'ok': True}); return True
    if path == '/api/km/admin/move':
        tbl = {'block': ('km_blocks', None), 'lesson': ('km_lessons', 'block_id'), 'material': ('km_materials', 'lesson_id')}.get(d.get('what'))
        if not tbl:
            h.j({'error': 'Неверный запрос'}, 400); return True
        with conn() as c:
            _move(c, tbl[0], int(d['id']), 'up' if d.get('dir') == 'up' else 'down', tbl[1])
        h.j({'ok': True}); return True
    if path == '/api/km/admin/block/delete':
        bid = int(d['id'])
        with conn() as c:
            for l in c.execute('SELECT id FROM km_lessons WHERE block_id=?', (bid,)).fetchall():
                c.execute('DELETE FROM km_materials WHERE lesson_id=?', (l['id'],))
            c.execute('DELETE FROM km_lessons WHERE block_id=?', (bid,))
            c.execute('DELETE FROM km_blocks WHERE id=?', (bid,))
        h.j({'ok': True}); return True
    if path == '/api/km/admin/phrases':
        ph = [str(x).strip()[:500] for x in (d.get('phrases') or []) if str(x).strip()][:40]
        with conn() as c:
            c.execute("INSERT OR REPLACE INTO km_kv(k,v) VALUES('phrases',?)", (json.dumps(ph, ensure_ascii=False),))
        h.j({'ok': True}); return True
    if path == '/api/km/admin/student/access':
        sid, lid, mode = int(d['id']), int(d['lesson_id']), d.get('mode')
        with conn() as c:
            if mode in ('open', 'closed'):
                c.execute('INSERT OR REPLACE INTO km_lesson_access(account_id,lesson_id,mode) VALUES(?,?,?)', (sid, lid, mode))
            else:
                c.execute('DELETE FROM km_lesson_access WHERE account_id=? AND lesson_id=?', (sid, lid))
        h.j({'ok': True}); return True
    if path == '/api/km/admin/student/delete':
        sid = int(d['id'])
        files = []
        for s in rows('SELECT photos,review_voice FROM km_submissions WHERE account_id=?', (sid,)):
            files += [p for p in json.loads(s['photos'] or '[]') if str(p).startswith('runtime:')]
            if str(s['review_voice'] or '').startswith('runtime:'):
                files.append(s['review_voice'])
        for f in files:   # her photos, videos and voice notes go too (RODO: nothing left behind)
            (MEDIA_DIR / Path(f[8:]).name).unlink(missing_ok=True)
        with conn() as c:
            for t in ('km_sessions', 'km_progress', 'km_daily', 'km_drill_unlocks', 'km_submissions', 'km_lesson_access', 'km_tools'):
                c.execute(f'DELETE FROM {t} WHERE account_id=?', (sid,))
            c.execute("DELETE FROM km_accounts WHERE id=? AND role='student'", (sid,))
        h.j({'ok': True}); return True
    if path == '/api/km/admin/block/save':
        bid = int(d.get('id') or 0)
        if not d.get('order_num'):
            d['order_num'] = (row('SELECT MAX(order_num) n FROM km_blocks')['n'] or 0) + (0 if bid else 1)
        vals = (str(d.get('title', '')).strip(), str(d.get('subtitle', '')), str(d.get('cover', '')), str(d.get('description', '')),
                int(d.get('order_num') or 1), 0 if d.get('published') in (False, 0, '0') else 1)
        if not vals[0]:
            h.j({'error': 'Название обязательно'}, 400); return True
        with conn() as c:
            if bid:
                c.execute('UPDATE km_blocks SET title=?,subtitle=?,cover=?,description=?,order_num=?,published=? WHERE id=?', vals + (bid,))
            else:
                bid = c.execute('INSERT INTO km_blocks(title,subtitle,cover,description,order_num,published) VALUES(?,?,?,?,?,?)', vals).lastrowid
        h.j({'ok': True, 'id': bid}); return True
    if path == '/api/km/admin/lesson/save':
        lid = int(d.get('id') or 0)
        f = {k: d.get(k) for k in ('block_id', 'order_num', 'title', 'subtitle', 'duration_min', 'video_url', 'video_file', 'konspekt', 'task',
                                   'task_required', 'unlock_day', 'drill_tag', 'published', 'task_check')}
        if not str(f['title'] or '').strip():
            h.j({'error': 'Название обязательно'}, 400); return True
        f['drill_tag'] = f['drill_tag'] if f['drill_tag'] in TAGS else None
        for k in ('order_num', 'unlock_day', 'block_id'):
            f[k] = int(f[k] or 1)
        f['duration_min'] = int(f['duration_min']) if str(f['duration_min'] or '').isdigit() else None
        f['task_required'] = 1 if f['task_required'] in (True, 1, '1', None) else 0
        f['published'] = 0 if f['published'] in (False, 0, '0') else 1
        f['task_check'] = 1 if f['task_check'] in (True, 1, '1') else 0
        cols = list(f)
        with conn() as c:
            if lid:
                c.execute('UPDATE km_lessons SET ' + ','.join(f'{k}=?' for k in cols) + ' WHERE id=?', [f[k] for k in cols] + [lid])
            else:
                lid = c.execute('INSERT INTO km_lessons(' + ','.join(cols) + ') VALUES(' + ','.join('?' * len(cols)) + ')', [f[k] for k in cols]).lastrowid
        h.j({'ok': True, 'id': lid}); return True
    if path == '/api/km/admin/lesson/delete':
        lid = int(d['id'])
        with conn() as c:
            c.execute('DELETE FROM km_materials WHERE lesson_id=?', (lid,))
            c.execute('DELETE FROM km_lessons WHERE id=?', (lid,))
        h.j({'ok': True}); return True
    if path == '/api/km/admin/material/save':
        mid = int(d.get('id') or 0)
        vals = (int(d['lesson_id']), str(d.get('caption', 'Материал')).strip() or 'Материал', str(d.get('file_id', '')), str(d.get('url', '')),
                str(d.get('note', '')), int(d.get('order_num') or 1))
        with conn() as c:
            if mid:
                c.execute('UPDATE km_materials SET lesson_id=?,caption=?,file_id=?,url=?,note=?,order_num=? WHERE id=?', vals + (mid,))
            else:
                c.execute('INSERT INTO km_materials(lesson_id,caption,file_id,url,note,order_num) VALUES(?,?,?,?,?,?)', vals)
        h.j({'ok': True}); return True
    if path == '/api/km/admin/material/delete':
        with conn() as c:
            c.execute('DELETE FROM km_materials WHERE id=?', (int(d['id']),))
        h.j({'ok': True}); return True
    h.j({'error': 'not_found'}, 404); return True
