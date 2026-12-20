import React,{useState,useEffect} from 'react';

export default function VersionedReportDetails({report,Stat}){
 const [step,setStep]=useState(report.response.frames.length-1);
 useEffect(()=>setStep(report.response.frames.length-1),[report.id]);
 const response=report.response,frame=response.frames[step],final=response.frames.at(-1);
 return <><h2>Rule-based simulation report <span className="badge">DEMO</span></h2>
  <p>ID: <code>{report.id}</code><br/>Saved: {new Date(report.timestamp).toLocaleString()}<br/>Run mode: {report.run_mode}<br/>Method: {report.method}</p>
  <div className="cards"><Stat label="Final burned area" value={`${final.burned_area_ha} ha`}/><Stat label="Final active cells" value={final.active_fire_cells}/><Stat label="Steps returned" value={response.frames.length-1}/><Stat label="Seed" value={response.random_seed}/></div>
  <h3>Saved outputs</h3><label>View step <select value={step} onChange={e=>setStep(+e.target.value)}>{response.frames.map(item=><option key={item.step} value={item.step}>Step {item.step} · {item.elapsed_minutes} min</option>)}</select></label>
  <p>Step {step}: {frame.active_fire_cells} active-fire cells; {frame.burned_area_ha} ha burned.</p>
  <div className="map report-map" style={{gridTemplateColumns:`repeat(${report.request.cols},1fr)`}}>{frame.grid.flat().map((state,index)=><span key={index} className={state} title={`Row ${Math.floor(index/report.request.cols)+1}, Col ${index%report.request.cols+1}: ${state}`}/>)}</div>
  <h3>Saved request inputs</h3><pre>{JSON.stringify(report.request,null,2)}</pre>
  <h3>Warnings</h3><ul>{response.warnings.map(warning=><li key={warning}>{warning}</li>)}</ul><p>{response.message}</p>
 </>;
}
