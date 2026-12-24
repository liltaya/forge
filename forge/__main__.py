"""Command-line entry point for FORGE"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections.abc import Sequence
from pathlib import Path

from forge import __version__
from forge.settings import DATABASE_VARIABLE, database_path, is_loopback


class CommandError(Exception):
    """Raised when a command cannot run with the given arguments."""


def _serve(arguments: argparse.Namespace) -> int:
    """Run the live simulation, the API and the interface."""
    if not is_loopback(arguments.host):
        # There is no authentication, so other machines must not reach it.
        raise CommandError(f"Refusing to bind to non-loopback host {arguments.host}")

    import uvicorn

    os.environ[DATABASE_VARIABLE] = str(arguments.database)
    uvicorn.run(
        "forge.api.main:create_configured_app",
        factory=True,
        host=arguments.host,
        port=arguments.port,
        # Clients never send anything, so a large message is a mistake.
        ws_max_size=1024,
    )
    return 0


def _run(arguments: argparse.Namespace) -> int:
    """Run a scenario file next to its healthy twin and print the comparison."""
    from pydantic import ValidationError

    from forge.actions import Scenario
    from forge.experiment import compare

    try:
        scenario = Scenario.model_validate_json(arguments.scenario.read_text())
    except OSError as exc:
        raise CommandError(f"Cannot read {arguments.scenario}: {exc.strerror}") from exc
    except (ValidationError, UnicodeDecodeError) as exc:
        raise CommandError(
            f"{arguments.scenario} is not a valid scenario: {exc}"
        ) from exc

    try:
        baseline, variant, departures = compare(scenario)
    except ValueError as exc:
        # Limits that only the engine knows, such as two parameters that contradict.
        raise CommandError(f"{arguments.scenario} cannot run: {exc}") from exc
    if arguments.json:
        json.dump(
            {
                "scenario": scenario.model_dump(mode="json"),
                "baseline": baseline.summary,
                "variant": variant.summary,
                "propagation": [
                    {"signal": d.signal, "seconds": d.time, "change": d.change}
                    for d in departures
                ],
            },
            sys.stdout,
            indent=2,
        )
        print()
        return 0

    print(f"{scenario.name}, {scenario.duration:.0f} s, seed {scenario.seed}\n")
    print(f"{'':24}{'healthy':>12}{'scenario':>12}")
    for key, label in (
        ("parts", "parts"),
        ("energy_kwh", "energy, kWh"),
        ("energy_per_part_wh", "energy per part, Wh"),
        ("peak_power_kw", "peak power, kW"),
        ("alarms", "alarms"),
    ):
        print(f"{label:24}{baseline.summary[key]:12.2f}{variant.summary[key]:12.2f}")
    if departures:
        print("\nseconds after the fault   signal                     largest change")
        for d in departures:
            change = "no data" if d.change is None else f"{d.change:+.2f}"
            print(f"{d.time:23.0f}   {d.signal:26} {change}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="forge", description=__doc__)
    parser.add_argument("--version", action="version", version=__version__)
    commands = parser.add_subparsers(required=True, metavar="COMMAND")

    serve = commands.add_parser("serve", help=_serve.__doc__)
    serve.add_argument("--host", default="127.0.0.1")
    serve.add_argument("--port", type=int, default=8000)
    serve.add_argument("--database", type=Path, default=database_path())
    serve.set_defaults(handler=_serve)

    run = commands.add_parser("run", help=_run.__doc__)
    run.add_argument("scenario", type=Path)
    run.add_argument("--json", action="store_true")
    run.set_defaults(handler=_run)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    arguments = build_parser().parse_args(argv)
    try:
        return int(arguments.handler(arguments))
    except CommandError as exc:
        print(f"forge: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
