"""Tests for Google OAuth, session management, user data isolation, preferences, and account lifecycle."""

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.services import auth


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def test_auth_config(client: TestClient):
    res = client.get("/api/auth/config")
    assert res.status_code == 200
    data = res.json()
    assert "google_configured" in data
    assert "redirect_uri" in data
    assert "dev_auth_enabled" in data


def test_auth_state_signature():
    secret = "test-secret-key-12345"
    state = auth.create_oauth_state(secret, "/asset/SPX")
    assert auth.verify_oauth_state(secret, state) == "/asset/SPX"

    # Tampered state
    tampered = state[:-4] + "abcd"
    assert auth.verify_oauth_state(secret, tampered) is None

    # Invalid format
    assert auth.verify_oauth_state(secret, "invalid-state") is None


def test_google_url_unconfigured(client: TestClient):
    from app.config import get_settings
    app.dependency_overrides[get_settings] = lambda: Settings(google_client_id="", google_client_secret="")
    try:
        res = client.get("/api/auth/google/url")
        assert res.status_code == 503
        assert "Google OAuth is not configured" in res.json()["detail"]
    finally:
        app.dependency_overrides.pop(get_settings, None)


def test_google_url_configured(client: TestClient):
    from app.config import get_settings
    app.dependency_overrides[get_settings] = lambda: Settings(
        google_client_id="test-client-id.apps.googleusercontent.com",
        google_client_secret="test-client-secret",
    )
    try:
        res = client.get("/api/auth/google/url?return_to=/compare")
        assert res.status_code == 200
        data = res.json()
        assert "accounts.google.com" in data["url"]
        assert "test-client-id" in data["url"]
        assert "state=" in data["url"]
    finally:
        app.dependency_overrides.pop(get_settings, None)


def test_unauthenticated_state(client: TestClient):
    res = client.get("/api/auth/me")
    assert res.status_code == 200
    assert res.json() == {"authenticated": False, "user": None, "preferences": None}

    # Protected endpoint requires auth
    res_account = client.get("/api/account")
    assert res_account.status_code == 401


def test_login_and_session_persistence(client: TestClient):
    # Log in via dev login
    login_res = client.post(
        "/api/auth/dev-login",
        json={"email": "alice@hedgefund.com", "name": "Alice Trader", "picture": "https://lh3.google.com/alice.jpg"},
    )
    assert login_res.status_code == 200
    data = login_res.json()
    assert data["user"]["email"] == "alice@hedgefund.com"
    assert data["user"]["name"] == "Alice Trader"
    assert data["preferences"]["display_currency"] == "CZK"
    assert "session_token" in data

    token = data["session_token"]

    # Verify session via cookie
    me_res = client.get("/api/auth/me")
    assert me_res.status_code == 200
    assert me_res.json()["authenticated"] is True
    assert me_res.json()["user"]["email"] == "alice@hedgefund.com"

    # Verify session via Authorization header
    unauthenticated_client = TestClient(app)
    header_res = unauthenticated_client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert header_res.status_code == 200
    assert header_res.json()["authenticated"] is True


def test_profile_update_on_subsequent_login(client: TestClient):
    # First login
    client.post(
        "/api/auth/dev-login",
        json={"email": "bob@macro.org", "name": "Bob Old Name", "picture": None},
    )
    # Second login with updated name and picture
    res2 = client.post(
        "/api/auth/dev-login",
        json={"email": "bob@macro.org", "name": "Bob New Name", "picture": "https://lh3.google.com/bob.jpg"},
    )
    assert res2.status_code == 200
    assert res2.json()["user"]["name"] == "Bob New Name"
    assert res2.json()["user"]["picture"] == "https://lh3.google.com/bob.jpg"


