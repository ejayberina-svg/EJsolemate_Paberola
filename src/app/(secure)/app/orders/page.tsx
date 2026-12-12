import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
import OnlineOrdersDashboard from './online-orders-dashboard';

async function updateOrder(formData:FormData){
 'use server';
 await requireRoles([ROLE.STAFF,ROLE.MANAGER]);
 const id=String(formData.get('order_id')||''),status=String(formData.get('next_status')||''),note=String(formData.get('note')||'');
 const courier=String(formData.get('courier')||''),tracking=String(formData.get('tracking_number')||'');
 if(!id||!status)throw new Error('Choose the next fulfillment status.');
 const db=await createClient();
 const {error}=await db.rpc('staff_update_online_order',{p_order_id:id,p_next_status:status,p_note:note,p_courier:courier||null,p_tracking_number:tracking||null});
 if(error)throw new Error(error.message);
 revalidatePath('/app/orders');revalidatePath('/app');revalidatePath('/app/inventory');
}
async function markCashPaid(formData:FormData){
 'use server';
 await requireRoles([ROLE.STAFF,ROLE.CASHIER,ROLE.MANAGER]);
 const id=String(formData.get('order_id')||'');if(!id)throw new Error('Order not found.');
 const db=await createClient();const {error}=await db.rpc('staff_mark_cash_paid',{p_order_id:id});
 if(error)throw new Error(error.message);revalidatePath('/app/orders');revalidatePath('/app');
}
async function verifyManualPayment(formData:FormData){
 'use server';
 await requireRoles([ROLE.STAFF,ROLE.MANAGER]);
 const id=String(formData.get('order_id')||'');if(!id)throw new Error('Order not found.');
 const db=await createClient();const {error}=await db.rpc('staff_verify_manual_payment',{p_order_id:id});
 if(error)throw new Error(error.message);revalidatePath('/app/orders');revalidatePath('/app');revalidatePath('/app/payments');
}
export const dynamic='force-dynamic';
export default async function OrdersPage(){
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF,ROLE.CASHIER,ROLE.CUSTOMER]);
 const db=await createClient();
 const staff=profile.role_id===ROLE.STAFF,manager=profile.role_id===ROLE.MANAGER,cashier=profile.role_id===ROLE.CASHIER,customer=profile.role_id===ROLE.CUSTOMER;
 let q=db.from('orders').select('id,order_number,txn_id,receipt_no,source,status,fulfillment_status,payment_status,payment_method,payment_reference,total,subtotal,discount,delivery_address,created_at,branch_id,customer_name,customer_phone,created_by,courier,tracking_number,order_status_history(new_status,note,created_at),order_items(product_name,color_name,size_label,quantity,unit_price,line_total),payments(provider,wallet_provider,provider_reference,cash_received,change_given,status)').order('created_at',{ascending:false}).limit(250);
 if(staff)q=q.eq('branch_id',profile.branch_id||'__unassigned__').eq('source','online');
 else if(manager)q=q.eq('org_id',profile.org_id).eq('source','online');
 else if(cashier&&profile.branch_id)q=q.eq('branch_id',profile.branch_id).or('source.eq.pos,and(source.eq.online,payment_status.eq.unpaid)');
 if(customer){const {data:c}=await db.from('customers').select('id').eq('user_id',profile.user_id).maybeSingle();q=q.eq('customer_id',c?.id||'');}
 const [{data,error},{data:branches}]=await Promise.all([q,db.from('branches').select('branch_id,branch_name').eq('org_id',profile.org_id)]);
 if(customer||cashier){
  const rows=data||[];
  return <><div className="page-head"><div><h1>{customer?'My Orders':'Sales History'}</h1><p className="muted">{customer?'Track your orders and delivery progress.':'View POS receipts and eligible branch cash-collection orders.'}</p></div></div>
   {error?<p className="error">{error.message}</p>:<>{customer?<><section className="grid"><article className="stat-card"><div className="label">My orders</div><div className="value">{rows.length}</div><div className="small muted">Your order history</div></article><article className="stat-card"><div className="label">Pending orders</div><div className="value">{rows.filter((o:any)=>o.status==='pending').length}</div><div className="small muted">Awaiting confirmation</div></article><article className="stat-card"><div className="label">In progress</div><div className="value">{rows.filter((o:any)=>!['delivered','completed','cancelled'].includes(String(o.fulfillment_status||'pending').toLowerCase())).length}</div><div className="small muted">Orders being fulfilled</div></article></section><section className="panel"><h2>Recent transactions</h2>{rows.length?<div className="table-wrap"><table><thead><tr><th>Order</th><th>Channel</th><th>Status</th><th>Total</th><th>Date</th></tr></thead><tbody>{rows.slice(0,5).map((o:any)=><tr key={o.id}><td>{o.order_number}</td><td>{o.source}</td><td>{o.status}</td><td>₱{Number(o.total).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td>{new Date(o.created_at).toLocaleDateString('en-PH',{timeZone:'Asia/Manila'})}</td></tr>)}</tbody></table></div>:<div className="empty">No transactions yet. Your orders will appear here.</div>}</section></>:null}{!rows.length?<div className="panel"><div className="empty">No orders found in this account or branch.</div></div>:<section className="panel"><div className="table-wrap"><table><thead><tr><th>Order</th><th>Items</th><th>Channel</th><th>Order status</th><th>Fulfillment</th><th>Courier</th><th>Tracking number</th><th>Latest update</th><th>Payment</th><th>Total</th><th>Date</th></tr></thead><tbody>{rows.map((o:any)=>{const history=[...(o.order_status_history||[])].sort((a:any,b:any)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime());const latest=history[0];return <tr key={o.id}><td><strong>{o.order_number}</strong><div className="small muted">{o.customer_name||o.branch_id||'—'}</div></td><td>{(o.order_items||[]).map((i:any,n:number)=><div key={n}>{i.product_name} · {i.color_name||''} {i.size_label} × {i.quantity}</div>)}</td><td>{o.source}</td><td><span className="badge">{o.status}</span></td><td><span className="badge">{o.fulfillment_status||'pending'}</span></td><td>{o.courier||<span className="muted">Not assigned</span>}</td><td>{o.tracking_number||<span className="muted">Not available yet</span>}</td><td>{latest?<><strong>{String(latest.new_status).replaceAll('_',' ')}</strong><div className="small muted">{new Date(latest.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})}</div>{latest.note?<div className="small">{latest.note}</div>:null}</>:<span className="small muted">Order received · awaiting confirmation</span>}</td><td>{o.payment_status}<div className="small muted">{o.payment_method||'—'}</div></td><td>₱{Number(o.total).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td>{new Date(o.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})}</td></tr>})}</tbody></table></div></section>}</>}</>;
 }
 const rows=(data||[]).filter((o:any)=>o.source==='online').map((o:any)=>({...o,branch_name:(branches||[]).find((b:any)=>b.branch_id===o.branch_id)?.branch_name||o.branch_id}));
 const completedSales=rows.filter((o:any)=>o.payment_status==='paid'&&['delivered','completed'].includes(o.fulfillment_status||'')).reduce((sum:number,o:any)=>sum+Number(o.total||0),0);
 return <>{error?<p className="error">{error.message}</p>:<OnlineOrdersDashboard orders={rows} staff={staff} manager={manager} cashier={cashier} canCollect={staff||manager||cashier} updateAction={updateOrder} collectAction={markCashPaid} verifyAction={verifyManualPayment} completedSales={completedSales}/>}</>;
}
