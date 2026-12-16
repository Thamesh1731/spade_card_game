
---
name: card-game-engine
description: Complete specification for developing the custom multiplayer team-based trick-taking card game. Use when implementing or modifying game rules, team management, leader elections, dealing, bidding, trick resolution, scoring, multiplayer, database, UI, or testing.
---

# Card Game Engine — Project Skill

## 1. Project Overview

Build a real-time, online multiplayer team-based trick-taking card game.

The game is played by 2 to 5 teams. Players from different teams sit alternately around a virtual card table. Each team elects a leader who declares the team's collective bid for each round.

The game consists of 13 rounds. The number of cards dealt to each player increases from 1 in Round 1 to 13 in Round 13.

Spades are always trump. Teams earn or lose points according to their declared bids and the number of tricks they win.

The objective is to achieve the highest cumulative score after all 13 rounds.

This is a custom card game. Do not silently replace its mechanics with the rules of Spades, Call Break, Oh Hell, or another existing card game.

## 2. Technology Stack and Architecture

Use the following technology stack:

### Frontend
- React
- Next.js
- TypeScript
- Tailwind CSS

### Backend and database
- Supabase Authentication
- Supabase PostgreSQL
- Supabase Realtime
- Next.js Route Handlers or another trusted server-side game service for authoritative game operations.

### Hosting
- Vercel for the Next.js application.
- Supabase for authentication, database and realtime functionality.

### Architecture requirements

Separate the application into these logical areas:

1. Frontend and user interface.
2. Room and player management.
3. Team management and leader election.
4. Server-side game engine.
5. Database and game-state persistence.
6. Realtime synchronization.

The game engine must be independent of UI components.

Implement the game rules as reusable and testable TypeScript functions.

All authoritative game operations must be performed on the server.

The frontend must never independently determine:
- Which cards are dealt.
- Which player receives which card.
- Whether a bid is valid.
- Whether a player can play a particular card.
- Which player wins a trick.
- How many tricks a team has won.
- The score awarded to a team.
- The final winning team.

The server is the single source of truth for game state.

Use Supabase Realtime to communicate accepted state changes to connected players. Realtime messages must not become a way for clients to bypass server-side validation.

## 3. Game Configuration

The game supports:

- Minimum: 2 teams.
- Maximum: 5 teams.
- All teams must have equal numbers of players.
- There is no Joker.
- Each standard deck contains exactly 52 cards.
- Multiple standard decks may be used when the round requires them.

The game has exactly 13 rounds.

For Round N:
- Every player receives N cards.
- The round contains N tricks.
- Every player plays one card in each trick.
- Each player's hand is exhausted by the end of the round.

Do not introduce extra rounds, bonus cards, Joker cards or additional game modes without explicit approval.

## 4. Team Formation and Seating Arrangement

Players are divided into 2–5 teams.

All teams must have equal player counts.

Players must be seated in a repeating team order around the table. Members of the same team must not be seated consecutively when other teams are available.

Examples:

2 teams:
A, B, A, B, A, B

3 teams:
A, B, C, A, B, C

4 teams:
A, B, C, D, A, B, C, D

5 teams:
A, B, C, D, E, A, B, C, D, E

Continue the same repeating pattern until every player has a seat.

The seating order determines the clockwise order of play.

Do not use arbitrary player ordering after the game begins. Maintain a consistent seat index for every player.

## 5. Team Leader Election

Every team must elect one leader before the first round begins.

Election procedure:

1. Every player votes for one member of their own team.
2. Each player gets one vote.
3. The player receiving the highest number of votes becomes the team leader.
4. If multiple players receive the highest number of votes, randomly select one of those tied players.
5. The tie-breaking selection must be performed on the server.
6. The elected leader remains the team's leader throughout the entire game.

The team leader has one special responsibility:

The leader declares the combined bid for the entire team at the beginning of each round.

The leader is also a normal player and must participate in card playing.

A leader does not receive additional cards, additional tricks or special scoring privileges.

Do not elect a new leader every round.

Do not allow the frontend to decide the result of a tied election.

## 6. Initial Dealer Selection

A dealer must be selected before the first round.

Dealer selection procedure:

1. All players draw one card from a single standard 52-card deck.
2. Jacks, Queens and Kings are invalid for dealer selection.
3. Number cards from 2 to 10 and Ace are valid.
4. Ace is the highest valid rank.
5. The player with the highest valid card becomes the first dealer.
6. If multiple players tie for the highest valid rank, only those tied players draw again.
7. Repeat the tie-breaking draw until one player is selected.

