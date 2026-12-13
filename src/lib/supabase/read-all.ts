// The caller must supply a fresh, deterministically ordered query for each page.
export async function readAll<T=any>(query:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:any}>):Promise<{data:T[];error:any}> {
 const rows:T[]=[];
 const size=1000;
 for(let from=0;;from+=size){
  const {data,error}=await query(from,from+size-1);
  if(error)return {data:[],error};
  rows.push(...(data||[]));
  if(!data||data.length<size)return {data:rows,error:null};
 }
}

// Page line items separately instead of relying on embedded relation limits.
export async function readOrderItems(db:any,orderIds:string[]){
 const byOrder=new Map<string,any[]>();
 const unique=[...new Set(orderIds)];
 for(let start=0;start<unique.length;start+=100){
  const ids=unique.slice(start,start+100);
  const {data,error}=await readAll<any>((from,to)=>db.from('order_items').select('id,order_id,product_name,color_name,size_label,quantity,unit_price,line_total,products(category)').in('order_id',ids).order('id').range(from,to));
  if(error)return {byOrder:new Map<string,any[]>(),error};
  for(const item of data){const rows=byOrder.get(item.order_id)||[];rows.push(item);byOrder.set(item.order_id,rows);}
 }
 return {byOrder,error:null};
}
