use std::sync::Arc;

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        State,
    },
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::{json, Value};
use tower_http::cors::CorsLayer;

use crate::config::{HTTP_PORT, WS_PORT};
use crate::engine::AccountabilityEngine;

#[derive(Deserialize)]
struct ExtEvent {
    #[serde(default)]
    trigger: Option<String>,
    #[serde(default)]
    detail: String,
}

async fn get_state(State(engine): State<Arc<AccountabilityEngine>>) -> Json<Value> {
    let snap = engine.snapshot();
    Json(json!({
        "ok": true,
        "phase": snap.phase,
        "session_active": snap.session.is_some(),
        "tokens": snap.wallet.tokens,
        "debt_seconds": snap.wallet.debt_seconds,
        "unlock_mode": snap.active_unlock.mode,
        "unlock_ends_at": snap.active_unlock.ends_at,
        "blocked_domains": snap.settings.blocked_domains,
        "block_youtube_shorts": snap.settings.block_youtube_shorts,
        "focus_tube_hide_feed": snap.settings.focus_tube_hide_feed,
        "focus_tube_hide_sidebar": snap.settings.focus_tube_hide_sidebar,
        "pause_media_on_breach": snap.settings.pause_media_on_breach,
    }))
}

async fn post_ext_event(
    State(engine): State<Arc<AccountabilityEngine>>,
    Json(payload): Json<ExtEvent>,
) -> Json<Value> {
    engine.report_extension_event(payload.trigger, payload.detail);
    Json(json!({ "ok": true }))
}

async fn ws_handler(
    ws: WebSocketUpgrade,
    State(engine): State<Arc<AccountabilityEngine>>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, engine))
}

async fn handle_socket(mut socket: WebSocket, engine: Arc<AccountabilityEngine>) {
    loop {
        tokio::select! {
            msg = socket.next() => {
                match msg {
                    Some(Ok(Message::Text(txt))) => {
                        if let Ok(v) = serde_json::from_str::<Value>(&txt) {
                            let trig = v.get("trigger").and_then(|x| x.as_str()).map(String::from);
                            let detail = v.get("detail").and_then(|x| x.as_str()).unwrap_or("").to_string();
                            engine.report_extension_event(trig, detail);
                        }
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => {}
                }
            }
            _ = tokio::time::sleep(std::time::Duration::from_secs(1)) => {
                let snap = engine.snapshot();
                let payload = json!({
                    "type": "state",
                    "state": {
                        "phase": snap.phase,
                        "tokens": snap.wallet.tokens,
                        "debt_seconds": snap.wallet.debt_seconds,
                        "unlock_mode": snap.active_unlock.mode,
                        "unlock_ends_at": snap.active_unlock.ends_at,
                        "blocked_domains": snap.settings.blocked_domains,
                        "block_youtube_shorts": snap.settings.block_youtube_shorts,
                    }
                });
                if socket.send(Message::Text(payload.to_string().into())).await.is_err() {
                    break;
                }
            }
        }
    }
}

pub fn spawn_bridge(engine: Arc<AccountabilityEngine>) {
    // HTTP bridge on 127.0.0.1:8765 for extension REST polling
    let http_engine = engine.clone();
    std::thread::spawn(move || {
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        rt.block_on(async move {
            let app = Router::new()
                .route("/api/state", get(get_state))
                .route("/api/extension/event", post(post_ext_event))
                .layer(CorsLayer::permissive())
                .with_state(http_engine);
            if let Ok(listener) = tokio::net::TcpListener::bind(("127.0.0.1", HTTP_PORT)).await {
                let _ = axum::serve(listener, app).await;
            }
        });
    });

    // WebSocket bridge on 127.0.0.1:8766 for real-time extension sync
    std::thread::spawn(move || {
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        rt.block_on(async move {
            let app = Router::new()
                .route("/", get(ws_handler))
                .with_state(engine);
            if let Ok(listener) = tokio::net::TcpListener::bind(("127.0.0.1", WS_PORT)).await {
                let _ = axum::serve(listener, app).await;
            }
        });
    });
}
