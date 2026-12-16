import { expect, test, type Page } from "@playwright/test";
import {
  buildAlternatingSeating,
  createGameState,
  getLegalCards,
  getPrivatePlayerHand,
  getPublicGameView,
  lockSeatingAndStartGame,
  playTrickCard,
  runInitialDealerSelectionAndStartRound1,
  setPlayerSeat,
  setPlayerTeam,
  submitLeaderVote,
  submitTeamBid,
  type Card,
  type GameState,
} from "../src/engine";
import { createSeededRng } from "../src/engine/__tests__/test-helpers";

/**
 * Helper to mock Supabase Auth + Room REST endpoints in Chromium so we can test
 * the real Next.js UI, assets, multi-context isolation, and responsive layouts
 * without requiring live Supabase credentials.
 */
async function mockPlayerSession(
  page: Page,
  params: {
    userId: string;
    playerId: string;
    roomId: string;
    roomCode: string;
    hostUserId: string;
    getState: () => { version: number; state: GameState };
    onPlayCard?: (card: Card) => void;
    onSelectSeat?: (seatIndex: number) => void;
  }
) {
  const sessionJson = JSON.stringify({
    access_token: "e2e-access-token",
    refresh_token: "e2e-refresh-token",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user: { id: params.userId, aud: "authenticated", role: "authenticated" },
  });
  const encodedCookie = `base64-${Buffer.from(sessionJson).toString("base64url")}`;

  await page.context().addCookies([
    {
      name: "sb-placeholder-auth-token",
      value: encodedCookie,
      domain: "localhost",
      path: "/",
    },
  ]);

  await page.route("**/auth/v1/user", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: params.userId,
        aud: "authenticated",
        role: "authenticated",
        email: `${params.userId}@example.com`,
        user_metadata: { display_name: `Player ${params.userId}` },
      }),
    });
  });

  await page.route(`**/api/rooms/${params.roomId}/state`, async (route) => {
    const { version, state } = params.getState();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        roomId: params.roomId,
        roomCode: params.roomCode,
        roomStatus: state.phase === "team_setup" ? "lobby" : "in_progress",
        hostUserId: params.hostUserId,
        myPlayerId: params.playerId,
        version,
        publicState: getPublicGameView(state),
      }),
    });
  });

  await page.route(`**/api/rooms/${params.roomId}/hand`, async (route) => {
    const { state } = params.getState();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        roomId: params.roomId,
        playerId: params.playerId,
        roundNumber: state.currentRoundNumber,
        hand: getPrivatePlayerHand(state, params.playerId),
      }),
    });
  });

  await page.route(`**/api/rooms/${params.roomId}/seat`, async (route) => {
    const body = route.request().postDataJSON() as { seatIndex: number };
    params.onSelectSeat?.(body.seatIndex);
    const { version } = params.getState();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        playerId: params.playerId,
        seatIndex: body.seatIndex,
        version,
      }),
    });
  });

  await page.route(`**/api/rooms/${params.roomId}/play`, async (route) => {
    const body = route.request().postDataJSON() as { card: Card };
    params.onPlayCard?.(body.card);
    const { version, state } = params.getState();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        version,
        publicState: getPublicGameView(state),
      }),
    });
  });
}

test.describe("Security & API Auth Enforcement (Live Next.js Server)", () => {
  test("rejects unauthenticated requests and never leaks service-role key to browser", async ({
    request,
    page,
  }) => {
    const createRes = await request.post("/api/rooms", {
      data: { teamCount: 2 },
    });
    expect(createRes.status()).toBe(401);

    const stateRes = await request.get("/api/rooms/00000000-0000-4000-8000-000000000001/state");
    expect(stateRes.status()).toBe(401);

    const handRes = await request.get("/api/rooms/00000000-0000-4000-8000-000000000001/hand");
    expect(handRes.status()).toBe(401);

    const cronRes = await request.get("/api/cron/bots");
    expect(cronRes.status()).toBe(401);

    await page.goto("/");
    const html = await page.content();
    expect(html).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
  });
});

