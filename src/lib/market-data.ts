import type {Bar} from './engine';
export const DATA_VERSION=2;
const nyDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const nyTime=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function dailyChartUrl(host:string,now=new Date()){
 const query=new URLSearchParams({period1:'0',period2:String(Math.floor(now.getTime()/1000)),interval:'1d',events:'history'});
 return `https://${host}/v8/finance/chart/QQQ?${query}`;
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
