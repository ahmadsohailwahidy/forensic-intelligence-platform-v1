from hashlib import sha256
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from forensight.auth import DEMO_ACCOUNTS
from forensight.bootstrap import seed
from forensight.config import ASSETS, Config
from forensight.fixtures import compare
from forensight.main import create_app
from forensight.models import Base


@pytest.fixture
def lab(tmp_path):
    config = Config("sqlite:///" + str(tmp_path / "lab.sqlite"), tmp_path, demo=True)
    app = create_app(config)
    Base.metadata.create_all(app.state.sessions.kw["bind"])
    seed(config)
    with TestClient(app) as client:
        yield client, tmp_path


def sign_in(client, username):
    result = client.post("/api/auth/login", json={"username": username, "password": DEMO_ACCOUNTS[username][2]})
    assert result.status_code == 200, result.text
    return result


def test_authentication_role_boundaries_and_session_revoke(lab):
    client, _ = lab
    assert client.get("/api/runs").status_code == 401
    assert client.post("/api/auth/login", json={"username": "operator", "password": "wrong"}).status_code == 401
    response = sign_in(client, "operator")
    assert "httponly" in response.headers["set-cookie"].lower()
    assert "samesite=strict" in response.headers["set-cookie"].lower()
    assert client.get("/api/admin/audit").status_code == 403
    assert client.get("/api/reports/live").status_code == 403
    assert client.post("/api/scenarios/near/run", headers={"Origin": "https://untrusted.invalid"}).status_code == 403
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401

    admin = sign_in(client, "admin").json()
    assert client.post("/api/scenarios/near/run").status_code == 403
    assert client.patch(f"/api/admin/users/{admin['id']}", json={"role": "operator", "active": True}).status_code == 409
    created = client.post("/api/admin/users", json={
        "username": "qa_user", "name": "QA User", "role": "operator", "password": "ForenSight-Test-User!",
    })
    assert created.status_code == 201, created.text
    userid = created.json()["id"]
    with TestClient(client.app) as operator:
        assert operator.post("/api/auth/login", json={"username": "qa_user", "password": "ForenSight-Test-User!"}).status_code == 200
        assert client.patch(f"/api/admin/users/{userid}", json={"role": "analyst", "active": True}).status_code == 200
        assert operator.get("/api/auth/me").status_code == 401
        credentials = {"username": "qa_user", "password": "ForenSight-Test-User!"}
        assert operator.post("/api/auth/login", json=credentials).json()["role"] == "analyst"
        assert client.patch(f"/api/admin/users/{userid}", json={"role": "analyst", "active": False}).status_code == 200
        assert operator.get("/api/auth/me").status_code == 401
        assert operator.post("/api/auth/login", json=credentials).status_code == 401

    events = client.get("/api/admin/audit").json()["items"]
    assert {event["action"] for event in events} >= {"auth.denied", "auth.login", "auth.logout", "account.created", "account.updated"}


def test_offline_real_image_video_and_rejected_inputs(lab):
    client, directory = lab
    sign_in(client, "operator")
    for sample_id, expected_samples, expected_face_frames in [("portrait", 1, 1), ("clip", 24, 16), ("pattern", 1, 0)]:
        response = client.post(f"/api/offline/samples/{sample_id}")
        assert response.status_code == 201, response.text
        run = response.json()
        assert run["kind"] == "measurement"
        assert run["mode"] == "offline"
        assert run["result"]["samples"] == expected_samples
        assert run["result"]["detection_frames"] == expected_face_frames
        assert run["result"]["processing_ms"] > 0
    file = ASSETS / "samples" / "calibration-grid.png"
    uploaded = client.post("/api/offline", files={"file": (file.name, file.read_bytes(), "image/png")}, data={"synthetic": "true"})
    assert uploaded.status_code == 201, uploaded.text
    assert uploaded.json()["result"]["sha256"] == sha256(file.read_bytes()).hexdigest()
    assert list((directory / "temporary").iterdir()) == []
    fake = client.post("/api/offline", files={"file": ("fake.png", b"not a PNG", "image/png")}, data={"synthetic": "true"})
    assert fake.status_code == 415
    error = fake.json()["detail"]
    assert "extension" in error["message"]
    assert client.get("/api/runs/" + error["run_id"]).json()["status"] == "failed"
    denied = client.post("/api/offline", files={"file": (file.name, file.read_bytes(), "image/png")}, data={"synthetic": "false"})
    assert denied.status_code == 422