The valid ranking for this selection is:

A > 10 > 9 > 8 > 7 > 6 > 5 > 4 > 3 > 2

Suit does not determine the winner of dealer selection.

The dealer-selection process is separate from the actual game rounds.

## 7. Deck Management

Each standard deck must contain:

- 13 Spades.
- 13 Hearts.
- 13 Diamonds.
- 13 Clubs.
- 4 suits in total.
- 52 cards in total.
- No Jokers.

Use multiple identical standard decks when necessary.

The number of decks required for a round is:

number_of_decks = ceil((total_players * cards_per_player) / 52)

Here:
- total_players = total number of players across all teams.
- cards_per_player = current round number.

Example with 8 players:

| Round | Cards per player | Total cards required | Decks |
|---|---:|---:|---:|
| 1 | 1 | 8 | 1 |
| 2 | 2 | 16 | 1 |
| 3 | 3 | 24 | 1 |
| 4 | 4 | 32 | 1 |
| 5 | 5 | 40 | 1 |
| 6 | 6 | 48 | 1 |
| 7 | 7 | 56 | 2 |
| 8 | 8 | 64 | 2 |
| 9 | 9 | 72 | 2 |
| 10 | 10 | 80 | 2 |
| 11 | 11 | 88 | 2 |
| 12 | 12 | 96 | 2 |
| 13 | 13 | 104 | 2 |

The formula must work dynamically for other player counts and team configurations.

### Card identity

A card must internally have:
- Suit.
- Rank.
- Deck identifier when multiple decks are being used.

The deck identifier distinguishes physically separate copies of an otherwise identical card.

Duplicate suit-and-rank combinations are valid when multiple decks are in use.

## 8. Shuffling and Dealing

The dealer is responsible for shuffling and dealing.

For each round:

1. Determine the number of cards required per player.
2. Calculate the required number of decks.
3. Prepare the necessary cards.
4. Shuffle the combined deck.
5. Deal one card at a time in clockwise order.
6. Continue dealing until every player has the required number of cards.

For Round 1, each player receives one card.

For Round 2, each player receives two cards.

Continue increasing the hand size by one card each round until Round 13.

The shuffle must be performed by the server using server-controlled randomness.

Do not allow players to manipulate the shuffle or inspect the deck order.

### After each round

After the round is completed:

1. Collect all cards from every player's remaining hand.
2. Collect all cards that were played during the round.
3. Return all cards to the shared card pool.
4. Shuffle the cards.
5. Prepare the required deck count for the next round.
6. Deal the next round's cards.

No previously played cards remain outside the card pool between rounds.

## 9. Dealer and Starting-Player Rotation

The starting player and dealer rotate according to a fixed clockwise system.

### First round

- The player selected through dealer selection becomes the first dealer.
- The player immediately clockwise of the dealer starts the first trick.

### Following rounds

- The player who started the previous round becomes the dealer for the next round.
- The player immediately clockwise of that dealer starts the next round.

Example:

Suppose Player A is the first dealer.

Player B starts Round 1.

For Round 2:
- Player B becomes the dealer.
- Player C starts the round.

For Round 3:
- Player C becomes the dealer.
- Player D starts the round.

Continue this rotation for all 13 rounds.

Do not randomly select a new dealer after every round.

## 10. Bidding System

Each team makes one collective bid per round.

Individual players do not submit separate bids.

The elected team leader is the only player who declares the team's bid.

The bid represents how many tricks the entire team expects to win during the current round.

### Bidding order

1. The team containing the starting player bids first.
2. Continue clockwise through the teams.
3. Every team declares exactly one bid.
4. The leader of each team submits that team's bid.

### Bid restrictions

- A team may bid zero.
- The minimum bid is 0.
- The maximum bid is the total number of tricks in the round.
- A bid cannot be negative.
- A bid cannot exceed the number of tricks available in that round.
- The total of all teams' bids does not have to equal the number of available tricks.

Example:

In a round with 5 tricks, teams may declare:

Team A: 3
Team B: 2
Team C: 4

The combined bid is 9 even though only 5 tricks are available.

This is valid.

Do not enforce a rule that the sum of bids must equal the total number of tricks.

