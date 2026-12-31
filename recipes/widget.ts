// A third-party widget (editor, chart, map) kept in sync with a signal.
// Shows: create in onMount, synchronise with an effect, destroy in onCleanup.
import { html, effect, onMount, onCleanup, type Signal } from '@hidemikimura/vanji';

/** Stands for the library's API. */
export type Widget = { getValue(): string; setValue(value: string): void; destroy(): void };
export type CreateWidget = (host: HTMLElement, value: string, onChange: (value: string) => void) => Widget;

export const Editor = (value: Signal<string>, createWidget: CreateWidget) => {
  // One root element: html returns that element. It stays empty here, its children belong to the library.
  const host = html`<div class="editor"></div>` as HTMLElement;
  let widget: Widget | undefined;
  onMount(() => {
    widget = createWidget(host, value(), v => value.set(v)); // widget -> signal
  });
  effect(() => {
    const v = value(); // read first, so the effect depends on it even before the widget exists
    if (widget && widget.getValue() !== v) widget.setValue(v); // signal -> widget
  });
  onCleanup(() => widget?.destroy());
  return host;
};
