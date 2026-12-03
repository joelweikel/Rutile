"""Exercise the three thermodynamic screens in Edge against an empty test catalog."""
import json
import os
from pathlib import Path
import re

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
BASE = os.environ.get("RUTILE_TEST_URL", "http://127.0.0.1:8000")
FIXTURE = ROOT / "backend/tests/fixtures/synthetic-regular-solution.tdb"
REDUCED_MOTION = "localStorage.setItem('rutile.appearance', JSON.stringify({reduce: true}))"


def finish_import(page):
    with page.expect_response(re.compile(r"/api/databases$")) as response:
        page.locator("#data-import-confirm").click()
    assert response.value.ok, response.value.text()
    expect(page.locator("#data-import-dialog")).to_be_hidden()
    return response.value.json()


def screen(page, name, back=True):
    if back:
        page.locator("#shell-back").click()
    page.locator(f"#menu-{name}").click()


def drag_pin(page, selector):
    pin = page.locator(selector)
    pin.scroll_into_view_if_needed()
    box = pin.bounding_box()
    end = page.locator(".studio-viewport").evaluate("""viewport => {
        const r = viewport.getBoundingClientRect();
        for (const relativeX of [.92, .75, .5, .25, .08]) {
            for (const relativeY of [.8, .6, .4, .2]) {
                const x = r.left + relativeX * r.width, y = r.top + relativeY * r.height;
                if (document.elementFromPoint(x, y) === viewport) return {x, y};
            }
        }
        throw new Error('No empty canvas position');
    }""")
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(end["x"], end["y"], steps=6)
    page.mouse.up()
    expect(page.locator(".studio-library")).to_be_visible()


