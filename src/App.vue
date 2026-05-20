<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  api,
  streamSession,
  type ApiChatMsg,
  type ApiCredentialSummary,
  type ApiProject,
  type ApiQaTask,
  type ApiTaskComment,
  type ApiTaskStatus,
} from './api/client';

interface LiveLog {
  id: string;
  ts: number;
  kind: string;
  text: string;
}

interface LiveFrame {
  step: number;
  url: string;
  title: string;
  jpeg: string;
}

const columns: Array<{ id: ApiTaskStatus; label: string }> = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'needs_help', label: 'Needs Help' },
  { id: 'failed', label: 'Failed' },
  { id: 'passed', label: 'Passed' },
  { id: 'ready_for_developer', label: 'Ready for Dev' },
];

const tab = ref<'qa' | 'settings'>('qa');
const loading = ref(true);
const busy = ref(false);
const error = ref('');
const projects = ref<ApiProject[]>([]);
const activeProjectId = ref('');
const credential = ref<ApiCredentialSummary | null>(null);
const tasks = ref<ApiQaTask[]>([]);
const chat = ref<ApiChatMsg[]>([]);
const selectedTaskId = ref('');
const comments = ref<ApiTaskComment[]>([]);
const message = ref('');
const quickTask = ref('');
const commentDraft = ref('');
const activeSessionId = ref('');
const sessionStatus = ref<'idle' | 'running' | 'completed' | 'failed' | 'stopped'>('idle');
const liveFrame = ref<LiveFrame | null>(null);
const liveLogs = ref<LiveLog[]>([]);
const settings = ref({
  name: '',
  url: '',
  testingNotes: '',
  username: '',
  password: '',
});

const activeProject = computed(() => projects.value.find((p) => p.id === activeProjectId.value) || null);
const selectedTask = computed(() => tasks.value.find((task) => task.id === selectedTaskId.value) || tasks.value[0] || null);
const failedCount = computed(() => tasks.value.filter((task) => task.status === 'failed').length);
const readyCount = computed(() => tasks.value.filter((task) => task.status === 'ready_for_developer').length);
const needsHelpCount = computed(() => tasks.value.filter((task) => task.status === 'needs_help').length);
let closeSessionStream: (() => void) | null = null;

function timeLabel(ts: number) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(ts);
}

function statusLabel(status: ApiTaskStatus) {
  return columns.find((column) => column.id === status)?.label || status;
}

function tasksFor(status: ApiTaskStatus) {
  return tasks.value.filter((task) => task.status === status);
}

function watchSession(sessionId: string) {
  closeSessionStream?.();
  activeSessionId.value = sessionId;
  sessionStatus.value = 'running';
  liveFrame.value = null;
  liveLogs.value = [];
  closeSessionStream = streamSession(sessionId, {
    frame: (frame) => {
      liveFrame.value = frame;
    },
    log: (entry) => {
      liveLogs.value = [...liveLogs.value.slice(-80), entry];
    },
    status: (status) => {
      sessionStatus.value = status.status as typeof sessionStatus.value;
      if (status.status !== 'running') {
        closeSessionStream?.();
        closeSessionStream = null;
      }
      if (activeProject.value) {
        api.listTasks(activeProject.value.id).then((next) => {
          tasks.value = next;
        }).catch(() => {});
      }
    },
    workflow: (workflow) => {
      liveLogs.value = [
        ...liveLogs.value.slice(-80),
        { id: workflow.id, ts: Date.now(), kind: 'mapped', text: `Mapped workflow: ${workflow.title}` },
      ];
    },
    snapshot: (snapshot) => {
      liveLogs.value = [
        ...liveLogs.value.slice(-80),
        { id: snapshot.id, ts: Date.now(), kind: 'snapshot', text: `Captured ${snapshot.title || snapshot.url}` },
      ];
    },
  });
}

async function loadProject(projectId: string) {
  const [projectSettings, nextTasks, nextChat] = await Promise.all([
    api.getProjectSettings(projectId),
    api.listTasks(projectId),
    api.listChat(projectId),
  ]);
  credential.value = projectSettings.credential;
  tasks.value = nextTasks;
  chat.value = nextChat;
  selectedTaskId.value = nextTasks[0]?.id || '';
  settings.value = {
    name: projectSettings.project.name,
    url: projectSettings.project.url,
    testingNotes: projectSettings.project.testingNotes || '',
    username: projectSettings.credential?.username || '',
    password: '',
  };
}

async function boot() {
  loading.value = true;
  error.value = '';
  try {
    let list = await api.listProjects();
    if (list.length === 0) {
      const created = await api.createProject({
        name: 'Local QA Project',
        url: 'https://example.com',
        swatch: 'violet',
      });
      list = [created];
    }
    projects.value = list;
    activeProjectId.value = list[0]?.id || '';
    if (activeProjectId.value) await loadProject(activeProjectId.value);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    loading.value = false;
  }
}

