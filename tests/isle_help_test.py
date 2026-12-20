"""Render the offline help against a disposable diary. Never use devices or external services."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from PIL import Image
from playwright.sync_api import expect

from probe import ROOT, browser, serve, sync_playwright


# Public illustrations from the reviewed help draft. No other media belongs here.
ART = {
    "boat.jpg": ("image/jpeg", (480, 270), "c20be4aeca2baae9f83bd910a73c24e7ac0b10ef72ff44adcf66b6da7dfd3328"),
    "fox.png": ("image/png", (204, 155), "a628f7b238cc82a8ff9c6e57b8d4cf26003fc0d63cff09d6c9000797669513db"),
    "study.jpg": ("image/jpeg", (840, 472), "f3b6ee71dcc73f50a5dfd6aa1a4e1accd2e9fbe95cc6dee4fd3ef681a3d2a564"),
}


def check_assets():
    guide = ROOT / "app" / "guide"
    assert {p.name for p in guide.iterdir()} == {*ART, "intro.css"}
    for name, (_, size, digest) in ART.items():
        path = guide / name
        assert sha256(path.read_bytes()).hexdigest() == digest, name
        with Image.open(path) as im:
            im.load()
            assert im.size == size and not im.getexif(), name
            assert set(im.info) <= {"jfif", "jfif_unit", "jfif_density", "jfif_version", "icc_profile"}


def check_fit(dialog):
    overflow = dialog.evaluate("""el => [el, ...el.querySelectorAll(
        '.dialogBody,.helpStart,.isleStory,.isleCaption,.isleHow,.isleOpt,.helpTopic[open],.helpTopic[open] p'
    )].filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 2).map(e => e.id || e.className || e.tagName)""")
    assert not overflow, overflow
    assert dialog.evaluate("""el => {
        const r=el.getBoundingClientRect();
        return r.left>=-1 && r.top>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1
    }""")


def check_layout(page, width, height, inspect=None):
    page.set_viewport_size(dict(width=width, height=height))
    if not page.locator("#about").is_visible():
        page.locator("#railMore").click()
    page.locator("#about").click()
    dialog = page.get_by_role("dialog", name="使用说明")
    expect(dialog).to_be_visible()
    expect(dialog.locator(".isleCaption h3")).to_contain_text("先留个记号")
    expect(dialog.locator(".isleStory")).to_have_css("display", "grid")
    assert dialog.locator(".isleCaption h3").evaluate(
        "e => e.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(e).lineHeight)) + 1"
    ), "wrapped heading at " + str(width)
    search = dialog.get_by_role("searchbox", name="查找使用说明")
    expect(search).to_have_value("")
    expect(search).to_be_in_viewport(ratio=1)
    images = dialog.locator(".helpStart img")
    expect(images).to_have_count(len(ART))
    rendered = images.evaluate_all("""async images => Promise.all(images.map(async img => {
        await img.decode();
        const box=img.getBoundingClientRect();
        return [img.getAttribute('src'), img.alt, box.width, box.height]
    }))""")
    assert {row[0] for row in rendered} == {"/guide/" + name for name in ART}
    assert all(alt and w > 30 and h > 30 for _, alt, w, h in rendered), rendered
    check_fit(dialog)
    if inspect:
        inspect(page, width, "intro")

    # Follow an ordinary click, then try the same content via the help search.
    privacy = dialog.locator(".helpTopic").filter(has=page.get_by_text("线上复核与隐私", exact=True))
    privacy.locator("summary").click()
    expect(privacy.locator("p").first).to_be_visible()
    search.fill("API Key")
    expect(dialog.locator(".helpStart")).to_be_hidden()
    expect(privacy).to_have_attribute("open", "")
    for phrase in ("Responses", "Chat Completions", "测试双图识别", "已有和新增", "32 帧",
                   "双路标定不发原声", "停止发送", "单次复核", "一小段原声", "彻底退出后须重新授权"):
        expect(privacy).to_contain_text(phrase)
    assert not any(s in privacy.inner_text() for s in ("DRAGON3API_KEY", "可选 Sol"))
    check_fit(dialog)
    if inspect:
        inspect(page, width, "privacy")
    search.fill("CBIT")
    expect(dialog.locator(".helpTopic[open]").filter(has_text="竞争反应练习")).to_be_visible()
    search.fill("开始计时")
    expect(dialog.locator(".helpTopic[open]").filter(has_text="入镜后点")).to_be_visible()
    search.fill("NoSuchHelpTopic_78")
    expect(dialog.locator("#helpEmpty")).to_be_visible()
    search.fill("")
    expect(dialog.locator(".helpStart")).to_be_visible()
    dialog.get_by_role("button", name="关闭说明").click()
    expect(dialog).to_be_hidden()
    print("PASS offline help", width, height, flush=True)


def main(inspect=None):
    check_assets()
    errors = []
    assets = {}

    def reject_upload(*_args, **_kwargs):
        errors.append("attempted API call")
        raise AssertionError("API disabled in help test")

    with TemporaryDirectory(ignore_cleanup_errors=True) as folder, sync_playwright() as playwright:
        server = serve(folder, reject_upload)
        try:
            b = browser(playwright, "--disable-gpu")
            try:
                page = b.new_page(reduced_motion="reduce", service_workers="block")
                page.set_default_timeout(6000)
                page.on("pageerror", lambda e: errors.append(e.message[:140]))
                page.add_init_script("""window.mediaAttempts=0;
                    navigator.mediaDevices.getUserMedia=async()=>{mediaAttempts++;throw Error('blocked')}""")

                def route(request):
                    url = urlsplit(request.request.url)
                    if url.scheme in ("data", "blob") or (url.scheme == "http" and url.netloc == server.host):
                        return request.continue_()
                    errors.append("external request")
                    request.abort()

                def response(r):
                    url = urlsplit(r.url)
                    if url.path.startswith("/guide/"):
                        assets[Path(url.path).name] = (r.status, r.headers["content-type"].split(";")[0])

                page.route("**/*", route)
                page.on("response", response)
                page.goto(server.url, wait_until="networkidle")
                for width, height in ((1366, 840), (768, 620), (390, 844), (320, 568)):
                    check_layout(page, width, height, inspect)
                expected = {k: (200, v[0]) for k, v in ART.items()}
                assert assets == {**expected, "intro.css": (200, "text/css")}, assets
                assert page.evaluate("window.mediaAttempts") == 0
                assert not errors, errors
                print("PASS image integrity, MIME types, search, no device access or external calls")
            finally:
                b.close()
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    main()
