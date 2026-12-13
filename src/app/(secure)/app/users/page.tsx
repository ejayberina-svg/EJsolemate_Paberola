import { revalidatePath } from 'next/cache';
import { requireRoles } from '@/lib/auth';
import { ROLE } from '@/lib/roles';
import { readAll } from '@/lib/supabase/read-all';
import { createClient } from '@/lib/supabase/server';

type DirectoryUser = {
  user_id: string;
  email: string;
  full_name: string;
  role_id: string;
  role_name: string;
  branch_id: string | null;
  branch_name: string | null;
  status: string;
  created_at: string;
};

const roleOptions = [
  ['ROL-002', 'Organization Manager'],
  ['ROL-003', 'Staff'],
  ['ROL-004', 'Cashier'],
  ['ROL-005', 'Supplier'],
  ['ROL-006', 'Customer'],
] as const;

async function updateUserAccess(formData: FormData) {
  'use server';
  const { profile } = await requireRoles([ROLE.MANAGER]);
  const userId = String(formData.get('user_id') || '');
  const roleId = String(formData.get('role_id') || '');
  const branchValue = String(formData.get('branch_id') || '');
  const status = String(formData.get('status') || '');

  if (!userId || !roleOptions.some(([id]) => id === roleId)) throw new Error('Choose a valid user and role.');
  if (!['Active', 'Inactive'].includes(status)) throw new Error('Choose a valid account status.');
  if (userId === profile.user_id && (roleId !== ROLE.MANAGER || status !== 'Active')) {
    throw new Error('You cannot remove your own Manager access or deactivate your current account.');
  }
  const branchId = branchValue || null;
  if (['ROL-003', 'ROL-004'].includes(roleId) && !branchId) throw new Error('Staff and Cashier accounts require a branch.');

  const supabase = await createClient();
  const { error } = await supabase.rpc('manager_update_user_access', {
    p_user_id: userId, p_role_id: roleId, p_branch_id: branchId, p_status: status,
  });
  if (error) throw new Error(error.message);
  revalidatePath('/app/users');
}

export const dynamic = 'force-dynamic';

export default async function UsersPage() {
  const { profile } = await requireRoles([ROLE.MANAGER]);
  const supabase = await createClient();
  const [{ data: users, error: directoryError }, { data: profileCodes, error: codesError }] = await Promise.all([
    readAll<DirectoryUser>((from, to) => supabase.rpc('manager_user_directory').order('user_id').range(from, to)),
    readAll((from, to) => supabase.from('profiles').select('user_id,user_code').eq('org_id', profile.org_id).order('user_id').range(from, to)),
  ]);
  const error = directoryError || codesError;
  const projectUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  const dashboardUrl = projectUrl.hostname.endsWith('.supabase.co')
    ? 'https://supabase.com/dashboard/project/' + projectUrl.hostname.split('.')[0] + '/auth/users'
    : null;
  const userCodeById = new Map((profileCodes || []).map((item) => [item.user_id, item.user_code]));
  const counts = roleOptions.map(([id, label]) => ({
    id, label, count: users.filter((user) => user.role_id === id).length,
  }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Users &amp; Access</h1>
          <p className="muted">Manage organization accounts, roles, branch assignments, and access status.</p>
        </div>
        <span className="badge">Manager access only</span>
      </div>

      <section className="grid" aria-label="User counts">
        {counts.map((item) => (
          <article className="stat-card" key={item.id}>
            <div className="label">{item.label}</div>
            <div className="value">{item.count}</div>
            <div className="small muted">{item.id}</div>
          </article>
        ))}
      </section>

      <section className="panel">
        <div className="page-head">
          <div>
            <h2>Organization user directory</h2>
            <p className="muted small">Names and emails are read-only. Access changes are recorded in the audit log.</p>
          </div>
          <strong>{users.length} account{users.length === 1 ? '' : 's'}</strong>
        </div>

        {error ? <p className="error">Could not load users: {error.message}</p> : !users.length ? (
          <div className="empty">No registered accounts were found in this organization yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>User ID</th><th>User</th><th>Email</th><th>Current role</th><th>Branch</th><th>Status</th><th>Update access</th></tr></thead>
              <tbody>
                {users.map((user) => {
                  const isSelf = user.user_id === profile.user_id;
                  return (
                    <tr key={user.user_id}>
                      <td><strong>{userCodeById.get(user.user_id) || '—'}</strong></td><td>{user.full_name || 'Unnamed user'}</td>
                      <td>{user.email}</td>
                      <td>{user.role_name}</td>
                      <td>{user.branch_name || 'Organization-wide'}</td>
                      <td><span className="badge">{user.status}</span></td>
                      <td>
                        {isSelf ? <span className="small muted">Your own Manager access is locked.</span> : (
                          <form action={updateUserAccess} style={{display:'grid',gridTemplateColumns:'minmax(130px,1fr) minmax(120px,1fr) minmax(110px,auto) auto',gap:6,minWidth:480}}>
                            <input type="hidden" name="user_id" value={user.user_id}/>
                            <select name="role_id" defaultValue={user.role_id} aria-label="Role">
                              {roleOptions.map(([id,label]) => <option key={id} value={id}>{label}</option>)}
                            </select>
                            <select name="branch_id" defaultValue={user.branch_id || ''} aria-label="Branch">
                              <option value="">No branch</option>
                              <option value="BRN-004">Steps Main Store</option>
                              <option value="BRN-005">Steps Branch 2</option>
                            </select>
                            <select name="status" defaultValue={user.status} aria-label="Status">
                              <option value="Active">Active</option><option value="Inactive">Inactive</option>
                            </select>
                            <button className="btn" type="submit">Save</button>
                          </form>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Add a staff or supplier account</h2>
        <p className="muted">Create the login first under Supabase Dashboard → Authentication → Users. New public sign-ups automatically receive the Customer role. Once an account exists, it appears in this directory and a Manager can assign its correct role and branch.</p>
        <p className="small muted">Only assign Manager, Staff, Cashier, or Supplier access to trusted people. Never share passwords or service-role keys.</p>
        {dashboardUrl && <a className="btn" href={dashboardUrl} target="_blank" rel="noreferrer">Open Supabase Auth Users</a>}
      </section>
    </>
  );
}
