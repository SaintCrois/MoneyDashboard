"""Tests for the checks on a feed address a person types. No network: name lookups are faked."""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import app.services.tiny_sources as sources  # noqa: E402
from app.services.tiny_sources import FeedProblem, check_address, editable  # noqa: E402


def _resolves_to(monkeypatch, ip):
    monkeypatch.setattr(sources.socket, "getaddrinfo", lambda *a, **k: [(None, None, None, "", (ip, 443))])


def test_public_https_address_is_accepted(monkeypatch):
    _resolves_to(monkeypatch, "93.184.216.34")
    assert check_address("  https://news.example.com/feed.xml ") == "https://news.example.com/feed.xml"


@pytest.mark.parametrize("url", ["http://news.example.com/feed", "ftp://news.example.com/feed", "file:///etc/passwd",
                                 "https://user:pw@news.example.com/feed", "https:///feed", "notaurl"])
def test_addresses_that_are_not_plain_https_are_refused(monkeypatch, url):
    _resolves_to(monkeypatch, "93.184.216.34")
    with pytest.raises(FeedProblem):
        check_address(url)


@pytest.mark.parametrize("ip", ["127.0.0.1", "10.0.0.5", "192.168.1.10", "169.254.169.254", "::1", "172.16.0.1"])
def test_names_that_point_inside_a_private_network_are_refused(monkeypatch, ip):
    _resolves_to(monkeypatch, ip)
    with pytest.raises(FeedProblem):
        check_address("https://looks-public.example.com/feed")


def test_a_redirect_to_a_private_address_is_refused(monkeypatch):
    _resolves_to(monkeypatch, "10.0.0.5")
    with pytest.raises(FeedProblem):
        sources._CheckedRedirects().redirect_request(None, None, 302, "Found", {}, "https://inside.example.com/")


def test_editing_is_off_unless_the_team_turns_it_on(monkeypatch):
    monkeypatch.delenv(sources.EDIT_ENV, raising=False)
    monkeypatch.delenv("TEAM_MODE", raising=False)
    assert editable() is False
    monkeypatch.setenv(sources.EDIT_ENV, "1")      # the earlier name still works
    assert editable() is True
    monkeypatch.delenv(sources.EDIT_ENV)
    monkeypatch.setenv("TEAM_MODE", "1")
    assert editable() is True
