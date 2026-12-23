import {DATA_VERSION,dailyChartUrl,recentDailyChartUrl,parseDailyChart,validateDailyBars,mergeRecentDaily,latestCompletedQuoteDate,completeLastDailyBar,closeDiagnostics,type ConfirmedClose} from './src/lib/market-data.ts';
import type {Bar} from './src/lib/engine.ts';
type Snapshot={dataVersion:number;interval:'1d';bars:Bar[];source:string;updatedAt:string;firstDate:string;lastDate:string;historyLastDate?:string;recentLastDate?:string;providerMarketDate?:string|null;completedQuote?:ConfirmedClose|null;refreshDiagnostics?:unknown[];error?:string};
type PriceCache={match:(key:Request)=>Promise<Response|undefined>;put:(key:Request,value:Response)=>Promise<unknown>};
type Dependencies={fetcher:typeof fetch;now:()=>Date;cache:PriceCache};
function phase(date:Date){const t=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);return t.slice(0,10)+(t.slice(11,16)>='16:15'?'closed':'open');}
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function marketResponse(request:Request,{fetcher,now,cache}:Dependencies):Promise<Response>{
 if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed'},405);
 const instant=now(),key=new Request(new URL('/__qqq_daily_v'+DATA_VERSION,request.url).href);
 let old:Snapshot|null=null;
 try{const hit=await cache.match(key)||await cache.match(new Request(new URL('/__qqq_daily_v3',request.url).href))||await cache.match(new Request(new URL('/__qqq_daily_v2',request.url).href));if(hit){const candidate=await hit.json() as Snapshot;if([DATA_VERSION,3,2].includes(candidate.dataVersion)&&candidate.interval==='1d'){validateDailyBars(candidate.bars);old=candidate;}}}catch{}
 if(old&&old.dataVersion===DATA_VERSION){const age=instant.getTime()-Date.parse(old.updatedAt);const samePhase=phase(instant)===phase(new Date(old.updatedAt));if(age>=0&&samePhase&&(age<60000||(request.method==='GET'&&age<15*60000)))return json(old);}
 let error='가격 제공처에 연결하지 못했습니다.';
 const refreshDiagnostics:Record<string,unknown>[]=[];
 for(const host of ['query1.finance.yahoo.com','query2.finance.yahoo.com']){
  const diagnostic:Record<string,unknown>={host};refreshDiagnostics.push(diagnostic);
  try{
   async function read(url:string){
    const res=await fetcher(url,{cache:'no-store',headers:{'Accept':'application/json','User-Agent':'Mozilla/5.0','Cache-Control':'no-cache'},signal:AbortSignal.timeout(18000)});
    if(!res.ok)throw Error('가격 제공처 HTTP '+res.status);
    return res.json();
   }
   const historyResponse=await read(dailyChartUrl(host,instant));
   const history=parseDailyChart(historyResponse,instant);
   if(history.length<200)throw Error('충분한 과거 일봉 데이터가 없습니다.');
   const recentResponse=await read(recentDailyChartUrl(host,instant));
   const recent=parseDailyChart(recentResponse,instant);
   diagnostic.historyLastDate=history.at(-1)!.date;diagnostic.recentLastDate=recent.at(-1)!.date;
   diagnostic.historyQuote=closeDiagnostics(historyResponse,instant);diagnostic.recentQuote=closeDiagnostics(recentResponse,instant);
   const completion=completeLastDailyBar(mergeRecentDaily(history,recent),[historyResponse,recentResponse],instant);
   const bars=completion.bars;
   const providerMarketDate=[latestCompletedQuoteDate(historyResponse,instant),latestCompletedQuoteDate(recentResponse,instant)].filter((x):x is string=>!!x).sort().at(-1)||null;
   diagnostic.providerMarketDate=providerMarketDate;
   const lastDate=bars.at(-1)!.date;
   if(providerMarketDate&&lastDate<providerMarketDate)throw Error(`제공처의 최신 거래일은 ${providerMarketDate}이지만 일봉은 ${lastDate}까지만 수신됐습니다.`);
   const snap:Snapshot={dataVersion:DATA_VERSION,interval:'1d',bars,source:'Yahoo Finance · QQQ 정규장 일봉 종가 (배당 미반영)',updatedAt:instant.toISOString(),firstDate:bars[0].date,lastDate,historyLastDate:history.at(-1)!.date,recentLastDate:recent.at(-1)!.date,providerMarketDate,completedQuote:completion.completedQuote};
   try{await cache.put(key,Response.json(snap,{headers:{'Cache-Control':'public, max-age=86400'}}));}catch{}
   return json(snap);
  }catch(e){error=e instanceof Error?e.message:String(e);diagnostic.error=error;}
 }
 const message='일봉 데이터 갱신 실패: '+error;
 return old?json({...old,error:message,refreshDiagnostics}):json({error:message,refreshDiagnostics},503);
}
export async function marketStatus(response:Response):Promise<Response>{
 const s=await response.json() as Partial<Snapshot>;
 return json({dataVersion:s.dataVersion,interval:s.interval,firstDate:s.firstDate,lastDate:s.lastDate,updatedAt:s.updatedAt,barCount:s.bars?.length||0,historyLastDate:s.historyLastDate,recentLastDate:s.recentLastDate,providerMarketDate:s.providerMarketDate,completedQuote:s.completedQuote,refreshDiagnostics:s.refreshDiagnostics,error:s.error},response.status);
}
export default {
 async fetch(request:Request,env:{ASSETS:Fetcher}):Promise<Response>{
  const pathname=new URL(request.url).pathname;
  if(pathname==='/api/market/status'){if(request.method!=='GET')return json({error:'Method not allowed'},405);return marketStatus(await marketResponse(request,{fetcher:fetch,now:()=>new Date(),cache:(caches as CacheStorage & {default:Cache}).default}));}
  if(pathname==='/api/market')return marketResponse(request,{fetcher:fetch,now:()=>new Date(),cache:(caches as CacheStorage & {default:Cache}).default});
  if(pathname.startsWith('/api/')||pathname==='/mcp')return new Response('Not found',{status:404});
  return env.ASSETS.fetch(request);
 }
};
