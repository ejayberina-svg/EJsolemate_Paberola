import { revalidatePath } from 'next/cache';
import { requireRoles } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { ROLE } from '@/lib/roles';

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
  await requireRoles([ROLE.MANAGER]);

  const userId = String(formData.get('user_id') || '');
  const roleId = String(formData.get('role_id') || '');
  const branchValue = String(formData.get('branch_id') || '');
  const status = String(formData.get('status') || '');

  if (!userId || !roleOptions.some(([id]) => id === roleId)) {
    throw new Error('Choose a valid user and role.');
  }
  if (!['active', 'inactive', 'suspended'].includes(status)) {
    throw new Error('Choose a valid account status.');
  }
  const branchId = ['ROL-003', 'ROL-004'].includes(roleId) ? branchValue : null;
  if (['ROL-003', 'ROL-004'].includes(roleId) && !branchId) {
    throw new Error('Staff and Cashier accounts require a branch.');
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('manager_update_user_access', {
    p_user_id: userId,
    p_role_id: roleId,
    p_branch_id: branchId,
    p_status: status,
  });
  if (error) throw new Error(error.message);
  revalidatePath('/app/users');
}

export default async function UsersPage() {
  await requireRoles([ROLE.MANAGER]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('manager_user_directory');
  const users = (data || []) as DirectoryUser[];

  const counts = roleOptions.map(([id, label]) => ({
    id,
    label,
    count: users.filter((user) => user.role_id === id).length,
  }));

  return (
    <main className="content">
      <div className="page-head">
        <div>
          <p className="muted small">PABEROLA Steps · ORG-002 / GOVERNANCE</p>
          <h1>Users &amp; Access</h1>
          <p className="muted">Manage account roles, branch assignments, and access status.</p>
        </div>
        <span className="badge">Manager access only</span>
      </div>

      {error && <div className="error">Could not load users: {error.message}</div>}

      <section className="grid" aria-label="User counts">
        {counts.map((item) => (
          <article className="stat-card" key={item.id}>
            <div className="label">{item.label}</div>
            <div className="value">{item.count}</div>
            <div className="muted small">{item.id}</div>
          </article>
        ))}
      </section>

      <section className="panel">
        <div className="page-head">
          <div>
            <h2>Organization user directory</h2>
            <p className="muted small">Personal names and email addresses are displayed read-only. Access changes are recorded in the audit log.</p>
          </div>
          <strong>{users.length} account{users.length === 1 ? '' : 's'}</strong>
        </div>

        {!users.length ? (
          <div className="empty">No registered accounts were found in this organization yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>User</th><th>Email</th><th>Current role</th><th>Branch</th><th>Status</th><th>Update access</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.user_id}>
                    <td><strong>{user.full_name || 'Unnamed user'}</strong><div className="muted small">{user.user_id.slice(0, 8)}…</div></td>
                    <td>{user.email}</td>
                    <td>{user.role_name}</td>
                    <td>{user.branch_name || 'Organization-wide'}</td>
                    <td><span className="badge">{user.status}</span></td>
                    <td>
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
                          <option value="active">Active</option>
                          <option value="inactive">Inactive</option>
                          <option value="suspended">Suspended</option>
                        </select>
                        <button className="btn" type="submit">Save</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Add a staff or supplier account</h2>
        <p className="muted">First create the login under Supabase Dashboard → Authentication → Users. New sign-ups automatically receive the Customer role. Once the account exists, it will appear in this directory and a Manager can assign its correct role and branch here.</p>
        <p className="small muted">Do not share passwords or give customers staff privileges. Manager, Staff, Cashier, and Supplier access should only be assigned to trusted accounts.</p>
        <a className="btn" href="https://supabase.com/dashboard/project/uqqawbwipqxjdtrrijmp/auth/users" target="_blank" rel="noreferrer">Open Supabase Auth Users</a>
      </section>
    </main>
  );
}
