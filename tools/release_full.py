"""Build the self-contained Windows x64 distribution. Only the builder needs network access."""
import hashlib
import html
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
VERSION = '0.3.0'
ENGINE = '159.0.8154.58-1.1'
UPSTREAM = f'ungoogled-chromium_{ENGINE}_windows_x64'
URL = f'https://github.com/ungoogled-software/ungoogled-chromium-windows/releases/download/{ENGINE}/{UPSTREAM}.zip'
CHECKSUM = '2d0d7967644adf1c96c668bb998fef14ff631c7cfc6ccd9af451a7dd49326d83'
CACHE = ROOT/'tmp/full-release'
SOURCE = CACHE/'chromium.zip'
OUT = ROOT/'output'
DIST = OUT/f'轻记-星屿-v{VERSION}-完整版'
ZIP = OUT/f'Qingji-Isle-v{VERSION}-Full-Windows-x64.zip'
EXE = '轻记-星屿.exe'
INTRO = '先看这里-星屿.txt'
GUIDE = '识别校准与抽动案例.html'
NOTICE = '第三方说明-星屿版.txt'
CREDITS = 'Chromium-credits.txt'
MANIFEST = 'qingji-runtime.json'
DOCS = (INTRO, '资料/'+GUIDE, '资料/'+NOTICE, '资料/'+CREDITS)


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def verify_assets():
    entries = (ROOT/'tools/isle-assets.sha256').read_text('utf8').splitlines()
    allowed = {name: digest for digest, name in (entry.split('  ', 1) for entry in entries)}
    actual = {p.relative_to(ROOT).as_posix(): sha(p) for p in (ROOT/'app').rglob('*') if p.is_file()}
    changed = [key for key in actual.keys() | allowed.keys() if actual.get(key) != allowed.get(key)]
    if changed:
        raise ValueError(f'Review the asset allowlist before packaging: {sorted(changed)}')


def ensure_engine():
    if not SOURCE.exists():
        print('Fetching pinned Chromium build', ENGINE)
        partial = SOURCE.with_suffix('.part')
        with urllib.request.urlopen(URL, timeout=180) as response, partial.open('wb') as out:
            shutil.copyfileobj(response, out, 1024 * 1024)
        if sha(partial) != CHECKSUM:
            raise ValueError('Rejected Chromium download: SHA-256 mismatch')
        partial.replace(SOURCE)
    if sha(SOURCE) != CHECKSUM:
        raise ValueError('Invalid cached Chromium archive. Replace tmp/full-release/chromium.zip with ' + URL)


def unpack_engine(folder):
    """Only take files from the verified, pristine archive. Never use a browser profile."""
    files = {}
    with ZipFile(SOURCE) as z:
        for item in z.infolist():
            if item.is_dir():
                continue
            if not item.filename.startswith(UPSTREAM+'/'):
                raise ValueError(item.filename)
            name = item.filename[len(UPSTREAM)+1:]
            path = folder/'Runtime'/name
            if not path.resolve().is_relative_to(folder/'Runtime') or name in files:
                raise ValueError(name)
            path.parent.mkdir(parents=True, exist_ok=True)
            with z.open(item) as src, path.open('xb') as out:
                shutil.copyfileobj(src, out, 1024 * 1024)
            files[name] = dict(size=path.stat().st_size, sha256=sha(path))
    if not {'chrome.exe','chrome.dll','locales/zh-CN.pak','resources.pak'} <= files.keys():
        raise ValueError('Missing Chromium resources')
    return files


def credits(folder, work):
    # Read only the bundled license page, with a disposable profile and no Internet.
    cmd = [folder/'Runtime/chrome.exe', '--headless', '--allow-chrome-scheme-url', '--lang=en-US',
           '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-background-networking',
           '--disable-sync', '--disable-extensions', '--host-resolver-rules=MAP * ~NOTFOUND',
           '--proxy-server=http://127.0.0.1:1', '--user-data-dir='+str(work/'credits-profile'),
           '--dump-dom', 'chrome://credits/']
    page = subprocess.run(cmd, check=True, capture_output=True, timeout=60).stdout.decode('utf8')
    rows = re.findall(r'<span class="title">(.*?)</span>.*?<pre>(.*?)</pre>', page, re.S)
    if len(rows) < 100 or len(rows) != page.count('<pre>'):
        raise ValueError('Cannot extract full Chromium license text')
    notice = (ROOT/'tools/chromium-notices.txt').read_text('utf8')
    notice += '\n\nBundled Chromium dependencies (chrome://credits/)\n'
    for heading, body in rows:
        notice += '\n\n' + html.unescape(heading) + '\n' + html.unescape(body).replace('\r\n','\n')
    (folder/'资料'/CREDITS).write_text(notice, encoding='utf-8-sig', newline='\n')
    print('Chromium third-party notices:', len(rows))


