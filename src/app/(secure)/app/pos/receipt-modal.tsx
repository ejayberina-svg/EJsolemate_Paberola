'use client';
import {useEffect,useRef,useState} from 'react';
import JsBarcode from 'jsbarcode';

export type ReceiptItem={name:string;color:string;size:string;quantity:number;unitPrice:number};
export type ReceiptData={
  txn_id:string;receipt_no:string;order_number:string;date_time:string;cashier_name:string;
  branch_id:string;customer_name:string;items:ReceiptItem[];subtotal:number;discount:number;total:number;
  payment_method:'cash'|'e_wallet';wallet_provider:string|null;reference_no:string|null;
  cash_received:number|null;change_given:number;
};
export default function ReceiptModal({receipt,onClose}:{receipt:ReceiptData;onClose:()=>void}){
  const [width,setWidth]=useState<'58mm'|'80mm'>('80mm');
  const barcode=useRef<SVGSVGElement|null>(null);
  useEffect(()=>{if(barcode.current)JsBarcode(barcode.current,receipt.txn_id,{format:'CODE128',displayValue:false,margin:0,height:34,width:1.35,lineColor:'#000',background:'#fff'});},[receipt.txn_id]);
  const money=(v:number)=>'₱'+Number(v||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
  const branchName=receipt.branch_id==='BRN-004'?'Steps Main Store (BRN-004)':('PABEROLA Branch ('+receipt.branch_id+')');
  return <div className="receipt-overlay" role="dialog" aria-modal="true" aria-labelledby="receipt-title">
    <div className="receipt-dialog">
      <div className="receipt-toolbar">
        <div><h2 id="receipt-title">POS Thermal Store Receipt</h2><p>{receipt.receipt_no} · Order {receipt.order_number}</p></div>
        <div className="receipt-width-switch"><button type="button" className={width==='58mm'?'active':''} onClick={()=>setWidth('58mm')}>58mm Thermal</button><button type="button" className={width==='80mm'?'active':''} onClick={()=>setWidth('80mm')}>80mm Thermal</button></div>
      </div>
      <div className="receipt-paper-wrap">
        <article className={'thermal-receipt '+(width==='58mm'?'thermal-58':'thermal-80')} id="pos-print-receipt">
          <header className="receipt-center"><strong>SOLEMATE · PABEROLA</strong><div>{branchName}</div><div>Lacson St., Bacolod City, Negros Occidental</div><div>ORG-002 · IN-STORE POS RECEIPT</div></header>
          <div className="receipt-dash"/>
          <div className="receipt-pair"><span>TXN ID:</span><strong>{receipt.txn_id}</strong></div>
          <div className="receipt-pair"><span>Receipt No:</span><strong>{receipt.receipt_no}</strong></div>
          <div className="receipt-pair"><span>Order ID:</span><span>{receipt.order_number}</span></div>
          <div className="receipt-pair"><span>Date/Time:</span><span>{receipt.date_time}</span></div>
          <div className="receipt-pair"><span>Cashier:</span><span>{receipt.cashier_name}</span></div>
          <div className="receipt-pair"><span>Customer:</span><span>{receipt.customer_name||'Walk-in POS Customer'}</span></div>
          <div className="receipt-dash"/>
          <div className="receipt-items-head"><strong>Footwear</strong><strong>Qty</strong><strong>Amt</strong></div>
          {receipt.items.map((item,i)=><div className="receipt-item" key={i}>
            <div className="receipt-item-main"><strong>{item.name}</strong><span>{item.quantity}</span><strong>{money(item.unitPrice*item.quantity)}</strong></div>
            <div className="receipt-item-meta">{item.color} · US {item.size} @ {money(item.unitPrice)}</div>
          </div>)}
          <div className="receipt-dash"/>
          <div className="receipt-pair"><span>Subtotal:</span><span>{money(receipt.subtotal)}</span></div>
          <div className="receipt-pair"><span>Discount:</span><span>-{money(receipt.discount)}</span></div>
          <div className="receipt-pair receipt-total"><strong>TOTAL DUE:</strong><strong>{money(receipt.total)}</strong></div>
          <div className="receipt-dash"/>
          <div className="receipt-pair"><span>Payment Method:</span><strong>{receipt.payment_method==='cash'?'Cash':'E-Wallet'}</strong></div>
          {receipt.payment_method==='cash'?<><div className="receipt-pair"><span>Cash Received:</span><strong>{receipt.cash_received===null?'—':money(receipt.cash_received)}</strong></div><div className="receipt-pair"><span>Change Given:</span><strong>{money(receipt.change_given)}</strong></div></>:<><div className="receipt-pair"><span>Wallet:</span><strong>{receipt.wallet_provider}</strong></div><div className="receipt-pair"><span>Reference No:</span><strong>{receipt.reference_no}</strong></div></>}
          <div className="receipt-dash receipt-solid"/>
          <div className="receipt-barcode"><svg ref={barcode}/><small>{receipt.txn_id}</small></div>
          <footer className="receipt-center receipt-footer"><strong>Thank you for stepping with PABEROLA!</strong><div>Keep this POS receipt for 7-day size exchange.</div></footer>
        </article>
      </div>
      <div className="receipt-actions"><button type="button" className="btn" onClick={()=>window.print()}>🖨 Print Receipt</button><button type="button" className="btn receipt-close" onClick={onClose}>Close</button></div>
    </div>
  </div>;
}
