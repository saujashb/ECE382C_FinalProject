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
let drawPositions = new Map();

function escapeHTML(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function toast(message){const t=$('toast');t.textContent=message;t.classList.add('show');clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>t.classList.remove('show'),3200);}
function tests(){return current?(testsByMethod[current.id]||[]):[];}
function summary(){
  if(!current)return {covered:new Set(),totals:Object.fromEntries(TYPES.map(t=>[t,{covered:0,total:0}]))};
  const covered=new Set(),totals=Object.fromEntries(TYPES.map(t=>[t,{covered:0,total:0}]));
  for(const r of current.requirements){
    const ct=totals[r.type];ct.total++;
    if(tests().some(test=>hasSubpath(test.path,r.path))){covered.add(r.id);ct.covered++;}
  }
  return {covered,totals};
}
function hasSubpath(path,sub){
  if(sub.length>path.length)return false;
  outer:for(let i=0;i<=path.length-sub.length;i++){
    for(let j=0;j<sub.length;j++)if(path[i+j]!==sub[j])continue outer;
    return true;
  }
  return false;
}
function updateSourceCount(){$('source-lines').textContent=$('source').value.split('\n').length+' lines';}
async function analyze(){
  const code=$('source').value.trim();
  const button=$('analyze-btn');button.disabled=true;button.innerHTML='Analyzing…';
  try{
    const response=await fetch('/api/analyze',{method:'POST',headers:{'Content-Type':'text/plain; charset=UTF-8'},body:code});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error||'Analysis failed.');
    allMethods=data.methods;testsByMethod={};highlighted=[];selectedNode=null;
    $('method-select').innerHTML=allMethods.map((m,i)=>`<option value="${i}">${escapeHTML(m.name)}</option>`).join('');
    selectMethod(0);switchTab('graph');toast(`Analyzed ${allMethods.length} Java method${allMethods.length===1?'':'s'}.`);
  }catch(error){toast('Analysis error: '+error.message);$('notices').textContent='Analysis error: '+error.message;}
  finally{button.disabled=false;button.innerHTML='<span>⌁</span> Analyze source <span class="arrow">→</span>';}
}
function selectMethod(index){
  current=allMethods[index]||null;highlighted=[];selectedNode=null;zoom=1;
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
function layout(graph){
  const depth=new Map([[graph.entry,0]]), queue=[graph.entry];
  for(let i=0;i<queue.length;i++){
    const n=queue[i];
    for(const edge of graph.edges){
      if(edge.from===n&&!depth.has(edge.to)){depth.set(edge.to,depth.get(n)+1);queue.push(edge.to);}
    }
  }
  if(depth.has(graph.exit))depth.set(graph.exit,Math.max(...depth.values())+1);
  const levels=new Map();
  for(const node of graph.nodes){const d=depth.get(node.id)??0;if(!levels.has(d))levels.set(d,[]);levels.get(d).push(node.id);}
  // Place neighboring branches near their known predecessors, preserving a stable order.
  const maxDepth=Math.max(...levels.keys(),0);
  const positions=new Map(),W=182,H=57,SPACING=223,ROW=117;
  const count=Math.max(...[...levels.values()].map(l=>l.length),1);
  const width=Math.max(830,count*SPACING+160),height=Math.max(340,(maxDepth+1)*ROW+110);
  for(const [d,nodes] of [...levels.entries()].sort((a,b)=>a[0]-b[0])){
    nodes.sort((a,b)=>{
      const p=n=>graph.edges.filter(e=>e.to===n&&positions.has(e.from)).map(e=>positions.get(e.from).x);
      const pa=p(a),pb=p(b);
      const ax=pa.length?pa.reduce((x,y)=>x+y,0)/pa.length:0;
      const bx=pb.length?pb.reduce((x,y)=>x+y,0)/pb.length:0;
      return ax-bx || parseInt(a.slice(1))-parseInt(b.slice(1));
    });
    const start=(width-(nodes.length-1)*SPACING)/2;
    nodes.forEach((id,i)=>positions.set(id,{x:start+i*SPACING,y:53+d*ROW,w:W,h:H}));
  }
  return {positions,width,height};
}
function labelLines(input){
  const s=String(input).replace(/\s+/g,' ').trim();
  if(s.length<=26)return [s];
  const idx=s.lastIndexOf(' ',26);
  const end=idx>10?idx:26;
  const first=s.slice(0,end);
  let second=s.slice(end).trim();
  if(second.length>29)second=second.slice(0,28)+'…';
  return [first,second];
}
function drawGraph(){
  const svg=$('graph');svg.replaceChildren();$('zoom-display').textContent=Math.round(zoom*100)+'%';
  if(!current){svg.setAttribute('width',700);svg.setAttribute('height',380);const text=svgEl('text',{x:350,y:195,'text-anchor':'middle',fill:'#949bb1','font-size':13},svg);text.textContent='Paste Java source and click Analyze source';return;}
  const {positions,width,height}=layout(current);drawPositions=positions;
  svg.setAttribute('width',Math.round(width*zoom));svg.setAttribute('height',Math.round(height*zoom));svg.setAttribute('viewBox',`0 0 ${width} ${height}`);
  const defs=svgEl('defs',{},svg);
  for(const [id,color] of [['arrow','#bdc5d5'],['arrow-on','#e8a143']]){
    const marker=svgEl('marker',{id,viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto-start-reverse'},defs);
    svgEl('path',{d:'M0,0 L10,5 L0,10 Z',fill:color},marker);
  }
  const selectedEdges=new Set(),selectedNodes=new Set(highlighted);
  for(let i=0;i<highlighted.length-1;i++)selectedEdges.add(highlighted[i]+'_'+highlighted[i+1]);
  const edgeG=svgEl('g',{},svg);
  current.edges.forEach((edge,index)=>{
    const a=positions.get(edge.from),b=positions.get(edge.to);if(!a||!b)return;
    const isOn=selectedEdges.has(edge.from+'_'+edge.to);let d,mx,my;
    if(b.y<=a.y){
      const right=Math.max(a.x,b.x)+a.w/2+42+(index%4)*14;
      d=`M ${a.x+a.w/2} ${a.y} C ${right} ${a.y-18}, ${right} ${b.y-18}, ${b.x+b.w/2+2} ${b.y}`;
      mx=right-5;my=(a.y+b.y)/2-10;
    }else{
      const sy=a.y+a.h/2, ey=b.y-b.h/2;
      d=`M ${a.x} ${sy} C ${a.x} ${sy+(ey-sy)*.48}, ${b.x} ${ey-(ey-sy)*.48}, ${b.x} ${ey-2}`;
      mx=(a.x+b.x)/2;my=(sy+ey)/2-8;
    }
    svgEl('path',{d,class:'graph-edge'+(isOn?' selected':''),'marker-end':isOn?'url(#arrow-on)':'url(#arrow)'},edgeG);
    if(edge.label){const t=svgEl('text',{x:mx,y:my,class:'graph-edge-label','text-anchor':'middle'},edgeG);t.textContent=edge.label.length>23?edge.label.slice(0,22)+'…':edge.label;}
  });
  const nodeG=svgEl('g',{},svg);
  for(const node of current.nodes){
    const p=positions.get(node.id);if(!p)continue;
    const isOn=selectedNodes.has(node.id),kind=node.type;
    const bg=kind==='entry'||kind==='exit'?'#eafaf3':kind==='decision'?'#fff9ec':kind==='return'?'#fceef1':'#f3efff';
    const stroke=kind==='entry'||kind==='exit'?'#83c8ad':kind==='decision'?'#e8c28d':kind==='return'?'#efb8c6':'#c7b8f9';
    const g=svgEl('g',{class:'graph-node'+(isOn?' selected':''),tabindex:0,role:'button','aria-label':node.id+' '+node.label},nodeG);
    svgEl('rect',{x:p.x-p.w/2,y:p.y-p.h/2,width:p.w,height:p.h,rx:10,fill:bg,stroke:isOn?'#e4a044':stroke},g);
    const id=svgEl('text',{x:p.x-p.w/2+10,y:p.y-p.h/2+14,class:'graph-node-id'},g);id.textContent=node.id;
    const lines=labelLines(node.label);
    const y=lines.length===1?p.y+10:p.y+1;
    lines.forEach((line,i)=>{const t=svgEl('text',{x:p.x,y:y+i*15,class:'graph-node-label','text-anchor':'middle'},g);t.textContent=line;});
    const title=svgEl('title',{},g);title.textContent=node.id+' · '+node.label+(node.line?' · line '+node.line:'');
    g.addEventListener('click',()=>showNode(node));g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();showNode(node);}});
  }
}
function showNode(node){
  selectedNode=node;
  const d=$('node-detail');d.hidden=false;
  d.innerHTML=`<strong>${escapeHTML(node.id)}</strong> <span>· ${escapeHTML(node.type)}${node.line?' · source line '+node.line:''}</span> &nbsp; <code>${escapeHTML(node.label)}</code>`;
  if(activeTab!=='graph')switchTab('graph');
}
function exportReport(){
  if(!current){toast('Analyze source before exporting.');return;}
  const s=summary();
  const report={
    tool:'FlowScope',generatedAt:new Date().toISOString(),method:current.name,
    notes:['Statement-level CFG, not expression-level CFG.','Coverage includes hypothetical simulations if added; distinguish origin from observed traces.','Prime paths use exact contiguous tours. Suggestions are graph-valid but not necessarily feasible.'],
    graph:{entry:current.entry,exit:current.exit,nodes:current.nodes,edges:current.edges},
    warnings:current.warnings,
    traces:tests(),
    summary:{covered:s.covered.size,total:current.requirements.length,byCriterion:s.totals},
    requirements:current.requirements.map(r=>({...r,covered:s.covered.has(r.id),suggestion:current.suggestions[r.id]||null}))
  };
  const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;
  a.download='flowscope-'+current.name.replace(/[^a-z0-9]+/gi,'-').toLowerCase()+'.json';
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  toast('Coverage report exported as JSON.');
}
function fitView(){if(!current)return;const dimensions=layout(current);const c=$('graph-scroll');zoom=Math.max(.25,Math.min(1,(c.clientWidth-22)/dimensions.width,(c.clientHeight-25)/dimensions.height));drawGraph();c.scrollTo(0,0);}
function updateZoom(next){zoom=Math.max(.25,Math.min(2,Math.round(next*100)/100));drawGraph();}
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
  arr.push({name:name.trim()||'Untitled test',path:[...path],origin});testsByMethod[current.id]=arr;
  $('test-name').value=`Test ${arr.length+1}`;$('test-path').value='';$('test-error').textContent='';
  updateAll();return true;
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
    el.querySelector('.remove-test').addEventListener('click',()=>{testsByMethod[current.id].splice(i,1);updateAll();});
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
$('export-btn').addEventListener('click',exportReport);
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
$('clear-tests').addEventListener('click',()=>{if(current){testsByMethod[current.id]=[];updateAll();toast('Test traces cleared.');}});
window.addEventListener('resize',()=>{if(activeTab==='graph')drawGraph();});
analyze();
