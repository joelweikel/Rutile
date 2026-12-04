"""Run Alloy Studio examples and project/image flows in a browser."""

import json
import os
import re

from playwright.sync_api import expect, sync_playwright


BASE_URL = os.environ.get("RUTILE_TEST_URL", "http://127.0.0.1:8000")
WORKSPACE = """() => {
    const key = 'rutile.alloy-studio.v1';
    const {project} = JSON.parse(localStorage.getItem(key));
    return JSON.parse(localStorage.getItem(key + '.project.' + project));
}"""


def enter_studio(page):
    page.goto(BASE_URL, wait_until="domcontentloaded")
    page.locator("#start-button").click()
    page.locator("#menu-optimize").click()


def choose_project(page, project):
    picker = page.get_by_role("dialog", name="Projects")
    if not picker.is_visible():
        page.get_by_role("button", name="Project", exact=True).click()
    picker.locator(f'[data-project-id="{project}"]').click()
    expect(picker).to_be_hidden()


def run_graph(page):
    run = page.get_by_role("button", name="Run graph")
    run.click()
    expect(run).to_be_enabled(timeout=480_000)
    assert not page.locator('.studio-node-note[data-status="failed"], .studio-node-note[data-status="blocked"]').count()
    return page.evaluate(WORKSPACE)


def open_workflow(page, graph):
    page.get_by_role("button", name="Project", exact=True).click()
    page.locator("[data-open-graph]").set_input_files({
        "name": "verification.rutile", "mimeType": "application/json",
        "buffer": json.dumps({"format": "rutile", "schema_version": 1, "kind": "workflow", "payload": graph}).encode(),
    })
    expect(page.get_by_role("dialog", name="Projects")).to_be_hidden()


def check_example_scroll(page):
    assert page.locator("[data-example-projects]").evaluate("""row => {
        const viewport = row.parentElement;
        if (viewport.scrollWidth <= viewport.clientWidth) return true;
        viewport.scrollLeft = viewport.scrollWidth;
        const endGap = viewport.getBoundingClientRect().left + viewport.clientWidth -
            row.lastElementChild.getBoundingClientRect().right;
        viewport.scrollLeft = 0;
        return endGap >= -1 && endGap <= 8;
    }""")


