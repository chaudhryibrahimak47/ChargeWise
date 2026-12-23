"""Round 3 browser regression and visual evidence using the local Edge browser."""

import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "reports/screenshots/round3"
URL = os.getenv("CHARGEWISE_URL", "http://127.0.0.1:8516")


def state(frame, expression):
    return frame.locator("body").evaluate("()=>(" + expression + ")")


def wait_state(frame, expression, timeout=60000):
    frame.locator("body").evaluate(
        "()=>new Promise((ok,fail)=>{const end=Date.now()+"
        + str(timeout)
        + ";const t=setInterval(()=>{if("
        + expression
        + "){clearInterval(t);ok(true)}else if(Date.now()>end){clearInterval(t);fail(Error('state timeout'))}},50)})"
    )


def visit(frame, index, selector):
    frame.locator("nav button").nth(index).click()
    frame.locator(selector).first.wait_for()


def overview(frame):
    frame.locator("#back-overview").click()
    frame.locator("#kpi-peak").wait_for()


def assert_settings_visible(frame):
    assert state(frame, "document.activeElement===document.querySelector('#cap')")
    rect = frame.locator("#cap").evaluate(
        "e=>({top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom,height:innerHeight})"
    )
    assert 0 <= rect["top"] < rect["bottom"] <= rect["height"], rect
    assert frame.locator("#settings-details").evaluate("e=>e.open")


