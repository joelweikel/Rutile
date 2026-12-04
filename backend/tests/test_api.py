from base64 import b64encode
from math import exp
from time import monotonic, sleep

import pytest
from fastapi.testclient import TestClient

import rutile3.api.app as module
from rutile3.data.catalog import BUNDLED_SOURCE_ROOT, Catalog
from rutile3.optimization.phase_fraction import refinement_interval
from test_diagrams import REGULAR_SOLUTION
from test_temperature import IDEAL_MELTING


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr("rutile3.data.local_settings.ENV_FILE", tmp_path / ".env")
    import rutile3.data.catalog as source
    monkeypatch.setattr(source, "SOURCE_ROOT", tmp_path / "sources")
    monkeypatch.setattr(source, "WORKSPACE", tmp_path)
    monkeypatch.setattr(module, "catalog", Catalog(database_path=tmp_path / "catalog.sqlite3"))
    monkeypatch.setattr(module, "session_key", None)
    monkeypatch.delenv("MP_API_KEY", raising=False)
    with TestClient(module.app) as test_client:
        yield test_client


def test_upload_inspect_and_reject_invalid_system(client):
    response = client.post("/api/databases", json={"filename": "regular.tbd", "content": REGULAR_SOLUTION})
    assert response.status_code == 200
    metadata = response.json()
    assert metadata["elements"] == ["AL", "CU"]
    assert metadata["has_gibbs_energy"]
    assert client.get(f"/api/databases/{metadata['id']}").json()["sha256"] == metadata["sha256"]
    response = client.post("/api/diagrams", json={"database_id": metadata["id"], "components": ["AL", "ZN"]})
    assert response.status_code == 422


def test_data_library_groups_indexed_sources_and_keeps_reference_bytes(client, tmp_path):
    source = tmp_path / "sources"
    source.mkdir()
    (source / "regular.tdb").write_text(REGULAR_SOLUTION, encoding="utf-8")
    matcalc = BUNDLED_SOURCE_ROOT / "al" / "mc_al_v2037.tdb"
    (source / matcalc.name).write_bytes(matcalc.read_bytes())
    mobility = source / "custom.ddb"
    mobility.write_bytes(b"$ Mobility companion")
    module.catalog.scan()
    rows = {row["name"]: row for row in client.get("/api/library").json()["sources"]}
    assert rows["regular.tdb"]["kind"] == "thermodynamic"
    assert rows["regular.tdb"]["node_type"] == "assessmentFile"
    assert rows[matcalc.name]["kind"] == "thermodynamic" and rows[matcalc.name]["preset"] == "AL"
    assert rows["custom.ddb"]["kind"] == "mobility"
    assert {row["name"] for row in client.get("/api/databases").json()["databases"]} == {"regular.tdb", matcalc.name}
    imported = client.post("/api/workflow/sources/mobility", json={"filename": mobility.name,
        "content": b64encode(mobility.read_bytes()).decode(), "encoding": "base64"}).json()
    raw = b"Cu_wt_pct,T_K\r\n5,900\r\n"
    response = client.post("/api/library/references", json={"filename": "source.csv",
                           "content": b64encode(raw).decode(), "encoding": "base64"})
    assert response.status_code == 201, response.text
    entry = response.json()
    assert entry["kind"] == "reference_table"
    assert client.get(f"/api/library/references/{entry['id']}").content == raw
    rows = {row["name"]: row for row in client.get("/api/library").json()["sources"]}
    assert rows["custom.ddb"]["id"] == imported["id"] and rows["custom.ddb"]["node_type"] == "mobilityFile"
    assert rows["source.csv"]["reference"]


