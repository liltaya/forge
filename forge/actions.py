"""Everything a person or a scenario can do to a run"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from forge.registry import EQUIPMENT, FAULTS, MACHINES, PARAMETERS, SIGNALS


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)


class SetControls(Model):
    """Change set points; fields left out keep their value."""

    type: Literal["controls"] = "controls"
    conveyor_speed: float | None = Field(default=None, ge=0, le=1)
    pump_speed: float | None = Field(default=None, ge=0, le=1)
    feed_interval: float | None = Field(default=None, ge=2, le=600)
    hydraulic_enabled: bool | None = None


class _FaultAction(Model):
    kind: str
    target: str = ""

    @model_validator(mode="after")
    def _known(self) -> _FaultAction:
        fault = FAULTS.get(self.kind)
        if fault is None:
            raise ValueError(f"unknown fault: {self.kind}")
        choices: tuple[str, ...] = {
            "none": ("",),
            "machine": MACHINES,
            "signal": tuple(signal.id for signal in SIGNALS if signal.physical),
            "equipment": EQUIPMENT,
        }[fault["target"]]
        if self.target not in choices:
            raise ValueError(
                f"{self.kind} needs a target from: {', '.join(choices) or 'none'}"
            )
        return self


class InjectFault(_FaultAction):
    type: Literal["fault"] = "fault"
    severity: float = Field(default=1.0, gt=0, le=1)
    ramp: float = Field(default=30.0, ge=0, le=86400)


class ClearFault(_FaultAction):
    type: Literal["clear_fault"] = "clear_fault"


class ResetTrips(Model):
    type: Literal["reset_trips"] = "reset_trips"


class ReplaceBearing(Model):
    type: Literal["replace_bearing"] = "replace_bearing"
    machine: str

    @field_validator("machine")
    @classmethod
    def _known(cls, value: str) -> str:
        if value not in MACHINES:
            raise ValueError(f"machine must be one of: {', '.join(MACHINES)}")
        return value


Action = Annotated[
    SetControls | InjectFault | ClearFault | ResetTrips | ReplaceBearing,
    Field(discriminator="type"),
]


class TimedAction(Model):
    at: float = Field(ge=0, description="seconds after the start of the scenario")
    action: Action


class Scenario(Model):
    """A complete, reproducible description of a run."""

    name: str = Field(min_length=1, max_length=80)
    seed: int = Field(default=1, ge=0, le=2**53)
    duration: float = Field(default=3600, ge=60, le=4 * 3600)
    warm: bool = True
    parameters: dict[str, float] = Field(default_factory=dict)
    actions: tuple[TimedAction, ...] = Field(default=(), max_length=64)

    @field_validator("parameters")
    @classmethod
    def _in_range(cls, value: dict[str, float]) -> dict[str, float]:
        for name, number in value.items():
            row = PARAMETERS.get(name)
            if row is None:
                raise ValueError(f"unknown parameter: {name}")
            if not row["low"] <= number <= row["high"]:
                raise ValueError(
                    f"{name} must be between {row['low']} and {row['high']}"
                )
        return value

    @model_validator(mode="after")
    def _actions_inside(self) -> Scenario:
        late = [step.at for step in self.actions if step.at >= self.duration]
        if late:
            raise ValueError("every action must start before the scenario ends")
        return self
