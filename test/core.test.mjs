import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../core.js';

const msg=(mes,i)=>({mes,name:i%2?'作者':'旁白',send_date:'t-'+i,swipe_id:0,is_user:!!(i%2)});
const fact=(name,key,value,evidence,extra={})=>({name,key,value,evidence,certainty:'confirmed',...extra});
const sample=()=>{
 const chat=Array.from({length:42},(_,i)=>msg('第 '+i+' 层',i));
 chat[2].mes='莱特现年17岁，正在A王国。';
 chat[3].mes='A王国的教堂奉祀晓星，祭礼以晨光为信。';
 chat[15].mes='莱特现在已满20岁，已离开A王国并抵达B王国。';
 return chat;
};
const first={title:'初入A王国',summary:'莱特结识教堂看守。',keywords:['A王国','晓星'],threads:['晓星身份'],facts:[
 fact('莱特','年龄','17岁','莱特现年17岁',{aliases:['小莱'],mode:'blue'}),
 fact('故事现场','当前所在地','A王国','正在A王国'),
 fact('A王国教堂','信仰','奉祀晓星','A王国的教堂奉祀晓星',{aliases:['晓星教堂'],region:'A王国',mode:'blue'}),
]};
const second={title:'抵达B王国',summary:'莱特离开A王国，进入B王国。',keywords:['B王国'],facts:[
 fact('莱特','年龄','20岁','莱特现在已满20岁',{aliases:['小莱'],mode:'blue'}),
 fact('故事现场','当前所在地','B王国','已离开A王国并抵达B王国'),
 fact('看守','身份','真凶','书中没写过这句话'),
]};
function initial(){
 const chat=sample(),refs=c.refsFor(chat),source=c.makeSource(refs,0,11);
 const state=c.applyCandidate(c.createState(),first,source,{refs});
 return {chat,refs,source,state};
}

test('transcript stays untouched and sources survive appends, not alternate replies, edits, or deletions',()=>{
 const {chat,refs,source,state}=initial();
 assert(c.validSource(source,c.refsFor([...chat,msg('接着写',42)])));
 assert(c.validSource(source,c.refsFor(chat.map(x=>({...x,is_system:true})))));
 const fork=c.refsFor(chat.map((x,i)=>i===5?{...x,swipe_id:1}:x));
 assert(!c.validSource(source,fork));
 assert.equal(c.reconcile(state,fork).scenes.length,0);
 assert.equal(c.reconcile(state,fork).facts.length,0);
 assert(!c.validSource(source,c.refsFor(chat.filter((_,i)=>i!==1))));
 assert.deepEqual(chat,sample());
 assert.equal(c.reconcile(state,refs).invalid,0);
});

test('batch discovery excludes the protected tail and respects existing coverage',()=>{
 const {chat,refs,state}=initial();
 const src=c.chooseBatch(state,refs,{keep:10,maxMessages:12});
 assert.deepEqual([src.start,src.end],[12,23]);
 const short=refs.slice(0,17);
 assert.equal(c.chooseBatch(c.createState(),short),null);
 assert.deepEqual(c.chooseBatch(c.createState(),short,{force:true}),c.makeSource(short,0,6));
 assert.match(c.buildTask(chat,src),/第 12 层/);
 assert.doesNotMatch(c.buildTask(chat,src),/第 24 层/);
});

test('fact timeline on departure, previous value after undo and isolation from branches',()=>{
 const {chat,refs,state}=initial();
 const updated=c.applyCandidate(state,second,c.makeSource(refs,12,23),{refs});
 const lore=c.worldbookView(updated,refs);
 const age=lore.find(x=>x.name==='莱特'),church=lore.find(x=>x.name==='A王国教堂');
 assert.equal(age.value,'20岁');
 assert.deepEqual(age.history.map(x=>x.value),['17岁','20岁']);
 assert.equal(church.mode,'green');
 assert.equal(c.reconcile(updated,refs).pending.length,1);
 const locked=c.setFactMode(updated,church.id,'blue',{lock:true});
 assert.equal(c.worldbookView(locked,refs).find(x=>x.id===church.id).mode,'blue');
 const undone=c.undo(updated);
 assert.equal(c.worldbookView(undone,refs).find(x=>x.id===age.id).value,'17岁');
 const fork=c.refsFor(chat.map((x,i)=>i===15?{...x,mes:'另一条剧情'}:x));
 assert.equal(c.worldbookView(updated,fork).find(x=>x.id===age.id).value,'17岁');
 const pending=c.reconcile(updated,refs).pending[0];
 assert(c.worldbookView(c.resolvePending(updated,pending.id,'accept',refs),refs).some(x=>x.name==='看守'));
});

test('older floors are excluded only when covered or manually selected, with reversible overrides',()=>{
 const {refs,state}=initial();
 const stash=c.updateFloor(c.updateFloor(state,refs[2],'pin'),refs[31],'exclude');
 const p=c.planContext(stash,refs,{keep:10});
 assert(!p.hide.includes(2));
 assert(p.hide.includes(31));
 assert(!p.hide.includes(30));
 assert.deepEqual(p.hide.filter(i=>i>=32),[]);
 assert.equal(c.planContext(c.undo(stash),refs).hide.includes(31),false);
 assert.deepEqual(c.planContext(c.createState(),refs).hide,[]);
});