def test_studio_diagram_is_saved_as_a_preferable_library_version(client, monkeypatch, tmp_path):
    monkeypatch.setattr("rutile3.jobs.manager.WORKSPACE", tmp_path)
    monkeypatch.setattr(module, "jobs", module.JobManager())
    database = client.post("/api/databases", json={"filename": "regular.tdb", "content": REGULAR_SOLUTION}).json()
    key = database["id"]
    settings = {"database_id": key, "components": ["AL", "CU"], "cpu_workers": 1,
                "composition_points": 11, "temperature_points": 11, "boundary_steps": 80,
                "temperature_min": 600, "temperature_max": 1700, "uncertainty_note": "Synthetic fixture."}
    response = client.post("/api/workflow/binary-diagram", json=settings)
    assert response.status_code == 202, response.text
    job = response.json()["id"]
    deadline = monotonic() + 45
    while (status := client.get(f"/api/jobs/{job}").json())["state"] == "running" and monotonic() < deadline:
        sleep(.1)
    assert status["state"] == "completed", status
    result = client.get(f"/api/jobs/{job}/result").json()
    saved = result.pop("saved_diagram_id")
    assert client.get(f"/api/library/diagrams/{saved}").json() == result
    option = f"diagram:{saved}"
    relationship, = client.get("/api/library/relationships").json()["relationships"]
    assert relationship["preferred_id"] == key and relationship["diagrams"][0]["id"] == option
    response = client.put("/api/library/relationships/preference", json={"components": ["CU", "AL"], "option": option})
    assert response.status_code == 200, response.text
    previous = module.catalog
    monkeypatch.setattr(module, "catalog", Catalog(previous.database_path, previous.workspace, previous.source_root))
    relationship, = client.get("/api/library/relationships").json()["relationships"]
    assert relationship["preferred_id"] == option and relationship["preferred_assessment_id"] == key
    assert result["provenance"]["sha256"] == key


def test_grade5_quench_workflow_uses_the_solved_parent_phase(client, monkeypatch, tmp_path):
    monkeypatch.setattr("rutile3.jobs.manager.WORKSPACE", tmp_path)
    monkeypatch.setattr(module, "jobs", module.JobManager())
    source = BUNDLED_SOURCE_ROOT / "ti" / "mc_ti_v203.tdb"
    assessment = client.post("/api/databases", json={"filename": source.name,
                             "content": b64encode(source.read_bytes()).decode(), "encoding": "base64"})
    assert assessment.status_code == 200, assessment.text

    def complete(path, settings):
        response = client.post(path, json=settings)
        assert response.status_code == 202, response.text
        job = response.json()["id"]
        deadline = monotonic() + 40
        while (status := client.get(f"/api/jobs/{job}").json())["state"] == "running" and monotonic() < deadline:
            sleep(.1)
        assert status["state"] == "completed", status
        return job, client.get(f"/api/jobs/{job}/result").json()

    equilibrium_id, equilibrium = complete("/api/workflow/equilibrium", {
        "family": "TI", "database_id": assessment.json()["id"], "source_only": True,
        "composition_mode": "fixed", "route": "heat_treatment",
        "additions": [{"element": element, "minimum": amount, "maximum": amount}
                      for element, amount in [("AL", 6), ("V", 4)]],
        "events": [{"kind": "anneal", "temperature_k": 1323.15, "hold_s": 3600},
                   {"kind": "quench", "temperature_k": 298.15, "medium": "water"}],
    })
    body = {"equilibrium_job": equilibrium_id, "cooling_rate_k_s": 525}
    _, result = complete("/api/workflow/titanium-quench", body)
    quench = result["quench"]
    martensite, retained_beta = quench["phases"]
    parent, = equilibrium["states"][1]["phases"]
    assert quench["solution_state"]["phases"] == [parent]
    assert parent["substitutional_disorder"]["state"] == "disordered"
    assert quench["target_equilibrium"] == equilibrium["final"]
    assert martensite["composition"] == retained_beta["composition"] == parent["composition"]
    # Numerical regression against the analytical KM endpoint, not a measured phase fraction.
    assert martensite["volume_fraction"] == pytest.approx(1 - exp(-0.005 * (575 - 25)), abs=1e-6)
    assert martensite["volume_fraction"] + retained_beta["volume_fraction"] == pytest.approx(1, abs=1e-6)
    assert quench["reference"]["origin"] == "measured"
    assert quench["mechanical"]["state"] == "unavailable"
    assert result["provenance"]["source_sha256"] == equilibrium["provenance"]["source_sha256"]
    assert client.post("/api/workflow/titanium-quench", json={**body, "cooling_rate_k_s": 410}).status_code == 422


