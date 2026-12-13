'use client';
import {useState} from 'react';
type Month={month:string;order_count:number;completed_count:number;cancelled_count:number;completed_revenue:number;pos_revenue:number;online_revenue:number;cash_revenue:number;ewallet_revenue:number;units_sold:number};
const number=(v:number)=>v.toLocaleString('en-PH');
const peso=(v:number)=>'₱'+v.toLocaleString('en-PH',{maximumFractionDigits:0});
export default function DemoManagerInsights({rows}:{rows:Month[]}){
 const [start,setStart]=useState(rows[0]?.month.slice(0,7)||'');
 const [end,setEnd]=useState(rows[rows.length-1]?.month.slice(0,7)||'');
 const filtered=rows.filter(r=>r.month.slice(0,7)>=start&&r.month.slice(0,7)<=end);
 const sum=(k:Exclude<keyof Month,'month'>)=>filtered.reduce((n,r)=>n+r[k],0);
 const revenue=sum('completed_revenue'),completed=sum('completed_count');
 return <section className="panel" style={{marginBottom:24}}><div className="analytics-filter"><div><h2>Manager insights · Big Data</h2><p className="small muted">Simulated historical performance · filter by month. Actual inventory is excluded.</p></div><div className="analytics-dates"><label>From<input type="month" min={rows[0]?.month.slice(0,7)} max={end} value={start} onChange={e=>{if(e.target.value)setStart(e.target.value);}}/></label><label>To<input type="month" min={start} max={rows[rows.length-1]?.month.slice(0,7)} value={end} onChange={e=>{if(e.target.value)setEnd(e.target.value);}}/></label></div></div>
 <section className="grid analytics-kpis">{[['Simulated sales in range',peso(revenue)],['Completed orders in range',number(completed)],['Average completed order',peso(completed?revenue/completed:0)],['Items sold',number(sum('units_sold'))],['Total historical orders',number(sum('order_count'))],['Cancelled orders',number(sum('cancelled_count'))]].map(([label,value])=><article className="stat-card" key={label}><div className="label">{label}</div><div className="value">{value}</div></article>)}</section>
 <div className="analytics-two" style={{marginTop:20}}>{[['Sales channels',[['POS',sum('pos_revenue')],['Online',sum('online_revenue')]]],['Payment methods',[['Cash',sum('cash_revenue')],['E-wallet',sum('ewallet_revenue')]]]].map(([heading,values])=><section className="panel" key={String(heading)}><h3>{String(heading)}</h3>{(values as [string,number][]).map(([name,amount])=><div key={name} style={{margin:'14px 0'}}><div style={{display:'flex',justifyContent:'space-between'}}><span>{name}</span><strong>{peso(amount)}</strong></div><div style={{height:9,background:'var(--line)',borderRadius:5,overflow:'hidden'}}><div style={{height:'100%',width:(revenue?amount/revenue*100:0)+'%',background:'#0d9488'}}/></div></div>)}</section>)}</div>
 </section>;
}
