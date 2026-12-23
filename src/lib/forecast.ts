import {actions,signal,validate,type Bar,type Point,type Settings,type simulate} from './engine.ts';
export type Portfolio=Pick<ReturnType<typeof simulate>,'cash'|'shares'|'latest'|'points'>;
export type Scenario={code:string|null;action:string;executed:boolean;reason:string;quantity:number;cashAfter:number;sharesAfter:number;point:Point};
export type ForecastRange={from:number;to:number;fromPct:number;toPct:number;scenario:Scenario};
export function nextDayForecast(bars:Bar[],p:Settings,portfolio:Portfolio,rangePct=5){
 validate(p);
 if(!Number.isFinite(rangePct)||rangePct<=0||rangePct>10)throw Error('탐색 범위는 0 초과 10% 이하여야 합니다.');
 if(bars.length<Math.max(p.n,p.short))throw Error('다음 거래일 지표 계산 데이터가 부족합니다.');
 const last=bars.at(-1)!,previous=portfolio.points.at(-1)!;
 if(!previous||previous.date!==last.date)throw Error('최신 데이터와 가상 포트폴리오 기준일이 일치하지 않습니다.');
 const tail=(n:number)=>n===1?[]:bars.slice(-(n-1)).map(b=>b.close);
 const longTail=tail(p.n),shortTail=tail(p.short);
 const longSum=longTail.reduce((s,v)=>s+v,0),shortSum=shortTail.reduce((s,v)=>s+v,0);
 const priorMean=longSum/longTail.length;
 const priorVariance=longTail.reduce((s,v)=>s+(v-priorMean)**2,0)/longTail.length;
 const fee=p.fee/100;
 function at(price:number):Scenario{
  const ma=(longSum+price)/p.n,shortMA=(shortSum+price)/p.short;
  const sd=Math.sqrt((p.n-1)/p.n*priorVariance+(p.n-1)/(p.n*p.n)*(price-priorMean)**2);
  const point:Point={date:'next-trading-session',close:price,ma,shortMA,upper:ma+p.k*sd,lower:ma-p.k*sd};
  const code=signal([previous,point],1);
  const base={code,action:code?actions[code]:'관망',executed:false,reason:'매매 조건 없음',quantity:0,cashAfter:portfolio.cash,sharesAfter:portfolio.shares,point};
  if(!code)return base;
  const remaining=code==='c'?portfolio.latest.remainingC:portfolio.latest.remainingD;
  if((code==='c'||code==='d')&&remaining>1)return {...base,reason:`쿨타임 · 다음 거래일에도 ${remaining-1}거래일 남음`};
  const buy=code==='a'||code==='d',fraction=code==='c'||code==='d'?1/3:1;
  const quantity=buy?portfolio.cash*fraction/(price*(1+fee)):portfolio.shares*fraction;
  if(quantity<1e-10)return {...base,reason:buy?'가상 현금 부족':'가상 보유 주식 부족'};
  const amount=price*quantity;
  return {...base,executed:true,reason:actions[code],quantity,cashAfter:portfolio.cash+(buy?-amount*(1+fee):amount*(1-fee)),sharesAfter:portfolio.shares+(buy?quantity:-quantity)};
 }
 // All signal changes occur at these analytical roots. Partition at adjacent cent ticks
 // so strict inequalities, narrow intervals and rule precedence survive without sampling.
 const roots:number[]=[];
 if(p.n!==p.short)roots.push((p.short*longSum-p.n*shortSum)/(p.n-p.short));
 if(p.n-1>p.k*p.k){const delta=p.k*Math.sqrt(p.n*priorVariance/(p.n-1-p.k*p.k));roots.push(priorMean-delta,priorMean+delta);}
 const low=Math.ceil(last.close*(1-rangePct/100)*100-1e-8),high=Math.floor(last.close*(1+rangePct/100)*100+1e-8);
 const cuts=new Set([low,high+1]);
 for(const root of roots){if(!Number.isFinite(root))continue;const tick=Math.floor(root*100);for(let i=-2;i<=3;i++){const v=tick+i;if(v>low&&v<=high)cuts.add(v);}}
 const sorted=[...cuts].sort((a,b)=>a-b),ranges:ForecastRange[]=[];
 const signature=(s:Scenario)=>`${s.code}:${s.executed}:${s.reason}`;
 for(let i=0;i<sorted.length-1;i++){
  const from=sorted[i]/100,to=(sorted[i+1]-1)/100,scenario=at(from),prev=ranges.at(-1);
  if(prev&&signature(prev.scenario)===signature(scenario)){prev.to=to;prev.toPct=(to/last.close-1)*100;}
  else ranges.push({from,to,fromPct:(from/last.close-1)*100,toPct:(to/last.close-1)*100,scenario});
 }
 return {baseDate:last.date,baseClose:last.close,rangePct,ranges,actionable:ranges.filter(r=>r.scenario.executed),flat:at(Math.round(last.close*100)/100),at};
}
