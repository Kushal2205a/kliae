import { useState } from "react";
import { ArrowRight, Folder, FolderOpen, Moon, Plus, Settings, Sun, Trash2 } from "lucide-react";
import kliaeLogo from "../../../assets/kliae.png";
import { version } from "../../../package.json";
import type { RecentWorkspace } from "../../types";
import { useUIStore } from "../../stores/useUIStore";
import { getWelcomeBackgroundMotion, setWelcomeBackgroundMotion, type WelcomeBackgroundMotion } from "../../services/appSettings";
import WelcomeBackgroundShimmer from "./WelcomeBackgroundShimmer";
import WelcomeSettingsDialog from "./WelcomeSettingsDialog";
import "./WelcomeScreen.css";

interface WelcomeScreenProps {
  recents: RecentWorkspace[];
  onCreateWorkspace: () => void;
  onOpenWorkspace: () => void;
  onOpenRecent: (path: string) => void;
  onDeleteRecent: (path: string) => void;
}

export default function WelcomeScreen({
  recents,
  onCreateWorkspace,
  onOpenWorkspace,
  onOpenRecent,
  onDeleteRecent,
}: WelcomeScreenProps) {
  const themeMode = useUIStore((s) => s.themeMode);
  const toggleThemeMode = useUIStore((s) => s.toggleThemeMode);
  const [showSettings, setShowSettings] = useState(false);
  const [backgroundMotion, setBackgroundMotion] = useState(getWelcomeBackgroundMotion);
  const [lastOpened, ...otherRecents] = recents.slice(0, 5);
  const lightMode = themeMode === "light";
  const ThemeIcon = lightMode ? Moon : Sun;

  return (
    <div className="welcome-screen" data-theme={themeMode}>
      <WelcomeBackgroundShimmer motion={backgroundMotion} lightMode={lightMode} />
      <main className="welcome-content">
        <header className="welcome-header">
          <div className="welcome-brand" role="img" aria-label="Kliae">
            <img src={kliaeLogo} alt="" width={26} height={26} />
            <span aria-hidden="true">Klia<b>∈</b></span>
          </div>
          <div className="welcome-actions">
            <button
              type="button"
              className="welcome-button welcome-utility"
              onClick={() => setShowSettings(true)}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="welcome-button welcome-utility"
              onClick={toggleThemeMode}
              title={lightMode ? "Switch to dark theme" : "Switch to light theme"}
              aria-label={lightMode ? "Switch to dark theme" : "Switch to light theme"}
            >
              <ThemeIcon size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="welcome-heading">
          <h1>Workspaces</h1>
          <div className="welcome-actions">
            <button type="button" className="welcome-button" onClick={onOpenWorkspace}>
              <FolderOpen size={16} aria-hidden="true" />
              Open
            </button>
            <button type="button" className="welcome-button" onClick={onCreateWorkspace}>
              <Plus size={16} aria-hidden="true" />
              New workspace
            </button>
          </div>
        </div>

        {lastOpened ? (
          <div className="welcome-layout">
            <section className="welcome-last-opened" aria-labelledby="welcome-last-opened-label">
              <div className="welcome-card-heading">
                <h2 id="welcome-last-opened-label">Last opened</h2>
                <button
                  type="button"
                  className="welcome-button welcome-utility welcome-remove"
                  onClick={() => onDeleteRecent(lastOpened.path)}
                  title="Remove from recents"
                  aria-label={`Remove ${lastOpened.name} from recents`}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="welcome-checkpoint">
                <h3>{lastOpened.name}</h3>
                <p title={lastOpened.path}><Folder size={14} aria-hidden="true" /><span>{lastOpened.path}</span></p>
              </div>
              <div className="welcome-card-footer">
                <button type="button" className="welcome-button welcome-continue" onClick={() => onOpenRecent(lastOpened.path)}>
                  Continue <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </section>

            {otherRecents.length > 0 && (
              <section className="welcome-recents" aria-labelledby="welcome-recents-label">
                <h2 id="welcome-recents-label">Other recent workspaces</h2>
                <ul>
                  {otherRecents.map((recent) => (
                    <li className="welcome-recent" key={recent.path}>
                      <button type="button" className="welcome-recent-open" onClick={() => onOpenRecent(recent.path)} title={recent.path}>
                        <FolderOpen size={16} aria-hidden="true" />
                        <span>{recent.name}</span>
                      </button>
                      <time dateTime={recent.lastOpened}>{new Date(recent.lastOpened).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</time>
                      <button
                        type="button"
                        className="welcome-button welcome-utility welcome-remove"
                        onClick={() => onDeleteRecent(recent.path)}
                        title="Remove from recents"
                        aria-label={`Remove ${recent.name} from recents`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : (
          <p className="welcome-empty">Open an existing workspace or create one to get started.</p>
        )}
      </main>

      <footer className="shrink-0 px-4 pb-5 text-center text-xs text-[var(--welcome-muted)]">
        v{version}
      </footer>

      {showSettings && (
        <WelcomeSettingsDialog
          backgroundMotion={backgroundMotion}
          onBackgroundMotionChange={(motion: WelcomeBackgroundMotion) => {
            setBackgroundMotion(motion);
            setWelcomeBackgroundMotion(motion);
          }}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
