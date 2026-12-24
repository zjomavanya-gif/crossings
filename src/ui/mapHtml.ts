import { Crossing, Point } from '../core/types';
import { LEVELS } from './ListScreen';

const thin = (p: Point[], max = 3000) => {
  const step = Math.ceil(p.length / max) || 1;
  return [...p].sort((a, b) => a.t0 - b.t0).filter((_, i) => i % step === 0).map((x) => [x.lon, x.lat, x.t0]);
};

/** Карта, 3D-глобус и анимация на MapLibre. Данные встроены в страницу и никуда не отправляются. */
export function mapHtml(mine: Point[], theirs: Point[], crossings: Crossing[]) {
  const data = JSON.stringify({
    a: thin(mine),
    b: thin(theirs),
    c: crossings.map((c) => ({ p: [c.lon, c.lat], color: LEVELS[c.level][1], text: LEVELS[c.level][0], t: c.mine.t0 })),
  }).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link href="https://cdn.jsdelivr.net/npm/maplibre-gl@5/dist/maplibre-gl.css" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@5/dist/maplibre-gl.js"></script>
<style>html,body,#map{margin:0;height:100%;font-family:sans-serif}
#bar{position:absolute;left:8px;right:8px;bottom:8px;background:#fff;border-radius:12px;padding:10px;display:flex;gap:8px;align-items:center}
#bar button{border:0;border-radius:8px;background:#5b4bdb;color:#fff;padding:10px}#r{flex:1}#d{font-size:12px;width:74px}</style></head>
<body><div id="map"></div><div id="bar"><button id="play">▶</button><input id="r" type="range" min="0" max="1000" value="1000"><span id="d"></span><button id="globe">2D</button></div>
<script>
const D=${data};
if(!window.maplibregl)document.body.innerHTML='<p style="padding:20px">Карте нужен интернет. Проверь соединение и открой вкладку снова.</p>';
const map=new maplibregl.Map({container:'map',style:'https://tiles.openfreemap.org/styles/liberty',center:(D.c[0]&&D.c[0].p)||[19,48],zoom:2,attributionControl:false});
map.addControl(new maplibregl.AttributionControl({compact:true}),'top-right');
let globe=true,timer=null;
const all=D.a.concat(D.b).map(x=>x[2]);
const lo=all.reduce((m,x)=>Math.min(m,x),Date.now()),hi=all.reduce((m,x)=>Math.max(m,x),lo);
const fc=f=>({type:'FeatureCollection',features:f});
const pt=(c,props)=>({type:'Feature',geometry:{type:'Point',coordinates:[c[0],c[1]]},properties:props||{}});
function frame(){
  const t=lo+(hi-lo)*r.value/1000;
  d.textContent=new Date(t).toLocaleDateString('ru-RU');
  for(const k of ['a','b']){
    const past=D[k].filter(x=>x[2]<=t),last=past[past.length-1];
    map.getSource(k+'-trail').setData({type:'Feature',geometry:{type:'LineString',coordinates:past.slice(-25).map(x=>[x[0],x[1]])},properties:{}});
    map.getSource(k+'-head').setData(fc(last?[pt(last)]:[]));
  }
  map.getSource('cross').setData(fc(D.c.filter(x=>x.t<=t).map(x=>pt(x.p,x))));
}
map.on('load',()=>{
  map.setProjection({type:'globe'});
  for(const [k,color] of [['a','#1d9bf0'],['b','#17bf63']]){
    map.addSource(k+'-trail',{type:'geojson',data:fc([])});
    map.addSource(k+'-head',{type:'geojson',data:fc([])});
    map.addLayer({id:k+'-trail',type:'line',source:k+'-trail',paint:{'line-color':color,'line-width':2,'line-dasharray':[2,2]}});
    map.addLayer({id:k+'-head',type:'circle',source:k+'-head',paint:{'circle-color':color,'circle-radius':8,'circle-stroke-color':'#fff','circle-stroke-width':2}});
  }
  map.addSource('cross',{type:'geojson',data:fc([])});
  map.addLayer({id:'cross',type:'circle',source:'cross',paint:{'circle-color':['get','color'],'circle-radius':6,'circle-opacity':0.85}});
  map.on('click','cross',e=>{const p=e.features[0].properties;new maplibregl.Popup().setLngLat(e.lngLat).setText(p.text+', '+new Date(p.t).toLocaleDateString('ru-RU')).addTo(map)});
  frame();
});
r.oninput=frame;
play.onclick=()=>{
  if(timer){clearInterval(timer);timer=null;play.textContent='▶';return}
  if(+r.value>=1000)r.value=0;
  play.textContent='❚❚';
  timer=setInterval(()=>{r.value=+r.value+2;frame();if(+r.value>=1000)play.onclick()},100);
};
document.getElementById('globe').onclick=e=>{globe=!globe;map.setProjection({type:globe?'globe':'mercator'});e.target.textContent=globe?'2D':'3D'};
</script></body></html>`;
}
