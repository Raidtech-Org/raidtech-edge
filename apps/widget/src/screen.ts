/**
 * Bridge with the hub's own window on the XENEON EDGE (WebView2, no iCUE).
 *
 * That window never takes the focus, so the game or app on the main screen keeps it when the Edge is
 * touched. A text field needs the keyboard, though: when one gets the focus we ask the window to
 * become active ("keyboard:on"); when it loses it, the window gives the focus back ("keyboard:off").
 * Does nothing inside iCUE (no window.chrome.webview there).
 */

interface WebViewBridge {
  postMessage(message: string): void;
}

declare global {
  interface Window {
    chrome?: { webview?: WebViewBridge };
  }
}

const NOT_TYPED = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

function isTextField(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return !NOT_TYPED.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

/** True inside the hub's own window on the XENEON EDGE (false inside iCUE or a browser). */
export const inHubWindow = () => !!window.chrome?.webview;

export function connectScreenWindow() {
  const bridge = window.chrome?.webview;
  if (!bridge) return;
  let on = false;
  const update = () => {
    const next = isTextField(document.activeElement);
    if (next === on) return;
    on = next;
    bridge.postMessage(on ? "keyboard:on" : "keyboard:off");
  };
  // focusout fires before the next element gets the focus: wait a tick so moving between two fields stays "on".
  document.addEventListener("focusin", update);
  document.addEventListener("focusout", () => setTimeout(update, 0));
}
