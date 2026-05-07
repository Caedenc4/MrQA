import type { Platform, Role, WorkflowStatus } from '../state/types';

const PLATFORM_GLYPH: Record<Platform, string> = { web: '🌐', ios: '', android: '🤖' };
// Use letters since emoji rendering varies; we'll use compact text badges instead.

export function PlatformBadges({ platforms }: { platforms: Platform[] }) {
  const map: Record<Platform, string> = { web: 'WEB', ios: 'iOS', android: 'AND' };
  return (
    <span style={{ display: 'inline-flex', gap: 4 }}>
      {platforms.map((p) => (
        <span key={p} className="tag" style={{ fontSize: 9.5, padding: '1px 6px' }}>{map[p]}</span>
      ))}
    </span>
  );
}

export function RoleBadges({ roles }: { roles: Role[] }) {
  return (
    <span style={{ display: 'inline-flex', gap: 4 }}>
      {roles.map((r) => (
        <span key={r} className="tag violet" style={{ fontSize: 9.5, padding: '1px 6px' }}>{r}</span>
      ))}
    </span>
  );
}

export function StatusTag({ status }: { status: WorkflowStatus }) {
  const cls: Record<WorkflowStatus, string> = {
    discovered: 'info',
    exploring: 'info',
    mapped: 'violet',
    verified: 'success',
    broken: 'danger',
  };
  return <span className={`tag ${cls[status]}`}>{status}</span>;
}

export { PLATFORM_GLYPH };
