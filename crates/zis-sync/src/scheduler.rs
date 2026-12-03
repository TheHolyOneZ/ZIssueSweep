use std::{sync::Arc, time::Duration};

use crate::engine::Engine;

impl Engine {
    pub(crate) async fn run_scheduler(self: Arc<Self>) {
        tokio::select! {
            _ = self.shutdown.cancelled() => return,
            _ = tokio::time::sleep(Duration::from_millis(1500)) => {}
        }
        let mut failures: u32 = 0;
        let mut full_due_at = zis_store::now_ms() + self.store.settings().full_sweep_hours * 3_600_000;
        loop {
            if self.has_accounts() {
                let full = zis_store::now_ms() >= full_due_at;
                match self.sweep(full).await {
                    Ok(report) if report.errors.is_empty() || report.repos_checked > 0 => failures = 0,
                    Ok(_) | Err(_) => failures = (failures + 1).min(5),
                }
                if full {
                    full_due_at = zis_store::now_ms() + self.store.settings().full_sweep_hours * 3_600_000;
                }
            }
            let interval_ms = self.store.settings().sweep_interval_min.clamp(1, 240) * 60_000;
            let backoff_ms =
                if failures == 0 { interval_ms } else { (interval_ms * 2i64.pow(failures)).min(30 * 60_000) };
            let mut next_at = zis_store::now_ms() + backoff_ms;
            self.update_state(|s| s.next_at = Some(next_at));
            let started = std::time::Instant::now();
            let wall_start = zis_store::now_ms();
            loop {
                let remaining = next_at - zis_store::now_ms();
                if remaining <= 0 {
                    break;
                }
                tokio::select! {
                    _ = self.shutdown.cancelled() => return,
                    _ = self.kick.notified() => break,
                    _ = self.reschedule.notified() => {
                        let interval = self.store.settings().sweep_interval_min.clamp(1, 240) * 60_000;
                        next_at = zis_store::now_ms() + interval;
                        self.update_state(|s| s.next_at = Some(next_at));
                    }
                    _ = tokio::time::sleep(Duration::from_millis(remaining.min(30_000) as u64)) => {
                        let wall = zis_store::now_ms() - wall_start;
                        let mono = started.elapsed().as_millis() as i64;
                        if wall - mono > 2 * interval_ms {
                            break;
                        }
                        let _ = self.store.wake_snoozes().await;
                    }
                }
            }
        }
    }
}
