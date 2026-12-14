import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { apiFetch } from '../store/appStore';
import { UserRole } from '@livechat/shared';

export const TeamsView: React.FC = () => {
  const qc = useQueryClient();
  const { data: users = [] } = useQuery({
    queryKey: ['org-users'],
    queryFn: () =>
      apiFetch<Array<{ id: string; email: string; firstName: string; lastName: string; role: { name: string }; agentProfile?: { presence: string } }>>('/org/users'),
  });
  const { data: departments = [] } = useQuery({
    queryKey: ['org-departments'],
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/org/departments'),
  });

  const [deptName, setDeptName] = useState('');
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [roleName, setRoleName] = useState<string>(UserRole.AGENT);

  const createDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptName.trim()) return;
    await apiFetch('/org/departments', { method: 'POST', body: JSON.stringify({ name: deptName }) });
    setDeptName('');
    qc.invalidateQueries({ queryKey: ['org-departments'] });
  };

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/org/users', {
      method: 'POST',
      body: JSON.stringify({ email, password, firstName, lastName, roleName }),
    });
    setEmail('');
    setPassword('');
    setFirstName('');
    setLastName('');
    qc.invalidateQueries({ queryKey: ['org-users'] });
  };

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <h1 className="text-2xl font-bold">Teams, Agents & Departments</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={createUser} className="p-5 rounded-xl border border-border bg-card space-y-3">
          <h2 className="font-semibold text-sm">Invite Human Agent / User</h2>
          <div className="grid grid-cols-2 gap-2">
            <input required value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="First Name" className="px-3 py-2 text-sm rounded-lg border border-border bg-background" />
            <input required value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Last Name" className="px-3 py-2 text-sm rounded-lg border border-border bg-background" />
          </div>
          <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-background" />
          <div className="grid grid-cols-2 gap-2">
            <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Temporary Password" className="px-3 py-2 text-sm rounded-lg border border-border bg-background" />
            <select value={roleName} onChange={(e) => setRoleName(e.target.value)} className="px-3 py-2 text-sm rounded-lg border border-border bg-background">
              {Object.values(UserRole).map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1">
            <Plus className="w-4 h-4" /> Add User
          </button>
        </form>

        <div className="p-5 rounded-xl border border-border bg-card space-y-3">
          <h2 className="font-semibold text-sm">Departments</h2>
          <form onSubmit={createDept} className="flex gap-2">
            <input value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder="Department name (e.g. Sales, Billing)" className="flex-1 px-3 py-2 text-sm rounded-lg border border-border bg-background" />
            <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm">Add</button>
          </form>
          <div className="flex flex-wrap gap-2">
            {departments.map((d) => (
              <span key={d.id} className="px-3 py-1 rounded-full bg-muted text-xs font-medium">{d.name}</span>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted text-xs uppercase text-muted-foreground">
            <tr>
              <th className="text-left p-3">Name</th>
              <th className="text-left p-3">Email</th>
              <th className="text-left p-3">Role</th>
              <th className="text-left p-3">Presence</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="p-3 font-medium">{u.firstName} {u.lastName}</td>
                <td className="p-3 text-muted-foreground">{u.email}</td>
                <td className="p-3">{u.role.name}</td>
                <td className="p-3">{u.agentProfile?.presence || 'OFFLINE'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
