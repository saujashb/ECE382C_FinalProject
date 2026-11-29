/* Visual projection only: the original statement graph remains untouched. */
'use strict';
class FlowGraphView {
  constructor(graph) {
    this.graph=graph;
    this.groupStatements=true;
    this.expanded=new Set();
    this.cached=null;
    this.nodes=new Map(graph.nodes.map(n=>[n.id,n]));
    this.outgoing=new Map(graph.nodes.map(n=>[n.id,[]]));
    this.incoming=new Map(graph.nodes.map(n=>[n.id,[]]));
    graph.edges.forEach((edge,index)=>{
      const indexed={...edge,id:'e'+index,key:edge.from+'_'+edge.to};
      this.outgoing.get(edge.from).push(indexed);
      this.incoming.get(edge.to).push(indexed);
    });
    // Keep DFS loop headers out of straight-line groups, including pure action cycles.
    this.feedback=new Set();
    this.loopHeaders=new Set();
    const state=new Map();
    const visit=id=>{
      state.set(id,1);
      for(const edge of this.outgoing.get(id)){
        if(state.get(edge.to)===1){this.feedback.add(edge.id);this.loopHeaders.add(edge.to);}
        else if(!state.has(edge.to))visit(edge.to);
      }
      state.set(id,2);
    };
    if(this.nodes.has(graph.entry))visit(graph.entry);
    for(const id of this.nodes.keys())if(!state.has(id))visit(id);
    const ordinary=id=>{
      const n=this.nodes.get(id);
      return n.type==='action'&&!this.loopHeaders.has(id)&&!/^(break|continue|synchronized)\b/.test(n.label.trim());
    };
    const joinable=edge=>!edge.label&&ordinary(edge.from)&&ordinary(edge.to)
      &&this.outgoing.get(edge.from).length===1&&this.incoming.get(edge.to).length===1;
    this.blocks=[];
    this.blockByMember=new Map();
    const assigned=new Set();
    const collect=first=>{
      const members=[];let id=first;
      while(!assigned.has(id)){
        assigned.add(id);members.push(this.nodes.get(id));
        const edge=this.outgoing.get(id)[0];
        if(!edge||!joinable(edge))break;
        id=edge.to;
      }
      const block={id:'block_'+first,members};
      this.blocks.push(block);
      members.forEach(n=>this.blockByMember.set(n.id,block));
    };
    for(const n of graph.nodes){
      const before=this.incoming.get(n.id);
      if(!assigned.has(n.id)&&!(before.length===1&&joinable(before[0])))collect(n.id);
    }
    for(const n of graph.nodes)if(!assigned.has(n.id))collect(n.id);
  }
  setGrouping(enabled){this.groupStatements=enabled;this.expanded.clear();this.cached=null;}
  toggleBlock(id){this.expanded.has(id)?this.expanded.delete(id):this.expanded.add(id);this.cached=null;}
  projection(){
    const nodes=[],owner=new Map();
    for(const block of this.blocks){
      if(this.groupStatements&&block.members.length>1&&!this.expanded.has(block.id)){
        nodes.push({...block,type:'block'});
        block.members.forEach(n=>owner.set(n.id,block.id));
      }else for(const member of block.members){
        nodes.push({id:member.id,type:member.type,members:[member],blockId:block.members.length>1?block.id:null});
        owner.set(member.id,member.id);
      }
    }
    const edges=[];
    for(const list of this.outgoing.values())for(const edge of list){
      const source=owner.get(edge.from),target=owner.get(edge.to);
      if(source===target&&edge.from!==edge.to)continue;
      edges.push({...edge,source,target,feedback:this.feedback.has(edge.id)});
    }
    return {nodes,edges,owner};
  }
  static statement(label){const text=label.replace(/\s+/g,' ').trim();return text.length>56?text.slice(0,55)+'\u2026':text;}
  static labelLines(label){
    const text=String(label).replace(/\s+/g,' ').trim();
    if(text.length<=32)return [text];
    const index=text.lastIndexOf(' ',32),end=index>10?index:32;
    const rest=text.slice(end).trim();
    return [text.slice(0,end),rest.length>34?rest.slice(0,33)+'\u2026':rest];
  }
  async getLayout(){
    if(!this.cached)this.cached=this.computeLayout().catch(error=>{this.cached=null;throw error;});
    return this.cached;
  }
  async computeLayout(){
    const view=this.projection();
    const ctx=document.createElement('canvas').getContext('2d');ctx.font='11px monospace';
    const children=view.nodes.map(n=>{
      const grouped=n.type==='block',terminal=n.type==='entry'||n.type==='exit';
      const lines=grouped?n.members.map(m=>FlowGraphView.statement(m.label)):FlowGraphView.labelLines(n.members[0].label);
      ctx.font=grouped?'11px monospace':'11px sans-serif';
      const textWidth=Math.max(...lines.map(text=>ctx.measureText(text).width));
      // Reserve header space for the largest possible selected-statement count.
      ctx.font='700 11px sans-serif';
      const headerWidth=grouped?ctx.measureText(`${n.members.length} statements \u00b7 ${n.members.length} highlighted`).width+48:0;
      const width=Math.ceil(Math.max(grouped?190:terminal?104:156,textWidth+(grouped?86:40),headerWidth));
      const height=grouped?36+n.members.length*20:terminal?44:lines.length>1?64:54;
      return {id:n.id,width,height,
        layoutOptions:{'elk.portConstraints':'FIXED_SIDE','elk.layered.layering.layerConstraint':n.type==='entry'?'FIRST':n.type==='exit'?'LAST':'NONE'},ports:[]};
    });
    ctx.font='11px sans-serif';
    // Order the acyclic forward graph first so the layout engine reverses only
    // the actual DFS feedback edges, rather than lifting loop bodies above headers.
    const degree=new Map(view.nodes.map(n=>[n.id,0]));
    const forward=new Map(view.nodes.map(n=>[n.id,[]]));
    for(const edge of view.edges)if(!edge.feedback){
      degree.set(edge.target,degree.get(edge.target)+1);forward.get(edge.source).push(edge.target);
    }
    const queue=view.nodes.filter(n=>degree.get(n.id)===0).map(n=>n.id),rank=new Map();
    for(let i=0;i<queue.length;i++){
      const id=queue[i];rank.set(id,i);
      for(const next of forward.get(id)){
        degree.set(next,degree.get(next)-1);if(degree.get(next)===0)queue.push(next);
      }
    }
    children.sort((a,b)=>rank.get(a.id)-rank.get(b.id));
    const indexed=new Map(children.map(n=>[n.id,n]));
    const edges=view.edges.map(edge=>{
      const sourcePort=edge.id+'_out',targetPort=edge.id+'_in';
      indexed.get(edge.source).ports.push({id:sourcePort,width:1,height:1,layoutOptions:{'elk.port.side':edge.feedback?'EAST':'SOUTH'}});
      indexed.get(edge.target).ports.push({id:targetPort,width:1,height:1,layoutOptions:{'elk.port.side':edge.feedback?'EAST':'NORTH'}});
      return {id:edge.id,sources:[sourcePort],targets:[targetPort],layoutOptions:{'elk.layered.priority.direction':edge.feedback?'0':'100'},labels:edge.label?[{id:edge.id+'_label',text:edge.label,width:Math.ceil(ctx.measureText(edge.label).width)+14,height:20}]:[]};
    });
    FlowGraphView.engine??=new ELK();
    const result=await FlowGraphView.engine.layout({id:'root',layoutOptions:{
      'elk.algorithm':'layered','elk.direction':'DOWN','elk.edgeRouting':'ORTHOGONAL',
      'elk.padding':'[top=16,left=16,bottom=16,right=16]',
      'elk.spacing.nodeNode':'24','elk.spacing.edgeNode':'12','elk.spacing.edgeEdge':'10',
      'elk.layered.spacing.nodeNodeBetweenLayers':'32','elk.layered.spacing.edgeNodeBetweenLayers':'12',
      'elk.layered.spacing.edgeEdgeBetweenLayers':'10','elk.layered.feedbackEdges':'true',
      'elk.layered.cycleBreaking.strategy':'MODEL_ORDER','elk.layered.mergeEdges':'false','elk.layered.considerModelOrder.strategy':'NODES_AND_EDGES',
      'elk.layered.nodePlacement.favorStraightEdges':'true','elk.randomSeed':'382'
    },children,edges});
    const positions=new Map(result.children.map(n=>[n.id,n]));
    const routes=new Map(result.edges.map(e=>[e.id,e]));
    return {...view,positions,routes,width:result.width,height:result.height};
  }
}
