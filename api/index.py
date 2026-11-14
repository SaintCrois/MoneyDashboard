"""Vercel entry point: serves the FastAPI backend as one serverless function.

vercel.json rewrites /api/* and /health here; the app's own routes already
carry the /api prefix, so paths reach FastAPI unchanged.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))

from app.main import app  # noqa: E402,F401
