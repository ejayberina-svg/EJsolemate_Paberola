'use client';

import {Fragment,useMemo,useState,type ReactNode} from 'react';

type Item={product_name:string;color_name:string|null;size_label:string;quantity:number;unit_price:number;line_total:number};
export type OnlineOrder={
 id:string;is_demo?:boolean;order_number:string;branch_id:string|null;branch_name?:string;customer_name:string|null;customer_phone:string|null;
 delivery_address:{recipient_name?:string;phone?:string;address_line?:string;barangay?:string;city?:string;province?:string;postal_code?:string;pickup_branch_name?:string}|null;
 source:string;channel?:string;status:string;fulfillment_status:string|null;payment_status:string;payment_method:string|null;
 payment_reference:string|null;ewallet_provider:string|null;delivery_method:string|null;total:number;created_at:string;
 courier:string|null;tracking_number:string|null;order_items:Item[];
};
type History={
 total:number;page:number;page_size:number;origin:string;
 placed:number;confirmed:number;packed:number;delivered:number;cancelled:number;
 filters:ReactNode;pagination:ReactNode;
};
type Props={orders:OnlineOrder[];staff:boolean;manager:boolean;completedSales:number;history?:History};

const pretty=(s:string)=>String(s||'').replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());
const money=(n:number)=>'₱'+Number(n||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});

function stageOf(value:string|null){
 const s=String(value||'Placed').toLowerCase();
 if(s==='pending'||s==='placed')return 'Placed';
 if(s==='confirmed')return 'Confirmed';
 if(['packed','preparing','ready_for_shipment','shipped','out_for_delivery'].includes(s))return 'Packed';
 if(['delivered','completed'].includes(s))return 'Delivered';
 if(s==='cancelled')return 'Cancelled';
 return pretty(value||'Placed');
}
function nextStage(value:string|null){
 const s=stageOf(value);
 if(s==='Placed')return 'Confirmed';
 if(s==='Confirmed')return 'Packed';
 if(s==='Packed')return 'Delivered';
 return null;
}

