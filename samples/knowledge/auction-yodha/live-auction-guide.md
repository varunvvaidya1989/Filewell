# Auction Yodha — Live Auction Room Guide (Auctioneers, Captains and Viewers)

## Opening the room

Starting a scheduled auction opens the live room at **auctionyodha.com/auction/{ROOM CODE}**, and the person who starts it joins as Auctioneer. Room roles are **Auctioneer**, **Captain** and **Viewer**. Everyone in the room sees the same current player at the same time.

## Auctioneer controls

Pause, Start Bidding, Sold, Unsold, Next Player, Undo Bid, Undo Last Sale, Settings, Complete Auction and Exit Room.

- **Settings** changes the Bid Timer or Min Bid Increment live, for everyone, immediately.
- **Undo Bid** and **Undo Last Sale** can be used at any time to correct mistakes.

## How each player is auctioned

1. **Next Player** shows the next player to everyone.
2. **Start Bidding** is a separate step that opens bidding and starts the countdown. Captains can use the Decision Desk before this.
3. Captains bid. Each bid resets the countdown. After each bid there is a short cooldown (about 3 seconds) to prevent accidental double bids.
4. The auctioneer clicks **Sold** (the leading team wins at its final bid, with confetti and a voice announcement) or **Unsold** if nobody bid.

**Unsold players** are re-offered later, either at the end of their set or at the end of the whole auction, depending on the auction's settings. If every team's roster fills up before an unsold player comes round again, that player stays unsold and is not in the tournament.

**All bids are final.** Bids are validated on the server, which enforces purse limits, timing rules and role permissions.

## Bidding rules and the max bid formula

- The **first bid** on a player must be at least the player's base price.
- Every later bid must beat the current highest bid by at least the increment (flat, or the matching stepped increment).
- Each captain sees their **maximum legal bid** live:

  **max bid = remaining purse − (players still needed − 1) × average base price of the players still to be auctioned**

  This keeps enough money aside to fill every remaining roster slot, so a team can't overspend early and then be unable to complete its squad.
- **Last slot exception:** a team with only one slot left keeps nothing in reserve and can bid its whole remaining purse.
- A team with no slots left can't bid at all ("Team is full").
- If the organizer set **tag limits** (for example, at most 3 bowlers), they are enforced live.

**Example:** a team has ₹1,20,000 left and needs 4 more players, and the average base price of players still to come is ₹15,000. Max bid = 1,20,000 − 3 × 15,000 = ₹75,000.

## For captains

**Before the auction**, the tournament page has a captain prep checklist:

- **Star players** to shortlist them (Tournaments → the tournament → Registrations). Stars are private to you, for that one tournament, and highlighted in the live auction. They are saved on the phone or laptop you used, not your account, so bid from the same device to see them.
- See your real max bid.
- Open the **Bidding Simulator** from the right side.
- Tap **"I'm ready"** so the organizer sees you're ready.

The "Me" page also shows a captain card with **Prepare** or **Join live auction**.

**Captain's Decision Desk ("Need help deciding?")** is an on-demand AI helper for captains only. It looks at your own remaining purse, roster slots and the current or upcoming player, and answers "should I bid on this player?" It is advice only: it never bids for you and never runs by itself. Two captains can get different answers about the same player, because each answer uses only that captain's own numbers.

**Bidding Simulator** is a non-AI sandbox for testing "what if I bid this amount" or "what if another team bids this". It never places a real bid.

**In-person auctions:** the auctioneer places all bids for the captains from one console, and the captain screen becomes a read-only view.

## For viewers

Viewer mode is read-only: the current player card, the live bid feed and the sold players list, with no bidding controls. If the organizer turned on the **public viewer link**, anyone with the link can watch without signing in. Viewing is always free, with unlimited viewers.

## Streaming the auction (OBS and YouTube Live)

- Organizers and auctioneers can click **Copy OBS link** in the live room when the public viewer link is on.
- In OBS, add it as a **Browser Source at 1920 × 1080**. The overlay is read-only and shows live bids, player cards, sold/unsold/paused/completed states, team purses and sponsors. The link contains no login details.
- **YouTube Live:** connect OBS to a live-enabled YouTube channel, put the overlay above your camera or background, and stream that scene. Viewers see the overlay in the video with normal YouTube delay.
- Auction Yodha provides the overlay, not video hosting. You use your own OBS and streaming account, and you never enter YouTube login details or a stream key in Auction Yodha. YouTube Studio can't import the overlay URL directly; add it in the software that feeds your stream.

## Posters

- **Sold-player posters:** open **Posters** in the live room.
- **Team squad posters:** **Team Posters** on the auction outcome page, or on the tournament page for captains after the auction.
- Pick a team and poster and download a **1080 × 1350 PNG**. Sold posters exclude captains; squad posters include captains, show player photos, and continue on a second poster after 12 players.

## After the auction

Click **Complete Auction** to end it. The organizer can then run the random group draw and generate round-robin fixtures, and export results to Excel (team-wise sheets, bid history and a one-sheet consolidated view).