Do not prevent multiple teams from overbidding.

Do not prevent teams from bidding zero.

## 11. Card Suits and Ranking

There are four suits:

- Spades
- Hearts
- Diamonds
- Clubs

Card ranking from highest to lowest:

A > K > Q > J > 10 > 9 > 8 > 7 > 6 > 5 > 4 > 3 > 2

There is no ranking hierarchy among Hearts, Diamonds and Clubs.

Spades are always the trump suit.

There is no separate trump declaration or trump-selection phase.

## 12. Playing a Trick

Each trick consists of one card played by every player.

The current trick begins with its designated starting player.

That player selects a card and establishes the leading suit.

All other players must play according to the following rules.

### Follow-suit rule

A player must play a card belonging to the leading suit if they have at least one card of that suit.

For example:

If the leading suit is Hearts and a player has Hearts in their hand, they must play a Heart.

This rule applies even if the player also has Spades.

A player cannot play a Spade instead of following the leading suit when they have a card of that leading suit.

### When a player does not have the leading suit

If a player has no card of the leading suit, they may play any card from their hand.

They may play:
- A Spade.
- A card from another suit.

A player who does not have the leading suit is allowed to trump the trick using a Spade.

## 13. Trick Winner Determination

Spades are always trump.

The trick winner must be determined using this exact process.

### Case 1: At least one Spade is played

If one or more players play a Spade:

- Only Spades are considered for winning.
- The highest-ranked Spade wins.
- Every non-Spade card loses against every Spade, regardless of its rank.

Example:

Player A: A of Hearts
Player B: 2 of Spades
Player C: K of Hearts
Player D: 10 of Clubs

Player B wins because even 2 of Spades beats Ace of Hearts.

### Case 2: No Spades are played

If nobody plays a Spade:

- Consider only cards belonging to the leading suit.
- The highest-ranked card of the leading suit wins.
- Cards from other suits cannot win.

Example:

Leading suit: Diamonds

Player A: 10 of Diamonds
Player B: A of Clubs
Player C: K of Diamonds
Player D: 2 of Hearts

Player C wins because King of Diamonds is the highest card of the leading suit.

Ace of Clubs cannot win because Clubs are not the leading suit.

### Case 3: Multiple Spades are played

If multiple players play Spades:

- Compare the ranks of all Spades played.
- The highest-ranked Spade wins.
- Use the duplicate-card rule if the highest winning Spade has identical copies.

### Case 4: Duplicate cards

Since multiple decks may contain identical cards, players may play cards with the same suit and rank in the same trick.

When otherwise winning cards have identical suit and rank, the identical card played last takes precedence.

Example:

Player A: 10 of Spades
Player B: A of Spades
Player C: A of Spades
Player D: 7 of Hearts

Player C wins because the two Aces of Spades are identical in suit and rank, and Player C played the identical card last.

The deck identifier may distinguish physical copies internally, but it must not create a new card ranking.

### Important

Never use:
- A random trick winner.
- The highest card regardless of suit.
- A separate Hearts/Diamonds/Clubs suit hierarchy.
- The previous trick winner to decide the next trick's starting player.

All trick outcomes must follow these rules.

## 14. Next Trick Starting Player

The starting player for subsequent tricks rotates clockwise.

The next trick starts with the next player clockwise from the previous trick's starting player.

This rotation continues regardless of who won the previous trick.

Example:

Suppose the players are seated:

A → B → C → D → E

If Player A starts the first trick:
- Trick 1 starts with A.
- Trick 2 starts with B.
- Trick 3 starts with C.
- Trick 4 starts with D.
- Trick 5 starts with E.

The winner of a trick does not become the next trick's starting player unless that player happens to be next in the clockwise rotation.

Do not implement the traditional rule where the winner leads the next trick.

## 15. Trick Collection and Team Trick Counts

Every completed trick must be awarded to exactly one player.

The team of that player receives credit for one trick.

Track:
- The individual player who won each trick.
- The team that receives the trick.
- Each team's total tricks won in the current round.

A team's trick count is the combined total of tricks won by all its members.

After all tricks in a round have been completed, every team's total tricks won must be available for scoring.

The sum of all teams' tricks won must equal the number of tricks in that round.

## 16. Scoring System

Scoring is calculated separately for each team at the end of every round.

Let:

B = the team's declared bid.

W = the team's actual number of tricks won.

