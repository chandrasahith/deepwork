import { supabase } from "./supabase";

export type TaskItem = {
  id: number;
  syncId: string;
  text: string;
  description: string;
  date: Date | null;
  completed: boolean;
  updatedAt?: string;
};

export type SessionHistory = {
  syncId: string;
  sessionDate: string;
  startedTime: string;
  duration: string;
  focusTime: string;
  selectedApps: string[];
};

type CloudTask = Omit<TaskItem, "id" | "date"> & { date: string | null };
type CloudSession = SessionHistory;

type WorkspaceRow = {
  tasks: unknown;
  session_history: unknown;
  deleted_task_ids: unknown;
};

export function createSyncId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

type LocalWorkspaceCache = {
  tasks: TaskItem[];
  sessionHistory: SessionHistory[];
  deletedTaskIds: string[];
};

export function readLocalWorkspaceCache(userId: string): LocalWorkspaceCache {
  const prefix = `deepwork.account.${userId}.`;
  try {
    const storedTasks = JSON.parse(localStorage.getItem(`${prefix}tasks`) ?? "[]") as Partial<TaskItem>[];
    const tasks = storedTasks.map((task, index) => {
      const date = typeof task.date === "string" ? new Date(task.date) : null;
      return {
        id: typeof task.id === "number" ? task.id : index + 1,
        syncId: typeof task.syncId === "string" ? task.syncId : createSyncId(),
        text: typeof task.text === "string" ? task.text : "",
        description: typeof task.description === "string" ? task.description : "",
        date: date && !Number.isNaN(date.getTime()) ? date : null,
        completed: task.completed === true,
        updatedAt: typeof task.updatedAt === "string" ? task.updatedAt : "1970-01-01T00:00:00.000Z",
      };
    }).filter((task) => task.text.trim().length > 0);
    const sessions = JSON.parse(localStorage.getItem(`${prefix}sessionHistory`) ?? "[]") as Partial<SessionHistory>[];
    const sessionHistory = sessions.map((session) => ({
      syncId: typeof session.syncId === "string" ? session.syncId : createSyncId(),
      sessionDate: typeof session.sessionDate === "string" ? session.sessionDate : "",
      startedTime: typeof session.startedTime === "string" ? session.startedTime : "",
      duration: typeof session.duration === "string" ? session.duration : "",
      focusTime: typeof session.focusTime === "string" ? session.focusTime : "",
      selectedApps: Array.isArray(session.selectedApps) ? session.selectedApps.filter((app): app is string => typeof app === "string") : [],
    }));
    const storedDeletedIds = JSON.parse(localStorage.getItem(`${prefix}deletedTaskIds`) ?? "[]");
    return {
      tasks,
      sessionHistory,
      deletedTaskIds: Array.isArray(storedDeletedIds) ? storedDeletedIds.filter((id): id is string => typeof id === "string") : [],
    };
  } catch {
    return { tasks: [], sessionHistory: [], deletedTaskIds: [] };
  }
}

export function saveLocalWorkspaceCache(userId: string, cache: LocalWorkspaceCache): void {
  const prefix = `deepwork.account.${userId}.`;
  try {
    localStorage.setItem(`${prefix}tasks`, JSON.stringify(cache.tasks));
    localStorage.setItem(`${prefix}sessionHistory`, JSON.stringify(cache.sessionHistory));
    localStorage.setItem(`${prefix}deletedTaskIds`, JSON.stringify(cache.deletedTaskIds));
  } catch (error) {
    console.error("Could not save this account's local workspace cache:", error);
  }
}

function toCloudTasks(tasks: TaskItem[]): CloudTask[] {
  return tasks.map(({ syncId, text, description, date, completed, updatedAt }) => ({
    syncId,
    text,
    description,
    date: date?.toISOString() ?? null,
    completed,
    updatedAt: updatedAt ?? "1970-01-01T00:00:00.000Z",
  }));
}

function displayApplicationName(application: string): string {
  return application.split(/[\\/]/).pop()?.replace(/\.exe$/i, "") ?? application;
}

function toCloudSessions(sessions: SessionHistory[]): CloudSession[] {
  return sessions.map((session) => ({
    ...session,
    // Store app names only. Local executable paths stay on this device.
    selectedApps: session.selectedApps.map(displayApplicationName),
  }));
}

