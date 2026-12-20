"""Per-session local recording store. Write only behind Diary.exclusive().

Each WebM part starts with its own header. Fragments within a part are ordered
and encrypted independently so an unclean exit leaves committed data readable.
No recording path or media is accepted by the remote-review API.
"""
from contextlib import closing, contextmanager
import json
import math
import re
import shutil
import sqlite3
import time
from pathlib import Path

ID = re.compile(r'[a-f0-9]{32}')
RESERVE = 1024**3
MAX_CHUNK = 12 * 1024**2
MAX_PART = 40 * 1024**2
WEBM = b'\x1a\x45\xdf\xa3'
ACTIONS = {'recordIndex', 'recordStart', 'recordFinish', 'recordDetail',
           'recordSeal', 'recordCue', 'recordLong', 'recordDelete', 'recordRead'}
END_REASONS = ('split', 'away', 'stall', 'hold', 'stop', 'error')
LABELS = {'eyes', 'nose', 'lookUp', 'mouth', 'nod', 'shake', 'shoulder', 'sniff', 'throat', 'cough'}
PRE_ROLL = 10000


def clip_window(trigger):
    # Persist a source range, not another copy of the user's media. Since a
    # mark can precede its last fragment, resolve gaps after the file is sealed.
    return {'start': trigger - PRE_ROLL, 'end': trigger}


class RecordingError(Exception):
    pass


def require(ok, message='录像参数有误，请重新选择。'):
    if not ok:
        raise RecordingError(message)


def now():
    return int(time.time() * 1000)


def valid_id(value):
    return type(value) is str and ID.fullmatch(value)


def timestamp(value):
    return type(value) is int and 0 < value <= now() + 5000


def number(value):
    return type(value) is int and 0 <= value <= 2**31-1


