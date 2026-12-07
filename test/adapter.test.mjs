import test from 'node:test';
import assert from 'node:assert/strict';
import {KEY,PROMPT,makeAdapter,nativeLore} from '../adapter.js';
const row=(text,i)=>({name:i%2?'故事':'作者',is_user:i%2===0,send_date:i,mes:text,extra:{}});
function fixture(){
 const chat=Array.from({length:25},(_,i)=>row(i===0?'林澈如今已满 17 岁。':i===24?'请续写林澈。':'十年树木 · '+i,i));
 let reply=JSON.stringify({title:'王国篇',summary:'林澈在 A 王国开始冒险。',keywords:['林澈','A 王国'],threads:['王印去向'],facts:[{name:'林澈',key:'年龄',value:'17 岁',aliases:[],mode:'blue',certainty:'confirmed',evidence:'林澈如今已满 17 岁。'},{name:'王印',key:'持有人',value:'林澈',mode:'green',certainty:'doubtful',evidence:'未明白'}]});
 let saves=0,calls=0, prompt='',files={};
 const c={chat,chatId:'qa',name2:'故事',characterId:0,chatMetadata:{},maxContext:32000,setExtensionPrompt(k,x){assert.equal(k,PROMPT);prompt=x;},
  async saveMetadata(){saves++},async generateRaw(arg){calls++;assert(arg.prompt.includes('林澈如今已满'));return reply;},async getTokenCountAsync(x){return x.length;}};
 const m=makeAdapter(()=>c,{saveFile:(n,x)=>files[n]=x,defer:fn=>fn()});
 return {c,m,files,chat,prompt:()=>prompt,calls:()=>calls,saves:()=>saves,setReply:x=>reply=x};
}
const dispatch=(m,chat,cap=32000,type='normal')=>{
 const copy=chat.filter(x=>!x.is_system).slice(0,type==='swipe'?-1:undefined).map((x,index)=>({...x,index}));
 return m.intercept(copy,cap,()=>{},type).then(()=>copy);
};
test('preview stages model output and saves verified lore without injecting or changing history',async()=>{
 const f=fixture(),{m,c,chat}=f, base=structuredClone(chat);
 assert.equal(m.getView().mode,'manual');await m.onAction('settings',{mode:'preview',keep:3});assert.equal(m.getView().keep,10);
 await m.onAction('review',{kind:'scene'});assert.equal(f.calls(),1);
 assert.equal(m.getView().pending.title,'王国篇');assert.equal(m.getView().chapters.length,0);
 await m.onAction('apply');assert.equal(m.getView().chapters.length,1);assert.equal(m.getView().disputed.length,1);assert.equal(m.getView().lore[0].content,'17 岁');
 assert.equal((await dispatch(m,chat)).length,25);assert.equal(f.prompt(),'');
 assert.deepEqual(chat,base);assert(c.chatMetadata[KEY].state.scenes.length);
 await m.onAction('export-lore');assert.equal(f.files['长篇记忆台-世界书.json'].entries[0].constant,true);
});
test('auto excludes covered copies only, preserves last ten and original chat, handles pin, quiet and low context',async()=>{
 const f=fixture(),{m,c,chat}=f,base=structuredClone(chat);
 await m.onAction('settings',{mode:'auto'});await m.onAction('review',{kind:'scene'});assert(m.getView().pending);await m.onAction('apply');
 const range=(await dispatch(m,chat)).map(x=>x.index);
 assert(range.length<25);assert.deepEqual(range.slice(-10),[15,16,17,18,19,20,21,22,23,24]);
 assert(f.prompt().includes('林澈在 A 王国'));assert.deepEqual(chat,base);
 await m.onAction('floor',{id:m.getView().floors.at(-1).id,pinned:true});
 assert.equal((await dispatch(m,chat))[0].index,0);
 assert.equal((await dispatch(m,chat,25)).length,25);assert.equal(f.prompt(),'');
 assert.equal((await dispatch(m,chat,32000,'quiet')).length,25);
 // Mutating an early chapter makes subsequent source anchors stale.
 c.chat[1]={...c.chat[1],mes:'换成另一个时间线'};m.edited();
 assert.equal((await dispatch(m,c.chat)).length,25);assert.equal(m.getView().chapters.length,0);assert.equal(m.getView().lore.length,0);
});
test('story switch during model call discards its output',async()=>{
 const {m,c}=fixture();
 await m.onAction('settings',{mode:'preview'});
 let release;
 c.generateRaw=()=>new Promise(r=>release=r);
 const request=m.onAction('review',{kind:'scene'});
 await new Promise(r=>setImmediate(r));
 c.chatId='fork';c.chatMetadata={};m.changed();
 release({title:'旧刊',summary:'不应复制'});
 await request;
 assert.equal(m.getView().chapters.length,0);assert.equal(m.getView().pending,null);assert.equal(c.chatMetadata[KEY],undefined);
});
test('malformed model output does not change transcript or hide',async()=>{
 const f=fixture();f.setReply('不是 JSON');
 await f.m.onAction('settings',{mode:'auto'});
 await assert.rejects(f.m.onAction('review',{kind:'scene'}),/JSON/);
 assert.equal((await dispatch(f.m,f.chat)).length,25);
 assert.equal(f.m.getView().chapters.length,0);
});
test('native conversion keeps blue, green and disabled distinct',()=>{
 const r=nativeLore(['blue','green','disabled'].map(mode=>({name:'A 王国',key:'王位',value:'空缺',aliases:['西境'],mode})));
 assert.equal(r.entries[0].constant,true);assert.equal(r.entries[1].constant,false);
 assert.equal(r.entries[1].disable,false);assert.equal(r.entries[2].disable,true);
 assert.deepEqual(r.entries[1].key,['A 王国','西境']);
});

