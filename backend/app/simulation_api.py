"""Independent rule-based simulation route."""
from fastapi import APIRouter, HTTPException
from .rule_simulation import SimulationRequest, run_simulation
from .plan_measures import PlanComparisonRequest, compare_plans
from .simulation_reports import SimulationReportCreate, save_simulation_report, list_simulation_reports, get_simulation_report

router = APIRouter(prefix="/api/v1/simulation", tags=["Rule-based simulation"])

@router.post("/run")
def run(request: SimulationRequest):
    return run_simulation(request)

@router.post("/compare")
def compare(request: PlanComparisonRequest):
    return compare_plans(request)

@router.post("/reports",status_code=201)
def create_report(payload:SimulationReportCreate):
    return save_simulation_report(payload)

@router.get("/reports")
def reports():
    return list_simulation_reports()

@router.get("/reports/{report_id}")
def report(report_id:str):
    saved=get_simulation_report(report_id)
    if saved is None: raise HTTPException(404,"Simulation report not found")
    return saved
