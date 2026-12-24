import { useEffect, useState } from "react";
import { Keyboard } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { space } from "./theme";

/**
 * A page reaches down to the edge of the screen, and the phone's own bar with
 * its buttons lies over the end of it. Every page that scrolls puts this on its
 * content, or its last lines can neither be read nor pressed.
 */
export function useEndOfPage(room: number = space.lg) {
  return { paddingBottom: room + useSafeAreaInsets().bottom };
}

/** For what stays at the bottom of the screen: how much of it that bar takes. Nothing while the keyboard is up, which is in its place. */
export function useBarBelow(): number {
  const { bottom } = useSafeAreaInsets();
  return useKeyboardVisible() ? 0 : bottom;
}

export function useKeyboardVisible() {
  const [typing, setTyping] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => setTyping(true));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return typing;
}