test('new story with two messages can be manually summarized without hiding any original',async()=>{
 const f=fixture(),{m,c,chat}=f;chat.splice(2);
 const original=structuredClone(chat);
 assert.deepEqual(m.getView().diagnostics.ready,{from:1,to:2});
 await m.onAction('review',{kind:'scene'});assert.equal(f.calls(),1);assert.equal(m.getView().pending.source,'第 1–2 条');
 assert.equal(m.getView().lore.length,0);
 await m.onAction('apply');
 assert(m.getView().lore.some(x=>x.content==='17 岁'));
 assert.equal((await dispatch(m,chat)).length,2);assert(f.prompt().includes('林澈在 A 王国'));
 m.completed();
 assert.equal(f.calls(),1);
 assert.deepEqual(chat,original);
 assert.equal(c.chatMetadata[KEY].state.scenes.length,1);
});
test('manual old-chat floor range and no secret/system/tool text sent', async()=>{
 const f=fixture(),{m,c,chat}=f;
 chat[1]={...chat[1],is_system:true,mes:'DO NOT TRANSMIT SYSTEM'};
 chat[2]={...chat[2],extra:{tool_invocations:[]},mes:'DO NOT TRANSMIT TOOL'};
 let calls=0;
 c.generateRaw=async ({prompt})=>{
  calls++;
  assert(prompt.includes('林澈如今已满'));assert(prompt.includes('十年树木 · 3'));
  assert(!prompt.includes('DO NOT TRANSMIT'));assert(!prompt.includes('十年树木 · 4'));
  return {title:'指定范围',summary:'只用所选剧情'};
 };
 await assert.rejects(m.onAction('review',{kind:'scene',from:2,to:3}),/没有可整理/);
 await assert.rejects(m.onAction('review',{kind:'scene',from:16,to:32}),/有效/);
 await m.onAction('review',{kind:'scene',from:1,to:4});
 assert.equal(calls,1);assert.equal(m.getView().pending.source,'第 1–4 条');
 assert.deepEqual(m.getView().diagnostics.ready,{from:1,to:25});
 await m.onAction('apply');assert.deepEqual(m.getView().diagnostics.ready,{from:5,to:25});
});
test('preview never starts a background request; auto initializes once on fourth story message',async()=>{
 const f=fixture(),{m,chat}=f;chat.splice(3);
 await m.onAction('settings',{mode:'preview'});m.completed();assert.equal(f.calls(),0);
 await m.onAction('settings',{mode:'auto'});chat.push(row('新故事回复',3));m.stopped();m.completed();assert.equal(f.calls(),0);
 chat[3].mes='有效新回复';
 m.completed();m.completed();
 await new Promise(r=>setImmediate(r));
 assert.equal(f.calls(),1);assert.equal(m.getView().chapters.length,1);
 assert.equal(m.getView().pending,null);
});
test('no connection is distinct from no eligible messages and submits no request',async()=>{
 const f=fixture();f.chat.splice(2);f.c.onlineStatus='no_connection';
 await assert.rejects(f.m.onAction('review',{kind:'scene'}),/尚未连接模型/);
 assert.equal(f.calls(),0);assert.match(f.m.getView().diagnostics.requestInfo.state,/未发请求/);
});