### Case 1: Team meets or exceeds its bid

If W >= B:

Score = (10 × B) + (W - B)

Examples:

Bid 4, win 4:
Score = 40

Bid 4, win 5:
Score = 41

Bid 2, win 4:
Score = 22

### Case 2: Team fails to meet its bid

If W < B:

Score = (-10 × B) + W

Examples:

Bid 4, win 3:
Score = -37

Bid 4, win 2:
Score = -38

Bid 4, win 0:
Score = -40

### Special case: Zero bid

If B = 0:

The team's score equals the number of tricks it wins.

Examples:

Bid 0, win 0:
Score = 0

Bid 0, win 2:
Score = 2

Bid 0, win 4:
Score = 4

### Cumulative scoring

- Add the current round's score to the team's previous cumulative score.
- Positive scores increase the cumulative total.
- Negative scores decrease the cumulative total.
- Negative scores must carry forward.
- Never reset cumulative scores between rounds.

### Final result

After Round 13:

- Calculate each team's final cumulative score.
- The team with the highest cumulative score wins.
- No special final-trick bonus exists.
- No additional bonus points are awarded.

Do not introduce alternative scoring systems.

## 17. Complete Game Flow

The intended overall lifecycle is:

1. A player creates an online game room.
2. The system generates a unique room code.
3. Other players join using that room code.
4. Players are assigned to teams.
5. Validate that there are 2–5 teams with equal player counts.
6. Arrange the seating order in the repeating team pattern.
7. Each team conducts its leader election.
8. Conduct the initial dealer selection.
9. Start Round 1.
10. Calculate the required number of decks.
11. Shuffle and deal cards.
12. Conduct team bidding in the correct order.
13. Play all tricks using the follow-suit and Spades-trump rules.
14. Determine trick winners.
15. Calculate each team's tricks won.
16. Calculate each team's round score.
17. Update cumulative scores.
18. Collect and shuffle cards.
19. Rotate the dealer and starting player.
20. Start the next round.
21. Repeat until Round 13 is complete.
22. Calculate the final cumulative scores.
23. Display the winning team and final scoreboard.

The game must not skip any of these phases.

## 18. Online Multiplayer and Room Management

The game must support online multiplayer through a room-code system.

### Room requirements

- Allow a player to create a room.
- Generate a unique room code.
- Allow other players to join using the room code.
- Maintain the list of players in a room.
- Track team assignments and seat positions.
- Track the current game status.
- Prevent unauthorized players from submitting game actions.

### Realtime functionality

All connected players should receive relevant game updates, including:

- Players joining the room.
- Team and seating information.
- Leader election results.
- Dealer selection results.
- Current round and dealer.
- Current starting player.
- Bidding progress and accepted bids.
- Cards played in the current trick.
- Completed trick results.
- Round score updates.
- Cumulative scoreboard.
- Final game result.

A player's private hand must only be sent to that player.

Never broadcast another player's hidden cards.

### Reconnection

Persist game state so that a disconnected player can reconnect to the same room and recover the correct game state.

Reconnecting must not reset:
- The player's hand.
- Current bids.
- Previously played cards.
- Trick counts.
- Cumulative scores.
- Current round.
- Dealer and starting-player positions.

Do not invent automatic moves, forfeits or penalties for disconnected players. These rules require explicit approval.

## 19. Database and Game-State Requirements

Use PostgreSQL through Supabase.

Design the database to represent at least:

- Users or authenticated player identities.
- Game rooms.
- Room membership.
- Teams.
- Team membership.
- Team leaders.
- Votes.
- Player seating positions.
- Game sessions.
- Round information.
- Deck and card information.
- Private player hands.
- Team bids.
- Played cards and tricks.
- Team trick counts.
- Round scores.
- Cumulative scores.

Use appropriate foreign keys, constraints and indexes.

Maintain a clear relationship between:
- A room.
- Its players.
- Its teams.
- Its current game.
- Its rounds.
- Its cards and tricks.

All important state changes must be persisted.

Use appropriate database transactions or concurrency-safe server operations when changing game state.

Prevent two players from successfully making conflicting actions at the same time.

## 20. Server-Side Game Security

The server must validate every game action.

Examples:

### Card-play validation
- Is the player authenticated?
- Does the player belong to the room?
- Is the game currently accepting card plays?
- Is it this player's turn?
- Does the player actually hold the submitted card?
- Does the player have to follow the leading suit?
- Is the submitted card a legal play?

