import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSocketPool } from "../helpers/fake-socket";

const pool = createFakeSocketPool();
vi.mock("socket.io-client", () => ({ io: () => pool.io() }));

import type { Note, NotesAboutMeResponse, PublicNote } from "@nexus/contracts";
import { setAccessToken } from "../../src/lib/http";
import { disconnectSocket } from "../../src/lib/socket";
import {
  answerJoin,
  installAppStub,
  makeQuestion,
  renderAt,
  ROOM_PATH,
} from "../helpers/app";
import { enterThroughPreview } from "../helpers/entry";
import { fixtureOtherUser, fixtureUser } from "../helpers/fixtures";
import { held } from "../helpers/groups-app";
import { mockMedia } from "../helpers/media";
import {
  emitNotificationNew,
  makeNotification,
  waitForNotificationSocket,
} from "../helpers/notifications";

const person = (u: typeof fixtureUser) => ({
  userId: u.id,
  username: u.username,
  displayName: u.displayName,
  avatarUrl: null,
});

function note(overrides: Partial<Note> = {}): Note {
  return {
    id: "n1",
    body: "Check loop invariants.",
    saidAt: "2026-12-20T10:00:00.000Z",
    createdAt: "2026-12-20T10:05:00.000Z",
    contributor: {
      userId: fixtureOtherUser.id,
      displayName: "Priya",
      avatarUrl: null,
    },
    pinnedBy: person(fixtureUser),
    question: null,
    group: { id: "group-1", name: "DSA Club" },
    share: "private",
    publicStatus: "none",
    post: null,
    ...overrides,
  };
}

function about(
  publicStatus: "asked" | "agreed" | "declined",
): NotesAboutMeResponse["notes"][number] {
  return {
    id: "a1",
    body: "My explanation.",
    saidAt: "2026-12-21T10:00:00.000Z",
    pinnedBy: person(fixtureOtherUser as typeof fixtureUser),
    publicStatus,
    post: null,
  };
}

function pub(id: string, own: boolean): PublicNote {
  return {
    id,
    body: `Public ${id}`,
    saidAt: "2026-12-19T08:00:00.000Z",
    contributor: {
      userId: own ? fixtureUser.id : fixtureOtherUser.id,
      displayName: own ? fixtureUser.displayName : "Priya",
      avatarUrl: null,
    },
    pinnedBy: person(fixtureOtherUser as typeof fixtureUser),
  };
}

const list = (notes: unknown[]) => ({
  status: 200,
  body: { ok: true, notes, hasMore: false },
});
const lost = () => Promise.reject(new TypeError("Failed to fetch"));
const card = (id: string) =>
  document.querySelector<HTMLElement>(`[data-note-id="${id}"]`)!;

let stub: ReturnType<typeof installAppStub>;
beforeEach(() => {
  pool.reset();
  window.localStorage.clear();
  stub = installAppStub();
});
afterEach(() => {
  cleanup();
  setAccessToken(null);
  disconnectSocket();
  stub.restore();
});

/** Leaves the tab and comes back with that GET held, so an older answer is in flight. */
async function holdRefetch(
  user: ReturnType<typeof userEvent.setup>,
  path: string,
  tab: string,
  other: string,
  current: () => unknown[],
) {
  const stale = current();
  const gate = held(list(stale));
  let holdNext = false;
  stub.setRoute("GET", path, () => {
    if (!holdNext) return list(current());
    holdNext = false;
    return gate.promise;
  });
  await user.click(screen.getByRole("tab", { name: other }));
  holdNext = true;
  await user.click(screen.getByRole("tab", { name: tab }));
  return gate;
}

