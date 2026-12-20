"""Versioned AI integration API; separate from simulator and plan comparison."""
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, File, UploadFile, HTTPException
from fastapi.responses import JSONResponse
from .ai_forecast import AIForecastRequest, AIForecastResponse, ModelNotLoaded
from .config import model_path, model_metadata_path
from .dataset_service import inspect_bytes
from .trained_model import loaded_model, predict, ModelLoadError, InputGridError

router = APIRouter(prefix="/api/v1", tags=["AI integration v1"])

@router.get("/health")
def health():
    try:
        _, metadata = loaded_model()
    except ModelLoadError as exc:
        return {"status": "running", "model_loaded": False, "model_file_configured": True,
                "model_file_present": model_path().is_file(), "model_metadata_present": model_metadata_path().is_file(),
                "ai_forecast": "unavailable", "model_error": str(exc)}
    return {"status": "running", "model_loaded": True, "model_file_configured": True,
            "model_file_present": True, "model_metadata_present": True, "ai_forecast": "available",
            "model_name": metadata["model_name"], "model_version": str(metadata["model_version"]),
            "input_features": metadata["input_features"], "grid_size": metadata["grid_height"]}

@router.post("/datasets/inspect")
async def inspect_dataset(file: UploadFile = File(...)):
    result = inspect_bytes(file.filename or "upload", await file.read())
    suffix = Path(result["filename"]).suffix.lower()
    return {"file_name": result["filename"], "file_type": "CSV" if suffix == ".csv" else "JSON", "dimensions": {"rows": result["rows"], "columns": len(result["fields"])}, "fields": result["fields"], "missing_values_total": sum(field["missing"] for field in result["fields"]), "sample_rows": result["sample_rows"], "target_labels": result["target_labels"], "training_assessment": result["training_assessment"]}

@router.post("/forecast", response_model=AIForecastResponse, responses={503: {"model": ModelNotLoaded, "description": "AI model unavailable"}})
def forecast(request: AIForecastRequest):
    try:
        metadata, score_grid, fire_mask, warnings = predict(request)
    except ModelLoadError as exc:
        return JSONResponse(status_code=503, content={**ModelNotLoaded().model_dump(), "message": str(exc)})
    except InputGridError as exc:
        raise HTTPException(422, str(exc)) from exc
    return AIForecastResponse(
        model_name=metadata["model_name"], model_version=str(metadata["model_version"]),
        generated_at=datetime.now(timezone.utc), observed_at=request.observed_at,
        forecast_horizon_hours=metadata["forecast_horizon_hours"], cell_size_km=metadata["cell_size_km"],
        grid_size=metadata["grid_height"], input_features=metadata["input_features"],
        threshold=metadata["threshold_selected_on_eval"], score_grid=score_grid, fire_mask=fire_mask,
        dataset=metadata["dataset"],
        warnings=warnings + ["Sigmoid scores are uncalibrated, not probabilities.", metadata["limitation"]])
