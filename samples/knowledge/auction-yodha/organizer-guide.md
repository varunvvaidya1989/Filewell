# Auction Yodha — Organizer Guide: Tournament to Auction

This guide walks an organizer through the full journey: create the tournament, collect registrations, approve players and pick captains, create the auction, pay, run it, then make groups and fixtures. Each tournament page also shows a **"Your tournament checklist"** card with nine steps and a **"Do this next"** button. On phones the next step sits in a bar at the bottom of the screen.

## 1. Create a tournament

Go to **Tournaments → Create Tournament**. Fields:

- **Tournament Name** (required).
- **Organizer** (required): search for and select an existing user account.
- **Additional Tournament Admins** (optional): co-managers of the tournament.
- **Tournament Type** (required, default Community): Community, Society, Corporate, Box or Mix.
- **Venue** (required).
- **Registration Fee in ₹** (optional, default 0, must be 0 or more).
- **Tournament Date** (required).
- **Auction Date** (required): when the player auction happens, usually before the tournament.
- **Total Teams** (required, minimum 2, default 2).
- **Players Per Team** (required, minimum 2, default 7). The total player count (Total Teams × Players Per Team) is shown live.
- **"Not currently accepting new registrations"** (optional): players see a "registrations closed" message instead of the form.
- **Description** (optional): rules, prizes and other details.
- **Public Registration UPI ID + UPI QR screenshot** (optional, but you must give both or neither): lets players pay the registration fee by UPI without logging in.
- **Tournament Banner** image (optional).
- **Sponsors** (optional, up to four): names with uploaded logos or HTTPS logo URLs. Sponsors appear on the public tournament link, tournament details, auction results, posters and the OBS overlay.
- **Optional player questions:** Food Preference (you write the choices as a comma-separated list) and Jersey Details.

You can register yourself as a player in your own tournament; most organizers do.

**Validation errors, in the order they are checked:** name required, organizer required, tournament date required, venue required, registration fee must be 0 or more, auction date required, total teams at least 2, players per team at least 2, and UPI ID and QR must be given together or not at all.

**Decide Total Teams and Players Per Team carefully.** The auction locks these two numbers to match the tournament, and once the auction goes live or completes, the tournament can no longer be edited or deleted (except by a super admin).

**Run again:** the "Run again" button on a tournament card copies its settings into a new tournament. You only need a new name and dates.

## 2. Collect registrations

There are two ways for players to register. Both add the player to the same roster.

- **Public link:** shareable on WhatsApp. No Auction Yodha account needed; anyone with the link fills a short form. This is the easiest way to reach a whole community. Use the WhatsApp button on the tournament page to share it.
- **In-app registration:** for players who already have an Auction Yodha account.

Players can upload a UPI payment screenshot either way. **The screenshot is not a gate:** the player joins the roster immediately. It only lets the organizer mark the payment as verified later.

Open or close registrations at any time with the switch next to the **Registrations** heading on the tournament page.

## 3. Review the roster, approve players and pick captains

On the tournament's player list, for each registered player the organizer can fix their photo or stats, link or edit their CricHeroes URL, mark their payment as verified, and **approve or reject** them.

- **Approval is what matters for the auction.** Only approved players can be added to the auction's player pool. Approval is separate from payment verification.
- On the Tournaments list, a tournament with registrations waiting shows an amber number badge and a "waiting for your approval" bar. Each pending player has one-tap Approve and Reject buttons.
- Mark **exactly one approved player as captain for each team**. Captains are locked to their team and are never bid on.

## 4. Create the auction (5-step wizard)

Go to **Auction → Create Auction**. Only one auction is allowed per tournament, and the tournament must exist first.

### Step 1 — Basics

- **Tournament** (required). Tournaments that already have an auction are greyed out.
- **Auction Name** (required, suggested from the tournament name).
- **Purse Per Team** (default ₹3,00,000): each captain's budget.
- **Players Per Team** (default 9, locked to the tournament's setting if it has one).
- **Min Bid Increment** (default ₹1,000).
- **Bid Timer** (default 20 seconds).
- **Auction Date & Time** (optional): shows a countdown on the auction card.
- **Auctioneer:** filled in from the tournament's organizer.
- **Auction Mode:** *Remote* (default; captains bid from their own devices) or *In-Person* (the auctioneer places every bid; captains get a read-only view).
- **Enable public viewer link** (default off): anyone with the link can watch without logging in. Bidding still needs sign-in.
- **Stepped Bid Increments** (default off): rows like "from ₹0 → +₹1,000" and "from ₹20,000 → +₹2,000", so increments grow as bids rise. The highest "from" value at or below the current bid applies.
- **Bidding behaviour toggles** (all default off):
  - *Fix player auction order:* players come up in the order you set instead of being shuffled.
  - *Single bid button* (remote only): captains see one button for the exact next legal bid.
  - *Block leading captain from re-bidding* (remote only): the team that's winning a player can't raise its own bid until outbid.

### Step 2 — Sets

Group players into price tiers. Starter sets: **Premium** (₹50,000 base), **Standard** (₹30,000 base) and **Emerging** (₹15,000 base). Rename, re-price, add or remove them; at least one set is required.

### Step 3 — Teams

At least 2 teams (locked to the tournament's Total Teams). Each team needs a name, a captain chosen from existing players, a **Captain Base Price** (default ₹50,000, taken from the team's purse up front, because captains are assigned rather than auctioned), a colour and an optional logo.

### Step 4 — Players

- Only **registered and approved** players appear. Captains are already selected and locked.
- Assign each remaining player to a set and a base price.
- By default you must select **exactly teams × (players per team − 1)** players: enough to fill every team, no more, no less. Example: 8 teams of 9 players need exactly 64 non-captain players.
- Turn on **Allow Extra Players** for a bigger pool (the extras form an unsold pool).
- **Tag-Based Roster Limits** (optional): define tags such as "batsman" or "bowler" with a maximum per team, enforced live during bidding.

### Step 5 — Review and publish

- **Save as Draft** keeps your progress with minimal checks.
- **Publishing** runs full validation, including a **deadlock check**: no player's base price may exceed the largest team's available purse, and the total base price of all players may not exceed all teams' remaining purse combined. Fix it by lowering base prices, raising the purse, or removing expensive players.
- A published auction appears under **Upcoming Auctions** with status SCHEDULED, a room code and (if a date was set) a countdown. It stays editable and deletable until it starts.

**Why won't the auction publish?** Usually the player count doesn't exactly match teams × (players per team − 1), a team is missing a captain, or the deadlock check failed.

## 5. Pay (larger auctions only) and brief captains

Auctions of up to 4 teams are free. Larger auctions must be paid by UPI from the auction card before they can start (see pricing). The WhatsApp button sends captains a briefing with the auction room link. The organizer sees **"Captains ready: X/Y"** as captains tap "I'm ready".

## 6. Run the auction, then groups and fixtures

See the live auction guide. After **Complete Auction**:

- **Create Groups:** a random draw. Choose the number of groups; teams are split evenly. Re-draw as often as you like before confirming.
- **Create Fixtures:** one-click round-robin schedule per group. Choose how many times each team plays the others in its group.

## Tips for organizers

- Match the purse to the squad size: roughly purse ≥ players per team × average expected price, with room for a few expensive players.
- Keep the captain base price modest. The default ₹50,000 against a ₹3,00,000 purse leaves most of the budget for the auction.
- Scale the bid increment with the purse. ₹1,000 suits a ₹3,00,000 purse; too small drags bidding out, too large skips fair prices.
- Not sure how many players to shortlist? Turn on Allow Extra Players.
