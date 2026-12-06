import { useState, useEffect, useCallback, useRef, useId } from 'react';
import { Settings, X } from 'lucide-react';
import { useSettings } from '../../contexts/SettingsContext';
import { SETTINGS_EVENT } from '../../lib/settings-events';
import { SettingsNav, type SettingsTab } from './SettingsNav';
import { SettingsMessage, showSettingsMessage } from './SettingsMessage';
import { GeneralSettings } from './sections/GeneralSettings';
import { ClockSettings } from './sections/ClockSettings';
import { BackgroundSettings } from './sections/BackgroundSettings';
import { WeatherSettings } from './sections/WeatherSettings';
import { QuotesSettings } from './sections/QuotesSettings';
import { LinksSettings } from './sections/LinksSettings';
import { AppHub } from './sections/AppHub';
import { APP_IDS, type AppId } from '../../lib/apps';
import { AppCenterPanel } from './sections/AppCenterPanel';
import { LayoutSettings } from './sections/LayoutSettings';
import { AccountSettings } from './sections/AccountSettings';
import { useLiquidGlass } from '../../hooks/useLiquidGlass';
import { shouldDismissPanel } from '../../lib/panel-dismissal';

export function SettingsPanel() {
  const glassRef = useLiquidGlass<HTMLDivElement>('panel');
  const { reset } = useSettings();
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [openAppId, setOpenAppId] = useState<AppId | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [moreBelow, setMoreBelow] = useState(false);
  const wasOpen = useRef(false);

  // Keyboard users: opening moves focus to the first tab; closing returns it to
  // the gear if it was inside the panel (WCAG 2.4.3). `inert` on the hidden
  // content (below) keeps the invisible panel out of the tab order.
  useEffect(() => {
    const container = glassRef.current;
    if (isOpen) {
      container?.querySelector<HTMLElement>('.settings-nav-btn.active')?.focus();
    } else if (wasOpen.current) {
      const active = document.activeElement;
      if (!active || active === document.body || container?.contains(active)) toggleRef.current?.focus();
    }
    wasOpen.current = isOpen;
  }, [isOpen, glassRef]);

  useEffect(() => {
    const toggleHandler = () => {
      setIsOpen((prev) => {
        if (!prev) setActiveTab('general');
        return !prev;
      });
    };
    const closeHandler = () => setIsOpen(false);
    const accountHandler = () => {
      setActiveTab('account');
      setIsOpen(true);
    };
    const weatherHandler = () => {
      setActiveTab('weather');
      setIsOpen(true);
    };
    const spotifyHandler = () => {
      setActiveTab('apps');
      setOpenAppId('spotify');
      setIsOpen(true);
    };
    const appHandler = (event: Event) => {
      const app = (event as CustomEvent<unknown>).detail;
      if (!APP_IDS.includes(app as AppId)) return;
      setActiveTab('apps');
      setOpenAppId(app as AppId);
      setIsOpen(true);
    };
    document.addEventListener(SETTINGS_EVENT.OPEN_APP, appHandler);
    document.addEventListener(SETTINGS_EVENT.OPEN_SPOTIFY, spotifyHandler);
    document.addEventListener(SETTINGS_EVENT.TOGGLE, toggleHandler);
    document.addEventListener(SETTINGS_EVENT.CLOSE, closeHandler);
    document.addEventListener(SETTINGS_EVENT.OPEN_ACCOUNT, accountHandler);
    document.addEventListener(SETTINGS_EVENT.OPEN_WEATHER, weatherHandler);
    return () => {
      document.removeEventListener(SETTINGS_EVENT.OPEN_APP, appHandler);
      document.removeEventListener(SETTINGS_EVENT.OPEN_SPOTIFY, spotifyHandler);
      document.removeEventListener(SETTINGS_EVENT.TOGGLE, toggleHandler);
      document.removeEventListener(SETTINGS_EVENT.CLOSE, closeHandler);
      document.removeEventListener(SETTINGS_EVENT.OPEN_ACCOUNT, accountHandler);
      document.removeEventListener(SETTINGS_EVENT.OPEN_WEATHER, weatherHandler);
    };
  }, []);

  /**
   * Dismissal, now that the panel has no close button and no backdrop.
   *
   * The backdrop used to be the click-outside: a full-screen element under the
   * panel catching every stray click. Removing it for an element anchored in a
   * corner means the panel needs to listen for itself.
   *
   * Escape is not optional here. With the X gone, a keyboard user who opened
   * this panel would otherwise have no way out of it at all.
   */
  useEffect(() => {
    if (!isOpen) return;

    // The app centre is a sibling of this panel rather than a child, so a click
    // on the Connect button for an integration used to land "outside" and
    // dismiss the panel underneath it - taking the component driving the OAuth
    // call with it. shouldDismissPanel owns that distinction.
    const onPointerDown = (event: MouseEvent) => {
      if (shouldDismissPanel(event.target as Node | null, glassRef.current)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Escape dismisses the topmost thing, which is the app centre when one is
      // open - closing the panel out from under it would take both at once.
      if (openAppId) {
        setOpenAppId(null);
        return;
      }
      setIsOpen(false);
    };

    // `mousedown` rather than `click`: a click whose target React unmounts
    // mid-gesture - deleting a row, switching a tab - fails the `contains`
    // check afterwards and would close the panel as a side effect.
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, glassRef, openAppId]);

  const closeApp = useCallback(() => setOpenAppId(null), []);

  // The page re-renders from the defaults by itself; connected-app flags are
  // re-read from the server by the integration sync, so no reload is needed.
  const handleReset = useCallback(async () => {
    await reset();
    showSettingsMessage('Everything is back to its defaults.');
  }, [reset]);

  // A fade at the foot of the body says there is more to scroll to.
  const measure = useCallback(() => {
    const body = bodyRef.current;
    if (body) setMoreBelow(body.scrollHeight - body.scrollTop - body.clientHeight > 4);
  }, []);
  useEffect(() => {
    const body = bodyRef.current;
    if (!isOpen || !body) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    if (body.firstElementChild) observer.observe(body.firstElementChild);
    return () => observer.disconnect();
  }, [isOpen, activeTab, measure]);
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [activeTab]);

  return (
    <>
      {/* Single container: gear button when collapsed, full panel when expanded */}
      <div
        ref={glassRef}
        className={`settings-container glass-panel${isOpen ? ' open' : ''}`}
        role={isOpen ? 'dialog' : undefined}
        aria-labelledby={isOpen ? titleId : undefined}
      >
        {/* Collapsed state: gear button - direct child so it's always visible.
            A real button (it was a clickable div, unreachable by keyboard). */}
        <button
          ref={toggleRef}
          type="button"
          className="settings-icon"
          aria-label="Open settings"
          aria-expanded={isOpen}
          inert={isOpen}
          onClick={() => setIsOpen(true)}
        >
          <Settings size={20} aria-hidden="true" />
        </button>

        {/* Expanded state: full panel content */}
        <div className="settings-inner" inert={!isOpen}>
          <h2 id={titleId} className="sr-only">
            Settings
          </h2>
          <SettingsNav active={activeTab} onChange={setActiveTab} />
          <div className="settings-main" data-more={moreBelow}>
            <button
              type="button"
              className="settings-close"
              aria-label="Close settings"
              title="Close (Esc)"
              onClick={() => setIsOpen(false)}
            >
              <X size={18} aria-hidden="true" />
            </button>
            <div className="settings-body" ref={bodyRef} onScroll={measure}>
              <SettingsMessage />

              {activeTab === 'general' && <GeneralSettings onReset={handleReset} />}
              {activeTab === 'clock' && <ClockSettings />}
              {activeTab === 'background' && <BackgroundSettings />}
              {activeTab === 'weather' && <WeatherSettings />}
              {activeTab === 'quotes' && <QuotesSettings />}
              {activeTab === 'links' && <LinksSettings />}
              {activeTab === 'apps' && <AppHub onOpenApp={setOpenAppId} />}
              {activeTab === 'layout' && <LayoutSettings />}
              {activeTab === 'account' && <AccountSettings />}
            </div>
          </div>
        </div>
      </div>

      {/* App center panel - centered overlay above settings */}
      {openAppId && <AppCenterPanel appId={openAppId} onClose={closeApp} />}
    </>
  );
}
