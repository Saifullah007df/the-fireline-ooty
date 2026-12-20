"""Contract for the separately trained, experimental NDWS AI forecast."""
from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator


class AIForecastRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    observed_at: datetime
    grid_size: int = Field(description="Must match the trained grid size in metadata")
    grids: dict[str, list[list[Any]]] = Field(description="Twelve named, row-major feature grids")

    @field_validator("observed_at")
    @classmethod
    def timestamp_has_zone(cls, value):
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("observed_at must include a time zone")
        return value


class AIForecastResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["experimental"] = "experimental"
    method: Literal["trained_ai_model"] = "trained_ai_model"
    model_name: str
    model_version: str
    generated_at: datetime
    observed_at: datetime
    forecast_horizon_hours: int
    cell_size_km: float
    grid_size: int
    input_features: list[str]
    threshold: float
    score_grid: list[list[float]] = Field(description="Sigmoid scores; uncalibrated, not probabilities")
    fire_mask: list[list[int]] = Field(description="1 where score >= saved threshold; otherwise 0")
    dataset: str
    warnings: list[str]


class ModelNotLoaded(BaseModel):
    code: Literal["MODEL_NOT_LOADED"] = "MODEL_NOT_LOADED"
    message: str = "Trained model or metadata could not be loaded. AI forecast is unavailable."
    model_loaded: Literal[False] = False
