import {DATA_VERSION,dailyChartUrl,recentDailyChartUrl,parseDailyChart,mergeRecentDaily,latestCompletedQuoteDate,completeLastDailyBar,closeDiagnostics} from './src/lib/market-data.ts';
import {mergeMarketSnapshots,readMarketSnapshot,type MarketSnapshot} from './src/lib/market-snapshot.ts';
import {SECONDARY_DAILY_URL,SECONDARY_DAILY_SOURCE,parseSecondaryDaily,mergeSecondaryDaily} from './src/lib/secondary-daily.ts';
import {d1SnapshotStore,type SnapshotStore} from './src/lib/snapshot-store.ts';
import type {Bar} from './src/lib/engine.ts';
type Snapshot=MarketSnapshot & {dataVersion:number;interval:'1d';firstDate:string};
type PriceCache={match:(key:Request)=>Promise<Response|undefined>;put:(key:Request,value:Response)=>Promise<unknown>};
type Dependencies={fetcher:typeof fetch;now:()=>Date;cache:PriceCache;store?:SnapshotStore};
const nyDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
function phase(date:Date){const t=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);return t.slice(0,10)+(t.slice(11,16)>='16:15'?'closed':'open');}
function quoteDate(data:any,now:Date){const t=data.chart?.result?.[0]?.meta?.regularMarketTime;return typeof t==='number'&&Number.isFinite(t)&&t>0&&t*1000<=now.getTime()?nyDate.format(new Date(t*1000)):null;}
// A weekday gap is a reason to verify, not proof that an exchange holiday was a trading day.
function hasUnverifiedGap(lastDate:string,liveDate:string|null){if(!liveDate)return false;let next=Date.parse(lastDate+'T00:00:00Z')+86400000;while([0,6].includes(new Date(next).getUTCDay()))next+=86400000;return new Date(next).toISOString().slice(0,10)<liveDate;}
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function marketResponse(request:Request,{fetcher,now,cache,store}:Dependencies):Promise<Response>{
 if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed'},405);
 const instant=now(),key=new Request(new URL('/__qqq_daily_v'+DATA_VERSION,request.url).href);
 let old:MarketSnapshot|null=null,storageWarning:string|undefined;
 for(const version of Array.from({length:DATA_VERSION-1},(_,i)=>i+2)){
  try{const hit=await cache.match(new Request(new URL('/__qqq_daily_v'+version,request.url).href));if(!hit)continue;const candidate=readMarketSnapshot(await hit.json());if(candidate)old=mergeMarketSnapshots(old,candidate);}catch{}
 }
 if(store){
  try{const durable=await store.read();if(durable)old=mergeMarketSnapshots(old,durable);if(old&&(!durable||old.lastDate>durable.lastDate))old=await store.write(old);}catch(e){storageWarning='영구 저장소 확인 실패: '+(e instanceof Error?e.message:String(e));}
 }
 const storageMode=store?(storageWarning?'d1-error' as const:'d1' as const):'edge-cache' as const;
 if(old&&old.dataVersion===DATA_VERSION&&!old.error&&request.method==='GET'){const age=instant.getTime()-Date.parse(old.updatedAt);if(age>=0&&phase(instant)===phase(new Date(old.updatedAt))&&age<15*60000)return json({...old,storageMode,storageWarning});}
 async function publish(snapshot:Snapshot){
  let snap=snapshot;
  if(store){try{snap=await store.write(snap) as Snapshot;}catch(e){snap.storageWarning='영구 저장 실패: '+(e instanceof Error?e.message:String(e));}}
  try{const live=await cache.match(key);const latest=live?readMarketSnapshot(await live.json()):null;if(latest)snap=mergeMarketSnapshots(latest,snap);}catch{}
  snap.storageMode=store&&snap.storageWarning?'d1-error':storageMode;
  try{await cache.put(key,Response.json(snap,{headers:{'Cache-Control':'public, max-age=86400'}}));}catch{}
  return json(snap);
 }
 let secondaryPromise:Promise<Bar[]>|undefined;
 function secondary(){return secondaryPromise??=(async()=>{
  const res=await fetcher(SECONDARY_DAILY_URL,{cache:'no-store',headers:{'Accept':'text/html','User-Agent':'Mozilla/5.0','Cache-Control':'no-cache'},signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw Error('보조 제공처 HTTP '+res.status);
  return parseSecondaryDaily(await res.text(),instant);
 })();}
 let error='가격 제공처에 연결하지 못했습니다.',degraded:Snapshot|null=null;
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
   const fresh=mergeRecentDaily(history,recent);
   const carried=mergeMarketSnapshots(old,{dataVersion:DATA_VERSION,interval:'1d' as const,bars:fresh,source:'Yahoo Finance · QQQ 정규장 일봉 종가 (배당 미반영)',updatedAt:instant.toISOString(),lastDate:fresh.at(-1)!.date});
   const completion=completeLastDailyBar(carried.bars,[historyResponse,recentResponse],instant);
   let bars=completion.bars;
   let providerMarketDate=[latestCompletedQuoteDate(historyResponse,instant),latestCompletedQuoteDate(recentResponse,instant)].filter((x):x is string=>!!x).sort().at(-1)||null;
   const providerQuoteDate=[quoteDate(historyResponse,instant),quoteDate(recentResponse,instant)].filter((x):x is string=>!!x).sort().at(-1)||null;
   const dailySources={...(carried.dailySources||{})};
   let secondaryConfirmedLastDate:string|null=null;
   if((providerMarketDate&&bars.at(-1)!.date<providerMarketDate)||!providerMarketDate||hasUnverifiedGap(bars.at(-1)!.date,providerQuoteDate)){
    try{
     const extra=await secondary(),recovery=mergeSecondaryDaily(bars,extra);
     bars=recovery.bars;secondaryConfirmedLastDate=extra.at(-1)!.date;
     for(const date of recovery.addedDates)dailySources[date]={name:SECONDARY_DAILY_SOURCE,url:SECONDARY_DAILY_URL,verifiedAt:instant.toISOString()};
     providerMarketDate=[providerMarketDate,extra.at(-1)!.date].filter((x):x is string=>!!x).sort().at(-1)!;
     diagnostic.secondaryDaily={url:SECONDARY_DAILY_URL,lastDate:extra.at(-1)!.date,addedDates:recovery.addedDates};
    }catch(e){diagnostic.secondaryDaily={url:SECONDARY_DAILY_URL,error:e instanceof Error?e.message:String(e)};}
   }
   diagnostic.providerMarketDate=providerMarketDate;diagnostic.providerQuoteDate=providerQuoteDate;
   const lastDate=bars.at(-1)!.date;
   const freshnessError=providerMarketDate&&lastDate<providerMarketDate?`제공처의 최신 거래일은 ${providerMarketDate}이지만 일봉은 ${lastDate}까지만 수신됐습니다.`:
    !providerMarketDate||hasUnverifiedGap(lastDate,providerQuoteDate)?`일봉은 ${lastDate}까지입니다. 최신 확정 거래일을 확인하지 못했습니다. 제공처 지연 또는 휴장 여부 확인이 필요합니다.`:undefined;
   const latestSupplement=dailySources[lastDate];
   const snap:Snapshot={dataVersion:DATA_VERSION,interval:'1d',bars,source:latestSupplement?'Yahoo Finance + '+SECONDARY_DAILY_SOURCE+' · QQQ 정규장 일봉 종가 (배당 미반영)':'Yahoo Finance · QQQ 정규장 일봉 종가 (배당 미반영)',updatedAt:instant.toISOString(),firstDate:bars[0].date,lastDate,historyLastDate:history.at(-1)!.date,recentLastDate:recent.at(-1)!.date,providerMarketDate,providerQuoteDate,freshness:freshnessError?'unverified':'confirmed',completedQuotes:{...(carried.completedQuotes||{}),...(completion.completedQuote?{[completion.completedQuote.date]:completion.completedQuote}:{})},completedQuote:completion.completedQuote?.date===lastDate?completion.completedQuote:carried.completedQuote?.date===lastDate?carried.completedQuote:null,dailySources,retainedDates:carried.retainedDates,latestBarVerifiedAt:completion.completedQuote||secondaryConfirmedLastDate===lastDate?instant.toISOString():carried.latestBarVerifiedAt,storageMode,storageWarning,refreshDiagnostics,error:freshnessError?'일봉 데이터 갱신 확인 실패: '+freshnessError:undefined};
   if(freshnessError){diagnostic.error=freshnessError;degraded=mergeMarketSnapshots(degraded,snap);continue;}
   return publish(snap);
  }catch(e){error=e instanceof Error?e.message:String(e);diagnostic.error=error;}
 }
 if(degraded)return json({...degraded,refreshDiagnostics},503);
 const message='일봉 데이터 갱신 실패: '+error;
 return old?json({...old,error:message,freshness:'unverified',refreshDiagnostics,storageMode,storageWarning}):json({error:message,freshness:'unverified',refreshDiagnostics,storageMode,storageWarning},503);
}
export async function marketStatus(response:Response):Promise<Response>{
 const s=await response.json() as Partial<Snapshot>;
 return json({dataVersion:s.dataVersion,interval:s.interval,firstDate:s.firstDate,lastDate:s.lastDate,updatedAt:s.updatedAt,barCount:s.bars?.length||0,historyLastDate:s.historyLastDate,recentLastDate:s.recentLastDate,providerMarketDate:s.providerMarketDate,providerQuoteDate:s.providerQuoteDate,freshness:s.freshness,completedQuote:s.completedQuote,dailySources:s.dailySources,retainedDates:s.retainedDates,latestBarVerifiedAt:s.latestBarVerifiedAt,storageMode:s.storageMode,storageWarning:s.storageWarning,refreshDiagnostics:s.refreshDiagnostics,error:s.error},response.status);
}
export default {
 async fetch(request:Request,env:{ASSETS:Fetcher;MARKET_DB?:D1Database}):Promise<Response>{
  const pathname=new URL(request.url).pathname;
  if(pathname==='/api/market/status'){if(request.method!=='GET')return json({error:'Method not allowed'},405);return marketStatus(await marketResponse(request,{fetcher:fetch,now:()=>new Date(),cache:(caches as CacheStorage & {default:Cache}).default,store:env.MARKET_DB?d1SnapshotStore(env.MARKET_DB):undefined}));}
  if(pathname==='/api/market')return marketResponse(request,{fetcher:fetch,now:()=>new Date(),cache:(caches as CacheStorage & {default:Cache}).default,store:env.MARKET_DB?d1SnapshotStore(env.MARKET_DB):undefined});
  if(pathname.startsWith('/api/')||pathname==='/mcp')return new Response('Not found',{status:404});
  return env.ASSETS.fetch(request);
 }
};
