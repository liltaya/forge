"""Settings read from the environment"""

from __future__ import annotations

import os
from ipaddress import ip_address
from pathlib import Path

DATABASE_VARIABLE = "FORGE_DATABASE"
WEB_VARIABLE = "FORGE_WEB"


def database_path() -> Path:
    return Path(os.environ.get(DATABASE_VARIABLE, "data/forge.db"))


def web_directory() -> Path:
    """Directory of the built interface."""
    default = Path(__file__).resolve().parent.parent / "web" / "dist"
    return Path(os.environ.get(WEB_VARIABLE, default))


def is_loopback(host: str) -> bool:
    """Whether an address or host name can only mean this machine."""
    if host == "localhost":
        return True
    try:
        return ip_address(host).is_loopback
    except ValueError:
        return False
