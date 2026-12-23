import {DATA_VERSION,dailyChartUrl,parseDailyChart,validateDailyBars} from './src/lib/market-data.ts';
import type {Bar} from './src/lib/engine.ts';
type Snapshot={dataVersion:number;interval:'1d';bars:Bar[];source:string;updatedAt:string;firstDate:string;lastDate:string;error?:string};
type PriceCache={match:(key:Request)=>Promise<Response|undefined>;put:(key:Request,value:Response)=>Promise<unknown>};
type Dependencies={fetcher:typeof fetch;now:()=>Date;cache:PriceCache};
function phase(date:Date){const t=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);return t.slice(0,10)+(t.slice(11,16)>='16:15'?'closed':'open');}
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function marketResponse(request:Request,{fetcher,now,cache}:Dependencies):Promise<Response>{
 if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed'},405);
 const instant=now(),key=new Request(new URL('/__qqq_daily_v2',request.url).href);
 let old:Snapshot|null=null;
 try{const hit=await cache.match(key);if(hit){const candidate=await hit.json() as Snapshot;if(candidate.dataVersion===DATA_VERSION&&candidate.interval==='1d'){validateDailyBars(candidate.bars);old=candidate;}}}catch{}
 if(old){const age=instant.getTime()-Date.parse(old.updatedAt);const samePhase=phase(instant)===phase(new Date(old.updatedAt));if(age>=0&&samePhase&&(age<60000||(request.method==='GET'&&age<15*60000)))return json(old);}
 let error='가격 제공처에 연결하지 못했습니다.';
 for(const host of ['query1.finance.yahoo.com','query2.finance.yahoo.com']){
  try{
   const res=await fetcher(dailyChartUrl(host,instant),{headers:{'Accept':'application/json','User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(18000)});
   if(!res.ok)throw Error('가격 제공처 HTTP '+res.status);
   const bars=parseDailyChart(await res.json(),instant);if(bars.length<200)throw Error('충분한 과거 일봉 데이터가 없습니다.');
   const snap:Snapshot={dataVersion:DATA_VERSION,interval:'1d',bars,source:'Yahoo Finance · QQQ 정규장 일봉 종가 (배당 미반영)',updatedAt:instant.toISOString(),firstDate:bars[0].date,lastDate:bars.at(-1)!.date};
   try{await cache.put(key,Response.json(snap,{headers:{'Cache-Control':'public, max-age=86400'}}));}catch{}
   return json(snap);
  }catch(e){error=e instanceof Error?e.message:String(e);}
 }
 const message='일봉 데이터 갱신 실패: '+error;
 return old?json({...old,error:message}):json({error:message},503);
}
export default {
 async fetch(request:Request,env:{ASSETS:Fetcher}):Promise<Response>{
  const pathname=new URL(request.url).pathname;
  if(pathname==='/api/market')return marketResponse(request,{fetcher:fetch,now:()=>new Date(),cache:(caches as CacheStorage & {default:Cache}).default});
  if(pathname.startsWith('/api/')||pathname==='/mcp')return new Response('Not found',{status:404});
  return env.ASSETS.fetch(request);
 }
};
