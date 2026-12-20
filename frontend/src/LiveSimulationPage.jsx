import React,{useState,useEffect,useRef} from 'react';
import {api} from './api';
import {buildLiveSimulationRequest} from './liveSimulationAdapter';

const LABELS={unknown:'Unknown data',unburned:'Unburned',active_fire:'Active fire',burned:'Burned',contained:'Contained'};

export default function LiveSimulationPage({sourceRun,sampleRun,inputs,simulation,setSimulation,step,setStep,savedId,setSavedId,runMode,setRunMode,Title,Inputs,Stat,Notice}){
 const [playing,setPlaying]=useState(false),[loading,setLoading]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState(null),[conditions,setConditions]=useState(()=>simulation?{...inputs,grid_size:simulation.inputs.rows,cell_size_m:simulation.inputs.cell_size_m,interval_min:simulation.inputs.step_minutes,steps:simulation.inputs.steps,wind_direction:simulation.inputs.wind_direction,wind_speed:simulation.inputs.wind_speed_kmh,moisture:simulation.inputs.fuel_moisture_pct,slope:simulation.inputs.slope_deg,fuel:simulation.inputs.fuel_class}:null);
 const requestNumber=useRef(0);
 useEffect(()=>{if(sourceRun?.inputs&&!simulation)setConditions({...sourceRun.inputs})},[sourceRun?.id]);
 useEffect(()=>{if(!playing||!simulation)return;const timer=setInterval(()=>setStep(current=>Math.min(current+1,simulation.frames.length-1)),750);return()=>clearInterval(timer)},[playing,simulation,setStep]);
 useEffect(()=>{if(simulation&&step>=simulation.frames.length-1)setPlaying(false)},[simulation,step]);
 async function start(demo){
  const token=++requestNumber.current;setPlaying(false);setLoading(true);setError('');setSimulation(null);setSavedId(null);setStep(0);setSelected(null);
  try{
   const source=demo?sampleRun:sourceRun;
   const selectedConditions=demo?sampleRun?.inputs:(conditions||sourceRun?.inputs||inputs);
   const payload=buildLiveSimulationRequest(source,selectedConditions);
   const result=await api.runSimulation(payload);
   if(token===requestNumber.current){setSimulation(result);setRunMode(demo?'sample':'custom');if(demo)setConditions({...sampleRun.inputs})}
  }catch(e){if(token===requestNumber.current)setError(e.message)}
  finally{if(token===requestNumber.current)setLoading(false)}
 }
 async function saveCompleted(){
  if(!simulation||saving||savedId)return;
  setPlaying(false);setStep(simulation.frames.length-1);setSaving(true);setError('');
  try{const saved=await api.saveSimulationReport({run_mode:runMode,request:simulation.inputs,response:simulation});setSavedId(saved.id)}
  catch(e){setError(e.message)}finally{setSaving(false)}
 }
 const frame=simulation?.frames[step];
 const end=simulation?.frames.at(-1);
 const endStatus=end?(end.active_fire_cells===0?'Stopped':'Still active at the horizon'):null;
 return <>
  <Title title="Live simulation" subtitle="Rule-based simulation · synthetic demo grid · no AI model"/>
  <div className="toolbar"><button onClick={()=>start(true)} disabled={loading||saving}>Run demo</button><button onClick={()=>start(false)} disabled={loading||saving}>Start new run</button><button onClick={()=>{setPlaying(false);setStep(0)}} disabled={!simulation}>Reset</button><button onClick={()=>{setPlaying(false);setStep(s=>Math.max(0,s-1))}} disabled={!simulation}>Step back</button><button className="primary" onClick={()=>setPlaying(p=>!p)} disabled={!simulation||step>=simulation.frames.length-1}>{playing?'Pause':'Play'}</button><button onClick={()=>{setPlaying(false);setStep(s=>Math.min(simulation.frames.length-1,s+1))}} disabled={!simulation}>Step forward</button><button onClick={saveCompleted} disabled={!simulation||loading||saving||!!savedId}>{saving?'Saving…':savedId?'Saved to Reports':'Complete & save run'}</button></div>
  <div className="panel live-input-panel"><h2>Rule-based simulation inputs</h2><Inputs value={conditions||sourceRun?.inputs||inputs} onChange={setConditions}/><p>Wind speed and direction, fuel class, fuel moisture, and scalar slope apply only when you start a rule-based simulation run. Start new run uses these inputs and the selected run’s Step 0 grid. Run demo uses the documented sample run. Changes do not alter frames already returned by the API. Available units are shown here for the demo but are not modeled by this simulation API.</p><p className="input-separation-note"><strong>Separate from AI Forecast:</strong> These scalar controls do not change or feed the trained model. AI Forecast requires its own 12 spatial input grids.</p></div>
  {loading&&<div className="panel" role="status">Running rule-based simulation…</div>}
  {error&&<div className="error" role="alert">{error}</div>}
  {!loading&&!error&&!simulation&&<div className="panel">No v1 simulation loaded. Select Run demo or Start new run. A compatible initial grid and all environmental inputs are required.</div>}
  {simulation&&frame&&<><div className="panel"><b>RULE-BASED SIMULATION · {simulation.status}</b> · Fixed seed {simulation.random_seed} · Step {step} of {simulation.frames.length-1} · Elapsed {frame.elapsed_minutes} min · Run mode: {runMode}{savedId?` · Saved report ${savedId}`:''}</div>
   <div className="cards"><Stat label="Burned area · DEMO" value={`${frame.burned_area_ha} ha`}/><Stat label="Active fire cells" value={frame.active_fire_cells}/><Stat label="End status (final frame)" value={endStatus}/><Stat label="Current step" value={`${step} / ${simulation.frames.length-1}`}/></div>
   <div className="gridwrap"><div className="map" style={{gridTemplateColumns:`repeat(${simulation.inputs.cols},1fr)`}}>{frame.grid.flat().map((state,index)=><button key={index} className={`${state} ${selected===index?'selected':''}`} title={`Row ${Math.floor(index/simulation.inputs.cols)+1}, Col ${index%simulation.inputs.cols+1}: ${LABELS[state]}`} aria-label={`${LABELS[state]} at row ${Math.floor(index/simulation.inputs.cols)+1}, column ${index%simulation.inputs.cols+1}`} onClick={()=>setSelected(index)}/>)}</div><div className="panel side"><h2>Map legend</h2>{Object.entries(LABELS).map(([state,label])=><div className="legend" key={state}><i className={state}/>{label}</div>)}<hr/><h2>Selected cell</h2>{selected==null?<p>Select a grid cell.</p>:<p>Row {Math.floor(selected/simulation.inputs.cols)+1}, Col {selected%simulation.inputs.cols+1}: <b>{LABELS[frame.grid[Math.floor(selected/simulation.inputs.cols)][selected%simulation.inputs.cols]]}</b></p>}<p>Fuel: {simulation.inputs.fuel_class}<br/>Moisture: {simulation.inputs.fuel_moisture_pct}%<br/>Slope: {simulation.inputs.slope_deg}° (uniform)<br/>Wind from {simulation.inputs.wind_direction}: {simulation.inputs.wind_speed_kmh} km/h</p></div></div>
   <div className="panel">Step {step} / {simulation.frames.length-1} · Elapsed {frame.elapsed_minutes} min <input aria-label="Simulation step" type="range" min="0" max={simulation.frames.length-1} value={step} onChange={e=>{setPlaying(false);setStep(+e.target.value)}}/></div>
   <Notice>{simulation.message} {simulation.warnings.join(' ')}</Notice></>}
 </>;
}
