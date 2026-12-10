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
 if(!name||!cats.includes(category)||!brands.includes(brand)||!['men','women','unisex','kids'].includes(gender)||!Number.isFinite(cost)||cost<0||!Number.isFinite(retail)||retail<=0||!selectedSizes.length||colors.length<3||colors.length>4||new Set(colors.map(x=>x.toLowerCase())).size!==colors.length) throw new Error('Complete the required details, select at least one size, and enter 3–4 unique colorways.');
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
async function setStatus(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER]);
 const id=String(formData.get('id')||''),status=String(formData.get('status')||'');
 if(!id||!['active','inactive','archived'].includes(status)) throw new Error('Invalid product status.');
 const db=await createClient();const {error}=await db.from('products').update({status,updated_at:new Date().toISOString()}).eq('id',id);
 if(error) throw new Error(error.message);revalidatePath('/app/products');revalidatePath('/shop');
}
export const dynamic='force-dynamic';
export default async function ProductsPage(){
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF]);const db=await createClient();
 const [{data,error},{data:images},{data:colorways}]=await Promise.all([db.from('products').select('id,name,brand,category,gender,description,cost_price,retail_price,status,created_at').order('created_at',{ascending:false}).limit(200),db.from('product_images').select('product_id,storage_path,is_primary').order('is_primary',{ascending:false}),db.from('product_colorways').select('product_id,color_name').order('color_name')]);
 const imgMap=new Map<string,string>();for(const x of images||[])if(!imgMap.has(x.product_id))imgMap.set(x.product_id,db.storage.from('product-images').getPublicUrl(x.storage_path).data.publicUrl);
 const colorMap=new Map<string,string[]>();for(const c of colorways||[]){const list=colorMap.get(c.product_id)||[];list.push(c.color_name);colorMap.set(c.product_id,list);}
 const manager=profile.role_id===ROLE.MANAGER;
 return <>
 <div className="page-head"><div><h1>Product Catalog</h1><p className="muted">Footwear models, pricing, sizes, colorways, and catalog visibility.</p></div><span className="badge">{manager?'Manager controls':'Staff view'}</span></div>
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
 <label className="field" style={{gridColumn:'1/-1'}}>Colorways *<input name="colors" required placeholder="Cobalt/Black, Triple White, Sandstone"/><span className="small muted">Enter 3 or 4 unique color names separated by commas. Example: Cobalt/Black, Triple White, Sandstone, Graphite.</span></label>
 <label className="field" style={{gridColumn:'1/-1'}}>Product photo (optional)<input name="image" type="file" accept="image/png,image/jpeg,image/webp"/><span className="small muted">JPG, PNG, WebP · maximum 5 MB.</span></label>
 <div style={{gridColumn:'1/-1'}}><button className="btn" type="submit">Save footwear model</button></div></form></section>}
 <section className="panel"><div className="page-head"><div><h2>Footwear models</h2><p className="muted small">Live catalog records from Supabase.</p></div><strong>{data?.length||0} products</strong></div>
 {error?<p className="error">{error.message}</p>:!data?.length?<div className="empty">{manager?'Add your first footwear model using the form above.':'No products have been added yet. Ask your Manager to populate the catalog.'}</div>:<div className="table-wrap"><table><thead><tr><th>Photo</th><th>Product ID</th><th>Model</th><th>Brand</th><th>Category</th><th>Colorways</th><th>Gender</th><th>Available colorways</th><th>Cost</th><th>Retail</th><th>Status</th>{manager&&<th>Update</th>}</tr></thead><tbody>{data.map(p=><tr key={p.id}><td>{imgMap.has(p.id)?<img src={imgMap.get(p.id)} alt={p.name} width="48" height="48" style={{objectFit:'cover',borderRadius:8}}/>:'—'}</td><td>{p.id}</td><td><strong>{p.name}</strong><div className="small muted">{p.description||''}</div></td><td>{p.brand}</td><td>{p.category}</td><td><div style={{display:'flex',flexWrap:'wrap',gap:4}}>{(colorMap.get(p.id)||[]).map(c=><span key={c} className="badge">{c}</span>)}</div><span className="small muted">{(colorMap.get(p.id)||[]).length} colorways</span></td><td>{p.gender}</td><td><div style={{display:'flex',flexWrap:'wrap',gap:5,maxWidth:280}}>{(colorMap.get(p.id)||[]).map((c:any)=><span key={c.color_name} className="badge" title={c.color_hex||c.color_name}>{c.color_name}</span>)}</div><div className="small muted">{(colorMap.get(p.id)||[]).length} colorways</div></td><td>₱{Number(p.cost_price).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td>₱{Number(p.retail_price).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td><span className="badge">{p.status}</span></td>{manager&&<td><form action={setStatus} style={{display:'flex',gap:5}}><input type="hidden" name="id" value={p.id}/><select name="status" defaultValue={p.status}><option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option></select><button className="btn" type="submit">Save</button></form></td>}</tr>)}</tbody></table></div>}
 </section></>;
}