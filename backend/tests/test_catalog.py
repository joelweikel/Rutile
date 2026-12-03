"""Catalog and policy regressions with local synthetic assessments."""
from uuid import uuid4

import pytest

from rutile3.data.catalog import BUNDLED_SOURCE_ROOT, Catalog
from rutile3.data import relationships
from rutile3.domain.selection import Conditions, Coverage
from rutile3.services.selection import resolve
from test_diagrams import REGULAR_SOLUTION


@pytest.fixture
def catalog(tmp_path):
    source = tmp_path / "sources"
    source.mkdir()
    return Catalog(tmp_path / "metadata.sqlite", tmp_path / "workspace", source)


def test_scan_tracks_duplicates_versions_and_partial_failure(catalog):
    original = catalog.source_root / "a.tdb"
    duplicate = catalog.source_root / "b.tdb"
    broken = catalog.source_root / "bad.tdb"
    for path in (original, duplicate):
        path.write_text(REGULAR_SOLUTION)
    broken.write_text("invalid input !")
    catalog.start_scan()
    catalog.scan_thread.join(timeout=20)
    assert catalog.scan_state == {"state": "completed", "processed": 3}
    records = catalog.records()
    assert len(records) == 2
    valid = next(record for record in records if record["has_gibbs_energy"])
    assert len(valid["locations"]) == 2
    assert any(record.get("parse_error") for record in records)
    assert original.read_text() == REGULAR_SOLUTION

    changed = REGULAR_SOLUTION.replace("20000", "21000")
    original.write_text(changed)
    duplicate.unlink()
    with pytest.raises(ValueError, match="unavailable or changed"):
        catalog.verified_source(valid)
    restarted = Catalog(catalog.database_path, catalog.workspace, catalog.source_root)
    restarted.scan()
    old = restarted.inspect(valid["id"])
    assert all(not location["available"] for location in old["locations"])
    assert len(restarted.records()) == 3
    assert original.read_text() == changed


def test_matcalc_al_yields_to_another_assessment_unless_chosen(catalog):
    raw = (BUNDLED_SOURCE_ROOT / "al" / "mc_al_v2037.tdb").read_bytes()
    matcalc = catalog.upload("renamed.tdb", raw)

    def cu_ni():
        return next(row for row in relationships.index(catalog)["relationships"] if row["id"] == "CU-NI")

    assert cu_ni()["preferred_id"] == matcalc
    other = catalog.upload("cu-ni.tdb", REGULAR_SOLUTION.replace("AL", "NI").encode())
    assert cu_ni()["preferred_id"] == cu_ni()["preferred_assessment_id"] == other
    relationships.choose(catalog, ["CU", "NI"], matcalc)
    assert cu_ni()["preferred_id"] == cu_ni()["preferred_assessment_id"] == matcalc


def test_relationship_index_uses_gibbs_models_and_preserves_scoped_choices(catalog):
    first = catalog.upload("binary.tdb", REGULAR_SOLUTION.encode())
    catalog.upload("duplicate.tdb", REGULAR_SOLUTION.encode())
    higher_order = (
        "ELEMENT MG HCP_A3 24.305 0 0 !\nELEMENT NI FCC_A1 58.69 0 0 !\nELEMENT ZN HCP_A3 65.38 0 0 !\n"
        + REGULAR_SOLUTION.replace(":AL,CU:", ":AL,CU,MG,NI:").replace("G(FCC_A1,AL,CU;0)", "L(FCC_A1,AL,CU;0)")
        + "PARAMETER G(FCC_A1,MG;0) 1 0; 6000 N !\nPARAMETER G(FCC_A1,NI;0) 1 0; 6000 N !\n"
        + "PARAMETER L(FCC_A1,AL,CU,MG;0) 1 1000; 6000 N !\n"
    )
    second = catalog.upload("multicomponent.tdb", higher_order.encode())
    snapshot = relationships.index(catalog)
    rows = {row["id"]: row for row in snapshot["relationships"]}
    assert len(snapshot["assessments"]) == 2
    assert {key for key, row in rows.items() if len(row["components"]) == 2} == {
        "AL-CU", "AL-MG", "AL-NI", "CU-MG", "CU-NI", "MG-NI",
    }
    assert rows["AL-CU-MG"]["assessments"] == [{"id": second, "coverage": "parameters"}]
    assert rows["AL-CU-MG-NI"]["assessments"] == [{"id": second, "coverage": "extrapolated"}]
    assert rows["AL-CU"]["preferred_id"] == first
    assert rows["AL-MG"]["preferred_id"] == second
    with pytest.raises(ValueError, match="available assessment"):
        relationships.choose(catalog, ["AL", "MG"], first)
    relationships.choose(catalog, ["CU", "AL"], second)
    catalog.upload("newer.tdb", REGULAR_SOLUTION.replace("20000", "21000").encode())
    restarted = Catalog(catalog.database_path, catalog.workspace, catalog.source_root)
    restarted.scan()
    rows = {row["id"]: row for row in relationships.index(restarted)["relationships"]}
    assert rows["AL-CU"]["preferred_assessment_id"] == second
    assert len(rows["AL-CU"]["assessments"]) == 3
    assert rows["AL-MG"]["preferred_id"] == second


