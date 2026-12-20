import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';

const output=process.env.E2E_ARTIFACT_DIR;
const base=process.env.E2E_BASE_URL||'http://127.0.0.1:5174';
const noModelBase=process.env.E2E_MODEL_OFF_URL||'http://127.0.0.1:5175';
const aiFile=process.env.E2E_AI_FILE;
if(!output)throw new Error('Set E2E_ARTIFACT_DIR to a new run directory.');
const evidence=path.join(output,'evidence'),videos=path.join(output,'videos'),fixtures=path.join(output,'fixtures');
await Promise.all([evidence,videos,fixtures].map(dir=>fs.mkdir(dir,{recursive:true})));
const results=[];
const browser=await chromium.launch({headless:true});
const contexts=[];
const health=await (await fetch('http://127.0.0.1:8765/api/v1/health')).json();
const expectedFeatures=health.input_features;
const consoleEvents=[];
let page,context,savedReportId,mainVideo,fixturePath,fixtureGridHash;
const syntheticTimestamp='2099-01-01T00:00:00Z';

function slug(name){return name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}
function attachEvents(p,label){
 p.on('console',message=>{if(message.type()==='error')consoleEvents.push(`${label} console: ${message.text()}`)});
 p.on('pageerror',error=>consoleEvents.push(`${label} pageerror: ${error.message}`));
 p.on('requestfailed',request=>consoleEvents.push(`${label} request failed: ${request.method()} ${request.url()} ${request.failure()?.errorText}`));
 p.on('response',response=>{if(response.status()>=400)consoleEvents.push(`${label} HTTP ${response.status()}: ${response.url()}`)});
}
async function newRecordedPage(url,label,viewport={width:1280,height:800}){
 const ctx=await browser.newContext({viewport,recordVideo:{dir:videos,size:{width:1280,height:800}},acceptDownloads:true});
 contexts.push({ctx,label});
 await ctx.tracing.start({screenshots:true,snapshots:true,sources:true});
 const p=await ctx.newPage();attachEvents(p,label);
 await p.goto(url,{waitUntil:'domcontentloaded'});
 return {ctx,p};
}
async function runCase(name,p,fn){
 const id=slug(name),log=[],start=consoleEvents.length;
 const write=message=>log.push(message);
 await p.context().tracing.startChunk({title:name});
 let status='PASS',reason='UI and API assertions passed',screenshot='';
 try{await fn(write);await p.waitForTimeout(400)}catch(error){
  status='FAIL';reason=error?.stack||String(error);
  screenshot=`evidence/${id}.png`;
  try{await p.screenshot({path:path.join(output,screenshot),fullPage:true})}catch(snapError){log.push(`Screenshot failed: ${snapError.message}`)}
 }
 const trace=`evidence/${id}.zip`;
 try{await p.context().tracing.stopChunk({path:path.join(output,trace)})}catch(error){log.push(`Trace failed: ${error.message}`)}
 const caseErrors=consoleEvents.slice(start);
 log.push(...(caseErrors.length?caseErrors:['No browser console or network errors captured in this case.']));
 const logFile=`evidence/${id}.log`;
 await fs.writeFile(path.join(output,logFile),[name,status,reason,...log].join('\n')+'\n');
 results.push({name,status,reason:status==='FAIL'?reason.split('\n')[0]:reason,trace,log:logFile,screenshot});
 console.log(`${status}: ${name}${status==='FAIL'?` — ${reason.split('\n')[0]}`:''}`);
}
function block(name,reason){results.push({name,status:'BLOCKED',reason,trace:'',log:'',screenshot:''});console.log(`BLOCKED: ${name} — ${reason}`)}
async function navigate(p,name){
 const titles={Overview:'Operations overview','Live Simulation':'Live simulation',Scenarios:'Scenario comparison','Dataset Inspector':'Dataset inspector','AI Forecast':'AI Forecast',Reports:'Reports',Settings:'Settings'};
 await p.getByRole('button',{name,exact:true}).click();
 await p.waitForFunction(expected=>document.querySelector('h1')?.textContent?.trim()===expected,titles[name]);
}
async function waitStep(p,step){await p.waitForFunction(value=>document.querySelector('header .top strong')?.textContent?.includes(`STEP ${value} OF 12`),step)}
async function upload(p,name,contents,mime='application/json'){
 await p.locator('input[type="file"]').setInputFiles({name,mimeType:mime,buffer:Buffer.from(contents)});
}
function stat(p,label){return p.locator('.cards .stat').filter({hasText:label}).locator('strong')}
function titleText(p){return p.locator('h1').first().textContent()}

