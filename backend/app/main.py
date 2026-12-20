from pathlib import Path
from typing import Literal
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field, ValidationError
from .dataset_service import inspect_bytes, example_dataset
from .simulator import simulate, compare
from .report_store import save_report, list_reports, get_report
from .forecast import forecast_service
from .api_v1 import router as api_v1_router
from .simulation_api import router as simulation_router
from .config import allowed_origins

app=FastAPI(title="The Fireline API")
app.add_middleware(CORSMiddleware,allow_origins=allowed_origins(),allow_methods=["*"],allow_headers=["*"])
app.include_router(api_v1_router)
app.include_router(simulation_router)
UPLOADS=Path(__file__).resolve().parents[2]/"data"/"uploads"
UPLOADS.mkdir(parents=True,exist_ok=True)

class Inputs(BaseModel):
    grid_size:int=Field(24,ge=12,le=48)
    cell_size_m:int=Field(100,ge=25,le=500)
    interval_min:int=Field(10,ge=1,le=60)
    steps:int=Field(12,ge=1,le=48)
    wind_direction:str=Field("W",pattern="^(N|NE|E|SE|S|SW|W|NW)$")
    wind_speed:float|None=Field(22,ge=0,le=150)
    moisture:float|None=Field(12,ge=0,le=100)
    slope:float|None=Field(18,ge=0,le=90)
    fuel:Literal["grass","shrub","forest","sparse","bare"]|None="shrub"
    units:int=Field(6,ge=0,le=30)
    data_status:str="sample"

class RunRequest(BaseModel):
    inputs:Inputs
    plan:str=Field("Baseline",pattern="^(Baseline|Risk-based placement|Alternative)$")
    save:bool=False

class ForecastRequest(BaseModel):
    inputs:Inputs
    frame:dict
    step:int=Field(ge=0,le=48)
    plan:str=Field("Baseline",pattern="^(Baseline|Risk-based placement|Alternative)$")

@app.get("/",include_in_schema=False)
def home(): return RedirectResponse("http://localhost:5173/")
@app.get("/health")
def health(): return {"status":"ok","method":"Rule-based demonstration","ai_model":"Not connected"}
@app.get("/datasets/example")
def example(): return example_dataset()
@app.post("/datasets/inspect")
async def inspect(file:UploadFile=File(...)):
    raw=await file.read(); result=inspect_bytes(file.filename or "upload",raw)
    import uuid
    (UPLOADS/f"{uuid.uuid4().hex}{Path(result['filename']).suffix}").write_bytes(raw)
    return result
@app.post("/runs")
def run(request:RunRequest):
    import uuid
    result={**simulate(request.inputs.model_dump(),request.plan),"id":str(uuid.uuid4())}
    return save_report(result) if request.save else result
@app.post("/reports")
def save_existing_run(result:dict):
    import uuid
    try:
        uuid.UUID(result["id"])
        if len(result["frames"])!=result["inputs"]["steps"]+1: raise ValueError()
        if result["status"]!="SAMPLE / DEMO": raise ValueError()
        expected=simulate(Inputs.model_validate(result["inputs"]).model_dump(),result["plan"])
        if result["frames"]!=expected["frames"] or result["metrics"]!=expected["metrics"]: raise ValueError()
    except (KeyError,TypeError,ValueError,ValidationError): raise HTTPException(422,"Invalid demonstration run")
    if get_report(result["id"]): raise HTTPException(409,"Run already saved")
    return save_report(result)
@app.post("/compare")
def compare_plans(inputs:Inputs): return compare(inputs.model_dump())
@app.post("/forecast")
def forecast(request:ForecastRequest):
    try: return forecast_service.forecast(request.inputs.model_dump(),request.frame,request.step,request.plan)
    except (ValueError,KeyError,TypeError) as exc: raise HTTPException(422,f"Invalid forecast state: {exc}")
@app.post("/compare-forecasts")
def compare_forecasts(request:ForecastRequest):
    from .simulator import PLANS
    try:
        return {"status":"DEMO / EXPERIMENTAL","source_step":request.step,"results":[{"plan":plan,"forecast":forecast_service.forecast(request.inputs.model_dump(),request.frame,request.step,plan)} for plan in PLANS]}
    except (ValueError,KeyError,TypeError) as exc: raise HTTPException(422,f"Invalid comparison state: {exc}")
@app.get("/reports")
def reports(): return list_reports()
@app.get("/reports/{report_id}")
def report(report_id:str):
    found=get_report(report_id)
    if found is None: raise HTTPException(404,"Report not found")
    return found
