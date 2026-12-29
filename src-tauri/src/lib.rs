mod bridge;
mod config;
mod db;
mod engine;
mod models;
mod win_tracker;

use std::sync::Arc;
use std::time::Duration;

use tauri::{Emitter, Manager, State};

use crate::config::db_path;
use crate::db::FocusDB;
use crate::engine::AccountabilityEngine;
use crate::models::{ActionResult, AppSnapshot, Settings, VisionTelemetry};

struct AppState {
    engine: Arc<AccountabilityEngine>,
}

#[tauri::command]
fn get_snapshot(state: State<'_, AppState>) -> AppSnapshot {
    state.engine.snapshot()
}

#[tauri::command]
fn start_session(subject: String, goal_minutes: u32, state: State<'_, AppState>) -> ActionResult {
    state.engine.start_session(subject, goal_minutes)
}

#[tauri::command]
fn end_session(confirm_phrase: String, reason: String, state: State<'_, AppState>) -> ActionResult {
    state.engine.end_session(confirm_phrase, reason)
}

#[tauri::command]
fn update_vision(telemetry: VisionTelemetry, state: State<'_, AppState>) {
    state.engine.update_vision(telemetry);
}

#[tauri::command]
fn resolve_breach(reason: String, pledge: String, state: State<'_, AppState>) -> ActionResult {
    state.engine.resolve_breach(reason, pledge)
}

#[tauri::command]
fn redeem_reward(reward_id: i64, state: State<'_, AppState>) -> ActionResult {
    state.engine.redeem_reward(reward_id)
}

#[tauri::command]
fn start_bio_break(reason: String, state: State<'_, AppState>) -> ActionResult {
    state.engine.start_bio_break(reason)
}

#[tauri::command]
fn end_break(state: State<'_, AppState>) -> ActionResult {
    state.engine.end_break()
}

#[tauri::command]
fn save_settings(settings: Settings, state: State<'_, AppState>) -> ActionResult {
    state.engine.save_settings(settings)
}

#[tauri::command]
fn toggle_hud(app: tauri::AppHandle, show: bool) -> Result<(), String> {
    if let Some(hud) = app.get_webview_window("hud") {
        if show {
            hud.show().map_err(|e| e.to_string())?;
            hud.set_always_on_top(true).map_err(|e| e.to_string())?;
        } else {
            hud.hide().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
fn show_main_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(main) = app.get_webview_window("main") {
        main.show().map_err(|e| e.to_string())?;
        main.unminimize().map_err(|e| e.to_string())?;
        main.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let db = Arc::new(FocusDB::open(&db_path()).expect("Failed to open FocusLock SQLite database"));
    let engine = Arc::new(AccountabilityEngine::new(db));

    // Native extension compatibility bridge (localhost HTTP 8765 + WS 8766)
    bridge::spawn_bridge(engine.clone());

    let tick_engine = engine.clone();

    tauri::Builder::default()
        .manage(AppState { engine })
        .setup(move |app| {
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                tick_engine.tick();
                let snap = tick_engine.snapshot();
                let _ = handle.emit("focuslock://snapshot", &snap);
                std::thread::sleep(Duration::from_secs(1));
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_snapshot,
            start_session,
            end_session,
            update_vision,
            resolve_breach,
            redeem_reward,
            start_bio_break,
            end_break,
            save_settings,
            toggle_hud,
            show_main_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FocusLock");
}
