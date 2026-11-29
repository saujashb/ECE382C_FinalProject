/* Incremental direct-subpath coverage. Trace metadata stays separate from exports. */
'use strict';
class TraceCoverage {
  static types=['node','edge','edge-pair','prime'];
  constructor(requirements,matches=TraceCoverage.contains){
    this.requirements=requirements;
    this.matches=matches;
    this.byId=new Map(requirements.map(r=>[r.id,r]));
    this.traceCoverage=new Map();
    this.counts=new Map();
    this.covered=new Set();
    this.totals=Object.fromEntries(TraceCoverage.types.map(type=>[type,{covered:0,total:0}]));
    for(const requirement of requirements)this.totals[requirement.type].total++;
    // Consumers read this cached view; only add/remove/clear update its contents.
    this.summary={covered:this.covered,totals:this.totals};
  }
  static contains(path,sub){
    if(sub.length>path.length)return false;
    outer:for(let i=0;i<=path.length-sub.length;i++){
      for(let j=0;j<sub.length;j++)if(path[i+j]!==sub[j])continue outer;
      return true;
    }
    return false;
  }
  add(trace){
    if(this.traceCoverage.has(trace))return false;
    const covered=new Set();
    for(const requirement of this.requirements)
      if(this.matches(trace.path,requirement.path))covered.add(requirement.id);
    this.traceCoverage.set(trace,covered);
    for(const id of covered){
      const count=this.counts.get(id)||0;this.counts.set(id,count+1);
      if(count===0){this.covered.add(id);this.totals[this.byId.get(id).type].covered++;}
    }
    return true;
  }
  remove(trace){
    const covered=this.traceCoverage.get(trace);
    if(!covered)return false;
    for(const id of covered){
      const count=this.counts.get(id)-1;
      if(count===0){
        this.counts.delete(id);this.covered.delete(id);this.totals[this.byId.get(id).type].covered--;
      }else this.counts.set(id,count);
    }
    this.traceCoverage.delete(trace);
    return true;
  }
  clear(){
    this.traceCoverage.clear();this.counts.clear();this.covered.clear();
    for(const total of Object.values(this.totals))total.covered=0;
  }
}