def test_workflow_optimizer_passes_the_best_sample_to_equilibrium(client, monkeypatch, tmp_path):
    monkeypatch.setattr("rutile3.jobs.manager.WORKSPACE", tmp_path)
    monkeypatch.setattr(module, "jobs", module.JobManager())

    def complete(response):
        assert response.status_code == 202, response.text
        job = response.json()["id"]
        deadline = monotonic() + 30
        while monotonic() < deadline:
            status = client.get(f"/api/jobs/{job}").json()
            assert status["state"] != "failed", status
            if status["state"] == "completed":
                return job, status, client.get(f"/api/jobs/{job}/result").json()
            sleep(.05)
        pytest.fail("The calculation worker did not finish.")

    database = client.post("/api/databases", json={"filename": "ideal.tdb", "content": IDEAL_MELTING.decode()}).json()
    processing = {"family": "AL", "database_id": database["id"], "composition_basis": "atomic",
                  "composition_mode": "fixed", "additions": [{"element": "CU", "minimum": 48, "maximum": 48}],
                  "route": "heat_treatment", "events": [{"kind": "temperature_change", "temperature_k": 1450}]}
    settings = {"processing": processing, "element": "CU", "minimum": 40, "maximum": 60, "points": 3,
                "phase": "liquid", "goal": "target", "target_mole_percent": 25}
    assert client.post("/api/workflow/optimization", json={**settings, "minimum": 61}).status_code == 422
    job, status, search = complete(client.post("/api/workflow/optimization", json=settings))
    assert status["step_unit"] == "candidates" and status["completed_steps"] == 3
    assert search["state"] == "completed"
    assert search["provenance"]["source_sha256"] == database["sha256"]
    best = search["best"]
    assert best["composition"]["nominal_percent"] == {"AL": 50, "CU": 50}
    ratio_al, ratio_cu = (exp(-delta / (8.3145 * 1450)) for delta in (-4500, 5500))
    x_solid = (ratio_al - 1) / (ratio_al - ratio_cu)
    x_liquid = ratio_cu * x_solid
    assert best["phase_mole_fraction"] == pytest.approx((x_solid - .5) / (x_solid - x_liquid), abs=1e-4)

    downstream = {**processing, "optimization_job": job, "source_only": True}
    assert client.post("/api/workflow/equilibrium", json=downstream).status_code == 422
    _, _, equilibrium = complete(client.post("/api/workflow/equilibrium", json={**downstream, "additions": best["additions"]}))
    assert equilibrium["provenance"]["optimization_job"] == job
    assert equilibrium["composition"] == best["composition"]


def test_refinement_visits_a_second_competitive_local_optimum():
    scores = [10, 1, 10, 9, 1.1, 9, 10]
    candidates = [{"amount_percent": amount, "score": score} for amount, score in enumerate(scores)]
    for _ in range(2):
        ranked = sorted(candidates, key=lambda row: row["score"])
        low, high = refinement_interval(candidates, ranked)
        assert 0 <= low < high <= 2
        candidates.append({"amount_percent": (low + high) / 2, "score": 5})
    ranked = sorted(candidates, key=lambda row: row["score"])
    assert refinement_interval(candidates, ranked) == (3, 4)


def test_source_without_gibbs_energy(client):
    content = REGULAR_SOLUTION.replace("PARAMETER G(", "PARAMETER V0(")
    response = client.post("/api/databases", json={"filename": "volume.tdb", "content": content})
    assert response.status_code == 200
    assert not response.json()["has_gibbs_energy"]
    assert client.post("/api/diagrams", json={"database_id": response.json()["id"], "components": ["AL", "CU"]}).status_code == 422


