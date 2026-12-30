# 🌙 Midnight Mafia

A party game for 4 to 12 players. Everyone uses their own phone to get a secret role. No app and no accounts.

**Play now: https://mnmafia.onrender.com/**

The game runs on a free server that sleeps when nobody is using it, so the first visit can take about a minute.

## How to play

### Set up a room
1. One person opens the link, types their name and taps **Create room**. That person is the host, and also a player.
2. Friends scan the QR code, or open the link and enter the 4-letter room code.
3. The host picks how many mafia, detectives and doctors there are. Villagers fill the remaining places.
4. When at least 4 players have joined, the host taps **Start game**.
5. Tap your card to see your role, and tap again to hide it. Keep it to yourself.

### Roles

| Role | What you do |
|---|---|
| Narrator | Runs the game. Does not play for either side. Can see everyone's role. |
| Mafia | Secretly pick one player to remove each night. |
| Detective | Each night, asks the narrator whether one player is mafia. |
| Doctor | Each night, picks one player to save. |
| Villager | Works out who the mafia are and votes by day. |

### A round
These are common rules. Your group can change them.

1. **Night.** Everyone closes their eyes. The narrator wakes the mafia, the detective and the doctor one at a time.
2. **Day.** The narrator says what happened. The players discuss and vote to remove one person.
3. **Repeat** until one side wins.
   - The town wins when all mafia are out.
   - The mafia win when they equal or outnumber everyone else still in the game, not counting the narrator.

The app deals the roles. The group keeps track of who is out.

### Good to know
- **Next round** reshuffles everyone. During a round, the host finds it under **Host controls**.
- A player who joins late causes all roles to be dealt again.
- If your phone locks or you refresh the page, you come back with the same role.
- If the host is away for a minute, another player can take over.
- Rooms are cleared when the server restarts or goes to sleep.

## Run it on your computer

You need [Node.js](https://nodejs.org) (the LTS version) and [Git](https://git-scm.com).

```bash
git clone https://github.com/samyakjain1998/midnight-mafia.git
cd midnight-mafia
npm install
npm start
```

The terminal prints an address such as `http://192.168.0.10:3000/`. Open it on phones connected to the same Wi-Fi as your computer. Press Ctrl+C to stop.

If phones can't connect, allow the app through your firewall, or connect everyone to a phone hotspot and start it again.
