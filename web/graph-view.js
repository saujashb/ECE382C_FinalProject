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
  async getLayout(){
    if(!this.cached)this.cached=this.computeLayout().catch(error=>{this.cached=null;throw error;});
    return this.cached;
  }
  async computeLayout(){
    const view=this.projection();
    const ctx=document.createElement('canvas').getContext('2d');ctx.font='11px monospace';
    const children=view.nodes.map(n=>{
      const grouped=n.type==='block';
      const textWidth=Math.max(...n.members.map(m=>ctx.measureText(FlowGraphView.statement(m.label)).width));
      return {id:n.id,width:Math.max(220,Math.min(490,textWidth+(grouped?86:40))),height:grouped?42+n.members.length*23:76,
        layoutOptions:{'elk.portConstraints':'FIXED_SIDE','elk.layered.layering.layerConstraint':n.type==='entry'?'FIRST':n.type==='exit'?'LAST':'NONE'},ports:[]};
    });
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
      return {id:edge.id,sources:[sourcePort],targets:[targetPort],layoutOptions:{'elk.layered.priority.direction':edge.feedback?'0':'100'},labels:edge.label?[{id:edge.id+'_label',text:edge.label,width:Math.ceil(ctx.measureText(edge.label).width)+20,height:22}]:[]};
    });
    FlowGraphView.engine??=new ELK();
    const result=await FlowGraphView.engine.layout({id:'root',layoutOptions:{
      'elk.algorithm':'layered','elk.direction':'DOWN','elk.edgeRouting':'ORTHOGONAL',
      'elk.padding':'[top=32,left=32,bottom=32,right=32]',
      'elk.spacing.nodeNode':'44','elk.spacing.edgeNode':'24','elk.spacing.edgeEdge':'16',
      'elk.layered.spacing.nodeNodeBetweenLayers':'64','elk.layered.spacing.edgeNodeBetweenLayers':'24',
      'elk.layered.spacing.edgeEdgeBetweenLayers':'16','elk.layered.feedbackEdges':'true',
      'elk.layered.cycleBreaking.strategy':'MODEL_ORDER','elk.layered.mergeEdges':'false','elk.layered.considerModelOrder.strategy':'NODES_AND_EDGES',
      'elk.layered.nodePlacement.favorStraightEdges':'true','elk.randomSeed':'382'
    },children,edges});
    const positions=new Map(result.children.map(n=>[n.id,n]));
    const routes=new Map(result.edges.map(e=>[e.id,e]));
    return {...view,positions,routes,width:result.width,height:result.height};
  }
}