def build_executable(folder, work, files):
    manifest = work/MANIFEST
    manifest.write_text(json.dumps(dict(version=VERSION, engine=ENGINE, source=CHECKSUM, files=files),
                                   sort_keys=True), 'utf8')
    metadata = work/'version.txt'
    version = (*map(int, VERSION.split('.')), 0)
    metadata.write_text(f"""VSVersionInfo(
 ffi=FixedFileInfo(filevers={version}, prodvers={version}, mask=0x3f, flags=0, OS=0x40004, fileType=1, subtype=0, date=(0,0)),
 kids=[StringFileInfo([StringTable('080404B0', [
  StringStruct('FileDescription','轻记 · 星屿 完整版'),
  StringStruct('FileVersion','{VERSION}.0'),
  StringStruct('OriginalFilename','{EXE}'),
  StringStruct('ProductName','轻记 · 星屿'),
  StringStruct('ProductVersion','{VERSION}')])]),
 VarFileInfo([VarStruct('Translation',[2052,1200])])])""", 'utf8')
    icon = ROOT/'tools/isle.ico'
    subprocess.run([sys.executable, '-m', 'PyInstaller', '--log-level', 'WARN', '--onefile', '--windowed',
                    '--noupx', '--noconfirm', '--name', Path(EXE).stem, '--icon', icon,
                    '--version-file', metadata, '--add-data', f'{ROOT/"app"}:app',
                    '--add-data', f'{icon}:tools', '--add-data', f'{manifest}:.', '--distpath', folder,
                    '--workpath', work/'build', '--specpath', work, ROOT/'assistant_local.py'],
                   cwd=ROOT, check=True)
    # The executable must work without the developer's Python, pip, installed browsers or media tools.
    env = dict(os.environ, PATH=str(Path(os.environ['SystemRoot'])/'System32'), LOCALAPPDATA=str(work),
               TEMP=str(work), TMP=str(work), ProgramFiles=str(work), **{'ProgramFiles(x86)':str(work)})
    subprocess.run([folder/EXE, '--self-test'], cwd=work, env=env, check=True, timeout=100)
    print('PASS full EXE self-test, offline training and encrypted storage')


def documents(folder):
    shutil.copyfile(ROOT/INTRO, folder/INTRO)
    src = ROOT/'research'/GUIDE
    shutil.copyfile(src if src.is_file() else OUT/GUIDE, folder/'资料'/GUIDE)
    src = ROOT/NOTICE
    base = (src if src.is_file() else OUT/NOTICE).read_text('utf-8-sig')
    head = base.split('校验值 SHA-256')[0]
    begin = head.index('此完整版包含 ungoogled-chromium' if '此完整版包含 ungoogled-chromium' in head else '界面使用本机已安装')
    head = (head[:begin] + f'此完整版包含 ungoogled-chromium {ENGINE} Windows x64。详见 Chromium-credits.txt。\n'
            f'{URL}\n原始 ZIP SHA-256 {CHECKSUM}\n\n' + head[head.index('各用途共用「设置 → 线上 AI」入口。'):])
    if ENGINE not in head or 'NumPy 2.5.3' not in base:
        raise ValueError('Review the component notices')
    notice = head + '校验值 SHA-256\n'
    for name in (EXE, INTRO, '资料/'+GUIDE, '资料/'+CREDITS):
        notice += sha(folder/name)+'  '+name+'\n'
    for name in ('face_landmarker.task','pose_landmarker_lite.task','yamnet.tflite'):
        notice += sha(ROOT/'app/models'/name)+'  '+name+'\n'
    notice += '\n\n' + base[base.index('MediaPipe Tasks 0.10.21 / Apache License 2.0'):]
    (folder/'资料'/NOTICE).write_text(notice, encoding='utf-8-sig')


def main():
    if sys.platform != 'win32' or platform.machine().upper() not in ('AMD64','X86_64') or sys.maxsize <= 2**32:
        raise SystemExit('Build with 64-bit Python on Windows x64')
    CACHE.mkdir(exist_ok=True, parents=True)
    OUT.mkdir(exist_ok=True)
    verify_assets()
    ensure_engine()
    with tempfile.TemporaryDirectory(dir=CACHE, prefix='build-', ignore_cleanup_errors=True) as path:
        work = Path(path)
        folder = work/'package'
        (folder/'资料').mkdir(parents=True)
        files = unpack_engine(folder)
        credits(folder, work)
        build_executable(folder, work, files)
        documents(folder)
        names = [EXE, *DOCS, *('Runtime/'+k for k in sorted(files))]
        archive = work/ZIP.name
        with ZipFile(archive, 'w', compression=ZIP_DEFLATED, compresslevel=6) as z:
            for name in names:
                z.write(folder/name, name)
        with ZipFile(archive) as z:
            if z.namelist() != names or z.testzip() is not None:
                raise ValueError('Invalid release archive')
        # Never merge a new runtime into a possibly modified existing directory.
        if DIST.exists():
            backup = CACHE/('previous-'+work.name)
            DIST.rename(backup)
            print('Previous unpacked copy retained at', backup)
        folder.rename(DIST)
        archive.replace(ZIP)
        print(ZIP.name, ZIP.stat().st_size, sha(ZIP))


if __name__ == '__main__':
    main()
