"""Settings read from the environment"""

from __future__ import annotations

import os
from pathlib import Path

DATABASE_VARIABLE = "FORGE_DATABASE"
WEB_VARIABLE = "FORGE_WEB"


def database_path() -> Path:
    return Path(os.environ.get(DATABASE_VARIABLE, "data/forge.db"))


def web_directory() -> Path:
    """Directory of the built interface."""
    default = Path(__file__).resolve().parent.parent / "apps" / "web" / "dist"
    return Path(os.environ.get(WEB_VARIABLE, default))
