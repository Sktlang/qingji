"""Create a minimal offline Windows delivery. Re-use only notices for unchanged local components."""
from pathlib import Path
from hashlib import sha256
from shutil import copyfile
from zipfile import ZipFile,ZIP_DEFLATED

root=Path(__file__).resolve().parents[1]
out=root/'output'
exe=out/'轻记-星屿.exe'
guide=out/'识别校准与抽动案例.html'
intro=out/'先看这里-星屿.txt'
license_file=out/'第三方说明-星屿版.txt'
archive=out/'轻记-星屿版_Windows便携包.zip'
# A public checkout includes only the current release's documentation.
# Reuse the unchanged component notices, never its hashes or NumPy appendix.
source=root/license_file.name
if source.is_file():
    for src,dest in ((root/intro.name,intro),(root/'research'/guide.name,guide)):
        copyfile(src,dest)
    # Keep the optional, smaller system-browser package truthful in a full checkout.
    body=intro.read_text(encoding='utf-8-sig')
    if 'v0.3.0 完整版' in body:
        intro.write_text('轻记 · 星屿 v0.3.0 精简包  |  需要已安装的 Edge 或 Chrome\n\n'
                         '请先保存录像并退出旧版，然后解压并运行「轻记-星屿.exe」。\n\n'
                         +body[body.index('一  开始记录'):],encoding='utf-8-sig')
    base=source.read_text(encoding='utf-8-sig').split('\n\nNumPy 2.5.3 / ',1)[0]
    if '此完整版包含 ungoogled-chromium' in base:
        base=base.split('此完整版包含 ungoogled-chromium',1)[0]+'界面使用本机已安装的 Edge 或 Chrome。浏览器未包含在此包中。\n\n'+base[base.index('各用途共用「设置 → 线上 AI」入口。'):]
    base=base.split('各用途共用「设置 → 线上 AI」入口。',1)[0]+base[base.index('校验值 SHA-256'):]
else:
    base=(out/'第三方说明-湖畔陪伴版.txt').read_text(encoding='utf-8-sig')
def digest(p):return sha256(p.read_bytes()).hexdigest()
notice=base.split('校验值 SHA-256')[0].replace('湖畔陪伴版','星屿版')
notice+='各用途共用「设置 → 线上 AI」入口。双路标定按本次授权连接所选图片接口，单次复核和明信片生成逐次确认。云端模型和 API 密钥不包含在程序内。本机统一模型使用人工标定及降权的 AI 辅助建议，独立验证只用人工标定。\n\n校验值 SHA-256\n'
files=[exe,intro,guide]
for p in files+[root/'app/models'/k for k in ['face_landmarker.task','pose_landmarker_lite.task','yamnet.tflite']]:
    notice+=digest(p)+'  '+p.name+'\n'
notice+='\n\nMediaPipe Tasks 0.10.21 / Apache License 2.0'+base.split('MediaPipe Tasks 0.10.21 / Apache License 2.0',1)[1]
lic=root/'tmp/buildenv/Lib/site-packages/numpy-2.5.3.dist-info/licenses'
assert 'OpenBLAS' in (lic/'LICENSE.txt').read_text(encoding='utf-8-sig')
for leaf in sorted(lic.rglob('*')):
    if not leaf.is_file():continue
    notice+='\n\nNumPy 2.5.3 / '+leaf.relative_to(lic).as_posix()+'\n'+leaf.read_text(encoding='utf-8-sig')
license_file.write_text(notice,encoding='utf-8-sig')
files.append(license_file)
with ZipFile(archive,'w',compression=ZIP_DEFLATED,compresslevel=6) as z:
    for f in files:z.write(f,f.name)
with ZipFile(archive) as z:
    assert not z.testzip() and z.namelist()==[f.name for f in files]
    for f in files:assert z.read(f.name)==f.read_bytes()
print(archive.name,archive.stat().st_size,digest(archive))
