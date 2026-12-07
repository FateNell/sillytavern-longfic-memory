import {makeAdapter} from './adapter.js';
import {mountUI} from './ui.js';
const getCtx=()=>globalThis.SillyTavern.getContext();
const adapter=makeAdapter(getCtx);
globalThis.longficMemoryIntercept=(...args)=>adapter.intercept(...args);
function start(){
 const ctx=getCtx();
 const ui=mountUI({getView:adapter.getView,onAction:adapter.onAction});
 adapter.setRefresh(ui.refresh);
 const on=(name,fn)=>{const event=ctx.eventTypes[name];if(event)ctx.eventSource.on(event,fn);};
 on('CHAT_CHANGED',adapter.changed);
 for(const name of ['MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_SWIPED'])on(name,adapter.edited);
 on('GENERATION_ENDED',adapter.completed);
 on('GENERATION_STOPPED',adapter.completed);
 adapter.changed();
}
const ctx=getCtx();
ctx.eventSource.on(ctx.eventTypes.APP_READY,start);
