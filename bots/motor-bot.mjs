const SUPABASE_URL="https://tzmigdagymfauatjivcl.supabase.co";
const SUPABASE_KEY="sb_publishable_gZ8cx30ZlxlVjlb00vo1nw_LyDC0yGH";
const EMAIL=process.env.BOT_EMAIL,PASSWORD=process.env.BOT_PASSWORD;
const ZONE="Europe/Madrid",FOOTER="— ALLSPORTS Bot · Datos: ESPN/MotoGP";
const MODE=process.argv[2];
const CONFIG={f1:{name:"FÓRMULA 1",subforum:"Fórmula 1",kind:"f1"},motogp:{name:"MOTOGP",subforum:"MotoGP",kind:"moto",category:"MotoGP"},moto2:{name:"MOTO2",subforum:"Moto2",kind:"moto",category:"Moto2"},moto3:{name:"MOTO3",subforum:"Moto3",kind:"moto",category:"Moto3"}}[MODE];
if(!CONFIG)throw new Error("Indica f1, motogp, moto2 o moto3.");
if(!EMAIL||!PASSWORD)throw new Error("Faltan BOT_EMAIL y BOT_PASSWORD.");
const headers={apikey:SUPABASE_KEY,"Content-Type":"application/json"};
async function json(url,options={}){const r=await fetch(url,{...options,headers:{...headers,...(options.headers||{})}});if(!r.ok)throw new Error("HTTP "+r.status+" en "+url+": "+(await r.text()).slice(0,220));const t=await r.text();if(!t.trim())return null;return JSON.parse(t)}
const session=await json(SUPABASE_URL+"/auth/v1/token?grant_type=password",{method:"POST",body:JSON.stringify({email:EMAIL,password:PASSWORD})});
const userId=session.user?.id;if(!session.access_token||!userId)throw new Error("No se pudo iniciar sesión con Informador.");
const auth={Authorization:"Bearer "+session.access_token};
await json(SUPABASE_URL+"/rest/v1/profiles?id=eq."+userId,{method:"PATCH",headers:{...auth,Prefer:"return=minimal"},body:JSON.stringify({username:"Informador"})}).catch(()=>{});
const since=new Date(Date.now()-180*86400000).toISOString();
const offsets=[0,1000,2000,3000,4000];
const postUrl=SUPABASE_URL+"/rest/v1/posts?select=id,content,link_url,created_at,subforum&user_id=eq."+userId+"&created_at=gte."+encodeURIComponent(since)+"&order=created_at.desc&limit=1000";
const replyUrl=SUPABASE_URL+"/rest/v1/replies?select=id,post_id,content,created_at&user_id=eq."+userId+"&created_at=gte."+encodeURIComponent(since)+"&order=created_at.desc&limit=1000";
const [postPages,replyPages]=await Promise.all([
 Promise.all(offsets.map(offset=>json(postUrl+"&offset="+offset,{headers:auth}))),
 Promise.all(offsets.map(offset=>json(replyUrl+"&offset="+offset,{headers:auth})))
]);
const posts=postPages.flatMap(page=>Array.isArray(page)?page:[]),replies=replyPages.flatMap(page=>Array.isArray(page)?page:[]);
const now=Date.now(),from=new Date(now-60*86400000),to=new Date(now+190*86400000);
const madridDate=d=>new Intl.DateTimeFormat("en-CA",{timeZone:ZONE,year:"numeric",month:"2-digit",day:"2-digit"}).format(d);
const madridTime=d=>new Date(d).toLocaleString("es-ES",{timeZone:ZONE,dateStyle:"full",timeStyle:"short"});
const kickoffLabel=d=>new Date(d).toLocaleString("es-ES",{timeZone:ZONE,day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).replace(",", " ·");
const marker=(kind,id)=>"[[ASMOTOR:"+MODE.toUpperCase()+":"+kind+":"+id+"]]";
function findPost(id){return posts.find(p=>p.subforum===CONFIG.subforum&&(p.content||"").includes(marker("PREVIA",id)))||null;}
function replyEventKey(id){const value=String(id);return value.length>36?value.slice(0,36):value;}
function hasReply(postId,kind,id){const prefix="[[ASMOTOR:"+MODE.toUpperCase()+":"+kind+":"+replyEventKey(id);return replies.some(r=>r.post_id===postId&&(r.content||"").includes(prefix))}
function buildPreviaBody(id,title,venue,country,start,end,sessions){
 const startLabel=new Date(start).toLocaleDateString("es-ES",{timeZone:ZONE,dateStyle:"long"}),endLabel=new Date(end).toLocaleDateString("es-ES",{timeZone:ZONE,dateStyle:"long"});
 return [marker("PREVIA",id),"🏁 PREVIA DEL GRAN PREMIO","━━━━━━━━━━━━━━━━━━━━","🏆 "+title,"📍 CIRCUITO | "+venue+(country?" · "+country:""),"📅 FECHAS | "+(startLabel===endLabel?startLabel:startLabel+" — "+endLabel),"🕒 HORARIOS OFICIALES · HORA PENINSULAR",sessions||"Horarios pendientes de confirmación oficial.","","En este hilo encontrarás la parrilla de salida, el resultado de cada carrera y la clasificación del campeonato. ¡Participa y debate con la comunidad!","",FOOTER].join("\n");
}
async function updateThreadPrevia(postId,id,title,venue,country,start,end,sessions,sourceUrl){
 const content="🏁 "+CONFIG.name+" | "+title+" | "+kickoffLabel(start)+"\n"+buildPreviaBody(id,title,venue,country,start,end,sessions);
 const existing=posts.find(p=>p.id===postId);if(!existing||existing.content===content)return false;
 const updated=await json(SUPABASE_URL+"/rest/v1/posts?id=eq."+encodeURIComponent(postId),{method:"PATCH",headers:{...auth,Prefer:"return=representation"},body:JSON.stringify({content,link_url:sourceUrl||null})});
 if(Array.isArray(updated)&&updated.length){existing.content=content;existing.link_url=sourceUrl||null;console.log("Previa actualizada:",title);return true;}
 return false;
}
async function createThread(id,title,venue,country,start,end,sessions,sourceUrl,displayLabel=null){
 const body=buildPreviaBody(id,title,venue,country,start,end,sessions);
 const res=await json(SUPABASE_URL+"/rest/v1/posts",{method:"POST",headers:{...auth,Prefer:"return=representation"},body:JSON.stringify({user_id:userId,sport:"Motor",subforum:CONFIG.subforum,content:"🏁 "+CONFIG.name+" | "+title+" | "+(displayLabel||kickoffLabel(start))+"\n"+body,link_url:sourceUrl||null})});
 const row=Array.isArray(res)?res[0]:res;if(row?.id){posts.unshift(row);console.log("Hilo creado:",title)}return row?.id||null;
}
async function addReply(postId,kind,id,title,lines,replaceExisting=false){
 if(!postId)return false;
 const content=[marker(kind,id),"━━━━━━━━━━━━━━━━━━━━",title,"━━━━━━━━━━━━━━━━━━━━",...lines,"",FOOTER].join("\n");
 if(content.length>2200){console.log("Aviso: "+kind+" supera 2200 caracteres; se omite sin recortar.");return false}
 const prefix="[[ASMOTOR:"+MODE.toUpperCase()+":"+kind+":"+replyEventKey(id);
 const kindPrefix="[[ASMOTOR:"+MODE.toUpperCase()+":"+kind+":";
 const existing=replies.find(r=>r.post_id===postId&&(r.content||"").includes(kindPrefix));
 if(existing){
  if(!replaceExisting||existing.content===content)return false;
  await json(SUPABASE_URL+"/rest/v1/replies?id=eq."+encodeURIComponent(existing.id),{method:"PATCH",headers:{...auth,Prefer:"return=minimal"},body:JSON.stringify({content})});
  existing.content=content;console.log("Respuesta actualizada:",kind,id);return true;
 }
 await json(SUPABASE_URL+"/rest/v1/replies",{method:"POST",headers:{...auth,Prefer:"return=minimal"},body:JSON.stringify({post_id:postId,user_id:userId,content})});
 replies.unshift({post_id:postId,user_id:userId,content});console.log("Respuesta publicada:",kind,id);return true;
}
function dateWithin(d){const t=new Date(d).getTime();return Number.isFinite(t)&&t>=from.getTime()&&t<=to.getTime()}
function fmtRows(rows,mapper){return rows.map(mapper).filter(Boolean)}
async function runMoto(){
 const base="https://api.motogp.pulselive.com/motogp/v1";
 const h={"Accept":"application/json","Origin":"https://www.motogp.com","Referer":"https://www.motogp.com/","User-Agent":"Mozilla/5.0 ALLSPORTS bot"};
 const seasons=await json(base+"/results/seasons",{headers:h});
 const seasonList=(Array.isArray(seasons)?seasons:[]).slice().sort((a,b)=>(Number(Boolean(b.current))-Number(Boolean(a.current)))||(Number(b.year||0)-Number(a.year||0))).slice(0,3);
 if(!seasonList.length)throw new Error("La API de MotoGP no ha devuelto temporadas.");
 const normCategory=x=>String(x||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
 const wanted=normCategory(CONFIG.category),sources=[];
 for(const candidate of seasonList){
  const pair=await Promise.all([json(base+"/results/events?seasonUuid="+encodeURIComponent(candidate.id),{headers:h}),json(base+"/results/categories?seasonUuid="+encodeURIComponent(candidate.id),{headers:h})]);
  const events=Array.isArray(pair[0])?pair[0]:(Array.isArray(pair[0]?.events)?pair[0].events:[]);
  const categories=Array.isArray(pair[1])?pair[1]:(Array.isArray(pair[1]?.categories)?pair[1].categories:(Array.isArray(pair[1]?.data)?pair[1].data:[]));
  const category=categories.find(x=>{const n=normCategory(x.name||x.short_name||x.abbreviation||"");return Boolean(n)&&(n===wanted||n.includes(wanted)||wanted.includes(n));});
  if(category?.id)sources.push({season:candidate,events,category});
 }
 if(!sources.length)throw new Error("No se encontró la categoría "+CONFIG.category+" en las últimas temporadas de MotoGP.");
 let created=0,grids=0,results=0,standings=0;
 for(const source of sources){
  const {season,events,category}=source;
  const sessionCache=new Map(),totals=new Map();
  if(Number(season.year)===2026){
   for(const standingEvent of events){
    const eventId=standingEvent.id||standingEvent.event_id||standingEvent.toad_api_uuid;if(!eventId)continue;
    const sessionList=await json(base+"/results/sessions?eventUuid="+encodeURIComponent(eventId)+"&categoryUuid="+encodeURIComponent(category.id),{headers:h}).catch(()=>[]);
    sessionCache.set(String(eventId),Array.isArray(sessionList)?sessionList:[]);
    for(const session of sessionList||[]){
     if(!["RAC","SPR"].includes(String(session.type||"").toUpperCase()))continue;
     const classification=await json(base+"/results/session/"+encodeURIComponent(session.id)+"/classification?seasonYear="+season.year+"&test=false",{headers:h}).catch(()=>null);
     const rows=Array.isArray(classification?.classification)?classification.classification:[];
     for(const row of rows){
      const rider=row.rider?.full_name||row.rider?.name;if(!rider)continue;
      const key=rider.toLowerCase(),item=totals.get(key)||{name:rider,number:row.rider?.number||"",points:0,wins:0};
      item.points+=Number(row.points)||0;if(Number(row.position)===1)item.wins++;
      totals.set(key,item);
     }
    }
   }
  }
  const championshipRows=[...totals.values()].sort((a,b)=>b.points-a.points||b.wins-a.wins);
  const championshipLines=fmtRows(championshipRows.slice(0,25), (x,i)=> (i+1)+". "+(x.number?"#"+x.number+" ":"")+x.name+" · "+x.points+" pts");
  for(const ev of events){
  const eventId=ev.id||ev.event_id||ev.toad_api_uuid;if(!eventId)continue;
  const eventUuid=eventId;
  const ss=sessionCache.has(String(eventId))?sessionCache.get(String(eventId)):await json(base+"/results/sessions?eventUuid="+encodeURIComponent(eventUuid)+"&categoryUuid="+encodeURIComponent(category.id),{headers:h});
  if(!Array.isArray(ss)||!ss.length)continue;
  const apiOrdered=ss.filter(x=>x.date).sort((a,b)=>new Date(a.date)-new Date(b.date));if(!apiOrdered.length)continue;
  const venue=ev.circuit?.name||ev.circuit_name||"Circuito por confirmar",country=ev.country?.name||"",title=ev.sponsored_name||ev.name||ev.short_name||"Gran Premio";
  const ordered=apiOrdered;
  const start=ordered[0].date;
  const end=ordered[ordered.length-1].date;
  const key=String(eventId)+"-"+String(category.id);let post=findPost(key);
  if(!dateWithin(start)&&!(new Date(end).getTime()>=from.getTime()&&new Date(start).getTime()<=to.getTime()))continue;
  const firstTime=new Date(start).getTime();
  const schedule=ordered.map(s=>(s.type||"SESIÓN")+" | "+madridTime(s.date)).join("\n");
  if(!post&&firstTime-now<=8*86400000&&firstTime>=now-86400000){
   const id=await createThread(key,title,venue,country,start,end,schedule,"https://www.motogp.com/");
   if(id){created++;post=posts.find(p=>p.id===id)}
  }
  if(!post)continue;
  await updateThreadPrevia(post.id,key,title,venue,country,start,end,schedule,"https://www.motogp.com/");
  // Cada respuesta queda vinculada únicamente al hilo de su evento y categoría.
  const grid=await json(base+"/results/event/"+encodeURIComponent(eventId)+"/category/"+encodeURIComponent(category.id)+"/grid",{headers:h}).catch(()=>null);
  if(Array.isArray(grid)&&grid.length){
   const lines=fmtRows(grid.sort((a,b)=>(a.qualifying_position||999)-(b.qualifying_position||999)).slice(0,20),x=>{const rider=x.rider?.full_name||x.rider?.name;if(!rider)return null;return (x.qualifying_position||x.position||"—")+". "+(x.rider?.number||x.number||"")+" "+rider+(x.qualifying_time?" · "+x.qualifying_time:"")});
   if(lines.length&&await addReply(post.id,"PARRILLA",key,"🏁 PARRILLA DE SALIDA",lines,true))grids++;
  }
  const race=ordered.filter(s=>["RAC","RACE"].includes(String(s.type||"").toUpperCase())).sort((a,b)=>new Date(b.date)-new Date(a.date))[0];
  if(race&&new Date(race.date).getTime()<now){
   const cls=await json(base+"/results/session/"+encodeURIComponent(race.id)+"/classification?seasonYear="+season.year+"&test=false",{headers:h}).catch(()=>null);
   const rows=Array.isArray(cls?.classification)?cls.classification:[];
   if(rows.length){
    const lines=fmtRows(rows.sort((a,b)=>(a.position||999)-(b.position||999)).slice(0,28),x=>{const rider=x.rider?.full_name||x.rider?.name;if(!rider)return null;return (x.position||"—")+". "+(x.rider?.number?"#"+x.rider.number+" ":"")+rider+(x.points!=null?" · "+x.points+" pts":"")});
    if(lines.length&&await addReply(post.id,"RESULTADO",key,"🏆 RESULTADO OFICIAL DE LA CARRERA",lines,true))results++;
    if(championshipLines.length&&await addReply(post.id,"CLASIFICACION",key,"CLASIFICACIÓN DEL CAMPEONATO · PILOTOS",championshipLines,true))standings++;
   }
  }
 }
 }
 console.log(CONFIG.name+": "+created+" hilos; "+grids+" parrillas; "+results+" resultados; "+standings+" clasificaciones.");
}
async function runF1(){
 const base="https://site.api.espn.com/apis/site/v2/sports/racing/f1";
 const months=new Set();for(let d=new Date(from);d<=to;d.setUTCDate(d.getUTCDate()+1))months.add(madridDate(d).replaceAll("-","").slice(0,6));
 const boards=await Promise.all([...months].map(m=>json(base+"/scoreboard?dates="+m).catch(e=>{console.log("Calendario F1 no disponible:",m,e.message);return null})));
 const events=[...new Map(boards.flatMap(b=>Array.isArray(b?.events)?b.events:[]).map(e=>[String(e.id),e])).values()];
 let created=0,grids=0,results=0,standings=0;
 const label=c=>[c?.type?.text,c?.type?.abbreviation,c?.type?.name,c?.name,c?.shortName].filter(Boolean).join(" ");
 const state=c=>{const s=c?.status?.type||{};return s.completed===true||s.state==="post"||/final|complete|completed/i.test((s.description||"")+" "+(s.name||""))?"post":(s.state||"");};
 const circuitInfo=title=>{const n=String(title||"").toLowerCase();const rows=[["abu dhabi","Yas Marina Circuit","Emiratos Árabes Unidos"],["qatar","Lusail International Circuit","Catar"],["las vegas","Las Vegas Strip Circuit","Estados Unidos"],["bahrain","Bahrain International Circuit","Baréin"],["saudi","Jeddah Corniche Circuit","Arabia Saudí"],["australian","Albert Park Grand Prix Circuit","Australia"],["chinese","Shanghai International Circuit","China"],["japanese","Suzuka International Racing Course","Japón"],["miami","Miami International Autodrome","Estados Unidos"],["monaco","Circuit de Monaco","Mónaco"],["spanish","Circuit de Barcelona-Catalunya","España"],["canadian","Circuit Gilles-Villeneuve","Canadá"],["austrian","Red Bull Ring","Austria"],["british","Silverstone Circuit","Reino Unido"],["belgian","Circuit de Spa-Francorchamps","Bélgica"],["hungarian","Hungaroring","Hungría"],["dutch","Circuit Zandvoort","Países Bajos"],["italian","Autodromo Nazionale Monza","Italia"],["azerbaijan","Baku City Circuit","Azerbaiyán"],["singapore","Marina Bay Street Circuit","Singapur"],["united states","Circuit of The Americas","Estados Unidos"],["mexico","Autódromo Hermanos Rodríguez","México"],["são paulo","Autódromo José Carlos Pace","Brasil"],["sao paulo","Autódromo José Carlos Pace","Brasil"]];return rows.find(([needle])=>n.includes(needle))||[];};
 for(const e of events){
  const competitions=e.competitions||[],comp=competitions[0],date=e.date||comp?.date;if(!date||!dateWithin(date))continue;
  const title=e.name||e.shortName||"Gran Premio",address=comp?.venue?.address||{},mapped=circuitInfo(title);
  const venue=comp?.venue?.fullName||e.venue?.fullName||mapped[1]||"Circuito por confirmar",country=address.country||mapped[2]||"";
  const eventDates=competitions.map(c=>c.date).filter(Boolean).sort((a,b)=>new Date(a)-new Date(b));
  const eventEnd=eventDates[eventDates.length-1]||date;
  const key=String(e.id);let post=findPost(key);
  const schedule=competitions.map(c=>(label(c)||"SESIÓN")+" | "+madridTime(c.date||date)).join("\n");
  if(!post&&new Date(date).getTime()-now<=5*86400000&&new Date(date).getTime()>=now-86400000){
   const id=await createThread(key,title,venue,country,date,eventEnd,schedule,"https://www.espn.com/racing/");
   if(id){created++;post=posts.find(p=>p.id===id)}
  }
  if(!post)continue;
  await updateThreadPrevia(post.id,key,title,venue,country,date,eventEnd,schedule,"https://www.espn.com/racing/");
  const qualifyingComp=competitions.find(c=>/qual/i.test(label(c)));
  const raceComp=competitions.find(c=>/\brace\b|^rac$|carrera|grand prix/i.test(label(c)));
  if(qualifyingComp&&state(qualifyingComp)==="post"){
   const qRows=qualifyingComp.competitors||[];
   const grid=fmtRows([...qRows].sort((a,b)=>(a.order||a.position||999)-(b.order||b.position||999)),x=>{const name=x.athlete?.displayName||x.driver?.displayName||x.team?.displayName||x.displayName;if(!name)return null;return (x.order||x.position||"—")+". "+name});
   if(grid.length&&await addReply(post.id,"PARRILLA",key,"PARRILLA DE SALIDA",grid,true))grids++;
  }
  if(raceComp&&state(raceComp)==="post"){
   const summary=await json(base+"/summary?event="+encodeURIComponent(e.id)).catch(()=>null);
   const summaryRace=(summary?.competitions||[]).find(c=>/\brace\b|^rac$|carrera|grand prix/i.test(label(c)));
   const competitors=raceComp.competitors?.length?raceComp.competitors:(summaryRace?.competitors||[]);
   const ordered=[...competitors].sort((a,b)=>(a.order||a.position||999)-(b.order||b.position||999));
   const result=fmtRows(ordered,x=>{const name=x.athlete?.displayName||x.driver?.displayName||x.team?.displayName||x.displayName;if(!name)return null;return (x.order||x.position||"—")+". "+name+(x.score?" · "+x.score:"")});
   if(result.length&&await addReply(post.id,"RESULTADO",key,"RESULTADO FINAL",result,true))results++;
   const standingsTable=await json("https://site.api.espn.com/apis/v2/sports/racing/f1/standings?seasontype=1").catch(()=>null);
   const groups=Array.isArray(standingsTable?.children)?standingsTable.children:(Array.isArray(standingsTable)?standingsTable:[]);
   const groupEntries=group=>Array.isArray(group?.standings?.entries)?group.standings.entries:(Array.isArray(group?.entries)?group.entries:[]);
   const driverGroup=groups.find(g=>/driver|piloto/i.test(g.name||g.displayName||g.abbreviation||""));
   const teamGroup=groups.find(g=>/constructor|team|constructores|equipos/i.test(g.name||g.displayName||g.abbreviation||""));
   const allEntries=groups.flatMap(groupEntries);
   const driverEntries=driverGroup?groupEntries(driverGroup):allEntries.filter(x=>x.athlete||x.driver);
   const teamEntries=teamGroup?groupEntries(teamGroup):allEntries.filter(x=>!x.athlete&&!x.driver&&(x.team||x.constructor));
   const standingsLines=entries=>fmtRows(entries.slice(0,20),(x,i)=>{const a=x.athlete||x.driver||x.team||x.constructor||{},name=a.displayName||a.fullName||a.name||x.displayName||x.name;if(!name)return null;const stats=Array.isArray(x.stats)?x.stats:[];const stat=keys=>stats.find(y=>keys.some(k=>String(y.name||y.abbreviation||y.type||"").toLowerCase().includes(k)));const rankStat=stat(["rank","position"]),pointStat=stat(["points","pts"]);const rank=x.rank??x.position??rankStat?.displayValue??rankStat?.value??i+1;const points=pointStat?.displayValue??pointStat?.value??x.points??x.score;return rank+". "+name+(points!=null?" · "+points+" pts":"")});
   const driverLines=standingsLines(driverEntries),teamLines=standingsLines(teamEntries);
   const combined=[...(driverLines.length?["🏎️ CAMPEONATO DE PILOTOS",...driverLines]:[]),...(teamLines.length?["","🏁 CAMPEONATO DE CONSTRUCTORES",...teamLines]:[])];
   if(combined.length&&await addReply(post.id,"CLASIFICACION",key,"📊 CLASIFICACIÓN DEL MUNDIAL",combined,true))standings++;
  }
 }
 console.log("FÓRMULA 1: "+created+" hilos; "+grids+" parrillas; "+results+" resultados; "+standings+" clasificaciones.");
}
if(CONFIG.kind==="moto")await runMoto();else await runF1();
