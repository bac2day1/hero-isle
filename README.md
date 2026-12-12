# 🏰 Hero Isle

**Co-op 3D Island Survival Tower Defense RPG for 1–8 Players** — built on Three.js, KayKit stylized medieval-fantasy models, **58 bespoke spatial studio SFX + 5-channel biome ambience**, fog-honest AI squadmates, a **2,004-mob GPU VAT crowd engine** tuned for **4K 144 FPS+**, and a dedicated **120 Hz LAN / 30 Hz Internet** authoritative Node.js server.

![Hero Isle Battle HUD](./assets/screenshots/hero-battle.png)

---

## ✨ Highlights

- **3-Step New Expedition Wizard (Solo, LAN 120Hz & Internet 30Hz):** Zero-scroll, clean 3-step setup (`① Game & Network` → `② Choose Hero` → `③ Squad & Launch`) with 4-letter Host/Join room codes, 1-click invite links, Difficulty, Squad Size (`1×`–`8×`), AI Bot Orders (`Full Auto`, `Base Guard`, `Gatherers`, `Escort Only`), live 3D spinning Hero & Ability Reel, and **strict 1-hero-per-game uniqueness** across all humans and bots.
- **4K / 144 FPS target, not a guarantee:** Run the [Health Check](public/diag.html) full screen on a 144 Hz or faster 4K display. It checks the actual Ultra render size, average FPS and 99th-percentile frame time in both solo crowd tests. This is separate from the [eight-seat LAN checklist](public/party-audit.html); host tick rate is not client FPS.
- **Glow and scenery:** Bloom keeps all five glow layers but combines them with the final image in one pass. Island scenery is placed before play; panning never spawns landmarks or reveals them through fog. Newly visible landmarks fade in as the squad explores.
- **Difficulty:** Cupcake through Heroic keep their opening hits and full horde sizes. Enemy hits ease during the second half of the opening ramp, reaching **8% less damage than before** at full pressure. Nightmare is unchanged.
- **Castle evolution:** The Outpost caps heroes at Lv 8, the Keep at Lv 12. The Grand Citadel unlocks the final towers and lets the squad level past 20 until beam-up.
- **Before upgrading:** Open **B** for your squad's material totals. A lone hero needs only materials. With two or more heroes (including AI), the T3 Citadel also requires reaching **wave 12** and having **3–5 standing Lv 2+ towers** in total, depending on active lanes. Walls don't count. Select a tower and press **U** to upgrade it.
- **Portal sealing (`F`):** Stand beside the portal and press `F` once. The channeler must stay still for **12 seconds** while teammates fight continuous reinforcements and a Warden. Moving or falling interrupts the seal.
- **Before the Command Post:** On Full Auto, hero bots spread out from landing, open discovered chests that players aren't already approaching, and break off to help an overwhelmed teammate. You still choose where the Post goes.
- **Online workshop:** Once the Post is built, any player can hire a helper (`C`) or craft a gadget (`V`). Helpers, materials and gadget charges are shared; a gadget fires where the player who uses it is standing.
- **Online combat report:** Smart-cast uses your own ability toggles and still waits for the right target. The debrief shows each hero's contributions separately from tower damage, kills and healing, including activity before a tower was lost.
- **Hunt Wookar:** Every expedition has one Bow-Beast in an existing outer-ring mini-boss lair, favoring forest cover. Dodge his bowcaster fan, leave the rune-keg blast zone, and sidestep his rush. At half health he calls two raiders. His cache is squad loot, not the extraction trigger.
- **Squad orders:** Select an enemy and press **F2 (My Target)** to focus fire. In a player-hosted simulation, open **Squad (`L`) → Freeze bot spending** to reserve all materials for your purchases. Resume restores your existing bot permissions. Helper minions can only be damaged while every hero is down.
- **Map:** Two starter stone deposits are close to the meadow. Roads and enemy lanes use existing river crossings rather than building extra bridges beside them.
- **4-Phase Raid Boss (*The Obsidian Colossus*) + Extraction & Death March:** Frontal Seismic Cleave & 3D Obsidian Pillars → Line-of-Sight Cataclysm → Runic Shield Crystals & ≥50% Squad Meteor Soak → Rotating Lava Fissures → **1-Minute Extraction Beam Siege** (bots auto-extract when humans do; early extractors seamlessly switch to free-roam wide-zoom **Spectator Mode**) → optional **1,500-Mob Escalating Death March**.
- **Championship Infographic End-of-Game Poster:** Full-width zero-scroll Battle Story timeline with labeled milestones (including `🏆 Boss Slain` & named hero falls), Portrait Accolades, and Dual-Y-Axis Performance-Over-Time graphs with metric-sorted Hero/Tower tables (`⚡ DPS`, `⚔️ DMG`, `❤️ Heals/s`, `💀 Kills`, `🛡️ Taken`).
- **13 Distinct Heroes across 3 Classes:** Knight, Paladin, Barbarian, Ranger, Marksman, Rogue, Ninja, Mage, Witch, Necromancer, Spark Mage, Druid, and Vampire — each with custom sculpted emblems, passives, basic attacks, Q/E/R abilities, and **Squad Recall (`Y`)** on a 2-minute cooldown.
- **Smart Helper Bots (`C`) & True TD Maze Pathing:** Hire worker bots and assign them to any individually discovered resource (Wood, Stone, Copper, Iron, Silver, Gold, Crystal Gems) or XP Gems, Build, Repair, Follow, or Defend; mobs dynamically maze around unsealed walls & towers and only breach when sealed off.
- **58 Mastered Spatial SFX + 5-Channel Biome Ambience:** Camera-relative stereo-panned weapons, traveling projectiles, multi-take round-robin pools, and live 5-biome environmental audio (Ocean, River, Forest, Mountain Wind, Portal Rift Hum) plus adaptive combat music.
- **Hardened Multiplayer Security & Zero-Friction Accounts:** Authoritative anti-teleport, proximity/radius-checked economy & building rules, per-perk stack caps, strict HTTP allow-list & same-origin CSRF guards, HttpOnly Guest cookies, ECDSA P-256 **WebAuthn Passkeys**, optional Google Sign-In, match history, and 12 achievements.

