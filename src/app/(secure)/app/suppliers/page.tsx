import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
async function createSupplier(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER]);const db=await createClient();
 const {error}=await db.rpc('manager_create_supplier',{p_name:String(formData.get('name')||''),p_contact:String(formData.get('contact')||''),p_email:String(formData.get('email')||''),p_phone:String(formData.get('phone')||''),p_address:String(formData.get('address')||'')});
 if(error)throw new Error(error.message);revalidatePath('/app/suppliers');
}
async function linkSupplier(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER]);const db=await createClient();
 const supplierId=String(formData.get('supplier_id')||''),userId=String(formData.get('user_id')||'');
 if(!supplierId||!userId)throw new Error('Select a supplier and supplier-role account.');
 const {data:profile,error:profileError}=await db.from('profiles').select('role_id').eq('user_id',userId).maybeSingle();
 if(profileError||profile?.role_id!==ROLE.SUPPLIER)throw new Error('Only an account already assigned the Supplier role can be linked.');
 const {error}=await db.from('suppliers').update({user_id:userId}).eq('id',supplierId);
 if(error)throw new Error(error.message);revalidatePath('/app/suppliers');revalidatePath('/app/purchase-orders');
}
async function setSupplierStatus(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER]);const id=String(formData.get('id')||''),status=String(formData.get('status')||'');
 if(!id||!['active','inactive'].includes(status))throw new Error('Invalid supplier status.');
 const db=await createClient();const {error}=await db.from('suppliers').update({status}).eq('id',id);
 if(error)throw new Error(error.message);revalidatePath('/app/suppliers');
}
export const dynamic='force-dynamic';
export default async function SuppliersPage(){
 await requireRoles([ROLE.MANAGER]);const db=await createClient();
 const [{data:suppliers,error},{data:directory}]=await Promise.all([db.from('suppliers').select('id,supplier_code,supplier_name,contact_name,email,phone,address,user_id,status').order('supplier_name'),db.rpc('manager_user_directory')]);
 const supplierAccounts=(directory||[]).filter((u:any)=>u.role_id===ROLE.SUPPLIER);
 return <>
 <div className="page-head"><div><h1>Suppliers</h1><p className="muted">Manage supplier records and link supplier portal accounts.</p></div><span className="badge">Manager access</span></div>
 <section className="panel"><h2>Add supplier</h2><form action={createSupplier} className="form">
 <label className="field">Company name<input name="name" required/></label><label className="field">Contact person<input name="contact"/></label><label className="field">Email<input name="email" type="email"/></label><label className="field">Phone<input name="phone" type="tel"/></label><label className="field" style={{gridColumn:'1/-1'}}>Address<input name="address"/></label><div style={{gridColumn:'1/-1'}}><button className="btn" type="submit">Save supplier</button></div></form></section>
 <section className="panel"><h2>Supplier directory</h2>{error?<p className="error">{error.message}</p>:!suppliers?.length?<div className="empty">No suppliers yet. Add your first supplier above.</div>:<div className="table-wrap"><table><thead><tr><th>Supplier code</th><th>Company</th><th>Contact</th><th>Email / phone</th><th>Portal account</th><th>Status</th><th>Update</th></tr></thead><tbody>{suppliers.map(s=><tr key={s.id}><td>{s.supplier_code}</td><td><strong>{s.supplier_name}</strong><div className="small muted">{s.address||''}</div></td><td>{s.contact_name||'—'}</td><td>{s.email||'—'}<div className="small muted">{s.phone||''}</div></td><td>{s.user_id?<span className="badge">Linked</span>:<form action={linkSupplier} style={{display:'flex',gap:5}}><input type="hidden" name="supplier_id" value={s.id}/><select name="user_id" required defaultValue=""><option value="" disabled>Select Supplier user</option>{supplierAccounts.map((u:any)=><option key={u.user_id} value={u.user_id}>{u.full_name} · {u.email}</option>)}</select><button className="btn" type="submit">Link</button></form>}</td><td>{s.status}</td><td><form action={setSupplierStatus} style={{display:'flex',gap:5}}><input type="hidden" name="id" value={s.id}/><select name="status" defaultValue={s.status}><option value="active">Active</option><option value="inactive">Inactive</option></select><button className="btn" type="submit">Save</button></form></td></tr>)}</tbody></table></div>}</section>
 </>;
}