import { useNavigationState } from "expo-router/react-navigation";

/**
 * True when there is a screen under this one to go back to. False for a screen
 * opened straight from its address or from a link into the app, which then needs
 * its own way to the start page.
 *
 * Read from the stack's state, so it follows the stack. Asking `router.canGoBack()`
 * while drawing gives the answer from before this screen was added, and that first
 * answer is then kept.
 */
export function useHasBack(): boolean {
  return useNavigationState((state) => state.routes.length > 1);
}
