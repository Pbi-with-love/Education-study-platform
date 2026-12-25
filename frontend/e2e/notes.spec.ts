import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { Note, NotesAboutMeResponse, PublicNote } from "@nexus/contracts";
import { GROUP_ID, maya, sam } from "../tests/helpers/groups";
import { fixtureOtherUser, fixtureUser } from "../tests/helpers/fixtures";
import { waitForFiniteAnimations } from "./helpers/animations";
import { installFakeSocketIo } from "./helpers/fake-socket-io";
import { installGroupChatMock } from "./helpers/group-chat";
import { installMockApi } from "./helpers/mock-api";

const SHOTS_DIR = path.resolve(
  process.cwd(),
  "..",
  "artifacts",
  "screenshots",
  "041",
);
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function assertNoOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    scrollWidth,
    `overflow: ${scrollWidth} > ${innerWidth}`,
  ).toBeLessThanOrEqual(innerWidth);
}

async function assertAxeClean(page: Page) {
  await waitForFiniteAnimations(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(
    results.violations,
    results.violations
      .map((v) => `${v.id} (${v.impact}): ${v.help}`)
      .join("\n"),
  ).toEqual([]);
}

async function installNotesMock(page: Page) {
  let myNotes: Note[] = [
    {
      id: "e2e-note-existing",
      body: "Use a priority queue for Dijkstra so extracting the minimum stays O(log V).",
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
      question: { body: "How do you keep Dijkstra fast on sparse graphs?" },
      group: { id: GROUP_ID, name: "DSA Club" },
      share: "private",
      publicStatus: "none",
      post: null,
    },
  ];

  let aboutMeNotes: NotesAboutMeResponse["notes"] = [
    {
      id: "e2e-about-1",
      body: "BFS finds shortest paths in unweighted graphs because it explores by distance.",
      saidAt: "2026-12-21T11:00:00.000Z",
      pinnedBy: {
        userId: maya.userId,
        username: maya.username,
        displayName: maya.displayName,
        avatarUrl: null,
      },
      publicStatus: "asked",
      post: null,
    },
  ];

  let publicNotes: PublicNote[] = [
    {
      id: "e2e-pub-1",
      body: "Always test empty, single-node, and cyclic graphs before submitting.",
      saidAt: "2026-12-19T14:00:00.000Z",
      contributor: {
        userId: sam.userId,
        displayName: sam.displayName,
        avatarUrl: null,
      },
      pinnedBy: {
        userId: maya.userId,
        username: maya.username,
        displayName: maya.displayName,
        avatarUrl: null,
      },
    },
  ];

  await page.route("http://127.0.0.1:4999/api/notes**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method().toUpperCase();
    const p = url.pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        contentType: "application/json",
        headers: {
          "access-control-allow-origin": "http://127.0.0.1:3100",
          "access-control-allow-credentials": "true",
        },
        body: JSON.stringify(body),
      });

    if (method === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "http://127.0.0.1:3100",
          "access-control-allow-credentials": "true",
          "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
          "access-control-allow-headers": "Content-Type,Authorization",
        },
      });
    }

    if (method === "POST" && p === "/api/notes") {
      const body = (req.postDataJSON() ?? {}) as {
        messageId: string;
        share?: "private" | "group";
      };
      const existing = myNotes.find((n) => n.id === `pinned-${body.messageId}`);
      if (existing) {
        return json(200, { ok: true, note: existing });
      }
      const created: Note = {
        id: `pinned-${body.messageId}`,
        body: "Welcome to DSA Club! Ready for tonight?",
        saidAt: "2026-12-23T09:00:00.000Z",
        createdAt: "2026-12-23T09:05:00.000Z",
        contributor: {
          userId: maya.userId,
          displayName: maya.displayName,
          avatarUrl: null,
        },
        pinnedBy: {
          userId: fixtureUser.id,
          username: fixtureUser.username,
          displayName: fixtureUser.displayName,
          avatarUrl: null,
        },
        question: null,
        group: { id: GROUP_ID, name: "DSA Club" },
        share: body.share ?? "private",
        publicStatus: "none",
        post: null,
      };
      myNotes = [created, ...myNotes];
      return json(201, { ok: true, note: created });
    }

    if (method === "GET" && p === "/api/notes") {
      return json(200, { ok: true, notes: myNotes, hasMore: false });
    }

    if (method === "GET" && p === "/api/notes/about-me") {
      return json(200, { ok: true, notes: aboutMeNotes });
    }

    if (method === "GET" && p === "/api/notes/public") {
      return json(200, { ok: true, notes: publicNotes, hasMore: false });
    }

    const patchMatch = p.match(/^\/api\/notes\/([^/]+)$/);
    if (method === "PATCH" && patchMatch) {
      const id = patchMatch[1];
      const payload = (req.postDataJSON() ?? {}) as {
        share?: "private" | "group";
        public?: boolean;
      };
      let updated: Note | null = null;
      myNotes = myNotes.map((n) => {
        if (n.id !== id) return n;
        updated = {
          ...n,
          ...(payload.share ? { share: payload.share } : {}),
          ...(payload.public !== undefined
            ? { publicStatus: payload.public ? "asked" : "none" }
            : {}),
        };
        return updated;
      });
      if (!updated) {
        return json(404, {
          ok: false,
          code: "NOTE_NOT_FOUND",
          message: "Note not found.",
        });
      }
      return json(200, { ok: true, note: updated });
    }

    const consentMatch = p.match(/^\/api\/notes\/([^/]+)\/consent$/);
    if (method === "PUT" && consentMatch) {
      const id = consentMatch[1];
      const payload = (req.postDataJSON() ?? {}) as { agree: boolean };
      const nextStatus = payload.agree ? "agreed" : "declined";
      aboutMeNotes = aboutMeNotes.map((n) =>
        n.id === id ? { ...n, publicStatus: nextStatus } : n,
      );
      if (payload.agree) {
        const item = aboutMeNotes.find((n) => n.id === id);
        if (item && !publicNotes.some((pNote) => pNote.id === id)) {
          publicNotes = [
            {
              id: item.id,
              body: item.body,
              saidAt: item.saidAt,
              contributor: {
                userId: fixtureUser.id,
                displayName: fixtureUser.displayName,
                avatarUrl: null,
              },
              pinnedBy: item.pinnedBy,
            },
            ...publicNotes,
          ];
        }
      } else {
        publicNotes = publicNotes.filter((pNote) => pNote.id !== id);
      }
      return json(200, { ok: true, publicStatus: nextStatus });
    }

    return route.fallback();
  });

  await page.route(
    `http://127.0.0.1:4999/api/groups/${GROUP_ID}/notes**`,
    async (route) => {
      const shared = myNotes.filter((n) => n.share === "group");
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: {
          "access-control-allow-origin": "http://127.0.0.1:3100",
          "access-control-allow-credentials": "true",
        },
        body: JSON.stringify({ ok: true, notes: shared, hasMore: false }),
      });
    },
  );
}

