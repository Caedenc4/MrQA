import type { Project, Workflow, ChatMessage, Session, DocItem } from './types';

const now = Date.now();
const min = 60_000;
const hr = 60 * min;

const wf = (
  i: number,
  title: string,
  area: string,
  status: Workflow['status'],
  platforms: Workflow['platforms'],
  roles: Workflow['roles'],
  ago: number,
  steps: Workflow['steps'],
): Workflow => ({
  id: `wf-${i}`,
  title,
  area,
  status,
  platforms,
  roles,
  steps,
  lastRun: 'just now',
  durationMs: 1200 + Math.floor(Math.random() * 8000),
  discoveredAt: now - ago,
});

const ACME_WORKFLOWS: Workflow[] = [
  wf(1, 'Sign in with email & password', 'Auth', 'verified', ['web', 'ios', 'android'], ['member', 'admin'], 2 * hr, [
    { id: 's1', action: 'Navigate to /login' },
    { id: 's2', action: 'Type email', selector: 'input[name="email"]' },
    { id: 's3', action: 'Type password', selector: 'input[name="password"]' },
    { id: 's4', action: 'Click Sign in', selector: 'button[type="submit"]' },
    { id: 's5', action: 'Verify redirect to /dashboard', expected: 'URL contains /dashboard' },
  ]),
  wf(2, 'Sign in with Google SSO', 'Auth', 'mapped', ['web'], ['member'], 1.5 * hr, [
    { id: 's1', action: 'Click "Continue with Google"' },
    { id: 's2', action: 'Complete OAuth in popup' },
    { id: 's3', action: 'Verify session cookie set' },
  ]),
  wf(3, 'Reset password from login', 'Auth', 'verified', ['web', 'ios'], ['member'], 1 * hr, [
    { id: 's1', action: 'Click "Forgot password"' },
    { id: 's2', action: 'Submit email' },
    { id: 's3', action: 'Verify email-sent confirmation' },
  ]),
  wf(4, 'Create new project', 'Projects', 'verified', ['web'], ['admin', 'owner'], 3 * hr, [
    { id: 's1', action: 'Click "New project"' },
    { id: 's2', action: 'Type project name' },
    { id: 's3', action: 'Select template' },
    { id: 's4', action: 'Click Create' },
  ]),
  wf(5, 'Invite teammate by email', 'Team', 'verified', ['web', 'ios'], ['admin', 'owner'], 4 * hr, [
    { id: 's1', action: 'Open Team settings' },
    { id: 's2', action: 'Click "Invite member"' },
    { id: 's3', action: 'Enter email + role' },
    { id: 's4', action: 'Send invite' },
  ]),
  wf(6, 'Accept invite as new user', 'Team', 'mapped', ['web'], ['member'], 4 * hr, [
    { id: 's1', action: 'Open invite link from email' },
    { id: 's2', action: 'Create account' },
    { id: 's3', action: 'Land in shared workspace' },
  ]),
  wf(7, 'Remove teammate (admin)', 'Team', 'verified', ['web'], ['admin', 'owner'], 5 * hr, [
    { id: 's1', action: 'Open member row' },
    { id: 's2', action: 'Click Remove' },
    { id: 's3', action: 'Confirm dialog' },
  ]),
  wf(8, 'Checkout — credit card', 'Billing', 'verified', ['web', 'ios', 'android'], ['owner'], 6 * hr, [
    { id: 's1', action: 'Open billing' },
    { id: 's2', action: 'Select Pro plan' },
    { id: 's3', action: 'Enter payment details' },
    { id: 's4', action: 'Submit, expect success modal' },
  ]),
  wf(9, 'Apply discount code at checkout', 'Billing', 'broken', ['web'], ['owner'], 30 * min, [
    { id: 's1', action: 'Enter code SAVE20' },
    { id: 's2', action: 'Verify total updates' },
  ]),
  wf(10, 'Cancel subscription', 'Billing', 'verified', ['web'], ['owner'], 7 * hr, [
    { id: 's1', action: 'Open billing' },
    { id: 's2', action: 'Click Cancel plan' },
    { id: 's3', action: 'Confirm reason + cancel' },
  ]),
  wf(11, 'Update profile photo', 'Settings', 'verified', ['web', 'ios', 'android'], ['member'], 8 * hr, [
    { id: 's1', action: 'Open profile' },
    { id: 's2', action: 'Upload image file' },
    { id: 's3', action: 'Crop and save' },
  ]),
  wf(12, 'Toggle dark mode', 'Settings', 'verified', ['web', 'ios', 'android'], ['member'], 9 * hr, [
    { id: 's1', action: 'Open Appearance' },
    { id: 's2', action: 'Toggle theme' },
  ]),
  wf(13, 'Enable 2FA', 'Settings', 'mapped', ['web', 'ios'], ['member', 'admin'], 10 * hr, [
    { id: 's1', action: 'Open Security' },
    { id: 's2', action: 'Click Enable 2FA' },
    { id: 's3', action: 'Scan QR + confirm code' },
  ]),
  wf(14, 'Search across workspace', 'Search', 'verified', ['web', 'ios'], ['member'], 11 * hr, [
    { id: 's1', action: 'Press ⌘K' },
    { id: 's2', action: 'Type query' },
    { id: 's3', action: 'Open first result' },
  ]),
  wf(15, 'Export data as CSV', 'Data', 'mapped', ['web'], ['admin'], 12 * hr, [
    { id: 's1', action: 'Open Export panel' },
    { id: 's2', action: 'Select CSV' },
    { id: 's3', action: 'Verify download' },
  ]),
  wf(16, 'Receive push notification (iOS)', 'Notifications', 'mapped', ['ios'], ['member'], 13 * hr, [
    { id: 's1', action: 'Trigger event from web (admin)' },
    { id: 's2', action: 'Verify push delivered to iOS' },
    { id: 's3', action: 'Tap notification opens deep link' },
  ]),
  wf(17, 'Cross-device handoff (web → mobile)', 'Sync', 'mapped', ['web', 'ios'], ['member'], 14 * hr, [
    { id: 's1', action: 'Start composing on web' },
    { id: 's2', action: 'Open mobile app' },
    { id: 's3', action: 'Verify draft synced' },
  ]),
  wf(18, 'Admin dashboard analytics', 'Admin', 'verified', ['web'], ['admin', 'owner'], 15 * hr, [
    { id: 's1', action: 'Open /admin/analytics' },
    { id: 's2', action: 'Verify charts render' },
  ]),
  wf(19, 'Audit log filtering', 'Admin', 'mapped', ['web'], ['admin'], 16 * hr, [
    { id: 's1', action: 'Open audit log' },
    { id: 's2', action: 'Filter by user' },
    { id: 's3', action: 'Filter by date range' },
  ]),
  wf(20, 'Logout from all devices', 'Auth', 'verified', ['web', 'ios', 'android'], ['member'], 17 * hr, [
    { id: 's1', action: 'Open Security' },
    { id: 's2', action: 'Click Sign out everywhere' },
    { id: 's3', action: 'Verify all sessions invalidated' },
  ]),
];