async function changeProject() {
  if (!activeProjectId.value) return;
  error.value = '';
  try {
    await loadProject(activeProjectId.value);
  } catch (err) {
    error.value = (err as Error).message;
  }
}

async function createProject() {
  busy.value = true;
  error.value = '';
  try {
    const created = await api.createProject({
      name: `QA Project ${projects.value.length + 1}`,
      url: 'https://example.com',
      swatch: 'violet',
    });
    projects.value = [created, ...projects.value];
    activeProjectId.value = created.id;
    await loadProject(created.id);
    tab.value = 'settings';
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function saveSettings() {
  if (!activeProject.value) return;
  busy.value = true;
  error.value = '';
  try {
    const saved = await api.updateProjectSettings(activeProject.value.id, {
      name: settings.value.name,
      url: settings.value.url,
      testingNotes: settings.value.testingNotes,
      credential:
        settings.value.username || settings.value.password
          ? {
              username: settings.value.username,
              password: settings.value.password || undefined,
            }
          : undefined,
    });
    projects.value = projects.value.map((project) => (project.id === saved.project.id ? saved.project : project));
    credential.value = saved.credential;
    settings.value.password = '';
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function sendMessage() {
  const text = message.value.trim();
  if (!activeProject.value || !text) return;
  busy.value = true;
  error.value = '';
  try {
    const response = await api.sendChat(activeProject.value.id, text);
    chat.value = [...chat.value, response.user, response.agent];
    message.value = '';
    tasks.value = await api.listTasks(activeProject.value.id);
    if (response.task) selectedTaskId.value = response.task.id;
    if (response.sessionId) watchSession(response.sessionId);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function runAgent() {
  if (!activeProject.value) return;
  busy.value = true;
  error.value = '';
  try {
    const prompt =
      selectedTask.value
        ? `Investigate QA task: ${selectedTask.value.title}\n\n${selectedTask.value.summary}`
        : message.value.trim() || `Investigate ${activeProject.value.url} and capture QA evidence.`;
    if (selectedTask.value && selectedTask.value.status !== 'in_progress') {
      const updated = await api.updateTask(selectedTask.value.id, { status: 'in_progress' });
      tasks.value = tasks.value.map((item) => (item.id === updated.id ? updated : item));
    }
    const session = await api.startSession(activeProject.value.id, {
      prompt,
      url: activeProject.value.url,
      maxSteps: 6,
      mode: 'playwright',
      headless: true,
    });
    watchSession(session.id);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function addQuickTask() {
  const text = quickTask.value.trim();
  if (!activeProject.value || !text) return;
  busy.value = true;
  error.value = '';
  try {
    const task = await api.createTask(activeProject.value.id, {
      title: text.slice(0, 90),
      summary: text,
      status: 'inbox',
      severity: 'medium',
      confidence: 'low',
      pageUrl: activeProject.value.url,
      actualBehavior: text,
      expectedBehavior: 'Needs QA confirmation.',
      reproductionSteps: [`Open ${activeProject.value.url}`, `Investigate: ${text}`],
    });
    tasks.value = [task, ...tasks.value];
    selectedTaskId.value = task.id;
    quickTask.value = '';
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function updateStatus(task: ApiQaTask, status: ApiTaskStatus) {
  if (task.status === status) return;
  busy.value = true;
  error.value = '';
  try {
    const updated = await api.updateTask(task.id, { status });
    tasks.value = tasks.value.map((item) => (item.id === updated.id ? updated : item));
    if (selectedTask.value?.id === updated.id) comments.value = await api.listTaskComments(updated.id);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function addComment() {
  const text = commentDraft.value.trim();
  if (!selectedTask.value || !text) return;
  busy.value = true;
  error.value = '';
  try {
    const comment = await api.addTaskComment(selectedTask.value.id, text);
    comments.value = [...comments.value, comment];
    commentDraft.value = '';
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

watch(
  () => selectedTask.value?.id,
  async (taskId) => {
    comments.value = [];
    if (!taskId) return;
    try {
      comments.value = await api.listTaskComments(taskId);
    } catch (err) {
      error.value = (err as Error).message;
    }
  },
);

onMounted(boot);
onUnmounted(() => {
  closeSessionStream?.();
});
</script>

<template>
  <div class="app-frame">
    <div v-if="loading" class="startup">
      <div class="loader-panel">
        <strong>MrQA</strong>
        <span>Opening local QA workspace</span>
      </div>
    </div>

    <template v-else>
      <header class="topbar">
        <div class="identity">
          <div class="logo-mark" aria-hidden="true">
            <span class="tux-head"></span>
            <span class="tux-shirt"></span>
            <span class="tux-lapel left"></span>
            <span class="tux-lapel right"></span>
            <span class="tux-bow left"></span>
            <span class="tux-bow right"></span>
          </div>
          <div>
            <strong>MrQA</strong>
            <span>Local QA Agent</span>
          </div>
        </div>

        <nav class="nav-tabs" aria-label="Main navigation">
          <button :class="{ active: tab === 'qa' }" @click="tab = 'qa'">QA Console</button>
          <button :class="{ active: tab === 'settings' }" @click="tab = 'settings'">Settings</button>
        </nav>

        <div class="project-switcher">
          <select v-model="activeProjectId" @change="changeProject">
            <option v-for="project in projects" :key="project.id" :value="project.id">
              {{ project.name }}
            </option>
          </select>
          <button class="secondary" :disabled="busy" @click="createProject">New Project</button>
        </div>
      </header>

      <div v-if="error" class="error-strip">{{ error }}</div>

      <main v-if="tab === 'qa'" class="qa-layout">
        <section class="chat-surface">
          <div class="surface-header">
            <div>
              <p class="eyebrow">Agent Chat</p>
              <h1>Diagnose the issue. Ship the task.</h1>
            </div>
            <div class="status-cluster">
              <span>{{ credential ? 'Credential ready' : 'No credential' }}</span>
              <span>{{ activeProject?.url }}</span>
            </div>
          </div>

          <div class="stats-row">
            <div>
              <span>{{ tasks.length }}</span>
              <small>Total tasks</small>
            </div>
            <div>
              <span>{{ failedCount }}</span>
              <small>Failed</small>
            </div>
            <div>
              <span>{{ readyCount }}</span>
              <small>Ready</small>
            </div>
            <div>
              <span>{{ needsHelpCount }}</span>
              <small>Needs help</small>
            </div>
          </div>

          <div class="conversation">
            <div v-if="chat.length === 0" class="empty-prompt">
              <strong>Start with whatever you have.</strong>
              <span>“Checkout is broken,” a page path, repro notes, or a screenshot description is enough to create a real QA task.</span>
            </div>
            <article v-for="item in chat" :key="item.id" :class="['bubble', item.role]">
              <div class="bubble-meta">{{ item.role === 'agent' ? 'MrQA' : 'You' }} · {{ timeLabel(item.ts) }}</div>
              <p>{{ item.text }}</p>
            </article>
          </div>

          <form class="composer" @submit.prevent="sendMessage">
            <textarea
              v-model="message"
              placeholder="Describe the issue, expected behavior, actual behavior, or where MrQA should investigate."
            />
            <button class="primary" :disabled="busy || !message.trim()">Send</button>
          </form>
        </section>

        <section class="agent-surface">
          <div class="agent-head">
            <div>
              <p class="eyebrow">Live Agent View</p>
              <h2>Watch the QA agent work</h2>
            </div>
            <button class="primary" :disabled="busy || !activeProject" @click="runAgent">
              {{ sessionStatus === 'running' ? 'Running' : 'Run Agent' }}
            </button>
          </div>

          <div class="browser-stage">
            <img
              v-if="liveFrame"
              :src="`data:image/jpeg;base64,${liveFrame.jpeg}`"
              :alt="liveFrame.title || liveFrame.url"
            />
            <div v-else class="browser-placeholder">
              <strong>No live browser frame yet.</strong>
              <span>Click Run Agent, or ask MrQA to map, explore, test, or run a check. The page view appears here while it clicks around.</span>
            </div>
          </div>

          <div class="agent-meta">
            <div>
              <span>Status</span>
              <strong>{{ sessionStatus }}</strong>
            </div>
            <div>
              <span>Step</span>
              <strong>{{ liveFrame?.step || 0 }}</strong>
            </div>
            <div>
              <span>Page</span>
              <strong>{{ liveFrame?.title || liveFrame?.url || 'Waiting' }}</strong>
            </div>
          </div>

          <section class="thought-panel">
            <div class="thought-title">
              <p class="eyebrow">Agent Thinking / Process</p>
              <span>Visible actions, decisions, and evidence events</span>
            </div>
            <div class="thought-log">
              <article v-for="entry in liveLogs" :key="entry.id">
                <b>{{ entry.kind }}</b>
                <p>{{ entry.text }}</p>
                <time>{{ timeLabel(entry.ts) }}</time>
              </article>
              <div v-if="liveLogs.length === 0" class="empty-log">
                Agent reasoning summaries, click decisions, and evidence events will show here when a run starts.
              </div>
            </div>
          </section>
        </section>

        <aside class="right-rail">
          <section class="board-surface">
            <div class="board-tools">
              <div>
                <p class="eyebrow">Task Board</p>
                <h2>QA pipeline</h2>
              </div>
              <form class="quick-add" @submit.prevent="addQuickTask">
                <input v-model="quickTask" placeholder="Quick issue" />
                <button class="secondary" :disabled="busy || !quickTask.trim()">Add</button>
              </form>
            </div>

            <div class="board-columns">
              <section v-for="column in columns" :key="column.id" class="lane">
                <header>
                  <span>{{ column.label }}</span>
                  <b>{{ tasksFor(column.id).length }}</b>
                </header>
                <button
                  v-for="task in tasksFor(column.id)"
                  :key="task.id"
                  :class="['task-tile', { selected: selectedTask?.id === task.id }]"
                  @click="selectedTaskId = task.id"
                >
                  <strong>{{ task.title }}</strong>
                  <span>{{ task.severity || 'medium' }} · {{ task.confidence || 'low' }} confidence</span>
                </button>
              </section>
            </div>
          </section>

          <section class="detail-surface">
            <template v-if="selectedTask">
              <div class="detail-head">
                <div>
                  <p class="eyebrow">{{ statusLabel(selectedTask.status) }}</p>
                  <h2>{{ selectedTask.title }}</h2>
                </div>
                <select :value="selectedTask.status" @change="updateStatus(selectedTask, ($event.target as HTMLSelectElement).value as ApiTaskStatus)">
                  <option v-for="column in columns" :key="column.id" :value="column.id">
                    {{ column.label }}
                  </option>
                </select>
              </div>

              <div class="detail-body">
                <section>
                  <h3>Summary</h3>
                  <p>{{ selectedTask.summary }}</p>
                </section>
                <section>
                  <h3>Expected</h3>
                  <p>{{ selectedTask.expectedBehavior || 'Not specified yet.' }}</p>
                </section>
                <section>
                  <h3>Actual</h3>
                  <p>{{ selectedTask.actualBehavior || 'Not specified yet.' }}</p>
                </section>
                <section>
                  <h3>Reproduction Steps</h3>
                  <ol>
                    <li v-for="(step, index) in selectedTask.reproductionSteps" :key="`${step}-${index}`">
                      {{ step }}
                    </li>
                    <li v-if="selectedTask.reproductionSteps.length === 0">No steps captured yet.</li>
                  </ol>
                </section>
              </div>

              <div class="comment-panel">
                <h3>Comments</h3>
                <article v-for="comment in comments" :key="comment.id">
                  <strong>{{ comment.authorType === 'agent' ? 'MrQA' : 'You' }}</strong>
                  <p>{{ comment.body }}</p>
                </article>
                <form @submit.prevent="addComment">
                  <input v-model="commentDraft" placeholder="Add context or a QA note" />
                  <button class="secondary" :disabled="busy || !commentDraft.trim()">Post</button>
                </form>
              </div>
            </template>

            <div v-else class="empty-detail">
              Select a task to inspect the QA handoff.
            </div>
          </section>
        </aside>
      </main>

      <main v-else class="settings-layout">
        <section class="settings-main">
          <p class="eyebrow">Project Settings</p>
          <h1>Tell MrQA where to work.</h1>
          <p class="intro">This local build uses a single permanent account and stores data in JSON files under the project database folder.</p>

          <form class="settings-grid" @submit.prevent="saveSettings">
            <label>
              <span>Project name</span>
              <input v-model="settings.name" />
            </label>
            <label>
              <span>Website URL</span>
              <input v-model="settings.url" />
            </label>
            <label>
              <span>Username</span>
              <input v-model="settings.username" />
            </label>
            <label>
              <span>Password</span>
              <input
                v-model="settings.password"
                type="password"
                :placeholder="credential ? 'Saved. Enter a new password to replace it.' : ''"
              />
            </label>
            <label class="wide">
              <span>Testing notes</span>
              <textarea v-model="settings.testingNotes" />
            </label>
            <div class="settings-footer">
              <span>{{ credential ? `Credential configured for ${credential.username || 'default account'}` : 'No credential configured' }}</span>
              <button class="primary" :disabled="busy">Save settings</button>
            </div>
          </form>
        </section>

        <aside class="future-panel">
          <p class="eyebrow">Coming Soon</p>
          <h2>Multi-account QA</h2>
          <p>Low, mid, high-tier, admin, and custom accounts will run the same checks to catch permission bugs.</p>
          <div class="future-account">Low tier</div>
          <div class="future-account">Mid tier</div>
          <div class="future-account">High tier</div>
          <div class="future-account">Admin</div>
        </aside>
      </main>
    </template>
  </div>
</template>
