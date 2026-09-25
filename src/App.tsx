import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./App.css";

type Screen = "welcome" | "home" | "work" | "tasks" | "timer" | "applications" | "session";
type Application = {
  name: string;
  path: string;
};
function App() {
  const [screen, setScreen] = useState<Screen>("welcome");
  const [hours, setHours] = useState(0);
const [minutes, setMinutes] = useState(0);
const [seconds, setSeconds] = useState(3);
const [sessionSeconds, setSessionSeconds] = useState(0);
const [applications, setApplications] = useState<string[]>([]);
const [availableApplications, setAvailableApplications] =
  useState<Application[]>([]);
  const [showApplicationPicker, setShowApplicationPicker] =
  useState(false);
useEffect(() => {
  if (screen !== "session" || sessionSeconds <= 0) {
    return;
  }

  const timer = window.setInterval(() => {
    setSessionSeconds((current) => {
      if (current <= 1) {
        return 0;
      }

      return current - 1;
    });
  }, 1000);

  return () => {
    window.clearInterval(timer);
  };
}, [screen]);
useEffect(() => {
  if (screen !== "session") {
    return;
  }

  const checkActiveWindow = async () => {
    try {
      const activeApplication = await invoke<string>(
  "get_active_application"
);

console.log("Active application:", activeApplication);
    } catch (error) {
      console.error("Failed to get active window:", error);
    }
  };

  checkActiveWindow();

  const interval = window.setInterval(checkActiveWindow, 1000);

  return () => {
    window.clearInterval(interval);
  };
}, [screen]);
[screen, sessionSeconds];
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
{applications.length > 0 && (
  <section className="selected-apps-section">
    <div className="selected-apps-heading">
      <div>
        <h2>Selected applications</h2>
        <p>
          {applications.length}{" "}
          {applications.length === 1 ? "app" : "apps"} ready for your session
        </p>
      </div>

      <button
        className="clear-apps-button"
        onClick={() => setApplications([])}
      >
        Clear all
      </button>
    </div>

    <div className="selected-apps-grid">
      {applications.map((application) => {
        const appName = application
          .split("\\")
          .pop()
          ?.replace(/\.exe$/i, "")
          .replace(/\.Root$/i, "") || application;

        return (
          <div
            className="selected-app-card"
            key={application}
          >
            <div className="selected-app-icon">
              {appName.charAt(0).toUpperCase()}
            </div>

            <div className="selected-app-info">
              <span className="selected-app-name">
                {appName}
              </span>
              
            </div>

            <button
              className="remove-app-button"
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
  </section>
)}
        <div className="application-picker">
<button
  className="add-application"
  onClick={async () => {
  let intervalId: number | undefined;
  let timeoutId: number | undefined;
  let checking = false;

  const stopWatching = () => {
    if (intervalId !== undefined) {
      window.clearInterval(intervalId);
      intervalId = undefined;
    }

    if (timeoutId !== undefined) {
      window.clearTimeout(timeoutId);
      timeoutId = undefined;
    }
  };

  try {
    await invoke("open_apps_folder");

    intervalId = window.setInterval(async () => {
      if (checking) return;

      checking = true;

      try {
        const name = await invoke<string>("get_selected_app");

        if (name) {
          setApplications((current) =>
            current.includes(name) ? current : [...current, name]
          );
        }
      } catch (error) {
        console.log("Selection read failed:", error);
      } finally {
        checking = false;
      }
    }, 2000);

    timeoutId = window.setTimeout(stopWatching, 120_000);
  } catch (error) {
    stopWatching();
    console.error("Could not open AppsFolder:", error);
  }
}}

>
  <span className="add-application-icon">+</span>
  <span>Add an application</span>
</button>
</div>

<button
  className="start-work-button"
  onClick={() => {
  const totalSeconds =
    hours * 3600 +
    minutes * 60 +
    seconds;

  if (totalSeconds <= 0) {
    return;
  }

  setSessionSeconds(totalSeconds);
  setScreen("session");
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
    <p className="session-status">
      You're in a work session.
    </p>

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
      onClick={() => setScreen("home")}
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