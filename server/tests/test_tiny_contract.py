"""The fields the web page reads from Tiny's endpoints.

The response shapes are written twice: here on the server as dicts, and in
``web/src/tinyApi.ts`` as types. This test fails when the server stops sending
a field the page reads, which a type check on the web side cannot see.
"""


def _has(data: dict, *paths: str) -> list:
    missing = []
    for path in paths:
        node = data
        for part in path.split("."):
            if isinstance(node, list):
                node = node[0] if node else {part: None}
            if not isinstance(node, dict) or part not in node:
                missing.append(path)
                break
            node = node[part]
    return missing


def test_demo_has_what_the_chat_reads(client):
    demo = client.get("/api/tiny/demo").json()
    assert _has(demo, "data_mode", "price_days.first", "price_days.last", "how_picked", "simulated", "editable",
                "stocks.ticker", "stocks.name", "stocks.window.start", "stocks.window.end", "stocks.window.change_pct",
                "stocks.news.in_window", "stocks.news.named", "stocks.news.related") == []


def test_check_has_what_the_card_reads(client):
    demo = client.get("/api/tiny/demo").json()
    stock = demo["stocks"][0]
    reasons = client.get(f"/api/tiny/reasons/{stock['ticker']}").json()["reasons"]
    assert _has({"reasons": reasons}, "reasons.id", "reasons.text", "reasons.kind", "reasons.checkable", "reasons.how_checked") == []
    body = {"ticker": stock["ticker"], "bought_on": stock["window"]["start"], "as_of": stock["window"]["end"],
            "reason_ids": [reasons[0]["id"], "dividend", "typed:เพื่อนบอกมา"], "drop_threshold_pct": 15}
    result = client.post("/api/tiny/check", json=body).json()
    assert _has(result, "ticker", "company", "period.start", "period.end", "data_mode",
                "rule.threshold_pct", "rule.change_pct", "rule.hit",
                "reasons.id", "reasons.text", "reasons.kind", "reasons.status", "reasons.status_label", "reasons.data_date",
                "triggers.key", "triggers.label", "triggers.state", "triggers.when", "triggers.detail",
                "summary.move", "summary.reasons", "summary.note",
                "evidence.relevance.news", "evidence.relevance.count", "evidence.potential_impact",
                "evidence.market.stock_pct", "evidence.market.bars.key", "evidence.market.bars.label",
                "evidence.market.bars.pct", "evidence.market.gaps.label", "evidence.market.gaps.text",
                "evidence.market.explain", "evidence.market.caution", "evidence.market.how_calculated",
                "trace.step", "trace.name", "trace.by", "trace.source", "trace.input", "trace.output",
                "ai.connected", "ai.state", "limits", "disclaimer") == []
    assert len(result["trace"]) == 7 and {step["by"] for step in result["trace"]} == {"code", "ai"}


def test_pipeline_sources_and_session_have_what_the_system_page_reads(client):
    pipeline = client.get("/api/tiny/pipeline").json()
    assert _has(pipeline, "sources.prices.mode", "sources.prices.stocks", "sources.prices.first_day", "sources.prices.last_day",
                "sources.news.articles", "sources.news.outlets", "sources.news.how", "sources.news.by_outlet",
                "sources.sectors.sectors", "sources.companies", "ai.connected", "ai.model", "ai.note", "storage") == []
    sources = client.get("/api/tiny/sources").json()
    assert _has(sources, "editable", "sources") == []
    session = client.get("/api/tiny/session").json()
    assert _has(session, "ai_connected", "code_required", "can_ask") == []


def test_overview_has_what_the_dashboard_reads(client):
    demo = client.get("/api/tiny/demo").json()
    holdings = [{"id": f"n{i}", "ticker": s["ticker"], "bought_on": s["window"]["start"], "threshold": 15,
                 "reason_ids": ["dividend"]} for i, s in enumerate(demo["stocks"])]
    holdings.append({"id": "bad", "ticker": "NOPE", "bought_on": "2025-01-06", "threshold": 15, "reason_ids": []})
    answer = client.post("/api/tiny/overview", json={"holdings": holdings})
    assert answer.status_code == 200
    data = answer.json()
    assert _has(data, "as_of", "data_mode", "totals.holdings", "totals.hit", "totals.changed_reasons", "totals.related_news",
                "feed", "note") == []
    good = [row for row in data["holdings"] if "error" not in row]
    assert len(good) == len(demo["stocks"]) and data["holdings"][-1]["error"]
    assert _has({"h": good}, "h.id", "h.ticker", "h.name", "h.period.start", "h.period.end", "h.days_held", "h.change_pct",
                "h.hit", "h.crossed_on", "h.threshold", "h.triggers.state", "h.bars.key", "h.bars.pct", "h.gaps.text", "h.reasons.status_label",
                "h.news.related", "h.news.latest", "h.series.days", "h.series.stock", "h.series.market") == []
    for row in good:
        series = row["series"]
        assert len(series["days"]) == len(series["stock"]) == len(series["market"]) >= 2
        assert series["stock"][0] == 0 and abs(series["stock"][-1] - row["change_pct"]) < 1e-9     # the chart ends on the card's figure
        assert row["hit"] == (row["change_pct"] <= -15)
        assert (row["crossed_on"] is not None) or not row["hit"]
        # News by day, newest first, adding up to the related count; the alerts page builds its summaries from it.
        days = row["news_days"]
        assert sum(entry["count"] for entry in days) == row["news"]["related"]
        assert [entry["day"] for entry in days] == sorted((entry["day"] for entry in days), reverse=True)
        assert all(len(entry["items"]) <= 3 and entry["named"] <= entry["count"] for entry in days)


def test_overview_never_calls_the_model(client, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setenv("GEMINI_MODEL", "should-not-be-called")
    monkeypatch.setenv("GEMINI_BASE_URL", "http://127.0.0.1:9")            # nothing listens there
    demo = client.get("/api/tiny/demo").json()
    stock = demo["stocks"][0]
    body = {"holdings": [{"id": "a", "ticker": stock["ticker"], "bought_on": stock["window"]["start"], "threshold": 15,
                          "reason_ids": ["dividend"]}]}
    data = client.post("/api/tiny/overview", json=body).json()
    assert "ai" not in data["holdings"][0] and "ไม่ได้เรียก AI" in data["note"]


def test_stocks_lists_every_checkable_stock_with_a_starting_window(client):
    data = client.get("/api/tiny/stocks").json()["stocks"]
    demo = {s["ticker"] for s in client.get("/api/tiny/demo").json()["stocks"]}
    tickers = [s["ticker"] for s in data]
    assert tickers == sorted(tickers) and demo <= set(tickers)
    for s in data:
        assert s["name"] and s["window"]["start"] < s["window"]["end"]
