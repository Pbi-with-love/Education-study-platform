import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSocketPool } from "../helpers/fake-socket";

const pool = createFakeSocketPool();
vi.mock("socket.io-client", () => ({ io: () => pool.io() }));

import type { Note, PublicNote } from "@nexus/contracts";
import { setAccessToken } from "../../src/lib/http";
import { disconnectSocket } from "../../src/lib/socket";
import { installAppStub, renderAt } from "../helpers/app";
import { fixtureOtherUser, fixtureUser } from "../helpers/fixtures";
import {
  GROUP_ID,
  installGroupsApp,
  ok,
  renderPath,
} from "../helpers/groups-app";

function makeServerAnswerNote(id: string): Note {
  return {
    id,
    body: "Use a min-heap for Dijkstra.",
    saidAt: "2026-12-20T10:00:00.000Z",
    createdAt: "2026-12-20T10:05:00.000Z",
    contributor: {
      userId: fixtureOtherUser.id,
      displayName: fixtureOtherUser.displayName,
      avatarUrl: null,
    },
    pinnedBy: {
      userId: fixtureUser.id,
      username: fixtureUser.username,
      displayName: fixtureUser.displayName,
      avatarUrl: null,
    },
    question: { body: "How do you keep Dijkstra fast?" },
    group: { id: GROUP_ID, name: "DSA Club" },
    share: "group",
    publicStatus: "none",
    post: null,
  };
}

function makeServerPublicNote(id: string): PublicNote {
  return {
    id,
    body: "Use a min-heap for Dijkstra.",
    saidAt: "2026-12-20T10:00:00.000Z",
    contributor: {
      userId: fixtureOtherUser.id,
      displayName: fixtureOtherUser.displayName,
      avatarUrl: null,
    },
    pinnedBy: {
      userId: fixtureUser.id,
      username: fixtureUser.username,
      displayName: fixtureUser.displayName,
      avatarUrl: null,
    },
  };
}

describe("Note anonymity rule across rendered pages (Spec 041)", () => {
  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    setAccessToken(null);
    disconnectSocket();
  });

  // The server must not send an asker; these extras stand for a leak, and none may reach the page.
  const leakNamed = {
    askedBy: { userId: "u-nia", displayName: "Nia Named" },
    question: {
      body: "How do you keep Dijkstra fast?",
      isAnonymous: false,
      askerName: "Nia Named",
      askerUserId: "u-nia",
    },
  };
  const leakAnonymous = {
    askedBy: null,
    question: {
      body: "How do you keep Dijkstra fast?",
      isAnonymous: true,
      askerName: null,
      askerUserId: fixtureUser.id,
    },
  };

  async function cardFrom(load: () => Promise<() => void>) {
    const restore = await load();
    try {
      await screen.findByText("Use a min-heap for Dijkstra.");
      const card = document.querySelector<HTMLElement>(
        '[data-note-id="note-1"]',
      )!;
      // Radix numbers its menu ids per render.
      return {
        html: card.outerHTML.replace(/ id="radix-[^"]*"/g, ""),
        text: card.textContent ?? "",
      };
    } finally {
      cleanup();
      restore();
      setAccessToken(null);
    }
  }

  const mine = (extra: object) =>
    cardFrom(async () => {
      const stub = installAppStub();
      stub.setRoute("GET", "/api/notes", {
        status: 200,
        body: {
          ok: true,
          notes: [{ ...makeServerAnswerNote("note-1"), ...extra }],
          hasMore: false,
        },
      });
      renderAt("/notes?tab=mine");
      return () => stub.restore();
    });

  const group = (extra: object) =>
    cardFrom(async () => {
      const app = installGroupsApp();
      app.api.setRoute(
        "GET",
        `/api/groups/${GROUP_ID}/notes`,
        ok({
          notes: [{ ...makeServerAnswerNote("note-1"), ...extra }],
          hasMore: false,
        }),
      );
      await renderPath(`/groups/${GROUP_ID}?tab=notes`);
      return () => app.api.restore();
    });

  const open = (extra: object) =>
    cardFrom(async () => {
      const stub = installAppStub();
      stub.setRoute("GET", "/api/notes/public", {
        status: 200,
        body: {
          ok: true,
          notes: [{ ...makeServerPublicNote("note-1"), ...extra }],
          hasMore: false,
        },
      });
      renderAt("/notes?tab=public");
      return () => stub.restore();
    });

  it.each([
    ["My notes (the signed-in pinner asked the anonymous one)", mine],
    ["the group Notes tab", group],
  ])(
    "is identical for an anonymous and a named question on %s",
    async (_name, view) => {
      const anonymous = await view(leakAnonymous);
      const named = await view(leakNamed);
      expect(anonymous.html).toBe(named.html);
      expect(named.text).toContain("Answer to: How do you keep Dijkstra fast?");
      expect(named.text).not.toMatch(/anonymous|asked by|Nia Named/i);
    },
  );

  it("is identical on Public notes, without the question", async () => {
    const anonymous = await open(leakAnonymous);
    const named = await open(leakNamed);
    expect(anonymous.html).toBe(named.html);
    expect(named.text).not.toMatch(
      /Answer to:|Dijkstra fast|anonymous|asked by|Nia Named/i,
    );
  });
});