def scenario_roundtrip(frame, cap, page):
    frame.locator("#adjust-bottom").click()
    wait_state(frame, "document.activeElement===document.querySelector('#cap')")
    assert_settings_visible(frame)
    page.screenshot(path=OUT / f"settings-focus-{page.viewport_size['width']}.png")
    old = state(
        frame, "({day:D.date,bay:selected,vehicle:selectedVehicle,t:time,playing})"
    )
    frame.locator("#cap").fill(str(cap))
    frame.locator("#tariff").select_option("Flat")
    frame.locator("#factor").select_option("1.5")
    frame.locator("#arrival").select_option("Weekly naive")
    frame.get_by_text("Run scenario →", exact=True).click()
    wait_state(frame, f"D.capacity==={cap} && pending===null && !scenarioNavigation")
    assert " / " + str(cap) in frame.locator("#live").inner_text()
    assert state(frame, "selected") == old["bay"]
    assert state(frame, "selectedVehicle") == old["vehicle"]
    assert state(frame, "D.date") == old["day"]
    assert state(frame, "Math.abs(time-" + str(old["t"]) + ")<0.6")
    assert state(frame, "playing") == old["playing"]
    wait_state(
        frame,
        "document.querySelector('#scenario-comparison').getBoundingClientRect().top>=0&&document.querySelector('#scenario-comparison').getBoundingClientRect().top<innerHeight/2",
    )
    frame.locator("#adjust-bottom").click()
    wait_state(frame, "document.activeElement===document.querySelector('#cap')")
    assert_settings_visible(frame)
    assert frame.locator("#cap").input_value() == str(cap)
    frame.locator("#defaults").click()
    wait_state(frame, "D.capacity===60 && pending===null && !scenarioNavigation")
    assert " / 60" in frame.locator("#live").inner_text()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(
            viewport={"width": 1366, "height": 768}, accept_downloads=True
        )
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(URL)
        frame = page.frame_locator('iframe[title*="chargewise"]')
        frame.locator("#kpi-peak").wait_for(timeout=90000)
        wait_state(
            frame, "document.querySelector('#forecast').data?.length>=4 && !!S.periods"
        )
        assert state(frame, "document.querySelector('#forecast').data[0].x.length===48")
        assert state(frame, "document.querySelector('#forecast').data[3].x.length===24")
        # Every KPI is an actual button, and drill-down preserves the shared date.
        day = state(frame, "D.date")
        for card in ["peak", "hour", "energy", "best", "improvement", "impact"]:
            button = frame.locator("#kpi-" + card)
            button.focus()
            assert button.evaluate("e=>document.activeElement===e")
            if card in ("peak", "hour"):
                button.press("Enter" if card == "peak" else "Space")
            else:
                button.click()
            if card == "peak":
                wait_state(
                    frame,
                    "document.querySelector('#forecast').layout.xaxis.range[0]>-48",
                )
                frame.locator("#reset-timeline").click()
                assert state(
                    frame,
                    "document.querySelector('#forecast').layout.xaxis.range[0]===-48",
                )
            elif card == "hour":
                frame.locator("#pattern-selection").wait_for()
                wait_state(
                    frame,
                    "document.querySelector('#pattern-selection').textContent.includes('10:00')",
                )
                assert state(frame, "selectedCell.dow===2 && selectedCell.hour===10")
                overview(frame)
            elif card == "energy":
                assert frame.locator("#freq").input_value() == "Daily"
                assert state(frame, "patternFocusDate===D.date")
                overview(frame)
            elif card in ("best", "improvement"):
                frame.locator("#lab-comparison").wait_for()
                assert state(frame, "labModel==='Weekly naive'")
                assert state(frame, "model===S.experiment.energy.winner")
                overview(frame)
            else:
                frame.locator("#scenario-comparison").wait_for()
                wait_state(
                    frame,
                    "document.querySelector('#scenario-comparison').getBoundingClientRect().top<innerHeight/2",
                )
                overview(frame)
            assert state(frame, "D.date") == day
        print("Six KPI actions and back navigation passed", flush=True)
        for date in ["2019-11-01", "2019-11-03", "2019-12-31", "2019-11-20"]:
            frame.locator("#date").select_option(date)
            wait_state(frame, f"D.date==='{date}' && pending===null")
            assert state(
                frame, "document.querySelector('#forecast').data[0].x.length===48"
            )
        for name in frame.locator("#model option").all_text_contents():
            frame.locator("#model").select_option(name)
            assert state(
                frame,
                "document.querySelector('#kpi-peak .research-value').textContent.startsWith(fmt(forecastDay().peak))",
            )
        frame.locator("#model").select_option("XGBoost direct")
        frame.locator("#band").select_option("95%")
        frame.locator("#reveal").check()
        assert state(
            frame,
            "document.querySelector('#forecast').data.some(t=>t.name==='Measured actuals')",
        )
        frame.locator("#reveal").uncheck()
        frame.locator("#band").select_option("80%")
        # Measured-only aggregation, actual local-calendar boundaries and empty states.
        visit(frame, 1, "#series")
        frame.locator("#month").select_option("2019-02")
        for freq in ["Hourly", "Daily", "Weekly", "Monthly"]:
            frame.locator("#freq").select_option(freq)
            wait_state(frame, "document.querySelector('#series').data?.length>0")
            text = frame.locator("#bucket-finding").inner_text()
            assert "633 of 672" in text and "94.2%" in text, text
        assert state(frame, "document.querySelector('#series').data[0].y.length===1")
        frame.locator("#freq").select_option("Weekly")
        assert state(
            frame, "document.querySelector('#series').data[0].y.every(Number.isFinite)"
        )
        assert state(
            frame,
            "Math.abs(sum(document.querySelector('#series').data[0].y)-8055.379817)<1e-5",
        )
        page.screenshot(path=OUT / "february-after-1366.png")
        frame.locator("#complete-only").check()
        frame.locator("#empty-periods").wait_for(state="visible")
        frame.locator("#show-partial").click()
        assert frame.locator("#empty-periods").is_hidden()
        frame.locator("#coverage-filter").select_option("0.95")
        assert "3 of 5" in frame.locator("#bucket-finding").inner_text()
        frame.locator("#coverage-filter").select_option("0")
        for m, n in [("2019-03", 23), ("2019-11", 25)]:
            frame.locator("#month").select_option(m)
            frame.locator("#freq").select_option("Daily")
            assert state(frame, f"S.periods[month].Daily.some(b=>b.full_hours==={n})")
        frame.locator("#month").select_option("2019-02")
        frame.locator("#heat").scroll_into_view_if_needed()
        heat = frame.locator("#heat")
        point = heat.evaluate(
            "e=>{const l=e._fullLayout;return {x:l.xaxis._offset+l.xaxis.d2p(9),y:l.yaxis._offset+l.yaxis.d2p(1)}}"
        )
        heat.click(position=point)
        wait_state(frame, "selectedCell?.dow===1 && selectedCell?.hour===9")
        assert "Tue 09:00" in frame.locator("#pattern-selection").inner_text()
        for comp in ["Daily cycle", "Weekly cycle", "Residual", "Observed"]:
            frame.locator("#comp").select_option(comp)
        # Synthetic rendering fixtures are confined to this browser test.
        frame.locator("#series").evaluate("""async e=>{
          const prior=S.periods[month].Daily,priorFreq=frequency;frequency='Daily';
          const item={label:'fixture',expected:1,full_hours:1,valid:1,coverage:1,energy:0,partial:false};
          S.periods[month].Daily=[item];renderEnergy([]);if(e.data[0].y[0]!==0||!e.data.some(t=>t.name==='Measured zero'))throw Error('zero not visible');
          S.periods[month].Daily=[{...item,valid:0,coverage:0,energy:null}];renderEnergy([]);if(!e.data.some(t=>t.name==='Unavailable')||document.querySelector('#empty-periods').hidden)throw Error('all missing state');
          S.periods[month].Daily=prior;frequency=priorFreq;renderEnergy(H.filter(r=>r.month===month));
        }""")
        print("Period aggregation, DST, coverage filter and heatmap passed", flush=True)
        visit(frame, 2, "#rank")
        frame.locator("#score").select_option("RMSE")
        assert state(
            frame,
            "document.querySelector('#rank').data[0].y.length===S.scores.filter(r=>r.split==='test').length",
        )
        frame.locator("#variant").select_option("Fourier weekly")
        frame.locator("#lead-hour").select_option("16")
        wait_state(frame, "document.querySelector('#horizon').layout.shapes[0].x0===16")
        assert "Lead hour 16" in frame.locator("#horizon-finding").inner_text()
        frame.locator("#inspect-miss").click()
        assert frame.locator("#reveal").is_checked()
        wait_state(
            frame, "document.querySelector('#forecast').layout.xaxis.range[0]>-48"
        )
        frame.locator("#acf").locator("..").locator("summary").click()
        wait_state(frame, "document.querySelector('#acf').data?.length>0")
        frame.locator("#score").select_option("MAE")
        print("Forecast model comparisons and peak inspection passed", flush=True)
        visit(frame, 3, "#garage")
        frame.locator("#play").press("Space")
        page.wait_for_timeout(400)
        frame.locator("#policy").select_option("No reservation")
        assert state(frame, "playing")
        frame.locator("#play").press("Space")
        frame.locator("#policy").select_option("Forecast guided")
        # The plotted load is a second interactive control for the same replay clock.
        chart = frame.locator("#compare")
        chart.scroll_into_view_if_needed()
        point = chart.evaluate("""e=>{const l=e._fullLayout;return {
            x:l.xaxis._offset+l.xaxis.d2p(14),
            y:l.yaxis._offset+l.yaxis.d2p(D.load[policy][14])}}""")
        chart.click(position=point)
        wait_state(
            frame,
            "time===14 && document.querySelector('#compare').layout.shapes[0].x0===14",
        )
        frame.locator("#scrub").fill("10")
        frame.locator("#speed").select_option("12×")
        frame.locator("#next").click()
        frame.locator("#back").click()
        frame.locator("#reset").click()
        assert state(frame, "time===0")
        frame.locator("#scrub").fill("10")
        for policy in frame.locator("#policy option").all_text_contents():
            frame.locator("#policy").select_option(policy)
            assert state(frame, "time===10")
        frame.locator("#policy").select_option("Forecast guided")
        for deck in range(3):
            frame.locator("#deck").select_option(index=deck)
        target = frame.locator("#garage").evaluate(
            """e=>{for(let y=12;y<e.clientHeight-12;y+=4)for(let x=12;x<e.clientWidth-12;x+=4){
            const bay=engine.pick(x,y);
            const interior=[[-4,0],[4,0],[0,-4],[0,4]].every(([a,b])=>engine.pick(x+a,y+b)===bay);
            if(interior&&bay!==undefined&&bay!==selected&&D.cars.some(c=>c.bay===bay&&c.arr<=time&&time<c.dep))return {x,y,bay}
            }}"""
        )
        frame.locator("#garage").click(position={"x": target["x"], "y": target["y"]})
        assert state(frame, "selected") == target["bay"]
        assert "EV " in frame.locator("#ins").inner_text()
        frame.locator("#zoom").click()
        frame.locator("#low").check()
        frame.locator("#low").uncheck()
        frame.locator("#zoom").click()
        scenario_roundtrip(frame, 45, page)
        page.set_viewport_size({"width": 1920, "height": 1080})
        frame.locator("#speed").select_option("1×")
        frame.locator("#play").click()
        scenario_roundtrip(frame, 55, page)
        frame.locator("#play").click()
        print(
            "Garage, playback and repeated bottom-to-settings navigation passed at both sizes",
            flush=True,
        )
        # Final visual evidence; reset page choices to a representative verified day.
        frame.locator("#date").select_option("2019-11-20")
        for width, height in [(1366, 768), (1920, 1080)]:
            page.set_viewport_size({"width": width, "height": height})
            for index, name, selector in [
                (0, "overview", "#kpi-peak"),
                (1, "patterns", "#series"),
                (2, "lab", "#rank"),
                (3, "simulator", "#garage"),
                (4, "methods", ".method-flow"),
            ]:
                visit(frame, index, selector)
                if index == 0:
                    frame.locator("#model").select_option("XGBoost direct")
                    if frame.locator("#reveal").is_checked():
                        frame.locator("#reveal").uncheck()
                if index == 1:
                    frame.locator("#month").select_option("2019-02")
                    frame.locator("#freq").select_option("Weekly")
                if index == 3:
                    frame.locator("#scrub").fill("10")
                    if frame.locator("#settings-details").evaluate("e=>e.open"):
                        frame.locator("#settings-details summary").click()
                page.wait_for_timeout(300)
                assert state(frame, "document.body.scrollWidth<=innerWidth+1")
                page.screenshot(path=OUT / f"{name}-{width}.png")
                if index == 3:
                    print(
                        "Replay control bounds",
                        width,
                        frame.locator("#play").evaluate(
                            "e=>[e.getBoundingClientRect().top,e.getBoundingClientRect().bottom,innerHeight]"
                        ),
                        flush=True,
                    )
                    frame.locator("#scenario-comparison").evaluate(
                        "e=>scrollToElement('#scenario-comparison')"
                    )
                    page.screenshot(path=OUT / f"simulator-results-{width}.png")
                    frame.locator(".full-evidence").evaluate(
                        "e=>scrollToElement('.full-evidence')"
                    )
                    page.screenshot(path=OUT / f"simulator-full-period-{width}.png")
        with page.expect_download() as dl:
            frame.get_by_text("metrics_energy.csv ↓").click()
        assert (
            dl.value.path().read_bytes()
            == (ROOT / "reports/metrics_energy.csv").read_bytes()
        )
        assert not errors, errors
        print("All browser acceptance checks passed", flush=True)
        browser.close()


if __name__ == "__main__":
    main()
