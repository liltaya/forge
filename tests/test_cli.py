"""The forge command"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from forge.__main__ import main

LEAK = {
    "name": "leak",
    "duration": 900,
    "actions": [
        {"at": 60, "action": {"type": "fault", "kind": "hydraulic_leak", "ramp": 0}}
    ],
}


def write(directory: Path, scenario: object) -> str:
    path = directory / "scenario.json"
    path.write_text(json.dumps(scenario))
    return str(path)


def test_run_prints_both_twins(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    path = write(tmp_path, LEAK)
    assert main(["run", path]) == 0
    text = capsys.readouterr().out
    assert "healthy" in text and "HPU-301.power" in text

    assert main(["run", path, "--json"]) == 0
    result = json.loads(capsys.readouterr().out)
    healthy, leaking = result["baseline"], result["variant"]
    assert leaking["energy_kwh"] > healthy["energy_kwh"]
    assert result["scenario"]["duration"] == 900
    # The table shows the same numbers.
    assert f"{leaking['energy_kwh']:.2f}" in text


@pytest.mark.parametrize(
    ("scenario", "reason"),
    [
        ({"name": "x", "duration": 5}, "not a valid scenario"),
        ({"name": "x", "parameters": {"nope": 1}}, "unknown parameter"),
        # Inside its own range, but not below fan_high. Only the engine knows.
        ({"name": "x", "parameters": {"cooling.fan_low": 40}}, "cooling.fan_high"),
    ],
)
def test_a_bad_scenario_ends_with_a_message(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    scenario: object,
    reason: str,
) -> None:
    assert main(["run", write(tmp_path, scenario)]) == 2
    assert reason in capsys.readouterr().err


def test_a_missing_file_ends_with_a_message(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["run", str(tmp_path / "none.json")]) == 2
    assert "Cannot read" in capsys.readouterr().err


@pytest.mark.parametrize("host", ["0.0.0.0", "192.168.1.10", "::", "example.com"])
def test_serve_refuses_other_interfaces(
    host: str, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["serve", "--host", host]) == 2
    assert "non-loopback" in capsys.readouterr().err
