import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@/lib/supabase/server';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function POST(_req:NextRequest,{params}:{params:Promise<{orderId:string}>}){
 const {orderId}=await params;
 const db=await createClient();
 const {data:{user},error:userError}=await db.auth.getUser();
 if(userError||!user)return NextResponse.json({error:'Please sign in again.'},{status:401});

 const {data:profile}=await db.from('profiles').select('role_id').eq('user_id',user.id).maybeSingle();
 if(!profile||profile.role_id!=='ROL-006')return NextResponse.json({error:'Customer access required.'},{status:403});

 const {error}=await db.rpc('customer_confirm_order_received',{p_order_id:orderId});
 if(error)return NextResponse.json({error:error.message},{status:400});
 return NextResponse.json({ok:true,order_id:orderId,fulfillment_status:'completed'});
}
