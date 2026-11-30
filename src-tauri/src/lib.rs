use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use std::time::Duration;

use tauri::Manager;
use tauri_plugin_shell::ShellExt;

/// Handle to the Node sidecar, kept so it can be killed when the app exits.
/// Dropping a `CommandChild` does *not* kill the process (tauri-plugin-shell
/// 2.3.6 has no `Drop` impl for it), so without this the server is orphaned
/// on port 3000 and breaks the next launch. (Rebased onto bug-bash-2 lib.rs:
/// the deep-link rewrite kept the old `let (_, _child)` discard.)
struct ServerChild(std::sync::Mutex<Option<tauri_plugin_shell::process::CommandChild>>);

/// Local address the bundled Node server listens on. Auth deep links are
/// translated back to this origin so the app's own webview — and Supabase's
/// `detectSessionInUrl` — sees a normal `/auth/*` navigation.
const LOCAL_APP_ORIGIN: &str = "http://127.0.0.1:3000";

/// Shared deep-link state (bug-bash-2 #2).
///
/// A `knowly://auth/*` link can arrive before the bundled server is up
/// (cold start via the link) or while the app runs. The link is stashed
/// here until the main window can be navigated to it: the server-ready
/// branch delivers a cold-start link, and the running-app handler
/// delivers later ones once `server_ready` is set.
struct AppDeepLinkState {
    /// Set once the bundled Node server answers on 127.0.0.1:3000.
    server_ready: AtomicBool,
    /// Latest auth deep link not yet delivered to the window.
    pending_auth_link: Mutex<Option<String>>,
}

/// Translates a `knowly://auth/callback` / `knowly://auth/reset-password`
/// deep link into the matching local URL, preserving query and fragment
/// (Supabase's implicit flow carries the session tokens in the fragment).
/// Anything else returns `None` and is ignored.
fn translate_auth_deep_link(url: &url::Url) -> Option<String> {
    if url.scheme() != "knowly" || url.host_str() != Some("auth") {
        return None;
    }
    let path = match url.path() {
        "/callback" => "/auth/callback",
        "/reset-password" => "/auth/reset-password",
        _ => return None,
    };
    let mut target = format!("{LOCAL_APP_ORIGIN}{path}");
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
    let _ = window.unminimize();
    let _ = window.set_focus();
    match window.navigate(target.parse().unwrap()) {
        Ok(()) => true,
        Err(err) => {
            eprintln!("Failed to navigate Knowly window to auth deep link: {err}");
            false
        }
    }
}

