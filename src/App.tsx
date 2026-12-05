import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { User } from "@supabase/supabase-js";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import "./App.css";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import {
  createSyncId,
  loadCloudWorkspace,
  readLocalWorkspaceCache,
  saveLocalWorkspaceCache,
  saveCloudWorkspace,
  type SessionHistory,
  type TaskItem,
} from "./lib/workspaceSync";

type Screen = "welcome" | "download" | "auth" | "account" | "home" | "work" | "tasks" | "history" | "timer" | "applications" | "session";
type Application = {
  name: string;
  path: string;
  executable: string | null;
};
function App() {
    const isDesktopApp = isTauri();
    const currentPath = window.location.pathname.replace(/\/+$/, "") || "/";
    const isBrowserWelcome = !isDesktopApp && (currentPath === "/" || currentPath === "/welcome");
    const windowsInstallerHref = "https://github.com/chandrasahith/deepwork/releases/latest/download/deepwork-windows-setup.exe";
    const windowsDownloadPageHref = import.meta.env.DEV
      ? `${window.location.origin}/download`
      : "https://deepwork-workspace.vercel.app/download";
    const windowsDownloadHref = isDesktopApp
      ? windowsDownloadPageHref
      : "/download";
    
    const warningSentRef = useRef(false);
    
    const disallowedChecksRef = useRef(0);
    
    const lastAllowedApplicationRef = useRef<string | null>(null);
  const [screen, setScreen] = useState<Screen>(() => {
    return !isDesktopApp && currentPath === "/download" ? "download" : "welcome";
  });
  const [authMode, setAuthMode] = useState<"login" | "signup" | "reset" | "newPassword">("login");
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [authFeedback, setAuthFeedback] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState("");
  const authUserIdRef = useRef(authUser?.id);
  authUserIdRef.current = authUser?.id;
  const [workspaceOwnerId, setWorkspaceOwnerId] = useState<string | null>(() => localStorage.getItem("deepwork.workspaceOwnerId"));
  const workspaceOwnerIdRef = useRef(workspaceOwnerId);
  workspaceOwnerIdRef.current = workspaceOwnerId;
  const [cloudSyncStatus, setCloudSyncStatus] = useState<"local" | "syncing" | "synced" | "error">("local");
  const [cloudSyncMessage, setCloudSyncMessage] = useState("");
  const [cloudDataReadyUserId, setCloudDataReadyUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    let mounted = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setAuthUser(session?.user ?? null);
      if (event === "PASSWORD_RECOVERY") {
        setAuthMode("newPassword");
        setScreen("auth");
      }
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) console.error("Could not restore the account session:", error);
      setAuthUser(data.session?.user ?? null);
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const accountFirstName = authUser?.user_metadata?.first_name?.trim()
    || authUser?.email?.split("@")[0]
    || "";
  const [firstNameDraft, setFirstNameDraft] = useState(accountFirstName);
  useEffect(() => {
    setFirstNameDraft(accountFirstName);
  }, [accountFirstName]);
  const [isNavigating] = useState(false);
  const HISTORY_PAGE_SIZE = 10;
  const [hours, setHours] = useState(0);
const [minutes, setMinutes] = useState(2);
const [seconds, setSeconds] = useState(0);
const [sessionSeconds, setSessionSeconds] = useState(0);
const [focusedSeconds, setFocusedSeconds] = useState(0);
const [, setPausedSeconds] = useState(0);
const [plannedSessionSeconds, setPlannedSessionSeconds] = useState(0);
const [applications, setApplications] = useState<string[]>([]);
const [taskText, setTaskText] = useState("");
const [showTaskForm, setShowTaskForm] = useState(false);
const [draftTaskText, setDraftTaskText] = useState("");
const [draftTaskDescription, setDraftTaskDescription] = useState("");
const [draftTaskDate, setDraftTaskDate] = useState<Date | null>(null);
const [taskDescription, setTaskDescription] = useState("");
const MAX_DESCRIPTION_LENGTH = 250;
const [showDescriptionInput, setShowDescriptionInput] = useState(false);
const [editingTaskDescription, setEditingTaskDescription] = useState("");
const [activeApplication, setActiveApplication] = useState<string | null>(null);
const [showAppSwitcher, setShowAppSwitcher] = useState(false);
const [isTimerExpanded, setIsTimerExpanded] = useState(false);
const [timerOnlyControlsVisible, setTimerOnlyControlsVisible] = useState(false);
const [showSessionTaskForm, setShowSessionTaskForm] = useState(false);
const [appSwitcherIndex, setAppSwitcherIndex] = useState(0);
const appSwitcherIndexRef = useRef(0);
const appSwitcherOpenRef = useRef(false);
const workspaceContentRef = useRef<HTMLElement | null>(null);
const timerOnlyControlsTimeoutRef = useRef<number | null>(null);
const timerOnlyToolbarRef = useRef<HTMLElement | null>(null);

const revealTimerOnlyControls = () => {
  setTimerOnlyControlsVisible(true);
  if (timerOnlyControlsTimeoutRef.current !== null) {
    window.clearTimeout(timerOnlyControlsTimeoutRef.current);
  }
  timerOnlyControlsTimeoutRef.current = window.setTimeout(() => {
    if (!timerOnlyToolbarRef.current?.contains(document.activeElement)) {
      setTimerOnlyControlsVisible(false);
    }
    timerOnlyControlsTimeoutRef.current = null;
  }, 2400);
};

const resizeActiveEmbeddedApplication = async (application = activeApplication) => {
  if (!isDesktopApp) return;
  const workspace = workspaceContentRef.current;
  if (!workspace) return;

  const rect = workspace.getBoundingClientRect();
  const scaleFactor = window.devicePixelRatio || 1;
  if (rect.width <= 0 || rect.height <= 0) return;

  await invoke(usesExternalWindow(application ?? "")
    ? "position_external_application_window"
    : "resize_embedded_window", {
    x: Math.round(rect.left * scaleFactor),
    y: Math.round(rect.top * scaleFactor),
    width: Math.round(rect.width * scaleFactor),
    height: Math.round(rect.height * scaleFactor),
  });
};


useEffect(() => {
  const workspace = workspaceContentRef.current;

  if (!isDesktopApp || !workspace || !activeApplication) {
    return;
  }

  let resizeFrame = 0;
  let disposed = false;

  const syncEmbeddedWindow = () => {
    cancelAnimationFrame(resizeFrame);

    resizeFrame = requestAnimationFrame(async () => {
      if (disposed) return;

      const rect = workspace.getBoundingClientRect();
      const scaleFactor = window.devicePixelRatio || 1;

      if (rect.width <= 0 || rect.height <= 0) return;

      const cutouts = showAppSwitcher
        ? []
        : Array.from(
            document.querySelectorAll<HTMLElement>(
              ".session-timer-controls, .session-task-popover"
            )
          ).flatMap((element) => {
            const overlay = element.getBoundingClientRect();
            const left = Math.max(0, overlay.left - rect.left);
            const top = Math.max(0, overlay.top - rect.top);
            const right = Math.min(rect.width, overlay.right - rect.left);
            const bottom = Math.min(rect.height, overlay.bottom - rect.top);

            if (right <= left || bottom <= top) return [];
            return [{
              x: Math.floor(left * scaleFactor),
              y: Math.floor(top * scaleFactor),
              width: Math.ceil((right - left) * scaleFactor),
              height: Math.ceil((bottom - top) * scaleFactor),
            }];
          });

      try {
        await invoke(usesExternalWindow(activeApplication)
          ? "position_external_application_window"
          : "resize_embedded_window", {
          x: Math.round(rect.left * scaleFactor),
          y: Math.round(rect.top * scaleFactor),
          width: Math.round(rect.width * scaleFactor),
          height: Math.round(rect.height * scaleFactor),
        });
        await invoke("set_embedded_window_cutouts", { rects: cutouts });
      } catch (error) {
        console.error("Failed to position embedded application or controls:", error);
      }
    });
  };

  const observer = new ResizeObserver(syncEmbeddedWindow);
  observer.observe(workspace);
  document
    .querySelectorAll<HTMLElement>(".session-timer-controls, .session-task-popover")
    .forEach((element) => observer.observe(element));
  window.addEventListener("resize", syncEmbeddedWindow);
  syncEmbeddedWindow();

  return () => {
    disposed = true;
    observer.disconnect();
    cancelAnimationFrame(resizeFrame);
    window.removeEventListener("resize", syncEmbeddedWindow);
  };
}, [activeApplication, isTimerExpanded, showSessionTaskForm, showAppSwitcher]);



function getProcessName(application: string): string {
  const normalized = application.toLowerCase();

  if (normalized.includes("chrome")) {
    return "chrome.exe";
  }

  if (
    normalized.includes("visual studio code") ||
    normalized.includes("vscode") ||
    normalized === "code"
  ) {
    return "Code.exe";
  }

  if (normalized.includes("myasus")) {
    return "AsusMyASUS.exe";
  }

  return application;
}

function usesExternalWindow(application: string): boolean {
  return application.toLowerCase().replace(/[^a-z0-9]/g, "").includes("myasus");
}

const [tasks, setTasks] = useState<TaskItem[]>(() => {
  try {
    const stored = JSON.parse(localStorage.getItem("deepwork.tasks") ?? "[]") as Partial<TaskItem>[];
    return stored.map((task, index) => {
      const parsedDate = typeof task.date === "string" ? new Date(task.date) : null;
      return {
        id: typeof task.id === "number" ? task.id : index + 1,
        syncId: typeof task.syncId === "string" && task.syncId ? task.syncId : createSyncId(),
        text: typeof task.text === "string" ? task.text : "",
        description: typeof task.description === "string" ? task.description : "",
        date: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null,
        completed: task.completed === true,
        updatedAt: typeof task.updatedAt === "string" ? task.updatedAt : "1970-01-01T00:00:00.000Z",
      };
    }).filter((task) => task.text.trim().length > 0);
  } catch {
    return [];
  }
});
const [deletedTaskSyncIds, setDeletedTaskSyncIds] = useState<string[]>(() => {
  try {
    const stored = JSON.parse(localStorage.getItem("deepwork.deletedTaskSyncIds") ?? "[]");
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
  } catch { return []; }
});
const deletedTaskSyncIdsRef = useRef(deletedTaskSyncIds);
deletedTaskSyncIdsRef.current = deletedTaskSyncIds;
useEffect(() => {
  try { localStorage.setItem("deepwork.deletedTaskSyncIds", JSON.stringify(deletedTaskSyncIds)); }
  catch (error) { console.error("Could not save local task deletion records:", error); }
}, [deletedTaskSyncIds]);
const tasksRef = useRef(tasks);
tasksRef.current = tasks;
const updateTasks = (updater: (current: TaskItem[]) => TaskItem[]) => {
  setTasks((current) => {
    const previousBySyncId = new Map(current.map((task) => [task.syncId, task]));
    const now = new Date().toISOString();
    return updater(current).map((task) => {
      const previous = previousBySyncId.get(task.syncId);
      const changed = !previous
        || previous.text !== task.text
        || previous.description !== task.description
        || previous.date?.getTime() !== task.date?.getTime()
        || previous.completed !== task.completed;
      return changed ? { ...task, updatedAt: now } : task;
    });
  });
};
useEffect(() => {
  try {
    localStorage.setItem("deepwork.tasks", JSON.stringify(tasks));
  } catch (error) {
    console.error("Could not save local tasks:", error);
  }
}, [tasks]);

const [openTaskMenuId, setOpenTaskMenuId] = useState<number | null>(null);
const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
const [editingTaskText, setEditingTaskText] = useState("");
const [nextTaskId, setNextTaskId] = useState(() => Math.max(0, ...tasks.map((task) => task.id)) + 1);
const [taskSort, setTaskSort] = useState("dueSoonest");
const [showTaskDatePicker, setShowTaskDatePicker] = useState(false);
const [activeTaskId, setActiveTaskId] = useState<number | null>(null);
const [selectedTaskDate, setSelectedTaskDate] = useState(new Date());
const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth());
const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
const [showMonthYearWheels, setShowMonthYearWheels] = useState(false);
const monthNames = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const changeCalendarMonth = (direction: number) => {
  setCalendarMonth((month) =>
    Math.max(0, Math.min(11, month + direction))
  );
};