class Recordings:
    def __init__(self, folder, crypt):
        self.folder = Path(folder) / 'recordings'
        self.crypt = crypt
        self.active = None
        self.lease = None

    def _pack(self, obj):
        return self.crypt(json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode('utf8'))

    def _unpack(self, data):
        return json.loads(self.crypt(data, False))

    def path(self, rid):
        require(valid_id(rid))
        return self.folder / (rid + '.qjr')

    def files(self):
        return [p for p in self.folder.glob('*.qjr') if valid_id(p.stem)]

    def free(self):
        return shutil.disk_usage(self.folder.parent).free

    def space(self, size=0):
        free = self.free()
        require(free >= RESERVE + 2 * size, '本机剩余空间不足，录像已停止。请腾出至少 1 GB，再开始新录像。')
        return free

    def _acquire(self):
        import msvcrt
        require(not self.lease, '有录像尚未结束，请先停止。')
        self.folder.mkdir(parents=True, exist_ok=True)
        lease = (self.folder / 'writer.lock').open('a+b')
        try:
            lease.seek(0)
            msvcrt.locking(lease.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            lease.close()
            raise RecordingError('另一窗口正在录像。请先停止录像。')
        self.lease = lease

    def release(self):
        if self.lease:
            self.lease.close()  # Windows releases the lock, including on process exit.
        self.lease = None
        self.active = None

    @contextmanager
    def _db(self, rid, create=False):
        path = self.path(rid)
        if create:
            require(not path.exists(), '这次录像已存在，请重新开始。')
        else:
            require(path.is_file(), '这次录像已删除或已移动。')
        try:
            with closing(sqlite3.connect(path, timeout=3)) as db:
                db.execute('PRAGMA trusted_schema=OFF')
                with db:
                    yield db
        except (sqlite3.Error, OSError, ValueError, KeyError, IndexError, TypeError) as exc:
            raise RecordingError('无法读写本机录像，请检查磁盘和文件，已写入的片段仍保留。') from exc

    def _meta(self, db):
        row = db.execute('SELECT value FROM info WHERE id=1').fetchone()
        require(row, '这次录像的目录不完整。')
        return self._unpack(row[0])

    def _save(self, db, meta):
        db.execute('INSERT OR REPLACE INTO info VALUES (1,?)', (self._pack(meta),))

    def _summary(self, meta):
        info = dict(meta)
        if info['state'] == 'active' and info['id'] != self.active:
            info['state'] = 'interrupted'
        return info

    def _part(self, db, part):
        row = db.execute('SELECT value FROM parts WHERE id=?', (part,)).fetchone()
        require(row, '没有找到这段画面。')
        return self._unpack(row[0])

    def _update_part(self, db, meta, part, end, size):
        meta['duration'] += end - part['end']
        meta['bytes'] += size
        meta['end'] = max(meta['end'], end)
        part['end'] = end
        part['bytes'] += size
        db.execute('INSERT OR REPLACE INTO parts VALUES (?,?)', (part['part'], self._pack(part)))
        self._save(db, meta)

    def start(self, obj):
        require(set(obj) == {'id', 'audio', 'approved', 'stamp', 'config'} and obj['approved'] is True)
        rid, start = obj['id'], obj['stamp']
        require(type(obj['audio']) is bool and timestamp(start) and now()-start < 60000)
        require(type(obj['config']) is str and re.fullmatch(r'(low|normal|high)-[01]{4}', obj['config']))
        require('1' in obj['config'][-4:-2] and obj['audio'] == (obj['config'][-2] == '1'))
        free = self.space()
        self._acquire()
        try:
            with self._db(rid, True) as db:
                db.executescript("""
                    CREATE TABLE info(id INTEGER PRIMARY KEY, value BLOB NOT NULL);
                    CREATE TABLE parts(id INTEGER PRIMARY KEY, value BLOB NOT NULL);
                    CREATE TABLE cues(id TEXT PRIMARY KEY, value BLOB NOT NULL);
                    CREATE TABLE longcues(id TEXT PRIMARY KEY, value BLOB NOT NULL);
                    CREATE TABLE fragments(part INTEGER, seq INTEGER, value BLOB NOT NULL,
                                           PRIMARY KEY(part,seq)) WITHOUT ROWID;
                """)
                self._save(db, dict(id=rid, stamp=start, end=start, duration=0, bytes=0,
                                    audio=obj['audio'], config=obj['config'], parts=0, state='active'))
            self.active = rid
        except BaseException:
            self.release()
            raise
        return {'id': rid, 'free': free}

    def chunk(self, rid, index, seq, start, end, data):
        require(rid == self.active and valid_id(rid), '本次录像已停止。')
        require(number(index) and number(seq) and timestamp(start) and timestamp(end) and 0 <= end-start <= 180000)
        require(isinstance(data, bytes) and 0 < len(data) <= MAX_CHUNK, '录像分片大小异常。')
        with self._db(rid) as db:
            meta = self._meta(db)
            require(meta['state'] == 'active' and start >= meta['stamp'])
            if index < meta['parts']:
                part = self._part(db, index)
                if seq < part['pieces']:
                    saved = db.execute('SELECT value FROM fragments WHERE part=? AND seq=?', (index, seq)).fetchone()
                    require(saved and part['start'] == start and self.crypt(saved[0], False) == data,
                            '录像分片重复且内容不同，已保留原件。')
                    return dict(bytes=meta['bytes'], duration=meta['duration'], free=self.free())
                require(not part['reason'] and part['start'] == start and end >= part['end'])
            else:
                require(index == meta['parts'] and seq == 0 and data.startswith(WEBM), '录像片头或顺序异常。')
                if index:
                    last = self._part(db, index-1)
                    require(last['reason'] and start >= last['end'], '上段录像未结束。')
                part = dict(part=index, start=start, end=start, bytes=0, pieces=0, reason='')
                meta['parts'] += 1
            require(seq == part['pieces'], '录像分片顺序异常，已保留前面的内容。')
            require(part['bytes'] + len(data) <= MAX_PART, '单段录像过大，已保存前面的内容。')
            free = self.space(len(data))
            db.execute('INSERT INTO fragments VALUES (?,?,?)', (index, seq, self.crypt(data)))
            part['pieces'] += 1
            self._update_part(db, meta, part, end, len(data))
        return dict(bytes=meta['bytes'], duration=meta['duration'], free=free)

    def seal(self, db, meta, obj):
        require(set(obj) - {'guards'} == {'id', 'part', 'end', 'reason'} and obj['reason'] in END_REASONS)
        require(number(obj['part']) and obj['part'] == meta['parts'] - 1 and timestamp(obj['end']))
        part = self._part(db, obj['part'])
        require(part['end'] <= obj['end'] <= part['start'] + 180000 and not part['reason'])
        if 'guards' in obj:
            guards = obj['guards']
            require(type(guards) is dict and set(guards) <= {'alerts','notices','replies'})
            for times in guards.values():
                require(type(times) is list and len(times) <= 4096 and
                        all(type(t) is int and part['start'] <= t <= obj['end'] for t in times)
                        and times == sorted(set(times)))
            part['guards'] = guards
        part['reason'] = obj['reason']
        self._update_part(db, meta, part, obj['end'], 0)
        return {'saved': True}

    def cue(self, db, meta, obj):
        require(set(obj) - {'trigger','spans'} == {'id', 'key', 'stamp', 'labels', 'kind', 'activity', 'scores'})
        key, labels, scores = obj['key'], obj['labels'], obj['scores']
        require(valid_id(key) and timestamp(obj['stamp']) and obj['stamp'] >= meta['stamp'])
        trigger = obj.get('trigger', obj['stamp'])
        require(timestamp(trigger) and 0 <= trigger-obj['stamp'] <= 4500)
        require(type(labels) is list and 0 < len(labels) <= len(LABELS) and
                all(type(k) is str and k in LABELS for k in labels) and len(set(labels)) == len(labels))
        require(type(obj['activity']) is str and len(obj['activity']) <= 24)
        require(obj['kind'] in ('auto', 'weak', 'dismissed'))
        spans=obj.get('spans',{})
        require(type(spans) is dict and all(k in labels and type(v) is int and 1<=v<=86400000 for k,v in spans.items()))
        require(type(scores) is list and len(scores) in (0, 3) and
                all(type(n) is int and -1 <= n <= 1000 for n in scores))
        prior = db.execute('SELECT value FROM cues WHERE id=?', (key,)).fetchone()
        if prior:
            old = self._unpack(prior[0])
            require(set(old['labels']) <= set(labels) and old['kind'] != 'dismissed')
            require(old.get('trigger', old['stamp']) <= trigger and
                    (old['kind'] == obj['kind'] or (old['kind'], obj['kind']) == ('auto', 'dismissed')))
        db.execute('INSERT OR REPLACE INTO cues VALUES (?,?)', (key, self._pack(obj | {'clip':clip_window(trigger)})))
        return {'saved': True}

    def delete(self, rid):
        path = self.path(rid)
        path.unlink(missing_ok=True)
        for suffix in ('-journal', '-wal', '-shm'):
            Path(str(path) + suffix).unlink(missing_ok=True)

    def clear(self):
        if not self.folder.exists():
            return
        self._acquire()
        try:
            for p in self.files():
                self.delete(p.stem)
        finally:
            self.release()

    def check_link(self, rid, stamp):
        with self._db(rid) as db:
            meta = self._meta(db)
            latest = now() + 1000 if self.active == rid else meta['end']
            require(meta['stamp'] <= stamp <= latest, '标记时间不在本次录像时段内。')

    def action(self, action, obj):
        if action == 'recordIndex':
            require(not obj)
            items = []
            for path in self.files():
                try:
                    with self._db(path.stem) as db:
                        items.append(self._summary(self._meta(db)))
                except Exception:
                    items.append(dict(id=path.stem, stamp=0, state='unreadable', bytes=path.stat().st_size))
            return dict(items=sorted(items, key=lambda i: i['stamp'], reverse=True), free=self.free())
        if action == 'recordStart':
            return self.start(obj)
        rid = obj.get('id')
        require(valid_id(rid))
        if action == 'recordDelete':
            require(set(obj) == {'id', 'confirmed'} and obj['confirmed'] is True)
            self._acquire()
            try:
                self.delete(rid)
            finally:
                self.release()
            return {'deleted': True}
        if action in ('recordFinish', 'recordSeal', 'recordCue', 'recordLong'):
            require(rid == self.active, '当前录像已结束。')
        if action == 'recordFinish':
            require(set(obj) == {'id', 'end', 'failed'} and timestamp(obj['end']) and type(obj['failed']) is bool)
            try:
                with self._db(rid) as db:
                    meta = self._meta(db)
                    tail = self._part(db, meta['parts']-1) if meta['parts'] else None
                    meta['state'] = 'interrupted' if obj['failed'] or (tail and not tail['reason']) else 'saved'
                    meta['end'] = max(meta['end'], obj['end'])
                    self._save(db, meta)
                return self._summary(meta)
            finally:
                self.release()
        with self._db(rid) as db:
            meta = self._meta(db)
            if action == 'recordSeal':
                return self.seal(db, meta, obj)
            if action == 'recordCue':
                return self.cue(db, meta, obj)
            if action == 'recordLong':
                # Store only the causal prefix and its location beside the encrypted
                # source. Never write a second media file or alter the regular count.
                burst='burst' in obj
                require(set(obj)=={'id','key','kind','start','at','x','verdict','version','joint'}|
                        ({'burst','motion'} if burst else set()))
                joint=obj['joint']
                require(type(joint)==list and (not joint or (obj['kind']=='shriek' and meta['config'][-4]=='1' and
                        len(joint)==12 and joint[:6]==obj['x'][:6] and
                        all(type(v) in (int,float) and math.isfinite(v) and 0<=v<=3 for v in joint))))
                require(valid_id(obj['key']) and obj['kind'] in ('largeFace','shriek'))
                if burst:
                    require(obj['burst'] is True and obj['kind']=='largeFace' and obj['motion'] in ('mouth','head','face','shoulder'))
                    require(meta['config'][-3 if obj['motion'] in ('head','shoulder') else -4]=='1')
                else:require(meta['config'][-4 if obj['kind']=='largeFace' else -2]=='1')
                require(timestamp(obj['start']) and timestamp(obj['at']) and meta['stamp']<=obj['start'] and
                        (65<=obj['at']-obj['start']<=1250 if burst else 2000<obj['at']-obj['start']<=3500)
                        and obj['at']<=now()+1000)
                require(type(obj['x'])==list and len(obj['x'])==12 and
                        all(type(v) in (int,float) and math.isfinite(v) and 0<=v<=3 for v in obj['x']))
                require(obj['verdict'] in ('possible','ordinary','unsure') and type(obj['version'])==int and obj['version']>=0)
                db.execute('INSERT OR IGNORE INTO longcues VALUES (?,?)',(obj['key'],self._pack(obj)))
                return {'saved':True}
            if action == 'recordDetail':
                require(set(obj) == {'id'})
                parts = [self._unpack(r[0]) for r in db.execute('SELECT value FROM parts ORDER BY id')]
                cues = [self._unpack(r[0]) for r in db.execute('SELECT value FROM cues')]
                detail=dict(info=self._summary(meta), parts=parts, cues=sorted(cues, key=lambda c:c['stamp']))
                if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='longcues'").fetchone():
                    live=[self._unpack(r[0]) for r in db.execute('SELECT value FROM longcues')]
                    if live:detail['avLive']=sorted(live,key=lambda c:c['start'])
                return detail
            if action == 'recordRead':
                require(set(obj) == {'id', 'part'} and number(obj['part']))
                part = self._part(db, obj['part'])
                require(0 < part['bytes'] <= MAX_PART)
                out = bytearray()
                rows = db.execute('SELECT seq,value FROM fragments WHERE part=? ORDER BY seq', (obj['part'],))
                for i, (seq, data) in enumerate(rows):
                    require(seq == i and len(out) < part['bytes'], '这段录像有缺失，试试其他时段。')
                    out.extend(self.crypt(data, False))
                require(len(out) == part['bytes'] and out.startswith(WEBM), '这段录像不完整。')
                return bytes(out)
        raise RecordingError('无效的录像操作。')
