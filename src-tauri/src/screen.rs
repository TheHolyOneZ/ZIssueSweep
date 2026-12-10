use tauri::{PhysicalPosition, PhysicalSize, Runtime, WebviewWindow};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

impl Rect {
    fn right(&self) -> i64 {
        self.x as i64 + self.w as i64
    }

    fn bottom(&self) -> i64 {
        self.y as i64 + self.h as i64
    }
}

pub fn fit(window: Rect, work: Rect) -> Option<Rect> {
    if work.w == 0 || work.h == 0 {
        return None;
    }
    let w = window.w.min(work.w);
    let h = window.h.min(work.h);
    let clamp = |pos: i32, size: u32, start: i32, span: u32| -> i32 {
        let max = start as i64 + span as i64 - size as i64;
        (pos as i64).clamp(start as i64, max.max(start as i64)) as i32
    };
    let x = clamp(window.x, w, work.x, work.w);
    let y = clamp(window.y, h, work.y, work.h);
    let next = Rect { x, y, w, h };
    let inside = window.x >= work.x
        && window.y >= work.y
        && window.right() <= work.right()
        && window.bottom() <= work.bottom();
    if inside && next == window { None } else { Some(next) }
}

pub fn keep_on_screen<R: Runtime>(window: &WebviewWindow<R>) {
    if window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        return;
    }
    let monitor = window.current_monitor().ok().flatten().or_else(|| window.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else { return };
    let Ok(size) = window.outer_size() else { return };
    let position = window.outer_position().ok();
    let area = monitor.work_area();
    let work = Rect { x: area.position.x, y: area.position.y, w: area.size.width, h: area.size.height };
    let current = Rect {
        x: position.map_or(work.x, |p| p.x),
        y: position.map_or(work.y, |p| p.y),
        w: size.width,
        h: size.height,
    };
    let Some(next) = fit(current, work) else { return };
    if next.w != current.w || next.h != current.h {
        let inner = window.inner_size().unwrap_or(size);
        let frame_w = size.width.saturating_sub(inner.width);
        let frame_h = size.height.saturating_sub(inner.height);
        let _ = window.set_size(PhysicalSize::new(
            next.w.saturating_sub(frame_w).max(1),
            next.h.saturating_sub(frame_h).max(1),
        ));
    }
    if position.is_some() && (next.x != current.x || next.y != current.y) {
        let _ = window.set_position(PhysicalPosition::new(next.x, next.y));
    }
}

#[cfg(test)]
mod tests {
    use super::{Rect, fit};

    const WORK: Rect = Rect { x: 0, y: 0, w: 2880, h: 1540 };

    #[test]
    fn a_window_that_fits_is_left_alone() {
        let window = Rect { x: 100, y: 80, w: 1600, h: 1000 };
        assert_eq!(fit(window, WORK), None);
    }

    #[test]
    fn a_window_taller_than_the_screen_shrinks_above_the_taskbar() {
        let window = Rect { x: 0, y: 0, w: 2880, h: 1800 };
        assert_eq!(fit(window, WORK), Some(Rect { x: 0, y: 0, w: 2880, h: 1540 }));
    }

    #[test]
    fn a_centered_oversized_window_moves_back_inside() {
        let window = Rect { x: 0, y: -90, w: 2880, h: 1800 };
        assert_eq!(fit(window, WORK), Some(Rect { x: 0, y: 0, w: 2880, h: 1540 }));
    }

    #[test]
    fn a_window_hanging_off_the_edge_slides_back() {
        let window = Rect { x: 2000, y: 1200, w: 1440, h: 900 };
        assert_eq!(fit(window, WORK), Some(Rect { x: 1440, y: 640, w: 1440, h: 900 }));
    }

    #[test]
    fn work_areas_that_do_not_start_at_zero_are_respected() {
        let work = Rect { x: -1920, y: 40, w: 1920, h: 1040 };
        let window = Rect { x: -1920, y: 0, w: 1440, h: 1200 };
        assert_eq!(fit(window, work), Some(Rect { x: -1920, y: 40, w: 1440, h: 1040 }));
    }

    #[test]
    fn an_empty_work_area_changes_nothing() {
        let window = Rect { x: 0, y: 0, w: 1440, h: 900 };
        assert_eq!(fit(window, Rect { x: 0, y: 0, w: 0, h: 0 }), None);
    }
}
