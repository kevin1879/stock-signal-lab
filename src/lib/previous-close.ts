import type {Bar} from './engine.ts';
import {validateDailyBars} from './market-data.ts';
const nyDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
type Session={start:number;end:number;date:string};
export const PREVIOUS_CLOSE_SOURCE='Yahoo Finance · 전 거래일 종가(previousClose)';
export function previousCloseUrl(host:string,range:'1d'|'5d'){
 return `https://${host}/v8/finance/chart/QQQ?`+new URLSearchParams({range,interval:'1m',includePrePost:'false',includeTradingPeriods:'true'});
}
function session(value:any):Session{
 if(!value||!Number.isInteger(value.start)||!Number.isInteger(value.end)||value.start>=value.end||value.end-value.start>8*3600||value.end-value.start<3600)throw Error('정규장 세션 경계를 확인하지 못했습니다.');
 const date=nyDate.format(new Date(value.start*1000));
 if(date!==nyDate.format(new Date(value.end*1000))||[0,6].includes(new Date(date+'T12:00:00Z').getUTCDay()))throw Error('정규장 세션 날짜가 올바르지 않습니다.');
 return {start:value.start,end:value.end,date};
}
function sessions(value:any):Session[]{
 const result:Session[]=[];
 function visit(v:any){if(Array.isArray(v))for(const x of v)visit(x);else if(v&&typeof v==='object'){if('start' in v)result.push(session(v));else if('regular' in v)visit(v.regular);}}
 visit(value);
 const dates=new Map<string,Session>();
 for(const s of result){const prior=dates.get(s.date);if(prior&&(prior.start!==s.start||prior.end!==s.end))throw Error('정규장 세션 정보가 서로 다릅니다.');dates.set(s.date,s);}
 const sorted=[...dates.values()].sort((a,b)=>a.start-b.start);
 if(sorted.some((s,i)=>i>0&&sorted[i-1].end>s.start))throw Error('정규장 세션이 겹칩니다.');
 return sorted;
}
function chart(data:any,range:'1d'|'5d',now:Date){
 const r=data?.chart?.result?.[0],m=r?.meta;
 if(m?.symbol!=='QQQ'||m.currency!=='USD'||m.exchangeTimezoneName!=='America/New_York'||m.dataGranularity!=='1m'||m.range!==range)throw Error('QQQ/USD 1분 차트의 종목·주기·범위를 확인하지 못했습니다.');
 const current=session(m.currentTradingPeriod?.regular);
 const quoteTime=m.regularMarketTime;
 if(current.date!==nyDate.format(now)||now.getTime()<current.start*1000||!Number.isFinite(quoteTime)||quoteTime<current.start||quoteTime*1000>now.getTime()||nyDate.format(new Date(quoteTime*1000))!==current.date)throw Error('전일 종가 기준이 되는 현재 거래 세션을 확인하지 못했습니다.');
 if(!Array.isArray(r.timestamp)||!Array.isArray(r.indicators?.quote?.[0]?.close)||r.timestamp.length!==r.indicators.quote[0].close.length)throw Error('1분 차트 데이터 형식이 올바르지 않습니다.');
 const rows=r.timestamp.map((time:number,i:number)=>({time,close:r.indicators.quote[0].close[i],volume:r.indicators.quote[0].volume?.[i]}));
 if(rows.some((b:{time:number},i:number)=>!Number.isInteger(b.time)||b.time*1000>now.getTime()||(i>0&&b.time<=rows[i-1].time)))throw Error('1분 차트의 시각이 잘못되거나 정렬되지 않았습니다.');
 return {meta:m,current,rows};
}
export function recoverPreviousClose(bars:Bar[],oneDay:unknown,fiveDays:unknown,now=new Date()){
 validateDailyBars(bars);
 const one=chart(oneDay,'1d',now),five=chart(fiveDays,'5d',now);
 if(one.current.start!==five.current.start||one.current.end!==five.current.end)throw Error('두 차트의 현재 세션이 일치하지 않습니다.');
 // The 1d baseline belongs to the current regular session, never to the first day of a 5d chart.
 if(!one.rows.length||one.rows.some((b:{time:number})=>b.time<one.current.start||b.time>=one.current.end))throw Error('1일 차트가 현재 정규장 구간을 가리키지 않습니다.');
 const price=one.meta.previousClose,baseline=one.meta.chartPreviousClose;
 if(typeof price!=='number'||!Number.isFinite(price)||price<=0||typeof baseline!=='number'||!Number.isFinite(baseline)||Math.abs(price-baseline)>0.000001*Math.max(1,price))throw Error('1일 차트의 전일 종가 기준값이 없거나 서로 다릅니다.');
 const schedule=sessions(five.meta.tradingPeriods);
 const completed=schedule.filter(s=>s.end<five.current.start&&now.getTime()>=(s.end+15*60)*1000);
 const previous=completed.at(-1);
 if(!previous)throw Error('실제 이전 정규장 세션 날짜가 없습니다.');
 // A calendar weekday alone does not establish a trading date; require an actual closing-minute bar.
 const lastMinute=five.rows.find((b:{time:number})=>b.time===previous.end-60);
 if(!lastMinute||!Number.isFinite(lastMinute.close)||lastMinute.close<=0||!Number.isFinite(lastMinute.volume)||lastMinute.volume<=0)throw Error('이전 거래일의 정규장 마지막 1분 데이터가 없습니다.');
 // Confirm the dated final minute agrees, but use previousClose (not an intraday approximation) as the price.
 if(Math.abs(price-lastMinute.close)>0.005)throw Error('전일 종가와 해당 거래일 마지막 1분 종가가 일치하지 않습니다.');
 const lastDate=bars.at(-1)!.date;
 const missing=completed.filter(s=>s.date>lastDate);
 if(previous.date>lastDate&&(missing.length!==1||missing[0].date!==previous.date))throw Error('누락된 여러 거래일을 전일 종가 하나로 보완할 수 없습니다.');
 // Require the already-known final daily date in the same schedule to rule out a truncated calendar.
 if(previous.date>lastDate&&!completed.some(s=>s.date===lastDate))throw Error('보관된 일봉과 거래 세션의 연속성을 확인하지 못했습니다.');
 const recovered=previous.date>lastDate?[...bars,{date:previous.date,close:price}]:bars;
 validateDailyBars(recovered);
 return {bars:recovered,addedDates:previous.date>lastDate?[previous.date]:[],previousSessionDate:previous.date,currentSessionDate:one.current.date,close:price,sessionEnd:new Date(previous.end*1000).toISOString()};
}
