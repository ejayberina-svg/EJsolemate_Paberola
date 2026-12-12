'use client';

import {Fragment,useMemo,useState} from 'react';

type Item={product_name:string;color_name:string|null;size_label:string;quantity:number;unit_price:number;line_total:number};
type Order={id:string;order_number:string;branch_id:string|null;branch_name?:string;customer_name:string|null;customer_phone:string|null;delivery_address:{recipient_name?:string;phone?:string;address_line?:string;barangay?:string;city?:string;province?:string;postal_code?:string}|null;source:string;status:string;fulfillment_status:string|null;payment_status:string;payment_method:string|null;payment_reference:string|null;total:number;created_at:string;courier:string|null;tracking_number:string|null;order_items:Item[];payments:{provider:string;wallet_provider:string|null;provider_reference:string|null;status:string}[]|{provider:string;wallet_provider:string|null;provider_reference:string|null;status:string}|null};
type Action=(formData:FormData)=>void|Promise<void>;
type Props={orders:Order[];staff:boolean;manager:boolean;cashier:boolean;canCollect:boolean;updateAction:Action;collectAction:Action;verifyAction:Action;completedSales:number};
const nextStatus:Record<string,string>={pending:'confirmed',confirmed:'preparing',preparing:'ready_for_shipment',ready_for_shipment:'shipped',shipped:'out_for_delivery',out_for_delivery:'delivered',delivered:'completed'};
const pretty=(s:string)=>s.replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());
const money=(n:number)=>'₱'+Number(n||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
export default function OnlineOrdersDashboard({orders,staff,manager,cashier,canCollect,updateAction,collectAction,verifyAction,completedSales}:Props){
 const [search,setSearch]=useState(''),[date,setDate]=useState(''),[provider,setProvider]=useState('all'),[status,setStatus]=useState('all'),[expanded,setExpanded]=useState<string|null>(null);
 const stats=useMemo(()=>{const f=(...s:string[])=>orders.filter(o=>s.includes(o.fulfillment_status||'pending')).length;return [
  {label:'Pending Orders',value:f('pending'),hint:'Awaiting confirmation',color:'#d97706'},
  {label:'Order Confirmed',value:f('confirmed'),hint:'Ready for branch pick',color:'#2563eb'},
  {label:'Preparing / Ready',value:f('preparing','ready_for_shipment'),hint:'Packing in progress',color:'#7c3aed'},
  {label:'Shipped / Out',value:f('shipped','out_for_delivery'),hint:'In transit with courier',color:'#0891b2'},
  {label:'Delivered',value:f('delivered','completed'),hint:'Completed deliveries',color:'#059669'},
  {label:'Cancelled',value:orders.filter(o=>['cancelled','expired'].includes(o.status)||o.fulfillment_status==='cancelled').length,hint:'Stock released where applicable',color:'#dc2626'}
 ]},[orders]);
 const filtered=useMemo(()=>orders.filter(o=>{
  const q=search.trim().toLowerCase();
  const items=o.order_items||[];
  const text=[o.order_number,o.customer_name,o.customer_phone,o.branch_id,...items.flatMap(i=>[i.product_name,i.color_name,i.size_label])].join(' ').toLowerCase();
  const p=o.payment_method||'';
  return (!q||text.includes(q))&&(!date||o.created_at.slice(0,10)===date)&&
   (provider==='all'||p.toLowerCase().includes(provider))&&
   (status==='all'||(o.fulfillment_status||'pending')===status||o.payment_status===status||o.status===status);
 }),[orders,search,date,provider,status]);
 return <div className="online-orders-dashboard">
  <div className="page-head"><div><h1>{cashier?'Online Orders':staff?'Online Orders':'Online Orders'}</h1><p className="muted">Confirm orders, monitor payment and fulfillment, assign couriers, and track branch deliveries.</p></div><span className="badge">{staff?'Branch-scoped':manager?'Organization-wide':'Cashier view'}</span></div>
  <section className="online-order-stats">{stats.map(s=><article className="online-order-stat" key={s.label}><span>{s.label}</span><strong style={{color:s.color}}>{s.value}</strong><small>{s.hint}</small></article>)}</section>
  <div className="online-orders-summary"><span>Completed Online Sales</span><strong>{money(completedSales)}</strong></div>
  <section className="panel online-order-filters">
   <input aria-label="Search orders" placeholder="Search by Order ID, customer, or product..." value={search} onChange={e=>setSearch(e.target.value)}/>
   <input aria-label="Filter order date" type="date" value={date} onChange={e=>setDate(e.target.value)}/>
   <select aria-label="Filter payment provider" value={provider} onChange={e=>setProvider(e.target.value)}><option value="all">All Payment Methods</option><option value="gcash">Manual GCash</option><option value="bank">Manual Bank Transfer</option><option value="delivery">Cash on Delivery</option><option value="pickup">Cash on Pickup</option></select>
   <select aria-label="Filter order status" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All Order Statuses</option>{['pending','confirmed','preparing','ready_for_shipment','shipped','out_for_delivery','delivered','completed','cancelled','paid','unpaid'].map(s=><option key={s} value={s}>{pretty(s)}</option>)}</select>
  </section>
  <section className="panel online-order-table-panel"><div className="table-wrap"><table className="online-order-table"><thead><tr><th>Order ID</th><th>Branch</th><th>Order Date</th><th>Customer</th><th>Product</th><th>Total Amount</th><th>Payment</th><th>Order Status</th><th>Fulfillment</th><th>Action</th></tr></thead><tbody>
  {filtered.map(o=>{const fulfillment=o.fulfillment_status||'pending';const next=nextStatus[fulfillment];const pay=Array.isArray(o.payments)?o.payments[0]:o.payments;const method=o.payment_method||pay?.provider||'—';const providerName=pay?.wallet_provider||pay?.provider_reference||o.payment_reference;const cashMethod=['cod','cash on delivery','cash on pickup'].includes(method.toLowerCase());const manualPayment=['manual gcash','manual bank transfer'].includes(method.toLowerCase());const canConfirm=fulfillment==='pending'&&(o.payment_status==='paid'||(cashMethod&&o.payment_status==='unpaid'));const canAdvance=!!next&&fulfillment!=='pending'&&(o.payment_status==='paid'||(cashMethod&&o.payment_status==='unpaid'));const open=expanded===o.id;return <Fragment key={o.id}><tr>
   <td><strong>{o.order_number}</strong><div className="small muted">{o.id.slice(0,8)}</div></td>
   <td><span className="badge">{o.branch_id||'—'}</span></td>
   <td>{new Date(o.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})}</td>
   <td><strong>{o.customer_name||'Walk-in customer'}</strong><div className="small muted">{o.customer_phone||'—'}</div></td>
   <td><div className="online-order-products">{(o.order_items||[]).map((i,n)=><div key={o.id+'-'+n}>{i.product_name} <span className="muted">({[i.color_name,i.size_label].filter(Boolean).join(', ')} × {i.quantity})</span></div>)}</div></td>
   <td><strong>{money(Number(o.total))}</strong></td>
   <td><span className="badge">{pretty(method)}</span><div className="small muted">{pretty(o.payment_status)}{providerName?' · '+providerName:''}</div></td>
   <td><span className="badge">{pretty(o.status)}</span></td>
   <td><span className="badge">{pretty(fulfillment)}</span></td>
   <td><div className="online-row-actions">{(staff||manager)&&canConfirm?<button className="btn online-confirm-button" type="button" onClick={()=>setExpanded(open?null:o.id)}>{open?'Close':'Confirm'}</button>:<button className="btn online-manage-button" type="button" onClick={()=>setExpanded(open?null:o.id)}>{open?'Close':'Manage'}</button>}</div></td>
   </tr>{open&&<tr><td colSpan={10} className="online-order-expanded"><div className="online-order-expanded-head"><strong>Order details · {o.order_number}</strong><span className="muted small">Payment: {pretty(o.payment_status)} · Fulfillment: {pretty(fulfillment)}</span></div>
    <div className="online-order-expanded-items">{(o.order_items||[]).map((i,n)=><div key={n}><span>{i.product_name} · {i.color_name||'—'} · {i.size_label} × {i.quantity}</span><strong>{money(Number(i.line_total??i.unit_price*i.quantity))}</strong></div>)}</div>
    <div className="online-order-detail-grid"><div><span className="muted small">Delivery address</span><strong>{[o.delivery_address?.recipient_name,o.delivery_address?.address_line,o.delivery_address?.barangay,o.delivery_address?.city,o.delivery_address?.province,o.delivery_address?.postal_code].filter(Boolean).join(', ')||'—'}</strong><span className="small muted">{o.delivery_address?.phone||o.customer_phone||''}</span></div><div><span className="muted small">Courier</span><strong>{o.courier||'Not assigned'}</strong></div><div><span className="muted small">Tracking number</span><strong>{o.tracking_number||'Not assigned'}</strong></div><div><span className="muted small">Payment reference</span><strong>{o.payment_reference||pay?.provider_reference||'—'}</strong></div></div>
    {(staff||manager)&&<div className="online-order-action-area">{canConfirm||canAdvance?<form action={updateAction} className="online-order-action-form"><input type="hidden" name="order_id" value={o.id}/><input type="hidden" name="next_status" value={next||'confirmed'}/><label>Next step<input readOnly value={pretty(next||'confirmed')}/></label><label>Courier<input name="courier" defaultValue={o.courier||''} placeholder="Courier name"/></label><label>Tracking number<input name="tracking_number" defaultValue={o.tracking_number||''} placeholder="Tracking number"/></label><label className="online-note">Optional note<input name="note" placeholder="Add an order update or note"/></label><button className="btn" type="submit">{canConfirm?'Confirm order':'Update fulfillment'}</button></form>:<p className="small muted">{fulfillment==='pending'?'Awaiting verified manual payment, or confirm eligible cash orders.':'No further fulfillment action is available.'}</p>}</div>}
    {(staff||manager)&&manualPayment&&o.payment_status==='pending_verification'&&<form action={verifyAction} className="online-cod-collect"><input type="hidden" name="order_id" value={o.id}/><span>Manual payment is pending verification · Reference {o.payment_reference||pay?.provider_reference||'—'}.</span><button className="btn" type="submit">Verify payment</button></form>}{canCollect&&cashMethod&&o.payment_status==='unpaid'&&((method.toLowerCase()==='cash on pickup'&&['ready_for_shipment','delivered','completed'].includes(fulfillment))||(method.toLowerCase()!=='cash on pickup'&&['delivered','completed'].includes(fulfillment)))&&<form action={collectAction} className="online-cod-collect"><input type="hidden" name="order_id" value={o.id}/><span>{method} payment is still unpaid.</span><button className="btn" type="submit">Mark cash collected / paid</button></form>}
   </td></tr>}
  </Fragment>})}
  {!filtered.length&&<tr><td colSpan={10} className="empty">No matching online orders found.</td></tr>}
  </tbody></table></div><div className="small muted online-order-count">Showing {filtered.length} of {orders.length} online orders</div></section>
 </div>;
}
