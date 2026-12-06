use std::sync::Mutex;

use tauri::Manager;

/// Shared deep-link state (bug-bash-2 #2).
///
/// A `knowly://auth/*` link can arrive before the main window is ready
/// (cold start via the link) or while the app runs. The link is stashed
/// here until the main window can be navigated to it: the cold-start
/// link is delivered from setup, and the running-app handler delivers
/// later ones. There is no server to wait for on any platform since 5.2
/// (static frontend served from Tauri's asset protocol), so delivery is
/// attempted immediately whenever a link arrives.
struct AppDeepLinkState {
    /// Latest auth deep link not yet delivered to the window, as an
    /// in-app path (see `translate_auth_deep_link`).
    pending_auth_link: Mutex<Option<String>>,
}

/// Translates a `knowly://auth/callback` / `knowly://auth/reset-password`
/// deep link into the matching in-app `/auth/*` path, preserving query
/// and fragment. Since the PKCE switch (item 91) the emailed link carries
/// a single-use `?code=` in the query, which the Supabase client exchanges
/// for a session on load; the fragment is preserved for backwards
/// compatibility with any implicit-flow link still in flight. Anything
/// else returns `None` and is ignored.
/// The path is resolved to a full URL at delivery time
/// (`resolve_auth_target`): against the window's current URL, which is
/// the asset-protocol origin on every platform since 5.2 (static
/// frontend, no Node server).
fn translate_auth_deep_link(url: &url::Url) -> Option<String> {
    if url.scheme() != "knowly" || url.host_str() != Some("auth") {
        return None;
    }
    let path = match url.path() {
        "/callback" => "/auth/callback",
        "/reset-password" => "/auth/reset-password",
        _ => return None,
    };
    let mut target = path.to_string();
    if let Some(query) = url.query() {
        target.push('?');
        target.push_str(query);
    }
    if let Some(fragment) = url.fragment() {
        target.push('#');
        target.push_str(fragment);
    }
    Some(target)
}

/// Turns an in-app `/auth/*` path (from `translate_auth_deep_link`) into
/// a full URL the main window can navigate to, by resolving it against
/// the window's current URL. Since 5.2 the window serves the static
/// frontend from Tauri's asset protocol on every platform
/// (`tauri://localhost`, `http(s)://tauri.localhost` on Windows/Android),
/// so the resolved URL is an in-app asset-protocol URL — no server
/// origin is involved.
fn resolve_auth_target(window: &tauri::WebviewWindow, path: &str) -> Option<url::Url> {
    window.url().ok()?.join(path).ok()
}

/// Delivers a stashed auth deep link to the main window, if there is one
/// and the window exists. Returns true when a link was navigated to.
fn deliver_pending_auth_link(app: &tauri::AppHandle) -> bool {
    let state = app.state::<AppDeepLinkState>();
    let target = {
        let Ok(mut pending) = state.pending_auth_link.lock() else {
            return false;
        };
        pending.take()
    };
    let Some(target) = target else {
        return false;
    };
    let Some(window) = app.get_webview_window("main") else {
        // No window yet: hold the link for the next delivery attempt
        // instead of dropping it.
        if let Ok(mut pending) = state.pending_auth_link.lock() {
            *pending = Some(target);
        }
        return false;
    };
    // Restoring a minimized window is a desktop concept — the method
    // does not exist on mobile webviews.
    #[cfg(desktop)]
    let _ = window.unminimize();
    let _ = window.set_focus();
    // The stashed target is an in-app path; resolve it against the
    // window's asset-protocol origin. If it cannot be resolved yet, hold
    // the link for the next attempt instead of dropping it.
    let Some(url) = resolve_auth_target(&window, &target) else {
        if let Ok(mut pending) = state.pending_auth_link.lock() {
            *pending = Some(target);
        }
        return false;
    };
    match window.navigate(url) {
        Ok(()) => true,
        Err(err) => {
            eprintln!("Failed to navigate Knowly window to auth deep link: {err}");
            false
        }
    }
}

