'use client';
import {useState} from 'react';
type Address={id:string;label:string;recipient_name:string;address_line:string;barangay:string|null;city:string;province:string;phone:string};
export default function CheckoutForm({addresses}:{addresses:Address[]}){
 const [address,setAddress]=useState(addresses.find(a=>a.id)?.id||'');
 const [method,setMethod]=useState<'e_wallet'|'cod'>('e_wallet');
 const [provider,setProvider]=useState('GCash');
 const [loading,setLoading]=useState(false),[error,setError]=useState('');
 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setError('');if(!address){setError('Please select a delivery address.');return;}
  setLoading(true);
  try{
   const response=await fetch('/api/payments/paymongo/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({address_id:address,payment_method:method,provider})});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'Unable to place your order.');
   if(method==='cod'){window.location.assign(data.redirect_url||'/app/orders?cod=placed');return;}
   if(!data.checkout_url)throw new Error('PayMongo did not return a checkout link.');
   window.location.assign(data.checkout_url);
  }catch(err){setError(err instanceof Error?err.message:'Unable to start checkout.');setLoading(false);}
 }
 return <form className="panel form" onSubmit={submit}>
  <label className="field" style={{gridColumn:'1/-1'}}>Delivery address<select value={address} onChange={e=>setAddress(e.target.value)} required><option value="">Select address</option>{addresses.map(a=><option key={a.id} value={a.id}>{a.label||'Address'} · {a.recipient_name} · {a.address_line}, {a.city}</option>)}</select></label>
  <label className="field" style={{gridColumn:'1/-1'}}>Payment method<select value={method} onChange={e=>setMethod(e.target.value as 'e_wallet'|'cod')}><option value="e_wallet">E-Wallet</option><option value="cod">Cash on Delivery (COD)</option></select></label>
  {method==='e_wallet'?<label className="field" style={{gridColumn:'1/-1'}}>E-wallet provider<select value={provider} onChange={e=>setProvider(e.target.value)}><option>GCash</option><option>Maya</option><option>GrabPay</option><option>ShopeePay</option></select></label>:<p className="small muted" style={{gridColumn:'1/-1'}}>Pay in cash when your delivery arrives. COD remains unpaid until the store records cash collection after delivery. COD is available for delivery orders only.</p>}
  {error&&<p className="error" style={{gridColumn:'1/-1'}}>{error}</p>}
  <div style={{gridColumn:'1/-1'}}><button className="btn block" type="submit" disabled={loading||!addresses.length}>{loading?'Processing…':method==='cod'?'Place COD order':'Continue to PayMongo'}</button></div>
  {method==='e_wallet'&&<p className="small muted" style={{gridColumn:'1/-1'}}>Payment remains Pending until PayMongo sends a valid signed webhook. Returning to this site does not confirm payment.</p>}
 </form>;
}
