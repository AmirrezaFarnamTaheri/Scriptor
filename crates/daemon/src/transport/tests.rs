use super::*;
use crate::events::EventHub;
use scriptor_ipc::{
    RpcEventPayload, RpcMethod, RpcPayload, RpcRequest, RpcResponse, RpcResult, ServerMessage,
    read_frame_resyncing, write_frame,
};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Duration;
use uuid::Uuid;

static ENDPOINT_LOCK: Mutex<()> = Mutex::new(());

fn test_socket_name() -> (String, Option<tempfile::TempDir>) {
    let unique = Uuid::new_v4().to_string();
    if cfg!(windows) {
        (format!("scriptor-test-{}", unique), None)
    } else {
        let dir = tempfile::tempdir().expect("tempdir");
        let socket = dir
            .path()
            .join(format!("ipc-{unique}.sock"))
            .display()
            .to_string();
        (socket, Some(dir))
    }
}

fn create_listener_with_retry(
    name: &str,
    max_attempts: u32,
) -> interprocess::local_socket::Listener {
    let mut last_err = None;
    for attempt in 0..max_attempts {
        let resolved = resolve_name(name).expect("resolve name");
        match ListenerOptions::new().name(resolved.borrow()).create_sync() {
            Ok(listener) => return listener,
            Err(err) => {
                last_err = Some(err);
                let backoff_ms = 50 * (1u64 << attempt.min(4));
                std::thread::sleep(Duration::from_millis(backoff_ms));
            }
        }
    }
    panic!(
        "failed to bind listener on '{}' after {} attempts: {:?}",
        name, max_attempts, last_err
    );
}

