import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import "./App.css";

type Screen = "welcome" | "home" | "work" | "tasks" | "history" | "timer" | "applications" | "session";
type Application = {
  name: string;
  path: string;
  executable: string | null;
};
type SessionHistory = {
  sessionDate: string;
  startedTime: string;
  duration: string;
  focusTime: string;
  selectedApps: string[];
};
function App() {
    
    const warningSentRef = useRef(false);
    
    const disallowedChecksRef = useRef(0);
    
    const lastAllowedApplicationRef = useRef<string | null>(null);
  const [screen, setScreen] = useState<Screen>("welcome");
  const [isNavigating] = useState(false);
  const HISTORY_PAGE_SIZE = 10;
  const [hours, setHours] = useState(0);
const [minutes, setMinutes] = useState(0);
const [seconds, setSeconds] = useState(5);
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
const workspaceContentRef = useRef<HTMLElement | null>(null);


useEffect(() => {
  const workspace = workspaceContentRef.current;

  if (!workspace || !activeApplication) {
    return;
  }

  let resizeFrame = 0;
  let disposed = false;

  const resizeEmbeddedWindow = async () => {
    const rect = workspace.getBoundingClientRect();

    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }

    cancelAnimationFrame(resizeFrame);

    resizeFrame = requestAnimationFrame(async () => {
      if (disposed) return;

      try {
        // SetWindowPos expects physical pixels in the parent HWND's client
        // coordinate space. The workspace rectangle is measured in CSS pixels.
        const scaleFactor = window.devicePixelRatio || 1;

        await invoke("resize_embedded_window", {
          x: Math.round(rect.left * scaleFactor),
          y: Math.round(rect.top * scaleFactor),
          width: Math.max(1, Math.round(rect.width * scaleFactor)),
          height: Math.max(1, Math.round(rect.height * scaleFactor)),
        });
      } catch (error) {
        console.error(
          "Failed to resize embedded application:",
          error
        );
      }
    });
  };

  const observer = new ResizeObserver(() => {
    void resizeEmbeddedWindow();
  });

  observer.observe(workspace);

  void resizeEmbeddedWindow();

  return () => {
    disposed = true;
    observer.disconnect();
    cancelAnimationFrame(resizeFrame);
  };
}, [activeApplication]);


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

  return application;
}

const [tasks, setTasks] = useState<
  {
    id: number;
    text: string;
    description: string;
    date: Date | null;
    completed: boolean;
  }[]
>([]);

