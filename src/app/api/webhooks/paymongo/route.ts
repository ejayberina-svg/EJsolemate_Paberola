import {createHmac,timingSafeEqual} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {NextRequest,NextResponse} from 'next/server';

export const runtime='nodejs';
export const dynamic='force-dynamic';

function signatureParts(header:string){
  return Object.fromEntries(header.split(',').map((part)=>{const [k,...v]=part.trim().split('=');return [k,v.join('=')];}));
}
function safeEqualHex(a:string,b:string){
  if(!/^[a-f0-9]{64}$/i.test(a)||!/^[a-f0-9]{64}$/i.test(b))return false;
  return timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
}
export async function POST(req:NextRequest){
  const secret=process.env.PAYMONGO_WEBHOOK_SECRET;
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!secret||!url||!serviceKey)return NextResponse.json({error:'Webhook is not configured.'},{status:503});
  const raw=await req.text();
  const header=req.headers.get('Paymongo-Signature')||'';
  const parts=signatureParts(header);
  const timestamp=Number(parts.t);
  if(!Number.isFinite(timestamp)||Math.abs(Date.now()/1000-timestamp)>300)return NextResponse.json({error:'Invalid or expired signature timestamp.'},{status:401});
  const payload=JSON.parse(raw);
  const livemode=Boolean(payload?.data?.attributes?.livemode ?? payload?.data?.attributes?.data?.attributes?.livemode);
  const supplied=livemode?parts.li:parts.te;
  const expected=createHmac('sha256',secret).update(String(parts.t)+'.'+raw,'utf8').digest('hex');
  if(!supplied||!safeEqualHex(expected,supplied))return NextResponse.json({error:'Invalid webhook signature.'},{status:401});

  const event=payload?.data?.attributes||payload?.data||{};
  const eventType=String(event.type||event.attributes?.type||'');
  const resource=event.data||event.attributes?.data||{};
  const attrs=resource.attributes||{};
  const metadata=attrs.metadata||event.metadata||{};
  const eventId=String(payload?.data?.id||event.id||'');
  const orderReference=String(metadata.order_id||attrs.reference_number||'');
  const resourceId=String(resource.id||'');
  const paymentId=String(attrs.payment_intent?.id||attrs.payments?.[0]?.id||'');
  const allowed=new Set(['checkout_session.payment.paid','payment.paid','checkout_session.payment.expired','payment.failed','payment.expired']);
  if(!allowed.has(eventType))return NextResponse.json({received:true,ignored:true});
  if(!eventId||!orderReference)return NextResponse.json({error:'Missing event ID or order reference.'},{status:400});

  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const orderQuery= /^[0-9a-f-]{36}$/i.test(orderReference)
    ? admin.from('orders').select('id').eq('id',orderReference)
    : admin.from('orders').select('id').eq('order_number',orderReference);
  const {data:order,error:orderError}=await orderQuery.maybeSingle();
  if(orderError||!order)return NextResponse.json({error:'Matching order was not found.'},{status:404});
  const {data:payment,error:lookupError}=await admin.from('payments').select('id,order_id').eq('order_id',order.id).order('created_at',{ascending:false}).limit(1).maybeSingle();
  if(lookupError||!payment)return NextResponse.json({error:'Matching payment record was not found.'},{status:404});
  const {error:updateError}=await admin.from('payments').update({provider_payment_id:paymentId||resourceId,updated_at:new Date().toISOString()}).eq('id',payment.id);
  if(updateError)return NextResponse.json({error:'Could not link provider payment.'},{status:500});
  const {data,error:resultError}=await admin.rpc('process_paymongo_webhook',{
    p_order_id:payment.order_id,p_event_type:eventType,p_event_id:eventId,p_payload:payload
  });
  if(resultError)return NextResponse.json({error:resultError.message},{status:500});
  return NextResponse.json({received:true,result:data});
}
