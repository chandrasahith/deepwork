import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import "./App.css";

type Screen = "welcome" | "home" | "work" | "tasks" | "timer" | "applications" | "session";
type Application = {
  name: string;
  path: string;
};
function App() {
    
    const warningSentRef = useRef(false);
  const [screen, setScreen] = useState<Screen>("welcome");
  const [hours, setHours] = useState(0);
const [minutes, setMinutes] = useState(0);
const [seconds, setSeconds] = useState(5);
const [sessionSeconds, setSessionSeconds] = useState(0);
const [focusedSeconds, setFocusedSeconds] = useState(0);
const [pausedSeconds, setPausedSeconds] = useState(0);
const [applications, setApplications] = useState<string[]>([]);
const [isFocusPaused, setIsFocusPaused] = useState(false);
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

  if (applications.length === 0) {
    setIsFocusPaused(false);
    return;
  }

  let checking = false;

  const normalizeAppName = (name: string) => {
    const fileName = name
      .split(/[\\/]/)
      .pop() ?? name;

    const normalized = fileName
      .replace(/\.exe$/i, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");

    const aliases: Record<string, string> = {
      calculator: "calculator",
      calculatorapp: "calculator",
      googlechrome: "chrome",
      chrome: "chrome",
      microsoftedge: "msedge",
      msedge: "msedge",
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

      const activeNames = [
        normalizeAppName(activeTitle),
        normalizeAppName(activePath),
      ].filter(Boolean);

      const isAllowed = applications.some((app) => {
        const selectedName = normalizeAppName(app);

        return activeNames.some((activeName) =>
          activeName === selectedName ||
          activeName.includes(selectedName) ||
          selectedName.includes(activeName)
        );
      });

      setIsFocusPaused(!isAllowed);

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

useEffect(() => {
  if (
    screen !== "session" ||
    sessionSeconds <= 0 ||
    isFocusPaused
  ) {
    return;
  }

  const countdownInterval = window.setInterval(() => {
    setSessionSeconds((current) =>
      current > 0 ? current - 1 : 0
    );
    setFocusedSeconds((current) => current + 1);
    
  }, 1000);

  return () => {
    window.clearInterval(countdownInterval);
  };
}, [screen, sessionSeconds > 0, isFocusPaused]);
useEffect(() => {
  if (
    screen !== "session" ||
    sessionSeconds <= 0 ||
    !isFocusPaused
  ) {
    return;
  }

  const pausedInterval = window.setInterval(() => {
    setPausedSeconds((current) => current + 1);
  }, 1000);

  return () => {
    window.clearInterval(pausedInterval);
  };
}, [screen, sessionSeconds > 0, isFocusPaused]);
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
const [history, setHistory] = useState<Screen[]>([]);

const navigateTo = (nextScreen: Screen) => {
  setHistory((current) => [...current, screen]);
  setScreen(nextScreen);
};

const goBack = () => {
  setHistory((current) => {
    if (current.length === 0) {
      return current;
    }

    const previousScreen = current[current.length - 1];

    setScreen(previousScreen);

    return current.slice(0, -1);
  });
};

  const [mousePosition, setMousePosition] = useState({
    x: 50,
    y: 50,
  });

  const handleMouseMove = (event: React.MouseEvent<main>) => {
    const rect = event.currentTarget.getBoundingClientRect();

    setMousePosition({
      x: ((event.clientX - rect.left) / rect.width) * 100,
      y: ((event.clientY - rect.top) / rect.height) * 100,
    });
  };
if (screen === "timer") {
  return (
    <main className="timer-screen">
      <button
        className="back-button"
        onClick={() => setScreen("home")}
      >
        ← Back
      </button>

      <div className="timer-picker">
        <button
        className="timer-continue"
        onClick={() => setScreen("applications")}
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
  return (
    <main className="applications-screen">
      <button
        className="back-button"
        onClick={() => setScreen("timer")}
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

    try {
      for (const application of applications) {
        await invoke("launch_application", {
          appName: application,
        });
      }

      setSessionSeconds(totalSeconds);
      setFocusedSeconds(0);
      setPausedSeconds(0);
      setScreen("session");
    } catch (error) {
      console.error("Failed to launch selected application:", error);

      window.alert(
        `Could not launch a selected application: ${error}`
      );
    }
  }}
>
  Start Work
</button>

        
      </div>
      
    </main>
  );
}
if (screen === "session") {
  const sessionHours = Math.floor(sessionSeconds / 3600);
  const sessionMinutes = Math.floor((sessionSeconds % 3600) / 60);
  const sessionRemainingSeconds = sessionSeconds % 60;

  return (
    <main className="session-screen">
      <div className="session-content">
        <p className="session-label">Deepwork</p>

        <div
  className={`session-time ${
    sessionSeconds === 0 ? "session-complete" : ""
  }`}
>
          {String(sessionHours).padStart(2, "0")}:
          {String(sessionMinutes).padStart(2, "0")}:
          {String(sessionRemainingSeconds).padStart(2, "0")}
        </div>

        {sessionSeconds > 0 ? (
  <>
        {isFocusPaused && (
  <div className="focus-warning">
    <strong>Focus paused</strong>
    <p>
      Return to a selected app to continue your session.
    </p>
  </div>
)}

    {/* Keep the rest of your existing session content here */}
    {applications.length > 0 && (
      <div className="session-applications">
        <p>Applications</p>

        {applications.map((application) => (
          <span
            className="session-application"
            key={application}
          >
            {application.split("\\").pop()}
          </span>
        ))}
      </div>
    )}

    <button
  className="end-session-button"
  onClick={() => {
  setSessionSeconds(0);
  setIsFocusPaused(false);
  setApplications([]);
  setScreen("home");
}}
>
  End session
</button>
  </>
) : (
  <>
    <p className="session-status">
      Your planned work time is complete.
    </p>

    <button
  className="end-session-button"
  onClick={() => {
  setSessionSeconds(0);
  setIsFocusPaused(false);
  setApplications([]);
  setScreen("home");
}}
>
  Done
</button>

  </>
)}
      </div>
    </main>
  );
}
  if (screen === "home") {
  return (
  <main className="home-screen">
    <button
      className="back-button"
      onClick={() => setScreen("welcome")}
    >
      ← Back
    </button>

    <div className="home">
      <button onClick={() => setScreen("timer")}>Work</button>
      <button onClick={() => setScreen("tasks")}>Tasks</button>
    </div>
  </main>
);
}

if (screen === "work") {
  return (
    <main className="work-screen">
      <button
        className="back-button"
        onClick={() => setScreen("home")}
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
    <main className="page">
      <button
        className="back-button"
        onClick={() => setScreen("home")}
      >
        ← Back
      </button>

        <div className="tasks-content">
          <p className="eyebrow">Tasks</p>
          <h1>Your work, organized.</h1>
          <p className="description">
            Tasks will live here.
          </p>
        </div>
      </main>
    );
  }



return (
  <main
    className="welcome"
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
    <p>welcome Sahith,</p>

    <button className="start-work">
      lets get into the work
    </button>
  </main>
);
}

export default App;