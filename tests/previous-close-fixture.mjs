// Synthetic prices and minimal session data; never used by the application.
export function previousCloseFixture(dates=['2026-12-17','2026-12-18','2026-12-21','2026-12-22','2026-12-23'],earlyEnd){
 const periods=dates.map(date=>({start:Date.parse(date+'T14:30:00Z')/1000,end:Date.parse(date+'T'+(earlyEnd?.[date]||'21:00:00')+'Z')/1000,timezone:'EST',gmtoffset:-18000}));
 const current=periods.at(-1),time=current.start+113*60;
 const rows=periods.slice(0,-1).map((s,i)=>({time:s.end-60,close:i===periods.length-2?180.4:120+i,volume:1000}));rows.push({time:current.start,close:181,volume:100},{time:time-60,close:182,volume:200});
 function chart(range,selected){return {chart:{result:[{meta:{symbol:'QQQ',currency:'USD',exchangeTimezoneName:'America/New_York',dataGranularity:'1m',range,regularMarketTime:time-3,currentTradingPeriod:{regular:{...current}},tradingPeriods:periods.map(s=>[{...s}]),...(range==='1d'?{previousClose:180.5,chartPreviousClose:180.5}:{chartPreviousClose:110})},timestamp:selected.map(b=>b.time),indicators:{quote:[{close:selected.map(b=>b.close),volume:selected.map(b=>b.volume)}]}}]}};}
 return {one:chart('1d',rows.slice(-2)),five:chart('5d',rows),now:new Date(time*1000+1000)};
}
