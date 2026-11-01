"""Chart layouts: drawings round-trip, validation, conflict detection and per-user isolation."""

from fastapi.testclient import TestClient

from app.main import app
from app.services import auth

STYLE = {"color": "#4c8dff", "width": 2, "dash": "solid", "fill": 0.15, "font_size": 13}


def drawing(id_="d1", type_="trend", points=None, **extra):
    pts = points if points is not None else [{"t": 1_700_000_000, "p": 100.5}, {"t": 1_710_000_000, "p": 120.25}]
    return {"id": id_, "type": type_, "points": pts, "style": STYLE, **extra}


def user_client(client: TestClient, email: str) -> TestClient:
    login = client.post("/api/auth/dev-login", json={"email": email, "name": email.split("@")[0]})
    token = login.json()["session_token"]
    return TestClient(app, cookies={auth.SESSION_COOKIE_NAME: token})


def test_empty_layout_for_new_chart(client):
    r = client.get("/api/workspace/charts/spx")
    assert r.status_code == 200
    body = r.json()
    assert body["instrument_id"] == "SPX"
    assert body["drawings"] == [] and body["revision"] == 0
    assert client.get("/api/workspace/charts/NOPE").status_code == 404


def test_save_and_reload_drawings(client):
    c = user_client(client, "drawer@example.com")
    note = drawing("n1", "text", [{"t": 1_705_000_000, "p": 110}], text="Watch this support level")
    flag = drawing("e1", "emoji", [{"t": 1_706_000_000, "p": 111}], emoji="🚩", locked=True)
    r = c.put("/api/workspace/charts/SPX", json={
        "drawings": [drawing(), note, flag], "settings": {"drawings_hidden": False}, "base_revision": 0})
    assert r.status_code == 200, r.text
    assert r.json()["revision"] == 1

    again = c.get("/api/workspace/charts/SPX").json()
    assert [d["id"] for d in again["drawings"]] == ["d1", "n1", "e1"]
    assert again["drawings"][1]["text"] == "Watch this support level"
    assert again["drawings"][2]["emoji"] == "🚩" and again["drawings"][2]["locked"] is True
    assert again["drawings"][0]["points"][1] == {"t": 1_710_000_000, "p": 120.25}


def test_stale_revision_is_rejected_not_overwritten(client):
    c = user_client(client, "twotabs@example.com")
    assert c.put("/api/workspace/charts/SPX", json={"drawings": [drawing()], "base_revision": 0}).status_code == 200
    stale = c.put("/api/workspace/charts/SPX", json={"drawings": [], "base_revision": 0})
    assert stale.status_code == 409
    assert len(c.get("/api/workspace/charts/SPX").json()["drawings"]) == 1


def test_invalid_drawings_are_rejected(client):
    c = user_client(client, "validator@example.com")
    bad = [
        drawing(type_="hline"),  # two anchors for a one-anchor tool
        drawing(type_="channel"),  # channel needs three
        drawing(type_="emoji", points=[{"t": 1_700_000_000, "p": 1}]),  # no emoji
        {**drawing(), "style": {**STYLE, "color": "red"}},
        {**drawing(), "style": {**STYLE, "width": 9}},
        {**drawing(), "script": "<x>"},  # unknown field
        drawing(type_="laser"),
        drawing(text="x" * 501),
    ]
    for d in bad:
        assert c.put("/api/workspace/charts/SPX", json={"drawings": [d], "base_revision": 0}).status_code == 422, d
    dupes = c.put("/api/workspace/charts/SPX", json={"drawings": [drawing(), drawing()], "base_revision": 0})
    assert dupes.status_code == 422


def test_layouts_are_private_and_exported_and_deleted(client):
    alice = user_client(client, "alice.charts@example.com")
    bob = user_client(client, "bob.charts@example.com")
    alice.put("/api/workspace/charts/SPX", json={"drawings": [drawing("a1")], "base_revision": 0})
    assert bob.get("/api/workspace/charts/SPX").json()["drawings"] == []
    # bob's first save starts from his own (empty) layout, not alice's
    first = bob.put("/api/workspace/charts/SPX", json={"drawings": [drawing("b1")], "base_revision": 0})
    assert first.status_code == 200
    assert [d["id"] for d in alice.get("/api/workspace/charts/SPX").json()["drawings"]] == ["a1"]

    export = alice.get("/api/account/export").json()
    alice_id, exported = export["user"]["id"], export["chart_layouts"]
    assert exported[0]["instrument_id"] == "SPX" and exported[0]["drawings"][0]["id"] == "a1"

    assert alice.delete("/api/account").status_code == 204
    from app import models as m
    from app.db import SessionLocal
    with SessionLocal() as s:
        owners = {r.user_id for r in s.query(m.ChartLayout).filter(m.ChartLayout.instrument_id == "SPX")}
    assert alice_id not in owners  # removed with the account
    assert len(bob.get("/api/workspace/charts/SPX").json()["drawings"]) == 1


def test_guest_layouts_are_not_shared_between_visitors(client):
    one, two = TestClient(app), TestClient(app)
    assert one.get("/api/workspace/charts/SPX").json()["drawings"] == []
    r = one.put("/api/workspace/charts/SPX", json={"drawings": [drawing("g1")], "base_revision": 0})
    assert r.status_code == 200 and r.json()["revision"] == 1
    assert [d["id"] for d in one.get("/api/workspace/charts/SPX").json()["drawings"]] == ["g1"]
    assert two.get("/api/workspace/charts/SPX").json()["drawings"] == []
    # the second visitor starts at revision 0 on their own layout and cannot clobber the first
    second = two.put("/api/workspace/charts/SPX", json={"drawings": [drawing("g2")], "base_revision": 0})
    assert second.status_code == 200
    assert [d["id"] for d in one.get("/api/workspace/charts/SPX").json()["drawings"]] == ["g1"]
    # a forged cookie is ignored rather than trusted as someone else's id
    forged = TestClient(app, cookies={"tsfi_guest": "not-a-uuid"})
    assert forged.get("/api/workspace/charts/SPX").json()["drawings"] == []
    # a well-formed id with no valid signature is rejected too, so another guest's id can't be claimed
    victim = one.cookies.get("tsfi_guest").split(".")[0]
    for bad in (victim, victim + ".deadbeef"):
        c = TestClient(app, cookies={"tsfi_guest": bad})
        assert c.get("/api/workspace/charts/SPX").json()["drawings"] == []


def test_second_first_save_conflicts_and_legacy_interval_is_accepted(client):
    c = user_client(client, "race@example.com")
    body = {"drawings": [{**drawing("a"), "interval": "W"}], "base_revision": 0}  # legacy field
    assert c.put("/api/workspace/charts/SPX", json=body).status_code == 200
    assert "interval" not in c.get("/api/workspace/charts/SPX").json()["drawings"][0]
    # another tab that also opened at revision 0
    assert c.put("/api/workspace/charts/SPX", json={"drawings": [], "base_revision": 0}).status_code == 409
    assert c.put("/api/workspace/charts/SPX", json={"drawings": [], "base_revision": 5}).status_code == 409
    assert c.put("/api/workspace/charts/SPX", json={"drawings": [], "base_revision": 1}).json()["revision"] == 2
