import React,{useRef,useState} from 'react';
import {Upload} from 'lucide-react';
import {api} from './api';

const TARGETS=['fuel','moisture','slope','wind','location','time'];

function shape(response,sample){
 const fields=response.fields,rows=response.sample_rows;
 if(!Array.isArray(fields)||!Array.isArray(rows))throw new Error('Inspector response is missing fields or sample rows.');
 const dimensions=response.dimensions||{rows:response.rows,columns:fields.length};
 if(!Number.isInteger(dimensions.rows)||!Number.isInteger(dimensions.columns))throw new Error('Inspector response is missing dataset dimensions.');
 return {name:response.file_name||response.filename,type:response.file_type||null,dimensions,fields,sampleRows:rows,missingTotal:response.missing_values_total??fields.reduce((count,field)=>count+field.missing,0),sample};
}
function displayValue(value){
 if(value===null||value===undefined||value==='')return 'Missing';
 return typeof value==='object'?JSON.stringify(value):String(value);
}

export default function DatasetInspectorPage({Title,Notice}){
 const [dataset,setDataset]=useState(null),[mapping,setMapping]=useState({}),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const sequence=useRef(0);
 async function inspect(file){
  if(!file)return;
  const id=++sequence.current;setLoading(true);setError('');setDataset(null);setMapping({});
  try{
   const response=await api.inspectDataset(file);
   const next=shape(response,false);
   if(id===sequence.current){setDataset(next);setMapping(Object.fromEntries(next.fields.map(field=>[field.name,field.suggested_mapping||''])))}
  }catch(cause){if(id===sequence.current)setError(cause.message)}
  finally{if(id===sequence.current)setLoading(false)}
 }
 async function example(){
  const id=++sequence.current;setLoading(true);setError('');setDataset(null);setMapping({});
  try{
   const next=shape(await api.example(),true);
   if(id===sequence.current){setDataset(next);setMapping(Object.fromEntries(next.fields.map(field=>[field.name,field.suggested_mapping||''])))}
  }catch(cause){if(id===sequence.current)setError(cause.message)}
  finally{if(id===sequence.current)setLoading(false)}
 }
 return <><Title title="Dataset inspector" subtitle="Local CSV or JSON inspection"/>
  <div className="twocol"><div className="panel upload"><Upload/><h2>Dataset source</h2><input aria-label="Choose CSV or JSON file" type="file" accept=".csv,.json" disabled={loading} onChange={event=>{const file=event.target.files?.[0];event.target.value='';inspect(file)}}/><button onClick={example} disabled={loading}>Use example dataset</button><p>CSV and JSON only · max 5 MB</p></div>
  <div className="panel"><h2>Detected fields</h2>{loading&&<p role="status">Inspecting file contents…</p>}{error&&<p className="error" role="alert">{error}</p>}{!loading&&!error&&!dataset&&<p>Choose a CSV or JSON file, or load the clearly labelled sample dataset.</p>}
   {dataset&&!loading&&<><p><b>{dataset.name}</b> · {dataset.sample?'SAMPLE DATA':dataset.type} · {dataset.dimensions.rows} rows × {dataset.dimensions.columns} columns · {dataset.missingTotal} missing values</p>{dataset.sample&&dataset.sampleRows.some(row=>typeof row.time==='string'&&row.time.startsWith('DEMO step'))&&<p className="input-separation-note" role="status"><strong>Sample time:</strong> “DEMO step 0” is a relative demonstration step, not a calendar observation date. Observation time is unavailable; do not interpret it as 1 January 1970.</p>}<div className="tablewrap"><table><thead><tr><th>Field</th><th>Type</th><th>Missing</th><th>Map to (inspection only)</th></tr></thead><tbody>{dataset.fields.map(field=><tr key={field.name}><td>{field.name}</td><td>{field.type}</td><td>{field.missing} / {field.total}</td><td><select aria-label={`Map ${field.name} for inspection`} value={mapping[field.name]||''} onChange={event=>setMapping(current=>({...current,[field.name]:event.target.value}))}><option value="">Unmapped</option>{TARGETS.map(target=><option key={target} value={target}>{target}</option>)}</select></td></tr>)}</tbody></table></div><h3>Sample values returned by backend</h3><div className="tablewrap"><table><thead><tr>{dataset.fields.map(field=><th key={field.name}>{field.name}</th>)}</tr></thead><tbody>{dataset.sampleRows.map((row,index)=><tr key={index}>{dataset.fields.map(field=><td key={field.name}>{displayValue(row[field.name])}</td>)}</tr>)}</tbody></table></div></>}
  </div></div><Notice>Inspection and local field mapping do not send a dataset to the AI model or simulation. Uploaded file contents are parsed by the local backend only.</Notice></>;
}
