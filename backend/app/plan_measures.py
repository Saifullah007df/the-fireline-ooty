"""Compare modeled containment-cell interventions using one common simulation setup.

No resource dispatch, route travel, or verified containment event is modeled.
"""
from pydantic import BaseModel, ConfigDict, Field, model_validator
from .rule_simulation import IgnitionCell, SimulationRequest, run_simulation

class Plan(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)
    contained_cells: list[IgnitionCell] = Field(default_factory=list)

class PlanComparisonRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    simulation: SimulationRequest
    plans: list[Plan] = Field(min_length=2, max_length=10)

    @model_validator(mode="after")
    def validate_plans(self):
        names = [plan.name.strip() for plan in self.plans]
        if len(names) != len(set(names)):
            raise ValueError("Plan names must be unique")
        ignition = ({(r,c) for r,row in enumerate(self.simulation.initial_fire_mask) for c,on in enumerate(row) if on}
                    if self.simulation.initial_fire_mask is not None else
                    {(self.simulation.ignition_cell.row,self.simulation.ignition_cell.col)})
        for plan in self.plans:
            points = [(cell.row,cell.col) for cell in plan.contained_cells]
            if len(points) != len(set(points)):
                raise ValueError(f"Plan {plan.name}: contained_cells has duplicates")
            for row,col in points:
                if row >= self.simulation.rows or col >= self.simulation.cols:
                    raise ValueError(f"Plan {plan.name}: contained cell outside grid")
                if (row,col) in ignition or self.simulation.initial_grid[row][col] != "unburned":
                    raise ValueError(f"Plan {plan.name}: contained cells must be initially unburned and not ignition cells")
        return self

def compare_plans(request: PlanComparisonRequest) -> dict:
    results=[]
    common=request.simulation
    for plan in request.plans:
        grid=[row[:] for row in common.initial_grid]
        for cell in plan.contained_cells: grid[cell.row][cell.col]="contained"
        plan_input=common.model_copy(update={"initial_grid":grid})
        simulation=run_simulation(plan_input)
        area_per_cell=common.cell_size_m**2/10000
        series=[]
        for frame in simulation["frames"]:
            affected=sum(cell in ("active_fire","burned") for row in frame["grid"] for cell in row)
            series.append({"step":frame["step"],"elapsed_minutes":frame["elapsed_minutes"],
                           "burned_area_ha":round(affected*area_per_cell,4),
                           "active_fire_cells":frame["active_fire_cells"]})
        peak=max(series,key=lambda item:item["active_fire_cells"])
        final=series[-1]
        results.append({"plan":plan.name,"modeled_contained_cells":[cell.model_dump() for cell in plan.contained_cells],
                        "burned_area_over_time":series,"burned_area_end_ha":final["burned_area_ha"],
                        "peak_active_fire_cells":peak["active_fire_cells"],"peak_active_step":peak["step"],
                        "end_status":"still active at the horizon" if final["active_fire_cells"] else "stopped",
                        "containment_time_minutes":None,"containment_time_status":"not calculated",
                        "resources_used":None,"resources_used_status":"not available",
                        "travel_distance_km":None,"travel_distance_status":"not available",
                        "warnings":simulation["warnings"]})
    return {"method":"rule_based_simulation","status":"DEMO","validated":False,
            "message":"Rule-based simulation outputs for comparison only; not operational recommendations.",
            "random_seed":42,"common_inputs":common.model_dump(),
            "notes":["Plans differ only by explicitly supplied contained-cell interventions.",
                     "The simulator does not establish a containment event, crew use, or route travel.",
                     "No best plan is recommended from a single metric."],"results":results}
