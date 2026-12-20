"""Standalone, seeded fire-spread demonstration. No ML or plan allocation.

For each unburned neighbor, contributions from active cells combine as
1 - product(1 - per_neighbor_chance). Chance uses supplied fuel, moisture,
wind, uniform slope, diagonal and active-neighbor factors. Random seed is 42.
"""
import math
import random
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator

CellState = Literal["unknown", "unburned", "active_fire", "burned", "contained"]
FuelClass = Literal["grass", "shrub", "forest", "sparse", "bare"]
WindDirection = Literal["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
DIRECTIONS = {"N": (0,-1), "NE": (1,-1), "E": (1,0), "SE": (1,1), "S": (0,1), "SW": (-1,1), "W": (-1,0), "NW": (-1,-1)}
FUEL_FACTORS = {"grass": 1.2, "shrub": 1.0, "forest": 0.85, "sparse": 0.55, "bare": 0.05}

class IgnitionCell(BaseModel):
    model_config = ConfigDict(extra="forbid")
    row: int = Field(ge=0)
    col: int = Field(ge=0)

class SimulationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rows: int = Field(ge=1, le=128)
    cols: int = Field(ge=1, le=128)
    initial_grid: list[list[CellState]]
    initial_fire_mask: list[list[bool]] | None = None
    ignition_cell: IgnitionCell | None = None
    fuel_class: FuelClass
    fuel_moisture_pct: float = Field(ge=0, le=100)
    wind_speed_kmh: float = Field(ge=0, le=150)
    wind_direction: WindDirection
    slope_deg: float = Field(ge=0, le=90)
    cell_size_m: float = Field(gt=0, le=1000)
    step_minutes: int = Field(ge=1, le=60)
    steps: int = Field(ge=1, le=48)
    base_spread_chance: float = Field(0.32, ge=0, le=1)
    diagonal_factor: float = Field(0.65, ge=0, le=1)
    moisture_reduction: float = Field(0.9, ge=0, le=1)
    wind_influence: float = Field(0.75, ge=0, le=2)
    slope_influence: float = Field(0.5, ge=0, le=2)
    active_neighbor_influence: float = Field(0.12, ge=0, le=1)

    @model_validator(mode="after")
    def check_grid(self):
        if len(self.initial_grid) != self.rows or any(len(row) != self.cols for row in self.initial_grid):
            raise ValueError("initial_grid dimensions must equal rows × cols")
        if (self.initial_fire_mask is None) == (self.ignition_cell is None):
            raise ValueError("Provide exactly one of initial_fire_mask or ignition_cell")
        if any(cell == "active_fire" for row in self.initial_grid for cell in row):
            raise ValueError("initial_grid must not contain active_fire; supply it via initial_fire_mask or ignition_cell")
        if self.initial_fire_mask is not None:
            if len(self.initial_fire_mask) != self.rows or any(len(row) != self.cols for row in self.initial_fire_mask):
                raise ValueError("initial_fire_mask dimensions must equal rows × cols")
            seeds = [(r,c) for r,row in enumerate(self.initial_fire_mask) for c,on in enumerate(row) if on]
            if not seeds: raise ValueError("initial_fire_mask must contain at least one true cell")
        else:
            r,c = self.ignition_cell.row, self.ignition_cell.col
            if r >= self.rows or c >= self.cols: raise ValueError("ignition_cell is outside the grid")
            seeds = [(r,c)]
        if any(self.initial_grid[r][c] != "unburned" for r,c in seeds):
            raise ValueError("Every initial fire cell must be unburned, not contained or unknown")
        return self

def run_simulation(request: SimulationRequest) -> dict:
    grid = [row[:] for row in request.initial_grid]
    seeds = ([(r,c) for r,row in enumerate(request.initial_fire_mask) for c,on in enumerate(row) if on]
             if request.initial_fire_mask is not None else [(request.ignition_cell.row,request.ignition_cell.col)])
    for r,c in seeds: grid[r][c] = "active_fire"
    rng = random.Random(42)
    incoming = DIRECTIONS[request.wind_direction]
    downwind = (-incoming[0],-incoming[1])
    downwind_norm = math.hypot(*downwind)
    frames = []
    for step in range(request.steps + 1):
        active = [(r,c) for r,row in enumerate(grid) for c,state in enumerate(row) if state == "active_fire"]
        burned = sum(state == "burned" for row in grid for state in row)
        frames.append({"step": step, "elapsed_minutes": step * request.step_minutes,
                       "grid": [row[:] for row in grid], "active_fire_cells": len(active),
                       "burned_area_ha": round(burned * request.cell_size_m**2 / 10000, 4)})
        if step == request.steps: break
        contributions: dict[tuple[int,int], list[float]] = {}
        for r,c in active:
            for dr in (-1,0,1):
                for dc in (-1,0,1):
                    if dr == dc == 0: continue
                    nr,nc = r+dr,c+dc
                    if not (0 <= nr < request.rows and 0 <= nc < request.cols) or grid[nr][nc] != "unburned": continue
                    alignment = (dc*downwind[0]+dr*downwind[1])/(math.hypot(dc,dr)*downwind_norm)
                    wind_factor = max(0.05, 1 + request.wind_influence * request.wind_speed_kmh / 50 * alignment)
                    moisture_factor = 1 - request.moisture_reduction * request.fuel_moisture_pct / 100
                    slope_factor = 1 + request.slope_influence * request.slope_deg / 90
                    diagonal = request.diagonal_factor if dr and dc else 1
                    chance = request.base_spread_chance * FUEL_FACTORS[request.fuel_class] * moisture_factor * wind_factor * slope_factor * diagonal
                    contributions.setdefault((nr,nc), []).append(min(1,max(0,chance)))
        newly_active = set()
        for cell in sorted(contributions):
            chances = contributions[cell]
            combined = 1 - math.prod(1-p for p in chances)
            combined = min(1, combined * (1 + request.active_neighbor_influence * (len(chances)-1)))
            if rng.random() < combined: newly_active.add(cell)
        for r,c in active: grid[r][c] = "burned"
        for r,c in newly_active: grid[r][c] = "active_fire"
    return {"method": "rule_based_simulation", "status": "DEMO", "validated": False,
            "message": "Demonstration approximation; not validated for operational firefighting.",
            "random_seed": 42, "inputs": request.model_dump(), "frames": frames,
            "warnings": ["Scalar slope is a uniform multiplier; no directional uphill model is used.",
                         "Wind direction is where wind comes from; spread is favored downwind.",
                         "Unknown and contained cells block spread. No missing values were filled."]}
