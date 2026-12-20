"""Packaged NDWS model only. Independent of rule simulation and plan comparison."""
import json
import math
from functools import lru_cache
from pathlib import Path

import torch
from torch import nn

from .config import model_path, model_metadata_path


class ModelLoadError(Exception):
    pass


class InputGridError(Exception):
    pass


class ConvBlock(nn.Module):
    def __init__(self, in_ch, out_ch):
        super().__init__()
        self.block = nn.Sequential(
            nn.Conv2d(in_ch, out_ch, 3, padding=1),
            nn.GroupNorm(4, out_ch),
            nn.ReLU(inplace=True),
            nn.Conv2d(out_ch, out_ch, 3, padding=1),
            nn.GroupNorm(4, out_ch),
            nn.ReLU(inplace=True),
        )

    def forward(self, x):
        return self.block(x)


class SmallUNet(nn.Module):
    def __init__(self, in_ch):
        super().__init__()
        self.enc1 = ConvBlock(in_ch, 16)
        self.enc2 = ConvBlock(16, 32)
        self.enc3 = ConvBlock(32, 64)
        self.pool = nn.MaxPool2d(2)
        self.mid = ConvBlock(64, 96)
        self.up3 = nn.ConvTranspose2d(96, 64, 2, stride=2)
        self.dec3 = ConvBlock(128, 64)
        self.up2 = nn.ConvTranspose2d(64, 32, 2, stride=2)
        self.dec2 = ConvBlock(64, 32)
        self.up1 = nn.ConvTranspose2d(32, 16, 2, stride=2)
        self.dec1 = ConvBlock(32, 16)
        self.out = nn.Conv2d(16, 1, 1)

    def forward(self, x):
        a = self.enc1(x)
        b = self.enc2(self.pool(a))
        c = self.enc3(self.pool(b))
        m = self.mid(self.pool(c))
        z = self.dec3(torch.cat([self.up3(m), c], dim=1))
        z = self.dec2(torch.cat([self.up2(z), b], dim=1))
        z = self.dec1(torch.cat([self.up1(z), a], dim=1))
        return self.out(z)


REQUIRED_METADATA = (
    "input_features", "feature_means", "feature_stds", "grid_height", "grid_width",
    "threshold_selected_on_eval", "model_name", "model_version", "forecast_horizon_hours",
    "cell_size_km", "dataset", "limitation", "target", "unknown_label",
)


@lru_cache(maxsize=4)
def _load(model_file: str, metadata_file: str):
    try:
        metadata = json.loads(Path(metadata_file).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ModelLoadError("Model metadata is missing or unreadable.") from exc
    if not isinstance(metadata, dict) or any(key not in metadata for key in REQUIRED_METADATA):
        raise ModelLoadError("Model metadata is incomplete.")
    features = metadata["input_features"]
    means = metadata["feature_means"]
    stds = metadata["feature_stds"]
    if (not isinstance(features, list) or len(features) != 12
        or not all(isinstance(name, str) for name in features) or len(set(features)) != 12
        or not isinstance(means, list) or len(means) != len(features)
        or not isinstance(stds, list) or len(stds) != len(features)
        or not all(isinstance(v, (int, float)) and math.isfinite(v) for v in means)
        or not all(isinstance(v, (int, float)) and math.isfinite(v) and v > 0 for v in stds)
        or features.count("PrevFireMask") != 1):
        raise ModelLoadError("Model feature order or normalization metadata is invalid.")
    if (metadata["grid_height"] != 64 or metadata["grid_width"] != 64
        or not isinstance(metadata["threshold_selected_on_eval"], (int, float))
        or not 0 <= metadata["threshold_selected_on_eval"] <= 1
        or metadata["forecast_horizon_hours"] != 24 or metadata["cell_size_km"] != 1):
        raise ModelLoadError("Model grid, threshold, horizon, or resolution metadata is incompatible.")
    try:
        artifact = torch.load(model_file, map_location="cpu", weights_only=True)
    except Exception as exc:
        raise ModelLoadError("Packaged model weights are missing or unreadable.") from exc
    if not isinstance(artifact, dict) or "model_state_dict" not in artifact:
        raise ModelLoadError("Packaged artifact has no model_state_dict.")
    if any(artifact.get(key) != value for key, value in metadata.items()):
        raise ModelLoadError("Checkpoint and metadata do not match.")
    model = SmallUNet(len(features))
    try:
        model.load_state_dict(artifact["model_state_dict"], strict=True)
    except (RuntimeError, TypeError) as exc:
        raise ModelLoadError("Packaged weights do not match SmallUNet.") from exc
    if any(not torch.isfinite(parameter).all() for parameter in model.parameters()):
        raise ModelLoadError("Packaged weights contain non-finite values.")
    model.eval()
    return model, metadata


def loaded_model():
    try:
        return _load(str(model_path()), str(model_metadata_path()))
    except ModelLoadError:
        raise
    except Exception as exc:
        raise ModelLoadError("Model artifact or metadata is incompatible.") from exc


def prepare_input(grids, grid_size, metadata):
    features = metadata["input_features"]
    expected = set(features)
    missing = [name for name in features if name not in grids]
    extra = sorted(set(grids) - expected)
    if missing or extra:
        raise InputGridError(f"Feature grids mismatch. Missing: {missing or 'none'}; unexpected: {extra or 'none'}.")
    height, width = metadata["grid_height"], metadata["grid_width"]
    if grid_size != height or height != width:
        raise InputGridError(f"grid_size must be {height}.")
    channels = []
    warnings = []
    for index, name in enumerate(features):
        rows = grids[name]
        if not isinstance(rows, list) or len(rows) != height or any(not isinstance(row, list) or len(row) != width for row in rows):
            raise InputGridError(f"{name} must be a {height}×{width} grid of rows.")
        values = []
        for row in rows:
            converted = []
            for value in row:
                if value is None:
                    converted.append(float("nan"))
                elif isinstance(value, bool) or not isinstance(value, (int, float)):
                    raise InputGridError(f"{name} contains a nonnumeric value; use numbers or null for non-finite inputs.")
                else:
                    converted.append(float(value))
            values.append(converted)
        channel = torch.tensor(values, dtype=torch.float32)
        missing_count = int((~torch.isfinite(channel)).sum().item())
        if missing_count == height * width:
            raise InputGridError(f"{name} has no finite input values; supply an actual feature grid.")
        mean = float(metadata["feature_means"][index])
        std = float(metadata["feature_stds"][index])
        channel = torch.where(torch.isfinite(channel), channel, mean)
        channel = ((channel - mean) / std).clamp(-8.0, 8.0)
        if name == "PrevFireMask":
            channel = channel.clamp(0.0, 1.0)
        channels.append(channel)
        if missing_count:
            warnings.append(f"{name}: {missing_count} non-finite input values replaced with its training mean.")
    return torch.stack(channels).unsqueeze(0), warnings


def predict(request):
    model, metadata = loaded_model()
    inputs, warnings = prepare_input(request.grids, request.grid_size, metadata)
    with torch.inference_mode():
        scores = torch.sigmoid(model(inputs))[0, 0]
    threshold = float(metadata["threshold_selected_on_eval"])
    return metadata, scores.tolist(), (scores >= threshold).to(torch.int8).tolist(), warnings
