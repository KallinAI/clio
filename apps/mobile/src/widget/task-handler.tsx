// Widgets are drawn outside the app, without React's runtime, so the React Compiler must leave this file alone.
"use no memo";

import type { WidgetTaskHandlerProps } from "react-native-android-widget";
import { QuickCaptureWidget } from "./QuickCaptureWidget";

/** Android calls this, without opening the app, whenever a widget needs drawing. */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
  switch (props.widgetAction) {
    case "WIDGET_ADDED":
    case "WIDGET_UPDATE":
    case "WIDGET_RESIZED":
      props.renderWidget(<QuickCaptureWidget />);
      break;
    default:
      // Taps open the app through a link, so there is nothing to handle here.
      break;
  }
}
