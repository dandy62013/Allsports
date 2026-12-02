const SUPABASE_URL="https://tzmigdagymfauatjivcl.supabase.co";
const SUPABASE_KEY="sb_publishable_gZ8cx30ZlxlVjlb00vo1nw_LyDC0yGH";
const EMAIL=process.env.BOT_EMAIL,PASSWORD=process.env.BOT_PASSWORD;
const ZONE="Europe/Madrid",FOOTER="— ALLSPORTS Bot · Datos: ESPN";
if(!EMAIL||!PASSWORD)throw new Error("Faltan BOT_EMAIL y BOT_PASSWORD.");
const headers={apikey:SUPABASE_KEY,"Content-Type":"application/json"};
async function json(url,options={}){const r=await fetch(url,{...options,headers:{...headers,...(options.headers||{})}});if(!r.ok)throw new Error("HTTP "+r.status+" en "+url+": "+(await r.text()).slice(0,200));const t=await r.text();return t.trim()?JSON.parse(t):null}
const session=await json(SUPABASE_URL+"/auth/v1/token?grant_type=password",{method:"POST",body:JSON.stringify({email:EMAIL,password:PASSWORD})});
const userId=session.user?.id;if(!session.access_token||!userId)throw new Error("No se pudo iniciar sesión con Informador.");
const auth={Authorization:"Bearer "+session.access_token};
await json(SUPABASE_URL+"/rest/v1/profiles?id=eq."+userId,{method:"PATCH",headers:{...auth,Prefer:"return=minimal"},body:JSON.stringify({username:"Informador"})}).catch(()=>{});
const since=new Date(Date.now()-45*86400000).toISOString();
const [pRows,rRows]=await Promise.all([
 json(SUPABASE_URL+"/rest/v1/posts?select=id,content,created_at,subforum&user_id=eq."+userId+"&created_at=gte."+encodeURIComponent(since)+"&order=created_at.desc&limit=1000",{headers:auth}),
 json(SUPABASE_URL+"/rest/v1/replies?select=id,post_id,content,created_at&user_id=eq."+userId+"&created_at=gte."+encodeURIComponent(since)+"&order=created_at.desc&limit=3000",{headers:auth})
]);
const posts=Array.isArray(pRows)?pRows:[],replies=Array.isArray(rRows)?rRows:[];
const now=Date.now(),ZONE_FMT=d=>new Date(d).toLocaleString("es-ES",{timeZone:ZONE,dateStyle:"medium",timeStyle:"short"}),shortDate=d=>new Date(d).toLocaleString("es-ES",{timeZone:ZONE,day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).replace(","," · ");
const marker=(...x)=>"[[ASTENIS:"+x.join(":")+"]]";
function findPost(token,subforum){return posts.find(p=>p.subforum===subforum&&(p.content||"").includes(token))}
async function createPost(subforum,title,body,link){const content=title+"\n"+body+"\n\n"+FOOTER;if(content.length>1000)throw new Error("Hilo demasiado largo: "+title);const data=await json(SUPABASE_URL+"/rest/v1/posts",{method:"POST",headers:{...auth,Prefer:"return=representation"},body:JSON.stringify({user_id:userId,sport:"Tenis",subforum,content,link_url:link||null})});const p=Array.isArray(data)?data[0]:data;if(p?.id){posts.unshift(p);console.log("Hilo creado:",title)}return p?.id||null}
function hasReply(postId,token){return replies.some(r=>r.post_id===postId&&(r.content||"").includes(token))}
async function reply(postId,token,heading,lines){if(!postId||hasReply(postId,token))return false;let body=[token,heading,...lines].join("\n");const suffix="\n\n"+FOOTER,max=1000-suffix.length;if(body.length>max)body=body.slice(0,max-2).trimEnd()+"…";await json(SUPABASE_URL+"/rest/v1/replies",{method:"POST",headers:{...auth,Prefer:"return=minimal"},body:JSON.stringify({post_id:postId,user_id:userId,content:body+suffix})});replies.unshift({post_id:postId,content:body});console.log("Respuesta:",heading);return true}
function eventMatches(e){return(e.groupings||[]).flatMap(g=>(g.competitions||[]).map(c=>({c,group:g.grouping?.displayName||g.displayName||""})))}
function compNames(c){return(c.competitors||[]).map(x=>x.athlete?.displayName||x.team?.displayName||x.displayName||x.name||"").filter(Boolean)}
function compScore(c){return(c.competitors||[]).map(x=>{const n=x.athlete?.displayName||x.team?.displayName||x.displayName||x.name||"Tenista";const sets=(x.linescores||[]).map(s=>s.displayValue??s.value??s).join(" ");return n+(sets?" ("+sets+")":"")+(x.winner?" · GANADOR":"")}).join(" vs ")}
function isDone(c){const s=c.status?.type||{};return s.completed===true||s.state==="post"||/final|retired|walkover/i.test((s.description||"")+" "+(s.name||""))}
function roundNumber(c){const s=((c.round?.displayName||c.notes?.[0]?.text||"")+"").toLowerCase();if(/quarter|cuartos/.test(s))return 4;if(/semi/.test(s))return 3;if(/final/.test(s)&&!/qualifying|quarter|semi/.test(s))return 2;if(/round of 16|octavos/.test(s))return 5;return 0}
function isGrandSlam(n){return /australian open|roland.garros|french open|wimbledon|us open/i.test(n||"")}
function canonical(n){return String(n||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z]/g,"")}
async function runRankings(tour){
 const sub=tour==="ATP"?"ATP":"WTA",token="[[ASTENIS:RANKING:"+tour+":";
 const matching=posts.filter(p=>p.subforum===sub&&(p.content||"").includes(token)).sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
 const old=matching[0]||null,duplicates=matching.slice(1);
 const data=await json("https://site.api.espn.com/apis/site/v2/sports/tennis/"+tour.toLowerCase()+"/rankings");
 const groups=Array.isArray(data?.rankings)?data.rankings:[],rankGroup=groups.find(x=>/singles|individual/i.test(x.name||x.type||""))||groups[0],rows=rankGroup?.ranks||rankGroup?.athletes||rankGroup?.entries||data?.ranks||data?.athletes||[];
 const sorted=[...rows].sort((a,b)=>(a.current??a.rank??a.position??999)-(b.current??b.rank??b.position??999)).slice(0,40);
 if(sorted.length<40)throw new Error("ESPN solo ha devuelto "+sorted.length+" puestos del ranking "+tour+"; no publico una lista incompleta.");
 const oldMarker=(old?.content||"").match(/\[\[ASTENIS:RANKING:(?:ATP|WTA):(\d{8})\]\]/);
 const oldDate=oldMarker?new Date(oldMarker[1].slice(0,4)+"-"+oldMarker[1].slice(4,6)+"-"+oldMarker[1].slice(6,8)+"T12:00:00Z").getTime():0;
 const oldRows=(old?.content||"").split(/\r?\n/).map(line=>{const modern=line.match(/^(\d+)\|([^|\r\n]+)/),legacy=line.match(/^(\d+)\.\s*(.*?)\s*[·|]\s*[\d,.]+\s*pts/i),match=modern||legacy;return match?{pos:Number(match[1]),name:match[2].trim()}:null}).filter(Boolean);
 const previous=new Map(oldRows.map(x=>[x.name.toLocaleLowerCase("es"),x.pos]));
 const hasV2=oldRows.length>0&&(old?.content||"").split(/\r?\n/).some(line=>/^\d+\|[^|]+\|[\d,.]+\|/.test(line));
 if(old&&oldDate&&now-oldDate<15*86400000){console.log(tour+": ranking ya actualizado en esta quincena; se mantiene.");return;}
 const rankingDate=data?.asOf||rankGroup?.asOf||rankGroup?.date||new Date().toISOString();
 const stamp=new Date().toISOString().slice(0,10).replaceAll("-","");
 const entries=sorted.map((x,i)=>{
  const athlete=x.athlete||x.player||x,name=athlete.shortName||athlete.displayName||athlete.fullName||athlete.name||"Tenista";
  const pos=Number(x.current??x.rank??x.position??i+1),points=Number(x.points??x.pointTotal??x.totalPoints);
  if(!Number.isFinite(points))throw new Error(tour+": ESPN no ha facilitado los puntos de "+name+".");
  const cleanName=String(name).replace(/[|\n\r]/g," ").trim(),before=previous.get(cleanName.toLocaleLowerCase("es"));
  const movement=before===undefined?"NUEVO":before>pos?"↑"+(before-pos):before<pos?"↓"+(pos-before):"—";
  return {pos,name:cleanName,points,movement};
 });
 const title="🎾 RANKING "+tour+" | "+new Date(rankingDate).toLocaleDateString("es-ES",{timeZone:ZONE});
 let selected=entries.slice(0,40);
 let body=[marker("RANKING",tour,stamp),"Clasificación mundial individual · Top 40",...selected.map(x=>x.pos+"|"+x.name+"|"+Math.round(x.points)+"|"+x.movement)].join("\n");
 let content=title+"\n"+body+"\n\n"+FOOTER;
 if(content.length>1000){
  selected=entries.slice(0,20);
  body=[marker("RANKING",tour,stamp),"Clasificación mundial individual · Top 20",...selected.map(x=>x.pos+"|"+x.name+"|"+Math.round(x.points)+"|"+x.movement)].join("\n");
  content=title+"\n"+body+"\n\n"+FOOTER;
 }
 if(content.length>1000)throw new Error(tour+": el ranking supera el límite de 1000 caracteres incluso con Top 20.");
 if(old){
  const oldReplies=replies.filter(r=>r.post_id===old.id);
  if(oldReplies.length){
   await json(SUPABASE_URL+"/rest/v1/replies?post_id=eq."+old.id+"&user_id=eq."+userId,{method:"DELETE",headers:{...auth,Prefer:"return=minimal"}});
   for(let i=replies.length-1;i>=0;i--)if(replies[i].post_id===old.id)replies.splice(i,1);
   console.log(tour+": "+oldReplies.length+" respuestas antiguas retiradas.");
  }
  const updated=await json(SUPABASE_URL+"/rest/v1/posts?id=eq."+old.id,{method:"PATCH",headers:{...auth,Prefer:"return=representation"},body:JSON.stringify({content,link_url:null})});
  if(Array.isArray(updated)&&updated.length){old.content=content;console.log(tour+": ranking actualizado en el hilo original con comparación de 15 días.");}
  else{throw new Error(tour+": Supabase no confirmó la actualización del hilo original; no se crea un hilo duplicado.");}
 }else{
  const id=await createPost(sub,title,body,null);
  if(id)console.log(tour+": primer ranking publicado; las flechas comparativas aparecerán en la siguiente actualización quincenal.");
 }
 if(old){
  for(const duplicate of duplicates){
   const hasReplies=replies.some(r=>r.post_id===duplicate.id);
   if(!hasReplies){
    await json(SUPABASE_URL+"/rest/v1/posts?id=eq."+duplicate.id,{method:"DELETE",headers:{...auth,Prefer:"return=minimal"}}).catch(error=>console.log(tour+": no se pudo retirar el duplicado "+duplicate.id+": "+error.message));
   }else console.log(tour+": se conserva duplicado con respuestas de usuarios: "+duplicate.id);
  }
 }
}
async function getBoards(tour){const months=new Set();for(let i=0;i<3;i++){const d=new Date();d.setUTCMonth(d.getUTCMonth()+i);months.add(d.toISOString().slice(0,7).replace("-",""))}const pages=await Promise.all([...months].map(m=>json("https://site.api.espn.com/apis/site/v2/sports/tennis/"+tour+"/scoreboard?dates="+m).catch(e=>{console.log("Calendario "+tour+" no disponible",m,e.message);return null})));return [...new Map(pages.flatMap(x=>Array.isArray(x?.events)?x.events:[]).map(e=>[String(e.id),e])).values()]}
async function runGrandSlams(events){let created=0,results=0;const slams=new Map();for(const e of events){if(!isGrandSlam(e.name))continue;const k=canonical(e.name);if(!slams.has(k))slams.set(k,{name:e.name,events:[]});slams.get(k).events.push(e)}
for(const [key,item] of slams){const all=item.events.flatMap(e=>eventMatches(e).map(x=>({e,...x})));const firstEvent=item.events[0],start=new Date(firstEvent.date||now).getTime(),end=new Date(firstEvent.endDate||firstEvent.date||now).getTime(),sub="Grand Slams",token=marker("SLAM",key);let post=findPost(token,sub);
if(!post&&start-now<=7*86400000&&end>=now){const date=new Date(start);const id=await createPost(sub,"🎾 "+item.name+" | "+date.toLocaleDateString("es-ES",{timeZone:ZONE}),[token,"HILO OFICIAL DEL TORNEO","Seguiremos aquí los resultados de cuartos de final, semifinales y final.","¡Comenta el torneo con la comunidad ALLSPORTS!"].join("\n"),"https://www.espn.com/tennis/");if(id){created++;post=posts.find(p=>p.id===id)}}
if(!post)continue;
for(const x of all){const c=x.c;if(roundNumber(c)<2||!isDone(c))continue;const id=String(c.id||c.uid||canonical(compNames(c).join("-")));const tok=marker("SLAM_RESULT",key,id);const names=compNames(c);const date=c.date||x.e.date;const line=(c.round?.displayName||"Eliminatoria")+" · "+(date?shortDate(date):"")+"\n"+(names.length?compScore(c):c.name||"Partido");if(await reply(post.id,tok,"RESULTADO",line.split("\n")))results++}
}
console.log("Grand Slams: "+created+" hilos; "+results+" resultados de cuartos en adelante.")}
function countryNames(c){return(c.competitors||[]).map(x=>x.team?.displayName||x.team?.name||x.athlete?.displayName||x.displayName||"")}
function spainMatch(c){return(c.competitors||[]).some(x=>String(x.team?.abbreviation||"").toUpperCase()==="ESP"||/^(spain|españa)$/i.test(x.team?.displayName||x.team?.name||"")||/^(spain|españa)$/i.test(x.athlete?.flagAltText||x.athlete?.flag?.alt||""))}
async function runNational(events,kind,sub,label){let previews=0,results=0;const unique=[...new Map(events.map(e=>[String(e.id),e])).values()];for(const e of unique){if(!/davis cup|billie jean king cup/i.test(e.name||""))continue;const spanish=eventMatches(e).map(x=>x.c).filter(spainMatch);if(!spanish.length)continue;const token=marker(kind,e.id);let post=findPost(token,sub);const upcoming=spanish.filter(c=>c.date&&new Date(c.date).getTime()>=now&&new Date(c.date).getTime()-now<=24*3600000).sort((a,b)=>new Date(a.date)-new Date(b.date))[0];if(!post&&upcoming){const teams=countryNames(upcoming);const title="🎾 "+label+" | España · "+teams.join(" vs ")+" | "+shortDate(upcoming.date);const pid=await createPost(sub,title,[token,"PREVIA","España disputa esta eliminatoria de "+label+".","FECHA Y HORA | "+ZONE_FMT(upcoming.date),"RIVAL | "+teams.filter(n=>!/spain|españa/i.test(n)).join(", ")||"Por confirmar","¡Vamos, España!"].join("\n"),"https://www.espn.com/tennis/");if(pid){previews++;post=posts.find(p=>p.id===pid)}}if(!post)continue;for(const match of spanish){if(!isDone(match))continue;const matchId=String(match.id||match.uid||"");if(!matchId)continue;const score=compScore(match);if(await reply(post.id,marker(kind+"_RESULT",matchId),"RESULTADO · "+shortDate(match.date||e.date),[score||"Resultado oficial disponible"]))results++}}console.log(label+": "+previews+" hilos; "+results+" resultados de España.")}
const [atp,wta]=await Promise.all([getBoards("atp"),getBoards("wta")]);
await runRankings("ATP");await runRankings("WTA");
await runGrandSlams([...atp,...wta]);
await runNational([...atp,...wta],"DAVIS","Copa Davis","Copa Davis");
await runNational([...atp,...wta],"BJK","Billie Jean King Cup","Billie Jean King Cup");
