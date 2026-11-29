/* Report parsing and trace validation; coverage is always recomputed locally. */
'use strict';
class FlowReport {
  static maxBytes=25*1024*1024;
  static parse(text){
    let report;
    try{report=JSON.parse(text.replace(/^\uFEFF/,''));}
    catch{throw new Error('Choose a valid JSON report exported by FlowScope.');}
    return FlowReport.validate(report);
  }
  static validate(report){
    if(!report||Array.isArray(report)||report.tool!=='FlowScope'||typeof report.method!=='string'||!Array.isArray(report.traces))
      throw new Error('This file is not a FlowScope report.');
    if(report.schemaVersion!==undefined&&report.schemaVersion!==2)throw new Error('This report version is not supported.');
    if(report.source!==undefined&&(typeof report.source!=='string'||!report.source.trim()))throw new Error('The report source code is missing or invalid.');
    FlowReport.signature(report.graph);
    return report;
  }
  static signature(graph){
    if(!graph||typeof graph.entry!=='string'||typeof graph.exit!=='string'||!Array.isArray(graph.nodes)||!Array.isArray(graph.edges))
      throw new Error('The report does not contain a complete graph.');
    const ids=new Set();
    const nodes=graph.nodes.map(n=>{
      if(!n||typeof n.id!=='string'||typeof n.label!=='string'||typeof n.type!=='string'||!Number.isFinite(n.line)||ids.has(n.id))
        throw new Error('The report contains invalid graph nodes.');
      ids.add(n.id);return [n.id,n.label,n.type,n.line];
    }).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
    const edges=graph.edges.map(e=>{
      if(!e||!ids.has(e.from)||!ids.has(e.to)||typeof e.label!=='string')throw new Error('The report contains invalid graph edges.');
      return [e.from,e.to,e.label];
    }).sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0);
    return JSON.stringify({entry:graph.entry,exit:graph.exit,nodes,edges});
  }
  static traces(method,traces){
    if(!Array.isArray(traces))throw new Error('The report traces must be a list.');
    const nodes=new Set(method.nodes.map(n=>n.id)),edges=new Set(method.edges.map(e=>e.from+'>'+e.to));
    return traces.map((trace,index)=>{
      const fail=reason=>{throw new Error(`Trace ${index+1}: ${reason}`);};
      if(!trace||typeof trace.name!=='string'||!Array.isArray(trace.path)||!trace.path.every(id=>typeof id==='string'))fail('invalid name or node sequence.');
      if(trace.origin!=='observed'&&trace.origin!=='simulated')fail('origin must be observed or simulated.');
      const path=trace.path;
      if(path.length<2||path[0]!==method.entry||path[path.length-1]!==method.exit)fail('the path must run from ENTRY to EXIT.');
      if(path.some(id=>!nodes.has(id)))fail('the path contains an unknown node.');
      for(let i=1;i<path.length;i++)if(!edges.has(path[i-1]+'>'+path[i]))fail(`no edge from ${path[i-1]} to ${path[i]}.`);
      return Object.freeze({name:trace.name.trim()||'Untitled test',path:Object.freeze([...path]),origin:trace.origin});
    });
  }
}
