import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
import {EMPTY_BANNER,parseBanner} from '@/lib/banner';
import BannerLocalPreview from './banner-local-preview';
import BannerEditor from './banner-editor';
export const dynamic='force-dynamic';
export default async function BannerPage(){
 const {profile}=await requireRoles([ROLE.MANAGER]);
 if(profile.org_id!=='ORG-002')return <p className="error">Banner management is not available for this organization.</p>;
 const db=await createClient();
 const {data,error}=await db.from('solemate_banners').select('slot,config').eq('org_id',profile.org_id);
 return <><div className="page-head"><div><h1>Banner Management</h1><p className="muted">Manage SOLEMATE storefront advertising without a website redeployment.</p></div></div>{error?<BannerLocalPreview/>:<BannerEditor initial={parseBanner(data?.find(x=>x.slot==='draft')?.config)||parseBanner(data?.find(x=>x.slot==='published')?.config)||EMPTY_BANNER} published={parseBanner(data?.find(x=>x.slot==='published')?.config)}/>}</>;
}
