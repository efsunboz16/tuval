import {
  impactAsync,
  ImpactFeedbackStyle,
  notificationAsync,
  NotificationFeedbackType,
  selectionAsync,
} from 'expo-haptics';

/**
 * The app's few haptic moments, in one place so they stay few (DESIGN.md §7.4). A phone
 * without a vibration motor, or with touch feedback off, simply feels nothing.
 */
const quiet = () => undefined;

/** The shutter, and a QR code read: something was captured. */
export function captureThump() {
  void impactAsync(ImpactFeedbackStyle.Medium).catch(quiet);
}

/** Picking up a work to reorder it. */
export function liftTap() {
  void impactAsync(ImpactFeedbackStyle.Light).catch(quiet);
}

/** A choice changed: a switch, a filter chip, a radio row. */
export function selectionTick() {
  void selectionAsync().catch(quiet);
}

/** Something the person asked for is done: an upload, a save, joining. */
export function successBuzz() {
  void notificationAsync(NotificationFeedbackType.Success).catch(quiet);
}

/** A submit that failed and needs their attention. */
export function errorBuzz() {
  void notificationAsync(NotificationFeedbackType.Error).catch(quiet);
}
