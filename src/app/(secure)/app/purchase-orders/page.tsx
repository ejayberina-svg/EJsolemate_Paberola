import Link from 'next/link';
import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
import {readAll} from '@/lib/supabase/read-all';
import PurchaseOrderForm from './purchase-order-form';
async function createPO(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER]);const db=await createClient();
 const quantity=Number(formData.get('quantity')),cost=Number(formData.get('unit_cost')),expected=String(formData.get('expected_at')||'');
 const {error}=await db.rpc('manager_create_purchase_order',{p_supplier_id:String(formData.get('supplier_id')||''),p_branch_id:String(formData.get('branch_id')||''),p_product_id:String(formData.get('product_id')||''),p_colorway_id:String(formData.get('colorway_id')||''),p_size_id:String(formData.get('size_id')||''),p_quantity:quantity,p_unit_cost:cost,p_expected_at:expected?new Date(expected+'T00:00:00').toISOString():null,p_notes:String(formData.get('notes')||'')});
 if(error)throw new Error(error.message);revalidatePath('/app/purchase-orders');revalidatePath('/app/inventory');
}
async function sendPO(formData:FormData){
 'use server';const {profile}=await requireRoles([ROLE.MANAGER]);const id=String(formData.get('id')||'');const db=await createClient();
 const {data,error}=await db.from('purchase_orders').update({status:'Pending',updated_at:new Date().toISOString()}).eq('id',id).eq('status','Draft').select('id,po_number').maybeSingle();
 if(error)throw new Error(error.message);if(!data)throw new Error('This purchase order is no longer in Draft status.');
 await db.from('audit_logs').insert({org_id:profile.org_id,actor_id:profile.user_id,action:'purchase_order_submitted',entity_type:'purchase_order',entity_id:id,details:{po_number:data.po_number}});
 revalidatePath('/app/purchase-orders');
}
async function approvePO(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER]);const id=String(formData.get('id')||'');const db=await createClient();
 const {error}=await db.from('purchase_orders').update({status:'Approved',updated_at:new Date().toISOString()}).eq('id',id).eq('status','Pending');
 if(error)throw new Error(error.message);revalidatePath('/app/purchase-orders');
}
async function orderPO(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER]);const id=String(formData.get('id')||'');const db=await createClient();
 const {error}=await db.from('purchase_orders').update({status:'Ordered',updated_at:new Date().toISOString()}).eq('id',id).eq('status','Approved');
 if(error)throw new Error(error.message);revalidatePath('/app/purchase-orders');
}
async function supplierUpdate(formData:FormData){
 'use server';await requireRoles([ROLE.SUPPLIER]);const id=String(formData.get('id')||''),status=String(formData.get('status')||'');
 const db=await createClient();const {error}=await db.rpc('supplier_update_purchase_order',{p_id:id,p_next_status:status});
 if(error)throw new Error(error.message);revalidatePath('/app/purchase-orders');
}
async function receivePO(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER,ROLE.STAFF]);const id=String(formData.get('id')||'');
 const db=await createClient();const {error}=await db.rpc('receive_purchase_order',{p_id:id});
 if(error)throw new Error(error.message);revalidatePath('/app/purchase-orders');revalidatePath('/app/inventory');
}
export const dynamic='force-dynamic';
export default async function PurchaseOrdersPage(){
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF,ROLE.SUPPLIER]);const db=await createClient();
 const {data:assignedSupplier}=profile.role_id===ROLE.SUPPLIER
  ? await db.from('suppliers').select('id').eq('user_id',profile.user_id).maybeSingle()
  : {data:null};
 const ordersQuery=(from:number,to:number)=>{
  let q=db.from('purchase_orders').select('id,po_number,branch_id,status,expected_at,created_at,suppliers(supplier_name),purchase_order_items(product_id,quantity_ordered,quantity_received,unit_cost,products(name),product_sizes(size_label),product_colorways(color_name))').order('created_at',{ascending:false}).eq('org_id',profile.org_id).eq('is_demo',false).order('id').range(from,to);
  if(profile.role_id===ROLE.STAFF)q=q.eq('branch_id',profile.branch_id||'__unassigned__');
  if(profile.role_id===ROLE.SUPPLIER)q=q.eq('supplier_id',assignedSupplier?.id||'00000000-0000-0000-0000-000000000000');
  return q;
 };
 const [{data:orders,error},{data:suppliers},{data:branches},{data:products},{data:sizes},{data:colors},{data:stock}]=await Promise.all([readAll(ordersQuery),db.from('suppliers').select('id,supplier_name').eq('status','active').order('supplier_name'),db.from('branches').select('branch_id,branch_name').eq('status','active').eq('org_id',profile.org_id),db.from('products').select('id,name').eq('status','active').eq('org_id',profile.org_id).order('name'),db.from('product_sizes').select('id,product_id,size_label').order('sort_order'),db.from('product_colorways').select('id,product_id,color_name').order('color_name'),db.from('inventory').select('branch_id,product_id,colorway_id,size_id,quantity')]);
 const manager=profile.role_id===ROLE.MANAGER,staff=profile.role_id===ROLE.STAFF,supplier=profile.role_id===ROLE.SUPPLIER;
 return <>
 <div className="page-head"><div><h1>{supplier?'Supplier Portal':'Purchase Orders'}</h1><p className="muted">{supplier?'Review orders assigned to your supplier account and update delivery progress.':'Create, send, and receive supplier purchase orders.'}</p></div><span className="badge">{manager?'Manager':staff?'Assigned branch staff':'Supplier portal'}</span></div>
 {manager&&<section className="panel"><h2>Historical purchasing</h2><p className="muted">The 2024–2026 reports include demo purchase orders when seeded.</p><Link className="btn" href="/app/reports?history=purchase_orders#historical-records">View purchase history</Link></section>}
 {manager&&<section className="panel"><h2>Create purchase order</h2><p className="muted small">One product-size-color variant per purchase order. Receiving adds the accepted quantity to branch inventory automatically.</p>
 <PurchaseOrderForm action={createPO} suppliers={suppliers||[]} branches={branches||[]} products={products||[]} sizes={sizes||[]} colors={colors||[]} stock={stock||[]}/></section>}
 <section className="panel"><h2>Purchase order register</h2>{error?<p className="error">{error.message}</p>:!orders?.length?<div className="empty">No purchase orders found for this account.</div>:<div className="table-wrap"><table><thead><tr><th>PO number</th><th>Supplier</th><th>Branch</th><th>Ordered variant</th><th>Qty</th><th>Received</th><th>Expected</th><th>Status</th><th>Action</th></tr></thead><tbody>{orders.map((p:any)=>{const item=p.purchase_order_items?.[0];return <tr key={p.id}><td><strong>{p.po_number}</strong></td><td>{p.suppliers?.supplier_name||'—'}</td><td>{p.branch_id}</td><td>{item?.products?.name||item?.product_id||'—'}<div className="small muted">{item?.product_colorways?.color_name||''} · {item?.product_sizes?.size_label||''}</div></td><td>{item?.quantity_ordered??'—'}</td><td>{item?.quantity_received??0}</td><td>{p.expected_at?new Date(p.expected_at).toLocaleDateString('en-PH'):'—'}</td><td><span className="badge">{p.status}</span></td><td>
 {manager&&p.status==='Draft'&&<form action={sendPO}><input type="hidden" name="id" value={p.id}/><button className="btn" type="submit">Submit PO</button></form>}
 {manager&&p.status==='Pending'&&<form action={approvePO}><input type="hidden" name="id" value={p.id}/><button className="btn" type="submit">Approve</button></form>}
 {manager&&p.status==='Approved'&&<form action={orderPO}><input type="hidden" name="id" value={p.id}/><button className="btn" type="submit">Mark Ordered</button></form>}
 {supplier&&p.status==='Ordered'&&<form action={supplierUpdate}><input type="hidden" name="id" value={p.id}/><input type="hidden" name="status" value="Received"/><button className="btn" type="submit">Mark Received</button></form>}
 {(manager||staff)&&['Ordered','Received'].includes(p.status)&&<form action={receivePO}><input type="hidden" name="id" value={p.id}/><button className="btn" type="submit">Receive &amp; add stock</button></form>}
 </td></tr>})}</tbody></table></div>}</section>
 </>;
}