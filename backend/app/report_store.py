import json, uuid
from pathlib import Path
from datetime import datetime, timezone
STORE=Path(__file__).resolve().parents[2]/"data"/"reports"
STORE.mkdir(parents=True,exist_ok=True)

def save_report(result):
    report={**result,"id":result.get("id") or str(uuid.uuid4()),"timestamp":datetime.now(timezone.utc).isoformat()}
    (STORE/f"{report['id']}.json").write_text(json.dumps(report),encoding="utf-8")
    return report

def list_reports():
    results=[]
    for path in STORE.glob("*.json"):
        try:
            doc=json.loads(path.read_text(encoding="utf-8"))
            results.append({k:doc[k] for k in ("id","timestamp","plan","metrics","status")})
        except (ValueError,KeyError): continue
    return sorted(results,key=lambda x:x["timestamp"],reverse=True)

def get_report(report_id):
    try: uuid.UUID(report_id)
    except ValueError: return None
    path=STORE/f"{report_id}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