def test_auto_temperature_defers_placeholder_range_check_to_worker(client, monkeypatch):
    metadata = client.post("/api/databases", json={"filename": "regular.tdb", "content": REGULAR_SOLUTION}).json()
    key = metadata["id"]
    response = client.put(f"/api/databases/{key}/coverage", json={
        "components": ["AL", "CU"], "assessment": "assessed", "reference": "Synthetic fixture only",
        "temperature_k": [500, 1100]})
    assert response.status_code == 200
    def start(path, settings, decision, *, snapshot):
        assert settings["temperature_mode"] == "auto"
        assert decision["temperature_range_pending"]
        assert next(c for c in decision["candidates"] if c["id"] == key)["evidence"]["temperature_k"] == [500, 1100]
        return "auto-fixture-job"
    monkeypatch.setattr(module.jobs, "start", start)
    args = {"database_id": key, "components": ["AL", "CU"], "temperature_min": 1200, "temperature_max": 300,
            "uncertainty_note": "Synthetic test only.", "temperature_mode": "auto"}
    assert client.post("/api/diagrams", json=args).status_code == 202
    args.update(temperature_mode="manual", temperature_min=300, temperature_max=1200)
    assert client.post("/api/diagrams", json=args).status_code == 422


def test_materials_query_scopes_system_and_keeps_key_private(client, monkeypatch):
    assert client.get("/api/materials?a=Al&b=Cu").status_code == 401
    fake_key = "test-only-key-never-a-real-secret"
    assert client.post("/api/materials/key", json={"key": fake_key}).json() == {"configured": True}
    class Response:
        status_code = 200
        def raise_for_status(self): pass
        def json(self): return {"data": [{"material_id": "mp-test", "formula_pretty": "Cu"}], "meta": {"total_doc": 1}}
    def get(url, headers, params, timeout):
        assert url == "https://api.materialsproject.org/materials/summary/"
        assert headers["X-API-KEY"] == fake_key
        assert params["chemsys"] == "Al,Cu,Al-Cu"
        return Response()
    monkeypatch.setattr(module.requests, "get", get)
    response = client.get("/api/materials?a=Al&b=Cu")
    assert response.status_code == 200
    assert fake_key not in response.text
    assert client.post("/api/materials/key", json={"key": ""}).json() == {"configured": False}


def test_foreign_origin_and_invalid_jobs(client):
    response = client.post("/api/materials/key", headers={"origin": "https://unrelated.example"}, json={"key": ""})
    assert response.status_code == 403
    assert client.get("/api/jobs/not-a-job").status_code == 404


def test_materials_key_status_session_and_environment_are_private(client, monkeypatch):
    assert client.get("/api/materials/status").json() == {"configured": False, "source": None}
    environment_key = "environment-test-only-never-a-real-key"
    session_value = "session-test-only-never-a-real-key"
    monkeypatch.setenv("MP_API_KEY", environment_key)
    assert client.get("/api/materials/status").json() == {"configured": True, "source": "environment"}
    client.post("/api/materials/key", json={"key": session_value}).raise_for_status()
    response = client.get("/api/materials/status")
    assert response.json() == {"configured": True, "source": "session"}
    assert environment_key not in response.text and session_value not in response.text
    response = client.post("/api/materials/key", json={"key": "bad-format"})
    assert response.status_code == 422
    assert "bad-format" not in response.text
    assert client.get("/api/materials/status").json()["source"] == "session"
    assert client.post("/api/materials/key", json={"key": ""}).json() == {"configured": True}


def test_browser_persists_materials_key_and_preserves_other_local_settings(client, tmp_path, monkeypatch):
    local = tmp_path / ".env"
    original = "# local settings\nRUTILE_UNRELATED=sample\n"
    local.write_text(original, encoding="utf-8")
    key = "settings-fixture-only-no-real-key"
    fallback = "environment-fixture-only-no-real-key"
    monkeypatch.setenv("MP_API_KEY", fallback)
    write = {"key": key, "persist": True}
    assert client.post("/api/materials/key", json=write).status_code == 403
    origin = {"Origin": "http://testserver"}
    response = client.post("/api/materials/key", headers=origin, json=write)
    assert response.json() == {"configured": True}
    assert key not in response.text
    assert local.read_text(encoding="utf-8").startswith(original)
    from rutile3.api.app import materials_key
    assert materials_key() == key
    assert client.get("/api/materials/status").json() == {"configured": True, "source": "local_file"}
    client.post("/api/materials/key", headers=origin, json={**write, "key": ""}).raise_for_status()
    assert local.read_text(encoding="utf-8") == original
    assert materials_key() == fallback
    assert client.get("/api/materials/status").json()["source"] == "environment"


