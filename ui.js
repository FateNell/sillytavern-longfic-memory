// SillyTavern Longfic Memory UI. No HTML from model output or chat data.
const defaults = {mode:'manual',keep:10,summaryBudget:2000,loreBudget:2000,totalBudget:4000};
const tabs = [['current','本轮上下文'],['chapters','篇章'],['lore','世界书'],['floors','楼层']];
const lights = {blue:'蓝灯 · 常驻',green:'绿灯 · 关键词',off:'停用'};
const list = x=>Array.isArray(x)?x:[];
const s = x=>String(x??'');
const digits = x=>Number.isFinite(Number(x))?Math.max(0,Number(x)).toLocaleString('zh-CN'):'—';
function node(tag,cls='',value){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(value!==undefined)el.textContent=s(value);
    return el;
}
function put(parent,...children){for(const c of children)if(c)parent.append(c);return parent;}

/** getView returns the current plain-data view; onAction(type,data) can return a Promise. */
export function mountUI({getView,onAction}){
    let selected='current',error='',waiting=false,loreFilter='',query='',limit=30,expanded=false;
    let view={},seenChat=null,focusOrigin=null;
    const open=node('button','lfm-launch','记忆');
    open.type='button';open.setAttribute('aria-haspopup','dialog');
    open.setAttribute('aria-label','打开长篇记忆台');
    const dialog=node('dialog','lfm-dialog');dialog.id='lfm-dialog';open.setAttribute('aria-controls',dialog.id);
    dialog.setAttribute('aria-labelledby','lfm-heading');
    const top=node('header','lfm-top'),label=node('h2','','长篇记忆台'),subtitle=node('span','lfm-subtitle');
    label.id='lfm-heading';
    const expand=button('展开全屏','',()=>{expanded=!expanded;dialog.classList.toggle('lfm-full',expanded);expand.textContent=expanded?'还原抽屉':'展开全屏';expand.setAttribute('aria-pressed',String(expanded));});
    expand.setAttribute('aria-pressed','false');
    const close=button('关闭','',()=>dialog.close());
    put(top,put(node('div'),label,subtitle),put(node('div','lfm-line'),expand,close));
    const nav=node('div','lfm-tabs');nav.setAttribute('role','tablist');nav.setAttribute('aria-label','记忆台页面');
    const status=node('div','lfm-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const body=node('section','lfm-body');body.id='lfm-panel';body.setAttribute('role','tabpanel');
    put(dialog,top,nav,status,body);put(document.body,open,dialog);
    open.addEventListener('click',()=>{focusOrigin=document.activeElement;refresh();if(!dialog.open)dialog.showModal();refresh(true);(nav.querySelector('[aria-selected="true"]')||close).focus({preventScroll:true});});
    dialog.addEventListener('close',()=>{(focusOrigin?.isConnected?focusOrigin:open).focus({preventScroll:true});focusOrigin=null;});
    dialog.addEventListener('click',e=>{if(e.target===dialog){const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close();}});
    function button(label,klass,fn,disabled=false,key=''){
        const el=node('button',klass,label);el.type='button';el.disabled=Boolean(disabled);
        if(key)el.dataset.focusKey=key;
        el.addEventListener('click',fn);return el;
    }
    function act(type,data={},opts={}){
        if(waiting||view.busy)return;
        waiting=true;error='';status.textContent='处理中…';dialog.setAttribute('aria-busy','true');
        return Promise.resolve().then(()=>onAction(type,data)).then(()=>{
            if(opts.close&&dialog.open)dialog.close();
        }).catch(e=>{error=s(e?.message||e||'操作未完成');}).finally(()=>{
            waiting=false;dialog.removeAttribute('aria-busy');refresh(true);
        });
    }
    const action=(label,type,data,klass='',disabled=false,key='')=>button(label,klass,()=>act(type,data),view.busy||waiting||disabled,key);
    function pickTab(id,focus=false){
        if(selected!==id){selected=id;body.scrollTop=0;}
        refresh();
        if(focus)nav.querySelector('[aria-selected="true"]')?.focus({preventScroll:true});
    }
    function field(label,el){return put(node('label','lfm-field'),node('span','',label),el);}
    function option(v,label,chosen){const el=node('option','',label);el.value=v;el.selected=v===chosen;return el;}
    function select(values,value){const el=node('select');for(const [id,label] of values)el.append(option(id,label,value));return el;}
    function input(type,value,{min,max,step,placeholder}={}){
        const el=node('input');el.type=type;if(value!==undefined)el.value=s(value);
        if(min!==undefined)el.min=s(min);if(max!==undefined)el.max=s(max);if(step!==undefined)el.step=s(step);
        if(placeholder)el.placeholder=placeholder;return el;
    }
    function para(t,muted=true){return node('p',muted?'lfm-muted':'lfm-text',t);}
    function box(label,text){return put(node('section','lfm-box'),node('h3','',label),text?para(text):null);}
    function details(title){const el=node('details','lfm-details');el.append(node('summary','',title));return el;}
    function form(fields,onSubmit,label='保存'){
        const el=node('form','lfm-form');
        for(const f of fields)el.append(f);
        const submit=node('button','lfm-primary',label);submit.type='submit';submit.disabled=waiting||view.busy;el.append(submit);
        el.addEventListener('submit',e=>{e.preventDefault();onSubmit();});return el;
    }
    function renderedCurrent(){
        const result=node('div','lfm-stack'),usage=view.usage||{},settings={...defaults,...view};
        const meter=box('记忆用量','这是记忆占用，不含酒馆原有提示词、聊天原文与生成预留。');
        const count=node('strong','lfm-meter-count',(usage.estimated?'约 ':'')+digits(usage.total??0)+' / '+digits(settings.totalBudget)+' token');
        const progress=node('progress');progress.setAttribute('aria-label','本轮预计使用的记忆 token');progress.max=Math.max(1,Number(settings.totalBudget)||4000);progress.value=Math.max(0,Number(usage.total)||0);
        put(meter,count,progress,para('摘要 '+digits(usage.summary??0)+' · 世界书和召回 '+digits(usage.lore??0)));
        const rows=box(['auto','manual'].includes(view.mode)?'本轮拟用记忆':'拟用记忆 · 不注入',['auto','manual'].includes(view.mode)?'发送时会随本轮容量和最新原文重新核对。':'预览不代表这些内容已发给模型。');
        const items=list(view.current);
        if(!items.length)rows.append(para('这轮没有选入插件记忆。'));
        for(const x of items){
            const item=details(s(x.title||x.kind||'未命名')+' · '+digits(x.tokens??0)+' token');
            put(item,x.reason?para(x.reason):null,x.content?para(x.content,false):null);
            rows.append(item);
        }
        const config=details('自动模式和预算');config.dataset.keepOpen='settings';
        const mode=select([['manual','仅手动整理 · 正常使用记忆'],['auto','自动整理 · 达阈值额外请求'],['preview','仅预览 · 不注入'],['off','停用插件']],settings.mode);
        const keep=input('number',settings.keep,{min:10,max:200}),summary=input('number',settings.summaryBudget,{min:0,max:40000}),
          lore=input('number',settings.loreBudget,{min:0,max:40000}),total=input('number',settings.totalBudget,{min:0,max:40000});
        for(const item of [keep,summary,lore,total])item.required=true;
        const settingForm=form([field('整理模式',mode),put(node('div','lfm-grid'),field('保留最近楼层',keep),field('记忆总上限（token）',total),field('摘要上限（token）',summary),field('世界书及召回上限',lore))],
          ()=>act('settings',{mode:mode.value,keep:Number(keep.value),summaryBudget:Number(summary.value),loreBudget:Number(lore.value),totalBudget:Number(total.value)}),'应用设置');
        put(config,para('默认仅手动整理；正常续写不会额外请求整理模型。最近原文可整理，但不自动隐藏。'),settingForm);
        put(result,renderedPending(),renderedReview(false),meter,rows,config,put(node('div','lfm-line'),action('撤销上一次记忆更新','undo',{},'',view.canUndo===false,'undo'),action('导出记忆备份','export-memory',{},'',false,'export-memory')));
        return result;
    }
    function renderedPending(){
        if(!view.pending)return null;
        const panel=box(view.pending.title||'待确认的记忆更新',(view.pending.source?view.pending.source+' · ':'')+'确认前不会写入任何新记忆。');
        panel.classList.add('lfm-review');
        for(const x of list(view.pending.items)){
            put(panel,put(node('div','lfm-review-row'),node('strong','',x.title),x.content?para(x.content,false):null));
        }
        put(panel,put(node('div','lfm-line'),action('应用这次更新','apply',{},'lfm-primary',false,'apply'),action('不应用','dismiss',{},'',false,'dismiss')));
        return panel;
    }
    function renderedReview(full){
        const d=view.diagnostics||{}, ready=d.ready, last=d.requestInfo;
        const stateByMode={manual:'仅手动整理：续写时会使用已有记忆，不额外请求整理模型。',auto:d.autoPaused?'上次自动整理失败，已暂停，不会反复请求。可手动重试。':d.autoReady?'已达到自动整理条件。下一次生成结束后会检查并整理。':'自动整理：首批至少 4 条正文；以后等旧内容攒够一批。',preview:'仅预览：不会自动调用整理模型，也不会注入或隐藏。',off:'插件已停用。'};
        const group=box('主动整理',stateByMode[view.mode]);
        group.append(para('正文 '+digits(d.storyCount??0)+' 条 · 小结 '+digits(d.scenes??0)+' 篇 · 设定 '+digits(d.known??0)+' 条'));
        if(last)group.append(para([last.range,last.state,last.detail,'本次打开聊天已发起 '+digits(last.calls)+' 次整理'].filter(Boolean).join(' · ')));
        if(!d.storyCount)group.append(para('写下一条故事消息就可以试。手动整理不要求超过 10 条。'));
        const disabled=waiting||view.busy||view.mode==='off'||Boolean(view.pending);
        if(!full){
            put(group,ready?para('候选范围：第 '+ready.from+'–'+ready.to+' 条。过长会按完整楼层缩小本批，近期原文不会被隐藏。'):null,
             put(node('div','lfm-line'),
                 action('整理下一批 · 1 次请求','review',{kind:'scene'},'lfm-primary',disabled||!ready,'review-quick'),
                 button('自选楼层','',()=>pickTab('chapters',true),!d.storyCount,'review-range')));
            return group;
        }
        const track=input('text','',{placeholder:'标题（可选）'});track.maxLength=80;
        const from=input('number',ready?.from??'',{min:1,max:d.totalFloors||1,step:1,placeholder:'从 1 开始'});
        const to=input('number',ready?.to??'',{min:1,max:d.totalFloors||1,step:1,placeholder:'最后一条'});
        from.required=to.required=true;
        const run=form([field('场景或篇名',track),put(node('div','lfm-grid'),field('起始楼层',from),field('结束楼层',to))],
            ()=>act('review',{kind:'scene',from:Number(from.value),to:Number(to.value),title:track.value.trim()}),'整理所选楼层 · 1 次请求');
        run.querySelector('button').disabled=disabled||!d.storyCount;
        put(group,para('提交后先给草稿。此处可选近期消息；隐藏规则独立。长旧档每次最多选 36 条正文，可分批补齐。'),
            run,button('结束本篇 · 生成大结','',()=>act('review',{kind:'arc',title:track.value.trim()}),disabled||!d.scenes,'review-arc'));
        return group;
    }
    function renderedChapters(){
        const result=node('div','lfm-stack');
        put(result,renderedPending(),renderedReview(true));
        const xs=list(view.chapters);
        if(!xs.length)result.append(para('还没有剧情摘要。'));
        for(const x of xs.slice(0,limit)){
            const el=details(x.title||'未命名摘要');el.dataset.keepOpen='chapter:'+s(x.id);
            put(el,put(node('div','lfm-meta'),node('span','lfm-chip',x.kind==='arc'?'篇章大结':'场景小结'),x.archived?node('span','lfm-chip','已归档'):null),para(x.content,false));
            put(el,put(node('div','lfm-line'),action('仅本轮引用','recall',{id:x.id},'',false,'recall:'+x.id),sourceButton(x)));
            result.append(el);
        }
        more(result,xs.length);
        return result;
    }
    function sourceButton(x){
        if(x.source===undefined||x.source===null||x.source==='')return null;
        return button('回看原文','',()=>act('jump',{id:x.id,source:x.source},{close:true}),view.busy||waiting,'source:'+x.id);
    }
    function renderedLore(){
        const result=node('div','lfm-stack');
        const intro=box('故事世界书','插件单独管理这些条目，不会覆盖或自动挂载原生世界书。需要迁移时可导出，再从酒馆原生编辑器导入。');
        intro.append(action('导出原生世界书','export-lore',{},'',false,'export-lore'));result.append(intro);
        if(list(view.disputed).length){
            const review=box('设定待确认 · '+list(view.disputed).length,'这些推断不会自动进入上下文。');
            review.classList.add('lfm-review');
            for(const x of list(view.disputed)){
                const item=details(x.title||'待确认设定');item.dataset.keepOpen='disputed:'+s(x.id);
                put(item,x.content?para(x.content,false):null,x.reason?para(x.reason):null,
                    x.evidence?para('依据：'+(Array.isArray(x.evidence)?x.evidence.map(s).join('；'):s(x.evidence))):null,
                    put(node('div','lfm-line'),
                        action('确认写入','fact-review',{id:x.id,decision:'accept'},'lfm-primary',false,'confirm:'+x.id),
                        action('忽略建议','fact-review',{id:x.id,decision:'dismiss'},'',false,'dispute:'+x.id),
                        sourceButton(x)));
                review.append(item);
            }
            result.append(review);
        }
        const search=input('search',query,{placeholder:'搜人物、别名、地区、设定'});
        search.dataset.focusKey='lore-search';
        const filter=select([['','全部灯色'],...Object.entries(lights)],loreFilter);
        filter.dataset.focusKey='lore-filter';
        let collection=node('section','lfm-stack');collection.setAttribute('aria-label','世界书检索结果');
        const draw=()=>{
            const needle=query.trim().toLocaleLowerCase();
            const xs=list(view.lore).filter(x=>(!loreFilter||x.mode===loreFilter)&&(!needle||
                [x.title,x.content,...list(x.keys)].some(v=>s(v).toLocaleLowerCase().includes(needle))));
            collection.replaceChildren();
            if(!xs.length)collection.append(para('没有符合条件的条目。'));
            for(const x of xs.slice(0,limit)){
                const el=details(x.title||'未命名条目');el.dataset.keepOpen='lore:'+s(x.id);
                const light=node('span','lfm-chip lfm-light-'+(Object.hasOwn(lights,x.mode)?x.mode:'off'),lights[x.mode]||'停用');
                put(el.querySelector('summary'),light,x.locked?node('span','lfm-chip','已锁定'):null);
                const title=input('text',x.entity||x.title);title.required=true;title.maxLength=100;
                const content=node('textarea');content.value=s(x.content);content.rows=4;content.required=true;
                const keys=input('text',list(x.keys).join('，'),{placeholder:'中文逗号分隔'});
                const mode=select(Object.entries(lights),x.mode||'off');
                const locked=input('checkbox');locked.checked=Boolean(x.locked);
                put(el,form([field('标题',title),field('设定',content),field('触发词',keys),
                    put(node('div','lfm-grid'),field('灯色',mode),field('锁定条目，自动整理不覆盖',locked))],()=>act('lore',{id:x.id,title:title.value.trim(),content:content.value.trim(),
                     keys:[...new Set(keys.value.split(/[,，、\n]/u).map(k=>k.trim()).filter(Boolean))],mode:mode.value,locked:locked.checked})),
                    put(node('div','lfm-line'),sourceButton(x),action('仅本轮引用','recall',{id:x.id},'',false,'recall:'+x.id)));
                collection.append(el);
            }
            more(collection,xs.length);
        };
        search.addEventListener('input',()=>{query=search.value;limit=30;draw();});filter.addEventListener('change',()=>{loreFilter=filter.value;limit=30;draw();});
        put(result,put(node('div','lfm-grid'),field('搜索',search),field('状态',filter)),collection);
        draw();return result;
    }
    function renderedFloors(){
        const result=node('div','lfm-stack');
        result.append(box('原文楼层',(['auto','manual'].includes(view.mode)?'':'下方为拟定规则，当前模式不会实际隐藏。')+'隐藏只影响发给模型的上下文，原文不删。这里按最新到最早显示。'));
        const floors=list(view.floors);
        if(!floors.length)result.append(para('没有可显示的聊天楼层。'));
        const checks=new Map(),bars=node('div','lfm-line'),pick=()=>[...checks].filter(([,o])=>o.checked).map(([id])=>id);
        const hide=button('隐藏所选','',()=>act('floorBatch',{ids:pick(),hidden:true}),true,'batch-hide');
        const show=button('恢复所选','',()=>act('floorBatch',{ids:pick(),hidden:false}),true,'batch-show');
        function toggle(){hide.disabled=show.disabled=!pick().length||waiting||view.busy;}
        for(const x of floors.slice(0,limit)){
            const boxEl=node('article','lfm-floor'), cb=input('checkbox');
            cb.disabled=!!x.protected;
            cb.setAttribute('aria-label','选中'+s(x.title||('楼层 '+x.id)));
            cb.addEventListener('change',toggle);checks.set(x.id,cb);
            const heading=put(node('div','lfm-line'),cb,node('strong','',x.title||('楼层 '+x.id)),node('span','lfm-chip',x.pinned?'已固定':x.protected?'近期保护':x.hidden?'拟隐藏':x.covered?'已总结':'保留原文'));
            const text=details('查看原文');text.dataset.keepOpen='floor:'+s(x.id);text.append(para(x.content,false));
            put(boxEl,heading,text,put(node('div','lfm-line'),action(x.hidden?'恢复给模型':'从上下文隐藏','floor',{id:x.id,hidden:!x.hidden},'',!!x.protected,'hidden:'+x.id),
                action(x.pinned?'取消固定':'固定保留','floor',{id:x.id,pinned:!x.pinned},'',false,'pin:'+x.id)));
            result.append(boxEl);
        }
        if(floors.length){
            put(bars,button('全选本页','',()=>{const chosen=[...checks.values()];const next=!chosen.every(x=>x.checked);for(const x of chosen)x.checked=next;toggle();},view.busy||waiting,'batch-select'),hide,show);
            result.children[0].after(bars);
        }
        more(result,floors.length);return result;
    }
    function more(target,total){
        if(total>limit)target.append(button('再显示 30 条（已显示 '+limit+' / '+total+'）','lfm-more',()=>{limit+=30;refresh();},false,'more'));
    }
    function refresh(force=false){
        // Do not rebuild a closed panel on every streaming chunk/event.
        try{view=getView()||{};}catch(e){view={active:false,status:s(e?.message)};}
        open.disabled=view.active===false;
        if(!dialog.open&&focusOrigin===null&&document.activeElement!==open)return;
        if(seenChat!==view.chatId&&view.chatId!==undefined){force=true;seenChat=view.chatId;query='';loreFilter='';limit=30;body.scrollTop=0;}
        const before=document.activeElement,focusKey=before?.dataset?.focusKey,tabFocus=nav.contains(before), scroll=body.scrollTop;
        const openDetails=new Set([...body.querySelectorAll('details[open][data-keep-open]')].map(x=>x.dataset.keepOpen));
        subtitle.textContent=s(view.chatName||'按故事存档')+' · '+({off:'暂停整理',preview:'预览模式',auto:'自动整理'}[view.mode]||'预览模式');
        const updatedStatus=error||view.status||(view.busy?'正在整理记忆…':'')||list(view.warnings).join('；');if(status.textContent!==updatedStatus)status.textContent=updatedStatus;
        status.classList.toggle('lfm-error',Boolean(error));
        if(!force&&before&&dialog.open&&body.contains(before)&&['INPUT','TEXTAREA','SELECT'].includes(before.tagName)&&!waiting&&!view.busy&&!error)return;
        nav.replaceChildren();
        for(let n=0;n<tabs.length;n++){
            const [id,title]=tabs[n],selectedHere=selected===id;
            const btn=button(title,'',()=>{limit=30;pickTab(id,true);});
            btn.id='lfm-tab-'+id;btn.setAttribute('role','tab');btn.setAttribute('aria-controls',body.id);
            btn.setAttribute('aria-selected',String(selectedHere));btn.tabIndex=selectedHere?0:-1;
            btn.addEventListener('keydown',e=>{
                const to=({ArrowLeft:(n+tabs.length-1)%tabs.length,ArrowRight:(n+1)%tabs.length,Home:0,End:tabs.length-1})[e.key];
                if(to!==undefined){e.preventDefault();limit=30;pickTab(tabs[to][0],true);}
            });nav.append(btn);
        }
        body.setAttribute('aria-labelledby','lfm-tab-'+selected);
        const render={current:renderedCurrent,chapters:renderedChapters,lore:renderedLore,floors:renderedFloors}[selected];
        body.replaceChildren(view.active===false?para('先打开一个聊天故事，再管理它的记忆。'):render());
        for(const x of body.querySelectorAll('details[data-keep-open]'))if(openDetails.has(x.dataset.keepOpen))x.open=true;
        body.scrollTop=scroll;
        if(tabFocus)nav.querySelector('[aria-selected="true"]')?.focus({preventScroll:true});
        else if(focusKey)[...body.querySelectorAll('[data-focus-key]')].find(b=>b.dataset.focusKey===focusKey)?.focus({preventScroll:true});
    }
    refresh();
    return {refresh:()=>refresh(),destroy(){if(dialog.open)dialog.close();open.remove();dialog.remove();}};
}