def test_live_minimized_payload_and_idempotency(lab):
    client, _ = lab
    sign_in(client, "operator")
    payload = {
        "id": str(uuid4()), "source": "webcam", "reason": "operator_stop", "duration_s": 5,
        "width": 640, "height": 480, "samples": 43, "detection_frames": 27, "max_faces": 2,
        "brightness": 119.5, "sharpness": 11, "inference_ms": 10.9, "sampling_fps": 9, "jitter_ms": 15,
    }
    original = client.post("/api/live", json=payload)
    assert original.status_code == 201, original.text
    assert client.post("/api/live", json=payload).json() == original.json()
    assert client.post("/api/live", json={**payload, "samples": 44}).status_code == 409
    assert client.post("/api/live", json={**payload, "samples": 10}).status_code == 422
    assert client.post("/api/live", json={**payload, "frames": ["image/png"]}).status_code == 422
    disconnected = client.post("/api/live", json={**payload, "id": str(uuid4()), "reason": "device_disconnected"})
    assert disconnected.json()["status"] == "interrupted"
    history = client.get("/api/runs", params={"mode": "live"}).json()["items"]
    assert len(history) == 2
    assert {run["status"] for run in history} == {"completed", "interrupted"}


def test_scenario_review_and_independent_reporting(lab):
    client, _ = lab
    sign_in(client, "operator")
    for slug, expected in [("near", "Possible Match"), ("far", "No Match"), ("boundary", "Inconclusive"), ("invalid", "Processing Error")]:
        response = client.post(f"/api/scenarios/{slug}/run")
        assert response.status_code == 201, response.text
        run = response.json()
        assert run["result"]["outcome"] == expected
        assert run["result"]["expected"] == expected
        assert run["result"]["agreed"] and run["kind"] == "simulation"
    assert client.post(f"/api/runs/{run['id']}/reviews", json={"note": "No access"}).status_code == 403
    sign_in(client, "analyst")
    review = client.post(f"/api/runs/{run['id']}/reviews", json={"note": "Missing vector produced the expected processing error."})
    assert review.status_code == 201, review.text
    assert client.get(f"/api/runs/{run['id']}").json()["reviews"][0]["id"] == review.json()["id"]
    report = client.get("/api/reports/synthetic").json()
    assert report["total"] == 4 and report["reviews"] == 1 and report["metrics"] == {}
    assert report["outcomes"]["Processing Error"] == 1
    assert client.get("/api/reports/live").json()["total"] == 0
    assert client.get("/api/reports/offline").json()["total"] == 0
    csv = client.get("/api/reports/synthetic/csv")
    assert csv.status_code == 200 and "expected,outcome,agreed,distance" in csv.text
    assert "synthetic,simulation" in csv.text


def test_evidence_digest_tampering_and_missing_file(lab):
    client, directory = lab
    sign_in(client, "operator")
    data = {"title": "Sample evidence", "provenance": "Procedural calibration image.", "synthetic": "true"}
    grid = (ASSETS / "samples" / "calibration-grid.png").read_bytes()
    registered = client.post("/api/evidence", files={"file": ("grid.png", grid, "image/png")}, data=data)
    assert registered.status_code == 201, registered.text
    item = registered.json()
    assert item["sha256"] == sha256(grid).hexdigest()
    verify = f"/api/evidence/{item['id']}/verify"
    download = f"/api/evidence/{item['id']}/download"
    assert client.post(verify).json()["evidence"]["integrity"] == "verified"
    assert client.get(download).content == grid
    assert client.post(f"/api/offline/evidence/{item['id']}").json()["result"]["sha256"] == item["sha256"]
    stored = Path(directory) / "evidence" / item["id"]
    stored.write_bytes(grid[:-1] + bytes([grid[-1] ^ 1]))
    result = client.post(verify).json()
    assert result["evidence"]["integrity"] == "mismatch"
    assert result["observed_sha256"] != item["sha256"]
    assert client.get(download).status_code == 409
    assert client.post(f"/api/offline/evidence/{item['id']}").status_code == 409
    stored.unlink()
    assert client.post(verify).json()["evidence"]["integrity"] == "missing"


@pytest.mark.parametrize(("left", "right", "outcome"), [
    ((0, 0, 0, 0), (0.20, 0, 0, 0), "Possible Match"),
    ((0, 0, 0, 0), (0.55, 0, 0, 0), "No Match"),
    ((0, 0, 0, 0), (0.30, 0, 0, 0), "Inconclusive"),
    ((0, 0, 0, 0), (float("nan"), 0, 0, 0), "Processing Error"),
])
def test_matching_boundaries(left, right, outcome):
    assert compare(left, right)[0] == outcome
