import type {Bar} from './engine';
export const DATA_VERSION=4;
const nyDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const nyTime=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function dailyChartUrl(host:string,now=new Date()){
 const query=new URLSearchParams({period1:'0',period2:String(Math.floor(now.getTime()/1000)),interval:'1d',events:'history'});
 return `https://${host}/v8/finance/chart/QQQ?${query}`;
}
export function recentDailyChartUrl(host:string,now=new Date()){
 const end=Math.floor(now.getTime()/1000);
 const query=new URLSearchParams({period1:String(Math.max(0,end-45*86400)),period2:String(end),interval:'1d',events:'history'});
 return `https://${host}/v8/finance/chart/QQQ?${query}`;
}
export function latestCompletedQuoteDate(data:any,now=new Date()):string|null{
 const ts=data.chart?.result?.[0]?.meta?.regularMarketTime;
 if(typeof ts!=='number'||!Number.isFinite(ts)||ts<=0||ts*1000>now.getTime())return null;
 const quoteDate=nyDate.format(new Date(ts*1000)),today=nyDate.format(now);
 return quoteDate<today||(quoteDate===today&&nyTime.format(now)>='16:15')?quoteDate:null;
}
export type ConfirmedClose={date:string;close:number;quoteAt:string;sessionEnd:string};
export function confirmedRegularClose(data:any,now=new Date()):ConfirmedClose|null{
 const meta=data.chart?.result?.[0]?.meta;
 if(meta?.symbol!=='QQQ'||meta.currency!=='USD'||meta.exchangeTimezoneName!=='America/New_York')return null;
 const date=latestCompletedQuoteDate(data,now),ts=meta.regularMarketTime,price=meta.regularMarketPrice;
 if(!date||typeof price!=='number'||!Number.isFinite(price)||price<=0)return null;
 const day=new Date(date+'T00:00:00Z').getUTCDay();if(day===0||day===6)return null;
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ts*1000));
 const part=(name:string)=>Number(parts.find(p=>p.type===name)?.value);
 const seconds=part('hour')*3600+part('minute')*60+part('second');
 const suppliedEnd=meta.currentTradingPeriod?.regular?.end;
 const suppliedStart=meta.currentTradingPeriod?.regular?.start;
 const hasPeriod=typeof suppliedEnd==='number'&&Number.isFinite(suppliedEnd)&&typeof suppliedStart==='number'&&Number.isFinite(suppliedStart)&&suppliedStart<suppliedEnd&&nyDate.format(new Date(suppliedEnd*1000))===date&&nyDate.format(new Date(suppliedStart*1000))===date;
 const end=hasPeriod?suppliedEnd:ts-(seconds-16*3600);
 // Only accept a timestamp at/after the regular close and allow 15 minutes for final prints.
 // An early close is accepted only when the response supplies that date's session boundaries.
 if(ts<end||ts>end+15*60||now.getTime()< (end+15*60)*1000)return null;
 return {date,close:price,quoteAt:new Date(ts*1000).toISOString(),sessionEnd:new Date(end*1000).toISOString()};
}
export function completeLastDailyBar(bars:Bar[],responses:any[],now=new Date()):{bars:Bar[];completedQuote:ConfirmedClose|null}{
 const expected=responses.map(r=>latestCompletedQuoteDate(r,now)).filter((d):d is string=>!!d).sort().at(-1);
 const last=bars.at(-1)!;
 if(!expected||last.date>=expected)return {bars,completedQuote:null};
 const quotes=responses.map(r=>confirmedRegularClose(r,now));
 if(quotes.length<2||quotes.some(q=>!q||q.date!==expected))return {bars,completedQuote:null};
 const first=quotes[0]!;
 if(quotes.some(q=>Math.abs(q!.close-first.close)>1e-8*Math.max(1,first.close)))return {bars,completedQuote:null};
 let weekdays=0;
 for(let d=Date.parse(last.date+'T00:00:00Z')+86400000;d<=Date.parse(expected+'T00:00:00Z');d+=86400000){const day=new Date(d).getUTCDay();if(day>0&&day<6)weekdays++;if(weekdays>1)return {bars,completedQuote:null};}
 if(weekdays!==1)return {bars,completedQuote:null};
 const completed=[...bars,{date:first.date,close:first.close}];validateDailyBars(completed);
 return {bars:completed,completedQuote:first};
}
export function closeDiagnostics(data:any,now=new Date()){
 const m=data.chart?.result?.[0]?.meta;
 return {symbol:m?.symbol,currency:m?.currency,exchangeTimezoneName:m?.exchangeTimezoneName,regularMarketTime:m?.regularMarketTime,regularMarketPrice:m?.regularMarketPrice,regularSession:m?.currentTradingPeriod?.regular,completedQuote:confirmedRegularClose(data,now)};
}
export function mergeRecentDaily(history:Bar[],recent:Bar[]){
 validateDailyBars(history);validateDailyBars(recent);
 const map=new Map(history.map(b=>[b.date,b]));
 if(!recent.some(b=>map.has(b.date)))throw Error('전체 이력과 최근 일봉 구간이 겹치지 않아 데이터 연속성을 확인할 수 없습니다.');
 for(const bar of recent)map.set(bar.date,bar);
 const merged=[...map.values()].sort((a,b)=>a.date.localeCompare(b.date));
 validateDailyBars(merged);return merged;
}
export function validateDailyBars(bars:Bar[]){
 if(bars.length<2)throw Error('일봉 데이터가 부족합니다.');
 const gaps:number[]=[];
 for(let i=0;i<bars.length;i++){
  const b=bars[i],ts=Date.parse(b.date+'T00:00:00Z'),day=new Date(ts).getUTCDay();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(b.date)||!Number.isFinite(ts)||new Date(ts).toISOString().slice(0,10)!==b.date||!Number.isFinite(b.close)||b.close<=0)throw Error('잘못된 종가 데이터입니다.');
  if(day===0||day===6)throw Error('일봉에 주말 날짜가 포함되어 있습니다. 주기 오류를 확인하세요.');
  if(i){const gap=(ts-Date.parse(bars[i-1].date+'T00:00:00Z'))/86400000;if(gap<=0)throw Error('종가 날짜가 중복되거나 정렬되지 않았습니다.');gaps.push(gap);}
 }
 // The old range=max response silently used monthly bars. Inspect actual cadence as well as metadata.
 gaps.sort((a,b)=>a-b);if(gaps[Math.floor(gaps.length/2)]>3)throw Error('일봉이 아닌 주봉·월봉 데이터는 사용할 수 없습니다.');
}
export function parseDailyChart(data:any,now=new Date()):Bar[]{
 const r=data.chart?.result?.[0];
 if(r?.meta?.dataGranularity!=='1d')throw Error(`가격 제공처가 일봉 대신 ${r?.meta?.dataGranularity||'알 수 없는 주기'}을 반환했습니다.`);
 if(!Array.isArray(r.timestamp)||!Array.isArray(r.indicators?.quote?.[0]?.close))throw Error('가격 데이터 형식 오류');
 const today=nyDate.format(now),closed=nyTime.format(now)>='16:15';
 const bars:Bar[]=r.timestamp.map((ts:number,i:number)=>({date:nyDate.format(new Date(ts*1000)),close:r.indicators.quote[0].close[i]})).filter((b:Bar)=>Number.isFinite(b.close)&&b.close>0&&(b.date<today||(b.date===today&&closed)));
 validateDailyBars(bars);return bars;
}
export function auditDailyBars(bars:Bar[],updatedAt:string){
 const window=bars.slice(-163);
 return {dataVersion:DATA_VERSION,interval:'1d',firstDate:bars[0].date,lastDate:bars.at(-1)!.date,barCount:bars.length,updatedAt,latestClose:bars.at(-1)!.close,sma163:window.length===163?window.reduce((s,b)=>s+b.close,0)/163:null,sma163StartDate:window[0].date,recentBars:bars.slice(-3)};
}
