"use client";
import { apiFetch } from "@/lib/base-path";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { UserRole, TeamName } from "@/types/db";
import { asRolesArray } from "@/types/db";

const TEAMS: { value: TeamName; label: string }[] = [
  { value: "INNOVATION", label: "Innovation" },
  { value: "ENGINEERING", label: "Engineering" },
  { value: "SALES", label: "Sales" },
  { value: "DEPLOYMENT", label: "Deployment" },
  { value: "ADVANCED_PROCUREMENT", label: "Advanced Procurement" },
];

type UserForEdit = {
  id: string;
  email: string;
  name: string | null;
  roles: UserRole[];
  team: TeamName | null;
  status: boolean;
};

type EditUserFormProps = {
  user: UserForEdit;
  roleLabels: Record<UserRole, string>;
  roles: UserRole[];
};

export function EditUserForm({ user, roleLabels, roles }: EditUserFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState(user.email);
  const [name, setName] = useState(user.name ?? "");
  const [selectedRoles, setSelectedRoles] = useState<UserRole[]>(asRolesArray(user.roles));
  const [team, setTeam] = useState<TeamName | "">(user.team ?? "");
  const [status, setStatus] = useState(user.status);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const needsTeam = selectedRoles.includes("REQUESTER") || selectedRoles.includes("VERTICAL_OWNER") || selectedRoles.includes("FUNCTIONAL_HEAD") || selectedRoles.includes("L1_APPROVER");

  function toggleRole(r: UserRole) {
    setSelectedRoles((prev) =>
      prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (selectedRoles.length === 0) {
      setError("Select at least one role.");
      return;
    }
    if (needsTeam && !team) {
      setError("Vertical is required for Requester, Vertical Owner, Department Head, and L1 Approver roles.");
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.id,
          email: email.trim().toLowerCase(),
          name: name.trim() || null,
          roles: selectedRoles,
          team: needsTeam && team ? team : null,
          status,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError((data as { error?: string }).error ?? "Failed to update");
        return;
      }
      router.push("/admin");
      router.refresh();
    } catch {
      setError("Failed to update user");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card max-w-xl divide-y divide-white/20">
      <div className="space-y-6 px-6 py-6">
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">Email (corporate) *</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input-base"
            placeholder="user@company.com"
            required
          />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input-base"
            placeholder="Display name"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">Roles * (select one or more)</label>
          <div className="flex flex-wrap gap-4 rounded-xl border border-white/25 bg-white/20 p-4 dark:border-white/10 dark:bg-white/5">
            {roles.map((r) => (
              <label key={r} className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={selectedRoles.includes(r)}
                  onChange={() => toggleRole(r)}
                  className="h-4 w-4 rounded border-white/50 text-primary-600 focus:ring-primary-500/30"
                />
                <span className="text-sm text-slate-700 dark:text-slate-200">{roleLabels[r]}</span>
              </label>
            ))}
          </div>
        </div>
        {needsTeam && (
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">Vertical</label>
            <select value={team} onChange={(e) => setTeam(e.target.value as TeamName | "")} className="input-base">
              <option value="">— Select team —</option>
              {TEAMS.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">Status</label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={status}
              onChange={(e) => setStatus(e.target.checked)}
              className="h-4 w-4 rounded border-white/50 bg-white/60 text-primary-600 focus:ring-primary-500/30"
            />
            <span className="text-sm text-slate-700">Enabled (user can sign in)</span>
          </label>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
      <div className="flex flex-wrap gap-3 border-t border-white/30 bg-white/40 px-6 py-4 backdrop-blur-sm">
        <button type="submit" disabled={loading} className="btn-primary">
          {loading ? "Saving…" : "Save changes"}
        </button>
        <button type="button" onClick={() => router.push("/admin")} className="btn-secondary">
          Cancel
        </button>
      </div>
    </form>
  );
}
