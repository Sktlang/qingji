"""Render the app's own vector mark into the Windows executable icon."""
from io import BytesIO
from pathlib import Path
import os
from PIL import Image
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
edge=Path(os.environ['ProgramFiles(x86)'])/'Microsoft/Edge/Application/msedge.exe'
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=str(edge),headless=True,args=['--disable-gpu'])
    try:
        page=b.new_page(viewport={'width':512,'height':512})
        page.set_content('<style>body{margin:0}svg{display:block;width:512px;height:512px}</style>'+
                         (root/'app/star-fox.svg').read_text('utf8'))
        im=Image.open(BytesIO(page.screenshot(omit_background=True))).convert('RGBA')
        im.save(root/'tools'/'isle.ico',sizes=[(n,n) for n in (16,20,24,32,40,48,64,128,256)])
    finally:b.close()