async function login(page: Page) {
  await page.goto("/login");
  await page.getByPlaceholder("you@example.com").fill("alex@example.com");
  await page.getByPlaceholder("Minimum 8 characters").fill("password123");
  await page.getByRole("button", { name: /Sign in/i }).click();
  await expect(page.getByText("Explore the Network")).toBeVisible();
}

test.describe("Spec 041: Notes from good messages", () => {
  test("desktop 1440 & 1024: pin, share, ask, agree, take back by keyboard, axe, overflow & screenshots", async ({
    page,
  }) => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    await installGroupChatMock(page);
    await installNotesMock(page);
    await installFakeSocketIo(page);

    await login(page);

    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    // 1. Go to group chat and pin a message by keyboard, sharing with group
    await page
      .getByRole("button", { name: /^Groups$/i })
      .first()
      .click();
    await page.getByRole("link", { name: /DSA Club/ }).click();
    await expect(
      page.getByText("Welcome to DSA Club! Ready for tonight?"),
    ).toBeVisible();

    const actionsBtn = page
      .getByRole("button", { name: /Actions for message from Maya Chen/i })
      .first();
    await actionsBtn.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("menuitem", { name: "Pin as note" }),
    ).toBeVisible();
    await assertAxeClean(page);
    await page.keyboard.press("Enter");

    const pinDialog = page.getByRole("dialog", { name: "Pin as note" });
    await expect(pinDialog).toBeVisible();
    await expect(
      pinDialog.getByRole("radio", { name: "Only me" }),
    ).toBeChecked();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "pin-1440.png"),
      animations: "disabled",
    });

    await pinDialog.getByRole("radio", { name: "My group DSA Club" }).click();
    await pinDialog.getByRole("button", { name: "Pin" }).click();
    await expect(pinDialog).toBeHidden();
    await expect(page.getByText("Pinned.")).toBeVisible();
    const openNotes = await page
      .getByRole("button", { name: "Open notes" })
      .boundingBox();
    expect(openNotes?.height).toBeGreaterThanOrEqual(44);

    // 2. Check Group Notes tab beside About at 1440 & 1024
    await page.getByRole("tab", { name: "Notes" }).click();
    await expect(
      page.getByText(`Pinned by ${fixtureUser.displayName}`),
    ).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "group-notes-1440.png"),
      animations: "disabled",
    });

    await page.setViewportSize({ width: 1024, height: 768 });
    await assertNoOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "group-notes-1024.png"),
      animations: "disabled",
    });

    // 3. Open /notes from Sidebar at 1440
    await page.setViewportSize({ width: 1440, height: 900 });
    await page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("button", { name: "Notes" })
      .click();
    await expect(
      page.getByRole("heading", { level: 2, name: "Notes" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Answer to: How do you keep Dijkstra fast on sparse graphs?",
      ),
    ).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "my-notes-1440.png"),
      animations: "disabled",
    });

    // Ask to make public from menu
    const existingCard = page.locator('[data-note-id="e2e-note-existing"]');
    await existingCard
      .getByRole("button", { name: /Actions for note/i })
      .click();
    await page.getByRole("menuitem", { name: "Make public" }).click();
    const askDialog = page.getByRole("dialog", { name: "Make public" });
    await expect(askDialog).toBeVisible();
    await assertAxeClean(page);
    await askDialog.getByRole("button", { name: "Make public" }).click();
    await expect(
      existingCard.getByText(
        `Waiting for ${fixtureOtherUser.displayName} to agree`,
      ),
    ).toBeVisible();

    // 4. Switch to About me tab, Agree via dialog, then Take back
    await page.getByRole("tab", { name: "About me" }).click();
    await expect(
      page.getByText(
        "BFS finds shortest paths in unweighted graphs because it explores by distance.",
      ),
    ).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);

    await page.getByRole("button", { name: "Agree" }).click();
    const consentDialog = page.getByRole("dialog", {
      name: "Make your words public?",
    });
    await expect(consentDialog).toBeVisible();
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "about-me-1440.png"),
      animations: "disabled",
    });
    await consentDialog.getByRole("button", { name: "Agree" }).click();
    await expect(page.getByRole("button", { name: "Take back" })).toBeVisible();

    // 5. Switch to Public tab, verify newly agreed note appears, then Take back
    await page.getByRole("tab", { name: "Public" }).click();
    await expect(
      page.getByText(
        "Always test empty, single-node, and cyclic graphs before submitting.",
      ),
    ).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "public-1440.png"),
      animations: "disabled",
    });

    const ownPubCard = page.locator('[data-note-id="e2e-about-1"]');
    await ownPubCard.getByRole("button", { name: /Actions for note/i }).click();
    await page.getByRole("menuitem", { name: "Take back" }).click();
    await expect(ownPubCard).toHaveCount(0);
    await expect(page.locator('body')).not.toBeFocused();

    // 6. 1024 Notes screenshot
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.getByRole("tab", { name: "My notes" }).click();
    await assertNoOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "notes-1024.png"),
      animations: "disabled",
    });

    expect(consoleErrors).toEqual([]);
  });

  test("mobile 375: Profile -> Notes, tabs, group Notes tab, Pin dialog, axe, overflow & screenshots", async ({
    page,
  }) => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    await page.setViewportSize({ width: 375, height: 812 });
    await installMockApi(page);
    await installGroupChatMock(page);
    await installNotesMock(page);
    await installFakeSocketIo(page);

    await login(page);

    // Reach Notes from Profile on mobile
    await page
      .getByRole("navigation", { name: "Mobile navigation" })
      .getByRole("button", { name: "Profile" })
      .click();
    await page.getByRole("main").getByRole("button", { name: "Notes" }).click();
    await expect(
      page.getByRole("heading", { level: 2, name: "Notes" }),
    ).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "notes-375.png"),
      animations: "disabled",
    });

    // Open group at 375 -> Pin dialog + Notes tab
    await page
      .getByRole("navigation", { name: "Mobile navigation" })
      .getByRole("button", { name: "Groups" })
      .click();
    await page.getByRole("link", { name: /DSA Club/ }).click();
    await expect(page.getByRole("tab", { name: "Notes" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "About" })).toBeVisible();

    await page
      .getByRole("button", { name: /Actions for message from Maya Chen/i })
      .first()
      .click();
    await page.getByRole("menuitem", { name: "Pin as note" }).click();
    const pinDialog = page.getByRole("dialog", { name: "Pin as note" });
    await expect(pinDialog).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "pin-375.png"),
      animations: "disabled",
    });
    await pinDialog.getByRole("radio", { name: "My group DSA Club" }).click();
    await pinDialog.getByRole("button", { name: "Pin" }).click();
    await expect(pinDialog).toBeHidden();

    await page.getByRole("tab", { name: "Notes" }).click();
    await expect(
      page.getByText(`Pinned by ${fixtureUser.displayName}`),
    ).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "group-notes-375.png"),
      animations: "disabled",
    });
  });

  test("mobile 375: ask, agree, take back, menus and dialogs", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installMockApi(page);
    await installNotesMock(page);
    await installFakeSocketIo(page);
    await login(page);
    await page.goto("/notes");
    const card = page.locator('[data-note-id="e2e-note-existing"]');
    const menuButton = card.getByRole("button", { name: /Actions for note/i });

    await menuButton.click();
    await expect(
      page.getByRole("menuitem", { name: "Make public" }),
    ).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.getByRole("menuitem", { name: "Delete note" }).click();
    const deleteDialog = page.getByRole("dialog", {
      name: "Delete this note?",
    });
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.keyboard.press("Escape");
    await expect(deleteDialog).toBeHidden();
    await expect(menuButton).toBeFocused();

    await menuButton.click();
    await page.getByRole("menuitem", { name: "Make public" }).click();
    const askDialog = page.getByRole("dialog", { name: "Make public" });
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await askDialog.getByRole("button", { name: "Make public" }).click();
    await expect(
      card.getByText(`Waiting for ${fixtureOtherUser.displayName} to agree`),
    ).toBeVisible();

    await page.getByRole("tab", { name: "About me" }).click();
    await page.getByRole("button", { name: "Agree" }).click();
    const consentDialog = page.getByRole("dialog", {
      name: "Make your words public?",
    });
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "about-me-375.png"),
      animations: "disabled",
    });
    await consentDialog.getByRole("button", { name: "Agree" }).click();
    await page.getByRole("button", { name: "Take back" }).click();
    await expect(
      page.getByRole("button", { name: "Agree after all" }),
    ).toBeFocused();
    await assertAxeClean(page);

    await page.getByRole("tab", { name: "Public" }).click();
    const publicCard = page.locator('[data-note-id="e2e-pub-1"]');
    await publicCard.getByRole("button", { name: /Actions for note/i }).click();
    await assertAxeClean(page);
    await page.getByRole("menuitem", { name: "Report" }).click();
    await expect(
      page.getByRole("dialog", { name: "Report this note" }),
    ).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, "report-375.png"),
      animations: "disabled",
    });
  });

  for (const state of ["empty", "failed"] as const) {
    test(`375: ${state} states are clean on every list`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await installMockApi(page);
      await installGroupChatMock(page);
      await installNotesMock(page);
      await installFakeSocketIo(page);
      await page.route(/:4999\/api\/(groups\/[^/]+\/)?notes/, (route) =>
        route.fulfill({
          status: state === "empty" ? 200 : 500,
          contentType: "application/json",
          headers: {
            "access-control-allow-origin": "http://127.0.0.1:3100",
            "access-control-allow-credentials": "true",
          },
          body: JSON.stringify(
            state === "empty"
              ? { ok: true, notes: [], hasMore: false }
              : { ok: false, code: "INTERNAL", message: "Boom" },
          ),
        }),
      );
      await login(page);

      const lists = [
        ["/notes", /No notes yet/],
        ["/notes?tab=about-me", /Nobody asked/],
        ["/notes?tab=public", /No public notes yet/],
        [`/groups/${GROUP_ID}?tab=notes`, /No shared notes yet/],
      ] as const;
      for (const [url, emptyText] of lists) {
        await page.goto(url);
        await expect(
          state === "empty"
            ? page.getByText(emptyText)
            : page.getByRole("button", { name: "Try again" }),
        ).toBeVisible();
        await assertNoOverflow(page);
        await assertAxeClean(page);
      }
    });
  }
});
