'use client';
import {useState} from 'react';
import ReceiptModal,{type ReceiptData} from './receipt-modal';
export default function ReceiptReprintButton({receipt}:{receipt:ReceiptData}){
 const [open,setOpen]=useState(false);
 return <><button type="button" className="btn" onClick={()=>setOpen(true)}>Reprint receipt</button>{open&&<ReceiptModal receipt={receipt} onClose={()=>setOpen(false)}/>}</>;
}
