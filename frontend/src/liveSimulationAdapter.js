const STATES=new Set(['unknown','unburned','active','burned','contained','risk']);
const FUELS=new Set(['grass','shrub','forest','sparse','bare']);
const WINDS=new Set(['N','NE','E','SE','S','SW','W','NW']);

// The documented Ridge North sample: central ignition and the existing
// deterministic unknown-cell pattern from backend/app/simulator.py.
export function buildDemoSource(defaults){
 const size=defaults.grid_size,center=Math.floor(size/2);
 const cells=Array.from({length:size*size},(_,index)=>{
  const row=Math.floor(index/size),col=index%size;
  if(row===center&&col===center)return 'active';
  return (col*17+row*31)%53===0?'unknown':'unburned';
 });
 return {inputs:{...defaults},frames:[{cells}]};
}

function numeric(value,label,min,max,integer=false){
 if(value===null||value===undefined||value===''||!Number.isFinite(Number(value)))throw new Error(`${label} is required.`);
 const number=Number(value);
 if(number<min||number>max||(integer&&!Number.isInteger(number)))throw new Error(`${label} must be ${integer?'a whole number ':''}between ${min} and ${max}.`);
 return number;
}

export function buildLiveSimulationRequest(sourceRun,conditions){
 if(!sourceRun?.frames?.[0]?.cells||!sourceRun.inputs)throw new Error('A compatible initial grid is required. Wait for the sample run or select a run.');
 const sourceSize=numeric(sourceRun.inputs.grid_size,'Selected run grid size',1,128,true);
 const size=numeric(conditions.grid_size,'Grid size',1,128,true);
 if(sourceSize!==size)throw new Error(`Grid size ${size} does not match the selected run's ${sourceSize}×${sourceSize} initial grid.`);
 const cells=sourceRun.frames[0].cells;
 if(cells.length!==size*size||cells.some(state=>!STATES.has(state)))throw new Error('Selected run has no compatible Step 0 grid.');
 const initial_grid=[],initial_fire_mask=[];
 for(let row=0;row<size;row++){
  const gridRow=[],maskRow=[];
  for(let col=0;col<size;col++){
   const state=cells[row*size+col];
   maskRow.push(state==='active');
   gridRow.push(state==='active'||state==='risk'?'unburned':state);
  }
  initial_grid.push(gridRow);initial_fire_mask.push(maskRow);
 }
 if(!initial_fire_mask.some(row=>row.some(Boolean)))throw new Error('Selected run has no Step 0 active fire cells for the initial fire mask.');
 if(!FUELS.has(conditions.fuel))throw new Error('Choose a supported fuel class: grass, shrub, forest, sparse, or bare.');
 if(!WINDS.has(conditions.wind_direction))throw new Error('Choose a valid incoming wind direction.');
 return {rows:size,cols:size,initial_grid,initial_fire_mask,
  fuel_class:conditions.fuel,
  fuel_moisture_pct:numeric(conditions.moisture,'Fuel moisture (%)',0,100),
  wind_speed_kmh:numeric(conditions.wind_speed,'Wind speed (km/h)',0,150),
  wind_direction:conditions.wind_direction,
  slope_deg:numeric(conditions.slope,'Slope (°)',0,90),
  cell_size_m:numeric(conditions.cell_size_m,'Cell size (m)',0.0001,1000),
  step_minutes:numeric(conditions.interval_min,'Step interval (min)',1,60,true),
  steps:numeric(conditions.steps,'Run length (steps)',1,48,true)};
}
