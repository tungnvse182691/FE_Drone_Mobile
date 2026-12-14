"use strict";

// Synthetic local geometry for the browser review. No device coordinates or remote tiles.
let crewMap;
function disposeCrewMap() {
  disposeLocator();
  crewMap?.map?.remove();
  crewMap = undefined;
}
function mapScreen(t) {
  return `<div class="map">
    <div id="crew-map" aria-label="Bản đồ mẫu của ${t.code}"></div>
    <span class="map-tag">Tuyến mẫu · ${t.code}</span>
    <div class="map-tools" hidden>
      ${button(icon("map"),"fit-route","","icon-button",'aria-label="Xem toàn tuyến"')}
      ${button(icon("arrow"),"locate","","icon-button",'aria-label="Vị trí Crew"')}
    </div>
    <p id="map-loading" role="status">Đang mở bản đồ…</p>
  </div>
  <div class="map-legend"><span><i></i>Tuyến giao</span><span><i></i>Vị trí Crew</span><span>MapLibre</span></div>
  <section id="map-card" class="panel block" aria-live="polite"></section>`;
}
function mapData(t) {
  const id=keyOf(t), survey=t.mode==="survey", normal=t.mode==="normal";
  const route=[[-214,-290],[-150,-197],[-67,-155],[-32,-111],[-13,-32],[0,0],[36,43],[122,99],[155,155],[161,240],[202,294]];
  const length=route.slice(1).reduce((sum,[x,y],i)=>sum+Math.hypot(x-route[i][0],y-route[i][1]),0);
  const scale=survey?(id==="044"?10000:5000)/length:1;
  // Metres around a fictional origin. 1 longitude degree varies with latitude.
  const xy=([x,y])=>[106.57+x/109350,10.74+y/110610];
  const along=([x,y])=>xy([x*scale,y*scale]);
  const points=route.map(along);
  const observations=survey?queuedFor(id).filter(d=>!d.summary):[];
  const labels=survey?observations.map(d=>types[d.type]):normal?bundle(id):[t.title];
  const stops=labels.map((label,i)=>{
    const position=points[labels.length===1?5:[1,5,8][i]];
    const draft=normal?drafts.get(id+"-"+i):null;
    return {label,position:survey?surveyPoint(points,i,observations[i].media.before[0].gps.distance):position,photo:label==="Ổ gà"?"road.jpg":"crack.jpg",
      status:survey||draft?.done?"Đã ghi":t.status==="supplement"?"Cần sửa lại":draft?.touched?"Đang làm":normal?"Chưa sửa":t.mode==="field"?"Cần xác minh":"Cần đo"};
  });
  const crew=along(survey?route[2]:labels.length===1?[-11,-14]:[-67,-155]);
  return {id,points,stops,crew,survey,along};
}
// Reuse the same fictional coordinates in the map and evidence viewer.
function surveyPoint(points,i,distance) {
  const along=(1-1/(i+2))*(points.length-1), j=Math.floor(along);
  const [lon,lat]=points[j];
  const dx=(points[j+1][0]-lon)*109350, dy=(points[j+1][1]-lat)*110610;
  const offset=distance/Math.hypot(dx,dy);
  return [lon+(dx*(along-j)-dy*offset)/109350,lat+(dy*(along-j)+dx*offset)/110610];
}
function crewOffset(center,distance) {
  return [center[0]-.8*distance/109350,center[1]-.6*distance/110610];
}
function evidencePositions(d,gps) {
  if(gps?.distance==null || gps.accuracy==null || gps.accuracy>60) return null;
  const ctx=mapData(taskBy(d.id));
  if(d.index==="new") {
    // The initial observation defines a new defect. Distance here is to the route.
    const index=Number(d.ref.split("-").at(-1));
    const defect=surveyPoint(ctx.points,index,d.media.before[0]?.gps?.distance??gps.distance);
    return {defect,crew:surveyPoint(ctx.points,index,gps.distance)};
  }
  const defect=ctx.stops[Number(d.index)||0]?.position;
  return defect?{defect,crew:crewOffset(defect,gps.distance)}:null;
}
function mapCard() {
  const {t,stops,selected,survey,id}=crewMap;
  const stop=stops[selected];
  const choices=stops.length>1 && (stop||survey) ? button(icon("list")+" "+stops.length+" vị trí","map-list",id,"secondary-button"):"";
  const title=stop ? (selected+1)+". "+stop.label : survey?"Khảo sát toàn tuyến":t.title;
  const info=stop ? stop.status+" · Vòng đối chiếu 60 m" : survey?"A · Đầu tuyến  /  B · Cuối tuyến":"Chạm số trên tuyến để xem từng lỗi";
  const distance=stop ? Math.round(Math.hypot((stop.position[0]-crewMap.crew[0])*109350,(stop.position[1]-crewMap.crew[1])*110610)) : 0;
  const location=stops.length>1?t.location.split(" · ")[0]:t.location;
  byId("map-card").innerHTML=`<div class="feature"><img src="${stop?.photo||"road.jpg"}" alt="Ảnh minh họa"><div><strong>${title}</strong>${hint(info)}</div></div>`+
    hint(location+(stop?" · Cách Crew "+distance+" m":""))+
    `<div class="${choices?"pair":"block"}">${choices}${stop||survey?primary(icon("arrow")+" Chỉ đường","directions",id):primary(icon("list")+" Chọn trong "+stops.length+" vị trí","map-list",id)}</div>`;
}
function directions(id) {
  const current=crewMap?.id===id?crewMap:undefined;
  const stop=current?.stops[current.selected];
  const title=stop?(current.selected+1)+". "+stop.label:current?.survey?"Đầu tuyến A":taskBy(id).title;
  openSheet("Chỉ đường",panel(title,hint(taskBy(id).location.split(" · ")[0])+
    line("Điểm đi","Vị trí Crew mẫu")+line("Điểm đến",title))+
    hint("Đây là điểm đến minh họa. Bản mẫu không mở ứng dụng dẫn đường.")+
    (current?primary("Trở về bản đồ","close-sheet"):primary("Xem bản đồ","map",id)));
}
function focusStop(i) {
  const {map,stops,pins}=crewMap;
  const stop=stops[i];
  crewMap.selected=i;
  pins.forEach((pin,n)=>pin.setAttribute("aria-pressed",String(n===i)));
  const data={type:"FeatureCollection",features:[]};
  if (stop) {
    const [lon,lat]=stop.position;
    const ring=Array.from({length:65},(_,n)=>{
      const a=2*Math.PI*(n%64)/64;
      return [lon+60*Math.cos(a)/109350,lat+60*Math.sin(a)/110610];
    });
    data.features.push({type:"Feature",properties:{},geometry:{type:"Polygon",coordinates:[ring]}});
    map?.jumpTo({center:stop.position,zoom:16.95});
  }
  crewMap.ring=data;
  map?.getSource("zone")?.setData(data);
  mapCard();
}
function fitRoute() {
  const {map,points}=crewMap;
  focusStop(-1);
  map?.fitBounds([points[0],points.at(-1)],{padding:{left:41,right:76,top:58,bottom:39},duration:0});
}
Object.assign(actions,{
  "fit-route":fitRoute,
  locate() { crewMap.map?.jumpTo({center:crewMap.crew,zoom:17}); },
  "map-list"() {
    openSheet("Vị trí trên tuyến",crewMap.stops.map((s,i)=>item("map",(i+1)+". "+s.label,s.status,"map-stop",i)).join(""));
  },
  "map-stop"(b) {
    if (sheet.open) dismiss();
    focusStop(Number(b.dataset.value));
  }
});
let crewMapMode="standard";
function attachCrewMapToggle(el,map) {
  const host=el?.parentElement;
  if (!host) return;
  host.querySelectorAll(".map-layer-toggle").forEach(n=>n.remove());
  const btn=document.createElement("button");
  btn.type="button";
  btn.className="map-layer-toggle";
  const sync=()=>{
    const isSat=crewMapMode==="satellite";
    btn.setAttribute("aria-pressed",String(isSat));
    btn.setAttribute("aria-label",isSat?"Chuyển sang chế độ bản đồ":"Chuyển sang chế độ vệ tinh");
    btn.textContent=isSat?"Bản đồ":"Vệ tinh";
  };
  sync();
  btn.addEventListener("click",ev=>{
    ev.preventDefault();
    ev.stopPropagation();
    crewMapMode=crewMapMode==="satellite"?"standard":"satellite";
    const isSat=crewMapMode==="satellite";
    if (map.getLayer("satellite")) map.setLayoutProperty("satellite","visibility",isSat?"visible":"none");
    sync();
  });
  host.appendChild(btn);
}
function routeStyle(el,ctx) {
    const color=name=>getComputedStyle(el).getPropertyValue("--"+name).trim();
    const path=(coordinates)=>({type:"geojson",data:{type:"Feature",properties:{},geometry:{type:"LineString",coordinates}}});
    const streets=[];
    for (let i=-8;i<=8;i++) {
      streets.push([[-1200,i*94-370],[1200,i*94+370]].map(ctx.along));
      streets.push([[i*118+240,-1200],[i*118-240,1200]].map(ctx.along));
    }
    const lineLayer=(id,source,paint,width)=>({id,type:"line",source,layout:{"line-cap":"round","line-join":"round"},
      paint:{"line-color":color(paint),"line-width":width}});
    return {version:8,sources:{
        sat:{type:"raster",tiles:["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],tileSize:256,maxzoom:19},
        streets:{type:"geojson",data:{type:"Feature",properties:{},geometry:{type:"MultiLineString",coordinates:streets}}},
        water:path([[-520,66],[-315,112],[-228,147],[-130,149],[-26,192],[320,301],[550,253]].map(ctx.along)),
        route:path(ctx.points),zone:{type:"geojson",data:ctx.ring}
      },layers:[
        {id:"base",type:"background",paint:{"background-color":color("surface-muted")}},
        lineLayer("water","water","water",32),lineLayer("streets","streets","canvas",8),
        {id:"satellite",type:"raster",source:"sat",layout:{visibility:crewMapMode==="satellite"?"visible":"none"},paint:{"raster-opacity":1}},
        lineLayer("border","route","surface",15),lineLayer("road","route","selected",6),
        {id:"area",type:"fill",source:"zone",paint:{"fill-color":color("accent"),"fill-opacity":0.15}},
        {id:"radius",type:"line",source:"zone",paint:{"line-color":color("accent-ink"),"line-width":2,"line-dasharray":[3,3]}}
      ]};
}
// Static overview opens the existing interactive map. Row and pin numbers stay aligned.
async function mountRepairMap(t) {
  const el=byId("repair-map");
  const ctx=crewMap={...mapData(t),ring:{type:"FeatureCollection",features:[]}};
  const unavailable=()=>{
    if(crewMap!==ctx) return;
    el.dataset.ready="false";
    el.parentElement.classList.add("no-map");
  };
  try {
    const gl=await import("./lib/maplibre-gl.mjs");
    if(crewMap!==ctx) return;
    const map=ctx.map=new gl.Map({
      container:el,center:ctx.points[5],zoom:16,interactive:false,attributionControl:false,
      refreshExpiredTiles:false,style:routeStyle(el,ctx)
    });
    map.on("error",e=>{ if (e?.sourceId==="sat") return; unavailable(); });
    map.once("load",()=>{if(crewMap===ctx&&!el.dataset.ready) el.dataset.ready="true";});
    const [first,last]=[ctx.stops[0],ctx.stops.at(-1)];
    if(ctx.survey) {
      map.fitBounds([ctx.points[0],ctx.points.at(-1)],{bearing:-42,padding:{left:32,right:32,top:22,bottom:22},duration:0});
      [ctx.points[0],ctx.points.at(-1)].forEach((point,i)=>{
        const pin=document.createElement("span");
        pin.className="repair-pin";
        pin.textContent=i?"B":"A";
        new gl.Marker({element:pin}).setLngLat(point).addTo(map);
      });
    } else if(first===last) map.jumpTo({center:first.position,bearing:-28,zoom:16.6});
    else map.fitBounds([first.position,last.position],{bearing:-28,padding:{left:48,right:48,top:19,bottom:19},duration:0});
    ctx.stops.forEach((stop,i)=>{
      const pin=document.createElement("span");
      pin.className="repair-pin";
      pin.textContent=String(i+1);
      if(drafts.get(ctx.id+"-"+i)?.done) pin.classList.add("recorded");
      new gl.Marker({element:pin}).setLngLat(stop.position).addTo(map);
    });
  } catch { unavailable(); }
}

async function mountCrewMap(t) {
  const ctx=crewMap={t,...mapData(t),pins:[],selected:-1};
  const el=byId("crew-map"), message=byId("map-loading");
  const single=ctx.stops.length===1&&!ctx.survey;
  focusStop(single?0:-1);
  const unavailable=()=>{
    if (crewMap!==ctx) return;
    message.hidden=false;
    message.textContent="Không mở được bản đồ mẫu. Kiểm tra WebGL và máy chủ preview.";
    document.querySelector(".map-tools").hidden=true;
  };
  try {
    const gl=await import("./lib/maplibre-gl.mjs");
    if (crewMap!==ctx) return;
    const map=ctx.map=new gl.Map({
      container:el,center:ctx.points[5],zoom:16,minZoom:10,maxZoom:19,attributionControl:false,
      dragRotate:false,touchPitch:false,pitchWithRotate:false,refreshExpiredTiles:false,
      style:routeStyle(el,ctx)
    });
    map.on("error",e=>{ if (e?.sourceId==="sat") return; unavailable(); });
    map.once("load",()=>{
      if (crewMap!==ctx) return;
      message.hidden=true;
      document.querySelector(".map-tools").hidden=false;
      el.dataset.ready="true";
    });
    attachCrewMapToggle(el,map);
    const marker=(element,position)=>new gl.Marker({element}).setLngLat(position).addTo(map);
    for (const [text,point] of [["A",ctx.points[0]],["B",ctx.points.at(-1)],["",ctx.crew]]) {
      const node=document.createElement("span");
      node.className=text?"endpoint":"crew-dot";
      node.textContent=text;
      node.setAttribute("aria-label",text==="A"?"Đầu tuyến":text==="B"?"Cuối tuyến":"Vị trí Crew");
      marker(node,point);
    }
    ctx.stops.forEach((s,i)=>{
      const pin=document.createElement("button");
      pin.type="button";
      pin.className="stop-pin";
      pin.dataset.action="map-stop";
      pin.dataset.value=String(i);
      pin.setAttribute("aria-label",(i+1)+". "+s.label+" · "+s.status);
      pin.innerHTML=`<span>${i+1}</span>`;
      ctx.pins.push(pin);
      marker(pin,s.position);
    });
    if (single) focusStop(0); else fitRoute();
  } catch { unavailable(); }
}

// Fixed-north mock. Distances use the selected defect, never a previously captured image.
let locator;
function disposeLocator() {
  locator?.map?.remove();
  locator=undefined;
}
function locatorView(d,phase) {
  const g=sampleGps(d,phase);
  const guidance=g.accuracy==null || g.accuracy>60 ? "Chờ định vị để xem hướng" :
    g.distance>60 ? "↗ Đông bắc · "+(g.distance-60)+" m tới vòng 60 m" : "Trong vòng 60 m · Đối chiếu đúng lỗi";
  return `<section class="locator-wrap">
    <div id="locator" aria-hidden="true"></div>
    <div class="locator-key"><span>Bạn</span><span>Lỗi ${(Number(d.index)||0)+1}</span></div>
    ${button(icon("map"),"expand-locator","","icon-button",'aria-expanded="false" aria-label="Mở rộng bản đồ"')}
    <b class="bearing">${guidance}</b>
    <small hidden>Đường nét đứt chỉ hướng thẳng đến lỗi. Bản đồ mẫu hướng Bắc ở trên, không chỉ lối đi thực tế.</small>
  </section>`;
}
actions["expand-locator"]=b=>{
  const wrap=b.closest(".locator-wrap");
  const wide=wrap.classList.toggle("wide");
  b.setAttribute("aria-expanded",String(wide));
  b.setAttribute("aria-label",wide?"Thu nhỏ bản đồ":"Mở rộng bản đồ");
  wrap.querySelector("small").hidden=!wide;
  locator?.fit?.();
};
async function mountLocator(d) {
  const el=byId("locator"), ctx=locator=mapData(taskBy(d.id));
  const g=sampleGps(d,state.current.phase), center=ctx.stops[Number(d.index)||0].position;
  const known=g.accuracy!=null&&g.accuracy<=60;
  const offset=(x,y)=>[center[0]+x/109350,center[1]+y/110610];
  const crew=crewOffset(center,g.distance);
  const ring=Array.from({length:65},(_,i)=>offset(60*Math.cos((i%64)*Math.PI/32),60*Math.sin((i%64)*Math.PI/32)));
  ctx.ring={type:"Feature",properties:{},geometry:{type:"Polygon",coordinates:[ring]}};
  const fail=()=>{
    if(locator!==ctx) return;
    el.dataset.ready="false";
    el.style.visibility="hidden";
    el.parentElement.querySelector(".locator-key").textContent="Bản đồ chưa sẵn sàng";
  };
  try {
    const gl=await import("./lib/maplibre-gl.mjs");
    if(locator!==ctx) return;
    const style=routeStyle(el,ctx);
    if(known) {
      style.sources.vector={type:"geojson",data:{type:"Feature",properties:{},geometry:{type:"LineString",coordinates:[crew,center]}}};
      style.layers.push({id:"toward",type:"line",source:"vector",paint:{"line-color":getComputedStyle(el).getPropertyValue("--info").trim(),"line-width":3,"line-dasharray":[2,1]}});
    }
    const map=ctx.map=new gl.Map({container:el,center,zoom:16,style,interactive:false,attributionControl:false,refreshExpiredTiles:false});
    map.on("error",e=>{ if (e?.sourceId==="sat") return; fail(); });
    attachCrewMapToggle(el,map);
    map.once("load",()=>{ if(el.dataset.ready!=="false") el.dataset.ready="true"; });
    const pin=(position,name)=>{
      const node=document.createElement("i");
      node.className=name;
      new gl.Marker({element:node}).setLngLat(position).addTo(map);
    };
    pin(center,"destination");
    if(known) pin(crew,"crew-dot");
    else el.parentElement.querySelector(".locator-key span").hidden=true;
    ctx.fit=()=>{
      map.resize();
      const bounds=new gl.LngLatBounds(offset(-60,-60),offset(60,60));
      if(known) bounds.extend(crew);
      map.fitBounds(bounds,{padding:{left:44,right:52,top:12,bottom:13},duration:0});
    };
    ctx.fit();
  } catch { fail(); }
}
