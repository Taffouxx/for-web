import { createSignal, onCleanup, onMount } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";

import "./updater.css";

interface UpdateProgress {
  event: string;
  chunk_length?: number;
  content_length?: number;
  downloaded: number;
  progress: number;
}

interface UpdateStatus {
  status: string;
  version?: string;
  error?: string;
}

type UpdaterState = 
  | "checking"
  | "downloading"
  | "installing"
  | "done"
  | "error";

export default function Updater() {
  const [state, setState] = createSignal<UpdaterState>("checking");
  const [progress, setProgress] = createSignal(0);
  const [version, setVersion] = createSignal<string | null>(null);
  const [retryCount, setRetryCount] = createSignal(0);

  const MAX_RETRIES = 3;
  const RETRY_DELAYS = [1000, 2000, 4000];

  let unlistenStatus: UnlistenFn | null = null;
  let unlistenProgress: UnlistenFn | null = null;

  const cleanup = () => {
    unlistenStatus?.();
    unlistenProgress?.();
  };

  onCleanup(cleanup);

  const handleStatus = (status: UpdateStatus) => {
    switch (status.status) {
      case "checking":
        setState("checking");
        break;
      case "update_available":
        setVersion(status.version ?? null);
        break;
      case "downloading":
        setState("downloading");
        break;
      case "installing":
        setState("installing");
        break;
      case "installed":
      case "up_to_date":
        setState("done");
        setTimeout(() => showMainAndCloseSplash(), 500);
        break;
      case "launching":
        setState("done");
        break;
      case "error":
        if (retryCount() >= MAX_RETRIES) {
          setState("error");
          setTimeout(() => showMainAndCloseSplash(), 2000);
        }
        break;
    }
  };

  const handleProgress = (data: UpdateProgress) => {
    setProgress(data.progress);
  };

  const showMainAndCloseSplash = async () => {
    try {
      await invoke("show_main_window");
    } catch (e) {
      console.error("Failed to show main window:", e);
    }
  };

  const runUpdateCycle = async () => {
    while (retryCount() <= MAX_RETRIES) {
      try {
        const updateVersion = await invoke<string | null>("check_for_update");
        
        if (updateVersion) {
          setVersion(updateVersion);
          await invoke("download_and_install");
        } else {
          await showMainAndCloseSplash();
        }
        return;
      } catch {
        const current = retryCount();
        
        if (current < MAX_RETRIES) {
          setRetryCount(current + 1);
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS[current]));
        } else {
          await showMainAndCloseSplash();
          return;
        }
      }
    }
  };

  onMount(async () => {
    unlistenStatus = await listen<UpdateStatus>("updater-status", (event) => {
      handleStatus(event.payload);
    });

    unlistenProgress = await listen<UpdateProgress>("updater-progress", (event) => {
      handleProgress(event.payload);
    });

    runUpdateCycle();
  });

  const getStatusText = () => {
    switch (state()) {
      case "checking":
        return "Checking for updates...";
      case "downloading":
        return `Downloading ${version() ?? "update"}...`;
      case "installing":
        return "Installing update...";
      case "done":
        return "Launching Zeelo...";
      case "error":
        return "Update failed. Starting...";
    }
  };

  return (
    <div class="splash-container">
      <img 
        src="/assets/web/logo.svg" 
        alt="Zeelo" 
        class="splash-logo"
      />
      <p class="splash-status">{getStatusText()}</p>
      {(state() === "downloading" || state() === "installing") && (
        <div class="splash-progress">
          <div 
            class="splash-progress-fill" 
            style={{ width: `${progress()}%` }}
          />
        </div>
      )}
    </div>
  );
}