const changeCalendarYear = (difference: number) => {
  setCalendarYear((currentYear) => currentYear + difference);
};
const selectCalendarMonthYear = () => {
  setSelectedTaskDate(
    new Date(calendarYear, calendarMonth, selectedTaskDate.getDate())
  );
  setShowMonthYearWheels(false);
};
const [reworkSession, setReworkSession] =useState<SessionHistory | null>(null);
const [sessionHistory, setSessionHistory] = useState<SessionHistory[]>([]);
const sessionHistoryRef = useRef(sessionHistory);
sessionHistoryRef.current = sessionHistory;
const [localHistoryReady, setLocalHistoryReady] = useState(false);
useEffect(() => {
  if (!localHistoryReady || !workspaceOwnerId) return;
  localStorage.setItem("deepwork.workspaceOwnerId", workspaceOwnerId);
  saveLocalWorkspaceCache(workspaceOwnerId, {
    tasks,
    sessionHistory,
    deletedTaskIds: deletedTaskSyncIds,
  });
}, [workspaceOwnerId, localHistoryReady, tasks, sessionHistory, deletedTaskSyncIds]);
useEffect(() => {
  let cancelled = false;
  const loadHistory = async () => {
    let history: SessionHistory[] = [];
    const readLocalHistory = () => {
      try {
        const stored = JSON.parse(localStorage.getItem("deepwork.sessionHistory") ?? "[]") as Partial<SessionHistory>[];
        return stored.map((session) => ({
          syncId: typeof session.syncId === "string" && session.syncId ? session.syncId : createSyncId(),
          sessionDate: typeof session.sessionDate === "string" ? session.sessionDate : "",
          startedTime: typeof session.startedTime === "string" ? session.startedTime : "",
          duration: typeof session.duration === "string" ? session.duration : "",
          focusTime: typeof session.focusTime === "string" ? session.focusTime : "",
          selectedApps: Array.isArray(session.selectedApps) ? session.selectedApps.filter((app): app is string => typeof app === "string") : [],
        }));
      } catch (error) {
        console.error("Failed to load local session history:", error);
        return [];
      }
    };

    if (isDesktopApp) {
      try {
        const savedHistory = await invoke<{
  sync_id?: string;
  session_date: string;
  started_time: string;
  duration: string;
  focus_time: string;
  selected_apps: string[];
}[]>("load_history");

      history = savedHistory.map((session) => ({
        syncId: session.sync_id || createSyncId(),
        sessionDate: session.session_date,
        startedTime: session.started_time,
        duration: session.duration,
        focusTime: session.focus_time,
        selectedApps: session.selected_apps,
      }));
      } catch (error) {
        console.error("Could not load desktop session history; using the local copy:", error);
        history = readLocalHistory();
      }
    } else {
      history = readLocalHistory();
    }
    if (!cancelled) {
      setSessionHistory(history);
      setLocalHistoryReady(true);
    }
  };

  void loadHistory();
  return () => { cancelled = true; };
}, []);
const [historyPage, setHistoryPage] = useState(1);
useEffect(() => {
  if (!localHistoryReady) return;
  try {
    localStorage.setItem("deepwork.sessionHistory", JSON.stringify(sessionHistory));
  } catch (error) {
    console.error("Could not save local session history:", error);
  }
  if (isDesktopApp) void invoke("save_history", {
    history: sessionHistory.map((session) => ({
      sync_id: session.syncId,
      session_date: session.sessionDate,
      started_time: session.startedTime,
      duration: session.duration,
      focus_time: session.focusTime,
      selected_apps: session.selectedApps,
    })),
  }).catch((error) => console.error("Could not save desktop session history:", error));
}, [sessionHistory, localHistoryReady]);

useEffect(() => {
  const userId = authUser?.id;
  if (!userId || !supabase) {
    setCloudDataReadyUserId(null);
    setCloudSyncStatus("local");
    setCloudSyncMessage("");
    return;
  }
  if (!localHistoryReady) return;

  let active = true;
  setCloudDataReadyUserId(null);
  setCloudSyncStatus("syncing");
  setCloudSyncMessage("");
  let localTasks = tasksRef.current;
  let localSessions = sessionHistoryRef.current;
  let localDeletedIds = deletedTaskSyncIdsRef.current;
  const currentOwnerId = workspaceOwnerIdRef.current;
  if (currentOwnerId && currentOwnerId !== userId) {
    saveLocalWorkspaceCache(currentOwnerId, {
      tasks: localTasks,
      sessionHistory: localSessions,
      deletedTaskIds: localDeletedIds,
    });
    const targetCache = readLocalWorkspaceCache(userId);
    localTasks = targetCache.tasks;
    localSessions = targetCache.sessionHistory;
    localDeletedIds = targetCache.deletedTaskIds;
    setTasks(localTasks);
    setSessionHistory(localSessions);
    setDeletedTaskSyncIds(localDeletedIds);
    setNextTaskId(Math.max(0, ...localTasks.map((task) => task.id)) + 1);
    setWorkspaceOwnerId(userId);
    workspaceOwnerIdRef.current = userId;
    try { localStorage.setItem("deepwork.workspaceOwnerId", userId); } catch {}
  }
  void loadCloudWorkspace(userId, localTasks, localSessions, localDeletedIds).then((workspace) => {
    if (!active) return;
    setTasks(workspace.tasks);
    setSessionHistory(workspace.sessionHistory);
    setDeletedTaskSyncIds(workspace.deletedTaskIds);
    setNextTaskId(Math.max(0, ...workspace.tasks.map((task) => task.id)) + 1);
    setWorkspaceOwnerId(userId);
    workspaceOwnerIdRef.current = userId;
    try { localStorage.setItem("deepwork.workspaceOwnerId", userId); } catch {}
    setCloudDataReadyUserId(userId);
  }).catch((error) => {
    if (!active) return;
    console.error("Could not load account workspace data:", error);
    setCloudSyncStatus("error");
    const message = typeof error === "object" && error !== null && "message" in error
      ? String((error as { message: unknown }).message)
      : String(error);
    setCloudSyncMessage(/user_workspace_data|PGRST205|42P01/i.test(message)
      ? "Run the workspace-data SQL migration in Supabase. Your tasks and history remain on this device."
      : "Could not connect to cloud data. Your tasks and history remain on this device.");
  });
  return () => { active = false; };
}, [authUser?.id, localHistoryReady]);

useEffect(() => {
  const userId = authUser?.id;
  if (!userId || !supabase || cloudDataReadyUserId !== userId) return;
  const timeout = window.setTimeout(() => {
    setCloudSyncStatus("syncing");
    void saveCloudWorkspace(userId, tasks, sessionHistory, deletedTaskSyncIds).then((workspace) => {
      if (authUserIdRef.current !== userId) return;
      setTasks((current) => JSON.stringify(current) === JSON.stringify(workspace.tasks) ? current : workspace.tasks);
      setSessionHistory((current) => JSON.stringify(current) === JSON.stringify(workspace.sessionHistory) ? current : workspace.sessionHistory);
      setDeletedTaskSyncIds((current) => JSON.stringify(current) === JSON.stringify(workspace.deletedTaskIds) ? current : workspace.deletedTaskIds);
      setCloudSyncStatus("synced");
      setCloudSyncMessage("");
    }).catch((error) => {
      if (authUserIdRef.current !== userId) return;
      console.error("Could not sync account workspace data:", error);
      setCloudSyncStatus("error");
      setCloudSyncMessage("Cloud sync failed. Your data is still saved on this device.");
    });
  }, 500);
  return () => window.clearTimeout(timeout);
}, [authUser?.id, cloudDataReadyUserId, tasks, sessionHistory, deletedTaskSyncIds]);
const [sessionStartedAt, setSessionStartedAt] = useState<Date | null>(null);
const [isFocusPaused, setIsFocusPaused] = useState(false);
const [isTimerManuallyPaused, setIsTimerManuallyPaused] = useState(false);
const timerHoverCloseRef = useRef<number | null>(null);
const sessionTaskWasPausedRef = useRef(false);
const [continueWorking, setContinueWorking] = useState(false);
const [completionReady, setCompletionReady] = useState(false);
const sessionSecondsRef = useRef(sessionSeconds);
const continueWorkingRef = useRef(continueWorking);
const [sessionTaskDraft, setSessionTaskDraft] = useState("");
const closeSessionTaskForm = async () => {
  setShowSessionTaskForm(false);

  setSessionTaskDraft("");
  setSessionTaskDescription("");
  setSessionTaskDueDate("");

  setIsTimerManuallyPaused(sessionTaskWasPausedRef.current);
};
const [sessionTaskDescription, setSessionTaskDescription] = useState("");
const [sessionTaskDueDate, setSessionTaskDueDate] = useState("");
const [, setFocusLockSupport] = useState<string | null>(null);

useEffect(() => {
  sessionSecondsRef.current = sessionSeconds;
  continueWorkingRef.current = continueWorking;
}, [sessionSeconds, continueWorking]);

useEffect(() => {
  if (!isDesktopApp) return;
  const checkFocusLockSupport = async () => {
    try {
      const result = await invoke<string>("check_focus_lock_support");

      console.log("Focus Lock support:", result);
      setFocusLockSupport(result);
      
    } catch (error) {
      console.error("Focus Lock support check failed:", error);
      setFocusLockSupport(`error=${error}`);
    }
  };

  checkFocusLockSupport();
}, []);
const [availableApplications, setAvailableApplications] =
  useState<Application[]>([]);
  const [showApplicationPicker, setShowApplicationPicker] =
  useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const filteredApplications = availableApplications.filter((app) =>
  app.name.toLowerCase().includes(searchQuery.toLowerCase())
);