test('arc supersedes a covered scene, local lore only recalls when triggered, and budgets cap actual formatted memory',()=>{
 const {refs,state}=initial();
 let s=c.applyCandidate(state,second,c.makeSource(refs,12,23),{refs});
 s=c.applyCandidate(s,{title:'王国篇',summary:'从 A 国踏上新旅途。',keywords:['王国旧事']},c.makeSource(refs,0,11),{kind:'arc',refs});
 const next=c.planContext(s,refs,{query:'此刻在B王国'});
 assert(next.summaries.some(x=>x.title==='王国篇'));
 assert(!next.summaries.some(x=>x.title==='初入A王国'));
 assert(!next.lore.some(x=>x.title.includes('教堂')));
 const asked=c.planContext(s,refs,{query:'想起A王国的晓星教堂'});
 assert(asked.lore.some(x=>x.title.includes('教堂')));
 assert(asked.summaries.some(x=>x.title==='初入A王国'));
 const limit=c.planContext(s,refs,{query:'晓星教堂',summaryBudget:70,loreBudget:70,totalBudget:65});
 assert(limit.tokens.summary<=70&&limit.tokens.lore<=70&&limit.tokens.total<=65);
 assert.equal(limit.tokens.total,c.tokenEstimate(limit.text));
 assert(limit.omitted.length);
});

test('malformed model output and stale work fail safely',()=>{
 const {chat,source}=initial();
 assert.throws(()=>c.parseCandidate('待续...'),/JSON/);
 assert.throws(()=>c.parseCandidate({title:'仅标题'}),/总结/);
 assert.throws(()=>c.applyCandidate(c.createState(),first,source,{refs:c.refsFor(chat.slice(1))}),/放弃/);
 assert.equal(c.parseCandidate('\`\`\`json\n{"title":"x","summary":"y"}\n\`\`\`').title,'x');
});

test('manual edits keep their UID, origin, undo and a later suggestion instead of silently overwriting',()=>{
 const {refs,state}=initial();
 const age=c.worldbookView(state,refs).find(x=>x.name==='莱特');
 const edited=c.editFact(state,age.id,{name:'小莱',value:'18岁',aliases:['莱特']},refs);
 assert.equal(c.worldbookView(edited,refs).find(x=>x.id===age.id).value,'18岁');
 const newer=c.applyCandidate(edited,second,c.makeSource(refs,12,23),{refs});
 const latest=c.worldbookView(newer,refs).find(x=>x.id===age.id);
 assert.equal(latest.name,'小莱');
 assert.equal(latest.value,'18岁');
 assert.deepEqual(latest.source,age.source);
 assert(c.reconcile(newer,refs).pending.some(x=>x.reason.includes('手动锁定')));
 assert.equal(c.worldbookView(c.undo(edited),refs).find(x=>x.id===age.id).value,'17岁');
 const original=c.reconcile(newer,refs).pending;
 const accepted=c.resolvePending(newer,original[0].id,'accept',refs);
 assert.equal(c.reconcile(accepted,refs).pending.length,original.length-1);
 assert.deepEqual(c.reconcile(c.undo(accepted),refs).pending,original);
});

test('arc compilation validates ordered contiguous scenes and caps working payload',()=>{
 const {chat,refs,state}=initial();
 const updated=c.applyCandidate(state,second,c.makeSource(refs,12,23),{refs});
 const {scenes}=c.reconcile(updated,refs);
 const combined=c.makeSource(refs,0,23);
 const task=c.buildTask(chat,combined,{kind:'arc',sceneNotes:scenes.toReversed()});
 assert.match(task,/初入A王国/);
 assert.doesNotMatch(task,/第 0 层/);
 assert.throws(()=>c.buildTask(chat,combined,{kind:'arc',sceneNotes:[scenes[1]]}),/连续/);
 const huge=scenes.map(note=>({...note,summary:'天地'.repeat(10_000)}));
 assert.throws(()=>c.buildTask(chat,combined,{kind:'arc',sceneNotes:huge}),/输入过长/);
});

test('resummarizing earlier canon cannot roll back present-day facts',()=>{
 const {refs}=initial();
 let s=c.applyCandidate(c.createState(),second,c.makeSource(refs,12,23),{refs});
 s=c.applyCandidate(s,first,c.makeSource(refs,0,11),{refs});
 const current=c.worldbookView(s,refs).find(x=>x.name==='莱特');
 assert.equal(current.value,'20岁');
 assert.deepEqual(current.history.map(v=>v.value),['17岁','20岁']);
});

test('up to three older arc spines are compact and subordinate to the newest arc',()=>{
 const chat=Array.from({length:60},(_,i)=>msg('第 '+i+' 层',i)),refs=c.refsFor(chat);
 let s=c.createState();
 for(let i=0;i<5;i++){
  const source=c.makeSource(refs,i*5,i*5+4);
  s=c.applyCandidate(s,{title:i+'篇',summary:'开场须知。'+'冗长背景'.repeat(50)},source,{kind:'arc',refs});
 }
 const plan=c.planContext(s,refs);
 assert.equal(plan.summaries.length,4);
 assert.equal(plan.summaries.find(x=>x.title==='1篇').text,'【1篇】开场须知。［简目］');
 assert(plan.summaries.find(x=>x.title==='4篇').text.length>60);
});