const ACME_DOCS: DocItem[] = [
  { id: 'd1', name: 'product-requirements-q2.pdf', kind: 'PRD', size: '2.4 MB', uploadedAt: now - 2 * 24 * hr },
  { id: 'd2', name: 'help-center-export.md', kind: 'Help docs', size: '812 KB', uploadedAt: now - 5 * 24 * hr },
  { id: 'd3', name: 'qa-test-plan-v8.xlsx', kind: 'Test plan', size: '146 KB', uploadedAt: now - 10 * 24 * hr },
  { id: 'd4', name: 'openapi.yaml', kind: 'API', size: '88 KB', uploadedAt: now - 24 * hr },
];

const ACME_SESSIONS: Session[] = [
  {
    id: 'sess-1',
    prompt: 'Map the entire application end-to-end',
    status: 'completed',
    startedAt: now - 18 * hr,
    completedAt: now - 17.5 * hr,
    workflowsFound: 18,
    parallel: 12,
    log: [],
  },
  {
    id: 'sess-2',
    prompt: 'Focus on billing and subscription flows',
    status: 'completed',
    startedAt: now - 6 * hr,
    completedAt: now - 5.7 * hr,
    workflowsFound: 4,
    parallel: 4,
    log: [],
  },
];

const ACME_CHAT: ChatMessage[] = [
  {
    id: 'm1',
    role: 'user',
    ts: now - 18 * hr,
    text: 'Map the entire application end-to-end. Cover web, iOS, and Android.',
  },
  {
    id: 'm2',
    role: 'agent',
    ts: now - 18 * hr + 30_000,
    text:
      "On it. Spinning up 12 parallel sessions across web, iOS, and Android. I'll switch between admin, member, owner, and guest roles to discover cross-user workflows. I'll send updates as I find new flows.",
  },
  {
    id: 'm3',
    role: 'agent',
    ts: now - 17.5 * hr,
    text:
      'Initial map complete: 18 workflows discovered across 8 areas (Auth, Projects, Team, Billing, Settings, Search, Data, Notifications). 14 verified, 4 mapped pending verification. Want me to expand into Admin and Sync flows next?',
  },
  {
    id: 'm4',
    role: 'user',
    ts: now - 17 * hr,
    text: 'Yes, expand into Admin and Sync.',
  },
  {
    id: 'm5',
    role: 'agent',
    ts: now - 16.8 * hr,
    text:
      'Done. Added 3 Admin flows and 1 cross-device sync flow. Total: 20 workflows. I noticed the discount-code flow at checkout fails when SAVE20 is applied — flagged as broken.',
    attachments: [{ kind: 'workflow', refId: 'wf-9', label: 'Apply discount code at checkout' }],
  },
];

export const SEED_PROJECTS: Project[] = [
  {
    id: 'p-acme',
    name: 'Acme Web App',
    url: 'https://app.acme.com',
    swatch: 'violet',
    workflows: ACME_WORKFLOWS,
    documents: ACME_DOCS,
    sessions: ACME_SESSIONS,
    chat: ACME_CHAT,
  },
  {
    id: 'p-shop',
    name: 'Shopfront iOS + Android',
    url: 'shopfront://app',
    swatch: 'cyan',
    workflows: ACME_WORKFLOWS.slice(0, 6).map((w, i) => ({ ...w, id: `shop-${i}`, platforms: ['ios', 'android'] as const })),
    documents: [ACME_DOCS[0]],
    sessions: [],
    chat: [],
  },
  {
    id: 'p-marketing',
    name: 'Marketing Site',
    url: 'https://acme.com',
    swatch: 'green',
    workflows: ACME_WORKFLOWS.slice(0, 3).map((w, i) => ({ ...w, id: `mkt-${i}`, platforms: ['web'] as const })),
    documents: [],
    sessions: [],
    chat: [],
  },
];
