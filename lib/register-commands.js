import { setTimeout as sleep } from "node:timers/promises";

// Discord expresses retry_after and Retry-After in seconds.
export async function registerCommands(commands, url, token, {send=fetch, wait=sleep, log=console.log}={}) {
  for (const command of commands) {
    let waited = 0;
    for (let attempt=0;;attempt++) {
      const response=await send(url,{
        method:"POST",
        headers:{authorization:"Bot "+token,"content-type":"application/json"},
        body:JSON.stringify(command),
        signal:AbortSignal.timeout(10000),
      });
      if(response.ok) {
        log("Commande /"+command.name+" enregistrée.");
        break;
      }
      if(response.status!==429) throw Error("Enregistrement de /"+command.name+" refusé par Discord (HTTP "+response.status+").");
      const data=await response.json().catch(()=>({}));
      const values=[data.retry_after,response.headers.get("retry-after"),response.headers.get("x-ratelimit-reset-after")]
        .filter(x=>x!==null&&x!==undefined&&x!=="").map(Number).filter(x=>Number.isFinite(x)&&x>=0);
      const delay=Math.ceil(Math.max(1,...values)*1000)+250;
      if(attempt>=4||waited+delay>60000) throw Error("Limite Discord persistante pour /"+command.name+" (HTTP 429).");
      waited+=delay;
      log("Limite Discord : nouvel essai de /"+command.name+" après "+delay+" ms.");
      await wait(delay);
    }
  }
}
