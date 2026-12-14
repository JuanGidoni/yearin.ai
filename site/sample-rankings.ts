import { metrics, type Metric } from "../src/shared/rankings.ts";
import type { Board } from "./rankings.ts";

// Deterministic illustration, loaded only when the visitor selects Sample data.
export function sample(year:number,country:string,m:Metric,agent:string): Board {
  const codes = "US ES MX GB CA IN DE BR FR JP CN AU CL AR ZA SE NO FI PT NZ IT ID RU NL TR RO CO KR VN EG PE NG IE PL DK BE AT GR PH TH UA CH KE MA PK VE UY SA MY IL BD KZ TW CZ DZ EC BO IS SG".split(" ");
  const agents=["claude","codex","gemini","opencode","copilot"];
  const winners:Record<string,string>={};
  const populations:Record<string,number>={};
  const scale=[6e9,7300,125,236,13200,290000,6,4600,39e6,7,37,35,54,9,24,8,16,430,23][metrics.indexOf(m)];
  let seed=year;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const cell=(id:string,people:number,peak:number)=>({id,people,total:peak*.42*people,mean:peak*.42,median:peak*.32,peak});
  const countries=codes.map((id,i)=>{
    const choice=rand();
    winners[id]=agents[choice<.43?0:choice<.76?1:choice<.9?2:choice<.96?3:4];
    populations[id]=Math.floor(560+11000/(1+i)*rand());
    const adoption=agent===winners[id] ? .64 : .21;
    return cell(id,Math.floor(populations[id]*(agent?adoption:1)),(agent?4e9:scale)*(.46+.54*rand()));
  });
  const people=country ? populations[country] || 0:Object.values(populations).reduce((a,b)=>a+b,0);
  const tokens=people*1.1e9;
  const order=agents.slice();
  if(country && winners[country]) order.unshift(...order.splice(order.indexOf(winners[country]),1));
  const result=order.map((id,i)=>{
    const users=Math.floor(people*[.65,.42,.28,.14,.08][i]);
    return cell(id,users,tokens*[.45,.31,.12,.08,.04][i]/users/.42);
  });
  const peak=countries.find(c=>c.id===country)?.peak || scale;
  let position=0,last=-1;
  const board=Array.from({length:20},(_,i)=>{
    const v=peak*(m==="minimal"?.12+i*.031:1-i*.029);
    const value=metrics.indexOf(m)<7 || m==="marathon" ? Math.round(v):v;
    if(value!==last)position=i+1;
    last=value;
    return {position,value};
  });
  return {people,tokens,eligible:people,agents:result,countries,board,winners,
    pairs:order.slice(1).map((b,i)=>({a:order[0],b,people:Math.round(people*[.26,.14,.09,.06][i])})),
    titles:["whale","polite","owl","boss","streak","marathon"].map((id,i)=>({id,people:Math.round(people*[.31,.24,.19,.13,.07,.06][i])}))};
}