def test_workflow(page):
    regular = FIXTURE.read_text(encoding="utf-8")
    quaternary = (
        "ELEMENT MG HCP_A3 24.305 0 0 !\nELEMENT NI FCC_A1 58.69 0 0 !\nELEMENT ZN HCP_A3 65.38 0 0 !\n"
        + regular.replace(":AL,CU:", ":AL,CU,MG,NI:")
        + "PARAMETER G(FCC_A1,MG;0) 1 0; 6000 N !\nPARAMETER G(FCC_A1,NI;0) 1 0; 6000 N !\n"
        + "PARAMETER L(FCC_A1,AL,CU,MG;0) 1 1000; 6000 N !\n"
    )
    page.goto(BASE)
    page.locator("#start-button").click()
    expect(page.locator("#menu-mechanical")).to_be_hidden()
    screen(page, "data", back=False)
    assert not page.locator("#data-assessments").evaluate("element => element.open")
    assert not page.locator("#data-binary").evaluate("element => element.open")
    with page.expect_file_chooser() as chooser:
        page.locator("#data-import").click()
    chooser.value.set_files(FIXTURE)
    primary = finish_import(page)["id"]
    periodic = page.locator("#data-periodic")
    expect(periodic.locator('[data-element="CU"]')).to_have_css("background-color", "rgb(174, 222, 255)")
    expect(periodic.locator('[data-element="ZN"]')).to_have_css("background-color", "rgb(0, 0, 0)")

    screen(page, "diagrams")
    page.locator("#diagram-element-picker").click()
    picker = page.locator("#diagram-elements")
    expect(picker.locator('[data-element="ZN"]')).to_have_css("background-color", "rgb(0, 0, 0)")
    picker.locator('[data-element="AL"]').press("Enter")
    expect(page.locator("#diagram-search")).to_have_value("Al")
    expect(picker.locator('[data-element="CU"]')).to_have_css("background-color", "rgb(174, 222, 255)")
    picker.locator('[data-element="CU"]').click()
    expect(picker).to_be_hidden()
    expect(page.locator("#diagram-search")).to_have_value("Al–Cu")
    expect(page.locator("#diagram-system")).to_have_value("AL-CU")
    expect(page.locator("#diagram-assessment")).to_have_value(primary)
    transfer = page.evaluate_handle("""content => {
        const value = new DataTransfer();
        value.items.add(new File([content], 'multicomponent.tdb', {type: 'text/plain'}));
        return value;
    }""", quaternary)
    page.locator("#screen-diagrams").dispatch_event("drop", {"dataTransfer": transfer})
    alternate = finish_import(page)["id"]
    expect(page.locator("#diagram-system")).to_have_value("AL-CU")
    assert set(page.locator("#diagram-system option").evaluate_all("options => options.map(option => option.value)")) == {
        "", "AL-CU", "AL-MG", "AL-NI", "CU-MG", "CU-NI", "MG-NI",
    }
    expect(page.locator("#diagram-assessment")).to_have_value(primary)
    page.locator("#diagram-assessment").select_option(alternate)

    screen(page, "data")
    cu = periodic.locator('[data-element="CU"]')
    cu.press("Enter")
    expect(cu).to_have_attribute("aria-pressed", "true")
    expect(cu).to_have_css("background-color", "rgb(22, 57, 145)")
    periodic.locator('[data-element="AL"]').click()
    expect(periodic.locator('[data-element="NI"]')).to_have_attribute("data-count", "1")
    periodic.locator('[data-element="NI"]').click()
    expect(page.locator("#data-higher-count")).to_have_text("1")
    expect(page.locator('[data-relationship="AL-CU-MG-NI"]')).to_be_visible()
    page.get_by_role("button", name="Remove Ni").click()
    binary = page.locator('[data-relationship="AL-CU"]')
    binary.locator("summary").click()
    expect(binary.locator(f'[data-prefer="{primary}"]')).to_have_attribute("aria-pressed", "true")
    binary.locator(f'[data-prefer="{alternate}"]').click()
    expect(binary.locator(f'[data-prefer="{alternate}"]')).to_have_attribute("aria-pressed", "true")
    binary.get_by_role("button", name="Open in Phase Diagrams").click()
    expect(page.locator("#diagram-assessment")).to_have_value(alternate)

    screen(page, "optimize")
    graph = {
        "version": 3,
        "name": "Thermodynamic library check",
        "nodes": [
            {"id": "binary-seed", "type": "composition", "x": 0, "y": 0, "settings": {"base": "AL", "element": "CU", "amount": 10}},
            {"id": "multi-seed", "type": "composition", "x": 0, "y": 330, "settings": {
                "base": "AL", "element": "CU", "amount": 10, "additionalElements": "MG 5, NI 2"}},
            {"id": "equilibrium", "type": "equilibrium", "x": 380, "y": 0},
            {"id": "optimizer", "type": "optimizer", "x": 380, "y": 330},
            {"id": "binary-map", "type": "binaryDiagram", "x": 720, "y": 0},
        ],
        "edges": [["binary-seed", "composition", "equilibrium", "composition"],
                  ["multi-seed", "composition", "optimizer", "composition"],
                  ["binary-seed", "composition", "binary-map", "composition"]],
    }
    page.locator("[data-open-graph]").set_input_files({
        "name": "relationships.rutile", "mimeType": "application/json",
        "buffer": json.dumps({"format": "rutile", "schema_version": 1, "kind": "workflow", "payload": graph}).encode(),
    })
    expect(page.locator("#studio-project-name")).to_have_text(graph["name"])
    menu = page.locator(".studio-library")
    page.locator('[data-action="add"]').click()
    expect(menu.locator("details[open]")).to_have_count(0)
    menu.locator('[data-menu-group="model"] summary').click()
    expect(menu.locator('[data-menu-group="model"]')).to_have_attribute("open", "")
    page.keyboard.press("Escape")
    for node, label in (("equilibrium", "Assessments for Al–Cu"), ("optimizer", "Assessments for Al–Cu–Mg–Ni"),
                        ("binary-map", "Assessments for Al–Cu")):
        drag_pin(page, f'[data-node="{node}"] [data-pin="assessment"]')
        relevant = menu.locator('details[data-menu-group="relevant"]')
        expect(relevant.locator("summary")).to_have_text(label)
        expect(relevant).to_have_attribute("open", "")
        expect(relevant.locator("[data-assessment-option]").first).to_have_attribute("data-assessment-option", alternate)
        if node == "optimizer":
            expect(menu.locator('[data-menu-group="other"] [data-assessment-option]')).to_have_attribute("data-assessment-option", primary)
        if node == "binary-map":
            relevant.locator(f'[data-assessment-option="{alternate}"]').click()
        else:
            page.keyboard.press("Escape")
    drag_pin(page, '[data-node] [data-pin="file"][data-direction="output"]')
    expect(menu.locator('[data-menu-group="model"]')).to_have_attribute("open", "")
    page.keyboard.press("Escape")

    page.locator('[data-node="binary-map"] [data-play]').click()
    expect(page.locator('[data-node="binary-map"] .studio-node-note')).to_have_text("Saved to Data", timeout=120_000)
    page.locator("[data-view-binary]").click()
    expect(page.locator("#workspace")).to_have_attribute("data-stage", "complete")
    saved = page.locator("#diagram-assessment").input_value()
    assert saved.startswith("diagram:")
    plot = page.locator("#plot")
    plot.scroll_into_view_if_needed()
    edge = plot.evaluate("""svg => {
        const point = svg.createSVGPoint();
        point.x = 745;
        point.y = 27;
        const screen = point.matrixTransform(svg.getScreenCTM());
        return {x: screen.x, y: screen.y};
    }""")
    page.mouse.move(edge["x"], edge["y"])
    for label in ("#coordinate-x", "#coordinate-y"):
        expect(page.locator(label)).to_have_text(re.compile(r"^[\d.,]+$"))
        expect(page.locator(label)).to_have_css("font-size", "13px")
    assert page.locator("#coordinate-x").evaluate("""shape => {
        const badge = shape.getBoundingClientRect(), plot = shape.ownerSVGElement.getBoundingClientRect();
        return badge.left >= plot.left && badge.right <= plot.right;
    }""")
    previous = page.locator("#coordinate-y").get_attribute("transform")
    plot.press("Enter")
    plot.press("ArrowDown")
    assert page.locator("#coordinate-y").get_attribute("transform") != previous
    expect(page.locator("#unpin")).to_be_visible()

    screen(page, "data")
    expect(binary.locator("summary")).to_contain_text("3 versions")
    binary.locator(f'[data-prefer="{saved}"]').click()
    expect(binary.locator(f'[data-prefer="{saved}"]')).to_have_attribute("aria-pressed", "true")
    screen(page, "optimize")
    page.locator('[data-node][data-type="assessment"] [data-title]').click()
    with page.expect_response(re.compile(r"/api/databases$")) as imported:
        page.locator(".studio-inspector [data-source-file]").set_input_files({
            "name": "studio-upload.tdb", "mimeType": "text/plain", "buffer": regular.replace("20000", "21000").encode(),
        })
    assert imported.value.ok, imported.value.text()
    expect(page.locator(".studio-status output")).to_contain_text("Imported studio-upload.tdb")
    screen(page, "data")
    expect(binary.locator("summary")).to_contain_text("4 versions")
    expect(binary.locator(f'[data-prefer="{saved}"]')).to_have_attribute("aria-pressed", "true")
    page.reload()
    page.locator("#start-button").click()
    screen(page, "diagrams", back=False)
    page.locator("#diagram-system").select_option("AL-CU")
    expect(page.locator("#diagram-assessment")).to_have_value(saved)
    expect(page.locator("#workspace")).to_have_attribute("data-stage", "complete")


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1500, "height": 1030})
        page.add_init_script(REDUCED_MOTION)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        test_workflow(page)
        assert not errors, errors
        mobile = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        mobile.add_init_script(REDUCED_MOTION)
        mobile.goto(BASE)
        mobile.locator("#start-button").click()
        screen(mobile, "data", back=False)
        mobile.locator('[data-element="CU"]').tap()
        expect(mobile.locator('[data-element="CU"]')).to_have_attribute("aria-pressed", "true")
        assert mobile.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        browser.close()
    print("Thermodynamic library browser workflow passed")


if __name__ == "__main__":
    main()
