import React,{useEffect,useRef,useState} from 'react';
import {api} from './api';

function validateDocument(value,features,size){
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('JSON must be an object with observed_at, grid_size, and grids.');
 if(!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(value.observed_at||'')||Number.isNaN(Date.parse(value.observed_at)))throw new Error('observed_at must be an ISO 8601 timestamp with a time zone.');
 if(Date.parse(value.observed_at)===0)throw new Error('observed_at is the Unix epoch placeholder, not a verified observation time. The sample dataset has no calendar date.');
 if(value.grid_size!==size)throw new Error(`grid_size must be ${size}.`);
 if(!value.grids||typeof value.grids!=='object'||Array.isArray(value.grids))throw new Error('grids must be an object containing all named feature grids.');
 const missing=features.filter(name=>!(name in value.grids));
 const extra=Object.keys(value.grids).filter(name=>!features.includes(name));
 if(missing.length||extra.length)throw new Error(`Feature grids mismatch. Missing: ${missing.join(', ')||'none'}; unexpected: ${extra.join(', ')||'none'}.`);
 for(const name of features){
  const grid=value.grids[name];
  if(!Array.isArray(grid)||grid.length!==size||grid.some(row=>!Array.isArray(row)||row.length!==size))throw new Error(`${name} must have ${size} rows of ${size} values.`);
  if(!grid.some(row=>row.some(Number.isFinite)))throw new Error(`${name} has no finite values; provide actual input data.`);
  if(grid.some(row=>row.some(cell=>cell!==null&&(typeof cell!=='number'||!Number.isFinite(cell)))))throw new Error(`${name} must contain numbers or null for missing values.`);
 }
 return {observed_at:value.observed_at,grid_size:value.grid_size,grids:value.grids};
}

function observedTimeLabel(value){
 return Date.parse(value)===0?'Unavailable (Unix epoch placeholder; verify the source time)':new Date(value).toLocaleString();
}

function validResult(result){
 const n=result?.grid_size;
 if(!Number.isInteger(n)||n!==64||!Number.isFinite(result.threshold)||result.threshold<0||result.threshold>1)return false;
 if(!result.model_name||!result.model_version||!Number.isFinite(result.forecast_horizon_hours)||!Number.isFinite(result.cell_size_km)||!result.dataset||!Array.isArray(result.warnings))return false;
 if(!Number.isFinite(Date.parse(result.observed_at))||!Number.isFinite(Date.parse(result.generated_at)))return false;
 return [result.score_grid,result.fire_mask].every(grid=>Array.isArray(grid)&&grid.length===n&&grid.every(row=>Array.isArray(row)&&row.length===n))
  &&result.score_grid.every(row=>row.every(value=>Number.isFinite(value)&&value>=0&&value<=1))
  &&result.fire_mask.every(row=>row.every(value=>value===0||value===1));
}

function scoreColor(score){
 const low=[232,241,220],middle=[230,180,71],high=[199,75,37];
 const start=score<0.5?low:middle,end=score<0.5?middle:high,blend=score<0.5?score*2:(score-0.5)*2;
 return start.map((value,index)=>Math.round(value+(end[index]-value)*blend));
}

