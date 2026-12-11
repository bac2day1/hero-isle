# 🏰 Hero Isle

**Co-op 3D Island Survival Tower Defense RPG for 1–8 Players** — built on Three.js, KayKit stylized medieval-fantasy models, **58 bespoke spatial studio SFX + 5-channel biome ambience**, fog-honest AI squadmates, a **2,004-mob GPU VAT crowd engine** tuned for **4K 144 FPS+**, and a dedicated **120 Hz LAN / 30 Hz Internet** authoritative Node.js server.

![Hero Isle Battle HUD](./assets/screenshots/hero-battle.png)

---

## ✨ Highlights

- **3-Step New Expedition Wizard (Solo, LAN 120Hz & Internet 30Hz):** Zero-scroll, clean 3-step setup (`① Game & Network` → `② Choose Hero` → `③ Squad & Launch`) with 4-letter Host/Join room codes, 1-click invite links, Difficulty, Squad Size (`1×`–`8×`), AI Bot Orders (`Full Auto`, `Base Guard`, `Gatherers`, `Escort Only`), live 3D spinning Hero & Ability Reel, and **strict 1-hero-per-game uniqueness** across all humans and bots.
- **4K / 144 FPS target, not a guarantee:** Chunked island rendering, GPU-animated crowds, tiered mob AI and binary LAN updates. Host tick time is not client frame time. See the [eight-seat audit and party-night checklist](public/party-audit.html) for measurements and limits.
- **Open-Ended Expedition & 3-Tier Castle Evolution:** Progress from **Tier 1 Outpost → Tier 2 Keep → Tier 3 Grand Citadel** — unlocking Frost & Cannon Towers (`3.4u` splash), **Arcane Spire** (6-target chain lightning), **Sanctuary Shrine** (heals heroes & repairs walls/towers), **Siege Catapult** (fiery cluster boulders), Command Post Sanctuary Hearth healing, and Hero Mastery Lv 1–20.
- **Portal Sealing Hyper-Spawns (`F`):** Press `F` near any open portal to ignite an **8-second glowing purple ritual circle** while unleashing a **4-burst Hyper-Spawn + Portal Warden** — move, dodge, cast abilities, and fight alongside rallying AI squadmates inside the circle to permanently shut that lane.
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
| `F` | Harvest resource node · Build site · Open chest · Seal portal (8s ritual + Hyper-Spawn) |
| `B` | Place Command Post / Open Castle Build & Base Upgrades |
| `P` / `V` / `C` | Perks (`P`) · Battle Gadgets (`V`, quick-use `6–0`) · Helper Bots (`C`) |
| `Y` | **Squad Recall** — beams all living AI teammates to your side (2:00 cooldown) |
| `G` | Drop carried resources |
| `L` | Toggle Compact / Expanded Party & Objectives Frame |
| `F1–F5` | Command AI Squad (`Auto` · `Focus` · `Defend` · `Gather` · `Rally`) |
| `M` | Toggle Full Island Map |
| `Drag` / `Wheel` | Orbit camera / Zoom |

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

Run the 14-scenario 20-minute Novice / Pro / Strife balance simulator:

```bash
node tools/sim-20min.mjs
```

Run the 120 Hz crowd stress benchmark (up to 3,000 mobs + 300 active towers):

```bash
node tools/calibrate-balance.mjs
```
