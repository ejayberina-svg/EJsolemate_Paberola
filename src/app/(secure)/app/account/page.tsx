import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE,ROLE_LABEL} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
import ChangePasswordForm from './change-password-form';
const allRoles=[ROLE.MANAGER,ROLE.STAFF,ROLE.CASHIER,ROLE.SUPPLIER,ROLE.CUSTOMER];
async function updateProfile(formData:FormData){
 'use server';const {profile}=await requireRoles(allRoles);const name=String(formData.get('full_name')||'').trim(),phone=String(formData.get('phone')||'').trim();
 if(!name)throw new Error('Your name is required.');
 const db=await createClient();const {error}=await db.from('profiles').update({full_name:name,phone:phone||null,updated_at:new Date().toISOString()}).eq('user_id',profile.user_id);
 if(error)throw new Error(error.message);revalidatePath('/app/account');revalidatePath('/app');
}
async function uploadAvatar(formData:FormData){
 'use server';const {profile}=await requireRoles(allRoles);const file=formData.get('avatar');
 if(!(file instanceof File)||!file.size)throw new Error('Choose an image first.');
 if(file.size>2097152||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Avatar must be JPG, PNG, or WebP and no larger than 2 MB.');
 const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';const path=profile.user_id+'/avatar-'+crypto.randomUUID()+'.'+ext;
 const db=await createClient();const {error:uploadError}=await db.storage.from('profile-avatars').upload(path,new Uint8Array(await file.arrayBuffer()),{contentType:file.type,upsert:false});
 if(uploadError)throw new Error(uploadError.message);
 const {error}=await db.from('profiles').update({avatar_path:path,updated_at:new Date().toISOString()}).eq('user_id',profile.user_id);
 if(error)throw new Error(error.message);revalidatePath('/app/account');
}
async function addAddress(formData:FormData){
 'use server';const {profile}=await requireRoles([ROLE.CUSTOMER]);const db=await createClient();
 const {data:customer}=await db.from('customers').select('id').eq('user_id',profile.user_id).maybeSingle();if(!customer)throw new Error('Customer profile not found.');
 const recipient=String(formData.get('recipient_name')||'').trim(),phone=String(formData.get('address_phone')||'').trim(),line=String(formData.get('address_line')||'').trim(),city=String(formData.get('city')||'').trim(),province=String(formData.get('province')||'').trim();
 if(!recipient||!phone||!line||!city||!province)throw new Error('Complete the required delivery address fields.');
 const {error}=await db.from('customer_addresses').insert({customer_id:customer.id,label:String(formData.get('label')||'Home'),recipient_name:recipient,phone,address_line:line,barangay:String(formData.get('barangay')||'')||null,city,province,postal_code:String(formData.get('postal_code')||'')||null,is_default:false});
 if(error)throw new Error(error.message);revalidatePath('/app/account');
}
async function deleteAddress(formData:FormData){
 'use server';await requireRoles([ROLE.CUSTOMER]);const id=String(formData.get('id')||'');const db=await createClient();
 const {error}=await db.from('customer_addresses').delete().eq('id',id);if(error)throw new Error(error.message);revalidatePath('/app/account');
}
export const dynamic='force-dynamic';
export default async function AccountPage(){
 const {profile,email}=await requireRoles(allRoles);const db=await createClient();
 let avatarUrl:string|null=null;if(profile.avatar_path){const {data}=await db.storage.from('profile-avatars').createSignedUrl(profile.avatar_path,3600);avatarUrl=data?.signedUrl||null;}
 let addresses:any[]=[];
 if(profile.role_id===ROLE.CUSTOMER){const {data:customer}=await db.from('customers').select('id').eq('user_id',profile.user_id).maybeSingle();if(customer){const {data}=await db.from('customer_addresses').select('*').eq('customer_id',customer.id).order('created_at',{ascending:false});addresses=data||[];}}
 return <>
 <div className="page-head"><div><h1>Account Settings</h1><p className="muted">Update your own profile details and account information.</p></div><span className="badge">{ROLE_LABEL[profile.role_id]}</span></div>
 <section className="panel"><h2>Profile information</h2><p className="small muted">Your email address and assigned role are managed separately and cannot be changed here.</p>
 <div style={{display:'flex',gap:18,alignItems:'center',flexWrap:'wrap',margin:'16px 0'}}>{avatarUrl?<img src={avatarUrl} alt="Profile avatar" width="88" height="88" style={{borderRadius:'50%',objectFit:'cover'}}/>:<div style={{width:88,height:88,borderRadius:'50%',display:'grid',placeItems:'center',background:'#dbeafe',color:'#1d4ed8',fontSize:28,fontWeight:800}}>{(profile.full_name||email).slice(0,1).toUpperCase()}</div>}<div><strong>{profile.full_name||'Account holder'}</strong><div className="small muted">{email}</div><div className="small muted">{profile.branch_id||'Organization-wide access'}</div></div></div>
 <form action={updateProfile} className="form"><label className="field">Full name<input name="full_name" defaultValue={profile.full_name} required/></label><label className="field">Phone number<input name="phone" defaultValue={profile.phone||''} type="tel"/></label><div style={{gridColumn:'1/-1'}}><button className="btn" type="submit">Save profile</button></div></form>
 <form action={uploadAvatar} className="form" style={{marginTop:18}}><label className="field">Profile photo<input name="avatar" type="file" accept="image/png,image/jpeg,image/webp"/><span className="small muted">JPG, PNG, or WebP · maximum 2 MB.</span></label><div style={{alignSelf:'end'}}><button className="btn" type="submit">Upload photo</button></div></form>
 </section>
 <ChangePasswordForm/>
 {profile.role_id===ROLE.CUSTOMER&&<section className="panel"><h2>Delivery address book</h2><form action={addAddress} className="form">
 <label className="field">Address label<select name="label"><option>Home</option><option>Work</option><option>Other</option></select></label><label className="field">Recipient name<input name="recipient_name" required/></label><label className="field">Contact number<input name="address_phone" required type="tel"/></label><label className="field" style={{gridColumn:'1/-1'}}>Street / house / building<input name="address_line" required/></label><label className="field">Barangay<input name="barangay"/></label><label className="field">City / Municipality<input name="city" required/></label><label className="field">Province<input name="province" required defaultValue="Negros Occidental"/></label><label className="field">Postal code<input name="postal_code"/></label><div style={{gridColumn:'1/-1'}}><button className="btn" type="submit">Add delivery address</button></div></form>
 <h3 style={{marginTop:22}}>Saved addresses</h3>{!addresses.length?<div className="empty">No delivery addresses saved yet.</div>:addresses.map(a=><article key={a.id} className="stat-card" style={{marginTop:10}}><div className="page-head"><strong>{a.label} · {a.recipient_name}</strong><form action={deleteAddress}><input type="hidden" name="id" value={a.id}/><button className="btn" type="submit">Remove</button></form></div><div>{a.address_line}{a.barangay?', '+a.barangay:''}</div><div>{a.city}, {a.province} {a.postal_code||''}</div><div className="small muted">{a.phone}</div></article>)}</section>}
 </>;
}