import Link from 'next/link';
type Params={dataset?:string;page?:string;channel?:string};
type RecordRow=Record<string,unknown>;
const SIZE=50;
const money=(v:unknown)=>'₱'+Number(v??0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const num=(v:number)=>v.toLocaleString('en-PH');
export default async function OrderHistoryPreview({db,params}:{db:any;params:Params}){
 const requested=Math.min(10000,Math.max(1,Math.floor(Number(params.page)||1)));
 const historyPage=(n:number)=>db.rpc('steps_retail_history',{p_kind:'orders',p_page:n,p_branch:'all',p_from:null,p_to:null,p_year:null});
 const [count,first]=await Promise.all([db.from('orders').select('id',{count:'exact',head:true}).eq('org_id','ORG-002'),historyPage(1)]);
 const unavailable=()=> <><div className="page-head"><h1>Combined order records</h1><Link className="btn" href="/app/orders?dataset=fulfillment">Manage online fulfillment</Link></div><p className="error">Combined records are unavailable. Both data sources must load successfully.</p></>;
 if(count.error||count.count===null||first.error||!first.data)return unavailable();
 const a=Number(count.count),h=Number(first.data.total),total=a+h,pages=Math.max(1,Math.ceil(total/SIZE)),page=Math.min(requested,pages),start=(page-1)*SIZE,end=Math.min(start+SIZE,total);
 const actualStart=Math.min(start,a),actualEnd=Math.min(end,a);
 const historicalStart=Math.max(0,start-a),historicalEnd=Math.max(0,end-a);
 const historyNumbers=historicalEnd>historicalStart?Array.from({length:Math.floor((historicalEnd-1)/SIZE)-Math.floor(historicalStart/SIZE)+1},(_,i)=>Math.floor(historicalStart/SIZE)+1+i):[];
 const [actual,history]=await Promise.all([actualEnd>actualStart?db.from('orders').select('id,order_number,source,branch_id,status,total,created_at').eq('org_id','ORG-002').order('created_at',{ascending:false}).order('id').range(actualStart,actualEnd-1):Promise.resolve({data:[],error:null}),Promise.all(historyNumbers.map(n=>n===1?Promise.resolve(first):historyPage(n)))]);
 if(actual.error||history.some(x=>x.error||!x.data))return unavailable();
 const offset=historicalStart%SIZE;
 const historicalRows=history.flatMap(x=>x.data.rows||[]).slice(offset,offset+historicalEnd-historicalStart);
 const rows=[...(actual.data||[]).map((r:RecordRow)=>({r,synthetic:false})),...historicalRows.map((r:RecordRow)=>({r,synthetic:true}))];
 const href=(n:number)=>'/app/orders?page='+n;
 return <><div className="page-head"><div><h1>Combined order records</h1><p className="muted">Online and POS · ORG-002 · includes simulated school demonstration records.</p></div><Link className="btn" href="/app/orders?dataset=fulfillment">Manage online fulfillment</Link></div><section className="panel"><div className="page-head"><div><h2>{num(total)} orders</h2><p className="muted">One list · operational orders first, then simulated history. Simulated records are read-only and not actual financial transactions.</p></div><span className="badge">Combined</span></div><p>Showing {num(rows.length?start+1:0)}–{num(start+rows.length)} of {num(total)} · Page {num(page)} of {num(pages)}</p><div className="table-wrap"><table><thead><tr><th>Order</th><th>Origin</th><th>Channel</th><th>Branch</th><th>Status</th><th>Total</th><th>Date</th></tr></thead><tbody>{rows.map(({r,synthetic},i)=><tr key={(synthetic?'demo-':'actual-')+String(r.id??r.order_number??i)}><td><strong>{String(r.order_number??'—')}</strong></td><td><span className="badge">{synthetic?'Simulated':'Actual'}</span></td><td>{String(r.source??'—')}</td><td>{String(r.branch_id??'—')}</td><td>{String(r.status??'—')}</td><td>{money(r.total)}</td><td>{r.created_at?new Date(String(r.created_at)).toLocaleString('en-PH',{timeZone:'Asia/Manila'}):'—'}</td></tr>)}</tbody></table>{!rows.length&&<div className="empty">No orders found.</div>}</div><div style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap',marginTop:16}}>{page>1&&<Link className="btn" href={href(page-1)}>Previous</Link>}{page<pages&&<Link className="btn" href={href(page+1)}>Next</Link>}<form action="/app/orders" method="get" style={{display:'flex',gap:8,alignItems:'center'}}><label>Go to page <input type="number" name="page" min={1} max={pages} defaultValue={page} required style={{width:100}}/></label><button className="btn" type="submit">Go</button></form></div></section></>;
}
