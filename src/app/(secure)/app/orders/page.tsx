import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
async function updateOrder(formData:FormData){
 'use server';await requireRoles([ROLE.STAFF]);
 const id=String(formData.get('order_id')||''),status=String(formData.get('next_status')||''),note=String(formData.get('note')||'');
 if(!id||!status)throw new Error('Choose the next fulfillment status.');
 const db=await createClient();const {error}=await db.rpc('staff_update_online_order',{p_order_id:id,p_next_status:status,p_note:note});
 if(error)throw new Error(error.message);revalidatePath('/app/orders');revalidatePath('/app');
}
export const dynamic='force-dynamic';
export default async function OrdersPage(){
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF,ROLE.CASHIER,ROLE.CUSTOMER]);const db=await createClient();
 let q=db.from('orders').select('id,order_number,source,status,fulfillment_status,payment_status,payment_method,total,created_at,branch_id,customer_name,order_items(product_name,color_name,size_label,quantity,line_total)').order('created_at',{ascending:false}).limit(100);
 if(profile.role_id===ROLE.STAFF&&profile.branch_id)q=q.eq('branch_id',profile.branch_id).eq('source','online');
 if(profile.role_id===ROLE.CASHIER&&profile.branch_id)q=q.eq('branch_id',profile.branch_id).eq('source','pos');
 if(profile.role_id===ROLE.CUSTOMER){const {data:c}=await db.from('customers').select('id').eq('user_id',profile.user_id).maybeSingle();q=q.eq('customer_id',c?.id||'');}
 const {data,error}=await q;
 const staff=profile.role_id===ROLE.STAFF;
 const nextStatus:Record<string,string>={pending:'confirmed',confirmed:'preparing',preparing:'ready_for_shipment',ready_for_shipment:'shipped',shipped:'out_for_delivery',out_for_delivery:'delivered',delivered:'completed'};
 return <>
 <div className="page-head"><div><h1>{profile.role_id===ROLE.CUSTOMER?'My Orders':profile.role_id===ROLE.CASHIER?'Sales History':'Orders & Fulfillment'}</h1><p className="muted">{staff?'Confirm and fulfill online orders for your assigned branch.':profile.role_id===ROLE.CUSTOMER?'Track your own online orders and purchase history.':'Organization order and sales records.'}</p></div><span className="badge">{staff?'Branch-scoped':profile.role_id===ROLE.CUSTOMER?'Customer account':profile.role_id===ROLE.CASHIER?'Cashier sales':'Manager view'}</span></div>
 {error?<p className="error">{error.message}</p>:!data?.length?<div className="panel"><div className="empty">No orders found in this account or branch.</div></div>:<section className="panel"><div className="table-wrap"><table><thead><tr><th>Order / Customer</th><th>Items</th><th>Channel</th><th>Order</th><th>Fulfillment</th><th>Payment</th><th>Total</th><th>Date</th>{staff&&<th>Fulfillment</th>}</tr></thead><tbody>{data.map((o:any)=>{const currentFulfillment=o.fulfillment_status||'pending';const next=nextStatus[currentFulfillment];return <tr key={o.id}><td><strong>{o.order_number}</strong><div className="small muted">{o.customer_name||o.branch_id||'—'}</div></td><td>{(o.order_items||[]).map((i:any)=><div key={i.product_name+i.size_label}>{i.product_name} · {i.color_name||''} {i.size_label} × {i.quantity}</div>)}</td><td>{o.source}</td><td><span className="badge">{o.status}</span></td><td><span className="badge">{currentFulfillment}</span></td><td>{o.payment_status}<div className="small muted">{o.payment_method||'—'}</div></td><td>₱{Number(o.total).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td>{new Date(o.created_at).toLocaleString('en-PH')}</td>{staff&&<td>{next?<form action={updateOrder} style={{display:'grid',gap:5,minWidth:170}}><input type="hidden" name="order_id" value={o.id}/><input type="hidden" name="next_status" value={next}/><span className="small muted">Next: {next.replaceAll('_',' ')}</span><input name="note" placeholder="Optional note"/><button className="btn" type="submit">Update status</button></form>:<span className="small muted">No further action</span>}</td>}</tr>})}</tbody></table></div></section>}
 </>;
}