function mergeTasks(localTasks: TaskItem[], remoteValue: unknown, deletedIds: string[]): TaskItem[] {
  const remoteTasks = Array.isArray(remoteValue) ? remoteValue as Partial<CloudTask>[] : [];
  const merged = new Map(localTasks.map((task) => [task.syncId, task]));
  let nextId = Math.max(0, ...localTasks.map((task) => task.id)) + 1;

  for (const task of remoteTasks) {
    if (!task.syncId || typeof task.text !== "string" || merged.has(task.syncId)) continue;
    const parsedDate = typeof task.date === "string" ? new Date(task.date) : null;
    const existing = merged.get(task.syncId);
    const remoteUpdatedAt = typeof task.updatedAt === "string" ? task.updatedAt : "1970-01-01T00:00:00.000Z";
    const localUpdatedAt = existing?.updatedAt ?? "1970-01-01T00:00:00.000Z";
    if (existing && Date.parse(localUpdatedAt) >= Date.parse(remoteUpdatedAt)) continue;
    merged.set(task.syncId, {
      id: existing?.id ?? nextId++,
      syncId: task.syncId,
      text: task.text,
      description: typeof task.description === "string" ? task.description : "",
      date: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null,
      completed: task.completed === true,
      updatedAt: remoteUpdatedAt,
    });
  }

  return [...merged.values()].filter((task) => !deletedIds.includes(task.syncId));
}

function mergeSessions(localSessions: SessionHistory[], remoteValue: unknown): SessionHistory[] {
  const remoteSessions = Array.isArray(remoteValue) ? remoteValue as Partial<CloudSession>[] : [];
  const merged = new Map(localSessions.map((session) => [session.syncId, session]));

  for (const session of remoteSessions) {
    if (!session.syncId || typeof session.sessionDate !== "string" || merged.has(session.syncId)) continue;
    merged.set(session.syncId, {
      syncId: session.syncId,
      sessionDate: session.sessionDate,
      startedTime: typeof session.startedTime === "string" ? session.startedTime : "",
      duration: typeof session.duration === "string" ? session.duration : "",
      focusTime: typeof session.focusTime === "string" ? session.focusTime : "",
      selectedApps: Array.isArray(session.selectedApps)
        ? session.selectedApps.filter((app): app is string => typeof app === "string")
        : [],
    });
  }

  return [...merged.values()];
}

export async function loadCloudWorkspace(userId: string, localTasks: TaskItem[], localSessions: SessionHistory[], localDeletedIds: string[]) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase
    .from("user_workspace_data")
    .select("tasks, session_history, deleted_task_ids")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;

  const row = data as WorkspaceRow | null;
  const deletedTaskIds = [...new Set([
    ...localDeletedIds,
    ...(Array.isArray(row?.deleted_task_ids) ? row.deleted_task_ids.filter((id): id is string => typeof id === "string") : []),
  ])];
  return {
    tasks: mergeTasks(localTasks, row?.tasks, deletedTaskIds),
    sessionHistory: mergeSessions(localSessions, row?.session_history),
    deletedTaskIds,
  };
}

export async function saveCloudWorkspace(userId: string, tasks: TaskItem[], sessions: SessionHistory[], localDeletedIds: string[]) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error: loadError } = await supabase
    .from("user_workspace_data")
    .select("tasks, session_history, deleted_task_ids")
    .eq("user_id", userId)
    .maybeSingle();
  if (loadError) throw loadError;
  const row = data as WorkspaceRow | null;
  const deletedTaskIds = [...new Set([
    ...localDeletedIds,
    ...(Array.isArray(row?.deleted_task_ids) ? row.deleted_task_ids.filter((id): id is string => typeof id === "string") : []),
  ])];
  const mergedTasks = mergeTasks(tasks, row?.tasks, deletedTaskIds);
  const mergedSessions = mergeSessions(sessions, row?.session_history);
  const { error } = await supabase.from("user_workspace_data").upsert({
    user_id: userId,
    tasks: toCloudTasks(mergedTasks),
    session_history: toCloudSessions(mergedSessions),
    deleted_task_ids: deletedTaskIds,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
  return { tasks: mergedTasks, sessionHistory: mergedSessions, deletedTaskIds };
}
