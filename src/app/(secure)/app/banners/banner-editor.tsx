'use client';
import {useState} from 'react';
import {createClient} from '@/lib/supabase/client';
import {IMAGE_BUCKET,VIDEO_BUCKET,parseBanner,isPublishable,type Banner} from '@/lib/banner';
import BannerMedia from '@/components/banner-media';
const IMAGE_LIMIT=500000,VIDEO_LIMIT=5000000;
async function optimizedImage(file:File):Promise<Blob>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Choose a JPEG, PNG or WebP image.');
 if(file.size>20*1024*1024)throw new Error('Source image is too large to process safely.');
 if(file.size<=IMAGE_LIMIT)return file;
 const bitmap=await createImageBitmap(file);
 try{const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Image compression unavailable.');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);for(const quality of [.85,.7,.55,.4]){const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/webp',quality));if(blob&&blob.size<=IMAGE_LIMIT)return blob;}throw new Error('Compress the image below 500 KB and retry.');}finally{bitmap.close();}
}
export default function BannerEditor({initial,published}:{initial:Banner;published:Banner|null}){
 const [draft,setDraft]=useState(initial),[live,setLive]=useState(published),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const db=createClient();
 const url=(bucket:string,path:string)=>path?db.storage.from(bucket).getPublicUrl(path).data.publicUrl:'';
 const update=(patch:Partial<Banner>)=>setDraft(b=>({...b,...patch}));
 async function storeMedia(file:File,target:'images'|'poster'|'video'){

   const video=target==='video';
   if(video&&(file.type!=='video/mp4'||file.size>VIDEO_LIMIT))throw new Error('Choose an MP4 video no larger than 5 MB.');
   const blob=video?file:await optimizedImage(file);
   const ext=video?'mp4':blob.type==='image/webp'?'webp':blob.type==='image/png'?'png':'jpg';
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join('');
   const name=digest+'.'+ext,path='ORG-002/'+name,bucket=video?VIDEO_BUCKET:IMAGE_BUCKET;
   const {data:existing,error:listError}=await db.storage.from(bucket).list('ORG-002',{search:name,limit:10});
   if(listError)throw listError;
   if(!existing?.some(x=>x.name===name)){
    setMessage('Uploading optimized media…');
    const {error}=await db.storage.from(bucket).upload(path,blob,{contentType:blob.type,cacheControl:'86400',upsert:false});
    if(error)throw error;
   }
   return path;
 }
 async function upload(file:File,target:'images'|'poster'|'video'){
  setBusy(true);setMessage('Preparing media…');
  try{
   const path=await storeMedia(file,target);
   setDraft(b=>target==='images'?{...b,images:b.mode==='image'?[path]:[...new Set([...b.images,path])].slice(0,5)}:{...b,[target]:path});
   setMessage('Media ready. Save a draft or publish.');
  }catch(e){setMessage(e instanceof Error?e.message:String((e as {message?:string})?.message||'Upload failed.'));}finally{setBusy(false);}
 }
 async function useSample(){
  setBusy(true);setMessage('Preparing sample banner…');
  try{
   const response=await fetch('/banner-samples/solemate.mp4');
   if(!response.ok)throw new Error('Sample video unavailable.');
   const blob=await response.blob();
   if(blob.size!==7749)throw new Error('Sample video size does not match.');
   const image=new Image();
   image.src='/banner-samples/solemate-poster.svg';
   await image.decode();
   const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
   const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Poster preparation failed.');
   ctx.drawImage(image,0,0,1280,720);
   const poster=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));
   if(!poster)throw new Error('Poster preparation failed.');
   const videoPath=await storeMedia(new File([blob],'solemate.mp4',{type:'video/mp4'}),'video');
   const posterPath=await storeMedia(new File([poster],'solemate-poster.jpg',{type:'image/jpeg'}),'poster');
   setDraft(b=>({...b,mode:'video',video:videoPath,poster:posterPath,headline:'Every Step. Every Style.',description:'Discover your next everyday pair.',cta:'Shop footwear'}));
   setMessage('Sample media uploaded. Preview and save a draft, or publish when authorized.');
  }catch(e){setMessage(String((e as {message?:string})?.message||'Sample upload failed.'));}finally{setBusy(false);}
 }
 async function save(slot:'draft'|'published',deactivate=false){
  setBusy(true);setMessage('');
  try{const config=parseBanner({...draft,active:!deactivate});if(!config||(slot==='published'&&!isPublishable(config)))throw new Error('Select the required media before publishing. Video requires a poster; slideshow requires at least two images.');
   const {error}=await db.from('solemate_banners').upsert({org_id:'ORG-002',slot,config},{onConflict:'org_id,slot'});
   if(error)throw error;
   if(slot==='published')setLive(config);setMessage(slot==='draft'?'Draft saved.':deactivate?'Banner deactivated.':'Banner published.');
  }catch(e){setMessage(String((e as {message?:string})?.message||'Save failed.'));}finally{setBusy(false);}
 }
 return <><section className="panel" style={{marginBottom:16}}><h2>SOLEMATE sample video</h2><p className="muted">15-second silent brand motion-graphics test clip. This lightweight sample is for playback and upload testing, not a product commercial with actual product photography.</p><video src="/banner-samples/solemate.mp4" poster="/banner-samples/solemate-poster.svg" controls playsInline preload="none" style={{width:'100%',maxWidth:640,aspectRatio:'16/9',background:'#101d35',borderRadius:12}}/><div className="data-nav"><button type="button" className="btn" disabled={busy} onClick={()=>void useSample()}>Use sample in editor</button><a className="btn" href="/banner-samples/solemate.mp4" download="SOLEMATE-sample.mp4">Download MP4</a></div><p className="small muted">Using the sample uploads public marketing media and changes only the unsaved editor draft. Publishing is a separate action and may affect any storefront connected to this database.</p></section><section className="panel"><p className="small muted">Marketing media only. Images up to 500 KB, MP4 videos up to 5 MB. Uploaded media URLs are public, even before publishing. Do not upload private material.</p><label className="field">Media mode<select disabled={busy} value={draft.mode} onChange={e=>update({mode:e.target.value as Banner['mode']})}><option value="image">Image</option><option value="video">Video</option><option value="slideshow">Slideshow</option></select></label>
 <label className="field">Headline<input maxLength={100} value={draft.headline} onChange={e=>update({headline:e.target.value})}/></label><label className="field">Description<textarea maxLength={250} value={draft.description} onChange={e=>update({description:e.target.value})}/></label><label className="field">Shop button label<input maxLength={35} value={draft.cta} onChange={e=>update({cta:e.target.value})}/></label>
 {draft.mode==='video'?<><label className="field">MP4 video<input type="file" disabled={busy} accept="video/mp4" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f,'video');}}/></label><label className="field">Poster image<input type="file" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f,'poster');}}/></label></>:<><label className="field">Add banner image<input type="file" disabled={busy||(draft.mode==='slideshow'&&draft.images.length>=5)} accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f,'images');}}/></label>{draft.images.map((path,i)=><div key={path}>Image {i+1} <button type="button" className="btn" disabled={busy} onClick={()=>update({images:draft.images.filter(x=>x!==path)})}>Remove from banner</button></div>)}</>}
 <p role="status">{message}</p><div className="data-nav"><button className="btn" disabled={busy} onClick={()=>void save('draft')}>Save draft</button><button className="btn" disabled={busy} onClick={()=>void save('published')}>Publish</button><button className="btn" disabled={busy||!live?.active} onClick={()=>void save('published',true)}>Deactivate</button></div><p className="small muted">Published status: {live?.active?'Active':'Inactive'}</p></section>
 <section className="panel"><h2>Preview</h2><div className="shop-hero"><div><h1>{draft.headline}</h1><p>{draft.description}</p>{draft.cta&&<span className="btn">{draft.cta}</span>}</div><div className="shop-hero-visual"><BannerMedia key={JSON.stringify([draft.mode,draft.images,draft.video,draft.poster])} mode={draft.mode} images={draft.images.map(p=>url(IMAGE_BUCKET,p))} video={url(VIDEO_BUCKET,draft.video)} poster={url(IMAGE_BUCKET,draft.poster)} label={draft.headline||'Promotional media'}/></div></div></section></>;
}
