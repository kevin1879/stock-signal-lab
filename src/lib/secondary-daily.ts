import type {Bar} from './engine.ts';
import {validateDailyBars} from './market-data.ts';
export const SECONDARY_DAILY_URL='https://stockanalysis.com/etf/qqq/history/';
export const SECONDARY_DAILY_SOURCE='Stock Analysis · S&P Global Market Intelligence';
const nyDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const nyTime=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function plain(html:string){return html.replace(/<!--[\s\S]*?-->/g,'').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();}
// Read the labelled daily table; never the live quote, adjusted-close column or embedded scripts.
export function parseSecondaryDaily(html:string,now=new Date()):Bar[]{
 if(!/\bQQQ Stock Price History\b/.test(plain(html))||!/\bUSD\b/.test(plain(html)))throw Error('보조 제공처의 QQQ/USD 일봉 페이지를 확인하지 못했습니다.');
 const today=nyDate.format(now),closed=nyTime.format(now)>='16:15';
 for(const table of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)){
  const rows=[...table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(row=>[...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(cell=>plain(cell[1])));
  const hi=rows.findIndex(row=>row.includes('Date')&&row.includes('Close')&&row.includes('Open')&&row.includes('High')&&row.includes('Low'));
  if(hi<0)continue;
  const headers=rows[hi],di=headers.indexOf('Date'),ci=headers.indexOf('Close'),bars:Bar[]=[];
  for(const row of rows.slice(hi+1)){
   if(!row.length)continue;
   const match=/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})$/.exec(row[di]||'');
   if(!match||row.length!==headers.length)throw Error('보조 제공처 일봉 표의 형식이 변경됐습니다.');
   const date=`${match[3]}-${String(months.indexOf(match[1])+1).padStart(2,'0')}-${match[2].padStart(2,'0')}`;
   const stamp=Date.parse(date+'T00:00:00Z');
   if(!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==date)throw Error('보조 제공처의 날짜가 올바르지 않습니다.');
   if(date>today||(date===today&&!closed))continue;
   const value=(row[ci]||'').replace(/^\$/,'').replaceAll(',','');
   if(!/^\d+(?:\.\d+)?$/.test(value))throw Error('보조 제공처의 종가 값이 올바르지 않습니다.');
   bars.push({date,close:Number(value)});
  }
  bars.sort((a,b)=>a.date.localeCompare(b.date));validateDailyBars(bars);return bars;
 }
 throw Error('보조 제공처의 일별 종가 표를 찾지 못했습니다.');
}
export function mergeSecondaryDaily(primary:Bar[],secondary:Bar[]):{bars:Bar[];addedDates:string[]}{
 validateDailyBars(primary);validateDailyBars(secondary);
 const map=new Map(primary.map(b=>[b.date,b]));
 const overlap=secondary.filter(b=>map.has(b.date)).slice(-5);
 if(overlap.length<3)throw Error('제공처 간 종가를 비교할 겹치는 거래일이 부족합니다.');
 if(overlap.some(b=>Math.abs(map.get(b.date)!.close-b.close)>0.021))throw Error('제공처 간 종가 기준이 일치하지 않아 보완하지 않았습니다.');
 const addedDates:string[]=[];
 // Extend the verified history; existing primary closes remain authoritative.
 for(const b of secondary)if(b.date>primary.at(-1)!.date){map.set(b.date,b);addedDates.push(b.date);}
 const bars=[...map.values()].sort((a,b)=>a.date.localeCompare(b.date));validateDailyBars(bars);
 return {bars,addedDates};
}