useEffect(() => {
  if (screen !== "session") {
    setIsFocusPaused(false);
    return;
  }

 

  let checking = false;
  let lastWindowRecoveryAt = 0;
  let lastTimerOnlyEnforcementAt = 0;

  
const normalizeAppName = (name: string) => {
  const fileName = name.split(/[\\/]/).pop() ?? name;

  const normalized = fileName
    .replace(/\.exe$/i, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

  const aliases: Record<string, string> = {
    calculator: "calculator",
    calculatorapp: "calculator",
    googlechrome: "chrome",
    chrome: "chrome",
    microsoftedge: "msedge",
    msedge: "msedge",
    edge: "msedge",
    visualstudiocode: "code",
    vscode: "code",
    code: "code",
    asusmyasus: "myasus",
    myasus: "myasus",
  };

  return aliases[normalized] ?? normalized;
};


  const checkActiveApplication = async () => {
    if (checking) return;

    if (sessionSecondsRef.current <= 0 && !continueWorkingRef.current) {
      setIsFocusPaused(false);
      return;
    }

    checking = true;

    try {
      if (!isDesktopApp) {
        // Browsers cannot inspect or control other applications. In web mode,
        // keep the strict timer honest by pausing while this page is unfocused.
        const pageIsActive = document.visibilityState === "visible" && document.hasFocus();
        setIsFocusPaused(!pageIsActive);
        return;
      }

      if (applications.length === 0) {
        disallowedChecksRef.current = 0;
        const foreground = await invoke<string>("get_active_application");
        const [, foregroundPath = ""] = foreground.split("|");
        const isDeepworkActive = foregroundPath.toLowerCase().includes("deepwork");

        setIsFocusPaused(!isDeepworkActive);
        if (!isDeepworkActive && Date.now() - lastTimerOnlyEnforcementAt >= 750) {
          lastTimerOnlyEnforcementAt = Date.now();
          await invoke("focus_deepwork_window");
        }
        return;
      }

      const embeddedWindowValid = await invoke<boolean | null>(
        "active_embedded_window_is_valid"
      );
      const now = Date.now();
      if (embeddedWindowValid === false && now - lastWindowRecoveryAt >= 1000) {
        lastWindowRecoveryAt = now;
        console.warn("Embedded app window became invalid; recovering its replacement.");
        await invoke("focus_embedded_application");
      }

      const activeApplication = await invoke<string>(
        "get_active_application"
      );

      // Rust returns: window title | executable path
      
const [activeTitle = "", activePath = ""] =
  activeApplication.split("|");

// Identify the running app from its executable filename,
// not from the window 

const activeKey = normalizeAppName(activePath);
const activeTitleKey = normalizeAppName(activeTitle);

const matchedApplication = applications.find((app) => {
  const selectedKey = normalizeAppName(app);

  return (
    selectedKey === activeKey ||
    selectedKey === activeTitleKey ||
    activeTitleKey.includes(selectedKey) ||
    activeKey.includes(selectedKey)
  );
});

const isDeepworkActive = activePath.toLowerCase().includes("deepwork");
const isAllowed = Boolean(matchedApplication) || isDeepworkActive;

console.log("Selected app keys:", applications.map(normalizeAppName));
console.log("Active app key:", activeKey);
console.log("Allowed app active:", isAllowed);
console.log(
  "Selected app keys:",
  applications.map((app) => ({
    name: app,
    key: normalizeAppName(app),
  }))
);
if (isAllowed) {
  disallowedChecksRef.current = 0;
  if (matchedApplication) {
    lastAllowedApplicationRef.current = matchedApplication;
  }
  setIsFocusPaused(false);
} else {
  disallowedChecksRef.current += 1;
  setIsFocusPaused(true);

  // Restore on the first confirmed disallowed foreground window. The
  // previous two-poll delay allowed Windows Task Switching and other apps
  // to remain in front for up to two seconds.
  if (disallowedChecksRef.current < 1) {
    return;
  }

  // Recheck the active application before refocusing.
  const latestActive = await invoke<string>(
    "get_active_application"
  );

  const [latestTitle = "", latestPath = ""] =
    latestActive.split("|");

  const latestTitleKey = normalizeAppName(latestTitle);
  const latestKey = normalizeAppName(latestPath);

  const latestMatchedApplication = applications.find((app) => {
    const selectedKey = normalizeAppName(app);

    return (
      selectedKey === latestTitleKey ||
      selectedKey === latestKey ||
      latestTitleKey.includes(selectedKey) ||
      latestKey.includes(selectedKey)
    );
  });

  if (latestMatchedApplication) {
    disallowedChecksRef.current = 0;
    lastAllowedApplicationRef.current =
      latestMatchedApplication;
    setIsFocusPaused(false);
    return;
  }

  // Return to the last selected application.
  const targetApplication =
    lastAllowedApplicationRef.current ??
    applications[0] ??
    null;

  if (targetApplication) {
    // Make the last allowed app the native active child before restoring
    // Deepwork to the foreground. This keeps React state and HWND state aligned.
    await invoke("switch_embedded_application", {
      processName: getProcessName(targetApplication),
    });
    await invoke("focus_embedded_application");

    // Allow the next polling cycle to detect the app switch.
    disallowedChecksRef.current = 0;
  } else {
    console.log(
      "No applications selected. There is no app to refocus."
    );
  }
}

console.log("Active window title:", activeTitle);
console.log("Active executable path:", activePath);
console.log("Selected applications:", applications);
console.log("Allowed app active:", isAllowed);

    } catch (error) {
      console.error("Failed to check active application:", error);
    } finally {
      checking = false;
    }
  };

  checkActiveApplication();

  if (!isDesktopApp) {
    window.addEventListener("blur", checkActiveApplication);
    window.addEventListener("focus", checkActiveApplication);
    document.addEventListener("visibilitychange", checkActiveApplication);
  }

  const interval = window.setInterval(
    checkActiveApplication,
    250
  );

  return () => {
    window.clearInterval(interval);
    if (!isDesktopApp) {
      window.removeEventListener("blur", checkActiveApplication);
      window.removeEventListener("focus", checkActiveApplication);
      document.removeEventListener("visibilitychange", checkActiveApplication);
    }
  };
}, [screen, applications]);
useEffect(() => {
  if (!isDesktopApp) return;
  const shouldNotify =
    screen === "session" &&
    sessionSeconds > 0 &&
    isFocusPaused;

  console.log("Focus notification check:", {
    screen,
    sessionSeconds,
    isFocusPaused,
    shouldNotify,
  });

  if (!shouldNotify) {
    warningSentRef.current = false;
    return;
  }

  if (warningSentRef.current) {
    return;
  }

  warningSentRef.current = true;

  const showNotification = async () => {
    let permissionGranted = await isPermissionGranted();

    console.log("Notification permission:", permissionGranted);

    if (!permissionGranted) {
      permissionGranted =
        (await requestPermission()) === "granted";
    }

    console.log("Permission after request:", permissionGranted);

    if (permissionGranted) {
      sendNotification({
        title: "Focus paused",
        body: "Return to a selected app to continue your session.",
      });
      console.log("Notification sent");
    }
  };

  showNotification().catch((error) => {
    console.error("Could not send focus notification:", error);
  });
}, [screen, sessionSeconds > 0, isFocusPaused]);


const timerLastTickRef = useRef<number | null>(null);
const timerPausedRef = useRef(isFocusPaused || isTimerManuallyPaused);

useEffect(() => {
  timerPausedRef.current = isFocusPaused || isTimerManuallyPaused;
}, [isFocusPaused, isTimerManuallyPaused]);

useEffect(() => {
  if (screen !== "session") {
    timerLastTickRef.current = null;
    return;
  }

  timerLastTickRef.current = performance.now();

  const timerInterval = window.setInterval(() => {
    const now = performance.now();
    const previous = timerLastTickRef.current;

    timerLastTickRef.current = now;

    if (previous === null) return;
    if (sessionSecondsRef.current <= 0) return;

    const elapsedSeconds = (now - previous) / 1000;

    if (timerPausedRef.current) {
      setPausedSeconds((current) => current + elapsedSeconds);
      return;
    }

    setFocusedSeconds((current) => current + elapsedSeconds);

    setSessionSeconds((current) =>
      Math.max(0, current - elapsedSeconds)
    );
  }, 100);

  return () => {
    window.clearInterval(timerInterval);
    timerLastTickRef.current = null;
  };
}, [screen]);

useEffect(() => {
  if (screen !== "session" || sessionSeconds > 0 || continueWorking) {
    setCompletionReady(false);
    return;
  }

  let cancelled = false;

  const prepareCompletionDialog = async () => {
    if (isDesktopApp) try {
      await invoke("stop_alt_tab_hook");
      if (applications.length > 0) {
        await invoke("set_embedded_applications_visible", { visible: false });
      }
    } catch (error) {
      console.error("Could not prepare the completion dialog:", error);
    }

    if (!cancelled) {
      setCompletionReady(true);
    }
  };

  void prepareCompletionDialog();

  return () => {
    cancelled = true;
  };
}, [screen, sessionSeconds <= 0, continueWorking, applications.length]);

// Keep application switching inside the Deepwork workspace while the
// WebView has keyboard focus. Ctrl+Tab is also supported as a reliable
// fallback because Windows reserves Alt+Tab for its system task switcher.
useEffect(() => {
  if (!isDesktopApp || screen !== "session" || applications.length < 2) return;

  const handleWorkspaceSwitch = async (event: KeyboardEvent) => {
    const isCtrlTab = event.ctrlKey && event.key === "Tab";
    if (!isCtrlTab) return;

    event.preventDefault();
    event.stopPropagation();

    const currentIndex = Math.max(0, applications.indexOf(activeApplication ?? applications[0]));
    const direction = event.shiftKey ? -1 : 1;
    const nextIndex = (currentIndex + direction + applications.length) % applications.length;
    const nextApplication = applications[nextIndex];

    try {
      await invoke("switch_embedded_application", {
        processName: getProcessName(nextApplication),
      });
      await resizeActiveEmbeddedApplication(nextApplication);
      await invoke("focus_embedded_application");
      lastAllowedApplicationRef.current = nextApplication;
      setActiveApplication(nextApplication);
    } catch (error) {
      console.error("Workspace application switch failed:", error);
    }
  };

  window.addEventListener("keydown", handleWorkspaceSwitch, true);
  return () => window.removeEventListener("keydown", handleWorkspaceSwitch, true);
}, [screen, applications, activeApplication]);

// Receive global Alt+Tab actions from the Rust low-level keyboard hook.
useEffect(() => {
  if (!isDesktopApp || screen !== "session" || applications.length < 2) return;

  let disposed = false;
  let unlisten: (() => void) | undefined;

  const restoreSelectedApplication = async (application: string) => {
    try {
      await invoke("switch_embedded_application", {
        processName: getProcessName(application),
      });
      await resizeActiveEmbeddedApplication(application);
      await invoke("set_embedded_applications_visible", { visible: true });
      await invoke("focus_embedded_application");
      lastAllowedApplicationRef.current = application;
      setActiveApplication(application);
    } catch (error) {
      console.error("Could not restore the selected workspace application:", error);
      const fallback = lastAllowedApplicationRef.current ?? applications[0];
      if (!fallback) return;

      try {
        await invoke("switch_embedded_application", {
          processName: getProcessName(fallback),
        });
        await resizeActiveEmbeddedApplication(fallback);
        await invoke("set_embedded_applications_visible", { visible: true });
        await invoke("focus_embedded_application");
        setActiveApplication(fallback);
      } catch (restoreError) {
        console.error("Could not restore the fallback workspace application:", restoreError);
      }
    }
  };

  void listen<string>("deepwork-alt-tab", async (event) => {
    const action = event.payload;

    if (action === "open") {
      const currentIndex = Math.max(0, applications.indexOf(activeApplication ?? applications[0]));
      appSwitcherIndexRef.current = currentIndex;
      setAppSwitcherIndex(currentIndex);
      appSwitcherOpenRef.current = true;
      setShowAppSwitcher(true);
      try {
        // Native child HWNDs sit above the WebView, so hide them while the
        // React switcher is displayed.
        await invoke("set_embedded_applications_visible", { visible: false });
      } catch (error) {
        console.error("Could not hide embedded applications for the switcher:", error);
        appSwitcherOpenRef.current = false;
        setShowAppSwitcher(false);
        const fallback = activeApplication ?? applications[0];
        if (fallback) await restoreSelectedApplication(fallback);
      }
      return;
    }

    if (action === "next" || action === "previous") {
      if (!appSwitcherOpenRef.current) return;
      const direction = action === "next" ? 1 : -1;
      const nextIndex = (appSwitcherIndexRef.current + direction + applications.length) % applications.length;
      appSwitcherIndexRef.current = nextIndex;
      setAppSwitcherIndex(nextIndex);
      return;
    }

    if (action === "cancel" || action === "commit") {
      if (!appSwitcherOpenRef.current) return;
      appSwitcherOpenRef.current = false;
      setShowAppSwitcher(false);
      const selectedIndex = action === "commit"
        ? appSwitcherIndexRef.current
        : Math.max(0, applications.indexOf(activeApplication ?? applications[0]));
      const selectedApplication = applications[selectedIndex] ?? applications[0];
      if (selectedApplication) await restoreSelectedApplication(selectedApplication);
    }
  }).then((stopListening) => {
    if (disposed) stopListening();
    else unlisten = stopListening;
  }).catch((error) => console.error("Could not listen for Alt+Tab events:", error));

  return () => {
    disposed = true;
    unlisten?.();
    appSwitcherOpenRef.current = false;
    setShowAppSwitcher(false);
  };
}, [screen, applications, activeApplication]);

const changeHours = (amount: number) => {
  setHours((current) => {
    const next = current + amount;

    if (next < 0) return 0;
    if (next > 23) return 23;

    return next;
  });
};

const changeMinutes = (amount: number) => {
  setMinutes((current) => {
    const next = current + amount;

    if (next < 0) return 0;
    if (next > 59) return 59;

    return next;
  });
};

const changeSeconds = (amount: number) => {
  setSeconds((current) => {
    const next = current + amount;

    if (next < 0) return 0;
    if (next > 59) return 59;

    return next;
  });
};
const handleWheelChange = (
  event: React.WheelEvent,
  change: (amount: number) => void
) => {
  if (Math.abs(event.deltaY) < 10) return;

  change(event.deltaY < 0 ? 1 : -1);
};
const [, setHistory] = useState<Screen[]>([]);

const navigateTo = (nextScreen: Screen) => {
  const changeScreen = () => {
    setHistory((current) => [...current, screen]);
    setScreen(nextScreen);
  };

  if ("startViewTransition" in document) {
    (
      document as Document & {
        startViewTransition?: (callback: () => void) => unknown;
      }
    ).startViewTransition?.(changeScreen);
  } else {
    changeScreen();
  }
};

const goBack = () => {
  setHistory((current) => {
    if (current.length === 0) {
      return current;
    }

    const previousScreen = current[current.length - 1];

    const changeScreen = () => {
      setScreen(previousScreen);
    };

    if ("startViewTransition" in document) {
      (
        document as Document & {
          startViewTransition?: (callback: () => void) => unknown;
        }
      ).startViewTransition?.(changeScreen);
    } else {
      changeScreen();
    }

    return current.slice(0, -1);
  });
};

  const [mousePosition, setMousePosition] = useState({
    x: 50,
    y: 50,
  });

const handleMouseMove = (event: React.MouseEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();

    setMousePosition({
      x: ((event.clientX - rect.left) / rect.width) * 100,
      y: ((event.clientY - rect.top) / rect.height) * 100,
    });
  };
if (screen === "timer") {
  return (
    <main
  className={`timer-screen screen-transition ${
    isNavigating ? "navigating" : ""
  }`}
>
      <button
        className="back-button"
        onClick={goBack}
      >
        ← Back
      </button>

      <div className="timer-picker">
        <button
        className="timer-continue"
        onClick={() => navigateTo("applications")}
      >
        Continue
      </button>
        <div className="timer-wheels">
         
          <div
            className="timer-column"
            onWheel={(event) => {
  handleWheelChange(event, changeHours);
}}
          >
            <div className="timer-number faded">
              {hours > 0 ? String(hours - 1).padStart(2, "0") : ""}
            </div>
           
            <input
  className="timer-number selected timer-input"
  value={String(hours).padStart(2, "0")}
  onChange={(event) => {
    const value = event.target.value.replace(/\D/g, "");

    if (value === "") {
      setHours(0);
      return;
    }

    const number = Number(value);

    if (number <= 23) {
      setHours(number);
    }
  }}
  onFocus={(event) => event.target.select()}
/>

            <div className="timer-number faded">
              {hours < 23 ? String(hours + 1).padStart(2, "0") : ""}
            </div>
          </div>

          <div className="timer-colon">:</div>

          <div
            className="timer-column"
            onWheel={(event) => {
  handleWheelChange(event, changeMinutes);
}}
          >
            <div className="timer-number faded">
              {String((minutes + 59) % 60).padStart(2, "0")}
            </div>

            <input
  className="timer-number selected timer-input"
  value={String(minutes).padStart(2, "0")}
  onChange={(event) => {
    const value = event.target.value.replace(/\D/g, "");

    if (value === "") {
      setMinutes(0);
      return;
    }

    const number = Number(value);

    if (number <= 59) {
      setMinutes(number);
    }
  }}
  onFocus={(event) => event.target.select()}
/>

            <div className="timer-number faded">
              {String((minutes + 1) % 60).padStart(2, "0")}
            </div>
          </div>

          <div className="timer-colon">:</div>

          <div
            className="timer-column"
            onWheel={(event) => {
  handleWheelChange(event, changeSeconds);
}}
          >
            <div className="timer-number faded">
              {String((seconds + 59) % 60).padStart(2, "0")}
            </div>

            <input
  className="timer-number selected timer-input"
  value={String(seconds).padStart(2, "0")}
  onChange={(event) => {
    const value = event.target.value.replace(/\D/g, "");

    if (value === "") {
      setSeconds(0);
      return;
    }

    const number = Number(value);

    if (number <= 59) {
      setSeconds(number);
    }
  }}
  onFocus={(event) => event.target.select()}
/>

            <div className="timer-number faded">
              {String((seconds + 1) % 60).padStart(2, "0")}
            </div>
          </div>

        </div>
      </div>
    </main>
  );
}
if (screen === "applications") {
  if (reworkSession) {
    setApplications(isDesktopApp ? reworkSession.selectedApps : []);

    const duration = reworkSession.duration;

let reworkHours = 0;
let reworkMinutes = 0;
let reworkSeconds = 0;

if (duration.includes(":")) {
  const parts = duration.split(":").map(Number);

  if (parts.length === 3) {
    [reworkHours, reworkMinutes, reworkSeconds] = parts;
  }
} else {
  const hourMatch = duration.match(/(\d+)\s*h/i);
  const minuteMatch = duration.match(/(\d+)\s*m/i);
  const secondMatch = duration.match(/(\d+)\s*s/i);

  reworkHours = hourMatch ? Number(hourMatch[1]) : 0;
  reworkMinutes = minuteMatch ? Number(minuteMatch[1]) : 0;
  reworkSeconds = secondMatch ? Number(secondMatch[1]) : 0;
}

setHours(reworkHours);
setMinutes(reworkMinutes);
setSeconds(reworkSeconds);

    setReworkSession(null);
  }
  return (
    <main
  className={`applications-screen screen-transition ${
    isNavigating ? "navigating" : ""
  }`}
>
      <button
        className="back-button"
        onClick= {goBack}
      >
        ← Back
      </button>

      <div className="applications-content">
        

        <h1>What will you use?</h1>

        <p className="description">
          {isDesktopApp
            ? "Choose apps for your workspace, or start a timer on its own."
            : "Run a timer here, or get the Windows app to work with desktop apps in DeepWork."}
        </p>

<div
  className={`application-picker ${
    applications.length > 0 ? "has-selected-apps" : ""
  }`}
>
  <div className="duration-strip">
    <span>Duration:</span>{" "}
    <strong>
      {String(hours).padStart(2, "0")}:
      {String(minutes).padStart(2, "0")}:
      {String(seconds).padStart(2, "0")}
    </strong>
  </div>
  {!isDesktopApp && (
    <section className="browser-download-promo" aria-labelledby="browser-download-title">
      <p className="browser-download-eyebrow">WORK WITH DESKTOP APPS</p>
      <h2 id="browser-download-title">Use your real apps</h2>
      <p className="browser-download-copy">
        Download DeepWork for Windows to add supported apps to your workspace and switch between them during a focus session.
      </p>
      <a className="browser-download-link" href={windowsDownloadHref}>
        Download for Windows <span aria-hidden="true">↗</span>
      </a>
    </section>
  )}
  {applications.length > 0 && (
  <div className="selected-apps-inside">
    <div className="selected-apps-inside-header">
      <span>
        {applications.length}{" "}
        {applications.length === 1 ? "app selected" : "apps"}
      </span>

      <button
        className="clear-apps-button"
        onClick={() => setApplications([])}
      >
        Clear all
      </button>
    </div>

    <div className="selected-apps-inside-list">
      {applications.map((application, index) => {
        const appName =
          application
            .split("\\")
            .pop()
            ?.replace(/\.exe$/i, "")
            .replace(/\.Root$/i, "") || application;

        return (
          <div
            className="selected-app-inside-row"
            key={application}
          >
            <span className="selected-app-number">
              {index + 1}
            </span>

            <span className="selected-app-inside-name">
              {appName}
            </span>

            <button
              className="selected-app-remove"
              aria-label={`Remove ${appName}`}
              title={`Remove ${appName}`}
              onClick={() => {
                setApplications((current) =>
                  current.filter(
                    (item) => item !== application
                  )
                );
              }}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  </div>
)}
  {isDesktopApp && <button
    className="add-application"
    onClick={async () => {
      setSearchQuery("");
setShowApplicationPicker(true);

      if (availableApplications.length > 0) {
        return;
      }

      try {
        const apps = await invoke<Application[]>("list_applications");
        setAvailableApplications(apps);
      } catch (error) {
        console.error("Could not load applications:", error);
        window.alert(`Could not load applications: ${error}`);
        setShowApplicationPicker(false);
      }
    }}
  >
    <span className="add-application-icon">+</span>
    <span>Add an application</span>
  </button>}

{isDesktopApp && showApplicationPicker && (
  <div className="app-picker-overlay">
    <div className="app-picker-modal">
      <div className="app-picker-header">
        <div>
          <h2>Choose applications</h2>
          <p>Select the apps you want for your work session.</p>
        </div>

        <button
          className="app-picker-close"
          onClick={() => setShowApplicationPicker(false)}
          aria-label="Close application picker"
        >
          ×
        </button>
      </div>

      <div className="app-picker-search">
        <span className="app-picker-search-icon">⌕</span>

        <input
          type="text"
          placeholder="Search applications..."
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
        />
      </div>

      <div className="app-picker-list">
        {filteredApplications.map((app) => {
          const isSelected = applications.includes(app.name);

          return (
            <button
              key={app.path}
              className={`app-picker-item ${
                isSelected ? "selected" : ""
              }`}
              onClick={() => {
                setApplications((current) =>
                  current.includes(app.name)
                    ? current.filter((name) => name !== app.name)
                    : [...current, app.name]
                );
              }}
            >
              <span className="app-picker-item-icon">
                {app.name.charAt(0).toUpperCase()}
              </span>

              <span className="app-picker-item-name">
                {app.name}
              </span>

              <span
                className={`app-picker-check ${
                  isSelected ? "checked" : ""
                }`}
              >
                {isSelected ? "✓" : "+"}
              </span>
            </button>
          );
        })}

        {filteredApplications.length === 0 && (
          <p className="app-picker-empty">
            {searchQuery
              ? "No matching applications found."
              : "No applications were found."}
          </p>
        )}
      </div>

      <div className="app-picker-footer">
        <span>{applications.length} selected</span>

        <button
          className="app-picker-done"
          onClick={() => setShowApplicationPicker(false)}
        >
          Done
        </button>
      </div>
    </div>
  </div>
)}
</div>
<p className="timer-only-note">
  {applications.length === 0
    ? isDesktopApp
      ? "Strict timer mode · switching apps pauses and returns you here"
      : "Timer-only mode · countdown pauses when this page loses focus"
    : `${applications.length} app${applications.length === 1 ? "" : "s"} ready for your workspace`}
</p>
<button
  className={`applications-start-button ${applications.length === 0 ? "timer-only-start-button" : ""}`}
  
  onClick={async () => {
  const totalSeconds =
    hours * 3600 +
    minutes * 60 +
    seconds;

  if (totalSeconds <= 0) {
    return;
  }

try {
  // Initialize the session before attempting native embedding.
  const selectedApplications = isDesktopApp ? applications : [];
  const timerOnly = selectedApplications.length === 0;
  setActiveApplication(timerOnly ? null : selectedApplications[0]);
  lastAllowedApplicationRef.current = timerOnly ? null : selectedApplications[0];
  setSessionSeconds(totalSeconds);
  setPlannedSessionSeconds(totalSeconds);
  setFocusedSeconds(0);
  setPausedSeconds(0);
  setSessionStartedAt(new Date());
  setIsFocusPaused(false);
  setIsTimerManuallyPaused(false);
  setTimerOnlyControlsVisible(false);
  setIsTimerExpanded(false);
  setContinueWorking(false);
  setCompletionReady(false);

  // Render the workspace first.
  navigateTo("session");

  // Timer-only sessions use strict focus mode without embedding an app.
  if (timerOnly) {
    if (isDesktopApp) {
      try {
        await invoke("start_alt_tab_hook");
      } catch (error) {
        console.error("Could not block app switching in strict timer-only mode:", error);
      }
      try {
        await invoke("focus_deepwork_window");
      } catch (error) {
        console.error("Could not focus DeepWork for the timer-only session:", error);
      }
    }
    return;
  }

  // Start and register apps independently. A single unsupported app must not
  // prevent the remaining selected apps (for example Discord) from loading.
  window.setTimeout(async () => {
    const embeddedApplications: string[] = [];
    const failedApplications: string[] = [];

    for (const application of selectedApplications) {
      try {
        const preexistingProcessIds = await invoke<number[]>("launch_application", {
          appName: application,
        });
        if (usesExternalWindow(application)) {
          await invoke("register_external_application_window", {
            processName: getProcessName(application),
            preexistingProcessIds,
          });
        } else {
          await invoke("embed_application_window", {
            processName: getProcessName(application),
            preexistingProcessIds,
          });
        }
        embeddedApplications.push(application);
      } catch (error) {
        console.error(`Could not launch/embed ${application}:`, error);
        failedApplications.push(`${application}: ${String(error)}`);
      }
    }

    if (embeddedApplications.length === 0) {
      try {
        await invoke("stop_alt_tab_hook");
        await invoke("detach_embedded_window");
      } catch (cleanupError) {
        console.error("Session startup cleanup failed:", cleanupError);
      }
      setSessionSeconds(0);
      setSessionStartedAt(null);
      setActiveApplication(null);
      setScreen("applications");
      window.alert(
        `None of the selected applications could be embedded.\n\n${failedApplications.join("\n")}`
      );
      return;
    }

    // Keep the active workspace list in sync with windows that really embedded.
    setApplications(embeddedApplications);
    const firstApplication = embeddedApplications[0];

    try {
      await invoke("switch_embedded_application", {
        processName: getProcessName(firstApplication),
      });
      await invoke("focus_embedded_application");

      console.info("[Deepwork] Requesting Alt+Tab hook installation");
      // With one selected app, the hook consumes Alt+Tab without opening
      // the workspace switcher, keeping Windows from leaving the session.
      // A hook failure should not prevent the selected apps from working.
      try {
        await invoke("start_alt_tab_hook");
        console.info("[Deepwork] Alt+Tab hook command completed");
      } catch (hookError) {
        console.warn("DeepWork Alt+Tab is unavailable for this session:", hookError);
      }

      setActiveApplication(firstApplication);
      lastAllowedApplicationRef.current = firstApplication;

      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );

      await resizeActiveEmbeddedApplication(firstApplication);

      if (failedApplications.length > 0) {
        window.alert(
          `These applications could not be loaded, but the others are ready:\\n\\n${failedApplications.join("\\n")}`
        );
      }
    } catch (error) {
      console.error("Could not initialize the embedded workspace:", error);
      try {
        await invoke("stop_alt_tab_hook");
        await invoke("detach_embedded_window");
      } catch (cleanupError) {
        console.error("Could not restore applications after startup failed:", cleanupError);
      }
      window.alert(`Could not initialize the workspace: ${error}`);
    }
  }, 350);
} catch (error) {
  console.error("Failed to start work session:", error);
  window.alert(`Could not start the work session: ${error}`);
}

  }
}

>
  {applications.length === 0
    ? (isDesktopApp ? "Start timer" : "Continue with timer only")
    : "Start Session"}
</button>

        
      </div>
      
    </main>
  );
}
if (screen === "session") {
  const timerOnly = applications.length === 0;
  const sessionHours = Math.floor(sessionSeconds / 3600);
  const sessionMinutes = Math.floor((sessionSeconds % 3600) / 60);
  const sessionRemainingSeconds = Math.floor(sessionSeconds % 60);
  const formattedTime = `${String(sessionHours).padStart(2, "0")}:${String(sessionMinutes).padStart(2, "0")}:${String(sessionRemainingSeconds).padStart(2, "0")}`;
  const timerProgress = plannedSessionSeconds > 0
    ? Math.min(1, Math.max(0, sessionSeconds / plannedSessionSeconds))
    : 0;

  const finishSession = async () => {
    if (timerOnlyControlsTimeoutRef.current !== null) {
      window.clearTimeout(timerOnlyControlsTimeoutRef.current);
      timerOnlyControlsTimeoutRef.current = null;
    }
    setTimerOnlyControlsVisible(false);
    if (isDesktopApp) {
      try { await invoke("set_embedded_window_cutouts", { rects: [] }); } catch {}
      try { await invoke("stop_alt_tab_hook"); } catch (error) { console.error("Could not stop Alt+Tab hook:", error); }
    }
    setShowAppSwitcher(false);
    appSwitcherOpenRef.current = false;
    // Restore every window to its desktop parent. Rust keeps apps that were
    // already running before this session and closes session-launched apps.
    if (isDesktopApp) {
      try {
        await invoke<string>("detach_embedded_window");
      } catch (error) {
        console.error("Failed to restore embedded application windows:", error);
        window.alert(`Could not restore selected applications: ${error}`);
        return;
      }
    }

    if (sessionStartedAt) {
      const startedAt = sessionStartedAt;
      const sessionDate = startedAt.toLocaleDateString(undefined, {
        day: "2-digit", month: "short", year: "numeric",
      });
      const startedTime = startedAt.toLocaleTimeString(undefined, {
        hour: "2-digit", minute: "2-digit",
      });
      const totalSessionSeconds = plannedSessionSeconds;
      const totalFocusSeconds = Math.floor(focusedSeconds);
      const durationHours = Math.floor(totalSessionSeconds / 3600);
      const durationMinutes = Math.floor((totalSessionSeconds % 3600) / 60);
      const durationSeconds = totalSessionSeconds % 60;
      const focusHours = Math.floor(totalFocusSeconds / 3600);
      const focusMinutes = Math.floor((totalFocusSeconds % 3600) / 60);
      const focusSecondsRemaining = totalFocusSeconds % 60;
      const duration = durationHours > 0
        ? `${durationHours}h ${durationMinutes}m`
        : durationMinutes > 0 ? `${durationMinutes}m ${durationSeconds}s` : `${durationSeconds}s`;
      const focusTime = focusHours > 0
        ? `${focusHours}h ${focusMinutes}m`
        : focusMinutes > 0 ? `${focusMinutes}m ${focusSecondsRemaining}s` : `${focusSecondsRemaining}s`;
      const newSession: SessionHistory = {
        syncId: createSyncId(),
        sessionDate,
        startedTime,
        duration,
        focusTime,
        selectedApps: [...applications],
      };
      setSessionHistory((current) => [newSession, ...current]);
    }
    setSessionSeconds(0);
    setFocusedSeconds(0);
    setPausedSeconds(0);
    setSessionStartedAt(null);
    setIsFocusPaused(false);
    setIsTimerManuallyPaused(false);
    setContinueWorking(false);
    setCompletionReady(false);
    setShowSessionTaskForm(false);
    setApplications([]);
    setActiveApplication(null);
    setScreen("home");
  };



  return (
    <main
      className={`session-screen screen-transition ${timerOnly ? "timer-only-screen" : ""}`}
      tabIndex={timerOnly ? 0 : undefined}
      onPointerMove={timerOnly ? revealTimerOnlyControls : undefined}
      onFocusCapture={timerOnly ? revealTimerOnlyControls : undefined}
    >
      {timerOnly ? (
      <header
        ref={timerOnlyToolbarRef}
        className={`timer-only-toolbar ${timerOnlyControlsVisible ? "shown" : ""}`}
        aria-label="Timer controls"
        aria-hidden={!timerOnlyControlsVisible}
        onBlurCapture={(event) => {
          const nextTarget = event.relatedTarget;
          if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
            setTimerOnlyControlsVisible(false);
          }
        }}
      >
        <span className="timer-only-toolbar-label">TIMER</span>
        <button
          type="button"
          className="timer-only-toolbar-pause"
          onClick={() => setIsTimerManuallyPaused((paused) => !paused)}
          disabled={sessionSeconds <= 0}
        >
          {isTimerManuallyPaused ? "Resume" : "Pause"}
        </button>
        <button
          type="button"
          className="timer-only-toolbar-add"
          onClick={() => {
            sessionTaskWasPausedRef.current = isTimerManuallyPaused;
            setIsTimerManuallyPaused(true);
            setSessionTaskDraft("");
            setSessionTaskDescription("");
            setSessionTaskDueDate("");
            setShowSessionTaskForm(true);
          }}
        >
          + Add task
        </button>
        <button type="button" className="timer-only-toolbar-end" onClick={finishSession}>
          End session
        </button>
      </header>
      ) : (
      <header className="workspace-topbar">
        <div className="workspace-brand" aria-label="Deepwork">
          <img className="workspace-brand-mark" src="/deepwork-logo.png" alt="" />
          <span>deepwork</span>
        </div>

        {!timerOnly && <nav className="workspace-app-tabs" aria-label="Workspace applications">
          {applications.map((application) => {
            const appLabel = application.split(/[\\/]/).pop() ?? application;
            return (
              <button
                key={application}
                type="button"
                className={`workspace-app-tab ${activeApplication === application ? "active" : ""}`}
                title={appLabel}
                onClick={async () => {
                  if (activeApplication === application) return;
                  try {
                    await invoke("switch_embedded_application", {
                      processName: getProcessName(application),
                    });
                    await resizeActiveEmbeddedApplication(application);
                    await invoke("focus_embedded_application");
                    lastAllowedApplicationRef.current = application;
                    setActiveApplication(application);
                  } catch (error) {
                    console.error("Failed to switch embedded application:", error);
                    window.alert(`Could not switch to ${appLabel}: ${error}`);
                  }
                }}
              >
                <span className="workspace-tab-status" />
                {appLabel}
              </button>
            );
          })}
        </nav>}

        <div className="workspace-topbar-actions">
          {!timerOnly && !continueWorking ? (
            <div
              className={`session-timer-dock ${isTimerExpanded ? "expanded" : "collapsed"}`}
              onMouseEnter={() => {
  if (timerHoverCloseRef.current !== null) {
    window.clearTimeout(timerHoverCloseRef.current);
    timerHoverCloseRef.current = null;
  }
  setIsTimerExpanded(true);
}}
              onMouseLeave={() => {
  if (timerHoverCloseRef.current !== null) {
    window.clearTimeout(timerHoverCloseRef.current);
  }

  timerHoverCloseRef.current = window.setTimeout(() => {
    setIsTimerExpanded(false);
    timerHoverCloseRef.current = null;
  }, 700);
}}
            >
              <button className="timer-pill" onClick={() => setIsTimerExpanded((current) => !current)} aria-label="Show timer controls">
                <span className={`timer-status-dot ${isTimerManuallyPaused || isFocusPaused ? "paused" : "running"}`} />
                <span>{formattedTime}</span>
                {isTimerManuallyPaused && <span className="timer-paused-label">Paused</span>}
              </button>
              {isTimerExpanded && (
                <div className="session-timer-controls">
                  <button onClick={() => setIsTimerManuallyPaused((paused) => !paused)} disabled={sessionSeconds <= 0}>
                    {isTimerManuallyPaused ? "Resume timer" : "Pause timer"}
                  </button>
                  <button
  onClick={async () => {
    if (timerHoverCloseRef.current !== null) {
      window.clearTimeout(timerHoverCloseRef.current);
      timerHoverCloseRef.current = null;
    }

    sessionTaskWasPausedRef.current = isTimerManuallyPaused;

    setIsTimerManuallyPaused(true);
    setSessionTaskDraft("");
    setSessionTaskDescription("");
    setSessionTaskDueDate("");
    setIsTimerExpanded(false);
    setShowSessionTaskForm(true);
  }}
>
  + Add task
</button>
                  <button className="timer-end-session" onClick={finishSession}>End session</button>
                </div>
              )}
            </div>
          ) : (
            <button className="workspace-end-button" onClick={finishSession}>{timerOnly ? "End timer" : "End session"}</button>
          )}

        </div>
      </header>
      )}

      {timerOnly ? (
        <section className="timer-only-content" aria-label="Focus timer">
          <div className="timer-only-quiet">
            <span className="timer-only-eyebrow">
              FOCUS TIMER
            </span>
            <strong className="timer-only-time">{formattedTime}</strong>
            <div
              className="timer-only-progress"
              role="progressbar"
              aria-label="Timer time remaining"
              aria-valuenow={Math.round(timerProgress * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <span style={{ width: `${timerProgress * 100}%` }} />
            </div>
          </div>
        </section>
      ) : (
        <section
          className="workspace-app-content"
          ref={workspaceContentRef}
          aria-label={activeApplication ? `${activeApplication} workspace` : "Application workspace"}
        />
      )}

      {showAppSwitcher && (
        <div className="deepwork-switcher-overlay" role="dialog" aria-label="Switch application">
          <div className="deepwork-switcher-panel">
            <p className="deepwork-switcher-eyebrow">DEEPWORK WORKSPACE</p>
            <h2>Switch application</h2>
            <div className="deepwork-switcher-list">
              {applications.map((application, index) => {
                const label = application.split(/[\\/]/).pop() ?? application;
                const initials = label.replace(/\.exe$/i, "").slice(0, 2).toUpperCase();
                return (
                  <div key={application} className={`deepwork-switcher-item ${appSwitcherIndex === index ? "selected" : ""}`}>
                    <span className="deepwork-switcher-icon">{initials}</span>
                    <span className="deepwork-switcher-name">{label.replace(/\.exe$/i, "")}</span>
                    {appSwitcherIndex === index && <span className="deepwork-switcher-check">✓</span>}
                  </div>
                );
              })}
            </div>
            <p className="deepwork-switcher-hint">Release Alt to switch <span>·</span> Esc to cancel</p>
          </div>
        </div>
      )}

      {isFocusPaused && (
        <div className="focus-warning workspace-focus-warning">
          <strong>{timerOnly ? "Strict timer paused" : "Focus paused"}</strong>
          <span>{timerOnly
            ? "Return to DeepWork to continue the timer."
            : "Return to a selected application to continue your session."}</span>
        </div>
      )}

      {showSessionTaskForm && (
        <form
          className="session-task-popover session-task-form"
          onSubmit={async (event) => {
            event.preventDefault();
            const text = sessionTaskDraft.trim();
            if (!text) return;
            const dueDate = sessionTaskDueDate
              ? (() => {
                  const [year, month, day] = sessionTaskDueDate.split("-").map(Number);
                  return new Date(year, month - 1, day);
                })()
              : null;
            updateTasks((current) => [...current, {
              id: nextTaskId,
              syncId: createSyncId(),
              text,
              description: sessionTaskDescription.trim(),
              date: dueDate,
              completed: false,
            }]);
            setNextTaskId((current) => current + 1);
            setSessionTaskDraft("");
            setSessionTaskDescription("");
            setSessionTaskDueDate("");
            await closeSessionTaskForm();
          }}
        >
          <div className="session-task-popover-heading">
            <div>
              <strong>Add a new task</strong>
              <p>Capture your task and stay focused.</p>
            </div>
            <button type="button" aria-label="Close task form" onClick={() => {
              setShowSessionTaskForm(false);
              setSessionTaskDraft("");
              setSessionTaskDescription("");
              setSessionTaskDueDate("");
              setIsTimerManuallyPaused(sessionTaskWasPausedRef.current);
            }}>×</button>
          </div>
          <label htmlFor="session-task-title">Task name</label>
          <input
            id="session-task-title"
            autoFocus
            value={sessionTaskDraft}
            onChange={(event) => setSessionTaskDraft(event.target.value)}
            placeholder="Task title"
            maxLength={120}
          />
          <label htmlFor="session-task-description">Description</label>
          <textarea
            id="session-task-description"
            value={sessionTaskDescription}
            onChange={(event) => setSessionTaskDescription(event.target.value)}
            placeholder="Description (optional)"
            maxLength={MAX_DESCRIPTION_LENGTH}
          />
          <label htmlFor="session-task-due-date">Due date <span>(optional)</span></label>
          <input
            id="session-task-due-date"
            className="session-task-date-input"
            type="date"
            value={sessionTaskDueDate}
            onChange={(event) => setSessionTaskDueDate(event.target.value)}
          />
          <div className="session-task-popover-actions">
            <button type="button" onClick={() => {
              setShowSessionTaskForm(false);
              setSessionTaskDraft("");
              setSessionTaskDescription("");
              setSessionTaskDueDate("");
              setIsTimerManuallyPaused(sessionTaskWasPausedRef.current);
            }}>Cancel</button>
            <button type="submit" disabled={!sessionTaskDraft.trim()}>Save task</button>
          </div>
        </form>
      )}

      {sessionSeconds <= 0 && !continueWorking && completionReady && (
        <div className="session-complete-overlay" role="dialog" aria-modal="true" aria-labelledby="session-complete-title">
          <section className="session-complete-modal">
            <span className="session-complete-icon">✓</span>
            <p className="session-complete-eyebrow">FOCUS SESSION</p>
            <h2 id="session-complete-title">Your time is up</h2>
            <p>{timerOnly
              ? "Your timer is complete. End the session or keep working without the countdown."
              : "Your planned focus time is complete. You can close your workspace or keep working without the countdown."}</p>
            <div className="session-complete-actions">
              <button className="session-end-primary" onClick={finishSession}>End session</button>
              <button
                className="session-continue-button"
                onClick={async () => {
                  try {
                    if (isDesktopApp) {
                      await invoke("start_alt_tab_hook");
                      if (!timerOnly) {
                        await invoke("set_embedded_applications_visible", { visible: true });
                        await invoke("focus_embedded_application");
                      } else {
                        await invoke("focus_deepwork_window");
                      }
                    }
                    setCompletionReady(false);
                    setContinueWorking(true);
                    setIsTimerManuallyPaused(false);
                    setIsTimerExpanded(false);
                  } catch (error) {
                    console.error("Could not restore the active application:", error);
                    window.alert(`Could not restore the workspace application: ${error}`);
                  }
                }}
              >
                {timerOnly ? "Keep working" : "Continue working"}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

  if (screen === "home") {
  return (
  <main
  className={`home-screen screen-transition ${
    isNavigating ? "navigating" : ""
  }`}
>
    <button
      className="back-button"
      onClick={() => setScreen("welcome")}
    >
      ← Back
    </button>
    {authUser && (
      <button className="home-account-button" onClick={() => navigateTo("account")}>
        {accountFirstName || "Account"}
      </button>
    )}

    <div className="home">
      <button onClick={() => navigateTo("timer")}>Work</button>
      <button onClick={() => navigateTo("tasks")}>Tasks</button>
      <button
  className="history-home-button"
  onClick={() => {
    setHistoryPage(1);
    navigateTo("history");
  }}
>
  <span className="history-home-label">History</span>
  <span className="history-home-line"></span>

  <span className="history-home-chevron-wrap">
    <span className="history-home-chevron"></span>
    <span className="history-home-chevron second"></span>
  </span>
</button>
    </div>
    {authUser && (
      <p className={`cloud-sync-indicator ${cloudSyncStatus}`} role="status">
        {cloudSyncMessage || (cloudSyncStatus === "syncing" ? "Syncing your data…" : cloudSyncStatus === "synced" ? "Synced to your account" : "Using this device" )}
      </p>
    )}
  </main>
);
}

if (screen === "work") {
  return (
    <main
  className={`work-screen screen-transition ${
    isNavigating ? "navigating" : ""
  }`}
>
      <button
        className="back-button"
        onClick={goBack}
      >
        ← Back
      </button>

      <div className="work-content">
        <p className="eyebrow">Work</p>

        <h1>What are you working on?</h1>

        <p className="description">
          Choose the applications you'll use during this session.
        </p>

        <button className="work-option">
          Choose applications
        </button>

        <button className="work-option">
          Set time
        </button>
      </div>
    </main>
  );
}


if (screen === "tasks") {
  return (
    <main
      className={`page screen-transition ${
        isNavigating ? "navigating" : ""
      }`}
    >
      <button className="back-button" onClick={goBack}>
        ← Back
      </button>
      
<div className="tasks-content">
        

<div className="task-input-container">
  <input
    className="task-input"
    type="text"
    placeholder="Add task"
    value={taskText}
    onChange={(event) => setTaskText(event.target.value)}
  />

  <button
    className="task-add-button"
    type="button"
    

onClick={() => {
  const text = taskText.trim();
  if (!text) return;

  setDraftTaskText(text);
  setDraftTaskDescription("");
  setDraftTaskDate(null);
  setTaskText("");
  setShowTaskForm(true);
}}


  >
    + Add
  </button>
</div>
{showTaskForm && (
  <div className="task-form task-form-modern-card">
    <div className="task-form-header">
      <div>
        <h2>Add a new task</h2>
        <p>Capture your task and stay focused.</p>
      </div>
      <button
        type="button"
        className="task-form-close"
        aria-label="Close task form"
        onClick={() => {
          setShowTaskForm(false);
          setDraftTaskText("");
          setDraftTaskDescription("");
          setDraftTaskDate(null);
          setShowTaskDatePicker(false);
          setActiveTaskId(null);
          setShowMonthYearWheels(false);
        }}
      >
        ×
      </button>
    </div>
    <label className="task-form-field-label" htmlFor="new-task-title">Task name</label>
    <input
      id="new-task-title"
      className="task-input"
      type="text"
      placeholder="Task title"
      value={draftTaskText}
      onChange={(event) => setDraftTaskText(event.target.value)}
    />

    <label className="task-form-field-label" htmlFor="new-task-description">Description</label>
    <textarea
      id="new-task-description"
      placeholder="Description (optional)"
      value={draftTaskDescription}
      maxLength={MAX_DESCRIPTION_LENGTH}
      onChange={(event) =>
        setDraftTaskDescription(event.target.value)
      }
    />

<button
  type="button"
  className="task-date-button"
  onClick={() => {
    const initialDate = draftTaskDate ?? new Date();

    setSelectedTaskDate(initialDate);
    setCalendarMonth(initialDate.getMonth());
    setCalendarYear(initialDate.getFullYear());
    setActiveTaskId(null);
    setShowMonthYearWheels(false);
    setShowTaskDatePicker(true);
  }}
>
  {draftTaskDate
    ? `Due date: ${draftTaskDate.toLocaleDateString()}`
    : "Set due date (optional)"}
</button>

    <div className="task-form-actions">
      <button
        type="button"
        onClick={() => {
          setShowTaskForm(false);
          setDraftTaskText("");
          setDraftTaskDescription("");
          setDraftTaskDate(null);
        }}
      >
        Cancel
      </button>

      <button
        type="button" 
        disabled={!draftTaskText.trim()}
        onClick={() => {
          updateTasks((current) => [
            ...current,
            {
              id: nextTaskId,
              syncId: createSyncId(),
              text: draftTaskText.trim(),
              description: draftTaskDescription.trim(),
              date: draftTaskDate,
              completed: false,
            },
          ]);

          setNextTaskId((current) => current + 1);
          setShowTaskForm(false);
          setDraftTaskText("");
          setDraftTaskDescription("");
          setDraftTaskDate(null);
        }}
      >
        Save task
      </button>
    </div>
  </div>
)}
{!showTaskForm && <div className="task-toolbar">
  <label htmlFor="task-sort">Sort by</label>
  <select
    id="task-sort"
    className="task-sort-select"
    value={taskSort}
    onChange={(event) => setTaskSort(event.target.value)}
  >
    <option value="dueSoonest">Earliest due date</option>
    <option value="dueLatest">Latest due date</option>
    <option value="newest">Newest added</option>
    <option value="oldest">Oldest added</option>
  </select>
</div>}
{!showTaskForm && (
<div className={`task-list ${showTaskDatePicker ? "calendar-open" : ""}`}>
  {tasks.length === 0 ? (
    <div className="task-empty-state">
      <div className="task-empty-icon">✓</div>
      <h2>No tasks yet</h2>
      <p>Add a task above to get started.</p>
    </div>
  ) : (
    
tasks
  .filter((task) =>
    editingTaskId !== null
      ? task.id === editingTaskId
      : true
  )
  .sort((a, b) => {
    if (taskSort === "newest") return b.id - a.id;
    if (taskSort === "oldest") return a.id - b.id;

    if (!a.date && !b.date) return 0;
    if (!a.date) return 1;
    if (!b.date) return -1;

    const difference = a.date.getTime() - b.date.getTime();
    return taskSort === "dueLatest" ? -difference : difference;
  })
  .map((task) => (
  <div className="task-item" key={task.id}>
    <div className="task-row">
      <div className="task-row-main">
      <button
        type="button"
        className={`task-checkbox ${task.completed ? "checked" : ""}`}
        aria-label={task.completed ? "Mark incomplete" : "Mark complete"}
        onClick={() =>
          updateTasks((current) =>
            current.map((item) =>
              item.id === task.id
                ? { ...item, completed: !item.completed }
                : item
            )
          )
        }
      >
        {task.completed ? "✓" : ""}
      </button>

      <div className="task-row-details">
        {editingTaskId === task.id ? (
          <input
            className="task-edit-input"
            value={editingTaskText}
            onChange={(event) => setEditingTaskText(event.target.value)}
            aria-label="Edit task name"
          />
        ) : (
          <span
            className={`task-row-title ${task.completed ? "completed" : ""}`}
          >
            {task.text}
          </span>
          
        )
        }{editingTaskId === task.id ? (
  <div className="task-description-edit-wrapper">
    <textarea
      className="task-description-input task-description-edit"
      placeholder="Add a description (optional)"
      value={editingTaskDescription}
      maxLength={MAX_DESCRIPTION_LENGTH}
      onChange={(event) =>
        setEditingTaskDescription(event.target.value)
      }
      rows={2}
      aria-label="Task description"
    />

    <span className="task-description-counter">
      {editingTaskDescription.length}/{MAX_DESCRIPTION_LENGTH}
    </span>
  </div>
) : (
  task.description?.trim() && (
    <p className="task-row-description">
      {task.description}
    </p>
  )
)}

        
<button
  type="button"
  className="task-row-date task-date-button"
  onClick={() => {
    setActiveTaskId(task.id);

    const dateToEdit = task.date ?? new Date();

    setSelectedTaskDate(dateToEdit);
    setCalendarMonth(dateToEdit.getMonth());
    setCalendarYear(dateToEdit.getFullYear());

    setShowMonthYearWheels(false);
    setShowTaskDatePicker(true);
  }}
>
  <span className="task-date-icon" aria-hidden="true">▦</span>
  {task.date
    ? task.date.toLocaleDateString("en-GB", {
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "Choose date"}
</button>


        {editingTaskId === task.id && (
          <div className="task-edit-actions">
            <button
              type="button"
              onClick={() => {
  const updatedText = editingTaskText.trim();

  if (!updatedText) return;

  updateTasks((current) =>
    current.map((item) =>
      item.id === task.id
        ? {
    ...item,
    text: updatedText,
    description: editingTaskDescription.trim(),
  }
        : item
    )
  );

  setEditingTaskId(null);
  setEditingTaskText("");
  setEditingTaskDescription("");
  setActiveTaskId(null);
  setShowTaskDatePicker(false);
}}
            >
              Save
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingTaskId(null);
                setEditingTaskText("");
              }}
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>

    <div className="task-menu-wrapper">
      <button
        type="button"
        className="task-menu-button"
        aria-label="Task options"
        onClick={() =>
          setOpenTaskMenuId((current) =>
            current === task.id ? null : task.id
          )
        }
      >
        ⋯
      </button>

      {openTaskMenuId === task.id && (
        <div className="task-menu">
          <button
            type="button"
            onClick={() => {
  setEditingTaskId(task.id);
  setEditingTaskText(task.text);
  setEditingTaskDescription(task.description ?? "");
  setOpenTaskMenuId(null);

  setActiveTaskId(task.id);

  const dateToEdit = task.date ?? new Date();

  setSelectedTaskDate(dateToEdit);
  setCalendarMonth(dateToEdit.getMonth());
  setCalendarYear(dateToEdit.getFullYear());

  setShowMonthYearWheels(false);
  setShowTaskDatePicker(true);
}}
          >
            Modify
          </button>

          <button
            type="button"
            className="task-delete-button"
            onClick={() => {
              setDeletedTaskSyncIds((current) => current.includes(task.syncId) ? current : [...current, task.syncId]);
              updateTasks((current) =>
                current.filter((item) => item.id !== task.id)
              );
              setOpenTaskMenuId(null);

              if (editingTaskId === task.id) {
                setEditingTaskId(null);
                setEditingTaskText("");
              }
            }}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  </div>

  </div>
  ))
)}
</div>
)}

  {showTaskDatePicker && (showTaskForm ? activeTaskId === null : activeTaskId !== null) && (
      <div className="task-calendar-overlay">
      <div className="task-calendar-modal">
      <div className="task-calendar-edit">
        
  <div className="task-calendar">
    <div className="task-calendar-header">
      <button
        type="button"
        onClick={() => changeCalendarMonth(-1)}
        aria-label="Previous month"
      >
        ‹
      </button>

      <button
        type="button"
        className="task-calendar-month-year"
        onClick={() => setShowMonthYearWheels((current) => !current)}
      >
        {monthNames[calendarMonth]} {calendarYear}
      </button>

      <button
        type="button"
        onClick={() => changeCalendarMonth(1)}
        aria-label="Next month"
      >
        ›
      </button>
      <button
  type="button"
  className="task-calendar-close"
  aria-label="Close calendar"
  onClick={() => {
    setShowTaskDatePicker(false);
    setShowMonthYearWheels(false);
    setActiveTaskId(null);
  }}
>
  ×
</button>
    </div>

    {showMonthYearWheels ? (
      <>
      <div className="task-calendar-wheels">
        

<div
  className="task-calendar-wheel"
  onWheel={(event) => {
    if (Math.abs(event.deltaY) < 10) return;
    changeCalendarMonth(event.deltaY > 0 ? 1 : -1);
  }}
  onTouchStart={(event) => {
    (event.currentTarget as HTMLDivElement).dataset.touchY =
      String(event.touches[0].clientY);
  }}
  onTouchEnd={(event) => {
    const startY = Number(
      (event.currentTarget as HTMLDivElement).dataset.touchY
    );
    const endY = event.changedTouches[0].clientY;
    const difference = startY - endY;

    if (Math.abs(difference) < 20) return;

    changeCalendarMonth(difference > 0 ? 1 : -1);
  }}
>
  <button
    type="button"
    onClick={() => changeCalendarMonth(-1)}
  >
    ▲
  </button>
  <span>{monthNames[calendarMonth]}</span>
  <button
    type="button"
    onClick={() => changeCalendarMonth(1)}
  >
    ▼
  </button>
</div>


        

<div
  className="task-calendar-wheel"
  onWheel={(event) => {
    if (Math.abs(event.deltaY) < 10) return;
    changeCalendarYear(event.deltaY > 0 ? 1 : -1);
  }}
  onTouchStart={(event) => {
    (event.currentTarget as HTMLDivElement).dataset.touchY =
      String(event.touches[0].clientY);
  }}
  onTouchEnd={(event) => {
    const startY = Number(
      (event.currentTarget as HTMLDivElement).dataset.touchY
    );
    const endY = event.changedTouches[0].clientY;
    const difference = startY - endY;

    if (Math.abs(difference) < 20) return;

    changeCalendarYear(difference > 0 ? 1 : -1);
  }}
>
  <button
    type="button"
    onClick={() => changeCalendarYear(-1)}
  >
    ▲
  </button>
    <span>{calendarYear}</span>
  <button
    type="button"
    onClick={() => changeCalendarYear(1)}
  >
    ▼
  </button>
</div>
    </div>
    <button
      type="button"
      className="task-calendar-done"
      onClick={selectCalendarMonthYear}
    >
      Done
    </button>
  </>  
    ) : (
      <>
        <div className="task-calendar-weekdays">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
            (day) => (
              <span key={day}>{day}</span>
            )
          )}
        </div>

        <div className="task-calendar-days">
          {Array.from(
            {
              length: new Date(
                calendarYear,
                calendarMonth,
                1
              ).getDay(),
            },
            (_, index) => (
              <span key={`empty-${index}`} />
            )
          )}

          {Array.from(
            {
              length: new Date(
                calendarYear,
                calendarMonth + 1,
                0
              ).getDate(),
            },
            (_, index) => {
              const day = index + 1;
              const isSelected =
                selectedTaskDate.getDate() === day &&
                selectedTaskDate.getMonth() === calendarMonth &&
                selectedTaskDate.getFullYear() === calendarYear;

              return (
                <button
                  key={day}
                  type="button"
                  className={
                    isSelected ? "selected" : ""
                  }
                  
onClick={() => {
  const chosenDate = new Date(calendarYear, calendarMonth, day);

  setSelectedTaskDate(chosenDate);

  if (showTaskForm && activeTaskId === null) {
    setDraftTaskDate(chosenDate);
  } else if (activeTaskId !== null) {
    updateTasks((current) =>
      current.map((item) =>
        item.id === activeTaskId
          ? {
              ...item,
              date: chosenDate,
              ...(editingTaskId === activeTaskId
                ? {
                    ...(editingTaskText.trim()
                      ? { text: editingTaskText.trim() }
                      : {}),
                    description: editingTaskDescription.trim(),
                  }
                : {}),
            }
          : item
      )
    );

    setEditingTaskId(null);
    setEditingTaskText("");
    setEditingTaskDescription("");
  }

  setActiveTaskId(null);
  setShowTaskDatePicker(false);
  setShowMonthYearWheels(false);
}}

                >
                  {day}
                </button>
              );
            }
          )}
        </div>
      </>
        )}
    </div>
  </div>
  </div>
      </div>
  )}

{!showTaskDatePicker && showDescriptionInput && (
  <div className="task-description-entry">
    <textarea
      className="task-description-input"
      placeholder="Add a description (optional)..."
      value={taskDescription}
      onChange={(event) => setTaskDescription(event.target.value)}
      rows={3}
      aria-label="Optional task description"
    />
    <button
      type="button"
      className="task-description-close"
      onClick={() => {
        setTaskDescription("");
        setShowDescriptionInput(false);
      }}
    >
      Remove description
    </button>
  </div>
)}


</div>
</main>
  );
}

if (screen === "history") {
  return (
    <main
  
  className={`history-screen screen-transition ${
    isNavigating ? "navigating" : ""
  }`}
>
      <button
        className="back-button"
        onClick={goBack}
      >
        ← Back
      </button>

      <div className="history-content">
        <h1>History</h1>

        <div className="history-table">
          <div className="history-header">
            <span>Session Date</span>
            <span>Started Time</span>
            <span>Duration</span>
            <span>Focus Time</span>
            <span>Selected Apps</span>
            <span>Rework</span>
          </div>

          {sessionHistory.length === 0 ? (
  <div className="history-empty">
    No sessions yet.
  </div>
) : (
  <div className="history-rows">
    {sessionHistory
  .slice(
  (historyPage - 1) * HISTORY_PAGE_SIZE,
  historyPage * HISTORY_PAGE_SIZE
)
  .map((session, index) => (
      <div className="history-row" key={index}>
        <span>{session.sessionDate}</span>

<span>{session.startedTime}</span>

<span>{session.duration}</span>

<span>{session.focusTime}</span>

<span>
  {session.selectedApps.length > 0
    ? session.selectedApps
        .map(
          (app) =>
            app
              .split("\\")
              .pop()
              ?.replace(/\.exe$/i, "")
              .replace(/\.root$/i, "") || app
        )
        .join(", ")
    : "Timer only"}
</span>

<span>
  <button
    className="history-rework-button"
    onClick={() => {
      setReworkSession(session);
      setScreen("applications");
    }}
  >
    Rework
  </button>
</span>
      </div>
    ))}
  </div>
)}
        </div>

        <div className="history-pagination">
          <button
  onClick={() => {
    setHistoryPage(1);
  }}
>
  |&lt;
</button>
          <button
  onClick={() => {
    if (historyPage > 1) {
      setHistoryPage((page) => page - 1);
    }
  }}
>
  &lt;
</button>
          <span>
  {sessionHistory.length === 0
  ? "0–0 of 0"
  : `${(historyPage - 1) * HISTORY_PAGE_SIZE + 1}–${Math.min(
  historyPage * HISTORY_PAGE_SIZE,
  sessionHistory.length
)} of ${sessionHistory.length}`}
</span>
          <button
  onClick={() => {
    const totalPages = Math.ceil(
  sessionHistory.length / HISTORY_PAGE_SIZE
);

    if (historyPage < totalPages) {
      setHistoryPage((page) => page + 1);
    }
  }}
>
  &gt;
</button>
          <button
  onClick={() => {
    const totalPages = Math.ceil(
  sessionHistory.length / HISTORY_PAGE_SIZE
);

    if (totalPages > 0) {
      setHistoryPage(totalPages);
    }
  }}
>
  &gt;|
</button>
        </div>
      </div>
    </main>
  );
}


if (screen === "account") {
  return (
    <main className="auth-screen account-screen">
      <button className="auth-back-button" type="button" onClick={goBack}>← Back</button>
      <div className="auth-brand">
        <img src="/deepwork-logo.png" alt="" />
        <span>deepwork</span>
      </div>
      <section className="auth-card account-card" aria-labelledby="account-title">
        <p className="account-eyebrow">YOUR ACCOUNT</p>
        <h1 id="account-title">Account</h1>
        <p className="account-email">{authUser?.email ?? "No signed-in account"}</p>
        {authUser ? (
          <>
            <form className="auth-form account-profile-form" onSubmit={async (event) => {
              event.preventDefault();
              const firstName = firstNameDraft.trim();
              if (!firstName || !supabase) return;
              setProfileBusy(true);
              setProfileFeedback("");
              try {
                const { data, error } = await supabase.auth.updateUser({ data: { first_name: firstName } });
                if (error) throw error;
                setAuthUser(data.user);
                setProfileFeedback("First name updated.");
              } catch (error) {
                setProfileFeedback(error instanceof Error ? error.message : "Could not update your profile.");
              } finally {
                setProfileBusy(false);
              }
            }}>
              <label className="auth-field">
                <span>First name</span>
                <input
                  value={firstNameDraft}
                  onChange={(event) => setFirstNameDraft(event.target.value)}
                  autoComplete="given-name"
                  maxLength={60}
                  required
                />
              </label>
              <button className="auth-submit" type="submit" disabled={profileBusy || !firstNameDraft.trim()}>
                {profileBusy ? "Saving…" : "Save changes"}
              </button>
              {profileFeedback && <p className="auth-feedback" role="status">{profileFeedback}</p>}
            </form>
            <div className="account-sync-panel">
              <span>Workspace sync</span>
              <strong className={cloudSyncStatus}>
                {cloudSyncStatus === "syncing" ? "Syncing" : cloudSyncStatus === "synced" ? "Synced" : cloudSyncStatus === "error" ? "Needs setup" : "Local"}
              </strong>
              <p>{cloudSyncMessage || (cloudSyncStatus === "synced" ? "Tasks and session history are synced to your account." : "Your account data stays available on this device.")}</p>
            </div>
            <button className="account-signout-button" type="button" onClick={async () => {
              if (!supabase) return;
              const { error } = await supabase.auth.signOut();
              if (error) {
                setProfileFeedback(error.message);
                return;
              }
              setAuthUser(null);
              setProfileFeedback("");
              setScreen("welcome");
            }}>Sign out</button>
          </>
        ) : (
          <button className="auth-submit" type="button" onClick={() => {
            setAuthMode("login");
            setScreen("auth");
          }}>Sign in</button>
        )}
      </section>
    </main>
  );
}

if (screen === "auth") {
  const isSignup = authMode === "signup";
  const isReset = authMode === "reset";
  const isNewPassword = authMode === "newPassword";

  return (
    <main className="auth-screen">
      <button className="auth-back-button" type="button" onClick={() => {
        setAuthFeedback("");
        setScreen("welcome");
      }}>← Back</button>
      <div className="auth-brand">
        <img src="/deepwork-logo.png" alt="" />
        <span>deepwork</span>
      </div>
      <section className="auth-card" aria-labelledby="auth-title">
        <h1 id="auth-title">{isReset ? "Reset your password" : isNewPassword ? "Choose a new password" : isSignup ? "Create your account" : "Open Workspace"}</h1>
        <p className="auth-subtitle">{isReset ? "Enter your email and we’ll send you a reset link." : isNewPassword ? "Choose a new password for your account." : isSignup ? "A little space to focus, wherever you work." : "Sign in to your DeepWork account."}</p>
        <form className="auth-form" onSubmit={async (event) => {
          event.preventDefault();
          setAuthFeedback("");
          if (!supabase || !isSupabaseConfigured) {
            setAuthFeedback("Authentication is not configured yet. Add your Supabase project URL and publishable key to .env.local.");
            return;
          }
          const formData = new FormData(event.currentTarget);
          const email = String(formData.get("email") ?? "").trim();
          const password = String(formData.get("password") ?? "");
          setAuthBusy(true);
          try {
            if (isSignup) {
              const firstName = String(formData.get("firstName") ?? "").trim();
              const { data, error } = await supabase.auth.signUp({
                email,
                password,
                options: {
                  data: { first_name: firstName },
                  emailRedirectTo: window.location.origin,
                },
              });
              if (error) throw error;
              if (data.session && data.user) {
                setAuthUser(data.user);
                setAuthFeedback("Account created. Welcome to DeepWork.");
                setScreen("welcome");
              } else {
                setAuthFeedback("Check your email for a confirmation link to finish creating your account.");
              }
            } else if (isReset) {
              const { error } = await supabase.auth.resetPasswordForEmail(email, {
                redirectTo: window.location.origin,
              });
              if (error) throw error;
              setAuthFeedback("If an account exists for that email, a password reset link is on its way.");
            } else if (isNewPassword) {
              const confirmPassword = String(formData.get("confirmPassword") ?? "");
              if (password !== confirmPassword) {
                setAuthFeedback("Those passwords do not match.");
                return;
              }
              const { data, error } = await supabase.auth.updateUser({ password });
              if (error) throw error;
              setAuthUser(data.user);
              setAuthMode("login");
              setAuthFeedback("Password updated. You can sign in with your new password.");
            } else {
              const { data, error } = await supabase.auth.signInWithPassword({ email, password });
              if (error) throw error;
              setAuthUser(data.user);
              setAuthFeedback("Signed in. Welcome back.");
              setScreen("welcome");
            }
          } catch (error) {
            setAuthFeedback(error instanceof Error ? error.message : "Authentication failed. Please try again.");
          } finally {
            setAuthBusy(false);
          }
        }}>
          {isSignup && (
            <label className="auth-field">
              <span>First name</span>
              <input name="firstName" autoComplete="given-name" placeholder="Your first name" required />
            </label>
          )}
          {!isNewPassword && <label className="auth-field">
            <span>Email</span>
            <input name="email" type="email" autoComplete="email" placeholder="Insert email" required />
          </label>}
          {!isReset && (
            <label className="auth-field">
              <span>Password</span>
              <span className="auth-password-wrap">
                <input name="password" type={showAuthPassword ? "text" : "password"} autoComplete={isSignup || isNewPassword ? "new-password" : "current-password"} placeholder={isNewPassword ? "New password" : "Your password"} minLength={8} required />
                <button className="auth-password-toggle" type="button" aria-label={showAuthPassword ? "Hide password" : "Show password"} onClick={() => setShowAuthPassword((visible) => !visible)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.6"/></svg>
                </button>
              </span>
            </label>
          )}
          {isNewPassword && <label className="auth-field">
            <span>Confirm password</span>
            <input name="confirmPassword" type={showAuthPassword ? "text" : "password"} autoComplete="new-password" placeholder="Enter it again" minLength={8} required />
          </label>}
          {!isSignup && !isReset && <button className="auth-text-link auth-forgot-link" type="button" onClick={() => { setAuthMode("reset"); setAuthFeedback(""); }}>Forgot password?</button>}
          <button className="auth-submit" type="submit" disabled={authBusy}>{authBusy ? "Please wait…" : isReset ? "Send reset link" : isNewPassword ? "Update password" : isSignup ? "Create account" : "Login"}</button>
          {authFeedback && <p className="auth-feedback" role="status">{authFeedback}</p>}
        </form>
        <div className="auth-divider" />
        <p className="auth-switch-copy">
          {isReset || isNewPassword ? "Remembered your password?" : isSignup ? "Already have an account?" : "New to DeepWork?"}{" "}
          <button className="auth-text-link" type="button" onClick={() => {
            setAuthMode(isReset || isNewPassword ? "login" : isSignup ? "login" : "signup");
            setAuthFeedback("");
          }}>{isReset ? "Sign in" : isSignup ? "Log in" : "Create an account"}</button>
        </p>
      </section>
    </main>
  );
}

if (!isDesktopApp && screen === "download") {
  return (
    <main className="landing-page landing-download-page">
      <header className="landing-nav download-page-nav">
        <a className="landing-brand" href="/" aria-label="DeepWork home">
          <img src="/deepwork-logo.png" alt="" />
          <span>deepwork</span>
        </a>
        <a className="download-page-back" href="/welcome">Back to DeepWork</a>
      </header>
      <section className="download-page-main">
        <div className="download-page-card">
          <div className="download-page-icon-wrap">
            <img src="/deepwork-logo.png" alt="" />
          </div>
          <span className="landing-eyebrow">WINDOWS DESKTOP APP</span>
          <h1>Download DeepWork</h1>
          <p className="download-page-lede">
            Bring your selected desktop apps into a focused workspace, switch between them inside your session, and keep your tasks close.
          </p>
          <div className="download-page-platforms">
            <a
              className="download-page-button"
              href={windowsInstallerHref}
              target="_blank"
              rel="noreferrer"
            >
              Download for Windows <span aria-hidden="true">↓</span>
            </a>
            <div className="download-page-mac-option" aria-label="Download for Mac, coming soon">
              <span>Download for Mac</span>
              <small>COMING SOON</small>
            </div>
          </div>
          <p className="download-page-meta">Version 0.1.0 <i /> 64-bit Windows installer <i /> .exe</p>
          <div className="download-page-divider" />
          <div className="download-page-steps">
            <div><span>01</span><p>Download the installer.</p></div>
            <div><span>02</span><p>Open it and follow the setup prompts.</p></div>
            <div><span>03</span><p>Launch DeepWork and start a focus session.</p></div>
          </div>
          <p className="download-page-browser-copy">
            Don’t want to install anything? <a href="/welcome">Use DeepWork in your browser.</a>
          </p>
        </div>
      </section>
      <footer className="landing-footer download-page-footer">
        <a className="landing-brand" href="/" aria-label="DeepWork home">
          <img src="/deepwork-logo.png" alt="" />
          <span>deepwork</span>
        </a>
        <span>Make room for meaningful work.</span>
      </footer>
    </main>
  );
}

if (!isDesktopApp && screen === "welcome" && !isBrowserWelcome) {
  return (
    <main className="landing-page">
      <header className="landing-nav">
        <a className="landing-brand" href="#top" aria-label="DeepWork home">
          <img src="/deepwork-logo.png" alt="" />
          <span>deepwork</span>
        </a>
        <nav className="landing-nav-links" aria-label="Main navigation">
          <a href="#features">Features</a>
          <a href="#how-it-works">How it works</a>
          <a href="#desktop-app">Windows app</a>
        </nav>
        <div className="landing-nav-actions">
          <button type="button" className="landing-signin" onClick={() => {
            if (authUser) navigateTo("account");
            else {
              setAuthMode("login");
              setAuthFeedback("");
              navigateTo("auth");
            }
          }}>
            {authUser ? accountFirstName || "Account" : "Sign in"}
          </button>
          <button type="button" className="landing-nav-cta" onClick={() => navigateTo("home")}>
            Open dashboard
          </button>
        </div>
      </header>

      <section className="landing-hero" id="top">
        <div className="landing-hero-copy">
          <span className="landing-eyebrow"><i /> MAKE SPACE FOR FOCUS</span>
          <h1>Give your best work<br /><em>room to happen.</em></h1>
          <p className="landing-lede">
            A quieter place to plan a focus session, keep your tasks close, and build a habit of doing meaningful work.
          </p>
          <div className="landing-hero-actions">
            <button type="button" className="landing-primary-cta" onClick={() => navigateTo("timer")}>
              Try the browser timer <span aria-hidden="true">→</span>
            </button>
            <a className="landing-secondary-cta" href={windowsDownloadHref}>
              Get the Windows app
            </a>
          </div>
          <p className="landing-hero-footnote">Start with a timer in your browser. No install needed.</p>
        </div>

        <div className="landing-preview-wrap" aria-label="Preview of the DeepWork focus timer">
          <div className="landing-orbit landing-orbit-one" />
          <div className="landing-orbit landing-orbit-two" />
          <div className="landing-timer-card">
            <div className="landing-timer-card-top">
              <div className="landing-preview-brand">
                <img src="/deepwork-logo.png" alt="" />
                <span>FOCUS SESSION</span>
              </div>
              <span className="landing-preview-status"><i /> READY</span>
            </div>
            <div className="landing-preview-time">25:00</div>
            <div className="landing-preview-track"><span /></div>
            <div className="landing-preview-bottom">
              <span>One thing at a time.</span>
              <span className="landing-preview-dot">◈</span>
            </div>
          </div>
          <span className="landing-preview-caption">A little structure. A lot more focus.</span>
        </div>
      </section>

      <section className="landing-features" id="features">
        <div className="landing-section-heading">
          <span className="landing-eyebrow">BUILT AROUND YOUR ATTENTION</span>
          <h2>Simple tools for deeper work.</h2>
          <p>Keep the session clear and the setup light.</p>
        </div>
        <div className="landing-feature-grid">
          <article className="landing-feature-card">
            <span className="landing-feature-icon timer-icon" aria-hidden="true">◷</span>
            <h3>A timer that stays out of the way</h3>
            <p>Set a duration and focus with a calm, uncluttered countdown. Browser sessions need no installation.</p>
          </article>
          <article className="landing-feature-card">
            <span className="landing-feature-icon workspace-icon" aria-hidden="true">⌘</span>
            <h3>Your work, in one workspace</h3>
            <p>On Windows, bring selected desktop apps into DeepWork and switch between them inside the session.</p>
          </article>
          <article className="landing-feature-card">
            <span className="landing-feature-icon history-icon" aria-hidden="true">↗</span>
            <h3>Keep your momentum</h3>
            <p>Capture tasks and review past sessions. Sign in to sync your workspace data with your account.</p>
          </article>
        </div>
      </section>

      <section className="landing-how" id="how-it-works">
        <div>
          <span className="landing-eyebrow">A FRESH START, EVERY SESSION</span>
          <h2>Choose one thing.<br /><em>Give it your attention.</em></h2>
        </div>
        <div className="landing-steps">
          <div><span>01</span><p>Choose a task or decide what you want to work on.</p></div>
          <div><span>02</span><p>Set a timer that fits the time you have.</p></div>
          <div><span>03</span><p>Start your session and return when the time is up.</p></div>
        </div>
      </section>

      <section className="landing-download" id="desktop-app">
        <div className="landing-download-glow" />
        <div className="landing-download-content">
          <img src="/deepwork-logo.png" alt="" />
          <div>
            <span className="landing-eyebrow">PREFER A DESKTOP WORKSPACE?</span>
            <h2>Bring your apps into focus.</h2>
            <p>The Windows app adds selected app workspaces and native app switching.</p>
          </div>
          <a href={windowsDownloadHref}>
            Download for Windows <span aria-hidden="true">↗</span>
          </a>
        </div>
      </section>

      <footer className="landing-footer">
        <a className="landing-brand" href="#top" aria-label="DeepWork home">
          <img src="/deepwork-logo.png" alt="" />
          <span>deepwork</span>
        </a>
        <span>Make room for meaningful work.</span>
        <button type="button" onClick={() => {
          setAuthMode("login");
          setAuthFeedback("");
          navigateTo("auth");
        }}>Sign in</button>
      </footer>
      <a className="landing-download-corner" href={windowsDownloadHref}>
        Download for Windows
      </a>
    </main>
  );
}

return (
  <main
    className={`welcome screen-transition ${
    isNavigating ? "navigating" : ""
  }`}
    onMouseMove={handleMouseMove}
    onClick={() => navigateTo("home")}
    style={{
      background: `radial-gradient(
        circle 280px at ${mousePosition.x}% ${mousePosition.y}%,
        #202123 0%,
        #171819 100%
      )`,
    }}
  >
    <div className="welcome-brand" aria-label="DeepWork">
      <img src="/deepwork-logo.png" alt="" />
      <span>deepwork</span>
    </div>
    <p>welcome {accountFirstName || "user"},</p>

    <button className="start-work">
      lets get into the work
    </button>
    <a
      className="welcome-download-link"
      href={windowsDownloadHref}
      onClick={async (event) => {
        event.stopPropagation();
        if (!isDesktopApp) return;

        event.preventDefault();
        try {
          await openUrl(windowsDownloadHref);
        } catch (error) {
          console.error("Could not open the Windows download page:", error);
        }
      }}
    >
      Download for Windows
    </a>
    <button
      className="welcome-sync-link"
      onClick={async (event) => {
        event.stopPropagation();
        if (authUser) {
          navigateTo("account");
          return;
        }
        setAuthMode("login");
        setAuthFeedback("");
        navigateTo("auth");
      }}
    >
      {authUser ? "Account" : "Sign in"}
    </button>
  </main>
);
}

export default App;
