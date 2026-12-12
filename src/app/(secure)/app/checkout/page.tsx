import Link from 'next/link';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
import CheckoutForm from './checkout-form';

export const dynamic='force-dynamic';

export default async function CheckoutPage(){
 const {profile}=await requireRoles([ROLE.CUSTOMER]);
 const db=await createClient();
 const {data:customer}=await db.from('customers').select('id').eq('user_id',profile.user_id).maybeSingle();
 const [{data:addresses},{data:branches}]=await Promise.all([
  customer?db.from('customer_addresses').select('id,label,recipient_name,address_line,barangay,city,province,phone,is_default').eq('customer_id',customer.id).order('is_default',{ascending:false}):Promise.resolve({data:[] as any[]}),
  db.from('branches').select('branch_id,branch_name').eq('org_id',profile.org_id).eq('status','active').order('branch_name')
 ]);
 return <><div className="page-head"><div><h1>Checkout</h1><p className="muted">Choose delivery or pickup and a supported direct payment mode.</p></div><Link className="btn" href="/app/cart">Back to cart</Link></div>
 <CheckoutForm addresses={addresses||[]} branches={branches||[]}/></>;
}
