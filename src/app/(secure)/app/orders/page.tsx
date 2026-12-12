import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
import ReceiptReprintButton from '../pos/receipt-reprint-button';
import type {ReceiptData} from '../pos/receipt-modal';
async function updateOrder(formData:FormData){
 'use server';await requireRoles([ROLE.STAFF]);
 const id=String(formData.get('order_id')||''),status=String(formData.get('next_status')||''),note=String(formData.get('note')||'');
 if(!id||!status)throw new Error('Choose the next fulfillment status.');
 const db=await createClient();const {error}=await db.rpc('staff_update_online_order',{p_order_id:id,p_next_status:status,p_note:note});
 if(error)throw new Error(error.message);revalidatePath('/app/orders');revalidatePath('/app');
}
async function markCodPaid(formData:FormData){
 'use server';await requireRoles([ROLE.STAFF,ROLE.CASHIER,ROLE.MANAGER]);
 const id=String(formData.get('order_id')||'');if(!id)throw new Error('Order not found.');
 const db=await createClient();const {error}=await db.rpc('staff_mark_cod_paid',{p_order_id:id});
 if(error)throw new Error(error.message);revalidatePath('/app/orders');revalidatePath('/app');
}
export const dynamic='force-dynamic';
export default async function OrdersPage(){
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF,ROLE.CASHIER,ROLE.CUSTOMER]);const db=await createClient();
 let q=db.from('orders').select('id,order_number,txn_id,receipt_no,source,status,fulfillment_status,payment_status,payment_method,payment_reference,total,subtotal,discount,created_at,branch_id,customer_name,created_by,order_items(product_name,color_name,size_label,quantity,unit_price,line_total),payments(provider,wallet_provider,provider_reference,cash_received,change_given)').order('created_at',{ascending:false}).limit(100);
 if(profile.role_id===ROLE.STAFF&&profile.branch_id)q=q.eq('branch_id',profile.branch_id).eq('source','online');
 if(profile.role_id===ROLE.CASHIER&&profile.branch_id)q=q.eq('branch_id',profile.branch_id).or('source.eq.pos,and(source.eq.online,payment_method.eq.cod)');
 if(profile.role_id===ROLE.CUSTOMER){const {data:c}=await db.from('customers').select('id').eq('user_id',profile.user_id).maybeSingle();q=q.eq('customer_id',c?.id||'');}
 const {data,error}=await q;
 const staff=profile.role_id===ROLE.STAFF,cashier=profile.role_id===ROLE.CASHIER,canCollect=staff||cashier||profile.role_id===ROLE.MANAGER;
 const nextStatus:Record<string,string>={pending:'confirmed',confirmed:'preparing',preparing:'ready_for_shipment',ready_for_shipment:'shipped',shipped:'out_for_delivery',out_for_delivery:'delivered',delivered:'completed'};
 return <>
 <div className="page-head"><div><h1>{profile.role_id===ROLE.CUSTOMER?'My Orders':cashier?'Sales History':'Orders & Fulfillment'}</h1><p className="muted">{staff?'Confirm and fulfill online orders for your assigned branch.':profile.role_id===ROLE.CUSTOMER?'Track your own online orders and purchase history.':cashier?'View POS receipts and branch COD orders.':'Organization order and sales records.'}</p></div><span className="badge">{staff?'Branch-scoped':profile.role_id===ROLE.CUSTOMER?'Customer account':cashier?'Cashier sales':'Manager view'}</span></div>
 {error?<p className="error">{error.message}</p>:!data?.length?<div className="panel"><div className="empty">No orders found in this account or branch.</div></div>:<section className="panel"><div className="table-wrap"><table><thead><tr><th>Order / Customer</th><th>Items</th><th>Channel</th><th>Order</th><th>Fulfillment</th><th>Payment</th><th>Total</th><th>Date</th>{staff&&<th>Fulfillment</th>}{cashier&&<th>Receipt</th>}{canCollect&&<th>COD collection</th>}</tr></thead><tbody>{data.map((o:any)=>{const currentFulfillment=o.fulfillment_status||'pending';const next=nextStatus[currentFulfillment];const payment=Array.isArray(o.payments)?o.payments[0]:o.payments;const isWallet=String(o.payment_method||'').toLowerCase().includes('wallet')||['gcash','maya'].includes(String(payment?.provider||'').toLowerCase());const receipt:ReceiptData={txn_id:o.txn_id||'—',receipt_no:o.receipt_no||'—',order_number:o.order_number,date_time:new Date(o.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'}),cashier_name:'POS Cashier',branch_id:o.branch_id||profile.branch_id||'BRN-004',customer_name:o.customer_name||'Walk-in POS Customer',items:(o.order_items||[]).map((i:any)=>({name:i.product_name,color:i.color_name||'—',size:i.size_label||'—',quantity:Number(i.quantity),unitPrice:Number(i.unit_price)})),subtotal:Number(o.subtotal??o.total),discount:Number(o.discount||0),total:Number(o.total),payment_method:isWallet?'e_wallet':'cash',wallet_provider:payment?.wallet_provider||null,reference_no:payment?.provider_reference||o.payment_reference||null,cash_received:payment?.cash_received==null?null:Number(payment.cash_received),change_given:Number(payment?.change_given||0)};return <tr key={o.id}><td><strong>{o.order_number}</strong><div className="small muted">{o.customer_name||o.branch_id||'—'}</div></td><td>{(o.order_items||[]).map((i:any)=><div key={i.product_name+i.size_label}>{i.product_name} · {i.color_name||''} {i.size_label} × {i.quantity}</div>)}</td><td>{o.source}</td><td><span className="badge">{o.status}</span></td><td><span className="badge">{currentFulfillment}</span></td><td>{o.payment_status}<div className="small muted">{o.payment_method||'—'}</div></td><td>₱{Number(o.total).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td>{new Date(o.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})}</td>{staff&&<td>{next?<form action={updateOrder} style={{display:'grid',gap:5,minWidth:170}}><input type="hidden" name="order_id" value={o.id}/><input type="hidden" name="next_status" value={next}/><span className="small muted">Next: {next.replaceAll('_',' ')}</span><input name="note" placeholder="Optional note"/><button className="btn" type="submit">Update status</button></form>:<span className="small muted">No further action</span>}</td>}{cashier&&<td>{o.source==='pos'&&o.txn_id&&o.receipt_no?<ReceiptReprintButton receipt={receipt}/>:<span className="small muted">—</span>}</td>}{canCollect&&<td>{o.payment_method==='cod'&&o.payment_status==='unpaid'&&['delivered','completed'].includes(currentFulfillment)?<form action={markCodPaid}><input type="hidden" name="order_id" value={o.id}/><button className="btn" type="submit">Mark cash collected / paid</button></form>:<span className="small muted">—</span>}</td>}</tr>})}</tbody></table></div></section>}
 </>;
}
