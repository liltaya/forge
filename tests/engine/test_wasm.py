"""The WebAssembly build of the engine against the native one"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest

from forge import _engine

ROOT = Path(__file__).parents[2]
MODULE = ROOT / "build/wasm/module/forge_engine.mjs"
NODE = shutil.which("node")


@pytest.mark.skipif(
    not MODULE.exists() or NODE is None, reason="needs build/wasm and Node"
)
def test_wasm_and_native_engine_agree_after_one_hour() -> None:
    assert NODE is not None
    script = Path(__file__).with_name("wasm_run.mjs")
    output = subprocess.run(
        [NODE, script, MODULE], capture_output=True, check=True, text=True
    ).stdout
    wasm = json.loads(output)

    native = _engine.Simulation(seed=1)
    native.run(600)
    native.inject("hydraulic_leak", severity=0.7, start=native.time, ramp=60)
    native.run(3000)
    times, measured, _ = native.take_samples()

    view = {**native.view(), "controls": native.controls()}
    # Different math libraries may differ in the last digits.
    assert_close(wasm["view"], view)
    assert wasm["count"] == len(times)
    assert wasm["last"][1:] == pytest.approx(measured[-1].tolist(), rel=1e-6)


def assert_close(a: Any, b: Any, path: str = "view") -> None:
    if isinstance(b, dict):
        assert a.keys() == b.keys(), path
        for key in b:
            assert_close(a[key], b[key], f"{path}.{key}")
    elif isinstance(b, list):
        assert len(a) == len(b), path
        for index, (x, y) in enumerate(zip(a, b, strict=True)):
            assert_close(x, y, f"{path}[{index}]")
    elif isinstance(b, float):
        # The balance error is itself a rounding difference.
        close = pytest.approx(b, rel=1e-6, abs=1e-8)
        assert a == close, path
    else:
        assert a == b, path