test('automatic failure pauses additional billed calls; manual retry resumes and remains a draft',async()=>{
 const f=fixture();f.chat.splice(4);f.setReply('not JSON');await f.m.onAction('settings',{mode:'auto'});
 f.m.completed();await new Promise(r=>setImmediate(r));assert.equal(f.calls(),1);
 f.chat.push(row('later',4));f.m.completed();await new Promise(r=>setImmediate(r));assert.equal(f.calls(),1);
 assert.equal(f.m.getView().diagnostics.autoPaused,true);
 f.setReply(JSON.stringify({title:'可用',summary:'恢复整理'}));await f.m.onAction('review',{kind:'scene'});
 assert.equal(f.calls(),2);assert.equal(f.m.getView().diagnostics.autoPaused,false);
 assert(f.m.getView().pending);assert.equal(f.m.getView().chapters.length,0);
});
test('existing v0.1.0 metadata keeps off mode and revision after upgrade',async()=>{
 const f=fixture();await f.m.onAction('settings',{mode:'off',keep:18});
 const instance=makeAdapter(()=>f.c,{defer:fn=>fn()});
 instance.changed();instance.completed();await new Promise(r=>setImmediate(r));
 assert.equal(instance.getView().mode,'off');assert.equal(instance.getView().keep,18);
 assert.equal(f.c.chatMetadata[KEY].rev,1);assert.equal(f.calls(),0);
});

function eightFloors(f,size){
 f.chat.splice(8);
 for(let i=0;i<f.chat.length;i++)f.chat[i].mes='【楼层 '+(i+1)+'】'+('调查遗迹的角色发现一条新线索。').repeat(size);
 f.c.chatCompletionSettings={openai_max_context:32768};
 f.c.mainApi='openai';
 f.c.maxContext=2048; // inactive Text Completion setting from SillyTavern
}
test('eight Chinese floors fit the active Chat Completion budget, not the inactive Text Completion slider',async()=>{
 const f=fixture();eightFloors(f,30);
 f.c.generateRaw=async arg=>{assert(arg.prompt.includes('【楼层 8】'));assert.equal(arg.responseLength,1600);return {title:'八楼',summary:'八条一起整理'};};
 assert.equal(f.m.getView().lore.length,0);
 await f.m.onAction('review',{kind:'scene'});
 assert.equal(f.m.getView().pending.source,'第 1–8 条');
 assert.equal(f.m.getView().diagnostics.requestInfo.calls,1);
});
test('low Chat Completion budget fits whole floors exactly once and only applies coverage actually sent',async()=>{
 const f=fixture();eightFloors(f,30);f.c.maxContext=32768;f.c.chatCompletionSettings.openai_max_context=2048;
 let calls=0;
 f.c.generateRaw=async arg=>{
  calls++;assert.equal(arg.responseLength,512);assert(arg.prompt.includes(f.chat[0].mes));assert(!arg.prompt.includes('【楼层 8】'));
  return {title:'部分',summary:'按完整楼层整理'};
 };
 await assert.rejects(f.m.onAction('review',{kind:'scene',from:1,to:8}),/预算 1408 token.*未发请求.*可先选/);
 assert.equal(calls,0);
 await f.m.onAction('review',{kind:'scene'});
 assert.equal(calls,1);
 assert.match(f.m.getView().diagnostics.requestInfo.detail,/已按完整楼层缩小/);
 const fit=f.m.getView().pending.source;
 const end=Number(fit.match(/–(\d+)/)[1]);
 await f.m.onAction('apply');
 assert.equal(f.m.getView().diagnostics.ready.from,end+1);
 assert.equal(f.chat.length,8);
});
test('overlong single floor in manual or automatic scene requests is never silently truncated or submitted',async()=>{
 const f=fixture();eightFloors(f,30);f.chat[0].mes='超长'.repeat(4500);f.c.chatCompletionSettings.openai_max_context=4096;
 f.c.generateRaw=async()=>assert.fail('a request must not be sent');
 await assert.rejects(f.m.onAction('review',{kind:'scene'}),/未发请求.*单条正文也放不下/);
 assert.equal(f.m.getView().diagnostics.requestInfo.calls,0);
 await f.m.onAction('settings',{mode:'auto'});
 f.m.completed();await new Promise(r=>setImmediate(r));
 assert.equal(f.m.getView().diagnostics.autoPaused,true);
 assert.equal(f.m.getView().diagnostics.requestInfo.calls,0);
 assert.equal(f.m.getView().chapters.length,0);
});
