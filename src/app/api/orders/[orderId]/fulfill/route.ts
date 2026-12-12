import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@/lib/supabase/server';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function POST(req:NextRequest,{params}:{params:Promise<{orderId:string}>}){
 const {orderId}=await params;
 let body:{next_stage?:string};
 try{body=await req.json();}catch{return NextResponse.json({error:'Invalid request.'},{status:400});}
 const nextStage=String(body.next_stage||'');
 if(!['Confirmed','Packed','Delivered'].includes(nextStage))return NextResponse.json({error:'Choose Confirmed, Packed, or Delivered.'},{status:400});

 const db=await createClient();
 const {data:{user},error:userError}=await db.auth.getUser();
 if(userError||!user)return NextResponse.json({error:'Please sign in again.'},{status:401});
 const {data:profile}=await db.from('profiles').select('role_id').eq('user_id',user.id).maybeSingle();
 if(!profile||!['ROL-002','ROL-003'].includes(profile.role_id))return NextResponse.json({error:'Staff or Manager access required.'},{status:403});

 const {error}=await db.rpc('staff_fulfill_online_order',{p_order_id:orderId,p_next_stage:nextStage});
 if(error)return NextResponse.json({error:error.message},{status:400});
 return NextResponse.json({ok:true,order_id:orderId,fulfillment_status:nextStage,status:nextStage==='Delivered'?'Completed':'Pending'});
}