def test_user_data_isolation(client: TestClient):
    # Create User 1 (Charlie)
    login1 = client.post("/api/auth/dev-login", json={"email": "charlie@bank.com", "name": "Charlie"})
    token1 = login1.json()["session_token"]

    # Charlie creates a custom watchlist
    c1 = TestClient(app, cookies={auth.SESSION_COOKIE_NAME: token1})
    wl_res = c1.post("/api/watchlists", json={"name": "Charlie Tech Watchlist"})
    assert wl_res.status_code == 201
    charlie_wl_id = wl_res.json()["id"]

    # Charlie adds an instrument
    add_res = c1.post(f"/api/watchlists/{charlie_wl_id}/items", json={"instrument_id": "SPX"})
    assert add_res.status_code == 201

    # Charlie creates a research note
    note_res = c1.post("/api/workspace/notes", json={"title": "Charlie Private Note", "body": "Classified thesis"})
    assert note_res.status_code == 201
    charlie_note_id = note_res.json()["id"]

    # Charlie creates a saved comparison
    comp_res = c1.post(
        "/api/workspace/comparisons",
        json={"name": "Charlie Comparison", "instrument_ids": ["SPX", "NDX"]},
    )
    assert comp_res.status_code == 201
    charlie_comp_id = comp_res.json()["id"]

    # Create User 2 (Diana)
    c2 = TestClient(app)
    login2 = c2.post("/api/auth/dev-login", json={"email": "diana@quant.com", "name": "Diana"})
    token2 = login2.json()["session_token"]
    c2.cookies.set(auth.SESSION_COOKIE_NAME, token2)

    # Diana lists watchlists: must NOT see Charlie's watchlist!
    diana_wls = c2.get("/api/watchlists").json()["items"]
    diana_wl_ids = [w["id"] for w in diana_wls]
    assert charlie_wl_id not in diana_wl_ids

    # Diana tries to rename Charlie's watchlist -> 404
    hack_rename = c2.patch(f"/api/watchlists/{charlie_wl_id}", json={"name": "Hacked Name"})
    assert hack_rename.status_code == 404

    # Diana tries to add items to Charlie's watchlist -> 404
    hack_add = c2.post(f"/api/watchlists/{charlie_wl_id}/items", json={"instrument_id": "BTC"})
    assert hack_add.status_code == 404

    # Diana tries to delete Charlie's watchlist -> 404
    hack_del_wl = c2.delete(f"/api/watchlists/{charlie_wl_id}")
    assert hack_del_wl.status_code == 404

    # Diana tries to read/edit/delete Charlie's note -> 404
    diana_notes = c2.get("/api/workspace/notes").json()["items"]
    assert all(n["id"] != charlie_note_id for n in diana_notes)
    hack_note = c2.put(f"/api/workspace/notes/{charlie_note_id}", json={"title": "Stolen", "body": "Hacked"})
    assert hack_note.status_code == 404
    hack_del_note = c2.delete(f"/api/workspace/notes/{charlie_note_id}")
    assert hack_del_note.status_code == 404

    # Diana tries to delete Charlie's comparison -> 404
    diana_comps = c2.get("/api/workspace/comparisons").json()["items"]
    assert all(c["id"] != charlie_comp_id for c in diana_comps)
    hack_comp = c2.delete(f"/api/workspace/comparisons/{charlie_comp_id}")
    assert hack_comp.status_code == 404


def test_preferences_update(client: TestClient):
    client.post("/api/auth/dev-login", json={"email": "elena@invest.cz", "name": "Elena"})

    # Update preferences
    pref_res = client.patch(
        "/api/account/preferences",
        json={
            "display_currency": "USD",
            "preferred_region": "Global",
            "default_landing_page": "/markets",
            "default_timeframe": "3M",
            "chart_style": "candles",
            "dashboard_layout": ["anomalies"],
        },
    )
    assert pref_res.status_code == 200
    p = pref_res.json()
    assert p["display_currency"] == "USD"
    assert p["preferred_region"] == "Global"
    assert p["default_landing_page"] == "/markets"
    assert p["default_timeframe"] == "3M"
    assert p["chart_style"] == "candles"
    assert p["dashboard_layout"] == ["anomalies"]

    # Verify invalid currency is rejected
    bad_res = client.patch("/api/account/preferences", json={"display_currency": "GBP"})
    assert bad_res.status_code == 422


def test_account_export_and_deletion(client: TestClient):
    login = client.post("/api/auth/dev-login", json={"email": "fiona@wealth.com", "name": "Fiona"})
    token = login.json()["session_token"]
    user_client = TestClient(app, cookies={auth.SESSION_COOKIE_NAME: token})

    # Account overview
    acc_res = user_client.get("/api/account")
    assert acc_res.status_code == 200
    acc_data = acc_res.json()
    assert acc_data["profile"]["email"] == "fiona@wealth.com"
    assert acc_data["provider"]["name"] == "Google"

    # Export personal data
    export_res = user_client.get("/api/account/export")
    assert export_res.status_code == 200
    exp = export_res.json()
    assert exp["user"]["email"] == "fiona@wealth.com"
    assert "watchlists" in exp
    assert "saved_comparisons" in exp
    assert "research_notes" in exp
    assert "preferences" in exp

    # Delete account
    del_res = user_client.delete("/api/account")
    assert del_res.status_code == 204

    # Now session should be gone
    me_after = user_client.get("/api/auth/me")
    assert me_after.json()["authenticated"] is False


def test_logout(client: TestClient):
    login = client.post("/api/auth/dev-login", json={"email": "george@macro.com", "name": "George"})
    user_client = TestClient(app, cookies={auth.SESSION_COOKIE_NAME: login.json()["session_token"]})

    logout_res = user_client.post("/api/auth/logout")
    assert logout_res.status_code == 200
    assert logout_res.json() == {"status": "ok"}

    # Subsequent /api/auth/me is unauthenticated
    me_res = user_client.get("/api/auth/me")
    assert me_res.json()["authenticated"] is False