| Step 1 · Game & Network (Solo / Host / Join LAN) | Step 2 · Choose Hero (3D Preview & Ability Reel) |
|---|---|
| ![Hero Isle Setup & LAN Room](./assets/screenshots/hero-homepage.png) | ![Hero Isle Hero Select](./assets/screenshots/hero-picker.png) |

---

## 🚀 30-Second Quick Start (Server & LAN Clients)

### Prerequisites
- **Node.js 20+** (`node -v`)

### 1. Start the Dedicated Server

**Windows (1-click):**
```bat
start-lan.bat
```

**macOS / Linux:**
```bash
chmod +x start-lan.sh
./start-lan.sh
```

**Manual:**
```bash
npm install
HOST=0.0.0.0 PORT=8095 npm start
```

### 2. Join from Any Browser on Your LAN
1. Open **`http://localhost:8095/play.html`** on the host machine (or **`http://localhost:8095/`** for the Showcase hub).
2. Click **⚔ Start a Run → 🏠 Host Room** (LAN 120Hz or Internet 30Hz).
3. Copy the one-click **LAN Invite Link** (e.g. `http://192.168.1.42:8095/play.html?join=ABCD`) and send it to friends on your Wi-Fi / LAN — zero client install required!
4. Guests can use **Change name** on hero select. It updates their name for everyone in that room without changing their account or hero pick.

### Optional Configuration (`.env`)
```env
PORT=8095
HOST=0.0.0.0
# Optional: enable Google Sign-In alongside Guest cookies & Passkeys
GOOGLE_CLIENT_ID=your-oauth-client-id.apps.googleusercontent.com
# Set DEDICATED=0 only if you want legacy host-browser relay mode
DEDICATED=1
# GitHub Auto-Update: checks every 60s while no rooms or solo runs are active
# Safely pauses if local uncommitted edits exist; only restarts when server/sim/packages change
AUTO_UPDATE=1
AUTO_UPDATE_INTERVAL_MS=60000
AUTO_UPDATE_BRANCH=main
```

---

## 📁 Project Structure

