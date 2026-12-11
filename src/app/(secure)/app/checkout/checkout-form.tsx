'use client';
import {useState} from 'react';
type Address={id:string;label:string;recipient_name:string;address_line:string;barangay:string|null;city:string;province:string;phone:string};
export default function CheckoutForm({addresses}:{addresses:Address[]}){
 const [address,setAddress]=useState(addresses.find(a=>a.id)?.id||'');
 const [provider,setProvider]=useState('GCash');
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setError('');
  if(!address){setError('Please select a delivery address.');return;}
  setLoading(true);
  try{
   const response=await fetch('/api/payments/paymongo/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({address_id:address,provider})});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||'Unable to start checkout.');
   window.location.assign(data.checkout_url);
  }catch(err){setError(err instanceof Error?err.message:'Unable to start checkout.');setLoading(false);}
 }
 return <form className="panel form" onSubmit={submit}>
  <label className="field" style={{gridColumn:'1/-1'}}>Delivery address
   <select value={address} onChange={e=>setAddress(e.target.value)} required>
    <option value="">Select address</option>
    {addresses.map(a=><option key={a.id} value={a.id}>{a.label||'Address'} · {a.recipient_name} · {a.address_line}, {a.city}</option>)}
   </select>
  </label>
  <label className="field" style={{gridColumn:'1/-1'}}>E-wallet provider
   <select value={provider} onChange={e=>setProvider(e.target.value)}>
    <option>GCash</option><option>Maya</option><option>GrabPay</option><option>ShopeePay</option>
   </select>
  </label>
  {error&&<p className="error" style={{gridColumn:'1/-1'}}>{error}</p>}
  <div style={{gridColumn:'1/-1'}}><button className="btn block" type="submit" disabled={loading||!addresses.length}>{loading?'Preparing secure checkout…':'Continue to PayMongo'}</button></div>
  <p className="small muted" style={{gridColumn:'1/-1'}}>Payment remains Pending until PayMongo sends a valid signed webhook. Returning to this site does not confirm payment.</p>
 </form>;
}
