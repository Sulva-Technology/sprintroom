#!/usr/bin/env python3
"""Writes the two files a signed-in phone would have, with made-up data, so the
real app can be opened on an emulator without a server. Used by screenshots.sh."""
import base64, datetime, json, pathlib, sqlite3, sys, uuid

out = pathlib.Path(sys.argv[1])
now = datetime.datetime.now(datetime.timezone.utc)
stamp = now.isoformat()
day = lambda n: (now + datetime.timedelta(days=n)).date().isoformat()
new = lambda: str(uuid.uuid4())
me, space, site, onboarding, rhythm = '00000000-0000-4000-8000-000000000001', new(), new(), new(), new()

part = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b'=').decode()
expires = int(now.timestamp()) + 365 * 86400
user = {'id': me, 'email': 'ada@example.com', 'aud': 'authenticated', 'app_metadata': {}, 'user_metadata': {}, 'created_at': stamp}
session = {
    'access_token': f"{part({'alg': 'HS256', 'typ': 'JWT'})}.{part({'sub': me, 'exp': expires, 'role': 'authenticated'})}.c2FtcGxl",
    'refresh_token': 'sample', 'token_type': 'bearer', 'expires_in': 365 * 86400, 'expires_at': expires, 'user': user,
}
login = sqlite3.connect(out / 'ExpoSQLiteStorage')
login.execute('CREATE TABLE storage (key TEXT PRIMARY KEY NOT NULL, value TEXT)')
login.execute('INSERT INTO storage VALUES (?, ?)', ('sprintroom.auth', json.dumps(session)))
# The tour opens by itself for someone new, over whatever is being photographed.
login.execute('INSERT INTO storage VALUES (?, ?)', (f'sprintroom.tour.{me}', 'done'))
login.execute('PRAGMA user_version = 1')
login.commit()

rows = []
def add(table, **row):
    row = {'id': new(), 'created_at': stamp, **row}
    rows.append((table, row['id'], json.dumps(row)))
    return row['id']

add('profiles', id=me, email='ada@example.com', full_name='Ada Test', timezone='UTC')
add('workspaces', id=space, name='Studio')
add('workspace_members', workspace_id=space, user_id=me, role='owner')
for pid, name in ((site, 'Website relaunch'), (onboarding, 'Customer onboarding')):
    add('projects', id=pid, workspace_id=space, name=name, status='active', created_by=me)
for title, status, priority, project, due in (
    ('Write the homepage copy', 'today', 'high', site, 0),
    ('Fix the pricing table on small screens', 'doing', 'medium', site, -2),
    ('Record a two minute product demo', 'blocked', 'urgent', onboarding, 0),
    ('Interview two customers', 'review', 'low', onboarding, 3),
):
    task = add('tasks', workspace_id=space, project_id=project, title=title, status=status, priority=priority, owner_id=me, created_by=me,
               deadline=day(due), blocked_reason='Waiting for the new logo' if status == 'blocked' else None)
    add('notifications', user_id=me, workspace_id=space, task_id=task, actor_id=me, type='assigned', body=title, read_at=None)
add('weekly_rhythm_templates', id=rhythm, user_id=me, workspace_id=space, name='Mornings')
for title in ('Read one page', 'Plan the day'):
    for weekday in range(7):
        add('weekly_rhythm_tasks', template_id=rhythm, title=title, day_of_week=weekday)

copy = sqlite3.connect(out / f'sprintroom-{me}.db')
copy.executescript('''CREATE TABLE rows (tbl TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (tbl, id)) WITHOUT ROWID;
CREATE TABLE ops (seq INTEGER PRIMARY KEY, json TEXT NOT NULL); CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);''')
copy.executemany('INSERT INTO rows VALUES (?, ?, ?)', rows)
copy.execute('INSERT INTO meta VALUES (?, ?)', ('syncedAt', stamp))
copy.commit()