/// Handles one incoming deep link: auth links are stashed and delivered
/// to the main window immediately (there is no server to wait for since
/// 5.2); anything else is ignored.
fn handle_auth_deep_link(app: &tauri::AppHandle, url: &url::Url) {
    let Some(target) = translate_auth_deep_link(url) else {
        return;
    };
    let state = app.state::<AppDeepLinkState>();
    if let Ok(mut pending) = state.pending_auth_link.lock() {
        *pending = Some(target);
    }
    deliver_pending_auth_link(app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Bug-bash-2 #2: the single-instance plugin must be registered first
    // (it routes a clicked knowly:// link to the running app instead of
    // spawning a second copy). Single-instance is desktop-only, but the
    // deep-link plugin is registered on all platforms since 5.2: mobile
    // needs it too so knowly:// auth links reach the app.
    let mut builder = tauri::Builder::default();
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));
    }
    builder = builder.plugin(tauri_plugin_deep_link::init());
    builder
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            // Deep links are handled on all platforms since 5.2 (mobile
            // included): register the scheme, listen for links while the
            // app runs, and pick up the link that launched the app.
            // The main window is created before this setup hook runs
            // (Tauri creates config windows first), so a cold-start link
            // can be delivered to it right away — no server to wait for.
            {
                use tauri_plugin_deep_link::DeepLinkExt;

                app.manage(AppDeepLinkState {
                    pending_auth_link: Mutex::new(None),
                });

                // Register knowly:// with the OS when possible. Installed
                // builds get this from the bundler, but an AppImage run
                // without a launcher integration has no installer to do
                // it, so register at runtime too. A failure here must not
                // stop the app from starting. Compile-time gated:
                // register_all only exists on desktop (mobile gets the
                // scheme from the app manifest instead), so a runtime
                // cfg!() check alone would not compile on mobile.
                #[cfg(any(target_os = "windows", target_os = "linux"))]
                {
                    if let Err(err) = app.deep_link().register_all() {
                        eprintln!("Could not register knowly:// scheme: {err}");
                    }
                }

                let handle = app.handle().clone();
                let handle_for_links = handle.clone();
                let _ = app.deep_link().on_open_url(move |event| {
                    for url in event.urls() {
                        handle_auth_deep_link(&handle_for_links, &url);
                    }
                });

                // Link that launched the app (cold start). The plugin
                // keeps it in `current` because its launch event fires
                // before this listener exists.
                match app.deep_link().get_current() {
                    Ok(Some(urls)) => {
                        for url in urls {
                            handle_auth_deep_link(&handle, &url);
                        }
                    }
                    Ok(None) => {}
                    Err(err) => eprintln!("Could not read launch deep link: {err}"),
                }
            }

            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        // No exit handling needed since 5.2: there is no sidecar process
        // to kill (static frontend; the port-3000 orphan bug dies with
        // it). Deep links arriving while the app runs are handled by the
        // on_open_url listener registered in setup.
        .run(|_app_handle, _event| {});
}
#[cfg(test)]
mod tests {
    use super::translate_auth_deep_link;

    fn translated(raw: &str) -> Option<String> {
        translate_auth_deep_link(&url::Url::parse(raw).unwrap())
    }

    #[test]
    fn translates_callback_keeping_fragment_tokens() {
        // Supabase's implicit flow carries the session in the fragment.
        // The translation is an in-app path now; the origin is resolved
        // at delivery time against the window's asset-protocol URL.
        assert_eq!(
            translated("knowly://auth/callback#access_token=abc&refresh_token=def&type=signup")
                .as_deref(),
            Some("/auth/callback#access_token=abc&refresh_token=def&type=signup")
        );
    }

    #[test]
    fn translates_reset_password_keeping_query_and_fragment() {
        assert_eq!(
            translated(
                "knowly://auth/reset-password?next=/dashboard#access_token=abc&type=recovery"
            )
            .as_deref(),
            Some("/auth/reset-password?next=/dashboard#access_token=abc&type=recovery")
        );
    }

    #[test]
    fn translates_plain_callback_without_tokens() {
        assert_eq!(
            translated("knowly://auth/callback").as_deref(),
            Some("/auth/callback")
        );
    }

    #[test]
    fn rejects_anything_that_is_not_an_auth_deep_link() {
        for raw in [
            "https://auth/callback",
            "knowly://other/callback",
            "knowly://auth/dashboard",
            "knowly://auth/",
            "knowly://auth/callback/extra",
        ] {
            assert_eq!(translated(raw), None, "{raw} must not translate");
        }
    }
}
