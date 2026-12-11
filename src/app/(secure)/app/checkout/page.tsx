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
 const {data:addresses}=customer?await db.from('customer_addresses').select('id,label,recipient_name,address_line,barangay,city,province,phone,is_default').eq('customer_id',customer.id).order('is_default',{ascending:false}):{data:[]};
 return <><div className="page-head"><div><h1>Secure Checkout</h1><p className="muted">Choose your delivery address and E-wallet provider.</p></div><Link className="btn" href="/app/cart">Back to cart</Link></div>
 {!addresses?.length?<section className="panel"><p>No saved delivery address found.</p><p className="small muted">Add a delivery address in your account before checking out.</p><Link className="btn" href="/app/account">Manage account</Link></section>:<CheckoutForm addresses={addresses}/>}
 </>;
}
