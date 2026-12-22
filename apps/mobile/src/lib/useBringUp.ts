import { type ComponentRef, type RefObject, useEffect, useEffectEvent, useRef } from "react";
import { Keyboard, type ScrollView, useWindowDimensions, type View } from "react-native";
import { space } from "./theme";

/**
 * Told which part of the page opened, grew or is being typed in, so that the
 * page can bring it out from behind the keyboard. `anywhere` is for what opens
 * far from where it was asked for, which a wide page has to scroll to as well.
 */
export type MakeRoom = (part: ComponentRef<typeof View>, anywhere?: boolean) => void;

/** Wide enough to put things side by side, as on a desktop, where no keyboard covers the page. */
export const WIDE_FROM = 960;

/**
 * Scrolls a page so that one part of it starts at the top. What is found while
 * you type a name shows under the box, which on a phone is where the keyboard is.
 */
export function useBringUp(scroller: RefObject<ComponentRef<typeof ScrollView> | null>): MakeRoom {
  const wide = useWindowDimensions().width >= WIDE_FROM;
  return (part, anywhere = false) => {
    const page = scroller.current?.getInnerViewRef();
    if ((wide && !anywhere) || !page) return;
    part.measureLayout(page, (_x, y) => scroller.current?.scrollTo({ y: Math.max(0, y - space.md), animated: true }));
  };
}

/**
 * For a part of a page with boxes to type in: keeps all of it in sight while
 * one of them is typed in. Give it the `part` as its ref and each box the rest.
 */
export function useRoomToType(onGrow: MakeRoom | undefined) {
  const part = useRef<ComponentRef<typeof View>>(null);
  const typing = useRef(false);
  function makeRoom() {
    if (part.current) onGrow?.(part.current);
  }
  // The page can only scroll that far once the keyboard has taken its place.
  const keyboardUp = useEffectEvent(() => {
    if (typing.current) makeRoom();
  });
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => keyboardUp());
    return () => shown.remove();
  }, []);
  return {
    part,
    makeRoom,
    box: {
      onFocus: () => {
        typing.current = true;
        makeRoom();
      },
      onBlur: () => {
        typing.current = false;
      },
    },
  };
}