try{
 ({ctx:context,p:page}=await newRecordedPage(base,'main-journey'));
 mainVideo=page.video();

 await runCase('Navigation and online health',page,async log=>{
  const names=['Overview','Live Simulation','Scenarios','Dataset Inspector','AI Forecast','Reports','Settings'];
  for(const name of names){await navigate(page,name);log(`Visited ${name}: ${await titleText(page)}`)}
  assert.equal(health.status,'running');assert.equal(health.model_loaded,true);
  await page.getByText(`Backend online · AI model loaded · ${health.model_name} · v${health.model_version}.`).first().waitFor();
  log(`Health: ${JSON.stringify({status:health.status,model_loaded:health.model_loaded,model_name:health.model_name,model_version:health.model_version})}`);
 });

 await runCase('Live simulation controls and backend frames',page,async log=>{
  await navigate(page,'Live Simulation');
  const runResponse=page.waitForResponse(response=>response.url().endsWith('/api/v1/simulation/run')&&response.request().method()==='POST');
  await page.getByRole('button',{name:'Run demo'}).click();
  const response=await runResponse,body=await response.json();
  assert.equal(response.status(),200);assert.equal(body.method,'rule_based_simulation');assert.equal(body.frames.length,13);
  await waitStep(page,0);
  assert.equal(Number(await stat(page,'Active fire cells').textContent()),body.frames[0].active_fire_cells);
  assert.equal(parseFloat(await stat(page,'Burned area').textContent()),body.frames[0].burned_area_ha);
  log(`Step 0 active=${body.frames[0].active_fire_cells}, burned=${body.frames[0].burned_area_ha} ha, frames=${body.frames.length}`);
  await page.getByRole('button',{name:'Step forward'}).click();
  await waitStep(page,1);
  assert.equal(Number(await stat(page,'Active fire cells').textContent()),body.frames[1].active_fire_cells);
  assert.equal(parseFloat(await stat(page,'Burned area').textContent()),body.frames[1].burned_area_ha);
  await page.getByRole('button',{name:'Step back'}).click();await waitStep(page,0);
  await page.getByRole('button',{name:'Play',exact:true}).click();
  await waitStep(page,1);
  await page.getByRole('button',{name:'Pause',exact:true}).click();
  const paused=Number(await stat(page,'Current step').textContent().then(text=>text.split('/')[0].trim()));
  await page.waitForTimeout(900);
  assert.equal(Number(await stat(page,'Current step').textContent().then(text=>text.split('/')[0].trim())),paused);
  await page.getByRole('button',{name:'Reset'}).click();await waitStep(page,0);
  const fresh=page.waitForResponse(r=>r.url().endsWith('/api/v1/simulation/run')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Start new run'}).click();
  const freshResponse=await fresh;assert.equal(freshResponse.status(),200);
  await waitStep(page,0);
  log('Step forward/back, play/pause, reset, and Start new run exercised with versioned simulation responses.');
 });

 await runCase('Save completed versioned run',page,async log=>{
  await navigate(page,'Live Simulation');
  const savedResponse=page.waitForResponse(r=>r.url().endsWith('/api/v1/simulation/reports')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Complete & save run'}).click();
  const response=await savedResponse,body=await response.json();
  assert.equal(response.status(),201);assert.ok(body.id);savedReportId=body.id;
  await page.getByRole('button',{name:'Saved to Reports'}).waitFor();
  log(`Saved isolated test report ${savedReportId}`);
 });

 await runCase('Scenario comparison uses rule simulation only',page,async log=>{
  await navigate(page,'Scenarios');
  const aiRequests=[];const listener=request=>{if(new URL(request.url()).pathname==='/api/v1/forecast')aiRequests.push(request.url())};
  page.on('request',listener);
  try{
   const responsePromise=page.waitForResponse(r=>r.url().endsWith('/api/v1/simulation/compare')&&r.request().method()==='POST');
   await page.getByRole('button',{name:'Run simulation comparison'}).click();
   const response=await responsePromise,body=await response.json();assert.equal(response.status(),200);
   assert.equal(body.results.length,3);await page.getByText('Rule-based simulation outputs only').waitFor();
   await page.getByText('Not calculated').first().waitFor();await page.getByText('Not available').first().waitFor();
   assert.equal(aiRequests.length,0);log(`Plans=${body.results.length}; AI endpoint requests=${aiRequests.length}`);
  }finally{page.off('request',listener)}
 });

 await runCase('Dataset Inspector parses CSV and JSON',page,async log=>{
  await navigate(page,'Dataset Inspector');
  const input=page.locator('input[type="file"]');
  await page.route('**/api/v1/datasets/inspect',async route=>{await new Promise(resolve=>setTimeout(resolve,350));await route.continue()});
  const csvResponse=page.waitForResponse(r=>r.url().endsWith('/api/v1/datasets/inspect')&&r.request().method()==='POST');
  await input.setInputFiles({name:'SAMPLE-inspection.csv',mimeType:'text/csv',buffer:Buffer.from('sample_id,value\nSAMPLE-A,1\nSAMPLE-B,\n')});
  await page.getByText('Inspecting file contents…').waitFor();
  let response=await csvResponse,body=await response.json();assert.equal(response.status(),200);assert.equal(body.dimensions.rows,2);assert.equal(body.missing_values_total,1);
  await page.getByText('SAMPLE-inspection.csv').waitFor();await page.getByText('SAMPLE-A').waitFor();
  log('CSV parsed by v1 backend; loading and missing count shown.');
  const jsonResponse=page.waitForResponse(r=>r.url().endsWith('/api/v1/datasets/inspect')&&r.request().method()==='POST');
  await input.setInputFiles({name:'SAMPLE-inspection.json',mimeType:'application/json',buffer:Buffer.from('[{"sample_id":"SAMPLE-J","value":2}]')});
  response=await jsonResponse;body=await response.json();assert.equal(response.status(),200);assert.equal(body.file_type,'JSON');
  await page.getByText('SAMPLE-J').waitFor();log('JSON parsed by v1 backend.');
  await page.unroute('**/api/v1/datasets/inspect');
 });

 await runCase('Dataset Inspector rejects malformed empty and unsupported files',page,async log=>{
  await navigate(page,'Dataset Inspector');const input=page.locator('input[type="file"]');
  for(const [name,data,mime,status,fragment] of [
   ['malformed.json','{broken','application/json',422,'Malformed JSON'],
   ['empty.csv','','text/csv',422,'File is empty'],
   ['unsupported.txt','hello','text/plain',415,'Unsupported format']]){
   const pending=page.waitForResponse(r=>r.url().endsWith('/api/v1/datasets/inspect')&&r.request().method()==='POST');
   await input.setInputFiles({name,mimeType:mime,buffer:Buffer.from(data)});
   const response=await pending;assert.equal(response.status(),status);
   await page.getByRole('alert').filter({hasText:fragment}).waitFor();log(`${name}: HTTP ${status} and visible ${fragment}`);
  }
 });

 await runCase('Dataset example and mapping stay inspection-only',page,async log=>{
  await navigate(page,'Dataset Inspector');
  const disallowed=[];const listener=request=>{const p=new URL(request.url()).pathname;if(p==='/api/v1/forecast'||p.startsWith('/api/v1/simulation/'))disallowed.push(p)};
  page.on('request',listener);
  try{
   await page.getByRole('button',{name:'Use example dataset'}).click();
   await page.getByText('SAMPLE DATA').last().waitFor();
   await page.getByText('Observation time is unavailable', {exact:false}).waitFor();
   await page.getByLabel('Map fuel for inspection').selectOption('fuel');
   await page.waitForTimeout(200);assert.deepEqual(disallowed,[]);
   log('Example time is DEMO step 0; no AI/simulation request during inspection and mapping.');
  }finally{page.off('request',listener)}
 });

 await runCase('AI input guide and invalid JSON validation',page,async log=>{
  await navigate(page,'AI Forecast');
  assert.equal(await page.locator('.ai-input-grid-list li').count(),expectedFeatures.length);
  for(const feature of expectedFeatures)await page.locator('.ai-input-grid-list li').filter({hasText:feature}).first().waitFor();
  assert.equal(await page.getByRole('button',{name:'Generate AI forecast'}).isDisabled(),true);
  await page.getByText('A single wind-speed, fuel, or moisture value').waitFor();
  await page.getByText('Scores are uncalibrated.').waitFor();
  assert.equal((await page.locator('main').textContent()).includes('burn probability'),false);
  await upload(page,'malformed.json','{broken');await page.getByRole('alert').filter({hasText:'Malformed JSON'}).waitFor();
  const baseDoc={observed_at:'2026-12-20T00:00:00Z',grid_size:64,grids:{}};
  await upload(page,'missing.json',JSON.stringify(baseDoc));await page.getByRole('alert').filter({hasText:'Feature grids mismatch'}).waitFor();
  await upload(page,'extra.json',JSON.stringify({...baseDoc,grids:{...Object.fromEntries(expectedFeatures.map(name=>[name,[]])),extra:[]}}));
  await page.getByRole('alert').filter({hasText:'unexpected: extra'}).waitFor();
  await upload(page,'wrong-size.json',JSON.stringify({...baseDoc,grids:Object.fromEntries(expectedFeatures.map(name=>[name,[[]]]))}));
  await page.getByRole('alert').filter({hasText:'64 rows of 64'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Generate AI forecast'}).isDisabled(),true);
  log('Required features/dimensions shown; missing, malformed, extra, and wrong-size files rejected before API call.');
 });

 await runCase('Existing Downloads AI file is checked without fabricated inputs',page,async log=>{
  await navigate(page,'AI Forecast');
  assert.ok(aiFile,'No fireline_demo_input.json path supplied');
  const contents=JSON.parse(await fs.readFile(aiFile,'utf8'));
  assert.deepEqual(Object.keys(contents.grids),expectedFeatures);
  assert.equal(contents.grid_size,health.grid_size);
  assert.ok(expectedFeatures.every(name=>contents.grids[name].length===64&&contents.grids[name].every(row=>row.length===64)));
  assert.equal(Date.parse(contents.observed_at),0);
  await page.locator('input[type="file"]').setInputFiles(aiFile);
  await page.getByRole('alert').filter({hasText:'Unix epoch placeholder'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Generate AI forecast'}).isDisabled(),true);
  log('Existing file has 12×64×64 grids but observed_at is Unix epoch placeholder; UI rejects it, so no model request was made.');
 });

 await runCase('Successful AI forecast through UI with synthetic timestamp fixture',page,async log=>{
  assert.ok(aiFile,'No existing AI grid file was found; no input grids can be fabricated.');
  const original=JSON.parse(await fs.readFile(aiFile,'utf8'));
  assert.equal(Date.parse(original.observed_at),0,'Expected the source file’s unverified epoch placeholder.');
  assert.deepEqual(Object.keys(original.grids),expectedFeatures);
  assert.equal(original.grid_size,health.grid_size);
  for(const name of expectedFeatures){
   const grid=original.grids[name];
   assert.equal(grid.length,health.grid_size);
   assert.ok(grid.every(row=>Array.isArray(row)&&row.length===health.grid_size));
   assert.ok(grid.some(row=>row.some(value=>Number.isFinite(value))));
  }
  fixtureGridHash=createHash('sha256').update(JSON.stringify(original.grids)).digest('hex');
  const fixture={...original,observed_at:syntheticTimestamp};
  assert.deepEqual(fixture.grids,original.grids);
  assert.equal(createHash('sha256').update(JSON.stringify(fixture.grids)).digest('hex'),fixtureGridHash);
  fixturePath=path.join(fixtures,'fireline-demo-SYNTHETIC-TIMESTAMP-ONLY.json');
  await fs.writeFile(fixturePath,JSON.stringify(fixture),{flag:'wx'});
  await fs.writeFile(path.join(fixtures,'README.md'),`# AI automation fixture\n\nSource: ${aiFile} (read only).\n\nThe original file's observed_at is the Unix epoch placeholder. This copy changes only observed_at to ${syntheticTimestamp}, a synthetic test timestamp. It is not an observed date and must not be used for an operational forecast. All 12 input grid arrays are JSON-deep-equal to the source. SHA-256 of JSON.stringify(grids): ${fixtureGridHash}.\n`);
  await navigate(page,'AI Forecast');
  await page.locator('input[type="file"]').setInputFiles(fixturePath);
  await page.getByText(`All ${expectedFeatures.length} feature grids validated`).waitFor();
  const forbidden=[];
  const listener=request=>{const p=new URL(request.url()).pathname;if(p.startsWith('/api/v1/simulation/')||p==='/runs')forbidden.push(p)};
  page.on('request',listener);
  try{
   const pending=page.waitForResponse(response=>response.url().endsWith('/api/v1/forecast')&&response.request().method()==='POST');
   await page.getByRole('button',{name:'Generate AI forecast'}).click();
   const response=await pending,body=await response.json();
   assert.equal(response.status(),200);
   assert.equal(body.method,'trained_ai_model');
   assert.equal(Date.parse(body.observed_at),Date.parse(syntheticTimestamp));
   const metadata=JSON.parse(await fs.readFile(path.join(output,'isolated-app/model/fireline_model_metadata.json'),'utf8'));
   assert.equal(body.model_name,metadata.model_name);assert.equal(body.model_version,metadata.model_version);
   assert.equal(body.threshold,metadata.threshold_selected_on_eval);
   assert.equal(body.forecast_horizon_hours,metadata.forecast_horizon_hours);
   assert.equal(body.cell_size_km,metadata.cell_size_km);
   assert.equal(body.dataset,metadata.dataset);
   assert.deepEqual(body.input_features,metadata.input_features);
   assert.equal(body.score_grid.length,64);assert.equal(body.fire_mask.length,64);
   for(let row=0;row<64;row++)for(let col=0;col<64;col++){
    const score=body.score_grid[row][col],mask=body.fire_mask[row][col];
    assert.ok(Number.isFinite(score)&&score>=0&&score<=1);
    assert.equal(mask,score>=body.threshold?1:0);
   }
   const predicted=body.fire_mask.flat().filter(value=>value===1).length;
   await page.getByRole('heading',{name:'AI forecast results'}).waitFor();
   assert.equal(Number(await page.locator('.ai-summary > div').filter({hasText:'Predicted-fire cells'}).locator('strong').textContent()),predicted);
   await page.getByText(`Marker: saved threshold ${body.threshold.toFixed(2)}`).waitFor();
   await page.getByText(metadata.limitation,{exact:false}).first().waitFor();
   await page.locator('.ai-map-canvas').first().click({position:{x:5,y:5}});
   await page.locator('.ai-cell-details').getByText('Row 1, column 1',{exact:false}).waitFor();
   const cellText=await page.locator('.ai-cell-details').textContent();
   assert.ok(cellText.includes(body.score_grid[0][0].toFixed(4)));
   assert.ok(cellText.includes(`${body.fire_mask[0][0]} =`));
   assert.deepEqual(forbidden,[]);
   log(`Model response verified: ${predicted} thresholded cells, threshold ${body.threshold}, 64×64 scores/mask; no simulation fallback.`);
   log(`Fixture: ${fixturePath}; synthetic timestamp ${syntheticTimestamp}; grids SHA-256 ${fixtureGridHash}.`);
  }finally{page.off('request',listener)}
 });

 await runCase('Reports show saved test run and legacy history',page,async log=>{
  assert.ok(savedReportId,'Live Simulation save did not provide an ID');
  await navigate(page,'Reports');
  await page.getByText(savedReportId).waitFor();
  await page.getByText('Legacy demo reports').waitFor();
  await page.getByText('179310cb-ef95-4fdd-b253-2f0492d0b6a3').waitFor();
  const reportResponse=page.waitForResponse(r=>r.url().endsWith(`/api/v1/simulation/reports/${savedReportId}`));
  await page.getByRole('button',{name:new RegExp(savedReportId)}).click();
  const response=await reportResponse,body=await response.json();assert.equal(response.status(),200);assert.equal(body.id,savedReportId);
  await page.getByText('Method: rule_based_simulation').waitFor();
  log(`Opened ${savedReportId}; legacy history visible in isolated copied storage.`);
 });

 await runCase('Settings refresh matches backend health',page,async log=>{
  await navigate(page,'Settings');
  const pending=page.waitForResponse(r=>r.url().endsWith('/api/v1/health'));
  await page.getByRole('button',{name:'Refresh status'}).click();
  const response=await pending,body=await response.json();assert.equal(response.status(),200);assert.equal(body.model_loaded,health.model_loaded);
  await page.getByText(`Backend online · AI model loaded · ${body.model_name} · v${body.model_version}.`).last().waitFor();
  log(`Settings health matches backend: model_loaded=${body.model_loaded}`);
 });

 await runCase('Responsive desktop and mobile smoke',page,async log=>{
  const issues=[];
  for(const [width,height] of [[1280,800],[390,844]]){
   await page.setViewportSize({width,height});
   for(const name of ['Overview','Live Simulation','AI Forecast']){
    await navigate(page,name);
    const metrics=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));
    if(name==='Live Simulation'&&width===390){
     const capture='evidence/responsive-live-simulation-390.png';
     await page.screenshot({path:path.join(output,capture),fullPage:true});
     log(`Mobile simulation screenshot: ${capture}`);
    }
    if(metrics.scroll>metrics.client+3){
     const capture=`evidence/responsive-${slug(name)}-${width}.png`;
     await page.screenshot({path:path.join(output,capture),fullPage:true});
     const offenders=await page.evaluate(()=>[...document.querySelectorAll('main *')].filter(element=>element.getBoundingClientRect().right>window.innerWidth+3).slice(0,8).map(element=>({tag:element.tagName,className:element.className,right:Math.round(element.getBoundingClientRect().right)})));
     issues.push(`${name} at ${width}px has horizontal overflow: ${metrics.scroll}px > ${metrics.client}px; screenshot ${capture}`);
     log(`Overflowing elements: ${JSON.stringify(offenders)}`);
    }
    log(`${name} ${width}px: document ${metrics.scroll}px, viewport ${metrics.client}px`);
   }
  }
  if(issues.length)throw new Error(issues.join('; '));
 });
 if(results.find(result=>result.name==='Successful AI forecast through UI with synthetic timestamp fixture')?.status!=='PASS'){
  block('Responsive forecast result maps','BLOCKED: successful AI forecast case did not pass, so no response grids were available to inspect at desktop and mobile sizes.');
 }else await runCase('Responsive forecast result maps',page,async log=>{
  assert.ok(fixturePath,'The synthetic-timestamp copy of existing input grids was not created.');
  await page.setViewportSize({width:1280,height:800});
  await navigate(page,'AI Forecast');
  await page.locator('input[type="file"]').setInputFiles(fixturePath);
  const pending=page.waitForResponse(response=>response.url().endsWith('/api/v1/forecast')&&response.request().method()==='POST');
  await page.getByRole('button',{name:'Generate AI forecast'}).click();
  assert.equal((await pending).status(),200);
  await page.locator('.ai-map-canvas').first().waitFor();
  for(const [width,height] of [[1280,800],[390,844]]){
   await page.setViewportSize({width,height});
   const layout=await page.evaluate(()=>{
    const panels=[...document.querySelectorAll('.ai-map-panel')].map(element=>element.getBoundingClientRect());
    const frames=[...document.querySelectorAll('.ai-map-frame')].map(element=>element.getBoundingClientRect());
    return {scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,
      panels:panels.map(box=>({left:box.left,top:box.top,bottom:box.bottom})),frames:frames.map(box=>({width:box.width,height:box.height}))};
   });
   assert.ok(layout.scroll<=layout.client+3,`${width}px result maps overflow: ${layout.scroll}>${layout.client}`);
   assert.ok(layout.frames.every(box=>Math.abs(box.width-box.height)<2),`${width}px result maps are not square`);
   assert.ok(width===1280?layout.panels[1].left>layout.panels[0].left:layout.panels[1].top>=layout.panels[0].bottom,`${width}px result panels are not arranged as expected`);
   const capture=`evidence/responsive-ai-results-${width}.png`;
   await page.screenshot({path:path.join(output,capture),fullPage:true});
   log(`${width}px: map frames ${JSON.stringify(layout.frames)}, document ${layout.scroll}/${layout.client}; screenshot ${capture}`);
  }
 });

 const noModel=await newRecordedPage(noModelBase,'model-not-loaded');
 await runCase('Model-not-loaded UI state',noModel.p,async log=>{
  await navigate(noModel.p,'AI Forecast');
  await noModel.p.getByText('Model not loaded: Packaged model weights are missing or unreadable.').waitFor();
  assert.equal(await noModel.p.getByRole('button',{name:'Generate AI forecast'}).isDisabled(),true);
  log('Alternate isolated backend reports model_loaded=false; UI explains the load error and disables inference.');
 });

 const offline=await browser.newContext({viewport:{width:1280,height:800},recordVideo:{dir:videos,size:{width:1280,height:800}}});
 contexts.push({ctx:offline,label:'backend-unavailable'});
 await offline.tracing.start({screenshots:true,snapshots:true,sources:true});
 const offlinePage=await offline.newPage();attachEvents(offlinePage,'backend-unavailable');
 await offlinePage.route('**/api/v1/health',route=>route.abort('failed'));
 await offlinePage.goto(base,{waitUntil:'domcontentloaded'});
 await runCase('Backend-unavailable status',offlinePage,async log=>{
  await offlinePage.getByText('Backend unavailable.').first().waitFor();
  await navigate(offlinePage,'AI Forecast');
  await offlinePage.getByRole('alert').filter({hasText:'Backend unavailable.'}).waitFor();
  assert.equal(await offlinePage.getByRole('button',{name:'Generate AI forecast'}).isDisabled(),true);
  log('Health request deliberately aborted in browser; status and AI input area explain backend unavailability.');
 });
}finally{
 for(const {ctx,label} of contexts){
  const p=ctx.pages()[0],video=p?.video();
  try{await ctx.tracing.stop()}catch{}
  try{await ctx.close()}catch{}
  if(video){try{await video.saveAs(path.join(videos,`${label}.webm`))}catch(error){consoleEvents.push(`${label} video save failed: ${error.message}`)}}
 }
 await browser.close();
}

const passed=results.filter(r=>r.status==='PASS').length,failed=results.filter(r=>r.status==='FAIL').length,blocked=results.filter(r=>r.status==='BLOCKED').length;
const rows=results.map(r=>`| ${r.name} | ${r.status} | ${r.reason.replaceAll('|','\\|')} | ${r.trace||'—'}${r.screenshot?`, ${r.screenshot}`:''}${r.log?`, ${r.log}`:''} |`).join('\n');
const report=`# THE FIRELINE end-to-end test report\n\nRun: ${path.basename(output)}\n\n## Environment\n\n- Git: project is not a Git repository; no existing work was reset or committed.\n- Frontend: ${base} (Vite), model-unavailable frontend: ${noModelBase}.\n- Backend: isolated copy at http://127.0.0.1:8765; model-unavailable copy at http://127.0.0.1:8766.\n- Persistent test reports: ${path.join(output,'isolated-app/data/reports')} (copied legacy report plus newly saved test report). Original user data was not written.\n- Browser: Playwright Chromium ${browser.version()}; video and traces recorded.\n- Commands: \`npm install --no-audit --no-fund\` and \`npx playwright install chromium\` in tests/e2e; isolated backends with \`python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8765\` (and 8766 with missing model path); Vite on 5174 and 5175 with VITE_API_BASE_URL; \`E2E_ARTIFACT_DIR=... E2E_AI_FILE=... npm test\`.\n\n## Summary\n\nPASS ${passed} · FAIL ${failed} · BLOCKED ${blocked}\n\n| Feature | Status | Reason | Evidence |\n| --- | --- | --- | --- |\n${rows}\n\n## Video\n\n- Full journey: videos/main-journey.webm\n- Model-not-loaded: videos/model-not-loaded.webm\n- Backend-unavailable: videos/backend-unavailable.webm\n\n## Remaining issues\n\n- The only discovered Downloads AI input has a Unix-epoch observation timestamp. The UI correctly rejects it, preventing a successful AI forecast through the browser. A verified observation timestamp in a complete gridded input file is needed.\n- See FAIL rows for any UI or layout defects observed.\n`;
const fixtureSection=fixturePath?`## Automation-only AI fixture\n\nThe original Downloads file was read without modification. The separate copy at ${fixturePath} preserves every grid array exactly; only observed_at was changed to ${syntheticTimestamp}. This is synthetic test metadata, not a verified observation time. Grid-array SHA-256: ${fixtureGridHash}. See fixtures/README.md.\n\n`:'';
const correctedReport=report
 .replace('## Video\n',`${fixtureSection}## Video\n`)
 .replace('- The only discovered Downloads AI input has a Unix-epoch observation timestamp. The UI correctly rejects it, preventing a successful AI forecast through the browser. A verified observation timestamp in a complete gridded input file is needed.',
  fixturePath?'- The original Downloads AI input still has an unverified Unix-epoch timestamp and remains unchanged. AI forecast checks use only an automation copy with a synthetic timestamp; this does not validate any real observation date or operational use.':'- The existing AI input could not be used safely; see BLOCKED rows.');
await fs.writeFile(path.join(output,'TEST_REPORT.md'),correctedReport);
await fs.writeFile(path.join(output,'browser-errors.log'),consoleEvents.join('\n')+'\n');
console.log(`SUMMARY: PASS ${passed}, FAIL ${failed}, BLOCKED ${blocked}`);
console.log(`REPORT: ${path.join(output,'TEST_REPORT.md')}`);
if(failed)process.exitCode=1;
