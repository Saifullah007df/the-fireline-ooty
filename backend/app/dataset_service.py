import csv, io, json
from pathlib import Path
from fastapi import HTTPException

MAPPINGS={"fuel":["fuel","fuel_type"],"moisture":["moisture","fuel_moisture"],"slope":["slope"],"wind":["wind","wind_speed"],"location":["location","latitude","lat"],"time":["time","timestamp","date"]}
EXAMPLE=[{"fuel":"shrub","moisture":12,"slope":18,"wind_speed":22,"location":"DEMO cell A","time":"DEMO step 0"},{"fuel":"grass","moisture":18,"slope":8,"wind_speed":20,"location":"DEMO cell B","time":"DEMO step 0"}]

def describe(name,rows,sample=False):
    if not isinstance(rows,list) or not rows or not all(isinstance(r,dict) for r in rows): raise HTTPException(422,"Expected a nonempty array of objects or CSV records.")
    columns=list(dict.fromkeys(k for row in rows for k in row))
    if not columns or all(not any(v not in (None,"") for v in row.values()) for row in rows): raise HTTPException(422,"Dataset has no usable values.")
    fields=[]
    for key in columns:
        values=[r.get(key) for r in rows if r.get(key) not in (None,"")]
        try: numeric=bool(values) and all(float(v)==float(v) for v in values)
        except (ValueError,TypeError): numeric=False
        fields.append({"name":key,"type":"numeric" if numeric else "text","missing":len(rows)-len(values),"total":len(rows),"suggested_mapping":next((t for t,aliases in MAPPINGS.items() if key.lower() in aliases),"")})
    targets=[c for c in columns if c.lower() in ("target","label","observed_spread","observed_ignition")]
    mapped={f["suggested_mapping"] for f in fields if f["suggested_mapping"]}
    support="Fields can inform aggregate forecast inputs, but rows have no spatial grid alignment; forecast uses the current synthetic grid." if {"fuel","moisture","slope","wind"}<=mapped else "Missing some fuel, moisture, slope or wind fields. The current demo inputs remain the forecast source."
    return {"filename":name,"rows":len(rows),"fields":fields,"sample_rows":rows[:5],"target_labels":targets,"forecast_support":support,"training_assessment":"Candidate outcome label found; observed future burn cells, temporal ordering, event separation, and sufficient examples still require review." if targets else "No observed future burn/no-burn label detected. Training requires labelled historical outcomes, representative coverage, and leakage-aware validation.","data_status":"sample" if sample else "loaded"}

def inspect_bytes(name,raw):
    suffix=Path(name).suffix.lower()
    if suffix not in (".csv",".json"): raise HTTPException(415,"Unsupported format. Upload CSV or JSON.")
    if not raw or not raw.strip(): raise HTTPException(422,"File is empty.")
    if len(raw)>5_000_000: raise HTTPException(413,"File exceeds the 5 MB local demo limit.")
    try: content=raw.decode("utf-8-sig")
    except UnicodeDecodeError: raise HTTPException(422,"File must be UTF-8 text.")
    try:
        if suffix==".csv":
            reader=csv.DictReader(io.StringIO(content,newline=""),strict=True)
            if not reader.fieldnames or any(not x for x in reader.fieldnames): raise ValueError("CSV needs named columns.")
            rows=list(reader)
            if any(None in r for r in rows): raise ValueError("A CSV row has more values than headers.")
        else:
            parsed=json.loads(content)
            rows=parsed if isinstance(parsed,list) else parsed.get("rows") if isinstance(parsed,dict) else None
    except (ValueError,csv.Error) as exc: raise HTTPException(422,f"Malformed {suffix[1:].upper()} file: {exc}")
    return describe(Path(name).name,rows)

def example_dataset(): return describe("fireline-example.json",EXAMPLE,True)
