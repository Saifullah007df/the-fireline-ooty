"""Forecast service interface and rule-based implementation.

Risk scores are uncalibrated heuristic indices, not observed probabilities.
An ML implementation may replace RuleBasedForecastService after labelled evaluation.
"""
from datetime import datetime, timezone
from .simulator import DIRECTIONS, FUEL

HORIZONS=(1,3,6,12)
METHOD="Rule-based forecast — no trained AI model"

class ForecastService:
    def forecast(self, inputs, frame, step, plan, horizons=HORIZONS): raise NotImplementedError

class RuleBasedForecastService(ForecastService):
    def forecast(self, inputs, frame, step, plan, horizons=HORIZONS):
        n=inputs["grid_size"]
        if len(frame["cells"])!=n*n: raise ValueError("Grid does not match grid size")
        cells=frame["cells"]
        active={divmod(i,n)[::-1] for i,v in enumerate(cells) if v=="active"}
        burned={divmod(i,n)[::-1] for i,v in enumerate(cells) if v=="burned"}
        contained={divmod(i,n)[::-1] for i,v in enumerate(cells) if v=="contained"}
        unknown={divmod(i,n)[::-1] for i,v in enumerate(cells) if v=="unknown"}
        initial=active|burned
        warnings=["Synthetic grid and heuristic risk scores; not validated for operational firefighting."]
        wind=inputs.get("wind_speed"); moisture=inputs.get("moisture"); slope=inputs.get("slope"); fuel=inputs.get("fuel")
        if wind is None: wind=0; warnings.append("Wind speed missing; 0 km/h assumption used, not a sensor reading.")
        if moisture is None: moisture=20; warnings.append("Moisture missing; 20% assumption used, not a sensor reading.")
        if slope is None: slope=0; warnings.append("Slope missing; 0° assumption used, not a terrain measurement.")
        if fuel not in FUEL: fuel="sparse"; warnings.append("Fuel missing or unrecognized; sparse fuel assumption used.")
        if inputs.get("data_status")=="loaded": warnings.append("Uploaded rows are not a spatial grid; forecast uses the current synthetic grid.")
        incoming=DIRECTIONS[inputs["wind_direction"]]; dx,dy=-incoming[0],-incoming[1]
        units=[(u["x"],u["y"]) for u in frame["unit_positions"]]
        outputs={}; scores={}
        for offset in range(1,max(horizons)+1):
            risk=set()
            for x,y in active:
                for ox,oy in DIRECTIONS.values():
                    p=(x+ox,y+oy)
                    if 0<=p[0]<n and 0<=p[1]<n and p not in unknown|active|burned|contained:risk.add(p)
            new=set(); blocked=set()
            for x,y in sorted(risk):
                near=min((abs(x-ux)+abs(y-uy) for ux,uy in units),default=999)
                if near<=(2 if plan=="Risk-based placement" else 1):blocked.add((x,y));continue
                alignment=max(((x-px)*dx+(y-py)*dy)/2 for px,py in active if max(abs(px-x),abs(py-y))==1)
                score=0.48*FUEL[fuel]+max(0,20-moisture)*0.012+slope*0.003+wind*max(0,alignment)*0.009
                threshold=0.47+((x*37+y*19+(step+offset-1)*13)%17)/55
                if score>=threshold:
                    new.add((x,y))
                    # A bounded display score; not a statistical probability.
                    scores[(x,y)]=round(min(1,max(0,(score-threshold+0.2)/0.6)),2)
            burned|=active; active=new; contained|=blocked
            if offset in horizons:
                predicted=active|burned-initial
                outputs[offset]={"horizon":offset,"elapsed_min":offset*inputs["interval_min"],"predicted_cells":[{"x":x,"y":y,"index":y*n+x,"risk_score":scores.get((x,y),0.5)} for x,y in sorted(predicted-initial)],"active_cells":len(active),"new_burned_area_ha":round(len(predicted-initial)*inputs["cell_size_m"]**2/10000,2)}
        return {"method":METHOD,"status":"DEMO / EXPERIMENTAL","ai_model":"Not connected","timestamp":datetime.now(timezone.utc).isoformat(),"source_step":step,"inputs":inputs,"plan":plan,"current_state":frame,"warnings":warnings,"assumptions":["Forecast starts from the selected current grid frame.","Same deterministic eight-neighbor spread score and response-unit placement as the demonstration simulator.","Risk scores are uncalibrated heuristic indices, not probabilities."],"horizons":[outputs[h] for h in horizons]}

forecast_service=RuleBasedForecastService()
