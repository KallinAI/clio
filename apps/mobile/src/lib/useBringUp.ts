import { type ComponentRef, type RefObject, useEffect, useEffectEvent, useRef } from "react";
import { Keyboard, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, Platform, type ScrollView, TextInput, useWindowDimensions, type View } from "react-native";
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

/**
 * For a box with its button under it, below something you look at while you
 * type: scrolls only as far as it takes to see the button above the keyboard,
 * also when the box grows. `page` goes on the page, `part` around the box and
 * the button, `box` on the box. `toTop` is for when the next thing to type about
 * takes its place: a box that goes away while you are in it does not say so.
 */
export function useButtonInSight(scroller: RefObject<ComponentRef<typeof ScrollView> | null>) {
  const part = useRef<ComponentRef<typeof View>>(null);
  const typing = useRef(false);
  const height = useRef(0);
  const top = useRef(0);
  function show() {
    const page = scroller.current?.getInnerViewRef();
    if (!typing.current || !page) return;
    part.current?.measureLayout(page, (_x, y, _width, its) => {
      const missing = y + its + space.md - height.current;
      if (missing > top.current) scroller.current?.scrollTo({ y: missing, animated: true });
    });
  }
  return {
    page: {
      // The keyboard takes its place by making the page smaller.
      onLayout: ({ nativeEvent }: LayoutChangeEvent) => {
        height.current = nativeEvent.layout.height;
        show();
      },
      onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        top.current = nativeEvent.contentOffset.y;
      },
      scrollEventThrottle: 16,
    },
    part: { ref: part, onLayout: show },
    box: {
      onFocus: () => {
        typing.current = true;
        show();
      },
      onBlur: () => {
        typing.current = false;
      },
    },
    toTop: () => {
      typing.current = false;
      scroller.current?.scrollTo({ y: 0, animated: false });
    },
  };
}

/** A button under a box, with the space around the two. */
const A_BUTTON = 84;

/**
 * For any other page with boxes to type in. What it gives goes on the page:
 * whichever box is typed in stays in sight above the keyboard, with room for the
 * button under it. A browser sees to that by itself.
 */
export function useBoxInSight(scroller: RefObject<ComponentRef<typeof ScrollView> | null>) {
  const height = useRef(0);
  const top = useRef(0);
  function show() {
    // Nor does a browser know which box that is.
    if (Platform.OS === "web") return;
    const box = TextInput.State.currentlyFocusedInput();
    const page = scroller.current?.getInnerViewRef();
    if (!box || !page) return;
    box.measureLayout(page, (_x, y, _width, its) => {
      // Of a box that is higher than what is left of the screen, its beginning.
      const missing = Math.min(y + its + A_BUTTON - height.current, y - space.md);
      if (missing > top.current) scroller.current?.scrollTo({ y: missing, animated: true });
    });
  }
  return {
    // From one box to the next the keyboard stays, so nothing else would say so.
    onFocus: show,
    // The keyboard takes its place by making the page smaller.
    onLayout: ({ nativeEvent }: LayoutChangeEvent) => {
      height.current = nativeEvent.layout.height;
      show();
    },
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      top.current = nativeEvent.contentOffset.y;
    },
    scrollEventThrottle: 16,
  };
}
