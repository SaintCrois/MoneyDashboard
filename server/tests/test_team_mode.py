"""Endpoints that change stored data are refused unless the team turned team mode on."""


def test_write_endpoints_are_refused_outside_team_mode(client, monkeypatch):
    monkeypatch.delenv("TEAM_MODE", raising=False)
    monkeypatch.delenv("TINY_SOURCES_EDITABLE", raising=False)
    refused = [
        client.post("/api/companies", json={"ticker": "ZZZ", "name": "Made Up"}),
        client.post("/api/companies/sync"),
        client.post("/api/industries", json={"name": "Made Up"}),
        client.post("/api/events/process"),
        client.post("/api/assessments/generate", json={}),
        client.post("/api/companies/1/financials", json={}),
        client.post("/api/companies/1/market-data", json={}),
        client.post("/api/tiny/news", json={"published": "2025-03-14", "source": "x", "title": "t", "url": "https://x.example/1"}),
        client.post("/api/tiny/sources/preview", json={"url": "https://example.com/feed"}),
        client.delete("/api/tiny/sources/anything"),
    ]
    assert [response.status_code for response in refused] == [403] * len(refused)


def test_reading_and_checking_stay_open_outside_team_mode(client, monkeypatch):
    monkeypatch.delenv("TEAM_MODE", raising=False)
    monkeypatch.delenv("TINY_SOURCES_EDITABLE", raising=False)
    assert client.get("/api/tiny/demo").status_code == 200
    assert client.get("/api/companies").status_code == 200


def test_a_check_refuses_oversized_input(client):
    body = {"ticker": "AOT", "bought_on": "2026-01-05", "as_of": "2026-05-11", "reason_ids": ["typed:" + "ก" * 500]}
    assert client.post("/api/tiny/check", json=body).status_code == 422
    body["reason_ids"] = ["dividend"] * 7
    assert client.post("/api/tiny/check", json=body).status_code == 422