function ScoreMaps({result}){
 const scoreRef=useRef(null),maskRef=useRef(null);
 const [hovered,setHovered]=useState(null),[selected,setSelected]=useState(null);
 const n=result.grid_size;
 useEffect(()=>{
  setHovered(null);setSelected(null);
  for(const [ref,mask] of [[scoreRef,false],[maskRef,true]]){
   const context=ref.current?.getContext('2d');
   if(!context)continue;
   const pixels=context.createImageData(n,n);
   for(let row=0;row<n;row++)for(let col=0;col<n;col++){
    const index=(row*n+col)*4;
    const color=mask?(result.fire_mask[row][col]?[243,107,33]:[231,238,228]):scoreColor(result.score_grid[row][col]);
    pixels.data.set([...color,255],index);
   }
   context.putImageData(pixels,0,0);
  }
 },[result,n]);
 function cellAt(event){
  const rect=event.currentTarget.getBoundingClientRect();
  if(!rect.width||!rect.height)return null;
  return {row:Math.min(n-1,Math.max(0,Math.floor((event.clientY-rect.top)/rect.height*n))),col:Math.min(n-1,Math.max(0,Math.floor((event.clientX-rect.left)/rect.width*n)))};
 }
 function hover(event){const cell=cellAt(event);setHovered(current=>current?.row===cell?.row&&current?.col===cell?.col?current:cell)}
 function select(event){setSelected(cellAt(event))}
 function mapCanvas(ref,label){return <canvas ref={ref} width={n} height={n} className="ai-map-canvas" onMouseMove={hover} onMouseLeave={()=>setHovered(null)} onClick={select} aria-label={label}/>}
 const count=result.fire_mask.reduce((sum,row)=>sum+row.reduce((total,value)=>total+value,0),0);
 const cell=hovered||selected,score=cell?result.score_grid[cell.row][cell.col]:null,mask=cell?result.fire_mask[cell.row][cell.col]:null;
 return <section className="ai-results" aria-label="AI forecast results">
  <div className="panel ai-result-head"><div><h2>AI forecast results <span className="badge">EXPERIMENTAL</span></h2><p>Observation time: {observedTimeLabel(result.observed_at)} · generated {new Date(result.generated_at).toLocaleString()}</p>{Date.parse(result.observed_at)===0&&<p className="input-separation-note" role="alert">The observation time is an unverified epoch placeholder. No calendar observation date is available.</p>}</div><div className="ai-summary"><div><span>Predicted-fire cells</span><strong>{count}</strong></div><div><span>Saved threshold</span><strong>{result.threshold.toFixed(2)}</strong></div><div><span>Model</span><strong>{result.model_name} v{result.model_version}</strong></div><div><span>Forecast horizon</span><strong>{result.forecast_horizon_hours} hours</strong></div></div></div>
  <div className="ai-map-panels">
   <section className="panel ai-map-panel"><h3>Uncalibrated score grid</h3><p>Higher scores indicate more model support for predicted fire.</p><div className="ai-map-frame">{mapCanvas(scoreRef,'Uncalibrated score grid; select a cell for details')}</div><div className="ai-score-legend"><div className="ai-score-gradient"><span className="ai-score-marker" style={{left:`${result.threshold*100}%`}}/></div><div className="ai-score-labels"><span>0 · lower</span><span>1 · higher</span></div><p>Marker: saved threshold {result.threshold.toFixed(2)}</p></div></section>
   <section className="panel ai-map-panel"><h3>Thresholded fire mask</h3><p>Cells at or above the saved threshold are marked in orange.</p><div className="ai-map-frame">{mapCanvas(maskRef,'Thresholded fire mask; select a cell for details')}</div><div className="ai-mask-legend"><span><i className="ai-mask-zero"/>0 = not predicted</span><span><i className="ai-mask-one"/>1 = predicted</span></div></section>
  </div>
  <div className="panel ai-cell-details" aria-live="polite"><h3>Selected cell</h3>{cell?<p>Row {cell.row+1}, column {cell.col+1} · uncalibrated score <strong>{score.toFixed(4)}</strong> · threshold result <strong>{mask} = {mask?'predicted':'not predicted'}</strong></p>:<p>Hover over or select a cell in either map to inspect it.</p>}</div>
  <div className="panel ai-result-notes"><p><strong>Source dataset:</strong> {result.dataset} · {result.cell_size_km} km grid cells</p><p><strong>Limitation:</strong> Not validated for Ooty/Nilgiris or operational firefighting. Scores are uncalibrated and are not probabilities.</p>{result.warnings.length>0&&<><h3>Model warnings</h3><ul>{result.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul></>}</div>
 </section>;
}

function InputGuide({features,size,payload}){
 if(!Array.isArray(features)||!Number.isInteger(size))return <section className="panel ai-input-guide"><h2>AI grid requirements</h2><p>Required feature names and grid dimensions will appear when the backend reports a loaded model. No forecast can be submitted without them.</p></section>;
 return <section className="panel ai-input-guide" aria-label="AI forecast input requirements">
  <h2>AI model inputs · {features.length} spatial grids</h2>
  <p>Each named feature is a separate {size}×{size} grid. A single wind-speed, fuel, or moisture value from Live Simulation cannot be turned into one of these grids. The AI request uses only the uploaded JSON file.</p>
  <p>Feature names and order come from the loaded model metadata. Descriptions and units are not supplied there, so they are not assumed here.</p>
  <ol className="ai-input-grid-list">{features.map(name=>{
   const values=payload?.grids?.[name];
   const missing=values?values.reduce((count,row)=>count+row.filter(value=>value===null).length,0):null;
   return <li key={name}><strong>{name}</strong><span>{values?`Validated ${size}×${size} · ${missing} null cells`:`Required · ${size}×${size}`}</span></li>;
  })}</ol>
  <p><strong>Observation time:</strong> {payload?`${observedTimeLabel(payload.observed_at)} (supplied by file; source not independently verified)`:'Required in JSON; no sample calendar date is available.'}</p>
  <p className="input-separation-note">The built-in example dataset records “DEMO step 0,” not a calendar date. Its time cannot be used as an AI observation timestamp. The blank template contains no environmental values or date.</p>
 </section>;
}

export default function AIForecastPage({Notice,health,onRefresh}){
 const [payload,setPayload]=useState(null),[fileName,setFileName]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(false),[result,setResult]=useState(null);
 const ready=health.phase==='online'&&health.data?.model_loaded===true;
 const features=ready?health.data.input_features:null,size=ready?health.data.grid_size:null;
 async function choose(file){
  setPayload(null);setResult(null);setError('');setFileName(file?.name||'');
  if(!file)return;
  if(!file.name.toLowerCase().endsWith('.json')){setError('Choose a JSON file.');return}
  if(file.size>10_000_000){setError('JSON file exceeds the 10 MB upload limit.');return}
  try{const value=JSON.parse(await file.text());if(!ready||!Array.isArray(features))throw new Error('Check that the backend model is loaded before validating inputs.');setPayload(validateDocument(value,features,size))}
  catch(cause){setError(cause instanceof SyntaxError?'Malformed JSON file.':cause.message)}
 }
 async function generate(){
  if(!payload||!ready)return;
  setResult(null);setError('');setLoading(true);
  try{setResult(await api.aiForecast(payload))}catch(cause){setError(cause.message)}finally{setLoading(false)}
 }
 function template(){
  if(!features)return;
  const content={observed_at:'',grid_size:size,grids:Object.fromEntries(features.map(name=>[name,[]]))};
  const url=URL.createObjectURL(new Blob([JSON.stringify(content,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='fireline-ai-input-template.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <><div className="title"><h1>AI Forecast</h1><p>Trained model · 24-hour grid forecast</p><span className="badge">EXPERIMENTAL AI</span></div><div className="twocol"><div className="panel upload"><h2>Gridded input JSON</h2><input type="file" accept=".json,application/json" aria-label="Choose AI forecast JSON" disabled={loading} onChange={event=>{const file=event.target.files?.[0];event.target.value='';choose(file)}}/><button onClick={template} disabled={!ready}>Download blank template</button><p>Fill every feature with a real {size||64}×{size||64} numeric grid. Use null only for missing cells; do not leave grids empty.</p><button className="primary" onClick={generate} disabled={!payload||!ready||loading}>{loading?'Generating…':'Generate AI forecast'}</button></div><div className="panel"><h2>Input status</h2>{health.phase==='loading'?<p role="status">Checking model status…</p>:!ready?<><p role="alert">{health.phase==='online'?`Model not loaded: ${health.data?.model_error||'check backend model files.'}`:'Backend unavailable.'}</p><button onClick={onRefresh}>Retry model status</button></>:<><p>Model loaded: {health.data.model_name} v{health.data.model_version}</p><p>Required grids, in training order: {features.join(', ')}.</p></>}{fileName&&<p>Selected: {fileName}</p>}{payload&&<p role="status">All {features.length} feature grids validated at {size}×{size}. Ready to submit.</p>}{error&&<p className="error" role="alert">{error}</p>}{loading&&<p role="status">Running the trained model on the local backend…</p>}{!result&&!loading&&!error&&<p>No AI forecast generated. Upload complete gridded data to begin.</p>}</div></div><InputGuide features={features} size={size} payload={payload}/>{result&&(validResult(result)?<ScoreMaps result={result}/>:<div className="panel error" role="alert">The forecast response is missing valid map data. No results map can be shown.</div>)}<Notice>Scores are uncalibrated. Trained on the U.S. Next Day Wildfire Spread dataset (2012–2020); not validated for Ooty/Nilgiris or operational firefighting. AI forecasts do not use the rule-based simulator or plan comparison.</Notice></>;
}