def check_projects(page):
    picker = page.get_by_role("dialog", name="Projects")
    expect(picker).to_be_visible(timeout=10_000)
    initial_ni = picker.locator('[data-project-id="ni-al"] img').get_attribute("src")
    expect(picker.get_by_role("button", name="New", exact=True)).to_be_visible()
    check_example_scroll(page)
    page.keyboard.press("Escape")
    expect(picker).to_be_hidden()
    expect(page.get_by_role("button", name="Project", exact=True)).to_be_focused()

    choose_project(page, "magnesium")
    magnesium = run_graph(page)
    jobs = dict(magnesium["runs"])
    assert "equilibrium" in jobs
    response = page.request.get(f"{BASE_URL}/api/jobs/{jobs['density']['job']}/result")
    assert response.ok
    density = response.json()
    assert density["properties"]["density"]["source"] == "MatCalc DP"
    assert 1.72 < density["properties"]["density"]["value_g_cm3"] < 1.74
    assert density["properties"]["phases"][0]["phase"] == "HCP_A3"
    assert density["provenance"]["physical_source_sha256"]
    page.locator('[data-node="composition"] [data-title]').click()
    inspector = page.locator(".studio-inspector")
    inspector.get_by_role("button", name="Add element").click()
    selector = inspector.get_by_role("combobox", name="Addition 2 element")
    assert not selector.locator('option[value="AL"]').count()
    selector.select_option("ZN")
    amount = inspector.get_by_role("spinbutton", name="Addition 2 (wt%)")
    amount.fill("1")
    amount.press("Tab")
    expect(inspector.locator("[data-balance]")).to_contain_text("MG 96 wt%")
    inspector.get_by_role("button", name="Remove addition 2").click()
    expect(inspector.locator("[data-balance]")).to_contain_text("MG 97 wt%")

    choose_project(page, "ti64")
    titanium = run_graph(page)
    assert titanium["graph"]["nodes"][0]["settings"]["additions"] == [
        {"element": "AL", "amount": 6}, {"element": "V", "amount": 4}]
    expect(page.locator('[data-node="transformation"] .studio-node-note')).to_contain_text("martensite")
    page.locator('[data-node="phase-viewer"] [data-title]').click()
    expect(inspector.get_by_text("Modeled quench")).to_be_visible()
    expect(inspector.get_by_role("columnheader", name="vol.%")).to_be_visible()
    expect(inspector.get_by_role("cell", name="Retained beta", exact=True)).to_be_visible()

    page.locator('[data-node="composition"] [data-title]').click()
    for i, amount in enumerate(("3", "2.5"), 1):
        addition = inspector.get_by_role("spinbutton", name=f"Addition {i} (wt%)")
        addition.fill(amount)
        addition.press("Tab")
    grade9 = run_graph(page)
    jobs = dict(grade9["runs"])
    equilibrium = page.request.get(f"{BASE_URL}/api/jobs/{jobs['equilibrium']['job']}/result").json()
    assert equilibrium["composition"]["nominal_percent"] == {"TI": 94.5, "AL": 3, "V": 2.5}
    result = page.request.get(f"{BASE_URL}/api/jobs/{jobs['transformation']['job']}/result").json()
    assert result["quench"]["state"] == "unavailable"
    assert result["phase_set"] == equilibrium["phase_set"]
    page.locator('[data-node="phase-viewer"] [data-title]').click()
    expect(inspector.get_by_text("Equilibrium at quench target")).to_be_visible()
    expect(inspector.get_by_role("columnheader", name="mol%", exact=True)).to_be_visible()

    choose_project(page, "ni-al")
    nickel = run_graph(page)
    assert nickel["graph"]["icon"]["src"] != initial_ni
    page.get_by_role("button", name="Project", exact=True).click()
    expect(picker.locator('[data-project-id="ni-al"] img')).to_have_attribute("src", nickel["graph"]["icon"]["src"])
    choose_project(page, "al-cu")
    run_graph(page)
    expect(page.locator('[data-node="elasticity"] .studio-node-note')).to_contain_text("GPa")
    expect(page.locator('[data-node="optical"] .studio-node-note')).to_contain_text("2 of 2")
    choose_project(page, "optimization")
    optimization = run_graph(page)
    jobs = dict(optimization["runs"])
    result = page.request.get(f"{BASE_URL}/api/jobs/{jobs['optimizer']['job']}/result").json()
    assert result["provenance"]["database"] == "AlCu-21Kro.tdb"
    assert result["best"]["disordered_fcc_mole_fraction"] >= .5
    result = page.request.get(f"{BASE_URL}/api/jobs/{jobs['optimized-equilibrium']['job']}/result").json()
    assert result["provenance"]["database"] == "AlCu-21Kro.tdb"
    assert {row["phase"] for row in result["phase_set"]["phases"]} == {"BCC_A2", "FCC_A1"}
    expect(page.locator('[data-node="optimizer"] [data-pin="candidate"]')).to_have_text(re.compile("Optimized Composition"))

    choose_project(page, "new")
    expect(page.locator(".studio-node")).to_have_count(0)
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("button", name="Project", exact=True).click()
    expect(picker).to_be_visible()
    picker.get_by_role("textbox", name="Project name").fill("Project picker check")
    picker.get_by_role("textbox", name="Project name").press("Tab")
    expect(picker.get_by_role("button", name="Project picker check")).to_be_visible()
    assert page.locator("[data-example-projects]").evaluate(
        "row => row.parentElement.scrollWidth > row.parentElement.clientWidth")
    check_example_scroll(page)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.keyboard.press("Escape")
    expect(picker).to_be_hidden()
    page.set_viewport_size({"width": 1500, "height": 1040})

    text_graph = page.evaluate("""async () => {
        const {nodeOf} = await import('/src/js/alloy-graph.js');
        const text = nodeOf('textImage', 0, 0, 'text');
        Object.assign(text.settings, {text: 'Alloy\\nStudio', color: '#ffffff', background: '#163c54', size: 55});
        return {version: 4, name: 'Text icon check', nodes: [text, nodeOf('projectIcon', 330, 0, 'icon')],
            edges: [['text', 'image', 'icon', 'image']]};
    }""")
    open_workflow(page, text_graph)
    generated = run_graph(page)["graph"]["icon"]
    assert generated["kind"] == "image" and generated["width"] == 500
    enter_studio(page)
    expect(picker).to_be_hidden()
    page.get_by_role("button", name="Project", exact=True).click()
    expect(picker.get_by_role("button", name="Text icon check").locator("img")).to_have_attribute("src", generated["src"])
    expect(picker.locator('[data-project-id="ni-al"] img')).to_have_attribute("src", nickel["graph"]["icon"]["src"])
    page.keyboard.press("Escape")
    expect(picker).to_be_hidden()

    diagram_graph = page.evaluate("""async () => {
        const {nodeOf} = await import('/src/js/alloy-graph.js');
        const file = nodeOf('assessmentFile', 0, 150, 'assessment');
        file.settings.preset = 'AL';
        return {version: 4, name: 'Binary diagram image check',
            nodes: [nodeOf('composition', 0, 0, 'composition'), file, nodeOf('binaryDiagram', 330, 20, 'diagram'),
                nodeOf('projectIcon', 660, 20, 'icon')],
            edges: [['composition', 'composition', 'diagram', 'composition'],
                ['assessment', 'file', 'diagram', 'assessment'], ['diagram', 'image', 'icon', 'image']]};
    }""")
    open_workflow(page, diagram_graph)
    expect(page.locator('[data-node="diagram"] .studio-node-note')).not_to_have_attribute("data-status", "blocked", timeout=30_000)
    diagram = run_graph(page)["graph"]["icon"]
    assert diagram["kind"] == "image" and diagram["width"] == 640


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1500, "height": 1040})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        enter_studio(page)
        check_projects(page)
        assert not errors, errors
        browser.close()
    print("Alloy Studio projects, compositions, and images passed.")
