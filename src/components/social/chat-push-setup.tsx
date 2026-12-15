/**
 * Chat push setup (chat features, theme E): the permission +
 * subscription UI for true closed-tab push notifications.
 *
 * Sits under the existing "Chat notifications" section in Settings
 * (the #82 opt-in OS notifications only fire while the app is open).
 * This one subscribes the device to Web Push, so a message can wake
 * the app when the tab is closed — but only once Fred has done the
 * server side (VAPID keys + the `chat-push` edge function deployed).
 * Until then the component says so plainly instead of offering a
 * toggle that promises what it cannot deliver.
 *
 * Renders from sync state first (`isPushSupported` /
 * `getPushPermission`), then refreshes the live subscription state in
 * an effect — so it renders with `renderToStaticMarkup` in tests.
 */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  getChatPushStatus,
  getPushPermission,
  isPushSupported,
  subscribeToChatPush,
  unsubscribeFromChatPush,
  type ChatPushStatus,
} from "@/lib/social/chat-safety";

export function ChatPushSetup() {
  const [status, setStatus] = useState<ChatPushStatus>(() => ({
    supported: isPushSupported(),
    permission: getPushPermission(),
    subscribed: false,
    endpoint: null,
    demo: false,
    needsVapidKey: true,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getChatPushStatus().then((next) => {
      if (!cancelled) setStatus(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const togglePush = async (on: boolean) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    if (!on) {
      const result = await unsubscribeFromChatPush();
      setBusy(false);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setStatus((prev) => ({ ...prev, subscribed: false, endpoint: null }));
      setNotice("Push notifications turned off on this device.");
      return;
    }
    const result = await subscribeToChatPush();
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setStatus((prev) => ({
      ...prev,
      subscribed: true,
      endpoint: result.data.endpoint,
      demo: result.data.demo,
      permission: "granted",
    }));
    setNotice(
      result.data.demo
        ? "Subscribed on this device (demo mode — no server will deliver pushes yet)."
        : "Push notifications on — new messages will notify you even when Knowly is closed.",
    );
  };

  return (
    <div className="panel-quiet space-y-3 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Push notifications</p>
          <p className="text-xs leading-5 text-muted-foreground">
            {status.supported
              ? "Get notified about new messages even when Knowly is closed."
              : "Push notifications aren't supported in this browser — the in-app and OS notifications above still work while Knowly is open."}
          </p>
        </div>
        <Switch
          checked={status.subscribed}
          disabled={!status.supported || status.needsVapidKey || busy}
          onCheckedChange={(on) => void togglePush(on)}
          aria-label="Push notifications"
        />
      </div>
      {status.needsVapidKey && status.supported && (
        <p className="text-xs leading-5 text-muted-foreground">
          Push isn't ready yet — the app still needs its VAPID keys and the chat-push server
          function deployed. Ask the app owner to finish the push setup.
        </p>
      )}
      {status.permission === "denied" && (
        <p className="text-xs leading-5 text-muted-foreground">
          Notifications are blocked for Knowly in this browser — allow them in your browser settings
          to turn push on.
        </p>
      )}
      {status.demo && status.subscribed && (
        <p className="text-xs leading-5 text-muted-foreground">
          Demo mode: this subscription is stored on this device only — no server will deliver
          pushes.
        </p>
      )}
      {error && (
        <p
          className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs leading-5 text-destructive"
          role="alert"
        >
          {error}
        </p>
      )}
      {notice && <p className="text-xs leading-5 text-muted-foreground">{notice}</p>}
      {status.subscribed && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          loading={busy}
          onClick={() => void togglePush(false)}
        >
          Turn off push on this device
        </Button>
      )}
    </div>
  );
}