export default function OnlineOrdersDashboard({orders,staff,manager,completedSales,history}:Props){
 const [search,setSearch]=useState(''),[date,setDate]=useState(''),[provider,setProvider]=useState('all'),[status,setStatus]=useState('all'),[expanded,setExpanded]=useState<string|null>(null);
 const [working,setWorking]=useState<string|null>(null),[error,setError]=useState('');

 const stats=useMemo(()=>{const f=(stage:'Placed'|'Confirmed'|'Packed'|'Delivered'|'Cancelled')=>history
  ? history[stage.toLowerCase() as 'placed'|'confirmed'|'packed'|'delivered'|'cancelled']
  : orders.filter(o=>stageOf(o.fulfillment_status)===stage).length;return [
  {label:'Placed',value:f('Placed'),hint:'Stock reserved'},
  {label:'Confirmed',value:f('Confirmed'),hint:'Accepted by branch'},
  {label:'Packed',value:f('Packed'),hint:'Ready for delivery / pickup'},
  {label:'Delivered',value:f('Delivered'),hint:'Completed and deducted'},
  {label:'Cancelled',value:f('Cancelled'),hint:'Reservation released'}
  ]},[orders,history]);

 const filtered=useMemo(()=>history?orders:orders.filter(o=>{
  const q=search.trim().toLowerCase();
  const text=[o.order_number,o.payment_reference,o.customer_name,o.customer_phone,o.branch_id,...(o.order_items||[]).flatMap(i=>[i.product_name,i.color_name,i.size_label])].join(' ').toLowerCase();
  const pay=(o.ewallet_provider||o.payment_method||'').toLowerCase();
  const stage=stageOf(o.fulfillment_status).toLowerCase();
  return (!q||text.includes(q))&&(!date||o.created_at.slice(0,10)===date)&&(provider==='all'||pay.includes(provider))&&(status==='all'||stage===status);
 }),[orders,search,date,provider,status,history]);

 async function post(orderId:string,path:string,body?:unknown){
  if(!orders.some(o=>o.id===orderId&&!o.is_demo))return;
  setError('');setWorking(orderId+path);
  try{
   const response=await fetch('/api/orders/'+orderId+'/'+path,{
    method:'POST',
    headers:body?{'Content-Type':'application/json'}:undefined,
    body:body?JSON.stringify(body):undefined
   });
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||'Order update failed.');
   window.location.reload();
  }catch(err){setError(err instanceof Error?err.message:'Order update failed.');setWorking(null);}
 }

 return <div className="online-orders-dashboard">
  <div className="page-head"><div><h1>Online Orders</h1><p className="muted">Placed → Confirmed → Packed → Delivered. Delivery converts reservations into OUT stock movements.</p></div><span className="badge">{staff?'Branch-scoped':manager?'Organization-wide':'Online'}</span></div>
  {error&&<p className="error">{error}</p>}
  <section className="online-order-stats">{stats.map(s=><article className="online-order-stat" key={s.label}><span>{s.label}</span><strong>{s.value}</strong>{(!history||history.origin==='live')&&<small>{s.hint}</small>}</article>)}</section>
  <div className="online-orders-summary"><span>Completed Online Sales{history&&history.origin!=='live'?(history.origin==='demo'?' · Demo':' · Live and Demo'):''}</span><strong>{money(completedSales)}</strong></div>
  {history?history.filters:<section className="panel online-order-filters">
   <input aria-label="Search orders" placeholder="Search order, customer, product, or reference..." value={search} onChange={e=>setSearch(e.target.value)}/>
   <input aria-label="Filter order date" type="date" value={date} onChange={e=>setDate(e.target.value)}/>
   <select aria-label="Filter payment provider" value={provider} onChange={e=>setProvider(e.target.value)}><option value="all">All Payment Methods</option><option value="cash">Cash</option><option value="gcash">GCash</option><option value="maya">Maya</option><option value="qr ph">QR Ph</option></select>
   <select aria-label="Filter fulfillment status" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All Fulfillment Stages</option>{['placed','confirmed','packed','delivered','cancelled'].map(s=><option key={s} value={s}>{pretty(s)}</option>)}</select>
  </section>}
  <section className="panel online-order-table-panel"><div className="table-wrap"><table className="online-order-table"><thead><tr><th>Order</th><th>Branch</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th><th>Fulfillment</th><th>Action</th></tr></thead><tbody>
   {filtered.map(o=>{const stage=stageOf(o.fulfillment_status);const next=nextStage(o.fulfillment_status);const open=expanded===o.id;const cancelled=stage==='Cancelled';return <Fragment key={o.id}>
    <tr>
     <td><strong>{o.order_number}</strong>{history&&<div><span className="badge">{o.is_demo?'Demo':'Live'}</span></div>}<div className="small muted">{new Date(o.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})}</div></td>
     <td><span className="badge">{o.branch_name||o.branch_id||'—'}</span></td>
     <td><strong>{o.customer_name||(o.is_demo?'Demo customer':'Customer')}</strong><div className="small muted">{o.customer_phone||'—'}</div></td>
     <td>{(o.order_items||[]).map((i,n)=><div key={n}>{i.product_name} <span className="muted">({i.color_name||'—'} · {i.size_label} × {i.quantity})</span></div>)}</td>
     <td><strong>{money(Number(o.total))}</strong></td>
     <td><span className="badge">{o.payment_method||'—'}</span><div className="small muted">{o.ewallet_provider||o.delivery_method||''}</div><div className="small">{o.payment_reference||'—'}</div></td>
     <td><span className="badge">{o.status}</span></td>
     <td><span className="badge">{stage}</span></td>
     <td><button className="btn" type="button" onClick={()=>setExpanded(open?null:o.id)}>{open?'Close':o.is_demo?'View':'Manage'}</button></td>
    </tr>
    {open&&<tr><td colSpan={9} className="online-order-expanded">
     <div className="online-order-expanded-head"><strong>Order details · {o.order_number}</strong><span className="muted small">Reference: {o.payment_reference||'—'}</span></div>
     <div className="online-order-detail-grid">
      <div><span className="muted small">{o.delivery_method==='Pickup'?'Pickup':'Delivery'}</span><strong>{o.delivery_method==='Pickup'?(o.delivery_address?.pickup_branch_name||o.branch_name||o.branch_id):[o.delivery_address?.recipient_name,o.delivery_address?.address_line,o.delivery_address?.barangay,o.delivery_address?.city,o.delivery_address?.province].filter(Boolean).join(', ')||'—'}</strong></div>
      <div><span className="muted small">Payment</span><strong>{o.payment_method}{o.ewallet_provider?' · '+o.ewallet_provider:''}</strong></div>
      <div><span className="muted small">Current stage</span><strong>{stage}</strong></div>
     </div>
     <div className="online-order-action-area" style={{display:'flex',gap:10,flexWrap:'wrap'}}>
      {!o.is_demo&&next&&!cancelled&&<button className="btn" disabled={working!==null} onClick={()=>post(o.id,'fulfill',{next_stage:next})}>{working===o.id+'fulfill'?'Updating…':next==='Delivered'?'Mark Delivered':'Mark '+next}</button>}
      {!o.is_demo&&!cancelled&&stage!=='Delivered'&&<button className="btn receipt-close" disabled={working!==null} onClick={()=>post(o.id,'cancel')}>{working===o.id+'cancel'?'Cancelling…':'Cancel order'}</button>}
      {o.is_demo&&<span className="small muted">Demo order · Read-only</span>}
      {!o.is_demo&&stage==='Delivered'&&<span className="small muted">Completed: reserved stock released, on-hand stock deducted, and payment log marked Completed.</span>}
     </div>
    </td></tr>}
   </Fragment>})}
   {!filtered.length&&<tr><td colSpan={9} className="empty">No matching online orders found.</td></tr>}
  </tbody></table></div><div className="small muted online-order-count">Showing {filtered.length} of {(history?.total??orders.length).toLocaleString('en-PH')} online orders</div>{history?.pagination}</section>
 </div>;
}
