use crate::overlay::config::{AnchorCorner, DisplayLayout, OverlayPlacement, ScreenRegion};

#[derive(Debug, Clone, PartialEq)]
pub struct MonitorWorkArea {
    pub id: String,
    pub is_primary: bool,
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PhysicalRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

pub const MIN_LOGICAL_WIDTH: f64 = 220.0;
pub const MAX_LOGICAL_WIDTH: f64 = 720.0;
pub const MIN_LOGICAL_HEIGHT: f64 = 100.0;
pub const MAX_LOGICAL_HEIGHT: f64 = 520.0;
pub const EDGE_MARGIN_LOGICAL: f64 = 8.0;
pub const COMPANION_MARGIN_LOGICAL: f64 = 16.0;

/// Restricts a monitor's work area strictly to the requested visible region (`Full`, `LeftHalf`, `RightHalf`)
/// so an overlay placed on the unobstructed left 50% of a laptop screen NEVER bleeds into the covered right half.
pub fn effective_region_work_area(mon: &MonitorWorkArea, region: ScreenRegion) -> MonitorWorkArea {
    let mut out = mon.clone();
    let total_w = (mon.right - mon.left).max(2);
    let half_w = total_w / 2;
    match region {
        ScreenRegion::Full => {}
        ScreenRegion::LeftHalf => {
            out.right = mon.left + half_w;
        }
        ScreenRegion::RightHalf => {
            out.left = mon.left + half_w;
        }
    }
    out
}

fn sanitize_finite(val: f64, fallback: f64) -> f64 {
    if val.is_finite() {
        val
    } else {
        fallback
    }
}

pub fn clamp_logical_size(width: f64, height: f64) -> (f64, f64) {
    let w = sanitize_finite(width, 300.0).clamp(MIN_LOGICAL_WIDTH, MAX_LOGICAL_WIDTH);
    let h = sanitize_finite(height, 200.0).clamp(MIN_LOGICAL_HEIGHT, MAX_LOGICAL_HEIGHT);
    (w, h)
}

/// Resizes an overlay from its bottom-right drag handle while keeping its top-left corner pinned
/// regardless of which screen corner (`TopRight`, `BottomLeft`, etc.) it is anchored to.
pub fn apply_bottom_right_resize(placement: &mut OverlayPlacement, dx: f64, dy: f64) {
    let safe_dx = sanitize_finite(dx, 0.0);
    let safe_dy = sanitize_finite(dy, 0.0);
    let (old_w, old_h) = clamp_logical_size(placement.width, placement.height);
    let (new_w, new_h) = clamp_logical_size(old_w + safe_dx, old_h + safe_dy);
    let actual_dw = new_w - old_w;
    let actual_dh = new_h - old_h;

    placement.width = new_w;
    placement.height = new_h;

    if matches!(
        placement.anchor,
        AnchorCorner::TopRight | AnchorCorner::BottomRight
    ) {
        placement.offset_x = (sanitize_finite(placement.offset_x, 16.0) - actual_dw).max(0.0);
    }
    if matches!(
        placement.anchor,
        AnchorCorner::BottomLeft | AnchorCorner::BottomRight
    ) {
        placement.offset_y = (sanitize_finite(placement.offset_y, 16.0) - actual_dh).max(0.0);
    }
}

/// Returns true when the user explicitly pinned the overlay to a specific monitor ID
/// that is currently unplugged / absent from the active Windows monitor list.
pub fn is_target_monitor_disconnected(
    placement: &OverlayPlacement,
    monitors: &[MonitorWorkArea],
) -> bool {
    match placement.monitor_id {
        Some(ref target_id) if !target_id.is_empty() => {
            !monitors.iter().any(|m| &m.id == target_id)
        }
        _ => false,
    }
}

fn select_target_monitor(
    placement: &OverlayPlacement,
    monitors: &[MonitorWorkArea],
) -> MonitorWorkArea {
    if let Some(ref target_id) = placement.monitor_id {
        if let Some(found) = monitors.iter().find(|m| &m.id == target_id) {
            return found.clone();
        }
    }
    monitors
        .iter()
        .find(|m| m.is_primary)
        .or_else(|| monitors.first())
        .cloned()
        .unwrap_or(MonitorWorkArea {
            id: "FALLBACK".to_string(),
            is_primary: true,
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1032,
            scale_factor: 1.0,
        })
}

pub fn compute_clamped_rect(
    placement: &OverlayPlacement,
    monitors: &[MonitorWorkArea],
) -> PhysicalRect {
    let raw_mon = select_target_monitor(placement, monitors);
    let mon = effective_region_work_area(&raw_mon, placement.region);
    let scale = sanitize_finite(mon.scale_factor, 1.0).max(1.0);
    let (lw, lh) = clamp_logical_size(placement.width, placement.height);

    let mon_w = (mon.right - mon.left).max(1) as u32;
    let mon_h = (mon.bottom - mon.top).max(1) as u32;
    let width = ((lw * scale).round() as u32).min(mon_w);
    let height = ((lh * scale).round() as u32).min(mon_h);

    let off_x = (sanitize_finite(placement.offset_x, 16.0).max(0.0) * scale).round() as i32;
    let off_y = (sanitize_finite(placement.offset_y, 16.0).max(0.0) * scale).round() as i32;

    let raw_x = match placement.anchor {
        AnchorCorner::TopLeft | AnchorCorner::BottomLeft => mon.left.saturating_add(off_x),
        AnchorCorner::TopRight | AnchorCorner::BottomRight => {
            mon.right.saturating_sub(width as i32).saturating_sub(off_x)
        }
    };
    let raw_y = match placement.anchor {
        AnchorCorner::TopLeft | AnchorCorner::TopRight => mon.top.saturating_add(off_y),
        AnchorCorner::BottomLeft | AnchorCorner::BottomRight => {
            mon.bottom.saturating_sub(height as i32).saturating_sub(off_y)
        }
    };

    let margin = (EDGE_MARGIN_LOGICAL * scale).round() as i32;
    let min_x = (mon.left + margin).min(mon.right - width as i32);
    let max_x = (mon.right - width as i32 - margin).max(mon.left);
    let min_y = (mon.top + margin).min(mon.bottom - height as i32);
    let max_y = (mon.bottom - height as i32 - margin).max(mon.top);

    let x = if min_x <= max_x {
        raw_x.clamp(min_x, max_x)
    } else {
        mon.left
    };
    let y = if min_y <= max_y {
        raw_y.clamp(min_y, max_y)
    } else {
        mon.top
    };

    PhysicalRect {
        x,
        y,
        width,
        height,
    }
}

/// Computes the exact target physical rectangle taking `DisplayLayout` into account:
/// - `Widget`: standard resizable floating card clamped strictly inside `placement.region`.
/// - `CompanionPanel`: fills the chosen visible monitor region (e.g. Left 50% of the left laptop screen!)
///   with clean breathing margins so zero pixels spill into the occluded half of the display.
/// - Safe Unplug Fallback: if the user's pinned secondary monitor is disconnected, automatically
///   falls back to a compact `Widget` on `Full` primary monitor so it NEVER hijacks 50% of their main workspace!
pub fn compute_layout_rect(
    placement: &OverlayPlacement,
    layout: DisplayLayout,
    monitors: &[MonitorWorkArea],
) -> PhysicalRect {
    if is_target_monitor_disconnected(placement, monitors) {
        let mut fallback = placement.clone();
        fallback.region = ScreenRegion::Full;
        return compute_clamped_rect(&fallback, monitors);
    }

    if layout == DisplayLayout::Widget {
        return compute_clamped_rect(placement, monitors);
    }

    let raw_mon = select_target_monitor(placement, monitors);
    let mon = effective_region_work_area(&raw_mon, placement.region);
    let scale = sanitize_finite(mon.scale_factor, 1.0).max(1.0);
    let margin = (COMPANION_MARGIN_LOGICAL * scale).round() as i32;

    let avail_w = (mon.right - mon.left - margin * 2).max(260);
    let avail_h = (mon.bottom - mon.top - margin * 2).max(320);

    // Cap companion width gently if placed on Full monitor so it stays sleek (~560 logical px max on Full),
    // while filling the full unobstructed half cleanly on LeftHalf / RightHalf!
    let max_phys_w = match placement.region {
        ScreenRegion::Full => (620.0 * scale).round() as i32,
        ScreenRegion::LeftHalf | ScreenRegion::RightHalf => avail_w,
    };
    let width = avail_w.min(max_phys_w) as u32;
    let height = avail_h as u32;

    let x = match placement.region {
        ScreenRegion::RightHalf => mon.right - margin - width as i32,
        ScreenRegion::LeftHalf | ScreenRegion::Full => mon.left + margin,
    };
    let y = mon.top + margin;

    PhysicalRect {
        x,
        y,
        width,
        height,
    }
}

pub fn rect_to_placement_offset(
    rect: PhysicalRect,
    monitor: &MonitorWorkArea,
    anchor: AnchorCorner,
) -> (f64, f64) {
    let scale = sanitize_finite(monitor.scale_factor, 1.0).max(1.0);
    let phys_ox = match anchor {
        AnchorCorner::TopLeft | AnchorCorner::BottomLeft => rect.x - monitor.left,
        AnchorCorner::TopRight | AnchorCorner::BottomRight => {
            monitor.right - (rect.x + rect.width as i32)
        }
    };
    let phys_oy = match anchor {
        AnchorCorner::TopLeft | AnchorCorner::TopRight => rect.y - monitor.top,
        AnchorCorner::BottomLeft | AnchorCorner::BottomRight => {
            monitor.bottom - (rect.y + rect.height as i32)
        }
    };

    (
        (phys_ox as f64 / scale).max(0.0),
        (phys_oy as f64 / scale).max(0.0),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn primary_monitor(scale: f64) -> MonitorWorkArea {
        MonitorWorkArea {
            id: "DISPLAY1".to_string(),
            is_primary: true,
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1032,
            scale_factor: scale,
        }
    }

    #[test]
    fn test_top_right_anchor_at_100_125_150_dpi() {
        let placement = OverlayPlacement {
            monitor_id: Some("DISPLAY1".to_string()),
            region: ScreenRegion::Full,
            anchor: AnchorCorner::TopRight,
            offset_x: 16.0,
            offset_y: 12.0,
            width: 300.0,
            height: 180.0,
            visible: true,
            position_locked: false,
        };

        for scale in [1.0, 1.25, 1.5] {
            let mon = primary_monitor(scale);
            let rect = compute_clamped_rect(&placement, &[mon.clone()]);
            assert_eq!(rect.width, (300.0 * scale).round() as u32);
            assert_eq!(rect.height, (180.0 * scale).round() as u32);
            assert!(rect.x >= mon.left);
            assert!(rect.y >= mon.top);
            assert!(rect.x + rect.width as i32 <= mon.right);
            assert!(rect.y + rect.height as i32 <= mon.bottom);
        }
    }

    #[test]
    fn test_disconnected_monitor_falls_back_to_primary_and_clamps_in_bounds() {
        let placement = OverlayPlacement {
            monitor_id: Some("UNPLUGGED_HDMI_2".to_string()),
            region: ScreenRegion::Full,
            anchor: AnchorCorner::TopRight,
            offset_x: 5000.0,
            offset_y: 5000.0,
            width: 300.0,
            height: 180.0,
            visible: true,
            position_locked: false,
        };

        let mon = primary_monitor(1.25);
        let rect = compute_clamped_rect(&placement, &[mon.clone()]);
        assert!(rect.x >= mon.left);
        assert!(rect.y >= mon.top);
        assert!(rect.x + rect.width as i32 <= mon.right);
        assert!(rect.y + rect.height as i32 <= mon.bottom);
    }

    #[test]
    fn test_rect_roundtrip_preserves_logical_offset() {
        let mon = primary_monitor(1.25);
        let placement = OverlayPlacement {
            monitor_id: Some("DISPLAY1".to_string()),
            region: ScreenRegion::Full,
            anchor: AnchorCorner::BottomLeft,
            offset_x: 24.0,
            offset_y: 20.0,
            width: 340.0,
            height: 240.0,
            visible: true,
            position_locked: false,
        };

        let rect = compute_clamped_rect(&placement, &[mon.clone()]);
        let (ox, oy) = rect_to_placement_offset(rect, &mon, AnchorCorner::BottomLeft);
        assert!((ox - 24.0).abs() <= 1.0);
        assert!((oy - 20.0).abs() <= 1.0);
    }

    #[test]
    fn test_bottom_right_resize_keeps_top_left_pinned() {
        let mon = primary_monitor(1.0);
        let mut top_right = OverlayPlacement {
            monitor_id: Some("DISPLAY1".to_string()),
            region: ScreenRegion::Full,
            anchor: AnchorCorner::TopRight,
            offset_x: 50.0,
            offset_y: 48.0,
            width: 300.0,
            height: 200.0,
            visible: true,
            position_locked: false,
        };
        let before_tr = compute_clamped_rect(&top_right, &[mon.clone()]);
        apply_bottom_right_resize(&mut top_right, 20.0, 15.0);
        let after_tr = compute_clamped_rect(&top_right, &[mon.clone()]);
        assert_eq!(after_tr.x, before_tr.x);
        assert_eq!(after_tr.y, before_tr.y);
        assert_eq!(after_tr.width, before_tr.width + 20);
        assert_eq!(after_tr.height, before_tr.height + 15);

        let mut bottom_left = OverlayPlacement {
            monitor_id: Some("DISPLAY1".to_string()),
            region: ScreenRegion::Full,
            anchor: AnchorCorner::BottomLeft,
            offset_x: 18.0,
            offset_y: 40.0,
            width: 340.0,
            height: 240.0,
            visible: true,
            position_locked: false,
        };
        let before_bl = compute_clamped_rect(&bottom_left, &[mon.clone()]);
        apply_bottom_right_resize(&mut bottom_left, 16.0, 12.0);
        let after_bl = compute_clamped_rect(&bottom_left, &[mon.clone()]);
        assert_eq!(after_bl.x, before_bl.x);
        assert_eq!(after_bl.y, before_bl.y);
    }

    #[test]
    fn test_non_finite_geometry_values_are_sanitized() {
        let mon = primary_monitor(1.25);
        let bad = OverlayPlacement {
            monitor_id: Some("DISPLAY1".to_string()),
            region: ScreenRegion::Full,
            anchor: AnchorCorner::TopRight,
            offset_x: f64::NAN,
            offset_y: f64::INFINITY,
            width: f64::NAN,
            height: f64::NEG_INFINITY,
            visible: true,
            position_locked: false,
        };
        let rect = compute_clamped_rect(&bad, &[mon.clone()]);
        assert!(rect.width >= MIN_LOGICAL_WIDTH as u32);
        assert!(rect.height >= MIN_LOGICAL_HEIGHT as u32);
        assert!(rect.x >= mon.left && rect.x + rect.width as i32 <= mon.right);
        assert!(rect.y >= mon.top && rect.y + rect.height as i32 <= mon.bottom);
    }

    #[test]
    fn test_left_half_secondary_monitor_strictly_never_crosses_midpoint() {
        let left_laptop = MonitorWorkArea {
            id: "\\\\.\\DISPLAY1".to_string(),
            is_primary: false,
            left: -1920,
            top: 81,
            right: 0,
            bottom: 1101,
            scale_factor: 1.25,
        };
        let primary = primary_monitor(1.0);
        let placement = OverlayPlacement {
            monitor_id: Some("\\\\.\\DISPLAY1".to_string()),
            region: ScreenRegion::LeftHalf,
            anchor: AnchorCorner::TopLeft,
            offset_x: 20.0,
            offset_y: 20.0,
            width: 420.0,
            height: 260.0,
            visible: true,
            position_locked: false,
        };
        let comp = compute_layout_rect(&placement, DisplayLayout::CompanionPanel, &[left_laptop.clone(), primary.clone()]);
        assert!(comp.x >= -1920);
        assert!(comp.x + comp.width as i32 <= -960, "Companion leaked into occluded right half: {comp:?}");
        assert!(comp.width >= 880 && comp.height >= 940);

        let wid = compute_layout_rect(&placement, DisplayLayout::Widget, &[left_laptop, primary]);
        assert!(wid.x >= -1920);
        assert!(wid.x + wid.width as i32 <= -960, "Widget leaked into occluded right half: {wid:?}");
    }

    #[test]
    fn test_disconnected_secondary_companion_falls_back_to_compact_widget_on_primary() {
        let primary_only = vec![primary_monitor(1.0)];
        let placement = OverlayPlacement {
            monitor_id: Some("\\\\.\\DISPLAY_UNPLUGGED".to_string()),
            region: ScreenRegion::LeftHalf,
            anchor: AnchorCorner::TopLeft,
            offset_x: 18.0,
            offset_y: 18.0,
            width: 420.0,
            height: 236.0,
            visible: true,
            position_locked: true,
        };
        assert!(is_target_monitor_disconnected(&placement, &primary_only));
        let rect = compute_layout_rect(&placement, DisplayLayout::CompanionPanel, &primary_only);
        assert_eq!(rect.width, 420);
        assert_eq!(rect.height, 236);
        assert!(rect.x >= 0 && rect.x + rect.width as i32 <= 1920);
    }
}