/// Handles one incoming deep link: auth links are stashed and delivered
/// to the main window as soon as the server is up; anything else is
/// ignored.
fn handle_auth_deep_link(app: &tauri::AppHandle, url: &url::Url) {
    let Some(target) = translate_auth_deep_link(url) else {
        return;
    };
    let state = app.state::<AppDeepLinkState>();
    if let Ok(mut pending) = state.pending_auth_link.lock() {
        *pending = Some(target);
    }
    if state.server_ready.load(Ordering::SeqCst) {
        deliver_pending_auth_link(app);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Bug-bash-2 #2: the single-instance plugin must be registered first
    // (it routes a clicked knowly:// link to the running app instead of
    // spawning a second copy), then the deep-link plugin. Both are
    // desktop-only; other targets skip them.
    let mut builder = tauri::Builder::default();
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));
        builder = builder.plugin(tauri_plugin_deep_link::init());
    }
    builder
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;

                app.manage(AppDeepLinkState {
                    server_ready: AtomicBool::new(false),
                    pending_auth_link: Mutex::new(None),
                });

                // Register knowly:// with the OS when possible. Installed
                // builds get this from the bundler, but an AppImage run
                // without a launcher integration has no installer to do
                // it, so register at runtime too. A failure here must not
                // stop the app from starting.
                if cfg!(any(target_os = "windows", target_os = "linux")) {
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

            app.manage(ServerChild(std::sync::Mutex::new(None)));

            let app_handle = app.handle().clone();

            tauri::async_runtime::spawn(async move {
                let resource_dir = match app_handle.path().resource_dir() {
                    Ok(path) => path,
                    Err(err) => {
                        eprintln!("Failed to get resource directory: {err}");
                        return;
                    }
                };

let server_path = resource_dir
    .join(".output")
    .join("server")
    .join("index.mjs");

let server_path = server_path
    .to_string_lossy()
    .trim_start_matches(r"\\?\")
    .to_string();

                println!("Starting Knowly server:");
                println!("{}", server_path);

                // If something already answers on port 3000, our server can
                // never bind it: it exits silently with code 0 while the
                // readiness poll below gets a 200 from the squatter, so the
                // window navigates to a server that isn't ours and stays
                // blank. Fail loudly instead of launching a doomed sidecar.
                if std::net::TcpStream::connect("127.0.0.1:3000").is_ok() {
                    eprintln!("Port 3000 is already in use — most likely a Knowly server orphaned by an earlier launch (the app never killed its server on exit). Kill it with `fuser -k 3000/tcp` (or stop your own dev server on 3000) and launch the AppImage again.");
                    return;
                }

                let sidecar = match app_handle.shell().sidecar("knowly-node") {
                    Ok(command) => command,
                    Err(err) => {
                        eprintln!("Failed to create Node sidecar command: {err}");
                        return;
                    }
                };

let (mut rx, child) = match sidecar
    .args([server_path.as_str()])
    .env("HOST", "127.0.0.1")
    .env("PORT", "3000")
    .spawn()
{
    Ok(result) => result,
    Err(err) => {
        eprintln!("Failed to start Knowly server: {err}");
        return;
    }
};

                if let Some(state) = app_handle.try_state::<ServerChild>() {
                    if let Ok(mut slot) = state.inner().0.lock() {
                        *slot = Some(child);
                    }
                }

tauri::async_runtime::spawn(async move {
    use tauri_plugin_shell::process::CommandEvent;

    while let Some(event) = rx.recv().await {
        match event {
            CommandEvent::Stdout(line) => {
                println!("[Knowly Node] {}", String::from_utf8_lossy(&line));
            }
            CommandEvent::Stderr(line) => {
                eprintln!("[Knowly Node ERROR] {}", String::from_utf8_lossy(&line));
            }
            CommandEvent::Terminated(payload) => {
                eprintln!("[Knowly Node] Process terminated: {:?}", payload);
                break;
            }
            _ => {}
        }
    }
});

                println!("Knowly server process started.");

                let mut ready = false;

                for attempt in 1..=100 {
                    match reqwest::get("http://127.0.0.1:3000").await {
                        Ok(response) if response.status().is_success() => {
                            println!(
                                "Knowly server is ready after {} attempts.",
                                attempt
                            );
                            ready = true;
                            break;
                        }
                        _ => {
                            tokio::time::sleep(Duration::from_millis(100)).await;
                        }
                    }
                }

                if !ready {
                    eprintln!("Knowly server failed to become ready.");
                    return;
                }

                if let Some(window) = app_handle.get_webview_window("main") {
                    println!("Navigating Knowly window to Nitro server...");

                    // A knowly://auth/* link may have launched the app
                    // (cold start). Navigate to it instead of the plain
                    // origin so the sign-in completes in this window.
                    // The pending link is claimed and the server marked
                    // ready under one lock, and the lock is held across
                    // the navigation: a link arriving at this exact
                    // moment waits on it and is delivered right after,
                    // instead of being overwritten by this navigation.
                    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
                    {
                        let state = app_handle.state::<AppDeepLinkState>();
                        let mut pending = state
                            .pending_auth_link
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner());
                        let target = pending
                            .take()
                            .unwrap_or_else(|| LOCAL_APP_ORIGIN.to_string());
                        state.server_ready.store(true, Ordering::SeqCst);
                        if let Err(err) = window.navigate(target.parse().unwrap()) {
                            eprintln!("Failed to navigate Knowly window: {err}");
                        }
                    }
                    #[cfg(not(any(
                        target_os = "macos",
                        target_os = "windows",
                        target_os = "linux"
                    )))]
                    {
                        if let Err(err) = window.navigate(LOCAL_APP_ORIGIN.parse().unwrap()) {
                            eprintln!("Failed to navigate Knowly window: {err}");
                        }
                    }
                } else {
                    eprintln!("Could not find the main Knowly window.");
                }
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                if let Some(state) = app_handle.try_state::<ServerChild>() {
                    if let Ok(mut slot) = state.inner().0.lock() {
                        if let Some(child) = slot.take() {
                            let _ = child.kill();
                        }
                    }
                }
            }
        });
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
        assert_eq!(
            translated("knowly://auth/callback#access_token=abc&refresh_token=def&type=signup")
                .as_deref(),
            Some("http://127.0.0.1:3000/auth/callback#access_token=abc&refresh_token=def&type=signup")
        );
    }

    #[test]
    fn translates_reset_password_keeping_query_and_fragment() {
        assert_eq!(
            translated("knowly://auth/reset-password?next=/dashboard#access_token=abc&type=recovery")
                .as_deref(),
            Some(
                "http://127.0.0.1:3000/auth/reset-password?next=/dashboard#access_token=abc&type=recovery"
            )
        );
    }

    #[test]
    fn translates_plain_callback_without_tokens() {
        assert_eq!(
            translated("knowly://auth/callback").as_deref(),
            Some("http://127.0.0.1:3000/auth/callback")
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
