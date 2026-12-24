"""Request bodies for the live session"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from forge.live import MAX_SPEED


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class RunRequest(Body):
    running: bool


class SpeedRequest(Body):
    speed: float = Field(ge=0.1, le=MAX_SPEED)


class StepRequest(Body):
    seconds: float = Field(default=1.0, ge=0.1, le=600)


class ResetRequest(Body):
    name: str = Field(default="Live session", min_length=1, max_length=80)
    seed: int = Field(default=1, ge=0, le=2**53)
    warm: bool = True
    parameters: dict[str, float] = Field(default_factory=dict, max_length=64)