@pytest.mark.parametrize("family", ["AL", "FE", "NI"])
def test_bundled_family_requests_attach_mobility_by_default(client, monkeypatch, tmp_path, family):
    from rutile3.data.catalog import BUNDLED_SOURCE_ROOT, checksum
    from rutile3.data.processing import FAMILY_SOURCES
    monkeypatch.setattr(module, "catalog", Catalog(tmp_path / "bundle.sqlite3", tmp_path / "workspace", BUNDLED_SOURCE_ROOT))
    thermodynamic_name, mobility_name = FAMILY_SOURCES[family]
    def start(path, settings, decision, *, snapshot, kind, mobility, api_key, physical):
        assert path.name == thermodynamic_name and snapshot == path.read_bytes()
        assert mobility["name"] == mobility_name
        assert decision["mobility_sha256"] == checksum(mobility["raw"])
        assert physical["name"] == "physical_data.pdb"
        assert settings["family"] == family and kind == "processing"
        assert api_key is None
        return "bundled-family-fixture-job"
    monkeypatch.setattr(module.jobs, "start", start)
    response = client.post("/api/processing", json={"family": family, "additions": [{"element": "CU", "maximum": 4}]})
    assert response.status_code == 202
    assert response.json() == {"id": "bundled-family-fixture-job"}


def test_processing_manual_source_pins_snapshot_and_rejects_unsupported_routes(client, monkeypatch):
    from test_temperature import IDEAL_MELTING
    metadata = client.post("/api/databases", json={"filename": "ideal-melting.tdb", "content": IDEAL_MELTING.decode()}).json()
    def start(path, settings, decision, *, snapshot, kind, mobility, api_key, physical):
        assert kind == "processing" and snapshot == IDEAL_MELTING
        assert mobility is None
        assert decision["selected_id"] == metadata["id"]
        assert settings["cooling_model"] == "equilibrium"
        return "processing-fixture-job"
    monkeypatch.setattr(module.jobs, "start", start)
    args = {"family": "AL", "database_id": metadata["id"], "additions": [{"element": "CU", "maximum": 4}], "melt_temperature_k": 2200}
    assert client.post("/api/processing", json=args).json() == {"id": "processing-fixture-job"}
    assert client.post("/api/processing", json={**args, "route": "quench"}).status_code == 422
    assert client.post("/api/processing", json=args, headers={"origin": "https://foreign.example"}).status_code == 403


def test_processing_missing_family_source_is_actionable(client):
    assert not any(source["available"] for source in client.get("/api/processing/sources").json()["sources"])
    response = client.post("/api/processing", json={"family": "AL", "additions": [{"element": "CU", "maximum": 4}]})
    assert response.status_code == 422
    assert "Import a thermodynamic TDB" in response.json()["detail"]



def test_review_preferences_and_start_verified_job(client, monkeypatch):
    from uuid import uuid4

    metadata = client.post("/api/databases", json={"filename": "regular.tdb", "content": REGULAR_SOLUTION}).json()
    key = metadata["id"]
    project = str(uuid4())
    request = {"components": ["CU", "AL"], "project_id": project, "database_id": key}
    decision = client.post("/api/databases/selection", json=request).json()
    assert decision["pinned_id"] == key and decision["selected_id"] is None
    assert client.post("/api/diagrams", json=request).status_code == 422

    def start(path, settings, decision, *, snapshot):
        assert path.read_bytes() == snapshot == REGULAR_SOLUTION.encode()
        assert decision["selected_id"] == settings["database_id"] == key
        assert decision["request"]["uncertainty_note"] == "Synthetic test only."
        assert decision["units"]["pressure"] == "Pa"
        return "fixture-job"

    monkeypatch.setattr(module.jobs, "start", start)
    response = client.post("/api/diagrams", json={**request, "uncertainty_note": "Synthetic test only."})
    assert response.status_code == 202
    decision = client.post("/api/databases/selection", json={**request, "database_id": None}).json()
    assert decision["method"] == "saved project selection"
    response = client.put("/api/databases/preference?saved=true", json={**request, "database_id": None})
    assert response.status_code == 200
