import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';

const cats=['Running','Sneakers','Formal','Sandals','Boots'];
const brands=['Solemate','Stride','Nimbus','Terra','Oakline'];
const sizes=['US 5','US 6','US 7','US 8','US 9','US 10','US 11','US 12','US 13'];

async function createProduct(formData:FormData){
 'use server';
 const {profile}=await requireRoles([ROLE.MANAGER]);
 const db=await createClient();
 const name=String(formData.get('name')||'').trim();
 const category=String(formData.get('category')||'');
 const brand=String(formData.get('brand')||'');
 const gender=String(formData.get('gender')||'unisex');
 const description=String(formData.get('description')||'');
 const cost=Number(formData.get('cost_price')), retail=Number(formData.get('retail_price'));
 const selectedSizes=formData.getAll('sizes').map(String);
 const colors=String(formData.get('colors')||'').split(',').map(x=>x.trim()).filter(Boolean);
 const uniqueColors=[...new Map(colors.map(x=>[x.toLowerCase(),x])).values()];
 if(!name||!cats.includes(category)||!brands.includes(brand)||!['men','women','unisex','kids'].includes(gender)||!Number.isFinite(cost)||cost<0||!Number.isFinite(retail)||retail<=0||!selectedSizes.length||uniqueColors.length<3||uniqueColors.length>4) throw new Error('Complete the required details, select at least one size, and enter 3–4 unique colorways.');
 const {data:id,error}=await db.rpc('manager_create_product',{p_name:name,p_category:category,p_brand:brand,p_gender:gender,p_description:description,p_cost_price:cost,p_retail_price:retail,p_sizes:selectedSizes,p_colors:uniqueColors});
 if(error) throw new Error(error.message);
 const file=formData.get('image');
 if(file instanceof File&&file.size){
  if(file.size>5242880||!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Image must be JPG, PNG, or WebP and no larger than 5 MB.');
  const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';
  const path=id+'/'+crypto.randomUUID()+'.'+ext;
  const {error:up}=await db.storage.from('product-images').upload(path,new Uint8Array(await file.arrayBuffer()),{contentType:file.type,upsert:false});
  if(up) throw new Error('Product created, but image upload failed: '+up.message);
  const {error:im}=await db.from('product_images').insert({product_id:id,storage_path:path,alt_text:name,is_primary:true,uploaded_by:profile.user_id});
  if(im) throw new Error('Product created, but image record failed: '+im.message);
 }
 revalidatePath('/app/products');revalidatePath('/shop');
}
async function uploadColorwayImage(formData:FormData){
 'use server';
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF]);
 const db=await createClient();
 const productId=String(formData.get('product_id')||'');
 const colorwayId=String(formData.get('colorway_id')||'');
 const colorName=String(formData.get('color_name')||'').trim();
 const file=formData.get('image');
 if(!productId||!colorwayId||!(file instanceof File)||!file.size) throw new Error('Choose an image for this colorway.');
 if(file.size>5242880||!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Image must be JPG, PNG, or WebP and no larger than 5 MB.');
 const {data:colorway,error:colorError}=await db.from('product_colorways').select('id,product_id,color_name').eq('id',colorwayId).eq('product_id',productId).maybeSingle();
 if(colorError||!colorway) throw new Error('The selected colorway could not be verified.');
 const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';
 const path=productId+'/colorways/'+colorwayId+'/'+crypto.randomUUID()+'.'+ext;
 const {error:uploadError}=await db.storage.from('product-images').upload(path,new Uint8Array(await file.arrayBuffer()),{contentType:file.type,upsert:false});
 if(uploadError) throw new Error('Image upload failed: '+uploadError.message);
 const {error:insertError}=await db.from('product_images').insert({product_id:productId,colorway_id:colorwayId,storage_path:path,alt_text:colorName,is_primary:false,uploaded_by:profile.user_id});
 if(insertError){await db.storage.from('product-images').remove([path]);throw new Error('Image record could not be saved: '+insertError.message);}
 revalidatePath('/app/products');revalidatePath('/shop');
}
async function replaceColorwayImage(formData:FormData){
 'use server';
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF]);
 const db=await createClient();
 const imageId=String(formData.get('image_id')||'');
 const productId=String(formData.get('product_id')||'');
 const colorwayId=String(formData.get('colorway_id')||'');
 const colorName=String(formData.get('color_name')||'').trim();
 const file=formData.get('image');
 if(!imageId||!productId||!colorwayId||!(file instanceof File)||!file.size) throw new Error('Choose a replacement image.');
 if(file.size>5242880||!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Image must be JPG, PNG, or WebP and no larger than 5 MB.');
 const {data:old,error:oldError}=await db.from('product_images').select('id,storage_path').eq('id',imageId).eq('product_id',productId).eq('colorway_id',colorwayId).maybeSingle();
 if(oldError||!old) throw new Error('The image could not be verified.');
 const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';
 const path=productId+'/colorways/'+colorwayId+'/'+crypto.randomUUID()+'.'+ext;
 const {error:uploadError}=await db.storage.from('product-images').upload(path,new Uint8Array(await file.arrayBuffer()),{contentType:file.type,upsert:false});
 if(uploadError) throw new Error('Replacement upload failed: '+uploadError.message);
 const {error:updateError}=await db.from('product_images').update({storage_path:path,alt_text:colorName,uploaded_by:profile.user_id}).eq('id',imageId);
 if(updateError){await db.storage.from('product-images').remove([path]);throw new Error('Could not update image record: '+updateError.message);}
 await db.storage.from('product-images').remove([old.storage_path]);
 revalidatePath('/app/products');revalidatePath('/shop');
}
async function removeColorwayImage(formData:FormData){
 'use server';
 await requireRoles([ROLE.MANAGER,ROLE.STAFF]);
 const db=await createClient();
 const imageId=String(formData.get('image_id')||'');
 const productId=String(formData.get('product_id')||'');
 const colorwayId=String(formData.get('colorway_id')||'');
 if(!imageId||!productId||!colorwayId) throw new Error('Invalid image selection.');
 const {data:old,error:oldError}=await db.from('product_images').select('id,storage_path').eq('id',imageId).eq('product_id',productId).eq('colorway_id',colorwayId).maybeSingle();
 if(oldError||!old) throw new Error('The image could not be verified.');
 const {error:deleteError}=await db.from('product_images').delete().eq('id',imageId);
 if(deleteError) throw new Error('Could not remove image record: '+deleteError.message);
 const {error:storageError}=await db.storage.from('product-images').remove([old.storage_path]);
 if(storageError) throw new Error('Image record removed, but storage cleanup failed: '+storageError.message);
 revalidatePath('/app/products');revalidatePath('/shop');
}
async function setStatus(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER]);
 const id=String(formData.get('id')||''),status=String(formData.get('status')||'');
 if(!id||!['active','inactive'].includes(status)) throw new Error('Invalid product status.');
 const db=await createClient();const {error}=await db.from('products').update({status,updated_at:new Date().toISOString()}).eq('id',id);
 if(error) throw new Error(error.message);revalidatePath('/app/products');revalidatePath('/shop');
}
export const dynamic='force-dynamic';
export default async function ProductsPage(){
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF]);const db=await createClient();
 const manager=profile.role_id===ROLE.MANAGER;
 const [{data,error},{data:images},{data:colorways}]=await Promise.all([
  db.from('products').select('id,name,brand,category,gender,description,cost_price,retail_price,status,created_at').order('created_at',{ascending:false}).limit(200),
  db.from('product_images').select('id,product_id,colorway_id,storage_path,is_primary').order('is_primary',{ascending:false}).order('created_at',{ascending:false}),
  db.from('product_colorways').select('id,product_id,color_name,color_hex').order('color_name')
 ]);
 const publicUrl=(path:string)=>db.storage.from('product-images').getPublicUrl(path).data.publicUrl;
 const imgMap=new Map<string,string>();for(const x of images||[])if(!x.colorway_id&&!imgMap.has(x.product_id))imgMap.set(x.product_id,publicUrl(x.storage_path));
 const colorImageMap=new Map<string,string[]>();for(const x of images||[])if(x.colorway_id){const list=colorImageMap.get(x.colorway_id)||[];list.push(publicUrl(x.storage_path));colorImageMap.set(x.colorway_id,list);}
 const colorMap=new Map<string,typeof colorways>();for(const c of colorways||[]){const list=colorMap.get(c.product_id)||[];list.push(c);colorMap.set(c.product_id,list);}
 return <>
 <div className="page-head"><div><h1>Product Catalog</h1><p className="muted">Manage footwear models and upload a separate photo for each colorway.</p></div><span className="badge">{manager?'Manager controls':'Staff · Product image editing'}</span></div>
 {manager&&<section className="panel"><h2>Add footwear model</h2><p className="muted small">Creates a product ID automatically and saves the model, sizes, and colorways in Supabase.</p>
 <form action={createProduct} className="form" encType="multipart/form-data">
 <label className="field">Model name<input name="name" required maxLength={120}/></label>
 <label className="field">Category<select name="category">{cats.map(x=><option key={x}>{x}</option>)}</select></label>
 <label className="field">Brand<select name="brand">{brands.map(x=><option key={x}>{x}</option>)}</select></label>
 <label className="field">Gender<select name="gender"><option value="unisex">Unisex</option><option value="men">Men</option><option value="women">Women</option><option value="kids">Kids</option></select></label>
 <label className="field">Cost price (₱)<input name="cost_price" type="number" min="0" step=".01" defaultValue="0" required/></label>
 <label className="field">Retail price (₱)<input name="retail_price" type="number" min=".01" step=".01" required/></label>
 <label className="field" style={{gridColumn:'1/-1'}}>Description<textarea name="description" rows={2}/></label>
 <fieldset style={{gridColumn:'1/-1',border:'1px solid var(--line)',borderRadius:10,padding:12}}><legend>Available sizes *</legend><div style={{display:'flex',flexWrap:'wrap',gap:12}}>{sizes.map(x=><label key={x} style={{display:'flex',gap:5,alignItems:'center'}}><input type="checkbox" name="sizes" value={x}/>{x}</label>)}</div></fieldset>
 <label className="field" style={{gridColumn:'1/-1'}}>Colorways *<input name="colors" required placeholder="Cobalt/Black, Triple White, Sandstone"/><span className="small muted">Enter 3 or 4 unique color names separated by commas.</span></label>
 <label className="field" style={{gridColumn:'1/-1'}}>Main product photo (optional)<input name="image" type="file" accept="image/png,image/jpeg,image/webp"/><span className="small muted">JPG, PNG, WebP · maximum 5 MB. Upload individual colorway photos after creating the model.</span></label>
 <div style={{gridColumn:'1/-1'}}><button className="btn" type="submit">Save footwear model</button></div></form></section>}
 <section className="panel"><div className="page-head"><div><h2>Footwear models</h2><p className="muted small">Choose a colorway below to add its own product photo.</p></div><strong>{data?.length||0} products</strong></div>
 {error?<p className="error">{error.message}</p>:!data?.length?<div className="empty">No products have been added yet.</div>:<div className="table-wrap"><table><thead><tr><th>Photo</th><th>Product ID / Model</th><th>Brand / Category</th><th>Colorway photos</th><th>Gender</th>{manager&&<><th>Cost</th><th>Retail</th><th>Status</th><th>Update</th></>}</tr></thead><tbody>{data.map(p=><tr key={p.id}>
 <td>{imgMap.has(p.id)?<img src={imgMap.get(p.id)} alt={p.name} width="52" height="52" style={{objectFit:'cover',borderRadius:8}}/>:'—'}</td>
 <td><strong>{p.name}</strong><div className="small muted">{p.id}</div><div className="small muted">{p.description||''}</div></td>
 <td>{p.brand}<div className="small muted">{p.category}</div></td>
 <td>
 <div style={{display:'grid',gap:10,minWidth:250,maxWidth:360}}>
 {(colorMap.get(p.id)||[]).map(c=>{
  const colorImages=(images||[]).filter(x=>x.colorway_id===c.id);
  return <div key={c.id} style={{border:'1px solid var(--line)',borderRadius:10,padding:10,display:'grid',gridTemplateColumns:'minmax(0,1fr) auto',gap:12,alignItems:'center'}}>
   <div style={{minWidth:0}}>
    <strong>{c.color_name}</strong>
    {colorImages.length>0?<div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:8}}>{colorImages.map(x=><img key={x.id} src={publicUrl(x.storage_path)} alt={c.color_name} width="76" height="76" style={{objectFit:'cover',borderRadius:8,border:'1px solid var(--line)'}}/>)}</div>:<div className="small muted" style={{marginTop:5}}>No photo uploaded</div>}
   </div>
   {colorImages.length>0?<div style={{display:'grid',gap:6,minWidth:150}}>
    {colorImages.map(x=><div key={x.id} style={{display:'grid',gap:6}}>
     <form action={replaceColorwayImage} encType="multipart/form-data" style={{display:'grid',gap:6}}>
      <input type="hidden" name="image_id" value={x.id}/><input type="hidden" name="product_id" value={p.id}/><input type="hidden" name="colorway_id" value={c.id}/><input type="hidden" name="color_name" value={c.color_name}/>
      <input name="image" type="file" accept="image/png,image/jpeg,image/webp" required style={{width:'100%',fontSize:11}}/>
      <button type="submit" style={{border:'1px solid var(--line)',background:'transparent',borderRadius:8,padding:'8px 12px',fontWeight:600,cursor:'pointer'}}>Replace</button>
     </form>
     <form action={removeColorwayImage}>
      <input type="hidden" name="image_id" value={x.id}/><input type="hidden" name="product_id" value={p.id}/><input type="hidden" name="colorway_id" value={c.id}/>
      <button type="submit" style={{width:'100%',border:'1px solid #fecaca',background:'transparent',color:'#dc2626',borderRadius:8,padding:'8px 12px',fontWeight:600,cursor:'pointer'}}>Delete</button>
     </form>
    </div>)}
   </div>:<form action={uploadColorwayImage} encType="multipart/form-data" style={{display:'grid',gap:6,minWidth:150}}>
    <input type="hidden" name="product_id" value={p.id}/><input type="hidden" name="colorway_id" value={c.id}/><input type="hidden" name="color_name" value={c.color_name}/>
    <input name="image" type="file" accept="image/png,image/jpeg,image/webp" required style={{width:'100%',fontSize:11}}/>
    <button type="submit" style={{border:'1px solid var(--line)',background:'transparent',borderRadius:8,padding:'8px 12px',fontWeight:600,cursor:'pointer'}}>Upload</button>
   </form>}
  </div>;
 })}
 </div>
 <span className="small muted">{(colorMap.get(p.id)||[]).length} colorways</span>
 </td>
 <td>{p.gender}</td>
 {manager&&<><td>₱{Number(p.cost_price).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td>₱{Number(p.retail_price).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td><span className="badge">{p.status}</span></td><td><form action={setStatus} style={{display:'flex',gap:5}}><input type="hidden" name="id" value={p.id}/><select name="status" defaultValue={p.status}><option value="active">Active</option><option value="inactive">Inactive</option></select><button className="btn" type="submit">Save</button></form></td></>}
 </tr>)}</tbody></table></div>}
 </section></>;
}
