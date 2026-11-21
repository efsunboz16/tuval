import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** True when a scroll view is within `threshold` points of its end: time for the next page. */
export function nearEnd(event: NativeSyntheticEvent<NativeScrollEvent>, threshold = 600): boolean {
  const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
  return layoutMeasurement.height + contentOffset.y >= contentSize.height - threshold;
}
