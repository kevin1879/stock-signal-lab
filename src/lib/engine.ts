export type Bar = {date:string; close:number};
export type Settings = {short:number; n:number; k:number; m:number; start:string; end:string; capital:number; fee:number; initial:'cash'|'invested'};
export type Point = Bar & {shortMA:number|null; ma:number|null; upper:number|null; lower:number|null};
export type Trade = {date:string; index:number; code:string; action:string; price:number; quantity:number; amount:number; fee:number; equity:number};
export function validate(p:Settings){
 if(!Number.isInteger(p.short)||p.short<1||p.short>1000||!Number.isInteger(p.n)||p.n<2||p.n>2000)throw Error('이동평균 기간을 확인하세요. 단기 1–1000, N 2–2000 정수');
 if(!Number.isFinite(p.k)||p.k<=0||p.k>20||!Number.isInteger(p.m)||p.m<0||p.m>2000)throw Error('k는 0 초과 20 이하, M은 0–2000 정수여야 합니다.');
 if(!Number.isFinite(p.capital)||p.capital<=0||!Number.isFinite(p.fee)||p.fee<0||p.fee>=10)throw Error('초기 자금 또는 수수료를 확인하세요.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(p.start)||!/^\d{4}-\d{2}-\d{2}$/.test(p.end)||p.start>p.end)throw Error('시작일과 종료일을 확인하세요.');
}
export function indicators(bars:Bar[],p:Settings):Point[]{
 return bars.map((b,i)=>{
  const mean=(n:number)=>i+1<n?null:bars.slice(i-n+1,i+1).reduce((s,x)=>s+x.close,0)/n;
  const ma=mean(p.n), shortMA=mean(p.short);
  const sd=ma===null?null:Math.sqrt(bars.slice(i-p.n+1,i+1).reduce((s,x)=>s+(x.close-ma)**2,0)/p.n);
  return {...b,shortMA,ma,upper:ma===null?null:ma+p.k*sd!,lower:ma===null?null:ma-p.k*sd!};
 });
}
export function signal(points:Point[],i:number){
 const t=points[i],y=points[i-1];
 if(!t||!y||t.ma===null||t.shortMA===null||y.ma===null||y.shortMA===null)return null;
 if(y.shortMA<=y.ma&&t.shortMA>t.ma)return 'a';
 if(y.shortMA>=y.ma&&t.shortMA<t.ma)return 'b';
 if(t.upper!==null&&t.close>t.upper)return 'c';
 if(t.lower!==null&&t.close<t.lower)return 'd';
 return null;
}
export const actions:Record<string,string>={a:'전량 매수',b:'전량 매도',c:'보유 주식 ⅓ 매도',d:'보유 현금 ⅓ 매수',initial:'초기 전량 매수'};
export function simulate(bars:Bar[],p:Settings){
 validate(p); const points=indicators(bars,p);
 const first=points.findIndex(b=>b.date>=p.start&&b.date<=p.end);
 if(first<0)throw Error('선택한 기간에 데이터가 없습니다.');
 if(first<Math.max(p.n,p.short))throw Error('시작일 이전 지표 계산 데이터가 부족합니다. 시작일을 더 늦게 설정하세요.');
 let cash=p.capital,shares=0,lastC=-Infinity,lastD=-Infinity,peak=p.capital,mdd=0;
 const trades:Trade[]=[],curve:{date:string;value:number;benchmark:number;drawdown:number}[]=[];
 let latest:{code:string|null;reason:string;remainingC:number;remainingD:number}={code:null,reason:'관망',remainingC:0,remainingD:0};
 const f=p.fee/100;
 function trade(i:number,code:string,buy:boolean,fraction:number){
  const price=points[i].close; let quantity,amount,fee;
  if(buy){const budget=cash*fraction;quantity=budget/(price*(1+f));amount=quantity*price;fee=amount*f;cash-=amount+fee;shares+=quantity;}
  else {quantity=shares*fraction;amount=quantity*price;fee=amount*f;shares-=quantity;cash+=amount-fee;}
  if(quantity<1e-10)return false;
  trades.push({date:points[i].date,index:i,code,action:actions[code],price,quantity,amount,fee,equity:cash+shares*price});return true;
 }
 const benchmarkShares=p.capital/(points[first].close*(1+f));
 for(let i=first;i<points.length&&points[i].date<=p.end;i++){
  if(i===first&&p.initial==='invested')trade(i,'initial',true,1);
  const code=signal(points,i);let reason='조건에 해당하지 않아 관망합니다.';
  if(code){
   const elapsed=code==='c'?i-lastC:i-lastD;
   if((code==='c'||code==='d')&&elapsed<p.m)reason=`${actions[code]} 조건 · 쿨타임 ${p.m-elapsed}거래일 남음`;
   else {const done=trade(i,code,code==='a'||code==='d',code==='c'||code==='d'?1/3:1);reason=done?actions[code]:`${actions[code]} 조건 · ${code==='a'||code==='d'?'현금':'주식'} 부족으로 거래 없음`;if(done&&code==='c')lastC=i;if(done&&code==='d')lastD=i;}
  }
  latest={code,reason,remainingC:Math.max(0,p.m-(i-lastC)),remainingD:Math.max(0,p.m-(i-lastD))};
  const value=cash+shares*points[i].close;peak=Math.max(peak,value);const dd=value/peak-1;mdd=Math.min(mdd,dd);
  curve.push({date:points[i].date,value,benchmark:benchmarkShares*points[i].close,drawdown:dd*100});
 }
 if(curve.length<2)throw Error('성과 계산에는 최소 2거래일이 필요합니다.');
 const days=(Date.parse(curve.at(-1)!.date)-Date.parse(curve[0].date))/86400000;
 let bp=p.capital,bm=0;for(const c of curve){bp=Math.max(bp,c.benchmark);bm=Math.min(bm,c.benchmark/bp-1);}
 const end=curve.at(-1)!;
 return {points,curve,trades,cash,shares,latest,mdd:mdd*100,cagr:((end.value/p.capital)**(365.25/days)-1)*100,total:(end.value/p.capital-1)*100,benchmarkCagr:((end.benchmark/p.capital)**(365.25/days)-1)*100,benchmarkMdd:bm*100,final:end.value};
}
