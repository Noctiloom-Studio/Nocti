import {setTimeout as sleep} from "node:timers/promises";
import {PlanError} from "./server-preview.js";

// Local to a single interaction; not a distributed limiter. Discord bucket
// identifiers exclude major resource IDs, so include the guild/channel ID.
export function discordBudget(send,{deadline,clock=Date.now,wait=sleep}){
 const routes=new Map(),resets=new Map();
 let globalUntil=0,requests=0,waitedMs=0;
 const number=x=>x===null||x===undefined||x===""?null:Number.isFinite(Number(x))&&Number(x)>=0?Number(x):null;
 const route=(url,method)=>{
  const path=new URL(url).pathname.replace(/^\/api\/v\d+/,"");
  const major=path.match(/^\/(guilds|channels)\/(\d+)/)?.[0]??path;
  return {major,key:method+" "+path};
 };
 const cooldown=(key,until)=>resets.set(key,Math.max(resets.get(key)??0,until));
 const delayFor=async(key,minimum=5000)=>{
  const delay=Math.max(0,globalUntil-clock(),(resets.get(key)??0)-clock(),(resets.get(routes.get(key))??0)-clock());
  if(clock()+delay+minimum>deadline)throw new PlanError("Budget API insuffisant pour respecter la prochaine fenêtre Discord.");
  if(delay){await wait(delay);waitedMs+=delay;}
 };
 return {
  stats:()=>({requests,waitedMs}),
  request:async(url,options={},minimum=5000,onDispatch=()=>{})=>{
   const method=options.method??"GET",r=route(url,method);
   await delayFor(r.key,minimum);
   onDispatch();requests++;
   const response=await send(url,{...options,signal:AbortSignal.timeout(Math.max(1,Math.min(5000,Math.floor(deadline-clock()))))});
   const bucket=response.headers.get("x-ratelimit-bucket");
   if(bucket)routes.set(r.key,r.major+":"+bucket);
   const reset=number(response.headers.get("x-ratelimit-reset-after"));
   const remaining=number(response.headers.get("x-ratelimit-remaining"));
   if(remaining===0&&reset!==null)cooldown(routes.get(r.key)??r.key,clock()+Math.ceil(reset*1000)+250);
   if(response.status===429){
    const body=await response.clone().json().catch(()=>({}));
    const seconds=Math.max(1,number(body?.retry_after)??0,number(response.headers.get("retry-after"))??0,reset??0);
    const until=clock()+Math.ceil(seconds*1000)+250;
    if(body?.global===true||response.headers.get("x-ratelimit-global")==="true"||response.headers.get("x-ratelimit-scope")==="global")globalUntil=Math.max(globalUntil,until);
    else cooldown(routes.get(r.key)??r.key,until);
   }
   return response;
  }
 };
}
