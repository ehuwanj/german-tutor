import { createElement } from "react";
import {
  act,
  create,
  type ReactTestInstance,
  type ReactTestRenderer,
} from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, vi } from "vitest";

export async function mount(Screen: React.ComponentType) {
  const queries = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      createElement(
        QueryClientProvider,
        { client: queries },
        createElement(Screen),
      ),
    );
  });
  const flush = async () => {
    // React Query schedules notifications separately from promise resolution.
    for (let i = 0; i < 5; i++)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
  };
  await flush();
  const hosts = () =>
    tree.root.findAll((node) => typeof node.type === "string");
  const text = (node: ReactTestInstance): string =>
    node.children
      .map((child) => (typeof child === "string" ? child : text(child)))
      .join("");
  const byId = (id: string) => {
    const matches = hosts().filter((node) => node.props.testID === id);
    expect(matches, `Control ${id}`).toHaveLength(1);
    return matches[0]!;
  };
  const byLabel = (label: string) => {
    const matches = hosts().filter(
      (node) =>
        node.props.onPress &&
        (text(node) === label || node.props.accessibilityLabel === label),
    );
    expect(matches, `Control ${label}`).toHaveLength(1);
    return matches[0]!;
  };
  const press = async (node: ReactTestInstance) => {
    expect(node.props.disabled, "Control must be enabled").not.toBe(true);
    await act(async () => {
      node.props.onPress();
    });
    await flush();
  };
  return {
    tree,
    queries,
    flush,
    byId,
    byLabel,
    press,
    tap: (label: string) => press(byLabel(label)),
    tapId: (id: string) => press(byId(id)),
    visible: (value: string) => expect(text(tree.root)).toContain(value),
    absent: (value: string) => expect(text(tree.root)).not.toContain(value),
    title: (value: string) =>
      expect(
        hosts().find((node) => node.props.accessibilityRole === "header")
          ?.children,
      ).toEqual([value]),
    change: async (id: string, value: string) => {
      await act(async () => {
        byId(id).props.onChangeText(value);
      });
      await flush();
    },
    close: async () => {
      await act(async () => {
        tree.unmount();
      });
      queries.clear();
    },
  };
}
