'use client';
import {useState} from 'react';
import {createClient} from '@/lib/supabase/client';
export default function ChangePasswordForm(){
 const [current,setCurrent]=useState(''),[next,setNext]=useState(''),[confirm,setConfirm]=useState('');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setMessage('');setError('');
  if(next.length<8){setError('New password must contain at least 8 characters.');return;}
  if(next!==confirm){setError('New password and confirmation do not match.');return;}
  setBusy(true);
  try{
   const supabase=createClient();
   const {data:{user},error:userError}=await supabase.auth.getUser();
   if(userError||!user?.email)throw new Error('Your session could not be verified. Sign in again and retry.');
   const {error:reauthError}=await supabase.auth.signInWithPassword({email:user.email,password:current});
   if(reauthError)throw new Error('Current password is incorrect.');
   const {error:updateError}=await supabase.auth.updateUser({password:next});
   if(updateError)throw new Error(updateError.message);
   setCurrent('');setNext('');setConfirm('');setMessage('Password updated successfully. You remain signed in.');
  }catch(err){setError(err instanceof Error?err.message:'Unable to change password.');}
  finally{setBusy(false);}
 }
 return <section className="panel"><h2>Change Password</h2><p className="small muted">Verify your current password before choosing a new one. Use at least 8 characters.</p><form className="form" onSubmit={submit}>
 <label className="field">Current password<input type="password" autoComplete="current-password" value={current} onChange={e=>setCurrent(e.target.value)} required/></label>
 <label className="field">New password<input type="password" autoComplete="new-password" minLength={8} value={next} onChange={e=>setNext(e.target.value)} required/></label>
 <label className="field">Confirm new password<input type="password" autoComplete="new-password" minLength={8} value={confirm} onChange={e=>setConfirm(e.target.value)} required/></label>
 {error&&<p className="error" style={{gridColumn:'1/-1'}}>{error}</p>}{message&&<p className="success-message" style={{gridColumn:'1/-1'}}>{message}</p>}
 <div style={{gridColumn:'1/-1'}}><button className="btn" type="submit" disabled={busy}>{busy?'Updating…':'Update password'}</button></div></form></section>;
}
