"""Audit the release allow-list, compiled modules, assets, archive and bundled checksums."""
from hashlib import sha256
from pathlib import Path
import hashlib,json,marshal,types,zipfile,sys
from PyInstaller.archive.readers import CArchiveReader

# These three reviewed illustrations are the only raster images allowed in an
# Isle executable. Paths match the Windows PyInstaller archive, not basenames.
GUIDE_MEDIA = {
    r'app\guide\boat.jpg': 'c20be4aeca2baae9f83bd910a73c24e7ac0b10ef72ff44adcf66b6da7dfd3328',
    r'app\guide\fox.png': 'a628f7b238cc82a8ff9c6e57b8d4cf26003fc0d63cff09d6c9000797669513db',
    r'app\guide\study.jpg': 'f3b6ee71dcc73f50a5dfd6aa1a4e1accd2e9fbe95cc6dee4fd3ef681a3d2a564',
}
LOCAL_MODULES = (
    'anticipation_local','tray_local','fusion_local','review_service','art_local','learning_local',
    'recording_local','reminder_local','dual_local','evolution_local','forecast_local','support_local',
)

root=Path(__file__).resolve().parents[1]
out=root/'output'
binary=out/'轻记-星屿.exe'
pack=out/'轻记-星屿版_Windows便携包.zip'
full='--full' in sys.argv
if full:
    sys.path.insert(0,str(root/'tools'))
    import release_full as build
    out=build.DIST
    binary,pack=out/build.EXE,build.ZIP
    build.verify_assets()
app=CArchiveReader(str(binary))

def signature(code):
    def norm(v):
        return signature(v) if isinstance(v,types.CodeType) else v
    return (code.co_name,code.co_names,code.co_varnames,code.co_freevars,code.co_cellvars,
            code.co_flags,code.co_argcount,code.co_code,tuple(map(norm,code.co_consts)))

def check(module,code):
    source=compile((root/(module+'.py')).read_bytes(),module+'.py','exec',dont_inherit=True)
    assert signature(code)==signature(source),module

check('assistant_local',marshal.loads(app.extract('assistant_local')))
pyz=app.open_embedded_archive('PYZ.pyz')
assert 'numpy' in pyz.toc
for name in LOCAL_MODULES:
    assert name in pyz.toc,name
    check(name,pyz.extract(name))
print('PASS entry point and',len(LOCAL_MODULES),'local compiled modules match current source')
assets={str(p.relative_to(root)):p for p in (root/'app').rglob('*') if p.is_file()}
assert GUIDE_MEDIA.keys() <= assets.keys(),GUIDE_MEDIA.keys()-assets.keys()
assert set(k for k in app.toc if k.startswith('app\\'))==set(assets)
for relative,path in assets.items():
    if relative in GUIDE_MEDIA:
        assert sha256(path.read_bytes()).hexdigest()==GUIDE_MEDIA[relative],relative
    else:
        assert path.suffix in {'.mjs','.js','.html','.txt','.svg','.css','.json','.qjz','.task','.wav','.tflite','.wasm'},relative
    assert app.extract(relative)==path.read_bytes(),relative
for k in app.toc:
    if k in GUIDE_MEDIA:
        assert sha256(app.extract(k)).hexdigest()==GUIDE_MEDIA[k],k
    else:
        assert not k.lower().endswith(('.qjr','.bin','.db','.webm','.mp4','.jpg','.jpeg','.bmp','.png','.log','.webp')),k
    if k.lower().endswith('.wav'):assert k=='app\\cues\\drop.wav'
    assert not any(p in k.lower().split('\\') for p in ['tmp','tests','notes','logs','recordings','learning'])
print('PASS all',len(assets),'application assets verified byte-for-byte, no recordings, app data or fixtures')
allow=[binary.name,'先看这里-星屿.txt','识别校准与抽动案例.html','第三方说明-星屿版.txt']
if full:
    assert build.sha(build.SOURCE)==build.CHECKSUM
    manifest=json.loads(app.extract(build.MANIFEST))
    assert manifest['version']==build.VERSION and manifest['engine']==build.ENGINE
    assert manifest['source']==build.CHECKSUM
    assert {'VCRUNTIME140.dll','VCRUNTIME140_1.dll','python312.dll'}<=app.toc.keys()
    assert any('openblas' in n for n in app.toc)
    with zipfile.ZipFile(build.SOURCE) as upstream:
        names={i.filename.removeprefix(build.UPSTREAM+'/'):i for i in upstream.infolist() if not i.is_dir()}
        assert names.keys()==manifest['files'].keys()
        for key,item in names.items():
            with upstream.open(item) as stream:
                digest=hashlib.file_digest(stream,'sha256').hexdigest()
            assert manifest['files'][key]==dict(size=item.file_size,sha256=digest),key
            assert build.sha(out/'Runtime'/key)==digest,key
    allow=[binary.name,*build.DOCS,*('Runtime/'+k for k in sorted(names))]
    assert {p.relative_to(out).as_posix() for p in out.rglob('*') if p.is_file()}==set(allow)
    assert (out/build.INTRO).read_bytes()==(root/build.INTRO).read_bytes()
    print('PASS',len(names),'bundled Chromium files, matching pinned clean upstream')
with zipfile.ZipFile(pack) as z:
    assert z.namelist()==allow
    assert z.testzip() is None
    notice='资料/'+build.NOTICE if full else allow[-1]
    notes=z.read(notice).decode('utf-8-sig')
    if full:
        assert build.ENGINE in notes and '浏览器未包含' not in notes
        assert b'ungoogled-chromium' in z.read('资料/'+build.CREDITS)
    assert 'NumPy 2.5.3' in notes and 'OpenBLAS' in notes
    for n in allow:
        if n.startswith('Runtime/'):
            with z.open(n) as stream:
                assert hashlib.file_digest(stream,'sha256').hexdigest()==manifest['files'][n[8:]]['sha256'],n
            continue
        data=z.read(n)
        assert data==(out/n).read_bytes()
        if n!=notice:assert sha256(data).hexdigest()+'  '+n in notes
    print('PASS ZIP contains only',len(allow),'approved items, valid CRC and matching hashes')
for path in (binary,pack):
    print(path.name,path.stat().st_size,sha256(path.read_bytes()).hexdigest().upper())
