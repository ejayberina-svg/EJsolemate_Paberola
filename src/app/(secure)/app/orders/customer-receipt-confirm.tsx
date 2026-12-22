'use client';

import {useState} from 'react';

type Props={
 orderId:string;
 deliveryMethod:string|null;
 fulfillmentStatus:string|null;
};

export default function CustomerReceiptConfirm({orderId,deliveryMethod,fulfillmentStatus}:Props){
 const [working,setWorking]=useState(false);
 const [error,setError]=useState('');
 const method=String(deliveryMethod||'').toLowerCase();
 const stage=String(fulfillmentStatus||'').toLowerCase();

 if(!['delivery','pickup'].includes(method))return <span className="small muted">—</span>;
 if(stage==='completed')return <span className="badge">Received confirmed</span>;
 if(stage!=='delivered')return <span className="small muted">Available after {method==='pickup'?'pickup is marked collected':'delivery is marked delivered'}</span>;

 async function confirmReceived(){
  if(!window.confirm(method==='pickup'?'Confirm that you have collected this order from the pickup branch?':'Confirm that you have received this order from the courier?'))return;
  setWorking(true);
  setError('');
  try{
   const response=await fetch('/api/orders/'+orderId+'/customer-confirm-received',{method:'POST'});
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||'Unable to confirm receipt.');
   window.location.reload();
  }catch(err){
   setError(err instanceof Error?err.message:'Unable to confirm receipt.');
   setWorking(false);
  }
 }

 return <div className="customer-receipt-confirm">
  <button className="btn" type="button" onClick={confirmReceived} disabled={working}>
   {working?'Confirming…':method==='pickup'?'Confirm Picked Up':'Confirm Received'}
  </button>
  {error&&<div className="small error" role="alert">{error}</div>}
 </div>;
}
