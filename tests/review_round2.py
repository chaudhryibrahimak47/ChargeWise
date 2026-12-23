"""Browser acceptance run. Uses local Edge and optional Playwright / Pillow packages."""

import io
import os
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "reports/screenshots"
PAGES = {
    "overview": "#forecast",
    "patterns": "#series",
    "lab": "#horizon",
    "simulator": "#garage",
    "methods": "table",
}


def navigate(frame, page_index):
    frame.locator("nav button").nth(page_index).click()
    frame.locator(list(PAGES.values())[page_index]).first.wait_for()


def record_garage(frame):
    frames = []
    # Sample the authoritative clock across the workday, pausing at each instant.
    for minute in range(8 * 60, 16 * 60 + 1, 10):
        frame.locator("#scrub").fill(str(minute / 60))
        raw = frame.locator(".garagepanel").screenshot(animations="disabled")
        with Image.open(io.BytesIO(raw)) as image:
            image.thumbnail((900, 620), Image.Resampling.LANCZOS)
            frames.append(image.convert("RGB"))
    frames[0].save(
        OUT / "garage-replay.gif",
        save_all=True,
        append_images=frames[1:],
        duration=150,
        loop=0,
        optimize=True,
    )


def main():
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(
            viewport={"width": 1366, "height": 768}, accept_downloads=True
        )
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(os.getenv("CHARGEWISE_URL", "http://127.0.0.1:8516"))
        frame = page.frame_locator('iframe[title*="chargewise"]')
        frame.locator("#forecast .main-svg").first.wait_for(timeout=90000)

        for width, height in [(1366, 768), (1920, 1080)]:
            page.set_viewport_size({"width": width, "height": height})
            for index, slug in enumerate(PAGES):
                navigate(frame, index)
                page.wait_for_timeout(200)
                assert frame.locator("body").evaluate("b=>b.scrollWidth<=innerWidth+1")
                page.screenshot(path=OUT / f"{slug}-{width}.png")
                print(width, slug, flush=True)

        navigate(frame, 0)
        for date in ["2019-11-01", "2019-11-03", "2019-12-31", "2019-11-20"]:
            frame.locator("#date").select_option(date)
            frame.get_by_text("Issued " + date, exact=False).wait_for(timeout=60000)
        for model in frame.locator("#model option").all_text_contents():
            frame.locator("#model").select_option(model)
            frame.locator(".card strong").first.evaluate("""el=>{
                const rows=D.forecast[model],peak=Math.max(...rows.map(r=>r.forecast));
                if(el.textContent!==fmt(peak)+' kW')throw Error('Peak mismatch');
                const values=[...document.querySelectorAll('.card strong')].map(c=>c.textContent);
                if(values[2]!==fmt(sum(rows.map(r=>r.forecast)),0)+' kWh')throw Error('Energy mismatch');
            }""")
        frame.locator("#band").select_option("95%")
        frame.locator("#reveal").check()
        assert frame.locator("#forecast").evaluate(
            "p=>p.data.some(t=>t.name==='Measured')"
        )
        frame.locator("#model").select_option("XGBoost direct")
        frame.get_by_text("Explore demand patterns →").click()
        frame.locator("#month").select_option("2019-03")
        for frequency in ["Weekly", "Hourly", "Daily"]:
            frame.locator("#freq").select_option(frequency)
        for name in frame.locator("#comp option").all_text_contents():
            frame.locator("#comp").select_option(name)

        navigate(frame, 2)
        frame.locator("#variant").select_option("Fourier weekly")
        frame.locator("#score").select_option("RMSE")
        assert frame.locator("#rank").evaluate("p=>p.data[0].y.length===S.scores.filter(r=>r.split==='test').length")
        frame.locator("summary").click()
        for chart in ["#horizon", "#acf", "#split", "#fourier"]:
            assert frame.locator(chart).evaluate("p=>p.data.some(t=>t.y.length>0)")

        navigate(frame, 3)
        frame.locator("#play").focus()
        frame.locator("#play").press("Space")
        page.wait_for_timeout(450)
        frame.locator("#play").press("Space")
        assert float(frame.locator("#scrub").input_value()) > 10
        frame.locator("#speed").select_option("12×")
        frame.locator("#next").click()
        frame.locator("#back").click()
        frame.locator("#reset").click()
        assert float(frame.locator("#scrub").input_value()) == 0
        frame.locator("#scrub").fill("10")
        for policy in frame.locator("#policy option").all_text_contents():
            frame.locator("#policy").select_option(policy)
            assert float(frame.locator("#scrub").input_value()) == 10
        frame.locator("#policy").select_option("Forecast guided")
        for deck in range(3):
            frame.locator("#deck").select_option(index=deck)
        canvas = frame.locator("#garage")
        target = canvas.evaluate("""el=>{
            for(let y=10;y<el.clientHeight;y+=4)for(let x=10;x<el.clientWidth;x+=4){
                const bay=engine.pick(x,y);
                if(bay!==undefined && bay!==selected && D.cars.some(c=>c.bay===bay && c.arr<=time && time<c.dep))
                    return {x,y,bay};
            }
        }""")
        canvas.click(position={"x": target["x"], "y": target["y"]})
        assert int(frame.locator("#bay").input_value()) == target["bay"]
        assert "EV " in frame.locator("#ins").inner_text()
        frame.locator("#bay").select_option("22")
        frame.locator("#zoom").click()
        frame.locator("#low").check()
        frame.locator("#low").uncheck()
        frame.locator("#zoom").click()

        frame.locator("#adjust").click()
        assert frame.locator("#cap").evaluate("e=>document.activeElement===e")
        frame.locator("#cap").fill("45")
        frame.locator("#tariff").select_option("Flat")
        frame.locator("#factor").select_option("1.5")
        frame.locator("#arrival").select_option("Weekly naive")
        frame.get_by_text("Run scenario →").click()
        frame.locator("#busy").wait_for(state="hidden", timeout=90000)
        assert "/ 45" in frame.locator("#live").inner_text()
        frame.get_by_text("Run scenario →").click()
        frame.locator("#busy").wait_for(state="hidden", timeout=5000)
        frame.locator("#defaults").click()
        frame.locator("#busy").wait_for(state="hidden", timeout=90000)
        assert "/ 60" in frame.locator("#live").inner_text()

        page.set_viewport_size({"width": 1366, "height": 768})
        record_garage(frame)
        navigate(frame, 4)
        frame.locator("summary").click()
        with page.expect_download() as download:
            frame.get_by_text("metrics_energy.csv ↓").click()
        assert (
            download.value.path().read_bytes()
            == (ROOT / "reports/metrics_energy.csv").read_bytes()
        )
        assert not errors, errors
        print("Browser interaction checks passed", flush=True)
        browser.close()


if __name__ == "__main__":
    main()
