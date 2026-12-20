export function healthLabel(state){
 if(state.phase==='loading')return 'Checking backend…';
 if(state.phase!=='online')return 'Backend unavailable.';
 if(!state.data.model_loaded)return 'Backend online · AI model not loaded.';
 const name=typeof state.data.model_name==='string'&&state.data.model_name.trim()?` · ${state.data.model_name.trim()}`:'';
 const version=typeof state.data.model_version==='string'&&state.data.model_version.trim()?` · v${state.data.model_version.trim()}`:'';
 return `Backend online · AI model loaded${name}${version}.`;
}