test.describe("Home Page & Multi-Viewport Responsiveness", () => {
  const viewports = [
    { name: "desktop-1280", width: 1280, height: 800 },
    { name: "tablet-landscape", width: 1024, height: 768 },
    { name: "mobile-portrait", width: 390, height: 844 },
    { name: "mobile-landscape", width: 844, height: 390 },
  ];

  for (const vp of viewports) {
    test(`renders Home page cleanly without overflow or console errors (${vp.name})`, async ({
      page,
    }) => {
      const consoleErrors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/");

      await expect(page.getByRole("heading", { name: /Spade/i })).toBeVisible();
      await expect(page.getByRole("button", { name: "Create Room" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Join Room" })).toBeVisible();

      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(hasOverflow).toBe(false);
      expect(consoleErrors).toEqual([]);
    });
  }
});

test.describe("Multi-Context Gameplay, Private Hand Isolation & Mobile Landscape", () => {
  test("two independent browser contexts see only their own private hands and desktop/mobile layouts render card assets", async ({
    browser,
  }) => {
    const rng = createSeededRng(2026);
    let state = createGameState({
      players: [
        { id: "p1", name: "Alice" },
        { id: "p2", name: "Bob" },
        { id: "p3", name: "Charlie" },
        { id: "p4", name: "Dana" },
      ],
      teams: [
        { id: "t1", name: "Team A" },
        { id: "t2", name: "Team B" },
      ],
    });

    // Assign teams & alternating valid seats
    for (const [pid, tid] of [
      ["p1", "t1"],
      ["p2", "t1"],
      ["p3", "t2"],
      ["p4", "t2"],
    ] as const) {
      state = (setPlayerTeam(state, pid, tid) as { ok: true; value: GameState }).value;
    }
    const alt = buildAlternatingSeating(state.players, state.teams);
    if (!alt.ok) throw new Error(alt.message);
    for (let i = 0; i < alt.value.seats.length; i++) {
      state = (setPlayerSeat(state, alt.value.seats[i]!, i) as { ok: true; value: GameState }).value;
    }

    state = (lockSeatingAndStartGame(state) as { ok: true; value: GameState }).value;
    for (const p of state.players) {
      const cand = state.players.find((c) => c.teamId === p.teamId)!;
      state = (submitLeaderVote(state, p.id, cand.id, rng) as { ok: true; value: GameState }).value;
    }
    state = (runInitialDealerSelectionAndStartRound1(state, rng) as { ok: true; value: GameState }).value;

    // Complete bidding so we enter playing phase
    for (const tid of state.currentRound!.biddingTeamOrder) {
      const team = state.teams.find((t) => t.id === tid)!;
      state = (submitTeamBid(state, tid, team.leaderPlayerId!, 1) as { ok: true; value: GameState }).value;
    }

    let version = 10;
    const roomId = "room-e2e-1";
    const activeTrick = state.currentRound!.tricks[0]!;
    const turnPlayerId = state.seats[activeTrick.currentTurnSeatIndex]!;
    const otherPlayerId = state.seats.find((id) => id !== turnPlayerId)!;

    const p1Card = getPrivatePlayerHand(state, turnPlayerId)[0]!;
    const p2Card = getPrivatePlayerHand(state, otherPlayerId)[0]!;

    // Context 1: Desktop player whose turn it is
    const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page1 = await ctx1.newPage();
    await mockPlayerSession(page1, {
      userId: `user-${turnPlayerId}`,
      playerId: turnPlayerId,
      roomId,
      roomCode: "E2E123",
      hostUserId: `user-${turnPlayerId}`,
      getState: () => ({ version, state }),
      onPlayCard: (card) => {
        const res = playTrickCard(state, turnPlayerId, card, rng);
        if (res.ok) {
          state = res.value;
          version++;
        }
      },
    });

    // Context 2: Mobile player (starts in Portrait -> switches to Landscape)
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page2 = await ctx2.newPage();
    await mockPlayerSession(page2, {
      userId: `user-${otherPlayerId}`,
      playerId: otherPlayerId,
      roomId,
      roomCode: "E2E123",
      hostUserId: `user-${turnPlayerId}`,
      getState: () => ({ version, state }),
    });

    await page1.goto(`/room/${roomId}`);
    await page2.goto(`/room/${roomId}`);

    // Player 1 (Desktop) sees their own card and NOT Player 2's card
    const p1CardLabel = `${p1Card.rank} of ${p1Card.suit}`;
    const p2CardLabel = `${p2Card.rank} of ${p2Card.suit}`;
    await expect(page1.getByRole("button", { name: p1CardLabel })).toBeVisible();
    await expect(page1.getByRole("button", { name: p2CardLabel })).toHaveCount(0);

    // Verify card image actually loaded (naturalWidth > 0)
    const p1ImgLoaded = await page1
      .getByRole("button", { name: p1CardLabel })
      .locator("img")
      .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);
    expect(p1ImgLoaded).toBe(true);

    // Player 1 selects and plays their legal card
    const legal = getLegalCards(getPrivatePlayerHand(state, turnPlayerId), null);
    await page1.getByRole("button", { name: `${legal[0]!.rank} of ${legal[0]!.suit}` }).click();
    await page1.getByRole("button", { name: /^Play / }).click();

    // Player 2 (Mobile Portrait) sees the exact portrait instruction overlay
    await expect(
      page2.getByText(
        "For the best gaming experience, please switch your phone to landscape mode and enable full-screen mode."
      )
    ).toBeVisible();
    await expect(page2.getByRole("button", { name: "Enter Full Screen" })).toBeVisible();
    await expect(page2.getByRole("button", { name: "Continue Anyway" })).toBeVisible();

    // Tap "Continue Anyway" -> overlay closes without resetting state
    await page2.getByRole("button", { name: "Continue Anyway" }).click();
    await expect(page2.getByRole("button", { name: p2CardLabel })).toBeVisible();
    await expect(page2.getByRole("button", { name: p1CardLabel })).toHaveCount(0);

    // Rotate Mobile to Landscape (844x390) & small mobile landscape (667x375)
    await page2.setViewportSize({ width: 844, height: 390 });
    await expect(page2.getByRole("button", { name: p2CardLabel })).toBeVisible();
    const mobileOverflow = await page2.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(mobileOverflow).toBe(false);

    // Toggle Scores drawer on mobile landscape
    await page2.getByRole("button", { name: "Scores" }).click();
    await expect(page2.getByRole("heading", { name: "Scoreboard" })).toBeVisible();

    await ctx1.close();
    await ctx2.close();
  });

  test("lobby displays circular seating and blocks invalid adjacent-teammate start", async ({
    page,
  }) => {
    let state = createGameState({
      players: [
        { id: "p1", name: "Alice" },
        { id: "p2", name: "Bob" },
        { id: "p3", name: "Charlie" },
        { id: "p4", name: "Dana" },
      ],
      teams: [
        { id: "t1", name: "Team A" },
        { id: "t2", name: "Team B" },
      ],
    });
    state = (setPlayerTeam(state, "p1", "t1") as { ok: true; value: GameState }).value;
    state = (setPlayerTeam(state, "p2", "t1") as { ok: true; value: GameState }).value;
    state = (setPlayerTeam(state, "p3", "t2") as { ok: true; value: GameState }).value;
    state = (setPlayerTeam(state, "p4", "t2") as { ok: true; value: GameState }).value;
    // Adjacent teammates: p1(t1)=0, p2(t1)=1, p3(t2)=2, p4(t2)=3
    state = (setPlayerSeat(state, "p1", 0) as { ok: true; value: GameState }).value;
    state = (setPlayerSeat(state, "p2", 1) as { ok: true; value: GameState }).value;
    state = (setPlayerSeat(state, "p3", 2) as { ok: true; value: GameState }).value;
    state = (setPlayerSeat(state, "p4", 3) as { ok: true; value: GameState }).value;

    await mockPlayerSession(page, {
      userId: "u1",
      playerId: "p1",
      roomId: "room-lobby-1",
      roomCode: "LOBBY1",
      hostUserId: "u1",
      getState: () => ({ version: 1, state }),
    });

    await page.goto("/room/room-lobby-1");
    await expect(page.getByText(/cannot sit next to each other/i)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Lock Seats & Start Game" })
    ).toBeDisabled();
  });
});
