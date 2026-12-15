// TEST ONLY. Domain simulation with no endpoint, wire DTO or runtime dependency.
exports.offeredScenario = function offeredScenario(kind, required) {
  const packages = new Map();
  let owner='A', deviceOwner=null, generation=1, transferred=false;
  const key=(crew,device='phone')=>JSON.stringify([crew,device,generation]);
  const owned=crew=>{ if(crew!==owner) throw Error('revoked'); };
  const valid=(crew,device)=>crew===owner && packages.get(key(crew,device))?.verified.size===required;
  function activate(crew,device) {
    owned(crew);
    if (deviceOwner!==device || !valid(crew,device)) throw Error('incomplete');
    packages.get(key(crew,device)).active=true;
  }
  return {
    calls:[], online:true, overdue:false, downloads:0,
    prepare(crew,limit=required,device='phone') {
      owned(crew);
      if(!this.online) throw Error('offline');
      if(deviceOwner && deviceOwner!==device) throw Error('taken');
      const id=key(crew,device);
      const pkg=packages.get(id)??{verified:new Set(),active:false};
      packages.set(id,pkg);
      for(let index=0;index<Math.min(required,limit);index++){
        if(!pkg.verified.has(index)) {pkg.verified.add(index);this.downloads++;}
      }
      if(deviceOwner===device && valid(crew,device)) activate(crew,device);
    },
    removeFile(crew,index){packages.get(key(crew)).verified.delete(index);},
    available(crew){return packages.get(key(crew))?.verified.size??0;},
    canAccept(crew,device='phone'){return this.online&&!this.overdue&&!deviceOwner&&valid(crew,device);},
    canView(crew,device='phone'){return valid(crew,device)&&deviceOwner===device&&packages.get(key(crew,device)).active;},
    canDecline(crew){return crew===owner&&!transferred&&!deviceOwner;},
    transfer(){
      if(transferred||deviceOwner) throw Error('limit');
      transferred=true;owner='B';packages.clear();generation++;
    },
    revise(){generation++;packages.clear();},
    nextRound(){
      if(kind!=='NORMAL'||!deviceOwner) throw Error('round');
      this.revise();
    },
    accept(crew,{lost=false,device='phone'}={}){
      owned(crew);
      if(deviceOwner) throw Error('taken');
      if(!this.online) throw Error('offline');
      if(!this.canAccept(crew,device)) throw Error('incomplete');
      this.calls.push('M03');deviceOwner=device;
      if(!lost) activate(crew,device);
    },
    reconcile(crew,device='phone'){
      if(!this.online) throw Error('offline');
      this.calls.push('M02');activate(crew,device);
    },
  };
};
