"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const html=fs.readFileSync(__dirname+"/index.html","utf8");
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
class Element{
  constructor(){this.children=[];this.value="";this.listeners={};this.style={}}
  append(x){this.children.push(x)}
  replaceChildren(){this.children=[]}
  setAttribute(){}
  addEventListener(name,fn){this.listeners[name]=fn}
  click(){if(!this.disabled)this.listeners.click()}
  focus(){}
}
function app(){
  const nodes=Object.fromEntries([...html.matchAll(/\sid="([^"]+)"/g)].map(m=>[m[1],new Element()]));
  const document={getElementById:id=>nodes[id],createElement:()=>new Element()};
  const window={confirm:()=>true};
  const api=vm.runInNewContext(script+";({plan,example,csv,litres,decimal,supply,duration,read,rowsNow:()=>rows})",{document,window});
  return {...api,nodes,window};
}
const {plan,example,csv,litres,decimal,supply,duration}=app();
test("Три цикла при переменной нагрузке, границы 8:48 и 21:26",()=>{
  const p=plan(example);
  assert.equal(p.minutes,1440n);
  assert.equal(litres(p.cycleFuel),"112");
  assert.equal(litres(p.total),"336");
  assert.equal(supply(p.need),"216");
  assert.equal(p.fills,2n);
  assert.equal(p.limit,528n);
  assert.equal(litres(p.boundaries[0].add),"170");
  assert.equal(p.boundaries[1].when,1286n);
  assert.equal(litres(p.boundaries[1].add),"46");
  assert.equal(decimal(p.average),"14");
});
test("Средний расход взвешен по времени, автономность учитывает порядок режимов",()=>{
  const v={...example,stages:[{duration:"1:30",load:"50",rate:"10,000"},{duration:"0:30",load:"0",rate:"2"}],start:"45"};
  const a=plan(v),b=plan({...v,stages:v.stages.slice().reverse()});
  assert.equal(decimal(a.average),"8");
  assert.equal(a.total,b.total);
  assert.equal(a.limit,90n);
  assert.equal(b.limit,114n);
});
test("Точное исчерпание на финише и пустой полезный объём в начале",()=>{
  const p=plan({...example,start:"142",cycles:"1"});
  assert.equal(p.limit,480n);
  assert.equal(p.fills,0n);
  assert.equal(p.need,0n);
  const x=plan({...example,cap:"142",start:"30"});
  assert.equal(x.limit,0n);
  assert.equal(x.fills,3n);
  assert.equal(x.boundaries[2].when,960n);
});
test("Дробные минуты не округляют промежуточный объём",()=>{
  const r={...example,stages:[{duration:"0:01",load:"12.25",rate:"0,001"}],cycles:"60",start:"30"};
  assert.equal(litres(plan(r).total),"0,001");
  assert.equal(supply(plan({...r,cycles:"1"}).need),"0,001");
  assert.equal(duration("08:05"),485n);
});
test("Недостающие сведения, неверные диапазоны и интервалы отклоняются",()=>{
  for(const key of ["start","cap","cycles","floor"])assert.throws(()=>plan({...example,[key]:""}));
  for(const s of ["","-2","0:00","1:75","3.5","3:0","1000:00"])assert.throws(()=>duration(s));
  for(const change of [{cap:"29"},{floor:"200"},{start:"201"},{start:"29"},{cycles:"0"},{cycles:"366"},{cycles:"1.2"},{cycles:"3e1"},{stages:[]},{stages:Array(25).fill(example.stages[0])}])assert.throws(()=>plan({...example,...change}));
  for(const change of [{rate:"0"},{rate:"1.1112"},{load:""},{load:"-12"}])assert.throws(()=>plan({...example,stages:[{...example.stages[0],...change}]}));
});
test("Список границ ограничен пятью даже при большом плане",()=>{
  const p=plan({...example,cap:"30.001",start:"30",cycles:"365"});
  assert.equal(p.fills,40880000n);
  assert.equal(p.boundaries.length,5);
});
test("CSV с BOM, исходными данными и отдельными режимами",()=>{
  const data=csv(plan(example));
  assert.ok(data.startsWith("\ufeff"));
  assert.match(data,/1;240;50;10;40;120\r\n/);
  assert.match(data,/2;240;80;18;72;216\r\n/);
  assert.match(data,/2;1286;46\r\n/);
});
test("Пример, добавление, отмена и сброс в модели страницы",()=>{
  const {nodes,window,rowsNow}=app();
  assert.ok(nodes.export.disabled);
  nodes.demo.click();
  assert.equal(nodes.total.textContent,"336 л");
  assert.ok(!nodes.export.disabled);
  nodes.add.click();
  assert.equal(rowsNow().length,3);
  assert.ok(nodes.export.disabled);
  window.confirm=()=>false;
  nodes.reset.click();
  assert.equal(rowsNow().length,3);
  window.confirm=()=>true;
  nodes.reset.click();
  assert.equal(rowsNow().length,1);
  assert.equal(nodes.needed.textContent,"—");
  assert.ok(nodes.export.disabled);
});
test("Локальная работа без сетевых вызовов",()=>{
  assert.doesNotMatch(html,/<script[^>]+src=|<iframe|<form|<link |fetch\(|XMLHttpRequest|sendBeacon|localStorage|innerHTML/i);
  for(const match of html.matchAll(/href="(https:[^"]+)"/g)){
    const u=new URL(match[1].replaceAll("&amp;","&"));
    assert.ok(["tehnozion.com","tz-krd.ru"].includes(u.hostname));
    assert.equal(u.searchParams.get("utm_campaign"),"dgu_fuel");
  }
});