### Bid validation
- Is the player the elected leader of the team?
- Is the game in the bidding phase?
- Has the team already submitted its bid?
- Is the bid between zero and the current round's trick count?

### State validation
- Is the current round correct?
- Has the previous trick completed?
- Has the round already ended?
- Is the action consistent with the current server-side state?

Additional requirements:

- Never trust client-submitted scores.
- Never trust client-submitted trick winners.
- Never trust client-submitted card ownership.
- Never expose the complete deck order to players.
- Never expose opponents' private hands.
- Protect database access through Supabase Row Level Security and trusted server-side operations.
- Prevent duplicate action submissions from changing the game twice.
- Use secure server-controlled randomness for shuffling and random tie-breaking.

The browser must display the server's accepted game state rather than creating its own authoritative state.

## 21. Game Engine Design

Implement the game engine in separate modules.

Suggested logical modules:

- `deck.ts` — deck creation, multiple decks and card identity.
- `shuffle.ts` — server-side shuffling.
- `dealer-selection.ts` — initial dealer selection.
- `teams.ts` — team setup and seating order.
- `leader-election.ts` — voting and leader selection.
- `dealing.ts` — card distribution.
- `bidding.ts` — bid validation and bidding order.
- `card-validation.ts` — legal card-play validation.
- `trick-resolution.ts` — determining trick winners.
- `round-management.ts` — round lifecycle and rotation.
- `scoring.ts` — round and cumulative score calculations.
- `game-state.ts` — authoritative state transitions.

These are suggested module responsibilities. Adapt the exact file structure to the project without combining all rules into one large component.

Keep functions deterministic where possible.

Inject a server-side random-number provider into operations that require randomness so their logic can be tested without relying on uncontrolled randomness.

## 22. User Interface and Visual Design

The selected visual direction is:

**Modern casino — green felt card table.**

The interface should resemble a modern online casino card table while remaining clean and easy to understand.

### Visual assets

Use:
- Playing-card face designs.
- Playing-card back designs.
- Green felt casino table backgrounds.

The supplied card and background assets may be reused.

Prefer clear, high-resolution card images.

Do not add decorative casino chips, dice or unrelated game props.

Functional interface controls are allowed where needed, but visual decorations should remain focused on cards and the table.

### Game table

The main game screen should clearly display:

- The green felt table.
- Player seating positions.
- Team identities.
- Team leader indicators.
- The player's own cards.
- Cards played by each player in the current trick.
- The current trick's leading suit.
- Current round number.
- Current dealer.
- Current starting player.
- Bidding information.
- Team trick counts.
- Round and cumulative scores.

### Player hand

- Display the current player's cards clearly.
- Make it easy to distinguish all four suits.
- Preserve card readability.
- Make the legal card selection interaction clear.
- Never display hidden cards belonging to opponents.

### Scoreboard

Provide a clear view of:
- Team names.
- Team leaders.
- Current bids.
- Tricks won.
- Current-round scores.
- Cumulative scores.

### Responsive design

The interface must work on desktop and mobile.

On smaller screens:
- Keep the player's hand readable.
- Preserve the visibility of the current trick.
- Avoid hiding essential game information.
- Adapt player seating and table layout appropriately.

Do not compromise the actual game rules for visual effects.

## 23. Testing Requirements

Write automated tests for the game engine before relying on full multiplayer gameplay.

### Team and leader tests

- 2-team seating arrangement.
- 3-team seating arrangement.
- 4-team seating arrangement.
- 5-team seating arrangement.
- Equal team-size validation.
- Highest-vote leader selection.
- Tied leader election.

### Dealer tests

- Number-card eligibility.
- Ace being the highest valid card.
- J, Q and K being invalid.
- Tied dealer selection.
- Redraw involving only tied players.

### Deck and dealing tests

- Correct 52-card deck construction.
- No Joker cards.
- Correct deck-count calculation.
- Duplicate cards across multiple decks.
- Correct card counts per player.
- Correct clockwise distribution.
- Full card collection between rounds.

### Bidding tests

- Zero bid.
- Maximum allowed bid.
- Negative bid rejection.
- Bid above round limit rejection.
- Correct team bidding order.
- Only elected leaders can submit team bids.
- Sum of bids may exceed or fall below the available tricks.

### Card-play tests

