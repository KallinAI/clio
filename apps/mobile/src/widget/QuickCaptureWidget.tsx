// Widgets are drawn outside the app, without React's runtime, so the React Compiler must leave this file alone.
"use no memo";

import { FlexWidget, TextWidget } from "react-native-android-widget";
import { CAPTURE_KINDS, captureLabel, captureLink } from "../lib/capture";

/** Three buttons. Each opens the app straight on the capture screen for its kind. */
export function QuickCaptureWidget() {
  return (
    <FlexWidget
      style={{
        height: "match_parent",
        width: "match_parent",
        flexDirection: "row",
        alignItems: "center",
        flexGap: 8,
        padding: 8,
        backgroundColor: "#1B1F2A",
        borderRadius: 28,
      }}
    >
      {CAPTURE_KINDS.map((kind) => (
        <FlexWidget
          key={kind}
          clickAction="OPEN_URI"
          clickActionData={{ uri: captureLink(kind) }}
          accessibilityLabel={`New ${captureLabel(kind).toLowerCase()}`}
          style={{
            flex: 1,
            height: "match_parent",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#2C3344",
            borderRadius: 20,
          }}
        >
          <TextWidget text={captureLabel(kind)} style={{ fontSize: 16, fontWeight: "600", color: "#FFFFFF" }} />
        </FlexWidget>
      ))}
    </FlexWidget>
  );
}
