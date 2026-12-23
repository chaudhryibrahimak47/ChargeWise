from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
if __name__=='__main__':
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='msedge',headless=True)
        page=browser.new_page(viewport={'width':1366,'height':768})
        page.goto('http://127.0.0.1:8514')
        page.get_by_text('When will the garage be busiest?',exact=True).wait_for(timeout=45000)
        page.locator('.js-plotly-plot').first.wait_for()
        page.screenshot(path=ROOT/'reports/screenshots/before.png')
        print(page.title(),flush=True)
        browser.close()