- Following the leading suit.
- Rejecting an illegal off-suit card.
- Allowing any card when the player has no leading suit.
- Allowing Spades when the player is void in the leading suit.
- Preventing a player from trumping when they can follow suit.

### Trick-resolution tests

- Highest card of the leading suit wins when no Spades are played.
- Any Spade beats every non-Spade.
- 2 of Spades beats Ace of another suit.
- Highest Spade wins when multiple Spades are played.
- Off-suit non-Spade cards cannot win.
- Identical cards resolve using the last-played rule.

### Rotation tests

- Correct first-round starting player.
- Correct dealer rotation.
- Correct next-round starting player.
- Next trick starter rotates clockwise.
- Trick winner does not determine the next starter.

### Scoring tests

- Exact bid success.
- Overbid success.
- Underbid.
- Bid zero.
- Winning zero tricks.
- Negative cumulative scores.
- Cumulative score across multiple rounds.
- Final leaderboard.

### Multiplayer and security tests

- Unauthorized card plays are rejected.
- Players cannot play cards they do not hold.
- Players cannot submit bids for other teams.
- Opponents' hidden cards are never exposed.
- Duplicate requests do not cause duplicate plays.
- Reconnection restores the correct game state.
- Concurrent requests cannot corrupt the game state.

## 24. Development Guidelines for the AI Agent

Follow these instructions throughout development:

1. Read this entire skill before implementing game mechanics.
2. Treat the rules in this document as the authoritative game specification.
3. Never silently change a game rule.
4. Never assume traditional trick-taking rules apply.
5. Ask the user when a rule is genuinely ambiguous.
6. Keep the game engine separate from the frontend.
7. Build and test the game logic before polishing the UI.
8. Prioritize server-side validation and multiplayer security.
9. Use reusable, maintainable TypeScript code.
10. Avoid unnecessary dependencies.
11. Keep the UI responsive and visually consistent.
12. Do not add unrequested bonuses, penalties, power-ups or special cards.
13. Do not remove a rule merely because it is uncommon in existing card games.
14. Preserve existing working features when adding new ones.
15. Do not make large architectural changes without explaining their impact.

## 25. Unspecified Rules — Do Not Invent

The following details have not been explicitly decided. Do not silently introduce assumptions as official game rules.

1. Whether a player is allowed to vote for themselves during team leader election.
2. What happens if every player draws an invalid J, Q or K during initial dealer selection.
3. How players are initially assigned to teams.
4. The exact starting recipient of the dealer's first dealt card.
5. What happens if two or more teams finish Round 13 with the same highest cumulative score.
6. What happens when a player permanently leaves or fails to reconnect during a game.
7. Whether a player can change a submitted bid before the bidding phase closes.

Implement the already-defined mechanics without waiting on these details. Keep the affected behavior configurable or isolated until the user decides.

## 26. Most Important Rule

The game must follow this custom specification exactly.

In particular, never forget these five distinctive rules:

1. Team leaders declare one collective bid for their entire team.
2. Spades are always trump, even a 2 of Spades beats an Ace of another suit.
3. Players must follow the leading suit if they have it, even when they hold Spades.
4. The next trick's starting player rotates clockwise; the previous trick winner does not automatically lead.
5. Scoring is based on the team's bid and actual tricks won, using the exact formulas specified above.

## 27.Player-Selected Seating and Opponent-Neighbour Rule

- Before the game starts, players can freely choose their preferred seats around the virtual card table.
- Each seat can be occupied by only one player.
- Players can change their seats while the lobby is open.
- The game must enforce the rule that the players immediately to the left and right of every player belong to opposing teams.
- The seating arrangement must be validated before the host can start the game.
- The table is circular: the first and last seats are also considered neighbours.
- Once the game starts, the seating arrangement is locked.
- The final seat order determines the clockwise playing order.

**Team Assignment Dependency:**
- Team assignment must be compatible with the selected seating arrangement.
- Do not assign teams in a way that places teammates in adjacent seats.
- Keep team assignment and seating validation as separate, reusable game-engine functions.
- If a valid team arrangement cannot be created, prevent the game from starting and explain the issue to the host.

**Implementation Note:**
- Store each player's `seat_index`.
- Validate both left and right neighbours using circular indexing.
- Perform validation on the server, not only in the frontend.

Correct game logic and multiplayer integrity are more important than visual effects or development speed.
