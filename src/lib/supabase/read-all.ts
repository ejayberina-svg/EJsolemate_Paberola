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