const [openTaskMenuId, setOpenTaskMenuId] = useState<number | null>(null);
const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
const [editingTaskText, setEditingTaskText] = useState("");
const [nextTaskId, setNextTaskId] = useState(1);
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
useEffect(() => {
  const loadHistory = async () => {
    try {
      const savedHistory = await invoke<{
  session_date: string;
  started_time: string;
  duration: string;
  focus_time: string;
  selected_apps: string[];
}[]>("load_history");

      setSessionHistory(
  savedHistory.map((session) => ({
    sessionDate: session.session_date,
    startedTime: session.started_time,
    duration: session.duration,
    focusTime: session.focus_time,
    selectedApps: session.selected_apps,
  }))
);
    } catch (error) {
      console.error("Failed to load history:", error);
    }
  };

  loadHistory();
}, []);
const [sessionHistory, setSessionHistory] = useState<SessionHistory[]>([]);
const [historyPage, setHistoryPage] = useState(1);
const [sessionStartedAt, setSessionStartedAt] = useState<Date | null>(null);
const [isFocusPaused, setIsFocusPaused] = useState(false);
const [isTimerManuallyPaused, setIsTimerManuallyPaused] = useState(false);
const [isTimerExpanded, setIsTimerExpanded] = useState(false);
const [continueWorking, setContinueWorking] = useState(false);
const [, setShowSessionTaskForm] = useState(false);
const [, setFocusLockSupport] = useState<string | null>(null);
useEffect(() => {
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

    checking = true;

    try {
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

const isAllowed = Boolean(matchedApplication);
if (applications.length === 0) {
  try {
    const activeApplication = await invoke<string>(
      "get_active_application"
    );

    const [, activePath = ""] = activeApplication.split("|");

    const isDeepworkActive =
      activePath.toLowerCase().includes("deepwork");

    setIsFocusPaused(!isDeepworkActive);
  } catch (error) {
    console.error(
      "Failed to check active application:",
      error
    );
  }

  return;
}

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
  lastAllowedApplicationRef.current = matchedApplication!;
  setIsFocusPaused(false);
} else {
  disallowedChecksRef.current += 1;
  setIsFocusPaused(true);

  // Wait for two consecutive disallowed detections.
  if (disallowedChecksRef.current < 2) {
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
    await invoke("focus_application", {
      appName: targetApplication,
    });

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

  const interval = window.setInterval(
    checkActiveApplication,
    1000
  );

  return () => {
    window.clearInterval(interval);
  };
}, [screen, applications]);
useEffect(() => {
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
    setApplications(reworkSession.selectedApps);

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
          Choose the applications you want to work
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
  <button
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
  </button>

{showApplicationPicker && (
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
<button
  className="applications-start-button"
  
  onClick={async () => {
  const totalSeconds =
    hours * 3600 +
    minutes * 60 +
    seconds;

  if (totalSeconds <= 0) {
    return;
  }

  if (applications.length === 0) {
    window.alert("Please select at least one application.");
    return;
  }

  
try {
  // Initialize the session before attempting native embedding.
  setActiveApplication(applications[0]);
  setSessionSeconds(totalSeconds);
  setPlannedSessionSeconds(totalSeconds);
  setFocusedSeconds(0);
  setPausedSeconds(0);
  setSessionStartedAt(new Date());
  setIsFocusPaused(false);
  setIsTimerManuallyPaused(false);
  setIsTimerExpanded(false);
  setContinueWorking(false);

  // Render the workspace first.
  navigateTo("session");

  // Test embedding only the first selected application.
  window.setTimeout(async () => {
    try {
      const application = applications[0];

      await invoke("launch_application", {
        appName: application,
      });

      await new Promise((resolve) =>
        window.setTimeout(resolve, 1000)
      );

      await invoke("embed_application_window", {
        processName: getProcessName(application),
      });
      // Give Windows a moment to attach and show the native window.
await new Promise((resolve) => window.setTimeout(resolve, 150));

const workspace = workspaceContentRef.current;

if (workspace) {
  const rect = workspace.getBoundingClientRect();
  const scaleFactor = window.devicePixelRatio || 1;

  await invoke("resize_embedded_window", {
    x: Math.round(rect.left * scaleFactor),
    y: Math.round(rect.top * scaleFactor),
    width: Math.max(1, Math.round(rect.width * scaleFactor)),
    height: Math.max(1, Math.round(rect.height * scaleFactor)),
  });
}
    } catch (error) {
      console.error(
        "Single-application embedding test failed:",
        error
      );

      window.alert(
        `Could not embed the application: ${error}`
      );
    }
  }, 300);
} catch (error) {
  console.error("Failed to start work session:", error);
  window.alert(`Could not start the work session: ${error}`);
}

  }
}

>
  Start Session
</button>

        
      </div>
      
    </main>
  );
}
if (screen === "session") {
  const sessionHours = Math.floor(sessionSeconds / 3600);
  const sessionMinutes = Math.floor((sessionSeconds % 3600) / 60);
  const sessionRemainingSeconds = Math.floor(sessionSeconds % 60);
  const formattedTime = `${String(sessionHours).padStart(2, "0")}:${String(sessionMinutes).padStart(2, "0")}:${String(sessionRemainingSeconds).padStart(2, "0")}`;

  const finishSession = async () => {
    // Detach native application windows before unmounting the workspace.
    // Otherwise the HWND remains parented to Deepwork and can stay visible
    // over the home screen after the session ends.
    try {
      await invoke<string>("detach_embedded_window");
    } catch (error) {
      console.error("Failed to restore embedded application windows:", error);
      window.alert(`Could not fully restore application windows: ${error}`);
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
        sessionDate, startedTime, duration, focusTime, selectedApps: [...applications],
      };
      setSessionHistory((current) => {
        const updatedHistory = [newSession, ...current];
        invoke("save_history", {
          history: updatedHistory.map((session) => ({
            session_date: session.sessionDate,
            started_time: session.startedTime,
            duration: session.duration,
            focus_time: session.focusTime,
            selected_apps: session.selectedApps,
          })),
        }).catch((error) => console.error("Failed to save history:", error));
        return updatedHistory;
      });
    }
    setSessionSeconds(0);
    setFocusedSeconds(0);
    setPausedSeconds(0);
    setSessionStartedAt(null);
    setIsFocusPaused(false);
    setIsTimerManuallyPaused(false);
    setContinueWorking(false);
    setShowSessionTaskForm(false);
    setApplications([]);
    setActiveApplication(null);
    setScreen("home");
  };



  return (
    <main className={`session-screen screen-transition ${isNavigating ? "navigating" : ""}`}>
      <button className="session-fullscreen-button" aria-label="Toggle fullscreen" onClick={async () => {
        try {
          const currentWindow = getCurrentWindow();
          await currentWindow.setFullscreen(!(await currentWindow.isFullscreen()));
        } catch (error) {
          console.error("Could not toggle fullscreen:", error);
        }
      }}>⛶</button>

      <div
        className={`session-timer-dock ${isTimerExpanded ? "expanded" : "collapsed"}`}
        onMouseEnter={() => setIsTimerExpanded(true)}
        onMouseLeave={() => setIsTimerExpanded(false)}
      >
        <button className="timer-pill" onClick={() => setIsTimerExpanded((current) => !current)} aria-label="Show timer controls">
          <span className={`timer-status-dot ${isTimerManuallyPaused || isFocusPaused ? "paused" : "running"}`} />
          <span>{formattedTime}</span>
          {isTimerManuallyPaused && <span className="timer-paused-label">Paused</span>}
        </button>
        {isTimerExpanded && (
          <div className="session-timer-controls">
            <span className="timer-controls-time">{formattedTime}</span>
            <button onClick={() => setIsTimerManuallyPaused((paused) => !paused)} disabled={sessionSeconds <= 0 || continueWorking}>
              {isTimerManuallyPaused ? "Resume" : "Pause"}
            </button>
            <button className="timer-stop-locked" disabled title="The session cannot be ended early from this control">🔒 Stop</button>
            <button onClick={() => setShowSessionTaskForm((show) => !show)}>+ Add Task</button>
          </div>
        )}
      </div>

      <div className="session-workspace">
        <header className="workspace-heading">
          <div>
            <p className="session-label">Deepwork</p>
            <h1>Workspace</h1>
          </div>
          <span className="workspace-mode">{continueWorking ? "Continue working" : sessionSeconds <= 0 ? "Time complete" : "Focus session"}</span>
        </header>

        {isFocusPaused && (
          <div className="focus-warning">
            <strong>Focus paused</strong>
            <p>Return to a selected app to continue your session.</p>
          </div>
        )}

        <nav className="workspace-app-tabs" aria-label="Workspace applications">
  {applications.map((application) => (
    <button
      key={application}
      type="button"
      className={`workspace-app-tab ${
        activeApplication === application ? "active" : ""
      }`}
      onClick={async () => {
        if (activeApplication === application) return;

        try {
          await invoke("switch_embedded_application", {
            processName: getProcessName(application),
          });
          setActiveApplication(application);
        } catch (error) {
          console.error("Failed to switch embedded application:", error);
          window.alert(`Could not switch to ${application}: ${error}`);
        }
      }}
    >
      {application.split(/[\\/]/).pop()}
    </button>
  ))}
</nav>

<section
  className="workspace-app-content"
  ref={workspaceContentRef}
  aria-label={
    activeApplication
      ? `${activeApplication} workspace`
      : "Application workspace"
  }
/>


        

        {sessionSeconds <= 0 && !continueWorking && (
          <section className="session-complete-card">
            <h2>Your planned time is complete.</h2>
            <p>Your focus restrictions will remain active if you continue working.</p>
            <div className="session-complete-actions">
              <button className="session-end-primary" onClick={finishSession}>End Session</button>
              <button className="session-continue-button" onClick={() => { setContinueWorking(true); setIsTimerManuallyPaused(false); }}>Continue Working</button>
            </div>
          </section>
        )}
        {continueWorking && (
          <div className="continue-working-note">Timer complete · Focus monitoring remains active.</div>
        )}
      </div>
      <button
  type="button"
  onClick={async () => {
    try {
      await invoke("switch_embedded_application", {
        processName: "Discord.exe",
      });

      window.alert("Switched to Discord successfully.");
    } catch (error) {
      console.error("Failed to switch application:", error);
      window.alert(`Could not switch application: ${error}`);
    }
  }}
>
  Test Discord Embedding
</button>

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
          setTasks((current) => [
            ...current,
            {
              id: nextTaskId,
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
          setTasks((current) =>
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

  setTasks((current) =>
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
              setTasks((current) =>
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
    setTasks((current) =>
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
    : "—"}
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
    <p>welcome user,</p>

    <button className="start-work">
      lets get into the work
    </button>
  </main>
);
}

export default App;