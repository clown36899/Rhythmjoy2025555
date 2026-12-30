import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usePracticeRooms } from "./usePracticeRooms";

const read = vi.hoisted(() => vi.fn());
vi.mock("../../lib/cafe24Client", () => ({
  cafe24: { from: () => ({
    select() { return this; },
    eq() { return this; },
    order: read,
  }) },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  read.mockReset();
});

it("distinguishes a failed request from zero matching venues and clears the error on retry", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  read.mockResolvedValueOnce({ error: new Error("offline") })
    .mockResolvedValueOnce({ data: [] });
  const { result, rerender } = renderHook((refresh) => usePracticeRooms("연습실", refresh), {
    initialProps: 0,
  });
  await waitFor(() => expect(result.current.loadFailed).toBe(true));
  rerender(1);
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current).toEqual({ rooms: [], loading: false, loadFailed: false });
  expect(read).toHaveBeenCalledTimes(2);
});

it("ignores a late failure after switching venue categories or leaving the venue tab", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  let rejectFirst!: (reason: Error) => void;
  read.mockReturnValueOnce(new Promise((_, reject) => { rejectFirst = reject; }))
    .mockResolvedValueOnce({ data: [{ id: "bar", images: "[]" }] });
  const { result, rerender } = renderHook((category: string | null) => usePracticeRooms(category, 0), {
    initialProps: "연습실" as string | null,
  });
  rerender("스윙바");
  await waitFor(() => expect(result.current.rooms).toHaveLength(1));
  await act(async () => { rejectFirst(new Error("timeout")); });
  expect(result.current).toEqual({ rooms: [{ id: "bar", images: [] }], loading: false, loadFailed: false });
  rerender(null);
  expect(result.current).toEqual({ rooms: [], loading: false, loadFailed: false });
  expect(read).toHaveBeenCalledTimes(2);
});