def document(catalog, key, **overrides):
    metadata = dict(components=["AL", "CU"], assessment="assessed", reference="Synthetic test fixture",
                    temperature_k=(1, 2000), pressure_pa=(100000, 110000),
                    composition_mole_fraction={"AL": (0, 1), "CU": (0, 1)}, reference_compatible=True)
    metadata.update(overrides)
    evidence = Coverage(**metadata)
    catalog.set_evidence(key, evidence.components, evidence.capability, evidence.model_dump(mode="json"))


def test_automatic_selection_requires_documented_exact_system_and_limits(catalog):
    key = catalog.upload("assessed.tdb", REGULAR_SOLUTION.encode())
    request = Conditions(components=["cu", "al"])
    decision = resolve(catalog, request)
    assert decision["selected_id"] is None
    assert decision["candidates"][0]["eligible"]
    assert any("exact system" in warning for warning in decision["candidates"][0]["warnings"])
    document(catalog, key)
    assert resolve(catalog, request)["selected_id"] == key
    out_of_bounds = resolve(catalog, request.model_copy(update={"pressure": 120000, "database_id": key,
                                                               "uncertainty_note": "Test acknowledgment."}))
    assert out_of_bounds["selected_id"] is None
    assert "outside the documented limits" in " ".join(out_of_bounds["candidates"][0]["reasons"])
    higher_order = Conditions(components=["AL", "CU", "MG"])
    assert resolve(catalog, higher_order)["selected_id"] is None


def test_saved_project_selection_precedes_override_and_survives_import(catalog):
    project = uuid4()
    components = ["AL", "CU"]
    old = catalog.upload("old.tdb", REGULAR_SOLUTION.encode())
    catalog.save_project_selection(project, components, "thermodynamic", old)
    new = catalog.upload("new.tdb", REGULAR_SOLUTION.replace("20000", "21000").encode())
    catalog.set_preference("library", components, "thermodynamic", new)
    request = Conditions(components=["CU", "AL"], project_id=project, database_id=new,
                         uncertainty_note="Synthetic fixture for policy testing.")
    restarted = Catalog(catalog.database_path, catalog.workspace, catalog.source_root)
    decision = resolve(restarted, request)
    assert decision["method"] == "saved project selection"
    assert decision["selected_id"] == old
    assert resolve(restarted, request.model_copy(update={"uncertainty_note": ""}))["selected_id"] is None
    restarted.set_preference(f"saved:{project}", components, "thermodynamic", None)
    assert resolve(restarted, request)["selected_id"] == new


def test_ambiguity_and_documented_year_tiebreak(catalog):
    one = catalog.upload("one.tdb", REGULAR_SOLUTION.encode())
    two = catalog.upload("two.tdb", REGULAR_SOLUTION.replace("20000", "21000").encode())
    request = Conditions(components=["AL", "CU"])
    document(catalog, one, assessment_year=2000)
    document(catalog, two)
    assert resolve(catalog, request)["selected_id"] is None
    document(catalog, two, assessment_year=2001)
    assert resolve(catalog, request)["selected_id"] == two
