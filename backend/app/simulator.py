"""Deterministic illustrative cellular spread; no calibration or operational validity.

Each burning cell scores its eight neighbors. Fuel, dryness, slope and downwind
alignment raise the score; a fixed coordinate/step hash supplies variation.
Units contain nearby cells by plan-specific placement. No random numbers or sensors.
"""
import math

DIRECTIONS={"N":(0,-1),"NE":(1,-1),"E":(1,0),"SE":(1,1),"S":(0,1),"SW":(-1,1),"W":(-1,0),"NW":(-1,-1)}
FUEL={"grass":1.18,"shrub":1.0,"forest":0.87,"sparse":0.62,"bare":0.15}
PLANS=("Baseline","Risk-based placement","Alternative")

def simulate(inputs,plan="Baseline"):
    if plan not in PLANS: raise ValueError("Unknown plan")
    n=inputs["grid_size"]; steps=inputs["steps"]; units=inputs["units"]
    wind=inputs.get("wind_speed"); moisture=inputs.get("moisture"); slope=inputs.get("slope"); fuel=inputs.get("fuel")
    warnings=["Prototype rule-based simulation is not validated for operational firefighting."]
    if wind is None: wind=0; warnings.append("Wind speed missing; 0 km/h assumed for this run.")
    if moisture is None: moisture=20; warnings.append("Fuel moisture missing; 20% assumed for this run.")
    if slope is None: slope=0; warnings.append("Slope missing; 0° assumed for this run.")
    if fuel not in FUEL: fuel="sparse"; warnings.append("Fuel type missing or unrecognized; sparse fuel assumed.")
    if inputs.get("data_status")=="loaded": warnings.append("Uploaded records are inspected only; no spatial raster was supplied. Grid conditions remain demonstration inputs.")
    dx,dy=DIRECTIONS[inputs["wind_direction"]]
    # Incoming direction is opposite the downwind spread vector.
    dx,dy=-dx,-dy
    cx=cy=n//2
    unknown={(x,y) for y in range(n) for x in range(n) if (x*17+y*31)%53==0}
    active={(cx,cy)}; burned=set(); contained=set(); frames=[]; travel=0.0; containment_step=None
    unit_positions=[]
    for u in range(units):
        angle=2*math.pi*u/max(1,units)
        radius=4 if plan=="Risk-based placement" else 6 if plan=="Baseline" else 5
        shift_x=dx*2 if plan=="Risk-based placement" else 0
        shift_y=dy*2 if plan=="Risk-based placement" else 0
        unit_positions.append((min(n-1,max(0,round(cx+radius*math.cos(angle)+shift_x))),min(n-1,max(0,round(cy+radius*math.sin(angle)+shift_y)))))
    for step in range(steps+1):
        risk=set()
        for x,y in active:
            for ox,oy in DIRECTIONS.values():
                p=(x+ox,y+oy)
                if 0<=p[0]<n and 0<=p[1]<n and p not in unknown|active|burned|contained: risk.add(p)
        cells=[]
        for y in range(n):
            for x in range(n):
                p=(x,y)
                cells.append("unknown" if p in unknown else "active" if p in active else "contained" if p in contained else "burned" if p in burned else "risk" if p in risk else "unburned")
        hectares=(inputs["cell_size_m"]**2)/10000
        frames.append({"step":step,"elapsed_min":step*inputs["interval_min"],"cells":cells,"metrics":{"burned_area_ha":round((len(active)+len(burned))*hectares,2),"active_fire_cells":len(active),"containment_pct":round(100*len(contained)/max(1,n*n-len(unknown)),1),"available_units":units,"resources_used":units,"travel_km":round(travel,2)},"unit_positions":[{"id":i+1,"x":x,"y":y} for i,(x,y) in enumerate(unit_positions)]})
        if step==steps: break
        new=set(); newly_contained=set()
        for x,y in sorted(risk):
            near=min((abs(x-ux)+abs(y-uy) for ux,uy in unit_positions),default=999)
            reach=2 if plan=="Risk-based placement" else 1
            if near<=reach: newly_contained.add((x,y)); continue
            parents=[(px,py) for px,py in active if max(abs(px-x),abs(py-y))==1]
            alignment=max(((x-px)*dx+(y-py)*dy)/2 for px,py in parents)
            score=0.48*FUEL[fuel]+max(0,20-moisture)*0.012+slope*0.003+wind*max(0,alignment)*0.009
            threshold=0.47+((x*37+y*19+step*13)%17)/55
            if score>=threshold: new.add((x,y))
        burned|=active; contained|=newly_contained; active=new
        travel+=units*(0.12 if plan=="Risk-based placement" else 0.18 if plan=="Baseline" else 0.16)
        if not active and containment_step is None: containment_step=step+1
    assumptions=["Synthetic central ignition on a square demonstration grid.","Eight-neighbor spread; fixed coordinate hash, no random seed.","Spread score = 0.48 × fuel multiplier + 0.012 × dryness below 20% + 0.003 × slope degrees + 0.009 × wind speed × downwind alignment; threshold = 0.47 + fixed coordinate hash / 55.","Response units contain neighboring risk cells according to plan placement; no roads, terrain access or resource logistics.","Unknown cells cannot ignite in this demonstration."]
    return {"scenario":"Ridge North Demo","status":"SAMPLE / DEMO","validated":False,"ai_model":"Not connected","plan":plan,"inputs":inputs,"assumptions":assumptions,"warnings":warnings,"frames":frames,"metrics":{**frames[-1]["metrics"],"containment_time_min":containment_step*inputs["interval_min"] if containment_step is not None else None}}

def compare(inputs):
    return {"status":"SAMPLE / DEMO","inputs":inputs,"results":[simulate(inputs,plan) for plan in PLANS]}
