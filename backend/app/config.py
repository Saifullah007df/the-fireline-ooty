"""Server-side settings only. Never expose model paths or credentials to the browser."""
import os
from pathlib import Path

MODEL_DIR = Path(__file__).resolve().parents[2] / "model"

def model_path() -> Path:
    return Path(os.getenv("FIRELINE_MODEL_PATH", "").strip() or MODEL_DIR / "fireline_ndws_model.pt").expanduser()

def model_metadata_path() -> Path:
    return Path(os.getenv("FIRELINE_MODEL_METADATA_PATH", "").strip() or MODEL_DIR / "fireline_model_metadata.json").expanduser()

def allowed_origins() -> list[str]:
    value = os.getenv("FIRELINE_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    return [origin.strip() for origin in value.split(",") if origin.strip()]
