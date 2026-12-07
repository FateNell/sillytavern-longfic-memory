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
 assert.equal(m.getView().mode,'off');await m.onAction('settings',{mode:'preview',keep:3});assert.equal(m.getView().keep,10);
 await m.onAction('review',{kind:'scene'});assert.equal(f.calls(),1);
 assert.equal(m.getView().pending.title,'王国篇');assert.equal(m.getView().chapters.length,0);
 await m.onAction('apply');assert.equal(m.getView().chapters.length,1);assert.equal(m.getView().disputed.length,1);assert.equal(m.getView().lore[0].content,'17 岁');
 assert.equal((await dispatch(m,chat)).length,25);assert.equal(f.prompt(),'');
 assert.deepEqual(chat,base);assert(c.chatMetadata[KEY].state.scenes.length);
 await m.onAction('export-lore');assert.equal(f.files['长篇记忆台-世界书.json'].entries[0].constant,true);
});
test('auto excludes covered copies only, preserves last ten and original chat, handles pin, quiet and low context',async()=>{
 const f=fixture(),{m,c,chat}=f,base=structuredClone(chat);
 await m.onAction('settings',{mode:'auto'});await m.onAction('review',{kind:'scene'});assert.equal(m.getView().pending,null);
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