/// Poll `condition` until it holds or `timeout` elapses, returning whether
/// it became true.
///
/// Preferred over a fixed sleep for cross-thread handshakes: a sleep sized
/// for an idle machine silently becomes a race on a loaded CI runner, and
/// the resulting failure surfaces far from its cause.
fn wait_for(timeout: Duration, mut condition: impl FnMut() -> bool) -> bool {
    let deadline = std::time::Instant::now() + timeout;
    while std::time::Instant::now() < deadline {
        if condition() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    condition()
}

struct PipeGuard {
    name: Option<String>,
}

impl PipeGuard {
    fn new(name: &str) -> Self {
        Self {
            name: Some(name.to_string()),
        }
    }

    fn disarm(&mut self) {
        self.name = None;
    }
}

impl Drop for PipeGuard {
    fn drop(&mut self) {
        if let Some(ref name) = self.name
            && !cfg!(windows)
        {
            let _ = std::fs::remove_file(name);
        }
    }
}

fn teardown_rpc_session() {
    crate::client::reset_rpc_session();
}

fn decode_rpc_response_body(body: &[u8]) -> RpcResponse {
    if let Ok(ServerMessage::Response(response)) = postcard::from_bytes::<ServerMessage>(body) {
        return response;
    }
    postcard::from_bytes(body).expect("decode response")
}

fn test_endpoint_nonce() -> String {
    read_endpoint()
        .expect("read test endpoint")
        .nonce
        .expect("test endpoint nonce")
}

fn spawn_test_handler(
    stream: LocalSocketStream,
    state: Arc<Mutex<DaemonState>>,
    event_hub: Arc<EventHub>,
) -> std::thread::JoinHandle<()> {
    let expected_nonce = test_endpoint_nonce();
    std::thread::spawn(move || {
        let _ = handle_connection(stream, &state, &event_hub, &expected_nonce);
    })
}

fn endpoint_lock() -> std::sync::MutexGuard<'static, ()> {
    ENDPOINT_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn rpc_call_with_retry(request: RpcRequest, retries: u32) -> Result<RpcResponse, IpcError> {
    let mut last_err = None;
    for attempt in 0..=retries {
        if attempt > 0 {
            teardown_rpc_session();
            std::thread::sleep(Duration::from_millis(100));
        }
        match rpc_call(request.clone()) {
            Ok(response) => return Ok(response),
            Err(error) => last_err = Some(error),
        }
    }
    Err(last_err.unwrap())
}

fn accept_and_handle_n(
    listener: &interprocess::local_socket::Listener,
    state: &Arc<Mutex<DaemonState>>,
    event_hub: &Arc<EventHub>,
    count: usize,
) {
    let expected_nonce = test_endpoint_nonce();
    let mut handled = 0usize;
    while handled < count {
        let stream = listener.accept().expect("accept");
        match handle_connection(stream, state, event_hub, &expected_nonce) {
            Ok(()) => handled += 1,
            Err(_) => continue,
        }
    }
}

/// Bind a fresh client to the vault the test daemon already holds, the way real
/// clients do by opening it before any vault-scoped call.
fn bind_client_to_vault(client: &crate::client::DaemonRpcClient, vault_path: &str) {
    let response = client
        .call(RpcRequest::new(
            9_000,
            RpcMethod::OpenVault {
                path: vault_path.to_string(),
            },
        ))
        .expect("bind client to vault");
    assert!(
        matches!(
            response.result,
            RpcResult::Ok(RpcPayload::VaultOpened { .. })
        ),
        "bind failed: {response:?}"
    );
}

#[test]
fn endpoint_roundtrip() {
    let _guard = endpoint_lock();
    teardown_rpc_session();
    let socket = default_socket_name().expect("socket");
    write_endpoint(&socket).expect("write");
    let endpoint = read_endpoint().expect("read");
    assert_eq!(endpoint.socket_name, socket);
    let _ = remove_endpoint_file();
}

#[test]
fn read_endpoint_rejects_missing_hmac() {
    let _guard = endpoint_lock();
    let path = endpoint_file_path().expect("endpoint path");
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let json = serde_json::json!({ "socket_name": "some-socket", "pid": 1234 }).to_string();
    std::fs::write(&path, json).expect("write endpoint");
    let result = read_endpoint();
    assert!(
        result.is_err(),
        "endpoint without nonce/hmac must be rejected"
    );
    let _ = remove_endpoint_file();
}

#[test]
fn read_endpoint_rejects_tampered_hmac() {
    let _guard = endpoint_lock();
    let socket = default_socket_name().expect("socket");
    write_endpoint(&socket).expect("write");
    let path = endpoint_file_path().expect("endpoint path");
    let raw = std::fs::read_to_string(&path).expect("read endpoint file");
    let mut endpoint: DaemonEndpoint = serde_json::from_str(&raw).expect("parse endpoint");
    endpoint.socket_name = format!("{}-tampered", endpoint.socket_name);
    std::fs::write(&path, serde_json::to_string(&endpoint).expect("serialize")).expect("rewrite");
    let result = read_endpoint();
    assert!(
        result.is_err(),
        "tampered endpoint must fail HMAC verification"
    );
    let _ = remove_endpoint_file();
}

#[test]
fn connection_slot_decrements_on_panic() {
    let counter = Arc::new(AtomicUsize::new(0));
    counter.fetch_add(1, Ordering::SeqCst);
    let slot = ConnectionSlot {
        counter: Arc::clone(&counter),
    };
    let handle = std::thread::spawn(move || {
        let _slot = slot;
        panic!("simulated handler panic");
    });
    assert!(handle.join().is_err());
    assert_eq!(
        counter.load(Ordering::SeqCst),
        0,
        "slot must be released on panic"
    );
}

#[test]
fn rpc_roundtrip_over_socket() {
    let _guard = endpoint_lock();
    teardown_rpc_session();
    let (socket, _socket_dir) = test_socket_name();
    let mut pipe_guard = PipeGuard::new(&socket);
    write_endpoint(&socket).expect("write endpoint");

    let socket_for_server = socket.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let server = std::thread::spawn(move || {
        let listener = create_listener_with_retry(&socket_for_server, 10);
        ready_tx.send(()).expect("send ready");
        let state = Arc::new(Mutex::new(DaemonState::default()));
        let event_hub = EventHub::new();
        accept_and_handle_n(&listener, &state, &event_hub, 1);
    });

    ready_rx
        .recv_timeout(Duration::from_secs(5))
        .expect("listener ready");
    let response = rpc_call_with_retry(RpcRequest::new(1, RpcMethod::Ping), 5).expect("rpc");
    assert!(matches!(response.result, RpcResult::Ok(_)));
    teardown_rpc_session();
    server.join().expect("server thread");
    pipe_guard.disarm();
}

/// A panic inside a request handler poisons the shared daemon state mutex.
/// The daemon must keep answering RPCs afterwards instead of panicking on
/// every subsequent lock acquisition.
#[test]
fn serves_requests_after_state_lock_is_poisoned() {
    let _guard = endpoint_lock();
    teardown_rpc_session();
    let (socket, _socket_dir) = test_socket_name();
    let mut pipe_guard = PipeGuard::new(&socket);
    write_endpoint(&socket).expect("write endpoint");

    let state = Arc::new(Mutex::new(DaemonState::default()));
    let poisoner = Arc::clone(&state);
    let panicked = std::thread::spawn(move || {
        let _held = lock_recover(&poisoner);
        panic!("simulated handler panic while holding daemon state");
    });
    assert!(
        panicked.join().is_err(),
        "helper thread should have panicked"
    );
    assert!(
        state.lock().is_err(),
        "the daemon state mutex should now be poisoned"
    );

    let state_for_server = Arc::clone(&state);
    let socket_for_server = socket.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let server = std::thread::spawn(move || {
        let listener = create_listener_with_retry(&socket_for_server, 10);
        ready_tx.send(()).expect("send ready");
        let event_hub = EventHub::new();
        accept_and_handle_n(&listener, &state_for_server, &event_hub, 1);
    });

    ready_rx
        .recv_timeout(Duration::from_secs(5))
        .expect("listener ready");
    let response = rpc_call_with_retry(RpcRequest::new(1, RpcMethod::Ping), 5)
        .expect("daemon must still answer RPCs after poisoning");
    assert!(matches!(
        response.result,
        RpcResult::Ok(RpcPayload::Pong { .. })
    ));
    teardown_rpc_session();
    server.join().expect("server thread");
    pipe_guard.disarm();
}

#[test]
fn rpc_session_multiplexes_on_single_connection() {
    let _guard = endpoint_lock();
    teardown_rpc_session();
    let (socket, _socket_dir) = test_socket_name();
    let mut pipe_guard = PipeGuard::new(&socket);
    write_endpoint(&socket).expect("write endpoint");

    let socket_for_server = socket.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let server = std::thread::spawn(move || {
        let listener = create_listener_with_retry(&socket_for_server, 10);
        ready_tx.send(()).expect("send ready");
        let state = Arc::new(Mutex::new(DaemonState::default()));
        let event_hub = EventHub::new();
        accept_and_handle_n(&listener, &state, &event_hub, 1);
    });

    ready_rx
        .recv_timeout(Duration::from_secs(5))
        .expect("listener ready");
    let client = crate::client::DaemonRpcClient::new();
    for id in 1..=20 {
        let response = client
            .call(RpcRequest::new(id, RpcMethod::Ping))
            .expect("rpc");
        assert!(matches!(response.result, RpcResult::Ok(_)));
        std::thread::sleep(Duration::from_millis(18));
    }
    client.reset();
    server.join().expect("server thread");
    pipe_guard.disarm();
}

/// A daemon that never emits the awaited id must not park the calling
/// thread forever: the frame budget turns it into a descriptive error.
#[test]
fn rpc_call_bails_out_on_flood_of_unmatched_responses() {
    let _guard = endpoint_lock();
    teardown_rpc_session();
    let (socket, _socket_dir) = test_socket_name();
    let mut pipe_guard = PipeGuard::new(&socket);
    write_endpoint(&socket).expect("write endpoint");

    let socket_for_server = socket.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let (done_tx, done_rx) = std::sync::mpsc::channel::<()>();
    let server = std::thread::spawn(move || {
        let listener = create_listener_with_retry(&socket_for_server, 10);
        ready_tx.send(()).expect("send ready");
        let mut stream = listener.accept().expect("accept");
        read_frame_resyncing(&mut stream).expect("read request");
        for offset in 0..1024u64 {
            let response = RpcResponse {
                id: 10_000 + offset,
                result: RpcResult::Ok(RpcPayload::Unit),
            };
            if write_frame(&mut stream, &ServerMessage::Response(response)).is_err() {
                break;
            }
        }
        // Keep the connection open so the client cannot mistake this for a
        // disconnect and silently retry.
        let _ = done_rx.recv_timeout(Duration::from_secs(30));
    });

    ready_rx
        .recv_timeout(Duration::from_secs(5))
        .expect("listener ready");
    let client = crate::client::DaemonRpcClient::new();
    let error = client
        .call(RpcRequest::new(7, RpcMethod::Ping))
        .expect_err("mismatched ids must not hang the caller");
    assert!(
        error
            .to_string()
            .contains("without a response matching request 7"),
        "unexpected error: {error}"
    );
    client.reset();
    let _ = done_tx.send(());
    server.join().expect("server thread");
    pipe_guard.disarm();
}

/// A failed first connection used to latch `event_listener_started` forever,
/// so events were never delivered again for the lifetime of the process.
#[test]
fn event_listener_recovers_after_failed_connection() {
    let _guard = endpoint_lock();
    teardown_rpc_session();
    let _ = remove_endpoint_file();

    let client = crate::client::DaemonRpcClient::new();
    client.register_event_handler(|_| {});
    assert!(
        !client.has_event_listener(),
        "no listener may be claimed when the daemon is unreachable"
    );

    let dir = tempfile::tempdir().expect("tempdir");
    std::fs::create_dir_all(dir.path().join(".scriptor")).expect("scriptor dir");
    std::fs::write(dir.path().join("alpha.md"), "# Alpha\n").expect("write");
    let config_json = r#"{"daily_note":{"directory":"notes","filename_format":"{iso}","title_format":"{iso}","template_path":null}}"#;
    std::fs::write(dir.path().join(".scriptor/config.json"), config_json).expect("write config");
    let vault_path = dir.path().display().to_string();
    #[allow(unused_variables)]
    let client_vault_path = vault_path.clone();

    let (socket, _socket_dir) = test_socket_name();
    let mut pipe_guard = PipeGuard::new(&socket);
    write_endpoint(&socket).expect("write endpoint");

    let socket_for_server = socket.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let (handle_tx, handle_rx) = std::sync::mpsc::channel();
    let (eh_tx, eh_rx) = std::sync::mpsc::channel();
    let server = std::thread::spawn(move || {
        let listener = create_listener_with_retry(&socket_for_server, 10);
        let state = Arc::new(Mutex::new(DaemonState::default()));
        let event_hub = EventHub::new();
        {
            let mut daemon = lock_recover(&state);
            daemon.handle(RpcRequest::new(
                0,
                RpcMethod::OpenVault { path: vault_path },
            ));
            daemon.wait_index_rebuild();
        }
        eh_tx.send(Arc::clone(&event_hub)).expect("send event hub");
        ready_tx.send(()).expect("send ready");
        for _ in 0..2 {
            let stream = listener.accept().expect("accept");
            let handle = spawn_test_handler(stream, Arc::clone(&state), Arc::clone(&event_hub));
            handle_tx.send(handle).expect("send handle");
        }
    });

    ready_rx
        .recv_timeout(Duration::from_secs(10))
        .expect("listener ready");
    let event_hub_ref = eh_rx
        .recv_timeout(Duration::from_secs(5))
        .expect("recv event hub");

    // Second registration on the same client must be able to start a
    // listener now that the daemon is reachable.
    let (event_tx, event_rx) = std::sync::mpsc::channel();
    client.register_event_handler(move |event| {
        if let RpcEventPayload::ConfigReloaded { json, generation } = event.payload {
            let _ = event_tx.send((json, generation));
        }
    });
    assert!(
        client.has_event_listener(),
        "listener must start once the daemon is reachable again"
    );

    // `has_event_listener` only reports that the listener thread was
    // spawned; it may not have completed its SubscribeEvents handshake
    // yet. Broadcasts reach registered subscribers only, so firing the
    // reload before then loses the event and the receive below times out.
    // Wait on the hub's own view rather than guessing with a sleep — a
    // fixed delay here is what made this test flake under CPU load.
    let subscribed = wait_for(Duration::from_secs(10), || {
        event_hub_ref.subscriber_count() > 0
    });
    assert!(
        subscribed,
        "event listener should register with the hub before the broadcast"
    );

    let reloader = crate::client::DaemonRpcClient::new();
    bind_client_to_vault(&reloader, &client_vault_path);
    reloader
        .call(RpcRequest::new(51, RpcMethod::ReloadConfig))
        .expect("reload rpc");

    let (json, generation) = event_rx
        .recv_timeout(Duration::from_secs(5))
        .expect("recovered listener should receive the broadcast event");
    assert!(json.contains("notes"));
    assert_eq!(generation, 1);

    client.reset();
    reloader.reset();
    event_hub_ref.close();
    teardown_rpc_session();
    server.join().expect("server thread");
    for _ in 0..2 {
        let handle = handle_rx
            .recv_timeout(Duration::from_secs(5))
            .expect("recv handle");
        handle.join().expect("handler thread");
    }
    pipe_guard.disarm();
}

#[test]
fn accepts_parallel_ping_connections() {
    let _guard = endpoint_lock();
    teardown_rpc_session();
    let (socket, _socket_dir) = test_socket_name();
    let mut pipe_guard = PipeGuard::new(&socket);
    write_endpoint(&socket).expect("write endpoint");

    let socket_for_server = socket.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let (handle_tx, handle_rx) = std::sync::mpsc::channel();
    let (stop_tx, stop_rx) = std::sync::mpsc::channel::<()>();
    let server = std::thread::spawn(move || {
        let listener = create_listener_with_retry(&socket_for_server, 10);
        let state = Arc::new(Mutex::new(DaemonState::default()));
        let event_hub = EventHub::new();
        ready_tx.send(()).expect("send ready");
        // The client may reconnect once after a transient I/O failure. Do not
        // drop the listener merely because two connections were accepted:
        // both *responses* must settle before this test stops its server.
        loop {
            let stream = match listener.accept() {
                Ok(s) => s,
                Err(_) => continue,
            };
            if stop_rx.try_recv().is_ok() {
                break;
            }
            let handle = spawn_test_handler(stream, Arc::clone(&state), Arc::clone(&event_hub));
            handle_tx.send(handle).expect("send handle");
        }
    });

    ready_rx
        .recv_timeout(Duration::from_secs(5))
        .expect("listener ready");
    let first = std::thread::spawn(|| {
        let client = crate::client::DaemonRpcClient::new();
        let mut last_err = None;
        for attempt in 0..5 {
            if attempt > 0 {
                std::thread::sleep(Duration::from_millis(50));
            }
            match client
                .call_with_timeout(RpcRequest::new(20, RpcMethod::Ping), Duration::from_secs(5))
            {
                Ok(res) => return Ok(res),
                Err(e) => last_err = Some(e),
            }
        }
        Err(last_err.unwrap())
    });
    let second = std::thread::spawn(|| {
        let client = crate::client::DaemonRpcClient::new();
        let mut last_err = None;
        for attempt in 0..5 {
            if attempt > 0 {
                std::thread::sleep(Duration::from_millis(50));
            }
            match client
                .call_with_timeout(RpcRequest::new(21, RpcMethod::Ping), Duration::from_secs(5))
            {
                Ok(res) => return Ok(res),
                Err(e) => last_err = Some(e),
            }
        }
        Err(last_err.unwrap())
    });
    let first_result = first.join().expect("first client thread");
    let second_result = second.join().expect("second client thread");

    // Close the listener after both client attempts have settled, even when
    // a client failed. A synthetic connection only wakes the accept loop; it
    // is never counted as a successful Ping response.
    stop_tx.send(()).expect("signal listener shutdown");
    let wake_name = resolve_name(&socket).expect("resolve wake socket");
    let wake = LocalSocketStream::connect(wake_name.borrow()).expect("wake listener");
    drop(wake);
    server.join().expect("server thread");
    for handle in handle_rx {
        handle.join().expect("handler thread");
    }
    pipe_guard.disarm();

    assert!(matches!(
        first_result.expect("first rpc").result,
        RpcResult::Ok(_)
    ));
    assert!(matches!(
        second_result.expect("second rpc").result,
        RpcResult::Ok(_)
    ));
}

#[test]
fn rate_limit_rejects_sustained_burst_on_single_connection() {
    let _guard = endpoint_lock();
    teardown_rpc_session();
    let (socket, _socket_dir) = test_socket_name();
    let mut pipe_guard = PipeGuard::new(&socket);
    write_endpoint(&socket).expect("write endpoint");

    let socket_for_server = socket.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let server = std::thread::spawn(move || {
        let listener = create_listener_with_retry(&socket_for_server, 10);
        ready_tx.send(()).expect("send ready");
        let state = Arc::new(Mutex::new(DaemonState::default()));
        let event_hub = EventHub::new();
        accept_and_handle_n(&listener, &state, &event_hub, 1);
    });

    ready_rx
        .recv_timeout(Duration::from_secs(5))
        .expect("listener ready");
    let name = resolve_name(&socket).expect("name");
    let mut stream = LocalSocketStream::connect(name.borrow()).expect("connect");

    let expected_nonce = test_endpoint_nonce();
    let mut limited = 0u32;
    for id in 0..65 {
        write_frame(
            &mut stream,
            &RpcRequest::with_nonce(id, RpcMethod::Ping, expected_nonce.clone()),
        )
        .expect("write");
        let body = read_frame_resyncing(&mut stream).expect("read");
        let response = decode_rpc_response_body(&body);
        if matches!(response.result, RpcResult::Error(ref error) if error.to_string().contains("rate limit"))
        {
            limited += 1;
        }
    }

    assert!(
        limited >= 5,
        "expected sustained burst to hit per-connection rate limit, got {limited} rejections"
    );
    drop(stream);
    server.join().expect("server thread");
    pipe_guard.disarm();
}

#[test]
fn ping_succeeds_during_background_export() {
    let _guard = endpoint_lock();
    teardown_rpc_session();
    let dir = tempfile::tempdir().expect("tempdir");
    std::fs::write(dir.path().join("alpha.md"), "# Alpha\n\nBody\n").expect("write");
    let vault_path = dir.path().display().to_string();
    #[allow(unused_variables)]
    let client_vault_path = vault_path.clone();

    let (socket, _socket_dir) = test_socket_name();
    let mut pipe_guard = PipeGuard::new(&socket);
    write_endpoint(&socket).expect("write endpoint");

    let socket_for_server = socket.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let server = std::thread::spawn(move || {
        let listener = create_listener_with_retry(&socket_for_server, 10);
        let state = Arc::new(Mutex::new(DaemonState::default()));
        {
            let mut daemon = lock_recover(&state);
            daemon.handle(RpcRequest::new(
                0,
                RpcMethod::OpenVault { path: vault_path },
            ));
            daemon.wait_index_rebuild();
        }
        let event_hub = EventHub::new();
        ready_tx.send(()).expect("send ready");
        accept_and_handle_n(&listener, &state, &event_hub, 1);
    });

    ready_rx
        .recv_timeout(Duration::from_secs(10))
        .expect("listener ready");

    // Use an isolated persistent client for this test. The previous version
    // ran two retry helpers against the process-wide shared client; a retry in
    // either thread reset the same socket while the other request was in
    // flight, and the one-connection test server then exited before later
    // retry attempts could reconnect. That made a transient scheduling delay
    // turn into six 120-second timeouts on loaded CI runners.
    //
    // ExportStartNote is intentionally asynchronous: once it returns, the
    // export job is running in the background while the same authenticated
    // session remains available for a Ping.
    let client = crate::client::DaemonRpcClient::new();
    bind_client_to_vault(&client, &client_vault_path);
    let export_resp = client
        .call(RpcRequest::new(
            32,
            RpcMethod::ExportStartNote {
                note_path: "alpha.md".into(),
                format: "html".into(),
                dry_run: true,
                extra_pandoc_args: vec![],
                output_subdirectory: None,
            },
        ))
        .expect("export rpc");
    let ping_resp = client
        .call(RpcRequest::new(33, RpcMethod::Ping))
        .expect("ping rpc");

    let export_ok = matches!(
        export_resp.result,
        RpcResult::Ok(RpcPayload::ExportStarted { .. })
    ) || matches!(&export_resp.result, RpcResult::Error(error) if error.to_string().contains("pandoc"));
    assert!(
        export_ok,
        "unexpected export response: {:?}",
        export_resp.result
    );
    assert!(matches!(
        ping_resp.result,
        RpcResult::Ok(RpcPayload::Pong { .. })
    ));
    client.reset();
    server.join().expect("server thread");
    pipe_guard.disarm();
}

#[test]
fn reload_config_broadcasts_config_json_to_connected_clients() {
    let _guard = endpoint_lock();
    teardown_rpc_session();
    let dir = tempfile::tempdir().expect("tempdir");
    std::fs::create_dir_all(dir.path().join(".scriptor")).expect("scriptor dir");
    std::fs::write(dir.path().join("alpha.md"), "# Alpha\n\nBody\n").expect("write");
    let config_json = r#"{"daily_note":{"directory":"notes","filename_format":"{iso}","title_format":"{iso}","template_path":null}}"#;
    std::fs::write(dir.path().join(".scriptor/config.json"), config_json).expect("write config");
    let vault_path = dir.path().display().to_string();
    #[allow(unused_variables)]
    let client_vault_path = vault_path.clone();

    let (socket, _socket_dir) = test_socket_name();
    let mut pipe_guard = PipeGuard::new(&socket);
    write_endpoint(&socket).expect("write endpoint");

    let socket_for_server = socket.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let (handle_tx, handle_rx) = std::sync::mpsc::channel();
    let (eh_tx, eh_rx) = std::sync::mpsc::channel();
    let server = std::thread::spawn(move || {
        let listener = create_listener_with_retry(&socket_for_server, 10);
        let state = Arc::new(Mutex::new(DaemonState::default()));
        let event_hub = EventHub::new();
        {
            let mut daemon = lock_recover(&state);
            daemon.handle(RpcRequest::new(
                0,
                RpcMethod::OpenVault { path: vault_path },
            ));
            daemon.wait_index_rebuild();
        }
        eh_tx.send(Arc::clone(&event_hub)).expect("send event hub");
        ready_tx.send(()).expect("send ready");
        for _ in 0..2 {
            let stream = listener.accept().expect("accept");
            let handle = spawn_test_handler(stream, Arc::clone(&state), Arc::clone(&event_hub));
            handle_tx.send(handle).expect("send handle");
        }
    });

    ready_rx
        .recv_timeout(Duration::from_secs(10))
        .expect("listener ready");
    let event_hub_ref = eh_rx
        .recv_timeout(Duration::from_secs(5))
        .expect("recv event hub");

    let (event_tx, event_rx) = std::sync::mpsc::channel();
    let observer = crate::client::DaemonRpcClient::new();
    observer.register_event_handler(move |event| {
        if let RpcEventPayload::ConfigReloaded { json, generation } = event.payload {
            let _ = event_tx.send((json, generation));
        }
    });
    std::thread::sleep(Duration::from_millis(100));

    let reloader = crate::client::DaemonRpcClient::new();
    bind_client_to_vault(&reloader, &client_vault_path);
    let response = reloader
        .call(RpcRequest::new(41, RpcMethod::ReloadConfig))
        .expect("reload rpc");
    match response.result {
        RpcResult::Ok(RpcPayload::ConfigReloaded { json, generation }) => {
            assert!(
                json.contains("notes"),
                "response should include reloaded config"
            );
            assert_eq!(generation, 1);
        }
        other => panic!("unexpected reload response: {other:?}"),
    }

    let (broadcast_json, broadcast_generation) = event_rx
        .recv_timeout(Duration::from_secs(2))
        .expect("observer should receive config reload event");
    assert!(broadcast_json.contains("notes"));
    assert_eq!(broadcast_generation, 1);

    observer.reset();
    reloader.reset();
    event_hub_ref.close();
    teardown_rpc_session();
    server.join().expect("server thread");
    for _ in 0..2 {
        let handle = handle_rx
            .recv_timeout(Duration::from_secs(5))
            .expect("recv handle");
        handle.join().expect("handler thread");
    }
    pipe_guard.disarm();
}

#[test]
fn outside_lock_git_commit_rejects_stale_and_missing_vault_before_queueing() {
    let vault = tempfile::tempdir().expect("temporary vault");
    let session = scriptor_vault::open_vault(vault.path()).expect("open vault");
    let state = Arc::new(Mutex::new(DaemonState::default()));
    lock_recover(&state).session = Some(session);
    let event_hub = EventHub::new();

    for payload in [
        serde_json::json!({
            "files": ["sample.md"],
            "message": "Wrong target",
            "expected_vault_id": "former-vault",
        }),
        serde_json::json!({
            "files": ["sample.md"],
            "message": "Unknown target",
        }),
    ] {
        let response = dispatch_invoke_outside_lock(
            &state,
            42,
            "git_commit_cmd",
            &payload.to_string(),
            &event_hub,
        );
        let observed = format!("{:?}", response.result);
        assert!(
            observed.contains("Git commit vault identity"),
            "wrong or missing vault must fail at identity check, not GitQueue: {observed}"
        );
    }
}

#[test]
fn unscoped_git_status_is_rejected_before_native_read_on_both_daemon_routes() {
    let vault = tempfile::tempdir().expect("temporary vault");
    let session = scriptor_vault::open_vault(vault.path()).expect("open vault");
    let state = Arc::new(Mutex::new(DaemonState {
        session: Some(session),
        ..DaemonState::default()
    }));

    let outside_lock = dispatch_git_status_sync(&state, 901, "");
    let result = format!("{:?}", outside_lock.result);
    assert!(
        result.contains("Git status vault identity"),
        "an unbound RPC must not read the daemon's currently active vault: {result}"
    );

    let through_handler = lock_recover(&state).handle(RpcRequest::new(
        902,
        RpcMethod::GitStatus {
            expected_vault_id: String::new(),
        },
    ));
    let result = format!("{:?}", through_handler.result);
    assert!(
        result.contains("Git status vault identity"),
        "the direct daemon handler must reject an unbound Git status request: {result}"
    );
}

#[test]
fn daemon_git_status_rejects_stale_identity_but_accepts_originating_vault() {
    let vault = tempfile::tempdir().expect("temporary vault");
    let session = scriptor_vault::open_vault(vault.path()).expect("open vault");
    let expected_vault_id = session.descriptor.id.clone();
    let state = Arc::new(Mutex::new(DaemonState {
        session: Some(session),
        ..DaemonState::default()
    }));

    let stale = dispatch_git_status_sync(&state, 903, "another-vault");
    assert!(
        {
            let rendered = format!("{:?}", stale.result);
            rendered.contains("Git status vault identity mismatch")
                || rendered.contains("rpc.vault_mismatch")
        },
        "a stale RPC must not read the active vault"
    );

    let correct = dispatch_git_status_sync(&state, 904, &expected_vault_id);
    assert!(
        matches!(correct.result, RpcResult::Ok(RpcPayload::GitStatus { .. })),
        "the originating vault should reach Git status: {:?}",
        correct.result
    );
}

#[test]
fn authenticated_clients_keep_git_status_bound_after_another_client_switches_vault() {
    let _guard = endpoint_lock();
    teardown_rpc_session();
    let vault_a = tempfile::tempdir().expect("first temporary vault");
    let vault_b = tempfile::tempdir().expect("second temporary vault");
    let (socket, _socket_dir) = test_socket_name();
    let mut pipe_guard = PipeGuard::new(&socket);
    write_endpoint(&socket).expect("write authenticated endpoint");

    let socket_for_server = socket.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let (handle_tx, handle_rx) = std::sync::mpsc::channel();
    let stop_accepts = Arc::new(AtomicBool::new(false));
    let stop_for_server = Arc::clone(&stop_accepts);
    let server = std::thread::spawn(move || {
        let listener = create_listener_with_retry(&socket_for_server, 10);
        let state = Arc::new(Mutex::new(DaemonState::default()));
        let event_hub = EventHub::new();
        ready_tx.send(()).expect("listener ready");
        // Keep the listener alive throughout both clients' RPC sequences.
        // A client may reconnect after a transient transport error; limiting
        // accept() to two sockets used to close the socket name early and turn
        // the test into Io(NotFound) before the security assertion ran.
        loop {
            let stream = listener.accept().expect("accept authenticated client");
            if stop_for_server.load(Ordering::Acquire) {
                break;
            }
            handle_tx
                .send(spawn_test_handler(
                    stream,
                    Arc::clone(&state),
                    Arc::clone(&event_hub),
                ))
                .expect("send connection handler");
        }
    });

    ready_rx
        .recv_timeout(Duration::from_secs(10))
        .expect("daemon listener started");

    let client_a = crate::client::DaemonRpcClient::new();
    let client_b = crate::client::DaemonRpcClient::new();
    let timeout = Duration::from_secs(10);

    // Establish both independently authenticated request clients before
    // the vault switch; the listener stays available for legitimate retries.
    let connected_b = client_b
        .call_with_timeout(RpcRequest::new(904, RpcMethod::Ping), timeout)
        .expect("client B establishes its authenticated connection");
    assert!(
        matches!(connected_b.result, RpcResult::Ok(RpcPayload::Pong { .. })),
        "client B must authenticate before vault changes: {:?}",
        connected_b.result
    );

    let opened_a = client_a
        .call_with_timeout(
            RpcRequest::new(
                905,
                RpcMethod::OpenVault {
                    path: vault_a.path().display().to_string(),
                },
            ),
            timeout,
        )
        .expect("client A opens its vault");
    let id_a = match opened_a.result {
        RpcResult::Ok(RpcPayload::VaultOpened { vault_id, .. }) => vault_id,
        other => panic!("client A could not open vault: {other:?}"),
    };

    let initial = client_a
        .call_with_timeout(
            RpcRequest::new(
                906,
                RpcMethod::GitStatus {
                    expected_vault_id: id_a.clone(),
                },
            ),
            timeout,
        )
        .expect("client A reads its originating vault");
    assert!(
        matches!(initial.result, RpcResult::Ok(RpcPayload::GitStatus { .. })),
        "client A must read its vault before another client switches: {:?}",
        initial.result
    );

    let opened_b = client_b
        .call_with_timeout(
            RpcRequest::new(
                907,
                RpcMethod::OpenVault {
                    path: vault_b.path().display().to_string(),
                },
            ),
            timeout,
        )
        .expect("client B switches daemon vault");
    let id_b = match opened_b.result {
        RpcResult::Ok(RpcPayload::VaultOpened { vault_id, .. }) => vault_id,
        other => panic!("client B could not switch vault: {other:?}"),
    };
    assert_ne!(id_a, id_b, "the two clients must use distinct vault IDs");

    let stale = client_a
        .call_with_timeout(
            RpcRequest::new(
                908,
                RpcMethod::GitStatus {
                    expected_vault_id: id_a,
                },
            ),
            timeout,
        )
        .expect("client A receives an explicit denial, not a transport error");
    assert!(
        {
            let rendered = format!("{:?}", stale.result);
            rendered.contains("Git status vault identity mismatch")
                || rendered.contains("rpc.vault_mismatch")
        },
        "client A must never receive vault B's status after the switch: {:?}",
        stale.result
    );

    // Writes from the stale client are rejected too, not redirected to vault B.
    let stale_save = client_a
        .call_with_timeout(
            RpcRequest::new(
                910,
                RpcMethod::SaveNote {
                    path: "redirected.md".into(),
                    markdown: "# must not land in vault B\n".into(),
                    expected_content_hash: None,
                    dry_run: false,
                },
            ),
            timeout,
        )
        .expect("stale save receives an explicit denial");
    assert!(
        format!("{:?}", stale_save.result).contains("rpc.vault_mismatch"),
        "stale SaveNote must be rejected: {:?}",
        stale_save.result
    );

    let current = client_b
        .call_with_timeout(
            RpcRequest::new(
                909,
                RpcMethod::GitStatus {
                    expected_vault_id: id_b,
                },
            ),
            timeout,
        )
        .expect("client B reads its newly active vault");
    assert!(
        matches!(current.result, RpcResult::Ok(RpcPayload::GitStatus { .. })),
        "current vault identity must remain usable: {:?}",
        current.result
    );

    client_a.reset();
    client_b.reset();
    teardown_rpc_session();
    // Unblock accept() with a final local connection, then join every handler
    // (including any legitimate reconnects) instead of assuming exactly two.
    stop_accepts.store(true, Ordering::Release);
    let wake = connect_client().expect("wake authenticated test listener for shutdown");
    drop(wake);
    server.join().expect("daemon listener joins");
    for handle in handle_rx {
        handle.join().expect("authenticated handler exits");
    }
    pipe_guard.disarm();
}

#[test]
fn outside_lock_git_preview_reads_reject_stale_and_missing_vault_identity() {
    let vault = tempfile::tempdir().expect("temporary vault");
    std::fs::write(vault.path().join("private.md"), "# Private\n")
        .expect("create a note that must not be read for another vault");
    let session = scriptor_vault::open_vault(vault.path()).expect("open vault");
    let current_id = session.descriptor.id.clone();
    let state = Arc::new(Mutex::new(DaemonState {
        session: Some(session),
        ..DaemonState::default()
    }));
    let event_hub = EventHub::new();

    for command in ["git_read_conflict_markers_cmd", "git_show_head_file_cmd"] {
        for payload in [
            serde_json::json!({"path":"private.md"}),
            serde_json::json!({"path":"private.md", "expected_vault_id": ""}),
            serde_json::json!({"path":"private.md", "expected_vault_id": "stale-vault"}),
            serde_json::json!({"path":"private.md", "expectedVaultId": "stale-vault"}),
        ] {
            let response = dispatch_invoke_outside_lock(
                &state,
                1813,
                command,
                &payload.to_string(),
                &event_hub,
            );
            let observed = format!("{:?}", response.result);
            assert!(
                observed.contains("Git status vault identity"),
                "{command} must deny a missing/stale initiating vault before any native read: {observed}"
            );
        }
    }

    let allowed = dispatch_invoke_outside_lock(
        &state,
        1814,
        "git_read_conflict_markers_cmd",
        &serde_json::json!({
            "path": "private.md",
            "expected_vault_id": current_id,
        })
        .to_string(),
        &event_hub,
    );
    assert!(
        matches!(allowed.result, RpcResult::Ok(RpcPayload::Json { .. })),
        "matching vault identity must still permit a read-only preview: {:?}",
        allowed.result
    );
}

#[cfg(unix)]
#[test]
fn socket_directory_is_created_owner_only() {
    use std::os::unix::fs::PermissionsExt;
    let root = tempfile::tempdir().expect("tempdir");
    let nested = root.path().join("a").join("b");
    create_private_dir(&nested).expect("create private dir");
    for dir in [root.path().join("a"), nested] {
        let mode = fs::metadata(&dir).expect("metadata").permissions().mode() & 0o777;
        assert_eq!(
            mode & 0o077,
            0,
            "{} must not grant group/other access",
            dir.display()
        );
    }
}

#[test]
fn vault_switch_excludes_scoped_dispatch_but_not_ping() {
    let state = Arc::new(Mutex::new(DaemonState::default()));
    let hub = EventHub::new();
    let gate = lock_recover(&state).vault_dispatch.clone();
    let invoke = |method| dispatch_request(&state, RpcRequest::new(1, method), &hub).result;
    let busy = |result| {
        assert!(
            matches!(result, RpcResult::Error(RpcError::CommandFailed { code, recoverable: true, .. }) if code == "rpc.vault_busy")
        );
    };
    {
        let _switch = gate.write().unwrap();
        busy(invoke(RpcMethod::RebuildIndex));
        assert!(matches!(
            invoke(RpcMethod::Ping),
            RpcResult::Ok(RpcPayload::Pong { .. })
        ));
    }
    let _active = gate.read().unwrap();
    busy(invoke(RpcMethod::OpenVault {
        path: String::new(),
    }));
    busy(invoke(RpcMethod::Invoke {
        command: "vault_open".into(),
        payload_json: "{}".into(),
    }));
}
