'use strict';
const $ = id => document.getElementById(id);
const EXAMPLE = `public class Example {
    public static int categorize(int value) {
        if (value < 0) {
            return -1;
        } else if (value == 0) {
            return 0;
        }
        int result = 0;
        for (int i = 0; i < value; i++) {
            if (i % 2 == 0) {
                result += 2;
            } else {
                result += 1;
            }
        }
        return result;
    }

    public static int countdown(int n) {
        int count = 0;
        while (n > 0) {
            n--;
            if (n == 2) continue;
            count++;
            if (count >= 6) break;
        }
        return count;
    }
}`;
const TYPES = ['node', 'edge', 'edge-pair', 'prime'];
const LABELS = {'node':'Node','edge':'Edge','edge-pair':'Edge pair','prime':'Prime path'};
let allMethods = [], current = null, testsByMethod = {}, activeTab = 'graph', zoom = 1, highlighted = [], selectedNode = null, noticeTimer;
let graphView=null, drawSequence=0;
let analyzedSource=null,analysisSequence=0;
let coverageByMethod=new WeakMap();
const emptyCoverage=new TraceCoverage([]);

function escapeHTML(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function toast(message){const t=$('toast');t.textContent=message;t.classList.add('show');clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>t.classList.remove('show'),3200);}
function tests(){return current?(testsByMethod[current.id]||[]):[];}
function coverageFor(method=current){
  if(!coverageByMethod.has(method))coverageByMethod.set(method,new TraceCoverage(method.requirements));
  return coverageByMethod.get(method);
}
function summary(){return current?coverageFor().summary:emptyCoverage.summary;}
function updateSourceCount(){$('source-lines').textContent=$('source').value.split('\n').length+' lines';}
async function requestAnalysis(code){
  const response=await fetch('/api/analyze',{method:'POST',headers:{'Content-Type':'text/plain; charset=UTF-8'},body:code});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||'Analysis failed.');
  return data.methods;
}
function analysisBusy(busy){
  $('analyze-btn').disabled=busy;$('import-btn').disabled=busy;
  $('example-btn').disabled=busy;
  $('analyze-btn').innerHTML=busy?'Analyzing...':'<span>&#x2301;</span> Analyze source <span class="arrow">&rarr;</span>';
}
function installAnalysis(methods,code,traces={},coverage=new WeakMap(),index=0){
  allMethods=methods;analyzedSource=code;testsByMethod=traces;coverageByMethod=coverage;
  highlighted=[];selectedNode=null;
  $('method-select').innerHTML=methods.map((m,i)=>`<option value="${i}">${escapeHTML(m.name)}</option>`).join('');
  selectMethod(index);
}
function reportError(message=''){
  $('report-error').textContent=message;$('report-error').hidden=!message;
}
async function analyze(){
  const code=$('source').value.trim(),sequence=++analysisSequence;
  analysisBusy(true);reportError();
  try{
    const methods=await requestAnalysis(code);if(sequence!==analysisSequence)return false;
    installAnalysis(methods,code);switchTab('graph');
    toast(`Analyzed ${methods.length} Java method${methods.length===1?'':'s'}.`);return true;
  }catch(error){
    if(sequence===analysisSequence){toast('Analysis error: '+error.message);$('notices').textContent='Analysis error: '+error.message;}
    return false;
  }finally{if(sequence===analysisSequence)analysisBusy(false);}
}
async function importReport(report){
  FlowReport.validate(report);
  const code=report.source===undefined?analyzedSource:report.source.trim();
  if(!code)throw new Error('This older report has no source code. Analyze its original Java source first, then import it again.');
  const sequence=++analysisSequence;analysisBusy(true);reportError();
  try{
    // Analyze first, then validate every trace before replacing any current work.
    const methods=await requestAnalysis(code);
    if(sequence!==analysisSequence)return null;
    const signature=FlowReport.signature(report.graph);
    const index=methods.findIndex(m=>m.name===report.method&&FlowReport.signature(m)===signature);
    if(index<0)throw new Error(report.source===undefined?
      'This older report does not match the analyzed source. Analyze its original Java source first, then import it again.':
      'The report graph does not match its source code. Your current work has been kept.');
    const method=methods[index],imported=FlowReport.traces(method,report.traces);
    const staged={},coverage=new WeakMap(),sameSource=code===analyzedSource;
    if(sameSource)for(const previous of allMethods){
      const previousTraces=testsByMethod[previous.id]||[];if(!previousTraces.length)continue;
      const target=methods.find(m=>m.name===previous.name&&FlowReport.signature(m)===FlowReport.signature(previous));
      if(!target)throw new Error('The current traces do not match the fresh analysis. Your current work has been kept.');
      staged[target.id]=FlowReport.traces(target,previousTraces);
    }
    const traces=staged[method.id]||[];let added=0;
    for(const trace of imported){
      if(traces.some(t=>t.name===trace.name&&t.path.length===trace.path.length&&t.path.every((id,i)=>id===trace.path[i])))continue;
      traces.push(trace);added++;
    }
    staged[method.id]=traces;
    for(const m of methods)if(staged[m.id]?.length){
      const cache=new TraceCoverage(m.requirements);for(const trace of staged[m.id])cache.add(trace);coverage.set(m,cache);
    }
    if(!sameSource){$('source').value=code;updateSourceCount();}
    installAnalysis(methods,code,staged,coverage,index);switchTab('tests');
    toast(`Imported ${added} trace${added===1?'':'s'} for ${method.name}.`);
    return {added,method:method.name};
  }finally{if(sequence===analysisSequence)analysisBusy(false);}
}
async function importReportFile(file){
  if(!file)return null;
  if(file.size>FlowReport.maxBytes)throw new Error('The report exceeds the 25 MB import limit.');
  return importReport(FlowReport.parse(await file.text()));
}
function selectMethod(index){
  current=allMethods[index]||null;highlighted=[];selectedNode=null;zoom=1;
  graphView=current?new FlowGraphView(current):null;
  if(graphView)graphView.setGrouping($('group-statements').checked);
  $('method-select').value=String(index);
  $('method-description').textContent=current?`${current.nodes.length} nodes and ${current.edges.length} edges in this method.`:'Each method gets an independent control-flow graph.';
  $('node-detail').hidden=true;
  $('graph-title').textContent=current?current.name:'Control flow graph';
  $('graph-subtitle').textContent=current?'Directed flow from ENTRY to EXIT':'Analyze a Java method to generate its CFG.';
  updateAll();
}
function updateAll(){
  if(current){
    const s=summary();let covered=s.covered.size,total=current.requirements.length;
    $('stat-nodes').textContent=current.nodes.length;
    $('stat-edges').textContent=current.edges.length;
    $('stat-prime').textContent=s.totals.prime.total;
    $('stat-coverage').innerHTML=`${total?Math.round(covered/total*100):0}<span class="pct">%</span>`;
    $('coverage-caption').textContent=`${covered} of ${total} requirements covered`;
    $('overall-progress').style.width=(total?covered/total*100:0)+'%';
    $('requirements-count').textContent=total;
    $('tests-count').textContent=tests().length;
    $('notices').innerHTML=`<b>Modeling note</b> ${escapeHTML(current.warnings.join(' '))} Suggested paths are graph-valid, not guaranteed semantically feasible. Only externally observed traces establish execution evidence; simulations are hypothetical and may be infeasible.`;
  }
  drawGraph();renderRequirements();renderTests();
}
function switchTab(tab){
  activeTab=tab;
  for(const t of ['graph','requirements','tests']){
    $('tab-'+t).classList.toggle('active',t===tab);
    $('panel-'+t).classList.toggle('active',t===tab);
  }
  $('zoom-out').disabled=tab!=='graph';$('zoom-in').disabled=tab!=='graph';$('zoom-reset').disabled=tab!=='graph';
  if(tab==='graph')drawGraph();if(tab==='requirements')renderRequirements();if(tab==='tests')renderTests();
}
const NS='http://www.w3.org/2000/svg';
function svgEl(tag,attrs={},parent){
  const el=document.createElementNS(NS,tag);
  for(const [key,value] of Object.entries(attrs))el.setAttribute(key,String(value));
  if(parent)parent.appendChild(el);return el;
}
async function drawGraph(){
  const sequence=++drawSequence,view=graphView,svg=$('graph');
  $('zoom-display').textContent=Math.round(zoom*100)+'%';
  if(!view){svg.replaceChildren();return;}
  $('graph-status').textContent='Arranging graph...';
  let layout;
  try{layout=await view.getLayout();}
  catch(error){
    if(sequence!==drawSequence)return;
    svg.replaceChildren();$('graph-status').textContent='Could not arrange graph. Try analyzing again.';
    toast('Graph layout failed: '+error.message);return;
  }
  if(sequence!==drawSequence||view!==graphView)return;
  svg.replaceChildren();
  svg.setAttribute('width',Math.round(layout.width*zoom));svg.setAttribute('height',Math.round(layout.height*zoom));
  svg.setAttribute('viewBox',`0 0 ${layout.width} ${layout.height}`);
  $('graph-subtitle').textContent=`${layout.nodes.length} visible blocks \u00b7 ${current.nodes.length} statement nodes`;
  $('graph-status').textContent='';
  const defs=svgEl('defs',{},svg);
  for(const [id,color] of [['arrow','#8e9bb1'],['arrow-on','#d38b24']]){
    const marker=svgEl('marker',{id,viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:7,markerHeight:7,orient:'auto'},defs);
    svgEl('path',{d:'M0,0 L10,5 L0,10 Z',fill:color},marker);
  }
  const selectedEdges=new Set(),selectedNodes=new Set(highlighted);
  for(let i=0;i<highlighted.length-1;i++)selectedEdges.add(highlighted[i]+'_'+highlighted[i+1]);
  const edgeG=svgEl('g',{},svg),labels=[];
  for(const edge of layout.edges){
    const route=layout.routes.get(edge.id),isOn=selectedEdges.has(edge.key);
    for(const section of route.sections||[]){
      const points=[section.startPoint,...section.bendPoints||[],section.endPoint];
      const d=points.map((p,i)=>`${i?'L':'M'} ${p.x} ${p.y}`).join(' ');
      svgEl('path',{d,class:'graph-edge-halo','aria-hidden':'true'},edgeG);
      const el=svgEl('path',{d,class:'graph-edge'+(isOn?' selected':''),'data-edge-id':edge.id,'data-from':edge.from,'data-to':edge.to,'marker-end':isOn?'url(#arrow-on)':'url(#arrow)'},edgeG);
      svgEl('title',{},el).textContent=`${edge.from} \u2192 ${edge.to}${edge.label?' \u00b7 '+edge.label:''}`;
    }
    for(const label of route.labels||[])labels.push({...label,selected:isOn});
  }
  const nodeG=svgEl('g',{},svg);
  for(const node of layout.nodes){
    const p=layout.positions.get(node.id),grouped=node.type==='block';
    const selected=node.members.filter(n=>selectedNodes.has(n.id));
    const isOn=selected.length>0,partial=isOn&&selected.length<node.members.length;
    const kind=node.type;
    const bg=kind==='entry'||kind==='exit'?'#eafaf3':kind==='decision'?'#fff9ec':kind==='return'?'#fceef1':'#f3efff';
    const stroke=kind==='entry'||kind==='exit'?'#83c8ad':kind==='decision'?'#e8c28d':kind==='return'?'#efb8c6':'#c7b8f9';
    const description=grouped?`${node.members.length} statements. ${node.members.map(n=>n.id+' '+n.label).join('; ')}. Click for details or expand.`:node.members[0].id+' '+node.members[0].label;
    const g=svgEl('g',{class:'graph-node'+(isOn?' selected':'')+(partial?' partial':''),tabindex:0,role:'button','aria-label':description,'data-node-id':node.id,'aria-controls':'node-detail'},nodeG);
    svgEl('rect',{x:p.x,y:p.y,width:p.width,height:p.height,rx:10,fill:bg,stroke:isOn?'#d38b24':stroke},g);
    if(grouped){
      const title=svgEl('text',{x:p.x+12,y:p.y+19,class:'graph-block-heading'},g);
      title.textContent=`${node.members.length} statements${isOn?' \u00b7 '+selected.length+' highlighted':''}`;
      svgEl('text',{x:p.x+p.width-12,y:p.y+19,class:'graph-expand-icon','text-anchor':'end'},g).textContent='\u229e';
      node.members.forEach((member,i)=>{
        const y=p.y+39+i*20;
        if(selectedNodes.has(member.id))svgEl('rect',{x:p.x+5,y:y-14,width:p.width-10,height:19,rx:4,fill:'#ffdfad',stroke:'none',class:'graph-statement-highlight'},g);
        svgEl('text',{x:p.x+12,y,class:'graph-node-id'},g).textContent=member.id;
        svgEl('text',{x:p.x+58,y,class:'graph-statement'},g).textContent=FlowGraphView.statement(member.label);
      });
    }else{
      svgEl('text',{x:p.x+12,y:p.y+17,class:'graph-node-id'},g).textContent=node.id;
      const lines=FlowGraphView.labelLines(node.members[0].label),start=p.y+(p.height+18)/2+(lines.length===1?4:-4);
      lines.forEach((line,i)=>{svgEl('text',{x:p.x+p.width/2,y:start+i*16,class:'graph-node-label','text-anchor':'middle'},g).textContent=line;});
    }
    svgEl('title',{},g).textContent=description;
    const activate=()=>grouped?showBlock(node):showNode(node.members[0]);
    g.addEventListener('click',activate);
    g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate();}});
  }
  // Label positions are supplied to the router, with a backing plate for legibility.
  const labelG=svgEl('g',{'pointer-events':'none'},svg);
  for(const label of labels){
    svgEl('rect',{x:label.x,y:label.y,width:label.width,height:label.height,rx:5,class:'graph-label-background'},labelG);
    svgEl('text',{x:label.x+label.width/2,y:label.y+15,class:'graph-edge-label'+(label.selected?' selected':''),'text-anchor':'middle'},labelG).textContent=label.text;
  }
}
function showBlock(block){
  const detail=$('node-detail');detail.hidden=false;
  detail.innerHTML=`<div class="block-detail-heading"><strong>${block.members.length} straight-line statements</strong><button class="outlined-btn" id="toggle-block">Expand block</button></div><p class="block-detail-hint">Coverage and traces use the original node IDs below.</p><div class="block-statements">${block.members.map(n=>`<button class="block-statement" data-member="${escapeHTML(n.id)}"><strong>${escapeHTML(n.id)}</strong><span>Line ${n.line}</span><code>${escapeHTML(n.label)}</code></button>`).join('')}</div>`;
  $('toggle-block').addEventListener('click',()=>toggleBlock(block.id));
  detail.querySelectorAll('[data-member]').forEach(button=>button.addEventListener('click',()=>showNode(current.nodes.find(n=>n.id===button.dataset.member))));
}
async function toggleBlock(id){
  const view=graphView;view.toggleBlock(id);$('node-detail').hidden=true;
  await drawGraph();
  if(view!==graphView)return;
  const block=view.blocks.find(b=>b.id===id);
  const target=view.expanded.has(id)?block.members[0].id:id;
  document.querySelector(`[data-node-id="${target}"]`)?.focus({preventScroll:true});
}
function showNode(node){
  selectedNode=node;
  const d=$('node-detail');d.hidden=false;
  d.innerHTML=`<strong>${escapeHTML(node.id)}</strong> <span>· ${escapeHTML(node.type)}${node.line?' · source line '+node.line:''}</span> &nbsp; <code>${escapeHTML(node.label)}</code>`;
  const block=graphView.blockByMember.get(node.id);
  if($('group-statements').checked&&block?.members.length>1){
    const button=document.createElement('button');button.className='outlined-btn';
    button.textContent=graphView.expanded.has(block.id)?'Collapse block':'Expand block';
    button.addEventListener('click',()=>toggleBlock(block.id));d.append(' ',button);
  }
  if(activeTab!=='graph')switchTab('graph');
}
function createReport(){
  if(!current)throw new Error('Analyze source before exporting.');
  const s=summary();
  return {
    tool:'FlowScope',schemaVersion:2,source:analyzedSource,generatedAt:new Date().toISOString(),method:current.name,
    notes:['Statement-level CFG, not expression-level CFG.','Coverage includes hypothetical simulations if added; distinguish origin from observed traces.','Prime paths use exact contiguous tours. Suggestions are graph-valid but not necessarily feasible.'],
    graph:{entry:current.entry,exit:current.exit,nodes:current.nodes,edges:current.edges},
    warnings:current.warnings,
    traces:tests(),
    summary:{covered:s.covered.size,total:current.requirements.length,byCriterion:s.totals},
    requirements:current.requirements.map(r=>({...r,covered:s.covered.has(r.id),suggestion:current.suggestions[r.id]||null}))
  };
}
function exportReport(){
  if(!current){toast('Analyze source before exporting.');return;}
  const blob=new Blob([JSON.stringify(createReport(),null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;
  a.download='flowscope-'+current.name.replace(/[^a-z0-9]+/gi,'-').toLowerCase()+'.json';
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  toast('Coverage report exported as JSON.');
}
async function fitView(){
  const view=graphView;if(!view)return;
  try{
    const dimensions=await view.getLayout();if(view!==graphView)return;
    const c=$('graph-scroll');zoom=Math.max(.1,Math.min(1,(c.clientWidth-22)/dimensions.width,(c.clientHeight-25)/dimensions.height));
    await drawGraph();if(view===graphView)c.scrollTo(0,0);
  }catch(error){toast('Could not fit graph: '+error.message);}
}
function updateZoom(next){zoom=Math.max(.1,Math.min(2,Math.round(next*100)/100));drawGraph();}
function requirementList(){
  const selectedType=$('type-filter').value;
  $('type-summary').querySelectorAll('[data-coverage-type]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.coverageType===selectedType));
  });
  if(!current){$('requirement-list').innerHTML='<div class="empty-list">Analyze source to see requirements.</div>';return;}
  const filter=$('type-filter').value, q=$('req-search').value.trim().toLowerCase();
  const visible=current.requirements.filter(r=>(filter==='all'||r.type===filter)&&(r.id.toLowerCase().includes(q)||r.path.join(' ').toLowerCase().includes(q)));
  const covered=summary().covered;
  $('req-visible').textContent=`${visible.length} shown`;
  const list=$('requirement-list');list.replaceChildren();
  if(!visible.length){list.innerHTML='<div class="empty-list">No matching requirements.</div>';return;}
  for(const r of visible.slice(0,220)){
    const row=document.createElement('div');row.className='req-row';
    const okay=covered.has(r.id), suggestion=current.suggestions[r.id];
    row.innerHTML=`<div class="req-status ${okay?'done':''}"><i></i>${okay?'Covered':'Uncovered'}</div><div class="req-path"><small>${escapeHTML(r.id)}</small><span class="path-code">${escapeHTML(r.path.join(' → '))}</span></div><div class="req-kind">${escapeHTML(LABELS[r.type])}</div><button class="req-button ${!suggestion?'missing':''}" ${suggestion?'':'disabled'}>Simulate ↗</button>`;
    row.querySelector('.req-path').style.cursor='pointer';row.querySelector('.req-path').title='Highlight the suggested walk in the graph';
    row.querySelector('.req-path').addEventListener('click',()=>{
      highlighted=suggestion||r.path;switchTab('graph');toast('Highlighted '+r.id+' on the CFG.');
    });
    row.querySelector('.req-button').addEventListener('click',()=>{
      highlighted=suggestion;
      const name=`Simulation: ${LABELS[r.type]} ${r.id}`;
      addTest(name,suggestion,'simulated');switchTab('tests');toast('Hypothetical path added as a simulation, not a recorded execution.');
    });
    list.appendChild(row);
  }
  if(visible.length>220){const item=document.createElement('div');item.className='empty-list';item.textContent=`Showing the first 220 of ${visible.length} matches. Narrow the filter or search to see more.`;list.appendChild(item);}
}
function renderRequirements(){
  const s=summary();
  $('type-summary').innerHTML=TYPES.map(type=>{
    const ct=s.totals[type],pct=ct.total?ct.covered/ct.total*100:0;
    return `<button type="button" class="type-chip" data-coverage-type="${type}" aria-pressed="false" aria-controls="requirement-list" aria-label="Show ${LABELS[type].toLowerCase()} coverage requirements"><strong>${ct.covered}<small> / ${ct.total}</small></strong><small>${LABELS[type]} coverage</small><span class="bar" aria-hidden="true"><span style="width:${pct}%"></span></span></button>`;
  }).join('');
  requirementList();
}
function validTestPath(path){
  if(!current)return 'Analyze a Java method first.';
  if(path.length<2)return 'Enter at least ENTRY and EXIT.';
  if(path[0]!==current.entry)return `Path must begin with ${current.entry} (ENTRY).`;
  if(path[path.length-1]!==current.exit)return `Path must end with ${current.exit} (EXIT).`;
  const nodes=new Set(current.nodes.map(n=>n.id));
  const edges=new Set(current.edges.map(e=>e.from+'>'+e.to));
  for(const id of path)if(!nodes.has(id))return `Unknown node: ${id}.`;
  for(let i=0;i<path.length-1;i++)if(!edges.has(path[i]+'>'+path[i+1]))return `No CFG edge from ${path[i]} to ${path[i+1]}.`;
  return '';
}
function parsePath(value){return value.split(/[\s,→;]+/).map(v=>v.trim()).filter(Boolean);}
function addTest(name,path,origin='observed'){
  const error=validTestPath(path);
  if(error){$('test-error').textContent=error;return false;}
  const arr=testsByMethod[current.id]||[];
  if(arr.some(t=>t.name===name&&t.path.join(',')===path.join(','))){toast('That test path is already recorded.');return false;}
  const trace=Object.freeze({name:name.trim()||'Untitled test',path:Object.freeze([...path]),origin});
  coverageFor().add(trace);arr.push(trace);testsByMethod[current.id]=arr;
  $('test-name').value=`Test ${arr.length+1}`;$('test-path').value='';$('test-error').textContent='';
  updateAll();return true;
}
function removeTest(index){
  if(!current)return false;
  const arr=tests(),trace=arr[index];if(!trace)return false;
  coverageFor().remove(trace);arr.splice(index,1);updateAll();return true;
}
function clearTests(){
  if(!current)return;
  coverageFor().clear();testsByMethod[current.id]=[];updateAll();
}
function renderTests(){
  const counts=summary().totals;
  $('criterion-grid').innerHTML=TYPES.map(type=>{
    const ct=counts[type],pct=ct.total?Math.round(ct.covered/ct.total*100):0;
    return `<div class="criterion"><div class="criterion-head">${LABELS[type]}</div><div class="criterion-percent"><span>${pct}%</span><span class="criterion-count" aria-label="${ct.covered} of ${ct.total} requirements covered">(${ct.covered}/${ct.total})</span></div><div class="bar"><span style="width:${pct}%"></span></div></div>`;
  }).join('');
  const list=$('test-list');list.replaceChildren();
  $('test-total-label').textContent=`${tests().length} saved`;
  if(!tests().length){list.innerHTML='<div class="empty-list">No test traces yet.<br>Try adding a suggested path from Requirements.</div>';return;}
  tests().forEach((test,i)=>{
    const el=document.createElement('div');el.className='test-item';
    el.innerHTML=`<div class="test-item-top"><strong>${escapeHTML(test.name)}</strong><span class="trace-origin ${test.origin==='simulated'?'simulation':''}">${test.origin==='simulated'?'SIMULATED':'OBSERVED'}</span><div><button class="view-test">View</button><button class="remove-test" aria-label="Remove ${escapeHTML(test.name)}">Remove</button></div></div><small>${escapeHTML(test.path.join(' → '))}</small>`;
    el.querySelector('.view-test').addEventListener('click',()=>{highlighted=test.path;switchTab('graph');toast('Highlighted test trace.');});
    el.querySelector('.remove-test').addEventListener('click',()=>removeTest(i));
    list.appendChild(el);
  });
}
$('source').value=EXAMPLE;updateSourceCount();
$('source').addEventListener('input',updateSourceCount);
$('source').addEventListener('keydown',e=>{
  if(e.key==='Tab'){
    e.preventDefault();const t=e.target,s=t.selectionStart;t.value=t.value.slice(0,s)+'    '+t.value.slice(t.selectionEnd);t.selectionStart=t.selectionEnd=s+4;updateSourceCount();
  }
});
$('analyze-btn').addEventListener('click',analyze);
$('example-btn').addEventListener('click',()=>{$('source').value=EXAMPLE;updateSourceCount();analyze();});
$('method-select').addEventListener('change',e=>selectMethod(Number(e.target.value)));
document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));
$('zoom-in').addEventListener('click',()=>updateZoom(zoom+.15));
$('zoom-out').addEventListener('click',()=>updateZoom(zoom-.15));
$('zoom-reset').addEventListener('click',()=>updateZoom(1));
$('fit-btn').addEventListener('click',fitView);
$('group-statements').addEventListener('change',()=>{
  if(!graphView)return;
  graphView.setGrouping($('group-statements').checked);$('node-detail').hidden=true;drawGraph();
});
$('export-btn').addEventListener('click',exportReport);
$('import-btn').addEventListener('click',()=>{$('report-file').value='';$('report-file').click();});
$('report-file').addEventListener('change',async()=>{
  try{await importReportFile($('report-file').files[0]);}
  catch(error){reportError('Import failed: '+error.message);toast('Report import failed.');}
  finally{$('report-file').value='';}
});
$('type-summary').addEventListener('click',event=>{
  const button=event.target.closest('[data-coverage-type]');
  if(!button)return;
  $('type-filter').value=button.dataset.coverageType;
  $('req-search').value='';
  requirementList();
  $('requirement-list').scrollTop=0;
});
$('type-filter').addEventListener('change',requirementList);
$('req-search').addEventListener('input',requirementList);
$('add-test').addEventListener('click',()=>{
  const path=parsePath($('test-path').value);
  if(addTest($('test-name').value,path))toast('Test path added and coverage recalculated.');
});
$('clear-tests').addEventListener('click',()=>{if(current){clearTests();toast('Test traces cleared.');}});
window.addEventListener('resize',()=>{if(activeTab==='graph')drawGraph();});
analyze();
