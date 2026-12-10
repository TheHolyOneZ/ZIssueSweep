use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    Night,
    Blackout,
    Dusk,
    Forest,
    Contrast,
    Day,
    Sepia,
    System,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Corners {
    Round,
    Sharp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Signal {
    Sodium,
    Helium,
    Mercury,
    Xenon,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum SoundLevel {
    Off,
    Actions,
    All,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum SoundPack {
    Sonar,
    Relay,
    Glass,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum FocusStyle {
    Outline,
    Brackets,
    Tint,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Density {
    Cozy,
    Compact,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum MotionLevel {
    Full,
    Calm,
    Off,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum HistoryWindow {
    Off,
    Days90,
    Days365,
    All,
}

impl HistoryWindow {
    pub fn days(self) -> Option<i64> {
        match self {
            HistoryWindow::Off => Some(0),
            HistoryWindow::Days90 => Some(90),
            HistoryWindow::Days365 => Some(365),
            HistoryWindow::All => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            HistoryWindow::Off => "off",
            HistoryWindow::Days90 => "90d",
            HistoryWindow::Days365 => "365d",
            HistoryWindow::All => "all",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct KeyBinding {
    pub action: String,
    pub keys: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub sweep_interval_min: i64,
    pub full_sweep_hours: i64,
    pub import_window_days: i64,
    pub stale_days: i64,
    pub closed_history: HistoryWindow,
    pub include_contributed: bool,
    pub outside_only_mine: bool,
    pub track_participating: bool,
    pub include_forks: bool,
    pub include_archived: bool,
    pub sync_pulls: bool,
    pub notify_new_items: bool,
    pub notify_comments: bool,
    pub notify_reviews: bool,
    pub notify_mentions_only: bool,
    pub theme: Theme,
    pub signal: Signal,
    pub density: Density,
    pub motion: MotionLevel,
    pub focus_style: FocusStyle,
    pub ui_scale: i64,
    pub repo_owner: bool,
    pub sounds: SoundLevel,
    pub sound_pack: SoundPack,
    pub sound_volume: i64,
    pub boot_animation: bool,
    pub corners: Corners,
    pub close_to_tray: bool,
    pub autostart: bool,
    pub global_shortcut: String,
    pub reply_markers: bool,
    pub undo_seconds: i64,
    pub count_edits_as_unread: bool,
    pub keybindings: Vec<KeyBinding>,
    pub plan_daily_limit: i64,
    pub plan_workdays: Vec<i64>,
    pub plan_morning_summary: bool,
    pub plan_morning_at: i64,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            sweep_interval_min: 5,
            full_sweep_hours: 12,
            import_window_days: 14,
            stale_days: 30,
            closed_history: HistoryWindow::All,
            include_contributed: true,
            outside_only_mine: true,
            track_participating: true,
            include_forks: true,
            include_archived: false,
            sync_pulls: true,
            notify_new_items: true,
            notify_comments: true,
            notify_reviews: true,
            notify_mentions_only: false,
            theme: Theme::Night,
            signal: Signal::Sodium,
            density: Density::Cozy,
            motion: MotionLevel::Full,
            focus_style: FocusStyle::Outline,
            ui_scale: 100,
            repo_owner: true,
            sounds: SoundLevel::Actions,
            sound_pack: SoundPack::Sonar,
            sound_volume: 45,
            boot_animation: true,
            corners: Corners::Round,
            close_to_tray: true,
            autostart: false,
            global_shortcut: "CommandOrControl+Shift+I".into(),
            reply_markers: true,
            undo_seconds: 6,
            count_edits_as_unread: false,
            keybindings: Vec::new(),
            plan_daily_limit: 4,
            plan_workdays: vec![1, 2, 3, 4, 5],
            plan_morning_summary: true,
            plan_morning_at: 9 * 60,
        }
    }
}

impl Settings {
    pub fn validated(mut self) -> Result<Self, String> {
        if !(1..=240).contains(&self.sweep_interval_min) {
            return Err("Sweep interval must be between 1 and 240 minutes".into());
        }
        self.full_sweep_hours = self.full_sweep_hours.clamp(1, 168);
        self.import_window_days = self.import_window_days.clamp(0, 365);
        self.stale_days = self.stale_days.clamp(1, 3650);
        self.undo_seconds = self.undo_seconds.clamp(0, 30);
        self.ui_scale = self.ui_scale.clamp(80, 150);
        self.sound_volume = self.sound_volume.clamp(0, 100);
        self.plan_daily_limit = self.plan_daily_limit.clamp(1, 50);
        self.plan_morning_at = self.plan_morning_at.clamp(0, 24 * 60 - 1);
        self.plan_workdays.retain(|d| (1..=7).contains(d));
        self.plan_workdays.sort_unstable();
        self.plan_workdays.dedup();
        if self.plan_workdays.is_empty() {
            return Err("Pick at least one day to plan work on".into());
        }
        self.global_shortcut = self.global_shortcut.trim().to_string();
        Ok(self)
    }
}
