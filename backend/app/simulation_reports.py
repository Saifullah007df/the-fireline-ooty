"""Persistent v1 simulation reports. Legacy JSON reports stay at the parent level."""
import json
import os
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from .rule_simulation import CellState, SimulationRequest, run_simulation
from .report_store import STORE

V1_STORE=STORE/"v1_simulation"
V1_STORE.mkdir(parents=True,exist_ok=True)

class SimulationFrame(BaseModel):
    model_config=ConfigDict(extra="forbid")
    step:int=Field(ge=0)
    elapsed_minutes:int=Field(ge=0)
    grid:list[list[CellState]]
    active_fire_cells:int=Field(ge=0)
    burned_area_ha:float=Field(ge=0)

class SimulationResponse(BaseModel):
    model_config=ConfigDict(extra="forbid")
    method:Literal["rule_based_simulation"]
    status:Literal["DEMO"]
    validated:Literal[False]
    message:str
    random_seed:Literal[42]
    inputs:SimulationRequest
    frames:list[SimulationFrame]=Field(min_length=2,max_length=49)
    warnings:list[str]

class SimulationReportCreate(BaseModel):
    model_config=ConfigDict(extra="forbid")
    run_mode:Literal["sample","custom"]
    request:SimulationRequest
    response:SimulationResponse

def save_simulation_report(payload:SimulationReportCreate)->dict:
    actual_request=payload.request.model_dump()
    actual_response=payload.response.model_dump()
    if actual_response!=run_simulation(payload.request):
        raise HTTPException(422,"Simulation response does not match the supplied request and seed; run the simulator again.")
    report={"id":str(uuid.uuid4()),"timestamp":datetime.now(timezone.utc).isoformat(),
            "run_mode":payload.run_mode,"method":"rule_based_simulation",
            "request":actual_request,"response":actual_response}
    # Atomic local write avoids exposing a partial report after a restart.
    with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",dir=V1_STORE,prefix=".pending-",delete=False) as handle:
        pending=Path(handle.name)
        json.dump(report,handle)
        handle.flush();os.fsync(handle.fileno())
    os.replace(pending,V1_STORE/f"{report['id']}.json")
    return report

def _summary(report:dict)->dict:
    final=report["response"]["frames"][-1]
    return {"id":report["id"],"timestamp":report["timestamp"],"run_mode":report["run_mode"],
            "method":report["method"],"status":report["response"]["status"],
            "final_step":final["step"],"burned_area_ha":final["burned_area_ha"],
            "active_fire_cells":final["active_fire_cells"]}

def list_simulation_reports()->list[dict]:
    summaries=[]
    for path in V1_STORE.glob("*.json"):
        try: summaries.append(_summary(json.loads(path.read_text(encoding="utf-8"))))
        except (ValueError,KeyError,IndexError): continue
    return sorted(summaries,key=lambda report:report["timestamp"],reverse=True)

def get_simulation_report(report_id:str)->dict|None:
    try: uuid.UUID(report_id)
    except ValueError: return None
    path=V1_STORE/f"{report_id}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
