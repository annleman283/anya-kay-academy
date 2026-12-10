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

BASE = Path(__file__).parent
DB_PATH = os.getenv('DB_PATH', str(BASE / 'lessons.db'))
MEDIA_DIR = Path(os.getenv('MEDIA_DIR', str(BASE / 'runtime_media')))
ADMIN_IDS = [int(x) for x in os.getenv('ADMIN_IDS', '').replace(' ', '').split(',') if x]
ADMIN_EMAILS = {x.strip().lower() for x in os.getenv('KM_ADMIN_EMAILS', '').split(',') if x.strip()}
ADMIN_CODE = os.getenv('KM_ADMIN_CODE', '')
PROGRAM_DAYS = int(os.getenv('KM_PROGRAM_DAYS', '30'))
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
CREATE TABLE IF NOT EXISTS km_drill_unlocks(account_id INTEGER NOT NULL,lesson_id INTEGER NOT NULL,submission_id INTEGER,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(account_id,lesson_id));
''')
        cols = {r[1] for r in c.execute('PRAGMA table_info(km_accounts)').fetchall()}
        if 'keys_seen' not in cols:
            c.execute('ALTER TABLE km_accounts ADD COLUMN keys_seen INTEGER NOT NULL DEFAULT 0')
        if not c.execute('SELECT COUNT(*) n FROM km_blocks').fetchone()['n']:
            seed(c)


# ---------------------------------------------------------------- seed content
def _reading(name):
    """Lesson reading text (teleprompter) -> конспект: drop the title line and slide markers."""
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
            lid = c.execute('''INSERT INTO km_lessons(block_id,order_num,title,subtitle,duration_min,video_url,konspekt,task,task_required,unlock_day,drill_tag)
                VALUES(?,?,?,?,?,?,?,?,?,?,?)''', (bid, li, l['title'], l.get('subtitle', ''), l.get('duration'), l.get('video_url', ''),
                                                  _reading(l['reading']) if l.get('reading') else l.get('konspekt', ''), l.get('task', ''),
                                                  int(l.get('required', 1)), int(l.get('day', 1)), l.get('drill_tag'))).lastrowid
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
    return tok


def ensure_student_row(c, uid, name):
    c.execute('INSERT OR IGNORE INTO students(user_id,username,full_name) VALUES(?,?,?)', (uid, '', name))


def is_admin(a):
    return bool(a and (a['role'] == 'admin' or (a.get('tg_user_id') and int(a['tg_user_id']) in ADMIN_IDS)))


def program_day(a):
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


def keys_for(a, day):
    th = theory_state(a)
    k2 = day is not None and day >= 1
    k1 = th['complete'] or k2  # on internship theory and practice are done
    k3 = 'full' if (day or 0) > PROGRAM_DAYS or a.get('master_awarded') else ('half' if k2 else 'off')
    return [{'name': 'Теория', 'state': 'full' if k1 else ('half' if th['done'] else 'off')},
            {'name': 'Практика', 'state': 'full' if k2 else 'off'},
            {'name': 'Стажировка', 'state': k3},
            {'name': 'Master', 'state': 'full' if a.get('master_awarded') else 'off'}]


def lesson_state(l, a, day, watched, unlocked_drills):
    if l.get('drill_tag'):
        return 'open'  # drills are open for everybody; Аня's tag highlights them
    if day is None or day < int(l['unlock_day']):
        return 'locked'
    return 'done' if l['id'] in watched else 'open'


def unlock_date(a, l):
    if not a.get('start_date'):
        return None
    return (dt.date.fromisoformat(a['start_date']) + dt.timedelta(days=int(l['unlock_day']) - 1)).isoformat()


def lessons_view(a):
    day = program_day(a)
    watched = {x['lesson_id'] for x in rows('SELECT lesson_id FROM km_progress WHERE account_id=? AND watched=1', (a['id'],))}
    drills = {x['lesson_id'] for x in rows('SELECT lesson_id FROM km_drill_unlocks WHERE account_id=?', (a['id'],))}
    blocks = rows('SELECT * FROM km_blocks WHERE published=1 ORDER BY order_num')
    ls = rows('SELECT id,block_id,order_num,title,subtitle,duration_min,unlock_day,drill_tag,task,task_required FROM km_lessons WHERE published=1 ORDER BY block_id,order_num')
    for l in ls:
        l['state'] = lesson_state(l, a, day, watched, drills)
        l['unlock_date'] = unlock_date(a, l)
        l['for_you'] = l['id'] in drills
    for b in blocks:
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
    last_review = row("SELECT id,volume,review_text,review_voice,review_tags,reviewed_at,seen_at FROM km_submissions WHERE account_id=? AND status='reviewed' ORDER BY reviewed_at DESC LIMIT 1", (a['id'],))
    if last_review:
        last_review['review_tags'] = json.loads(last_review['review_tags'] or '[]')
    unseen = row("SELECT COUNT(*) n FROM km_submissions WHERE account_id=? AND status='reviewed' AND seen_at IS NULL", (a['id'],))['n']
    drills = rows('''SELECT l.id,l.title,l.drill_tag FROM km_drill_unlocks d JOIN km_lessons l ON l.id=d.lesson_id
                     WHERE d.account_id=? ORDER BY d.created_at DESC''', (a['id'],))
    started = day is not None and day >= 1
    out = {
        'account': {k: a.get(k) for k in ('id', 'name', 'email', 'start_date', 'goal', 'master_awarded')},
        'is_admin': is_admin(a), 'day': day, 'program_days': PROGRAM_DAYS,
        'stage': 'internship' if started else ('practice' if a.get('start_date') else 'theory'),
        'keys': keys_for(a, day), 'keys_seen': a.get('keys_seen') or 0, 'theory': theory_state(a),
        'today': {'lesson': nxt, 'bundles': 'bundles' in daily, 'report': bool(sub_today)},
        'blocks': blocks, 'last_review': last_review, 'unseen_reviews': unseen, 'drills': drills, 'tags': TAGS,
        'schedule': rows('SELECT * FROM academy_schedule WHERE user_id=? ORDER BY event_date,event_time,order_num,id', (int(a['uid']),)),
    }
    if is_admin(a):
        out['admin_queue'] = row("SELECT COUNT(*) n FROM km_submissions WHERE status='new'")['n']
    return out


def lesson_detail(a, lid):
    l = row('SELECT * FROM km_lessons WHERE id=? AND published=1', (lid,))
    if not l:
        return None, 'Урок не найден'
    day = program_day(a)
    if not is_admin(a) and not l.get('drill_tag') and (day is None or day < int(l['unlock_day'])):
        return None, 'Урок ещё закрыт'
    b = row('SELECT id,title,subtitle,order_num FROM km_blocks WHERE id=?', (l['block_id'],))
    l['block'] = b
    l['materials'] = rows('SELECT * FROM km_materials WHERE lesson_id=? ORDER BY order_num', (lid,))
    for m in l['materials']:
        fid = m.get('file_id') or ''
        m['href'] = m.get('url') or ((MEDIA + urllib.parse.quote(Path(fid[8:]).name)) if fid.startswith('runtime:') else '')
    vf = l.get('video_file') or ''
    l['video_src'] = (MEDIA + urllib.parse.quote(Path(vf[8:]).name)) if vf.startswith('runtime:') else ''
    m = re.search(r'(?:youtu\.be/|v=|embed/|shorts/)([A-Za-z0-9_-]{6,})', l.get('video_url') or '')
    l['youtube_id'] = m.group(1) if m else ''
    p = row('SELECT * FROM km_progress WHERE account_id=? AND lesson_id=?', (a['id'], lid)) or {}
    l['position_sec'] = p.get('position_sec', 0)
    l['watched'] = bool(p.get('watched'))
    l['siblings'] = [dict(x, state=lesson_state(x, a, day, set(), set())) for x in
                     rows('SELECT id,order_num,title,duration_min,unlock_day,drill_tag FROM km_lessons WHERE block_id=? AND published=1 ORDER BY order_num', (l['block_id'],))]
    watched = {x['lesson_id'] for x in rows('SELECT lesson_id FROM km_progress WHERE account_id=? AND watched=1', (a['id'],))}
    for s in l['siblings']:
        if s['state'] == 'open' and s['id'] in watched and not s.get('drill_tag'):
            s['state'] = 'done'
        s['unlock_date'] = unlock_date(a, s)
    l['my_submissions'] = rows("SELECT id,status,created_at FROM km_submissions WHERE account_id=? AND lesson_id=? ORDER BY created_at DESC", (a['id'], lid))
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
    limit = (300 if kind == 'admin' else 25) * 1024 * 1024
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


# ---------------------------------------------------------------- HTTP glue
def _token(h):
    return h.headers.get('X-KM-Token', '')


def _acc(h):
    a = account_by_token(_token(h))
    if a:
        with conn() as c:
            c.execute('UPDATE km_accounts SET last_seen=CURRENT_TIMESTAMP WHERE id=?', (a['id'],))
    return a


def handle_get(h, path, query):
    if not path.startswith('/api/km/'):
        return False
    if path.startswith(MEDIA):
        serve_media(h, path[len(MEDIA):]); return True
    ensure_tables()
    a = _acc(h)
    if not a:
        h.j({'error': 'auth'}, 401); return True
    if path == '/api/km/me':
        h.j(me(a)); return True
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
        h.j({'new': [dict(submission_out(x), student_name=x['student_name']) for x in qs],
             'done': [dict(submission_out(x), student_name=x['student_name']) for x in done]}); return True
    if path == '/api/km/admin/students':
        st = rows("SELECT * FROM km_accounts WHERE role='student' ORDER BY COALESCE(start_date,'9999') DESC,name")
        for s in st:
            s['day'] = program_day(s)
            s['works'] = row("SELECT COUNT(*) n FROM km_submissions WHERE account_id=? AND kind='work'", (s['id'],))['n']
            s['waiting'] = row("SELECT COUNT(*) n FROM km_submissions WHERE account_id=? AND status='new'", (s['id'],))['n']
            s['theory'] = theory_state(s)
        h.j(st); return True
    if path == '/api/km/admin/content':
        bl = rows('SELECT * FROM km_blocks ORDER BY order_num')
        for b in bl:
            b['lessons'] = rows('SELECT * FROM km_lessons WHERE block_id=? ORDER BY order_num', (b['id'],))
            for l in b['lessons']:
                l['materials'] = rows('SELECT * FROM km_materials WHERE lesson_id=? ORDER BY order_num', (l['id'],))
        h.j(bl); return True
    h.j({'error': 'not_found'}, 404); return True


def handle_post(h, path):
    if not path.startswith('/api/km/'):
        return False
    ensure_tables()
    if path == '/api/km/login':
        return _login(h)
    a = _acc(h)
    if not a:
        h.j({'error': 'auth'}, 401); return True
    aid = a['id']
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
    if path == '/api/km/submit':
        kind = d.get('kind') if d.get('kind') in ('work', 'task', 'wear', 'question') else 'work'
        photos = [p for p in (d.get('photos') or []) if str(p).startswith('runtime:')][:10]
        note = str(d.get('self_note', '')).strip()[:4000]
        if kind in ('work', 'wear') and not photos:
            h.j({'error': 'Добавьте хотя бы одно фото'}, 400); return True
        if kind == 'question' and not note:
            h.j({'error': 'Напишите вопрос'}, 400); return True
        tags = [t for t in (d.get('self_tags') or []) if t in TAGS]
        with conn() as c:
            sid = c.execute('''INSERT INTO km_submissions(account_id,kind,lesson_id,volume,work_time,photos,self_tags,self_note)
                VALUES(?,?,?,?,?,?,?,?)''', (aid, kind, int(d['lesson_id']) if d.get('lesson_id') else None, str(d.get('volume', ''))[:40],
                                             str(d.get('work_time', ''))[:20], json.dumps(photos), json.dumps(tags, ensure_ascii=False), note)).lastrowid
        h.j({'ok': True, 'id': sid}); return True
    if not is_admin(a):
        h.j({'error': 'Нет доступа'}, 403); return True
    return _admin_post(h, path, d, a)


def _login(h):
    d = h.body()
    if d.get('invite'):
        acc = row('SELECT * FROM km_accounts WHERE invite_token=?', (str(d['invite']),))
        if not acc:
            h.j({'error': 'Ссылка недействительна. Напишите Ане, она пришлёт новую.'}, 400); return True
        h.j({'ok': True, 'token': new_session(acc['id'])}); return True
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
        with conn() as c:
            c.execute('''UPDATE km_submissions SET status='reviewed',review_text=?,review_voice=?,review_tags=?,reviewed_at=CURRENT_TIMESTAMP,seen_at=NULL
                WHERE id=?''', (str(d.get('text', ''))[:6000], voice if voice.startswith('runtime:') else '', json.dumps(tags, ensure_ascii=False), sid))
            for t in tags:
                for l in c.execute('SELECT id FROM km_lessons WHERE drill_tag=? AND published=1', (t['tag'],)).fetchall():
                    c.execute('INSERT OR IGNORE INTO km_drill_unlocks(account_id,lesson_id,submission_id) VALUES(?,?,?)', (s['account_id'], l['id'], sid))
        h.j({'ok': True}); return True
    if path == '/api/km/admin/student/save':
        sid = int(d.get('id') or 0)
        name = ' '.join(str(d.get('name', '')).split())
        email = str(d.get('email', '')).strip().lower() or None
        start = str(d.get('start_date') or '').strip() or None
        tg = int(d['tg_user_id']) if str(d.get('tg_user_id') or '').strip().isdigit() else None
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
                    c.execute('UPDATE km_accounts SET name=?,email=?,start_date=?,note=? WHERE id=?', (name, email, start, str(d.get('note', '')), sid))
                    if tg:
                        c.execute('UPDATE km_accounts SET tg_user_id=? WHERE id=? AND tg_user_id IS NULL', (tg, sid))
                else:
                    uid = tg or new_uid(c)
                    if c.execute('SELECT id FROM km_accounts WHERE uid=?', (uid,)).fetchone():
                        h.j({'error': 'Эта ученица уже есть в списке'}, 400); return True
                    sid = c.execute('''INSERT INTO km_accounts(email,name,tg_user_id,uid,start_date,login_code,invite_token,note)
                        VALUES(?,?,?,?,?,?,?,?)''', (email, name, tg, uid, start, code6(), secrets.token_urlsafe(18), str(d.get('note', '')))).lastrowid
                    ensure_student_row(c, uid, name)
        except sqlite3.IntegrityError:
            h.j({'error': 'Такая почта уже есть у другой ученицы'}, 400); return True
        h.j({'ok': True, 'id': sid}); return True
    if path == '/api/km/admin/student/flags':
        sid = int(d['id'])
        with conn() as c:
            for k in ('master_awarded', 'theory_done'):
                if k in d:
                    c.execute(f'UPDATE km_accounts SET {k}=? WHERE id=?', (1 if d[k] else 0, sid))
            if d.get('new_code'):
                c.execute('UPDATE km_accounts SET login_code=?,invite_token=? WHERE id=?', (code6(), secrets.token_urlsafe(18), sid))
                c.execute('DELETE FROM km_sessions WHERE account_id=?', (sid,))
        h.j({'ok': True}); return True
    if path == '/api/km/admin/block/save':
        bid = int(d.get('id') or 0)
        vals = (str(d.get('title', '')).strip(), str(d.get('subtitle', '')), str(d.get('cover', '')), str(d.get('description', '')),
                int(d.get('order_num') or 1), 1 if d.get('published', True) else 0)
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
                                   'task_required', 'unlock_day', 'drill_tag', 'published')}
        if not str(f['title'] or '').strip():
            h.j({'error': 'Название обязательно'}, 400); return True
        f['drill_tag'] = f['drill_tag'] if f['drill_tag'] in TAGS else None
        for k in ('order_num', 'unlock_day', 'block_id'):
            f[k] = int(f[k] or 1)
        f['duration_min'] = int(f['duration_min']) if str(f['duration_min'] or '').isdigit() else None
        f['task_required'] = 1 if f['task_required'] in (True, 1, '1', None) else 0
        f['published'] = 0 if f['published'] in (False, 0, '0') else 1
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
