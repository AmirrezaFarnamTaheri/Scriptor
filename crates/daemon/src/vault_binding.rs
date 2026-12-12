use std::sync::{Arc, Mutex};

use scriptor_ipc::{RpcError, RpcMethod, RpcRequest, RpcResponse, RpcResult};

use crate::handler::DaemonState;
use crate::locks::lock_recover;

/// Reject a vault-scoped request whose caller did not name the open vault, or
/// named a different one. With no vault open the handler reports that itself.
fn check_vault_binding(
    state: &Arc<Mutex<DaemonState>>,
    request: &RpcRequest,
) -> Result<(), RpcError> {
    let current = lock_recover(state)
        .session
        .as_ref()
        .map(|session| session.descriptor.id.clone());
    let Some(current) = current else {
        return Ok(());
    };
    match request.expected_vault_id.as_deref() {
        Some(expected) if expected == current => Ok(()),
        Some(_) => Err(RpcError::with_code(
            "rpc.vault_mismatch",
            "the daemon has a different vault open than this client expects; reopen the vault",
            true,
        )),
        None => Err(RpcError::with_code(
            "rpc.vault_required",
            "vault-scoped requests must name the vault they expect (expected_vault_id)",
            true,
        )),
    }
}

pub(crate) fn dispatch_with_binding(
    state: &Arc<Mutex<DaemonState>>,
    request: RpcRequest,
    run: impl FnOnce(RpcRequest) -> RpcResponse,
) -> RpcResponse {
    let dispatch = |request: RpcRequest| {
        if request.method.is_vault_scoped()
            && let Err(error) = check_vault_binding(state, &request)
        {
            return RpcResponse {
                id: request.id,
                result: RpcResult::Error(error),
            };
        }
        run(request)
    };
    let switching = matches!(&request.method, RpcMethod::OpenVault { .. })
        || matches!(&request.method, RpcMethod::Invoke { command, .. } if command == "vault_open");
    if !switching && !request.method.is_vault_scoped() {
        return dispatch(request);
    }

    // Some handlers release the state mutex before preparing a job or taking
    // a queue handle. Keep the vault stable from validation through dispatch.
    // Never wait on this gate while holding the state mutex.
    let gate = lock_recover(state).vault_dispatch.clone();
    let busy = || RpcResponse {
        id: request.id,
        result: RpcResult::Error(RpcError::with_code(
            "rpc.vault_busy",
            "A vault operation is in progress. Retry when it finishes.",
            true,
        )),
    };
    if switching {
        let Ok(_exclusive) = gate.try_write() else {
            return busy();
        };
        dispatch(request)
    } else {
        let Ok(_shared) = gate.try_read() else {
            return busy();
        };
        dispatch(request)
    }
}
