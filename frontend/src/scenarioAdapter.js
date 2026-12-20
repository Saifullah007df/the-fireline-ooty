const PLAN_NAMES=['Baseline','Risk-based placement','Alternative'];
const FUELS=new Set(['grass','shrub','forest','sparse','bare']);
const WIND_DIRECTIONS=new Set(['N','NE','E','SE','S','SW','W','NW']);
const CELL_STATES=new Set(['unknown','unburned','active','burned','contained','risk']);

function requiredNumber(value,label,min,max){
 if(value===null||value===undefined||value===''||!Number.isFinite(Number(value)))throw new Error(`${label} is required.`);
 const number=Number(value);
 if(number<min||number>max)throw new Error(`${label} must be between ${min} and ${max}.`);
 return number;
}

function parseCells(raw,name,grid,mask){
 if(!raw.trim())return [];
 const points=raw.split(';').map(part=>{
  const match=/^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(part);
  if(!match)throw new Error(`${name}: enter contained cells as row,col; row,col (zero-based).`);
  const row=Number(match[1]),col=Number(match[2]);
  if(row>=grid.length||col>=grid[0].length)throw new Error(`${name}: cell ${row},${col} is outside the grid.`);
  if(mask[row][col]||grid[row][col]!=='unburned')throw new Error(`${name}: cell ${row},${col} is ignition, unknown, burned, or already contained.`);
  return {row,col};
 });
 if(new Set(points.map(p=>`${p.row},${p.col}`)).size!==points.length)throw new Error(`${name}: contained cells must be unique.`);
 return points;
}

export function buildScenarioRequest(run,inputs,planCells){
 if(!run?.frames?.[0]?.cells||!run.inputs)throw new Error('Start a run first; its Step 0 grid is required for comparison.');
 const source=run.inputs;
 const size=requiredNumber(source.grid_size,'Run grid size',1,128);
 if(!Number.isInteger(size))throw new Error('Run grid size must be an integer.');
 const cells=run.frames[0].cells;
 if(cells.length!==size*size||cells.some(c=>!CELL_STATES.has(c)))throw new Error('The run has no compatible Step 0 grid. Start a new demo run.');
 const grid=[],mask=[];
 for(let row=0;row<size;row++){
  const values=[],fires=[];
  for(let col=0;col<size;col++){
   const state=cells[row*size+col];
   fires.push(state==='active');
   values.push(state==='active'||state==='risk'?'unburned':state);
  }
  grid.push(values);mask.push(fires);
 }
 if(!mask.some(row=>row.some(Boolean)))throw new Error('Step 0 has no explicit active fire cells to use as the ignition mask.');
 if(!FUELS.has(source.fuel))throw new Error('The current run needs a supported fuel class (grass, shrub, forest, sparse, or bare).');
 if(!WIND_DIRECTIONS.has(inputs.wind_direction))throw new Error('Choose a valid incoming wind direction.');
 const simulation={rows:size,cols:size,initial_grid:grid,initial_fire_mask:mask,
  fuel_class:source.fuel,
  fuel_moisture_pct:requiredNumber(inputs.moisture,'Fuel moisture (%)',0,100),
  wind_speed_kmh:requiredNumber(inputs.wind_speed,'Wind speed (km/h)',0,150),
  wind_direction:inputs.wind_direction,
  slope_deg:requiredNumber(source.slope,'Run slope (°)',0,90),
  cell_size_m:requiredNumber(source.cell_size_m,'Run cell size (m)',0.0001,1000),
  step_minutes:requiredNumber(source.interval_min,'Run step interval (min)',1,60),
  steps:requiredNumber(source.steps,'Run duration (steps)',1,48)};
 if(!Number.isInteger(simulation.steps)||!Number.isInteger(simulation.step_minutes))throw new Error('Run duration and step interval must be whole numbers.');
 return {simulation,plans:PLAN_NAMES.map(name=>({name,contained_cells:parseCells(planCells[name]||'',name,grid,mask)}))};
}

export {PLAN_NAMES};