async function menu(
  user: ReturnType<typeof userEvent.setup>,
  id: string,
  item: string,
) {
  await user.click(
    within(card(id)).getByRole("button", { name: /Actions for note/i }),
  );
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

describe("A2: an older GET or a lost answer never leaves an assumed state", () => {
  it("My notes share: held GET, then a lost response", async () => {
    const user = userEvent.setup();
    let server = [note()];
    stub.setRoute("GET", "/api/notes", () => list(server));
    stub.setRoute("GET", "/api/notes/public", list([]));
    stub.setRoute("PATCH", "/api/notes/n1", () => {
      server = [note({ share: "group" })];
      return { status: 200, body: { ok: true, note: server[0] } };
    });

    renderAt("/notes");
    await screen.findByText("Check loop invariants.");
    const gate = await holdRefetch(
      user,
      "/api/notes",
      "My notes",
      "Public",
      () => server,
    );
    await menu(user, "n1", "Share with DSA Club");
    await gate.release();
    await user.click(
      within(card("n1")).getByRole("button", { name: /Actions for note/i }),
    );
    expect(
      await screen.findByRole("menuitem", { name: "Only for me" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");

    stub.setRoute("PATCH", "/api/notes/n1", () => {
      server = [note({ share: "private" })];
      return lost();
    });
    await menu(user, "n1", "Only for me");
    expect(await within(card("n1")).findByRole("alert")).toBeInTheDocument();
    await user.click(
      within(card("n1")).getByRole("button", { name: /Actions for note/i }),
    );
    expect(
      await screen.findByRole("menuitem", { name: "Share with DSA Club" }),
    ).toBeInTheDocument();
  });

  it.each([
    ["held GET", false],
    ["lost response", true],
  ])("My notes delete: %s", async (_name, isLost) => {
    const user = userEvent.setup();
    let server = [note()];
    stub.setRoute("GET", "/api/notes", () => list(server));
    stub.setRoute("GET", "/api/notes/public", list([]));
    stub.setRoute("DELETE", "/api/notes/n1", () => {
      server = [];
      return isLost ? lost() : { status: 200, body: { ok: true } };
    });

    renderAt("/notes");
    await screen.findByText("Check loop invariants.");
    const gate = isLost
      ? null
      : await holdRefetch(
          user,
          "/api/notes",
          "My notes",
          "Public",
          () => server,
        );
    await menu(user, "n1", "Delete note");
    const dialog = await screen.findByRole("dialog", {
      name: "Delete this note?",
    });
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await gate?.release();
    await waitFor(() =>
      expect(screen.queryByText("Check loop invariants.")).toBeNull(),
    );
  });

  it.each([
    ["held GET", false],
    ["lost response", true],
  ])("Public take back: %s", async (_name, isLost) => {
    const user = userEvent.setup();
    let server = [pub("p-own", true)];
    stub.setRoute("GET", "/api/notes/public", () => list(server));
    stub.setRoute("GET", "/api/notes", list([]));
    stub.setRoute("PUT", "/api/notes/p-own/consent", () => {
      server = [];
      return isLost
        ? lost()
        : { status: 200, body: { ok: true, publicStatus: "declined" } };
    });

    renderAt("/notes?tab=public");
    await screen.findByText("Public p-own");
    const gate = isLost
      ? null
      : await holdRefetch(
          user,
          "/api/notes/public",
          "Public",
          "My notes",
          () => server,
        );
    await menu(user, "p-own", "Take back");
    await gate?.release();
    await waitFor(() => expect(screen.queryByText("Public p-own")).toBeNull());
  });
});

describe("A6 and A8: live request and focus after No / Take back", () => {
  it("loads About me again on note_public_asked", async () => {
    let gets = 0;
    stub.setRoute("GET", "/api/notes/about-me", () => {
      gets += 1;
      return list(gets === 1 ? [] : [about("asked")]);
    });
    renderAt("/notes?tab=about-me");
    await screen.findByText("Nobody asked to make your words public.");
    await emitNotificationNew(
      await waitForNotificationSocket(pool),
      makeNotification({ type: "note_public_asked", noteId: "a1" }),
      1,
    );
    expect(await screen.findByText("My explanation.")).toBeInTheDocument();
  });

  it('moves focus to "Agree after all" after No and after Take back', async () => {
    const user = userEvent.setup();
    let status: "asked" | "agreed" | "declined" = "asked";
    stub.setRoute("GET", "/api/notes/about-me", () => list([about(status)]));
    stub.setRoute("PUT", "/api/notes/a1/consent", (req) => {
      status = (req.jsonBody as { agree: boolean }).agree
        ? "agreed"
        : "declined";
      return { status: 200, body: { ok: true, publicStatus: status } };
    });
    renderAt("/notes?tab=about-me");

    await user.click(await screen.findByRole("button", { name: "No" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Agree after all" }),
      ).toHaveFocus(),
    );

    await user.click(screen.getByRole("button", { name: "Agree after all" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Make your words public?",
    });
    await user.click(within(dialog).getByRole("button", { name: "Agree" }));
    await user.click(await screen.findByRole("button", { name: "Take back" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Agree after all" }),
      ).toHaveFocus(),
    );
  });

  it("keeps focus in the Public list, or on the empty text, after Take back", async () => {
    const user = userEvent.setup();
    let server = [
      pub("p-own", true),
      pub("p-other", false),
      pub("p-own2", true),
    ];
    stub.setRoute("GET", "/api/notes/public", () => list(server));
    for (const id of ["p-own", "p-own2"]) {
      stub.setRoute("PUT", `/api/notes/${id}/consent`, () => {
        server = server.filter((n) => n.id !== id);
        return { status: 200, body: { ok: true, publicStatus: "declined" } };
      });
    }
    renderAt("/notes?tab=public");
    await screen.findByText("Public p-own");

    await menu(user, "p-own", "Take back");
    await waitFor(() => expect(card("p-own")).toBeNull());
    await waitFor(() =>
      expect(
        within(card("p-other")).getByRole("button", { name: /Actions/i }),
      ).toHaveFocus(),
    );

    server = server.filter((n) => n.id !== "p-other");
    await user.click(screen.getByRole("tab", { name: "My notes" }));
    await user.click(screen.getByRole("tab", { name: "Public" }));
    await waitFor(() => expect(card("p-other")).toBeNull());
    await menu(user, "p-own2", "Take back");
    const empty = await screen.findByText("No public notes yet.");
    await waitFor(() => expect(document.activeElement).toContainElement(empty));
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("C: consent cases", () => {
  it("sends one request on a double click on No and shows INVALID_STATE at the note", async () => {
    const user = userEvent.setup();
    const gate = held({
      status: 409,
      body: { ok: false, code: "INVALID_STATE", message: "Invalid state." },
    });
    let puts = 0;
    stub.setRoute("GET", "/api/notes/about-me", list([about("asked")]));
    stub.setRoute("PUT", "/api/notes/a1/consent", () => {
      puts += 1;
      return gate.promise;
    });
    renderAt("/notes?tab=about-me");

    await user.dblClick(await screen.findByRole("button", { name: "No" }));
    await act(() => gate.release());
    expect(
      await within(card("a1")).findByRole("alert"),
    ).not.toBeEmptyDOMElement();
    expect(puts).toBe(1);
  });
});

describe("A1: the menu of an accepted answer", () => {
  it("lets its author delete it instead of closing the confirm dialog at once", async () => {
    const user = userEvent.setup();
    const media = mockMedia();
    try {
      renderAt(ROOM_PATH);
      await enterThroughPreview(user);
      await answerJoin(pool.room, {
        phase: "DISCUSSION",
        questions: [
          makeQuestion("q1", {
            answerCount: 1,
            acceptedAnswer: {
              messageId: "ans-1",
              body: "Accepted text.",
              createdAt: "2026-12-20T10:02:00.000Z",
              senderUserId: fixtureUser.id,
              senderName: fixtureUser.displayName,
              senderAvatarUrl: null,
            },
          }),
        ],
      });
      await user.click(screen.getByRole("tab", { name: /Questions/i }));
      await user.click(
        await screen.findByRole("button", { name: /1 answer/i }),
      );
      const answer = document.querySelector<HTMLElement>(
        '[data-answer-id="ans-1"]',
      )!;
      await user.click(
        within(answer).getByRole("button", { name: /Actions for answer/i }),
      );
      await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Delete this message for everyone?",
      });
      await user.click(within(dialog).getByRole("button", { name: "Delete" }));
      expect(pool.room.pendingAcks.map((p) => p.event)).toContain(
        "message:delete",
      );
    } finally {
      media.restore();
    }
  });
});