```
hero-isle/
├── server/     # Dedicated 120 Hz LAN / 30 Hz Internet server + WebAuthn accounts
├── sim/        # Shared headless deterministic simulation (world-gen, combat, flow)
├── client/     # Modular 3D game client (Three.js VAT crowd engine, combat, UI, lobby)
├── public/     # Player entry points (play.html, index.html, lan-readiness.html, sfx-shopping-list.html)
├── labs/       # FX Lab & interactive design showcases
├── archive/    # Historical pitch & dev harnesses
├── assets/     # KayKit 3D models, textures, spatial SFX & biome ambience
├── vendor/     # Three.js & addons
├── tools/      # Headless balance & pacing simulators
└── tests/      # Simulation, pathing, netcode, LAN, account and updater tests (npm test)
```

---

## 🎮 Controls

| Key | Action |
|---|---|
| `WASD` / `Click` | Move hero (auto-attacks nearest target) |
| `Q` / `E` / `R` | Cast Hero Abilities (`T` toggles auto-cast) |
| `F` | Harvest resource node · Build site · Open chest · Channel portal (stand still for 12s) |
| `B` | Place Command Post / Open Castle Build & Base Upgrades |
| `P` / `V` / `C` | Perks (`P`) · Battle Gadgets (`V`, quick-use `6–0`) · Helper Bots (`C`) |
| `Y` | **Squad Recall** — beams all living AI teammates to your side (2:00 cooldown) |
| `G` | Drop carried resources |
| `L` | Toggle Compact / Expanded Party & Objectives Frame |
| `F1–F5` | Command AI Squad (`Auto` · `Focus` · `Defend` · `Gather` · `Rally`) |
| `M` | Toggle Full Island Map |
| `Drag` / `Wheel` | Orbit camera / Zoom |

Place the Command Post with `B`, deliver **10 wood and 5 stone**, then press `F` at the site (or click the Build objective). A finished Post unlocks walls and towers. To open a supply chest, stand beside it with empty hands and press `F`. In LAN and online expeditions its resources or XP go to the squad once, whoever opens it.

---

## 📊 Interactive Companion Dashboards

When the server is running (`http://localhost:8095`), explore the full producer & engineering suite:

- **Play Hero Isle:** `http://localhost:8095/play.html`
- **Current eight-seat audit and visual pitches:** `http://localhost:8095/party-audit.html`
- **Measure a real party:** open `play.html?partyAudit=1` on each PC (add `&partyAudit=1` to an invite link). During battle, capture a minute and save its frame-time summary. This does not change graphics quality.
- **LAN Readiness & Overnight Audit Report:** `http://localhost:8095/lan-readiness.html`
- **Showcase Landing Page:** `http://localhost:8095/index.html`
- **58-SFX & Biome Audio Studio:** `http://localhost:8095/sfx-shopping-list.html`
- **Championship Debrief & Showcase Lab:** `http://localhost:8095/showcase-lab.html`
- **FX Lab:** `http://localhost:8095/fx.html`

---

## 🧪 Automated Testing & Balance Calibration

Run the automated suite (including eight-seat streaming, crowd interpolation, profile integrity and pathing regressions). Test servers use temporary data; a separate manual playtest server can set `HERO_ISLE_DATA_DIR` to a private directory outside the served asset folders.

```bash
npm test
```

Run the 20-minute **dedicated Outpost defense** benchmark. `HOLD` means the server awarded timed survival, not a raid kill or extraction.

```bash
node tools/sim-20min.mjs
node tools/sim-20min.mjs --party --seed 4040
node tools/sim-20min.mjs --party --seed 4040 --trial supplies
node tools/sim-20min.mjs --party --seed 4040 --trial welcome
```

- The default uses the real 120 Hz LAN step; run it while the host is idle. `--party` compares two eight-seat Standard squads on the same island. Change `--seed` for a different island. `--fast` uses the 30 Hz Internet step; do not treat that result as a LAN measurement.
- Every squad starts with a built Tier 1 Outpost. Workers know the map, walk to finite deposits and deliver loads. The simulator counts server-accepted towers, walls, upgrades and post tiers. The no-tower control still has the Outpost's own garrison gun.
- This tests base defense, not human win rates: no scouting time, manual dodging, camp clearing, portal sealing or raid fight. `--trial supplies` doubles gathering only; `--trial welcome` uses a 600-second opening ramp, 1.5x gathering and 65% enemy HP. Neither changes the live server. The report in the ignored `data` directory records the seed, actual outcome and shortages. See the [visual party balance comparison](public/party-audit.html#balance).

Run the 120 Hz crowd stress benchmark (up to 3,000 mobs + 300 active towers):

```bash
node tools/calibrate-balance.mjs
```
